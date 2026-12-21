import { useRef, useState } from 'react'
import { CreditCard, ExternalLink, Receipt, RefreshCw, RotateCcw, XCircle } from 'lucide-react'
import { useCurrentOrg } from '@/app/org'
import { useMyContext } from '@/app/auth'
import {
  Alert, Badge, Button, ConfirmModal, EmptyState, FullPageSpinner, Modal, PageHeader, Panel, PanelHeader,
  Table, TBody, Td, Th, THead, Tr, toast,
} from '@/design-system'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/cn'
import { useBillingAction, useBillingOverview, usePublicPlans, useSquareConfig } from './api'
import { CardField, type CardFieldHandle } from './squareCard'
import { IntervalToggle, PlanCards } from './PlanCards'
import {
  daysUntil, formatDay, formatMoney, priceFor, STATE_LABEL, STATE_TONE,
  type BillingOverview, type Interval, type PublicPlan, type SquareConfig,
} from './types'

const LIVE = ['active', 'pending', 'past_due', 'paused']

export function BillingPage() {
  const { organization } = useCurrentOrg()
  const overview = useBillingOverview(organization.id)
  const plans = usePublicPlans()
  const config = useSquareConfig()
  const run = useBillingAction(organization.id)
  const [interval, setBillingInterval] = useState<Interval>('monthly')
  const [checkout, setCheckout] = useState<PublicPlan | null>(null)
  const [change, setChange] = useState<PublicPlan | null>(null)
  const [showPlans, setShowPlans] = useState(false)
  const [cardOpen, setCardOpen] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  const act = async (label: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(label)
    try {
      await fn()
      if (done) toast.success(done)
      return true
    } catch (e) {
      toast.error(errorMessage(e))
      return false
    } finally {
      setBusy(null)
    }
  }

  if (overview.isLoading || plans.isLoading) return <FullPageSpinner />
  if (overview.error || !overview.data) return <Alert tone="danger" title="Could not load billing">{errorMessage(overview.error)}</Alert>
  const o = overview.data
  const sub = o.subscription
  const live = !!sub && LIVE.includes(sub.status)
  const manage = o.can_manage
  const ready = config.data?.configured === true
  const allPlans = plans.data?.plans ?? []
  const picking = !live || showPlans

  return (
    <>
      <PageHeader title="Subscription & Billing" description={manage ? 'Your plan, payment method and invoices. Payments are processed by Square.' : 'Only the organization owner can change billing.'}
        actions={manage && sub && (
          <Button size="sm" icon={<RefreshCw className="size-3.5" />} loading={busy === 'sync'} onClick={() => act('sync', () => run({ action: 'sync' }), 'Billing refreshed from Square')}>Refresh status</Button>
        )} />

      <div className="flex flex-col gap-3">
        <StateAlert o={o} />
        {manage && config.data && !ready && (
          <Alert tone="warning" title="Online payments are not set up">
            Square credentials have not been configured for this site yet, so subscriptions cannot be started. Contact {plans.data?.support_email ?? 'support'} to subscribe.
          </Alert>
        )}

        <div className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Panel>
            <PanelHeader title="Current plan" actions={<Badge tone={STATE_TONE[o.summary.state]} dot>{STATE_LABEL[o.summary.state]}</Badge>} />
            <div className="grid gap-x-6 gap-y-3 px-4 py-3 sm:grid-cols-3">
              <Fact label="Plan" value={sub?.plan_name ?? (o.summary.state === 'trial' ? 'Free trial' : '—')} testid="billing-plan" />
              <Fact label="Price" value={sub?.price_cents != null ? <>{formatMoney(sub.price_cents, sub.currency ?? 'USD')}<span className="text-muted">/{sub.billing_interval === 'annual' ? 'year' : 'month'}</span>{sub.promo && <Badge tone="accent" className="ml-1.5">Promo</Badge>}</> : '—'} />
              <Fact label={dateLabel(o)} value={dateValue(o)} />
            </div>
            <MemberMeter used={o.active_members} limit={sub && LIVE.includes(sub.status) ? sub.member_limit : null} />
            {manage && live && (
              <div className="flex flex-wrap gap-2 border-t border-line px-4 py-3">
                <Button size="sm" onClick={() => setShowPlans((v) => !v)}>{showPlans ? 'Hide plans' : 'Change plan'}</Button>
                {sub.canceled_date ? (
                  <Button size="sm" icon={<RotateCcw className="size-3.5" />} loading={busy === 'resume'}
                    onClick={() => act('resume', () => run({ action: 'resume' }), 'Your subscription will continue')}>Keep subscription</Button>
                ) : (
                  <Button size="sm" variant="danger-ghost" icon={<XCircle className="size-3.5" />} onClick={() => setConfirmCancel(true)}>Cancel subscription</Button>
                )}
              </div>
            )}
          </Panel>

          <Panel>
            <PanelHeader title="Payment method" />
            <div className="flex flex-col gap-3 px-4 py-3">
              {sub?.card_last4 ? (
                <p className="flex items-center gap-2 text-sm" data-testid="billing-card">
                  <CreditCard className="size-4 text-muted" />
                  <span className="font-medium text-ink">{brand(sub.card_brand)} •••• {sub.card_last4}</span>
                  {sub.card_exp && <span className="text-muted">exp {sub.card_exp}</span>}
                </p>
              ) : <p className="text-sm text-muted">No card on file.</p>}
              {manage && live && <Button size="sm" className="self-start" disabled={!ready} onClick={() => setCardOpen(true)}>Update card</Button>}
              {sub?.last_synced_at && <p className="text-xs text-faint">Last confirmed with Square {new Date(sub.last_synced_at).toLocaleString()}</p>}
            </div>
          </Panel>
        </div>

        {picking && o.approval_status === 'approved' && (
          <Panel>
            <PanelHeader title={live ? 'Change plan' : 'Choose a plan'}
              description={live ? 'A plan change takes effect at the start of your next billing period.' : o.summary.state === 'trial' ? 'Billing starts when your free trial ends. You will not be charged before then.' : undefined}
              actions={<IntervalToggle value={interval} onChange={setBillingInterval} plans={allPlans} />} />
            <div className="p-4">
              {!allPlans.length ? <p className="text-sm text-muted">No plans are available yet.</p> : (
                <PlanCards compact plans={allPlans} interval={interval} highlightId={live ? sub.plan_id : undefined} action={(p) => {
                  const price = priceFor(p, interval)
                  const current = live && sub.plan_id === p.id && sub.billing_interval === interval
                  if (!manage) return null
                  return (
                    <Button className="w-full" variant={p.is_featured ? 'primary' : 'secondary'} disabled={!price || current || !ready || !p.purchasable[interval]}
                      onClick={() => (live ? setChange(p) : setCheckout(p))}>
                      {current ? 'Current plan' : !price ? 'Not offered' : !p.purchasable[interval] ? 'Not yet available' : live ? `Switch to ${p.name}` : `Choose ${p.name}`}
                    </Button>
                  )
                }} />
              )}
            </div>
          </Panel>
        )}

        <Panel>
          <PanelHeader title="Payment history" />
          {!o.payments.length ? (
            <EmptyState icon={<Receipt className="size-5" />} title="No invoices yet" description={live ? 'Invoices appear here once Square bills your subscription.' : undefined} />
          ) : (
            <Table data-testid="billing-payments">
              <THead><tr><Th>Date</Th><Th>Invoice</Th><Th className="text-right">Amount</Th><Th>Status</Th><Th /></tr></THead>
              <TBody>
                {o.payments.map((p, i) => (
                  <Tr key={p.invoice_number ?? i}>
                    <Td className="tabular">{formatDay(p.paid_at ?? p.due_date)}</Td>
                    <Td className="text-muted">{p.invoice_number ?? '—'}</Td>
                    <Td className="text-right tabular">{formatMoney(p.amount_cents, p.currency ?? 'USD')}</Td>
                    <Td><Badge tone={invoiceTone(p.status)}>{invoiceLabel(p.status)}</Badge></Td>
                    <Td className="text-right">{p.public_url && <a href={p.public_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-sm text-accent hover:underline">View<ExternalLink className="size-3" /></a>}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </Panel>
      </div>

      {checkout && ready && (
        <CheckoutModal plan={checkout} interval={interval} o={o} config={config.data as Extract<SquareConfig, { configured: true }>}
          onClose={() => setCheckout(null)}
          onSubmit={async (tokens, key) => { await run({ action: 'subscribe', plan_id: checkout.id, interval, ...tokens, idempotency_key: key }); toast.success(`Subscribed to ${checkout.name}`) }} />
      )}
      {cardOpen && ready && sub && (
        <CardModal config={config.data as Extract<SquareConfig, { configured: true }>} amountCents={sub.price_cents ?? 100} currency={sub.currency ?? 'USD'}
          onClose={() => setCardOpen(false)}
          onSubmit={async (tokens) => { await run({ action: 'update_card', ...tokens }); toast.success('Payment method updated') }} />
      )}
      <ConfirmModal open={!!change} onOpenChange={(v) => !v && setChange(null)} title={`Switch to ${change?.name}?`} confirmLabel="Switch plan" loading={busy === 'change'}
        description={change ? `${formatMoney(priceFor(change, interval)?.price, change.currency)} per ${interval === 'monthly' ? 'month' : 'year'}, starting with your next billing period.` : undefined}
        onConfirm={async () => { if (change && await act('change', () => run({ action: 'change_plan', plan_id: change.id, interval }), 'Plan change scheduled')) { setChange(null); setShowPlans(false) } }} />
      <ConfirmModal open={confirmCancel} onOpenChange={setConfirmCancel} danger title="Cancel subscription?" confirmLabel="Cancel subscription" loading={busy === 'cancel'}
        description="Your plan stays active until the end of the current billing period. After that the organization becomes read-only: data stays available to view and export, but nothing new can be recorded."
        onConfirm={async () => { if (await act('cancel', () => run({ action: 'cancel' }), 'Subscription will cancel at the end of the period')) setConfirmCancel(false) }} />
    </>
  )
}

function StateAlert({ o }: { o: BillingOverview }) {
  const s = o.summary
  if (o.approval_status !== 'approved') return <Alert tone="info" title="Billing opens after approval">Your organization is waiting for approval. You can choose a plan once it is approved.</Alert>
  if (s.access === 'read_only') {
    return (
      <Alert tone="danger" title="Your organization is read-only">
        {s.state === 'past_due' ? 'Payment is past due and the grace period has ended.' : s.state === 'canceled' ? 'The subscription has ended.' : 'The free trial has ended.'}{' '}
        Everyone can still view and export data, but attendance, members and kiosks are paused until {o.can_manage ? (s.state === 'past_due' ? 'you update the card on file' : 'you choose a plan') : 'the owner renews the subscription'}.
      </Alert>
    )
  }
  if (s.state === 'past_due') {
    return <Alert tone="warning" title="Payment past due">Square could not collect the last payment. Update the card on file before {formatDay(s.grace_ends_at)} to avoid read-only mode.</Alert>
  }
  if (s.state === 'trial') {
    const d = daysUntil(s.trial_ends_at)
    return <Alert tone="info" title={`Free trial · ${d} day${d === 1 ? '' : 's'} left`}>Choose a plan before {formatDay(s.trial_ends_at)} to keep full access. Billing starts when the trial ends.</Alert>
  }
  if (s.state === 'canceling') return <Alert tone="warning" title="Subscription cancels at period end">Full access continues until {formatDay(s.canceled_date ?? s.current_period_end)}.</Alert>
  return null
}

function dateLabel(o: BillingOverview) {
  const s = o.summary
  if (s.state === 'trial') return 'Trial ends'
  if (s.state === 'canceling') return 'Access until'
  if (s.state === 'past_due') return 'Grace period ends'
  return 'Next billing date'
}
function dateValue(o: BillingOverview) {
  const s = o.summary
  if (s.state === 'trial') return formatDay(s.trial_ends_at)
  if (s.state === 'canceling') return formatDay(s.canceled_date ?? s.current_period_end)
  if (s.state === 'past_due') return formatDay(s.grace_ends_at)
  return formatDay(o.subscription?.current_period_end ?? o.subscription?.start_date)
}

function Fact({ label, value, testid }: { label: string; value: React.ReactNode; testid?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="mt-0.5 truncate text-base font-semibold text-ink tabular" data-testid={testid}>{value}</p>
    </div>
  )
}

function MemberMeter({ used, limit }: { used: number; limit: number | null }) {
  const pct = limit ? Math.min(1, used / limit) : 0
  return (
    <div className="border-t border-line px-4 py-3">
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-muted">Active members</span>
        <span className="font-medium text-ink tabular" data-testid="billing-members">{used.toLocaleString()}{limit ? ` of ${limit.toLocaleString()}` : ''}</span>
      </div>
      {limit && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-subtle" role="meter" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used} aria-label="Member limit used">
          <div className={cn('h-full rounded-full', pct >= 1 ? 'bg-danger' : pct >= 0.9 ? 'bg-late-ink' : 'bg-accent')} style={{ width: `${pct * 100}%` }} />
        </div>
      )}
    </div>
  )
}

type Tokens = { card_token: string; verification_token: string | null }

function CheckoutModal({ plan, interval, o, config, onClose, onSubmit }: {
  plan: PublicPlan; interval: Interval; o: BillingOverview; config: Extract<SquareConfig, { configured: true }>
  onClose: () => void; onSubmit: (t: Tokens, idempotencyKey: string) => Promise<void>
}) {
  const card = useRef<CardFieldHandle>(null)
  const { data: me } = useMyContext()
  // One key per checkout attempt: a retried request after a network drop cannot create a second subscription.
  const [key] = useState(() => crypto.randomUUID())
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const price = priceFor(plan, interval)!
  const trialEnd = o.summary.state === 'trial' ? o.summary.trial_ends_at : null
  const submit = async () => {
    setWorking(true)
    setError(null)
    try {
      const tokens = await card.current!.tokenize({ amountCents: price.price, currency: plan.currency, contactName: me?.profile?.full_name, email: me?.profile?.email })
      await onSubmit(tokens, key)
      onClose()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setWorking(false)
    }
  }
  return (
    <Modal open onOpenChange={(v) => !v && !working && onClose()} title={`Subscribe to ${plan.name}`}
      footer={<>
        <Button onClick={onClose} disabled={working}>Cancel</Button>
        <Button variant="primary" loading={working} onClick={submit}>{trialEnd ? 'Start subscription' : `Pay ${formatMoney(price.price, plan.currency)}`}</Button>
      </>}>
      <div className="flex flex-col gap-3">
        <dl className="grid grid-cols-2 gap-y-1 rounded-panel bg-subtle px-3 py-2 text-sm">
          <dt className="text-muted">Plan</dt><dd className="text-right font-medium">{plan.name} · {interval === 'monthly' ? 'Monthly' : 'Annual'}</dd>
          <dt className="text-muted">Price</dt><dd className="text-right font-medium tabular">{formatMoney(price.price, plan.currency)}/{interval === 'monthly' ? 'month' : 'year'}</dd>
          <dt className="text-muted">First charge</dt><dd className="text-right font-medium">{trialEnd ? formatDay(trialEnd) : 'Today'}</dd>
        </dl>
        {price.promo && <p className="text-xs text-muted">Promotional price applies for as long as this subscription stays active.</p>}
        <CardField ref={card} applicationId={config.application_id} locationId={config.location_id} environment={config.environment} />
        {error && <Alert tone="danger">{error}</Alert>}
        <p className="text-xs text-muted">The subscription renews automatically each {interval === 'monthly' ? 'month' : 'year'} until you cancel. You can cancel any time from this page.</p>
      </div>
    </Modal>
  )
}

function CardModal({ config, amountCents, currency, onClose, onSubmit }: {
  config: Extract<SquareConfig, { configured: true }>; amountCents: number; currency: string; onClose: () => void; onSubmit: (t: Tokens) => Promise<void>
}) {
  const card = useRef<CardFieldHandle>(null)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async () => {
    setWorking(true)
    setError(null)
    try {
      await onSubmit(await card.current!.tokenize({ amountCents, currency }))
      onClose()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setWorking(false)
    }
  }
  return (
    <Modal open onOpenChange={(v) => !v && !working && onClose()} title="Update payment method" size="sm"
      footer={<><Button onClick={onClose} disabled={working}>Cancel</Button><Button variant="primary" loading={working} onClick={submit}>Save card</Button></>}>
      <div className="flex flex-col gap-3">
        <CardField ref={card} applicationId={config.application_id} locationId={config.location_id} environment={config.environment} />
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Modal>
  )
}

const brand = (b: string | null) => (b ? b.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).replace('American Express', 'Amex') : 'Card')
const invoiceTone = (s: string) => (s === 'PAID' ? 'success' : ['UNPAID', 'SCHEDULED', 'PAYMENT_PENDING', 'DRAFT'].includes(s) ? 'neutral' : s === 'PARTIALLY_PAID' ? 'warning' : 'danger')
const invoiceLabel = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())
