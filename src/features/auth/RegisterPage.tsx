import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useForm, type UseFormRegister } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useNavigate } from 'react-router'
import { AuthLayout } from '@/app/layouts/AuthLayout'
import { Alert, Button, Field, Input } from '@/design-system'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { browserTimezone } from '@/lib/timezones'
import { registerSchema, toRegistration, type OrgValues, type RegisterValues } from './schemas'
import { OrgFields, TermsCheckbox } from './OrgFields'
import { CAPTCHA_MISSING, useCaptcha } from './Turnstile'

export function RegisterPage() {
  const navigate = useNavigate()
  const [serverError, setServerError] = useState<string | null>(null)
  const captcha = useCaptcha()
  // Spam signals checked by the server when the account is created: a field people never see, and how
  // long the form took to fill in. Neither affects real visitors.
  const startedAt = useRef(0)
  useEffect(() => { startedAt.current = performance.now() }, [])
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { country: 'US', timezone: browserTimezone(), sms_opt_in: false, terms_accepted: false, organization_type: '' },
  })

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    const spam = { hp: String(new FormData(e.currentTarget).get('company_url') ?? ''), elapsed_ms: Math.round(e.timeStamp - startedAt.current) }
    return submit(spam)(e)
  }
  const submit = (spam: { hp: string; elapsed_ms: number }) => handleSubmit(async ({ email, password, confirm_password: _c, ...org }) => {
    setServerError(null)
    if (captcha.missing) return setServerError(CAPTCHA_MISSING)
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
        captchaToken: captcha.token,
        data: {
          full_name: org.admin_name,
          registration: { ...toRegistration(org), ...spam },
        },
      },
    })
    captcha.reset()
    if (error) return setServerError(errorMessage(error))
    // Supabase returns a user with no identities when the email already exists (to avoid account enumeration).
    if (data.user && data.user.identities?.length === 0) {
      return setServerError('An account with this email already exists. Sign in instead, or reset your password.')
    }
    navigate('/check-email', { state: { email } })
  })

  const r = register as unknown as UseFormRegister<OrgValues>
  return (
    <AuthLayout
      wide
      title="Create your organization"
      description="Set up your account. New organizations are reviewed before they're activated — usually within one business day."
      footer={<>Already have an account? <Link to="/login" className="font-medium text-accent hover:underline">Sign in</Link></>}
    >
      <form onSubmit={onSubmit} noValidate className="flex flex-col">
        {serverError && <Alert tone="danger" className="mb-4">{serverError}</Alert>}
        <OrgFields register={r} errors={errors} />
        <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label>Company website (leave empty)<input type="text" name="company_url" tabIndex={-1} autoComplete="off" /></label>
        </div>
        <fieldset className="mt-5 grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 text-xs font-semibold tracking-wider text-faint uppercase">Sign-in</legend>
          <Field label="Email" required error={errors.email?.message} className="sm:col-span-2">
            <Input type="email" autoComplete="email" {...register('email')} />
          </Field>
          <Field label="Password" required error={errors.password?.message} hint="8+ characters with a letter and a number.">
            <Input type="password" autoComplete="new-password" {...register('password')} />
          </Field>
          <Field label="Confirm password" required error={errors.confirm_password?.message}>
            <Input type="password" autoComplete="new-password" {...register('confirm_password')} />
          </Field>
        </fieldset>
        <div className="mt-5 flex flex-col gap-3">
          <TermsCheckbox register={r} error={errors.terms_accepted?.message} />
          {captcha.element}
          <Button type="submit" variant="primary" size="lg" loading={isSubmitting} className="w-full">Create account</Button>
        </div>
      </form>
    </AuthLayout>
  )
}
