export type Interval = 'monthly' | 'annual'

export interface PublicPlan {
  id: string
  name: string
  description: string
  currency: string
  monthly_price_cents: number | null
  annual_price_cents: number | null
  features: string[]
  member_limit: number | null
  organization_limit: number | null
  trial_days: number
  is_featured: boolean
  promo: { label: string; monthly_price_cents: number | null; annual_price_cents: number | null; ends_at: string | null } | null
  /** The interval's current price has been published to Square, so checkout can sell it. */
  purchasable: Record<Interval, boolean>
}
export interface PublicPlans {
  plans: PublicPlan[]
  default_trial_days: number
  support_email: string | null
  support_phone: string | null
}

export type BillingState = 'exempt' | 'not_required' | 'canceling' | 'active' | 'past_due' | 'trial' | 'canceled' | 'expired'
export interface BillingSummary {
  access: 'full' | 'read_only'
  state: BillingState
  trial_ends_at: string | null
  grace_ends_at: string | null
  current_period_end: string | null
  canceled_date: string | null
  plan_name: string | null
}

export interface BillingOverview {
  summary: BillingSummary
  approval_status: string
  can_manage: boolean
  active_members: number
  subscription: {
    plan_id: string | null
    plan_name: string | null
    member_limit: number | null
    billing_interval: Interval | null
    status: 'pending' | 'active' | 'past_due' | 'canceled' | 'paused'
    price_cents: number | null
    currency: string | null
    promo: boolean
    card_brand: string | null
    card_last4: string | null
    card_exp: string | null
    start_date: string | null
    current_period_end: string | null
    canceled_date: string | null
    past_due_since: string | null
    last_synced_at: string | null
  } | null
  payments: { invoice_number: string | null; status: string; amount_cents: number | null; currency: string | null; due_date: string | null; paid_at: string | null; public_url: string | null }[]
}

export type SquareConfig = { configured: false } | { configured: true; application_id: string; location_id: string; environment: 'sandbox' | 'production' }

export function formatMoney(cents: number | null | undefined, currency = 'USD') {
  if (cents === null || cents === undefined) return '—'
  return new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 }).format(cents / 100)
}

/** The price a new subscriber pays for an interval (mirrors chooseVariation on the server). */
export function priceFor(plan: PublicPlan, interval: Interval): { price: number; regular: number | null; promo: boolean } | null {
  const regular = interval === 'monthly' ? plan.monthly_price_cents : plan.annual_price_cents
  const promo = plan.promo && (interval === 'monthly' ? plan.promo.monthly_price_cents : plan.promo.annual_price_cents)
  if (promo !== null && promo !== undefined && plan.promo) return { price: promo, regular, promo: true }
  return regular === null ? null : { price: regular, regular: null, promo: false }
}

/** Percent saved by paying annually, across plans that offer both (null if none). */
export function annualSavings(plans: PublicPlan[]): number | null {
  const pcts = plans.flatMap((p) => (p.monthly_price_cents && p.annual_price_cents ? [1 - p.annual_price_cents / (p.monthly_price_cents * 12)] : []))
  const best = Math.max(...pcts, 0)
  return best >= 0.05 ? Math.round(best * 100) : null
}

export const STATE_LABEL: Record<BillingState, string> = {
  exempt: 'Complimentary', not_required: 'No payment required', canceling: 'Cancels at period end', active: 'Active',
  past_due: 'Payment past due', trial: 'Free trial', canceled: 'Canceled', expired: 'Trial ended',
}
export const STATE_TONE: Record<BillingState, 'success' | 'warning' | 'danger' | 'accent' | 'neutral'> = {
  exempt: 'success', not_required: 'neutral', canceling: 'warning', active: 'success', past_due: 'danger', trial: 'accent', canceled: 'danger', expired: 'danger',
}

export const daysUntil = (iso: string | null, now = Date.now()) => (iso ? Math.ceil((Date.parse(iso) - now) / 86_400_000) : null)

/** Date-only strings ("2026-01-31") are calendar dates; render them without a timezone shift. */
export const formatDay = (iso: string | null | undefined) => {
  if (!iso) return '—'
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date(iso)
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}
