import { AuthLayout } from '@/app/layouts/AuthLayout'
import { Alert } from '@/design-system'

/**
 * Placeholder legal pages. The operator must replace this text with terms and a privacy policy
 * reviewed by counsel before launch (student data may be subject to FERPA/COPPA/state law).
 */
export function LegalPage({ kind }: { kind: 'terms' | 'privacy' }) {
  return (
    <AuthLayout wide title={kind === 'terms' ? 'Terms of Service' : 'Privacy Policy'}>
      <Alert tone="warning" title="Draft placeholder">
        The final {kind === 'terms' ? 'Terms of Service' : 'Privacy Policy'} has not been published yet. It must be written and reviewed before this service launches.
      </Alert>
    </AuthLayout>
  )
}
