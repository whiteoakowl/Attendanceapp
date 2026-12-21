import { json } from '../lib/http'
import { adminClient } from '../lib/supabase'
import { verifyWebhookSignature } from '../lib/square'
import { organizationFor, refreshFromSquare } from '../lib/billing'

/**
 * Square webhook receiver (subscription.*, invoice.*). Steps:
 *   1. Verify the HMAC-SHA256 signature over notification URL + raw body. Unsigned → 401.
 *   2. Record the event by event_id; a repeat delivery of a processed event is acknowledged and skipped.
 *   3. Find the organization and re-fetch the subscription + invoices from the Square API.
 *      The webhook body is only a hint: stored state comes from the API.
 * Errors return 500 so Square retries the delivery.
 */
export default async (req: Request) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
  const raw = await req.text()
  const key = process.env.SQUARE_WEBHOOK_SIGNATURE_KEY ?? ''
  const url = process.env.SQUARE_WEBHOOK_URL ?? ''
  if (!key || !url) { console.error('Square webhook received but SQUARE_WEBHOOK_SIGNATURE_KEY / SQUARE_WEBHOOK_URL are not set'); return json(503, { error: 'Not configured' }) }
  if (!verifyWebhookSignature(raw, req.headers.get('x-square-hmacsha256-signature'), url, key)) return json(401, { error: 'Invalid signature' })

  let event: { event_id?: string; type?: string; data?: { type?: string; id?: string; object?: Record<string, { id?: string; subscription_id?: string; customer_id?: string; primary_recipient?: { customer_id?: string } }> } }
  try { event = JSON.parse(raw) } catch { return json(400, { error: 'Invalid JSON' }) }
  if (!event.event_id || !event.type) return json(400, { error: 'Missing event id or type' })

  const db = adminClient()
  const { data: existing } = await db.from('billing_events').select('processed_at').eq('event_id', event.event_id).maybeSingle()
  if (existing?.processed_at) return json(200, { ok: true, duplicate: true })
  if (!existing) {
    const { error } = await db.from('billing_events').insert({ event_id: event.event_id, type: event.type, payload: event as never })
    if (error && error.code !== '23505') { console.error(error); return json(500, { error: 'Could not record event' }) }
  }

  try {
    let organizationId: string | null = null
    if (event.type.startsWith('subscription.') || event.type.startsWith('invoice.')) {
      const obj = event.data?.object ?? {}
      const sub = obj.subscription
      const inv = obj.invoice
      organizationId = await organizationFor(db, {
        subscriptionId: sub?.id ?? inv?.subscription_id ?? (event.type.startsWith('subscription.') ? event.data?.id : null),
        customerId: sub?.customer_id ?? inv?.primary_recipient?.customer_id ?? null,
      })
      if (organizationId) await refreshFromSquare(db, organizationId)
    }
    await db.from('billing_events').update({ processed_at: new Date().toISOString(), organization_id: organizationId, error: organizationId ? null : 'No matching organization' }).eq('event_id', event.event_id)
    return json(200, { ok: true })
  } catch (e) {
    console.error('Square webhook processing failed', e)
    await db.from('billing_events').update({ error: String((e as Error).message ?? e).slice(0, 500) }).eq('event_id', event.event_id)
    return json(500, { error: 'Processing failed' })
  }
}
