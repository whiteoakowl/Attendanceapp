import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../src/lib/database.types'
import { invoiceIsPastDue, invoiceRow, square, squareConfig, subscriptionRow, type SquareInvoice, type SquareSubscription } from './square'

type Db = SupabaseClient<Database>

/**
 * Re-reads an organization's subscription, card and invoices from the Square API and stores them.
 * This is the only way subscription state changes: webhooks and the billing page both call it, so
 * the database always reflects what Square reports, never what a browser or webhook body claims.
 */
export async function refreshFromSquare(db: Db, organizationId: string) {
  const { data: row, error } = await db.from('subscriptions').select('*').eq('organization_id', organizationId).maybeSingle()
  if (error) throw error
  if (!row?.square_subscription_id) return null

  const { subscription } = await square<{ subscription: SquareSubscription }>('GET', `/v2/subscriptions/${encodeURIComponent(row.square_subscription_id)}`)
  const invoices = row.square_customer_id ? await listInvoices(row.square_customer_id) : []
  const mine = invoices.filter((i) => !i.subscription_id || i.subscription_id === subscription.id)

  if (mine.length) {
    const { error: e } = await db.from('billing_payments').upsert(mine.map((i) => invoiceRow(i, organizationId)), { onConflict: 'square_invoice_id' })
    if (e) throw e
  }
  const overdue = mine.some((i) => invoiceIsPastDue(i))
  const pastDueSince = overdue ? row.past_due_since ?? new Date().toISOString() : null
  const update: Record<string, unknown> = subscriptionRow(subscription, pastDueSince)

  if (subscription.card_id && (subscription.card_id !== row.square_card_id || !row.card_last4)) {
    try {
      const { card } = await square<{ card: { card_brand?: string; last_4?: string; exp_month?: number; exp_year?: number } }>('GET', `/v2/cards/${encodeURIComponent(subscription.card_id)}`)
      Object.assign(update, cardColumns(card))
    } catch (e) { console.error('Card lookup failed', e) }
  }
  // The plan follows the variation Square bills (e.g. after a plan change).
  if (subscription.plan_variation_id && subscription.plan_variation_id !== row.square_variation_id) {
    const plan = await planForVariation(db, subscription.plan_variation_id)
    if (plan) Object.assign(update, plan)
  }
  const { error: e2 } = await db.from('subscriptions').update(update as never).eq('organization_id', organizationId)
  if (e2) throw e2
  return update
}

export function cardColumns(card: { card_brand?: string; last_4?: string; exp_month?: number; exp_year?: number }) {
  return {
    card_brand: card.card_brand ? card.card_brand.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : null,
    card_last4: card.last_4 && /^\d{4}$/.test(card.last_4) ? card.last_4 : null,
    card_exp: card.exp_month && card.exp_year ? `${String(card.exp_month).padStart(2, '0')}/${String(card.exp_year).slice(-2)}` : null,
  }
}

async function listInvoices(customerId: string) {
  const { locationId } = squareConfig()
  const res = await square<{ invoices?: SquareInvoice[] }>('POST', '/v2/invoices/search', {
    query: { filter: { location_ids: [locationId], customer_ids: [customerId] }, sort: { field: 'INVOICE_SORT_DATE', order: 'DESC' } },
    limit: 50,
  })
  return res.invoices ?? []
}

/** Finds which plan + interval + price a Square variation id belongs to. */
export async function planForVariation(db: Db, variationId: string) {
  const { data } = await db.from('subscription_plans').select('id, currency, square_variations')
  for (const p of data ?? []) {
    const vars = (p.square_variations ?? {}) as Record<string, { id: string; price: number }>
    for (const [key, v] of Object.entries(vars)) {
      if (v?.id === variationId) {
        return { plan_id: p.id, billing_interval: key.endsWith('annual') ? 'annual' : 'monthly', price_cents: v.price, currency: p.currency, promo: key.startsWith('promo_') }
      }
    }
  }
  return null
}

/** Organization for a Square subscription or customer id (webhook routing). */
export async function organizationFor(db: Db, ids: { subscriptionId?: string | null; customerId?: string | null }) {
  if (ids.subscriptionId) {
    const { data } = await db.from('subscriptions').select('organization_id').eq('square_subscription_id', ids.subscriptionId).maybeSingle()
    if (data) return data.organization_id
  }
  if (ids.customerId) {
    const { data } = await db.from('subscriptions').select('organization_id').eq('square_customer_id', ids.customerId).maybeSingle()
    if (data) return data.organization_id
  }
  return null
}

/**
 * Trial end once a plan is chosen. A plan with a longer trial than the default extends it (counted from
 * when the trial began); it never shortens a trial the organization already has.
 */
export function planTrialEnd(startedAt: string | null, endsAt: string | null, planDays: number | null): string | null {
  if (planDays === null || !startedAt) return endsAt
  const planEnd = Date.parse(startedAt) + planDays * 86_400_000
  return endsAt && Date.parse(endsAt) >= planEnd ? endsAt : new Date(planEnd).toISOString()
}

/** First charge waits until the free trial ends (date in the organization's time zone). */
export function trialStartDate(trialEndsAt: string | null, tz: string, now = new Date()) {
  if (!trialEndsAt || Date.parse(trialEndsAt) <= now.getTime()) return null
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(trialEndsAt))
}
