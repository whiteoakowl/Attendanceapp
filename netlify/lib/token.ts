import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Small signed tokens (HMAC-SHA256) for short-lived public sessions, e.g. a family that entered the
 * absence-form access code. Not JWTs on purpose: no algorithm negotiation, one fixed key, fixed shape.
 */
function secret() {
  const s = process.env.FORM_TOKEN_SECRET
  if (!s || s.length < 32) throw new Error('FORM_TOKEN_SECRET must be set (32+ characters)')
  return s
}
const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url')
const sign = (data: string, key = secret()) => createHmac('sha256', key).update(data).digest()

export function issueToken<T extends object>(purpose: string, payload: T, ttlSeconds: number, now = Date.now(), key?: string) {
  const body = b64(JSON.stringify({ ...payload, p: purpose, exp: Math.floor(now / 1000) + ttlSeconds }))
  return `${body}.${b64(sign(body, key))}`
}

export function verifyToken<T extends object>(purpose: string, token: unknown, now = Date.now(), key?: string): T | null {
  if (typeof token !== 'string' || token.length > 2000) return null
  const [body, sig] = token.split('.')
  if (!body || !sig) return null
  const expected = sign(body, key)
  const given = Buffer.from(sig, 'base64url')
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString()) as T & { p: string; exp: number }
    if (data.p !== purpose || typeof data.exp !== 'number' || data.exp * 1000 < now) return null
    return data
  } catch { return null }
}
