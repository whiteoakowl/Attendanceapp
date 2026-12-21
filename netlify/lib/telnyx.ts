export type SmsResult = { status: 'sent' | 'failed' | 'skipped'; detail?: string; id?: string }

/** Sends an SMS through the Telnyx Messaging API (v2). Never throws. */
export async function sendSms(to: string, text: string, fetchImpl: typeof fetch = fetch): Promise<SmsResult> {
  const key = process.env.TELNYX_API_KEY
  const from = process.env.TELNYX_FROM_NUMBER
  const profile = process.env.TELNYX_MESSAGING_PROFILE_ID
  if (!key || (!from && !profile)) return { status: 'skipped', detail: 'Telnyx is not configured' }
  try {
    const res = await fetchImpl('https://api.telnyx.com/v2/messages', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ to, text, ...(from ? { from } : {}), ...(profile ? { messaging_profile_id: profile } : {}) }),
      signal: AbortSignal.timeout(10_000),
    })
    const body = (await res.json().catch(() => ({}))) as { data?: { id?: string }; errors?: { title?: string; detail?: string }[] }
    if (!res.ok) {
      const e = body.errors?.[0]
      return { status: 'failed', detail: (e?.detail || e?.title || `HTTP ${res.status}`).slice(0, 300) }
    }
    return { status: 'sent', id: body.data?.id }
  } catch (e) {
    return { status: 'failed', detail: e instanceof Error ? e.message : 'Network error' }
  }
}
