import { Link } from 'react-router'
import { AlertTriangle, Clock, Lock } from 'lucide-react'
import { hasRole, useOrg } from '@/app/org'
import { cn } from '@/lib/cn'
import { daysUntil, formatDay } from './types'

/** One-line billing notice under the app header: read-only mode, payment past due, or a trial about to end. */
export function BillingBanner() {
  const { current } = useOrg()
  const b = current?.organization.billing
  if (!current || !b) return null
  const canSee = hasRole(current, 'admin')
  const owner = hasRole(current, 'owner')
  const link = canSee && <Link to="/app/settings/billing" className="ml-1 font-semibold underline underline-offset-2">{owner ? 'Manage billing' : 'View billing'}</Link>

  let tone: 'danger' | 'warning' | 'info'
  let icon
  let text: string
  if (b.access === 'read_only') {
    tone = 'danger'
    icon = <Lock className="size-4 shrink-0" />
    const why = b.state === 'past_due' ? 'Payment is past due' : b.state === 'canceled' ? 'The subscription has ended' : 'The free trial has ended'
    const fix = b.state === 'past_due' ? 'update the card on file' : 'choose a plan'
    text = `${why}, so this organization is read-only. Data can be viewed and exported; ${owner ? `${fix} to resume recording.` : 'the owner can renew to resume recording.'}`
  } else if (b.state === 'past_due') {
    tone = 'warning'
    icon = <AlertTriangle className="size-4 shrink-0" />
    text = `Payment is past due. Update the card on file before ${formatDay(b.grace_ends_at)} to keep full access.`
  } else if (b.state === 'trial') {
    const d = daysUntil(b.trial_ends_at)
    if (d === null || d > 7) return null
    tone = 'info'
    icon = <Clock className="size-4 shrink-0" />
    text = `Free trial ends ${d <= 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`} (${formatDay(b.trial_ends_at)}).`
  } else return null

  return (
    <div data-app-chrome data-testid="billing-banner" data-state={b.state} role={tone === 'danger' ? 'alert' : 'status'}
      className={cn('flex shrink-0 items-center gap-2 border-b px-3 py-1.5 text-sm lg:px-4',
        tone === 'danger' ? 'border-absent-ink/15 bg-absent text-absent-ink' : tone === 'warning' ? 'border-late-ink/15 bg-late text-late-ink' : 'border-accent/20 bg-accent-soft text-accent-ink')}>
      {icon}<p className="min-w-0">{text}{link}</p>
    </div>
  )
}
