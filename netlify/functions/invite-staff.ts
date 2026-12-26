import { z } from 'zod'
import { handler, HttpError, json, rpcError } from '../lib/http'
import { rateLimit } from '../lib/guard'
import { adminClient, appUrl, callerClient } from '../lib/supabase'

const Body = z.object({
  organization_id: z.uuid(),
  email: z.email().max(254),
  role: z.enum(['admin', 'staff', 'viewer']),
})

/**
 * Creates an invitation (as the caller — RLS/role checks apply) and, for people without an
 * account, sends a Supabase Auth invite email that lands on the acceptance page.
 */
export default handler(async (req, raw) => {
  const parsed = Body.safeParse(raw)
  if (!parsed.success) throw new HttpError(400, 'Enter a valid email and role')
  const { organization_id, email, role } = parsed.data
  const { client, user } = await callerClient(req)
  // Invitations send email from our domain, so they are capped to keep a compromised or abusive account
  // from using them to spam people.
  await rateLimit(`invite:user:${user.id}`, 30, 3600)
  await rateLimit(`invite:org:${organization_id}`, 100, 86_400)

  const { data, error } = await client.rpc('create_invite', { org: organization_id, invite_email: email, invite_role: role })
  if (error) throw rpcError(error)
  const { token } = data as { token: string }
  const link = `${appUrl(req)}/invite/${token}`

  const admin = adminClient()
  const { data: existing, error: lookupErr } = await admin.from('user_profiles').select('id').ilike('email', email.replace(/[%_\\]/g, '\\$&')).maybeSingle()
  if (lookupErr) console.error('profile lookup failed', lookupErr)

  let emailed = false
  if (!existing) {
    const { error: inviteErr } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: link, data: { needs_password: true } })
    if (inviteErr) console.error('inviteUserByEmail failed', inviteErr.message)
    else emailed = true
  }
  return json(200, { link, emailed })
})
