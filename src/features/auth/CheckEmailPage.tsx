import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { MailCheck } from 'lucide-react'
import { AuthLayout } from '@/app/layouts/AuthLayout'
import { Alert, Button } from '@/design-system'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { CAPTCHA_MISSING, useCaptcha } from './Turnstile'

export function CheckEmailPage() {
  const email = (useLocation().state as { email?: string } | null)?.email
  const [status, setStatus] = useState<{ tone: 'success' | 'danger'; msg: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const captcha = useCaptcha()
  const resend = async () => {
    if (!email) return
    if (captcha.missing) return setStatus({ tone: 'danger', msg: CAPTCHA_MISSING })
    setBusy(true)
    const { error } = await supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: `${window.location.origin}/auth/callback`, captchaToken: captcha.token } })
    captcha.reset()
    setBusy(false)
    setStatus(error ? { tone: 'danger', msg: errorMessage(error) } : { tone: 'success', msg: 'Verification email sent again.' })
  }
  return (
    <AuthLayout title="Verify your email" footer={<Link to="/login" className="font-medium text-accent hover:underline">Back to sign in</Link>}>
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="flex size-11 items-center justify-center rounded-full bg-accent-soft text-accent"><MailCheck className="size-5" /></span>
        <p className="text-sm text-ink-2">
          We sent a verification link to {email ? <strong className="font-medium text-ink">{email}</strong> : 'your email address'}.
          Open it to verify your account. Your organization is submitted for review once your email is verified.
        </p>
        {status && <Alert tone={status.tone} className="w-full text-left">{status.msg}</Alert>}
        {email && captcha.element}
        {email && <Button variant="secondary" loading={busy} onClick={resend}>Resend email</Button>}
      </div>
    </AuthLayout>
  )
}
