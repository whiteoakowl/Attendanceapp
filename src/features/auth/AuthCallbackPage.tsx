import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router'
import { AuthLayout } from '@/app/layouts/AuthLayout'
import { useAuth } from '@/app/auth'
import { Alert, FullPageSpinner } from '@/design-system'

/** Landing page for email-verification links. supabase-js exchanges the code automatically. */
export function AuthCallbackPage() {
  const { session, ready } = useAuth()
  const params = new URLSearchParams(window.location.search + window.location.hash.replace('#', '&'))
  const urlError = params.get('error_description')
  const [timedOut, setTimedOut] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setTimedOut(true), 4000)
    return () => clearTimeout(t)
  }, [])

  if (session) return <Navigate to="/app" replace />
  if (urlError || (ready && timedOut)) {
    return (
      <AuthLayout title="Email verification" footer={<Link to="/login" className="font-medium text-accent hover:underline">Go to sign in</Link>}>
        {urlError ? (
          <Alert tone="danger" title="This link could not be used">{urlError.replace(/\+/g, ' ')}. Links expire after use or after 24 hours — sign in to request a new one.</Alert>
        ) : (
          <Alert tone="success" title="Email verified">If you opened this link on a different device or browser, sign in to continue.</Alert>
        )}
      </AuthLayout>
    )
  }
  return <FullPageSpinner label="Verifying…" />
}
