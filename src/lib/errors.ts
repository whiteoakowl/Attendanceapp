/** Turns Supabase/PostgREST/Auth errors into short, user-safe messages. */
export function errorMessage(err: unknown): string {
  if (!err) return 'Something went wrong.'
  if (typeof err === 'string') return err
  const e = err as { message?: string; code?: string; status?: number }
  const msg = e.message ?? ''
  if (e.code === '42501' && /permission denied/i.test(msg)) return 'You do not have permission to do that.'
  // Writes are refused by row-level security when the organization is read-only (billing lapsed) or the role is too low.
  if (/row-level security/i.test(msg)) return 'This change is not allowed. Your role may not permit it, or the organization is read-only because its subscription is inactive.'
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'Cannot reach the server. Check your internet connection.'
  if (/Invalid login credentials/i.test(msg)) return 'Email or password is incorrect.'
  if (/Email not confirmed/i.test(msg)) return 'Please verify your email address first — check your inbox.'
  if (/User already registered/i.test(msg)) return 'An account with this email already exists. Try signing in.'
  if (/rate limit/i.test(msg)) return 'Too many attempts. Please wait a minute and try again.'
  return msg || 'Something went wrong.'
}
