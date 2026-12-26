import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import type { Enums } from '@/lib/supabase'
import type { BillingSummary } from '@/features/billing/types'
import { sessionAal } from '@/lib/aal'

export interface Membership {
  member_id: string
  role: Enums<'org_role'>
  organization: { id: string; name: string; slug: string; approval_status: Enums<'approval_status'>; timezone: string; logo_path: string | null
    /** Present once the organization is approved. */
    billing: BillingSummary | null }
}
export interface MyContext {
  profile: { id: string; email: string; full_name: string; phone: string | null } | null
  is_platform_admin: boolean
  /** A platform admin whose session still needs two-step verification before admin access applies. */
  admin_mfa_required: boolean
  memberships: Membership[]
  pending_registration: boolean
}

interface AuthState {
  session: Session | null
  ready: boolean
  /** True when the user arrived from a password-recovery link. */
  recovery: boolean
  clearRecovery: () => void
}

const AuthCtx = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [recovery, setRecovery] = useState(false)
  const qc = useQueryClient()

  useEffect(() => {
    consumeServerLinkSession().then(() => supabase.auth.getSession()).then(({ data }) => {
      setSession(data.session)
      setReady(true)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      setReady(true)
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      if (event === 'SIGNED_OUT') qc.clear()
    })
    return () => sub.subscription.unsubscribe()
  }, [qc])

  const value = useMemo(() => ({ session, ready, recovery, clearRecovery: () => setRecovery(false) }), [session, ready, recovery])
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}

/**
 * Links generated server-side (e.g. staff invitations sent with the service role) return tokens in
 * the URL fragment, which the PKCE-configured client ignores. Adopt that session and clean the URL.
 */
async function consumeServerLinkSession() {
  if (!window.location.hash.includes('access_token=')) return
  const params = new URLSearchParams(window.location.hash.slice(1))
  const access_token = params.get('access_token')
  const refresh_token = params.get('refresh_token')
  history.replaceState(null, '', window.location.pathname + window.location.search)
  if (access_token && refresh_token) await supabase.auth.setSession({ access_token, refresh_token })
}

export function useAuth() {
  const ctx = useContext(AuthCtx)
  if (!ctx) throw new Error('useAuth outside AuthProvider')
  return ctx
}

export function useMyContext() {
  const { session } = useAuth()
  return useQuery({
    // The assurance level is part of the key: verifying a second factor changes what the server allows.
    queryKey: ['me', session?.user.id, sessionAal(session)],
    enabled: !!session,
    staleTime: 60_000,
    queryFn: async () => {
      const key = `${CONTEXT_KEY}${session!.user.id}`
      const { data, error } = await supabase.rpc('get_my_context')
      if (error) {
        // Offline at startup: open the app with the last known account so offline check-in still works.
        const cached = localStorage.getItem(key)
        if (cached && (!navigator.onLine || /Failed to fetch|NetworkError|Load failed/i.test(error.message))) return JSON.parse(cached) as MyContext
        throw error
      }
      localStorage.setItem(key, JSON.stringify(data))
      return data as unknown as MyContext
    },
  })
}

const CONTEXT_KEY = 'rc.me.'

export async function signOut() {
  localStorage.removeItem('rc.currentOrg')
  for (const k of Object.keys(localStorage)) if (k.startsWith(CONTEXT_KEY)) localStorage.removeItem(k)
  await supabase.auth.signOut()
}
