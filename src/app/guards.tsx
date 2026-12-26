import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { ShieldOff } from 'lucide-react'
import { Alert, Button, EmptyState, FullPageSpinner, Panel } from '@/design-system'
import { errorMessage } from '@/lib/errors'
import { useAuth, useMyContext } from './auth'
import { hasRole, OrgProvider, useOrg } from './org'
import { AccountStatusPage } from '@/features/onboarding/AccountStatusPage'
import { AdminMfaRequired, useNeedsSecondFactor } from '@/features/auth/mfa'

export function RequireSession({ children }: { children: ReactNode }) {
  const { session, ready } = useAuth()
  const location = useLocation()
  if (!ready) return <FullPageSpinner />
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  return <>{children}</>
}

/** Loads the user's context and decides what they may see. */
export function AppGate({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const me = useMyContext()
  const location = useLocation()
  const mfa = useNeedsSecondFactor()
  if (me.isLoading || mfa.loading) return <FullPageSpinner />
  if (mfa.needed) return <Navigate to="/mfa" replace state={{ from: location.pathname + location.search }} />
  if (me.error || !me.data) {
    return (
      <div className="mx-auto max-w-md p-6">
        <Alert tone="danger" title="Could not load your account">
          {navigator.onLine ? errorMessage(me.error) : 'You are offline. Connect to the internet to load your account.'}
        </Alert>
        <Button className="mt-3" onClick={() => me.refetch()}>Retry</Button>
      </div>
    )
  }
  if (session?.user.user_metadata?.needs_password) return <Navigate to="/reset-password" replace />
  const { memberships } = me.data
  const is_platform_admin = me.data.is_platform_admin || me.data.admin_mfa_required
  const onAdmin = location.pathname.startsWith('/app/admin')

  if (!memberships.length) {
    if (!is_platform_admin) return <Navigate to="/onboarding" replace />
    if (!onAdmin) return <Navigate to="/app/admin/organizations" replace />
  }
  return (
    <OrgProvider memberships={memberships}>
      <ApprovalGate bypass={is_platform_admin && onAdmin}>{children}</ApprovalGate>
    </OrgProvider>
  )
}

function ApprovalGate({ bypass, children }: { bypass: boolean; children: ReactNode }) {
  const { current } = useOrg()
  if (!bypass && current && current.organization.approval_status !== 'approved') return <AccountStatusPage />
  return <>{children}</>
}

export function RequireRole({ min, children }: { min: 'viewer' | 'staff' | 'admin' | 'owner'; children: ReactNode }) {
  const { current } = useOrg()
  if (!hasRole(current, min)) return <NoAccess />
  return <>{children}</>
}

export function RequirePlatformAdmin({ children }: { children: ReactNode }) {
  const { data } = useMyContext()
  if (data?.admin_mfa_required) return <AdminMfaRequired />
  if (!data?.is_platform_admin) return <NoAccess />
  return <>{children}</>
}

function NoAccess() {
  return (
    <Panel>
      <EmptyState icon={<ShieldOff className="size-5" />} title="You don't have access to this page" description="Ask an administrator of your organization if you need access." />
    </Panel>
  )
}
