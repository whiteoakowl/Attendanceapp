import { HttpError } from './http'
import { adminClient } from './supabase'

export function clientIp(req: Request) {
  return req.headers.get('x-nf-client-connection-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
}

/** Throws 429 when the bucket is over its limit (fixed window, stored in Postgres so it works across instances). */
export async function rateLimit(bucket: string, max: number, windowSeconds: number) {
  const { data, error } = await adminClient().rpc('rate_limit_hit', { bucket, max_hits: max, window_seconds: windowSeconds })
  if (error) throw error
  if (!data) throw new HttpError(429, 'Too many attempts. Please wait a few minutes and try again.')
}

/**
 * Verifies a Cloudflare Turnstile token when TURNSTILE_SECRET_KEY is configured. If the site shows the
 * challenge (VITE_TURNSTILE_SITE_KEY) but the secret is missing, requests are refused rather than
 * silently accepted without a check.
 */
export async function verifyTurnstile(token: unknown, ip: string) {
  const secret = process.env.TURNSTILE_SECRET_KEY
  if (!secret) {
    if (process.env.VITE_TURNSTILE_SITE_KEY) {
      console.error('TURNSTILE_SECRET_KEY is missing while VITE_TURNSTILE_SITE_KEY is set')
      throw new HttpError(503, 'Verification is temporarily unavailable. Please try again later.')
    }
    return
  }
  if (typeof token !== 'string' || !token) throw new HttpError(400, 'Please complete the verification check.')
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret, response: token, remoteip: ip }),
  }).then((r) => r.json() as Promise<{ success: boolean }>).catch(() => ({ success: false }))
  if (!res.success) throw new HttpError(400, 'Verification failed. Please try again.')
}
