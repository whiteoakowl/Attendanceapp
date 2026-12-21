import { describe, expect, it, vi, afterEach } from 'vitest'
import { statusMessage } from './messages'
import { sendSms } from './telnyx'

describe('statusMessage', () => {
  const base = { org: 'Alpha Academy', appUrl: 'https://app.test' }
  it('approval', () => expect(statusMessage({ ...base, previous: 'pending', status: 'approved' })?.template).toBe('org_approved'))
  it('reactivation', () => expect(statusMessage({ ...base, previous: 'suspended', status: 'approved' })?.text).toContain('restored'))
  it('denial includes reason and opt-out', () => {
    const m = statusMessage({ ...base, previous: 'pending', status: 'denied', reason: 'Could not verify' })!
    expect(m.text).toContain('Could not verify')
    expect(m.text).toContain('STOP')
    expect(m.text.length).toBeLessThanOrEqual(306)
  })
})

describe('sendSms', () => {
  afterEach(() => vi.unstubAllEnvs())
  it('skips when not configured', async () => {
    vi.stubEnv('TELNYX_API_KEY', '')
    expect((await sendSms('+15550000000', 'hi')).status).toBe('skipped')
  })
  it('posts to Telnyx and returns id', async () => {
    vi.stubEnv('TELNYX_API_KEY', 'test-key')
    vi.stubEnv('TELNYX_FROM_NUMBER', '+15551112222')
    const f = vi.fn(async () => new Response(JSON.stringify({ data: { id: 'msg_1' } }), { status: 200 }))
    const r = await sendSms('+15550000000', 'hello', f as unknown as typeof fetch)
    expect(r).toEqual({ status: 'sent', id: 'msg_1' })
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.telnyx.com/v2/messages')
    expect(JSON.parse(init.body as string)).toMatchObject({ to: '+15550000000', from: '+15551112222', text: 'hello' })
  })
  it('reports provider errors', async () => {
    vi.stubEnv('TELNYX_API_KEY', 'test-key')
    vi.stubEnv('TELNYX_FROM_NUMBER', '+15551112222')
    const f = vi.fn(async () => new Response(JSON.stringify({ errors: [{ detail: 'Invalid destination' }] }), { status: 422 }))
    expect(await sendSms('+1', 'x', f as unknown as typeof fetch)).toEqual({ status: 'failed', detail: 'Invalid destination' })
  })
})
