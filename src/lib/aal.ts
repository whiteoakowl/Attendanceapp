import type { Session } from '@supabase/supabase-js'

/** Assurance level of a session, read from its access token: aal2 means a second factor was verified. */
export function sessionAal(session: Session | null): 'aal1' | 'aal2' | null {
  if (!session) return null
  try {
    const part = session.access_token.split('.')[1] ?? ''
    const payload = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { aal?: string }
    return payload.aal === 'aal2' ? 'aal2' : 'aal1'
  } catch {
    return 'aal1'
  }
}
