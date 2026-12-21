import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { AuthLayout } from '@/app/layouts/AuthLayout'
import { signOut, useAuth } from '@/app/auth'
import { Alert, Button, Field, FullPageSpinner, Input, toast } from '@/design-system'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { ROLE_LABELS } from '@/lib/format'
import { password } from '../auth/schemas'

interface InviteInfo { organization_name: string; email: string; role: keyof typeof ROLE_LABELS; valid: boolean }

export function AcceptInvitePage() {
  const { token = '' } = useParams()
  const { session, ready } = useAuth()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const invite = useQuery({
    queryKey: ['invite', token],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_invite', { token })
      if (error) throw error
      return data as unknown as InviteInfo | null
    },
  })

  if (!ready || invite.isLoading) return <FullPageSpinner />
  const inv = invite.data
  if (!inv || !inv.valid) {
    return (
      <AuthLayout title="Invitation unavailable" footer={<Link to="/login" className="font-medium text-accent hover:underline">Go to sign in</Link>}>
        <Alert tone="warning">This invitation link is invalid, has expired, or was already used. Ask your administrator for a new one.</Alert>
      </AuthLayout>
    )
  }

  const accept = async (newPassword?: string) => {
    setBusy(true)
    setError(null)
    if (newPassword) {
      const { error } = await supabase.auth.updateUser({ password: newPassword, data: { needs_password: false } })
      if (error) { setBusy(false); return setError(errorMessage(error)) }
    }
    const { data: orgId, error } = await supabase.rpc('accept_invite', { token })
    setBusy(false)
    if (error) return setError(errorMessage(error))
    localStorage.setItem('rc.currentOrg', orgId as string)
    await qc.invalidateQueries({ queryKey: ['me'] })
    toast.success(`You joined ${inv.organization_name}`)
    navigate('/app', { replace: true })
  }

  const title = `Join ${inv.organization_name}`
  const desc = <>You've been invited as <strong className="font-medium text-ink">{ROLE_LABELS[inv.role]}</strong> using {inv.email}.</>

  if (!session) {
    return (
      <AuthLayout title={title} description={desc}>
        <SignUpForInvite email={inv.email} token={token} />
      </AuthLayout>
    )
  }

  if (session.user.email?.toLowerCase() !== inv.email.toLowerCase()) {
    return (
      <AuthLayout title={title} description={desc}>
        <Alert tone="warning">You're signed in as {session.user.email}. Sign out and sign in as {inv.email} to accept this invitation.</Alert>
        <Button className="mt-4 w-full" onClick={() => void signOut()}>Sign out</Button>
      </AuthLayout>
    )
  }

  const needsPassword = session.user.user_metadata?.needs_password === true
  return (
    <AuthLayout title={title} description={desc}>
      {error && <Alert tone="danger" className="mb-3">{error}</Alert>}
      {needsPassword ? <SetPasswordAndAccept busy={busy} onSubmit={(p) => accept(p)} /> : (
        <Button variant="primary" size="lg" className="w-full" loading={busy} onClick={() => accept()}>Accept invitation</Button>
      )}
    </AuthLayout>
  )
}

function SetPasswordAndAccept({ busy, onSubmit }: { busy: boolean; onSubmit: (p: string) => void }) {
  const schema = z.object({ password, confirm: z.string() }).refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' })
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(schema) })
  return (
    <form onSubmit={handleSubmit((v) => onSubmit(v.password))} noValidate className="flex flex-col gap-3">
      <Field label="Choose a password" error={errors.password?.message} hint="8+ characters with a letter and a number.">
        <Input type="password" autoComplete="new-password" autoFocus {...register('password')} />
      </Field>
      <Field label="Confirm password" error={errors.confirm?.message}><Input type="password" autoComplete="new-password" {...register('confirm')} /></Field>
      <Button type="submit" variant="primary" size="lg" loading={busy} className="w-full">Set password & join</Button>
    </form>
  )
}

function SignUpForInvite({ email, token }: { email: string; token: string }) {
  const navigate = useNavigate()
  const [mode, setMode] = useState<'signup' | 'signin'>('signup')
  const [error, setError] = useState<string | null>(null)
  const schema = z.object({ full_name: mode === 'signup' ? z.string().trim().min(2, 'Enter your name') : z.string().optional(), password: mode === 'signup' ? password : z.string().min(1, 'Enter your password') })
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema) })
  const onSubmit = handleSubmit(async (v) => {
    setError(null)
    if (mode === 'signin') {
      const { error } = await supabase.auth.signInWithPassword({ email, password: v.password })
      if (error) setError(errorMessage(error))
      return
    }
    const { error } = await supabase.auth.signUp({
      email, password: v.password,
      options: { emailRedirectTo: `${window.location.origin}/invite/${token}`, data: { full_name: v.full_name } },
    })
    if (error) return setError(errorMessage(error))
    navigate('/check-email', { state: { email } })
  })
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      {error && <Alert tone="danger">{error}</Alert>}
      <Field label="Email"><Input value={email} readOnly disabled /></Field>
      {mode === 'signup' && <Field label="Your name" error={errors.full_name?.message}><Input autoComplete="name" autoFocus {...register('full_name')} /></Field>}
      <Field label="Password" error={errors.password?.message} hint={mode === 'signup' ? '8+ characters with a letter and a number.' : undefined}>
        <Input type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} {...register('password')} />
      </Field>
      <Button type="submit" variant="primary" size="lg" loading={isSubmitting} className="w-full">{mode === 'signup' ? 'Create account' : 'Sign in'}</Button>
      <button type="button" className="text-sm text-accent hover:underline" onClick={() => setMode(mode === 'signup' ? 'signin' : 'signup')}>
        {mode === 'signup' ? 'I already have an account' : 'Create a new account instead'}
      </button>
    </form>
  )
}
