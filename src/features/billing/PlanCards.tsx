import type { ReactNode } from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/lib/cn'
import { annualSavings, formatDay, formatMoney, priceFor, type Interval, type PublicPlan } from './types'

export function IntervalToggle({ value, onChange, plans }: { value: Interval; onChange: (v: Interval) => void; plans: PublicPlan[] }) {
  const save = annualSavings(plans)
  return (
    <div role="radiogroup" aria-label="Billing interval" className="inline-flex rounded-full border border-line bg-subtle p-0.5 text-sm">
      {(['monthly', 'annual'] as const).map((i) => (
        <button key={i} role="radio" aria-checked={value === i} onClick={() => onChange(i)}
          className={cn('h-7 rounded-full px-3 font-medium transition-colors', value === i ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink')}>
          {i === 'monthly' ? 'Monthly' : 'Annual'}
          {i === 'annual' && save && <span className="ml-1.5 text-xs font-semibold text-present-ink">Save {save}%</span>}
        </button>
      ))}
    </div>
  )
}

/** Plan comparison used by the public pricing section and the in-app billing page. */
export function PlanCards({ plans, interval, highlightId, action, compact }: {
  plans: PublicPlan[]
  interval: Interval
  /** Outlined as the current or selected plan. */
  highlightId?: string | null
  action: (plan: PublicPlan) => ReactNode
  compact?: boolean
}) {
  return (
    <div className={cn('grid gap-3', plans.length >= 3 ? 'md:grid-cols-3' : plans.length === 2 ? 'md:grid-cols-2' : '')}>
      {plans.map((p) => {
        const price = priceFor(p, interval)
        const highlighted = highlightId ? highlightId === p.id : p.is_featured
        return (
          <article key={p.id} data-testid="plan-card" aria-label={`${p.name} plan`}
            className={cn('relative flex flex-col rounded-panel border bg-surface', compact ? 'p-4' : 'p-5', highlighted ? 'border-accent ring-1 ring-accent' : 'border-line')}>
            {p.is_featured && <span className="absolute -top-2.5 left-4 rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">Most popular</span>}
            <h3 className="text-base font-semibold text-ink">{p.name}</h3>
            {p.description && <p className="mt-0.5 text-sm text-muted">{p.description}</p>}
            <div className="mt-3 flex items-baseline gap-1.5">
              {price ? (
                <>
                  <span data-testid="plan-price" className="text-3xl font-semibold tracking-tight text-ink tabular">{formatMoney(price.price, p.currency)}</span>
                  <span className="text-sm text-muted">/{interval === 'monthly' ? 'month' : 'year'}</span>
                  {price.promo && price.regular !== null && <s className="text-sm text-faint tabular">{formatMoney(price.regular, p.currency)}</s>}
                </>
              ) : <span className="text-sm text-muted">Not offered {interval === 'monthly' ? 'monthly' : 'annually'}</span>}
            </div>
            {price?.promo && p.promo && (
              <p className="mt-1 text-xs font-medium text-accent-ink">{p.promo.label}{p.promo.ends_at && ` · until ${formatDay(p.promo.ends_at)}`}</p>
            )}
            {interval === 'annual' && price && !price.promo && <p className="mt-1 text-xs text-muted">{formatMoney(Math.round(price.price / 12), p.currency)} per month, billed yearly</p>}
            <ul className="mt-3 flex flex-1 flex-col gap-1.5 text-sm text-ink-2">
              <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-accent" />{p.member_limit ? `Up to ${p.member_limit.toLocaleString()} active members` : 'Unlimited members'}</li>
              {p.features.map((f) => <li key={f} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-accent" />{f}</li>)}
              {p.trial_days > 0 && <li className="flex gap-2 text-muted"><Check className="mt-0.5 size-4 shrink-0 text-faint" />{p.trial_days}-day free trial</li>}
            </ul>
            <div className="mt-4">{action(p)}</div>
          </article>
        )
      })}
    </div>
  )
}
