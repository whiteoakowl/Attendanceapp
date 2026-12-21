import { createHash } from 'node:crypto'
import { z } from 'zod'
import { handler, HttpError, json, rpcError } from '../lib/http'
import { adminClient } from '../lib/supabase'
import { clientIp, rateLimit } from '../lib/guard'

/**
 * Kiosk device API. A paired device sends its secret token with every call; the database looks it up
 * by SHA-256 hash. Responses carry only what the kiosk screen shows (no ids, codes or rosters).
 *   claim  — exchange a one-time pairing code for a device token
 *   config — kiosk look and behavior for this device
 *   scan   — check in / out by ID
 *   pin    — verify the exit PIN (rate-limited per device)
 *   unpair — this device forgets itself (requires the exit PIN)
 */
const token = z.string().regex(/^[0-9a-f]{64}$/, 'This device is not paired')
const pin = z.string().regex(/^[0-9]{0,8}$/).default('')

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('claim'), code: z.string().trim().min(6).max(12) }),
  z.object({ action: z.literal('config'), token }),
  z.object({
    action: z.literal('scan'), token,
    code: z.string().trim().min(1, 'Enter an ID').max(64),
    direction: z.enum(['in', 'out']),
    client_event_id: z.uuid(),
    occurred_at: z.iso.datetime({ offset: true }).optional(),
  }),
  z.object({ action: z.literal('pin'), token, pin }),
  z.object({ action: z.literal('unpair'), token, pin }),
])

const deviceKey = (t: string) => createHash('sha256').update(t).digest('hex').slice(0, 24)

export default handler(async (req, raw) => {
  const parsed = Body.safeParse(raw)
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? 'Invalid request')
  const body = parsed.data
  const db = adminClient()
  const ua = req.headers.get('user-agent')?.slice(0, 300) ?? null

  if (body.action === 'claim') {
    await rateLimit(`kiosk-claim:${clientIp(req)}`, 10, 900)
    const { data, error } = await db.rpc('kiosk_claim_pairing', { code: body.code, user_agent: ua ?? undefined })
    if (error) throw rpcError(error)
    if (!data) throw new HttpError(403, 'That pairing code is not valid or has expired. Create a new one in Kiosk Dashboard.')
    return json(200, { token: data })
  }

  const key = deviceKey(body.token)

  if (body.action === 'config') {
    await rateLimit(`kiosk-config:${key}`, 240, 600)
    const { data, error } = await db.rpc('kiosk_device_config', { token: body.token })
    if (error) throw rpcError(error)
    if (!data) throw new HttpError(401, 'This device is not paired with a kiosk.')
    return json(200, { kiosk: data })
  }

  if (body.action === 'scan') {
    // A busy kiosk scans about one person per second; this allows bursts while stopping floods.
    await rateLimit(`kiosk-scan:${key}`, 900, 600)
    const { data, error } = await db.rpc('kiosk_scan', {
      token: body.token, code: body.code, direction: body.direction,
      client_event: body.client_event_id, at_time: body.occurred_at ?? new Date().toISOString(),
    })
    if (error) throw rpcError(error)
    return json(200, data)
  }

  await rateLimit(`kiosk-pin:${key}`, 8, 600)
  const { data: ok, error } = await db.rpc('kiosk_check_pin', { token: body.token, pin: body.pin })
  if (error) throw rpcError(error)
  if (!ok) throw new HttpError(403, 'Incorrect PIN.')
  if (body.action === 'unpair') {
    const { error: e2 } = await db.rpc('kiosk_unpair', { token: body.token })
    if (e2) throw rpcError(e2)
  }
  return json(200, { ok: true })
})
