import { z } from 'zod'
import { handler, HttpError, json } from '../lib/http'
import { clientIp, rateLimit } from '../lib/guard'
import { recordError } from '../lib/errors'
import { adminClient } from '../lib/supabase'

const Body = z.object({
  message: z.string().trim().min(1).max(500),
  stack: z.string().max(4000).optional(),
  url: z.string().max(300).optional(),
  release: z.string().max(64).optional(),
})

/**
 * Receives browser error reports (see src/lib/monitoring.ts). Open to signed-out visitors, since many
 * errors happen before sign-in, so it is rate limited per address and keeps only the fields above.
 */
export default handler(async (req, raw) => {
  const parsed = Body.safeParse(raw)
  if (!parsed.success) throw new HttpError(400, 'Invalid report')
  const ip = clientIp(req)
  await rateLimit(`error-report:${ip}`, 30, 600)
  await rateLimit('error-report:all', 2000, 3600)

  let userId: string | null = null
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (token) {
    const { data } = await adminClient().auth.getUser(token).catch(() => ({ data: { user: null } }))
    userId = data.user?.id ?? null
  }
  const b = parsed.data
  await recordError({
    source: 'client', message: b.message, detail: b.stack ?? null, url: b.url ?? null, release: b.release ?? null,
    user_agent: req.headers.get('user-agent'), user_id: userId,
  })
  return json(202, { ok: true })
})
