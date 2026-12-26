import { z } from 'zod'
import { handler, HttpError, json, rpcError } from '../lib/http'
import { adminClient, appUrl, callerClient } from '../lib/supabase'
import { sendSms, type SmsResult } from '../lib/telnyx'
import { statusMessage } from '../lib/messages'

const Body = z.object({
  organization_id: z.uuid(),
  status: z.enum(['approved', 'denied', 'suspended', 'spam']),
  reason: z.string().trim().max(1000).nullable().optional(),
  block_domain: z.boolean().optional(),
})

/** Platform admin approves / denies / suspends / reactivates an organization, then notifies by SMS. */
export default handler(async (req, raw) => {
  const parsed = Body.safeParse(raw)
  if (!parsed.success) throw new HttpError(400, 'Invalid request')
  const { organization_id, status, reason, block_domain } = parsed.data
  const { client } = await callerClient(req)

  if (status === 'spam') {
    // Spam is denied quietly: no text message (the number may not belong to the sender), and the
    // account is banned so the same email cannot sign in or register again.
    const { data, error } = await client.rpc('admin_mark_spam', { org: organization_id, block_domain: block_domain ?? false })
    if (error) throw rpcError(error)
    const { owner_id } = data as { owner_id: string | null; domain: string }
    if (owner_id) {
      const { error: banErr } = await adminClient().auth.admin.updateUserById(owner_id, { ban_duration: '876000h' })
      if (banErr) console.error('ban failed', banErr.message)
    }
    return json(200, { status: 'denied', notification: { status: 'skipped', detail: 'Marked as spam; no message sent' } })
  }

  // Authorization (platform admin) and transition rules are enforced inside the SQL function.
  const { data, error } = await client.rpc('admin_set_organization_status', { org: organization_id, new_status: status, reason: reason ?? undefined })
  if (error) throw rpcError(error)
  const r = data as { id: string; name: string; previous_status: 'pending' | 'approved' | 'denied' | 'suspended'; status: typeof status; contact_phone: string | null; sms_opt_in: boolean }

  const msg = statusMessage({ org: r.name, previous: r.previous_status, status: r.status, reason, appUrl: appUrl(req) })
  let notification: SmsResult = { status: 'skipped', detail: 'No message for this change' }
  if (msg) {
    if (!r.contact_phone) notification = { status: 'skipped', detail: 'No mobile number on file' }
    else if (!r.sms_opt_in) notification = { status: 'skipped', detail: 'Administrator has not opted in to text messages' }
    else notification = await sendSms(r.contact_phone, msg.text)

    const { error: logErr } = await adminClient().from('notification_log').insert({
      organization_id, channel: 'sms', template: msg.template, recipient: r.contact_phone ?? '—',
      status: notification.status, provider_message_id: notification.id ?? null, error: notification.detail ?? null,
    })
    if (logErr) console.error('notification_log insert failed', logErr)
  }
  return json(200, { status: r.status, notification })
})
