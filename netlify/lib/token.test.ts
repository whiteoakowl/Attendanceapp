import { describe, expect, it } from 'vitest'
import { issueToken, verifyToken } from './token'

const KEY = 'k'.repeat(40)
describe('signed tokens', () => {
  it('round-trips and checks purpose', () => {
    const t = issueToken('absence', { org: 'o1' }, 60, Date.now(), KEY)
    expect(verifyToken<{ org: string }>('absence', t, Date.now(), KEY)?.org).toBe('o1')
    expect(verifyToken('kiosk', t, Date.now(), KEY)).toBeNull()
  })
  it('rejects expired, tampered and wrong-key tokens', () => {
    const t = issueToken('absence', { org: 'o1' }, 60, Date.now(), KEY)
    expect(verifyToken('absence', t, Date.now() + 61_000, KEY)).toBeNull()
    const [body, sig] = t.split('.')
    const forged = Buffer.from(JSON.stringify({ org: 'o2', p: 'absence', exp: 9e9 })).toString('base64url')
    expect(verifyToken('absence', `${forged}.${sig}`, Date.now(), KEY)).toBeNull()
    expect(verifyToken('absence', `${body}.${sig}`, Date.now(), 'x'.repeat(40))).toBeNull()
    expect(verifyToken('absence', 'garbage', Date.now(), KEY)).toBeNull()
  })
})
