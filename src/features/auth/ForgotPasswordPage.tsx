import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Link } from 'react-router'
import { AuthLayout } from '@/app/layouts/AuthLayout'
import { Alert, Button, Field, Input } from '@/design-system'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { CAPTCHA_MISSING, useCaptcha } from './Turnstile'

export function ForgotPasswordPage() {
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const captcha = useCaptcha()
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(z.object({ email: z.email('Enter a valid email') })) })
  const onSubmit = handleSubmit(async ({ email }) => {
    setError(null)
    if (captcha.missing) return setError(CAPTCHA_MISSING)
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password`, captchaToken: captcha.token })
    captcha.reset()
    if (error) return setError(errorMessage(error))
    setSent(true)
  })
  return (
    <AuthLayout title="Reset your password" description="We'll email you a link to choose a new password." footer={<Link to="/login" className="font-medium text-accent hover:underline">Back to sign in</Link>}>
      {sent ? (
        <Alert tone="success">If an account exists for that email, a reset link is on its way.</Alert>
      ) : (
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
          {error && <Alert tone="danger">{error}</Alert>}
          <Field label="Email" error={errors.email?.message}><Input type="email" autoComplete="email" autoFocus {...register('email')} /></Field>
          {captcha.element}
          <Button type="submit" variant="primary" size="lg" loading={isSubmitting} className="w-full">Send reset link</Button>
        </form>
      )}
    </AuthLayout>
  )
}
