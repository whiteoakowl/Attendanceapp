import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { AuthLayout } from '@/app/layouts/AuthLayout'
import { useAuth } from '@/app/auth'
import { Alert, Button, Field, Input } from '@/design-system'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { CAPTCHA_MISSING, useCaptcha } from './Turnstile'

const schema = z.object({ email: z.email('Enter a valid email'), password: z.string().min(1, 'Enter your password') })

export function LoginPage() {
  const { session } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/app'
  const [error, setError] = useState<string | null>(null)
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null)
  const captcha = useCaptcha()
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema) })

  if (session) return <Navigate to={from} replace />

  const onSubmit = handleSubmit(async (v) => {
    setError(null)
    setUnconfirmed(null)
    if (captcha.missing) return setError(CAPTCHA_MISSING)
    const { error } = await supabase.auth.signInWithPassword({ ...v, options: { captchaToken: captcha.token } })
    captcha.reset()
    if (error) {
      if (/Email not confirmed/i.test(error.message)) setUnconfirmed(v.email)
      return setError(errorMessage(error))
    }
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    if (aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') return navigate('/mfa', { replace: true, state: { from } })
    navigate(from, { replace: true })
  })

  const resend = async () => {
    if (!unconfirmed) return
    if (captcha.missing) return setError(CAPTCHA_MISSING)
    const { error } = await supabase.auth.resend({ type: 'signup', email: unconfirmed, options: { emailRedirectTo: `${window.location.origin}/auth/callback`, captchaToken: captcha.token } })
    captcha.reset()
    setError(error ? errorMessage(error) : null)
    if (!error) navigate('/check-email', { state: { email: unconfirmed } })
  }

  return (
    <AuthLayout
      title="Sign in"
      description="Welcome back."
      footer={<>New here? <Link to="/register" className="font-medium text-accent hover:underline">Create an organization</Link></>}
    >
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        {error && (
          <Alert tone="danger">
            {error}
            {unconfirmed && <button type="button" onClick={resend} className="ml-1 font-medium underline">Resend verification email</button>}
          </Alert>
        )}
        <Field label="Email" error={errors.email?.message}>
          <Input type="email" autoComplete="email" autoFocus {...register('email')} />
        </Field>
        <Field label={<span className="flex justify-between">Password <Link to="/forgot-password" className="font-normal text-accent hover:underline">Forgot?</Link></span>} error={errors.password?.message}>
          <Input type="password" autoComplete="current-password" {...register('password')} />
        </Field>
        {captcha.element}
        <Button type="submit" variant="primary" size="lg" loading={isSubmitting} className="mt-1 w-full">Sign in</Button>
      </form>
    </AuthLayout>
  )
}
