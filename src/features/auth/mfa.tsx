import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ShieldCheck, Smartphone } from 'lucide-react'
import { AuthLayout } from '@/app/layouts/AuthLayout'
import { signOut, useAuth } from '@/app/auth'
import { Alert, Badge, Button, Field, Input, Modal, Panel, PanelHeader, Spinner, toast } from '@/design-system'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { formatDate } from '@/lib/format'
import { sessionAal } from '@/lib/aal'

/** True when the signed-in user has an authenticator set up but this session has not been verified with it yet. */
export function useNeedsSecondFactor() {
  const { session } = useAuth()
  const q = useQuery({
    queryKey: ['aal', session?.user.id, sessionAal(session)],
    enabled: !!session,
    staleTime: Infinity,
    queryFn: async () => {
      const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      if (error) throw error
      return data.nextLevel === 'aal2' && data.currentLevel !== 'aal2'
    },
  })
  return { loading: q.isLoading, needed: q.data ?? false }
}

const CODE = /^\d{6}$/

function CodeInput({ value, onChange, ...rest }: { value: string; onChange: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return (
    <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="123456" {...rest}
      className="text-center font-mono text-lg tracking-[0.4em]" value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} />
  )
}

/** Second sign-in step: asks for the 6-digit code from the user's authenticator app. */
export function MfaVerifyPage() {
  const { session, ready } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const from = (location.state as { from?: string } | null)?.from ?? '/app'
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const factors = useQuery({
    queryKey: ['mfa-factors', session?.user.id],
    enabled: !!session,
    queryFn: async () => {
      const { data, error } = await supabase.auth.mfa.listFactors()
      if (error) throw error
      return data.totp
    },
  })

  if (ready && !session) return <Navigate to="/login" replace />
  if (session && sessionAal(session) === 'aal2') return <Navigate to={from} replace />

  const factor = factors.data?.[0]
  const verify = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!factor || !CODE.test(code)) return setError('Enter the 6-digit code from your authenticator app.')
    setBusy(true); setError(null)
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code })
    setBusy(false)
    if (error) { setCode(''); return setError(/invalid|expired/i.test(error.message) ? 'That code is not valid. Check the time on your phone and try again.' : errorMessage(error)) }
    await qc.invalidateQueries({ queryKey: ['me'] })
    navigate(from, { replace: true })
  }

  return (
    <AuthLayout title="Two-step verification" description="Enter the 6-digit code from your authenticator app."
      footer={<button type="button" className="font-medium text-accent hover:underline" onClick={() => signOut()}>Sign in as someone else</button>}>
      {factors.isLoading ? <div className="flex justify-center p-6"><Spinner /></div> : !factor ? (
        <Alert tone="warning">No authenticator is set up for this account. <Link to={from} className="font-medium underline">Continue</Link></Alert>
      ) : (
        <form onSubmit={verify} noValidate className="flex flex-col gap-3">
          {error && <Alert tone="danger">{error}</Alert>}
          <Field label="Verification code"><CodeInput value={code} onChange={setCode} autoFocus /></Field>
          <Button type="submit" variant="primary" size="lg" loading={busy} disabled={code.length !== 6} className="w-full">Verify</Button>
          <p className="text-xs text-muted">Lost your phone? Ask a platform administrator to remove your authenticator, then sign in and set it up again.</p>
        </form>
      )}
    </AuthLayout>
  )
}

/** Profile panel: set up, view and remove the authenticator app. */
export function TwoStepPanel() {
  const { session } = useAuth()
  const qc = useQueryClient()
  const [enrolling, setEnrolling] = useState<{ id: string; qr: string; secret: string } | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const factors = useQuery({
    queryKey: ['mfa-factors', session?.user.id],
    enabled: !!session,
    queryFn: async () => {
      const { data, error } = await supabase.auth.mfa.listFactors()
      if (error) throw error
      return data.all
    },
  })
  const verified = factors.data?.filter((f) => f.status === 'verified') ?? []
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['mfa-factors'] }), qc.invalidateQueries({ queryKey: ['me'] }), qc.invalidateQueries({ queryKey: ['aal'] })])

  const start = useMutation({
    mutationFn: async () => {
      // Clear abandoned setups first; Supabase refuses a second unverified factor with the same name.
      for (const f of factors.data ?? []) if (f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id })
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}` })
      if (error) throw error
      return { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret }
    },
    onSuccess: (d) => { setEnrolling(d); setCode(''); setError(null) },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const confirm = useMutation({
    mutationFn: async () => {
      if (!enrolling) return
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: enrolling.id, code })
      if (error) throw error
    },
    onSuccess: async () => { setEnrolling(null); await refresh(); toast.success('Two-step verification is on') },
    onError: (e) => { setCode(''); setError(/invalid|expired/i.test(errorMessage(e)) ? 'That code is not valid. Check the time on your phone and try again.' : errorMessage(e)) },
  })
  const remove = useMutation({
    mutationFn: async (factorId: string) => {
      const { error } = await supabase.auth.mfa.unenroll({ factorId })
      if (error) throw error
      await supabase.auth.refreshSession()
    },
    onSuccess: async () => { await refresh(); toast.success('Authenticator removed') },
    onError: (e) => toast.error(/aal2|AAL2/.test(errorMessage(e)) ? 'Verify with your current code first (sign out and back in), then remove it.' : errorMessage(e)),
  })

  return (
    <Panel id="security">
      <PanelHeader title="Two-step verification" description="Ask for a code from an authenticator app when you sign in." />
      <div className="flex flex-col gap-3 p-4">
        {factors.isLoading ? <Spinner /> : verified.length ? (
          <>
            <p className="flex items-center gap-2 text-sm text-ink-2"><ShieldCheck className="size-4 text-present-ink" /> On — you'll be asked for a code each time you sign in.</p>
            <ul className="divide-y divide-line rounded-panel border border-line">
              {verified.map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="flex items-center gap-2"><Smartphone className="size-4 text-muted" />{f.friendly_name || 'Authenticator app'} <span className="text-xs text-muted">added {formatDate(f.created_at)}</span></span>
                  <Button size="sm" variant="ghost" loading={remove.isPending} onClick={() => remove.mutate(f.id)}>Remove</Button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <p className="text-sm text-ink-2"><Badge>Off</Badge> Use an app such as Google Authenticator, Microsoft Authenticator, 1Password or Authy.</p>
            <Button className="self-start" icon={<ShieldCheck className="size-4" />} loading={start.isPending} onClick={() => start.mutate()}>Set up authenticator</Button>
          </>
        )}
      </div>
      <Modal open={!!enrolling} onOpenChange={(o) => !o && setEnrolling(null)} size="sm" title="Set up your authenticator app"
        footer={<>
          <Button onClick={() => setEnrolling(null)}>Cancel</Button>
          <Button variant="primary" loading={confirm.isPending} disabled={code.length !== 6} onClick={() => confirm.mutate()}>Turn on</Button>
        </>}>
        {enrolling && (
          <div className="flex flex-col gap-3 text-sm">
            <p className="text-ink-2">1. Scan this code with your authenticator app.</p>
            <img src={enrolling.qr} alt="QR code for your authenticator app" className="mx-auto size-44 rounded-panel border border-line bg-white p-2" />
            <p className="text-xs text-muted">Can't scan? Enter this key: <code data-testid="totp-secret" className="font-mono break-all text-ink">{enrolling.secret}</code></p>
            <p className="text-ink-2">2. Enter the 6-digit code it shows.</p>
            {error && <Alert tone="danger">{error}</Alert>}
            <CodeInput value={code} onChange={setCode} aria-label="Verification code" />
          </div>
        )}
      </Modal>
    </Panel>
  )
}

/** Shown on platform-admin pages until the admin's session is verified with a second factor. */
export function AdminMfaRequired() {
  const { session } = useAuth()
  const location = useLocation()
  const factors = useQuery({
    queryKey: ['mfa-factors', session?.user.id],
    enabled: !!session,
    queryFn: async () => {
      const { data, error } = await supabase.auth.mfa.listFactors()
      if (error) throw error
      return data.all
    },
  })
  const hasFactor = factors.data?.some((f) => f.status === 'verified')
  if (factors.isLoading) return <div className="flex justify-center p-10"><Spinner /></div>
  return (
    <div className="flex flex-col gap-4">
      <Alert tone="warning" title="Two-step verification required">
        Platform administration can change every organization's data, so it needs a code from an authenticator app.
        {hasFactor ? ' Verify this session to continue.' : ' Set up an authenticator to continue.'}
      </Alert>
      {hasFactor
        ? <Link to="/mfa" state={{ from: location.pathname }} className="btn-primary self-start">Verify now</Link>
        : <div className="max-w-xl"><TwoStepPanel /></div>}
    </div>
  )
}
