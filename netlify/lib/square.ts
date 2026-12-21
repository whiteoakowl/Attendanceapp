import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { HttpError } from './http'

/**
 * Minimal Square REST client (Customers, Cards, Subscriptions, Invoices, Catalog) and webhook
 * verification. Server-only: the access token and webhook signature key never reach the browser.
 *
 * Env: SQUARE_ACCESS_TOKEN, SQUARE_ENVIRONMENT (sandbox|production), SQUARE_LOCATION_ID,
 *      SQUARE_WEBHOOK_SIGNATURE_KEY, SQUARE_WEBHOOK_URL (exact notification URL configured in Square),
 *      SQUARE_VERSION (optional API version), SQUARE_API_BASE (optional override, used by tests).
 */
export function squareConfig() {
  const token = process.env.SQUARE_ACCESS_TOKEN
  const locationId = process.env.SQUARE_LOCATION_ID
  if (!token || !locationId) throw new HttpError(503, 'Online payments are not configured yet. Contact support.')
  const env = process.env.SQUARE_ENVIRONMENT === 'production' ? 'production' : 'sandbox'
  const base = process.env.SQUARE_API_BASE ?? (env === 'production' ? 'https://connect.squareup.com' : 'https://connect.squareupsandbox.com')
  return { token, locationId, env, base: base.replace(/\/$/, ''), version: process.env.SQUARE_VERSION ?? '2025-01-23' }
}

export class SquareError extends Error {
  constructor(public status: number, public errors: { code?: string; detail?: string; category?: string; field?: string }[]) {
    super(errors.map((e) => e.detail ?? e.code).join('; ') || `Square request failed (${status})`)
  }
}

export async function square<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const c = squareConfig()
  let res: Response
  try {
    res = await fetch(`${c.base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${c.token}`, 'Square-Version': c.version, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (e) {
    console.error('Square unreachable', e)
    throw new HttpError(502, 'The payment service could not be reached. Please try again.')
  }
  const data = (await res.json().catch(() => ({}))) as T & { errors?: SquareError['errors'] }
  if (!res.ok || data.errors?.length) throw new SquareError(res.status, data.errors ?? [])
  return data
}

/** Turns a Square error into a message safe to show (card declines are shown; internals are not). */
export function squareHttpError(e: unknown): HttpError {
  if (e instanceof HttpError) return e
  if (e instanceof SquareError) {
    const card = e.errors.find((x) => x.category === 'PAYMENT_METHOD_ERROR')
    if (card) return new HttpError(402, CARD_MESSAGES[card.code ?? ''] ?? 'The card was declined. Try another card.')
    if (e.status === 400 && e.errors.some((x) => x.category === 'INVALID_REQUEST_ERROR')) {
      console.error('Square invalid request', e.errors)
      return new HttpError(400, 'The payment request was not accepted. Check the card details and try again.')
    }
    console.error('Square error', e.status, e.errors)
    return new HttpError(502, 'The payment service returned an error. Please try again.')
  }
  console.error(e)
  return new HttpError(500, 'Something went wrong. Please try again.')
}

const CARD_MESSAGES: Record<string, string> = {
  CARD_DECLINED: 'The card was declined. Try another card or contact your bank.',
  CVV_FAILURE: 'The security code (CVV) is not correct.',
  ADDRESS_VERIFICATION_FAILURE: 'The postal code does not match the card.',
  INVALID_EXPIRATION: 'The expiration date is not valid.',
  GENERIC_DECLINE: 'The card was declined. Try another card or contact your bank.',
  INSUFFICIENT_FUNDS: 'The card has insufficient funds.',
  CARD_EXPIRED: 'The card has expired.',
  INVALID_CARD: 'The card number is not valid.',
}

export const idempotencyKey = () => randomUUID()

// ---------------------------------------------------------------------
// Webhooks
// ---------------------------------------------------------------------
/** Square signs `notificationUrl + rawBody` with HMAC-SHA256 (base64) in x-square-hmacsha256-signature. */
export function verifyWebhookSignature(rawBody: string, signature: string | null, notificationUrl: string, key: string) {
  if (!signature || !key) return false
  const expected = createHmac('sha256', key).update(notificationUrl + rawBody).digest()
  let given: Buffer
  try { given = Buffer.from(signature, 'base64') } catch { return false }
  return given.length === expected.length && timingSafeEqual(given, expected)
}

// ---------------------------------------------------------------------
// Mapping Square objects to our rows
// ---------------------------------------------------------------------
export interface SquareSubscription {
  id: string
  status: 'PENDING' | 'ACTIVE' | 'CANCELED' | 'DEACTIVATED' | 'PAUSED'
  plan_variation_id?: string
  customer_id?: string
  card_id?: string
  start_date?: string
  charged_through_date?: string
  canceled_date?: string
  location_id?: string
}

export interface SquareInvoice {
  id: string
  invoice_number?: string
  status: string
  subscription_id?: string
  primary_recipient?: { customer_id?: string }
  payment_requests?: { due_date?: string; computed_amount_money?: { amount: number; currency: string }; total_completed_amount_money?: { amount: number; currency: string } }[]
  public_url?: string
  updated_at?: string
}

export function mapSubscriptionStatus(s: SquareSubscription['status']): 'pending' | 'active' | 'canceled' | 'paused' {
  return s === 'ACTIVE' ? 'active' : s === 'PENDING' ? 'pending' : s === 'PAUSED' ? 'paused' : 'canceled'
}

/** Columns to store from a subscription fetched from Square. Past-due is tracked separately from invoices. */
export function subscriptionRow(s: SquareSubscription, pastDueSince: string | null) {
  const base = mapSubscriptionStatus(s.status)
  return {
    square_subscription_id: s.id,
    square_variation_id: s.plan_variation_id ?? null,
    square_customer_id: s.customer_id ?? null,
    square_card_id: s.card_id ?? null,
    status: base === 'active' && pastDueSince ? 'past_due' : base,
    start_date: s.start_date ?? null,
    current_period_end: s.charged_through_date ?? null,
    canceled_date: s.canceled_date ?? null,
    past_due_since: base === 'active' ? pastDueSince : null,
    last_synced_at: new Date().toISOString(),
  }
}

export function invoiceRow(inv: SquareInvoice, organizationId: string) {
  const req = inv.payment_requests?.[0]
  const money = req?.computed_amount_money ?? req?.total_completed_amount_money
  return {
    organization_id: organizationId,
    square_invoice_id: inv.id,
    square_subscription_id: inv.subscription_id ?? null,
    invoice_number: inv.invoice_number ?? null,
    status: inv.status,
    amount_cents: money?.amount ?? null,
    currency: money?.currency ?? null,
    due_date: req?.due_date ?? null,
    paid_at: inv.status === 'PAID' ? inv.updated_at ?? new Date().toISOString() : null,
    public_url: inv.public_url?.startsWith('https://') ? inv.public_url : null,
  }
}

/** An invoice that Square could not collect and that is already due. */
export const invoiceIsPastDue = (inv: SquareInvoice, today = new Date().toISOString().slice(0, 10)) =>
  ['UNPAID', 'PARTIALLY_PAID', 'FAILED'].includes(inv.status) && !!inv.payment_requests?.[0]?.due_date && inv.payment_requests[0].due_date! <= today

// ---------------------------------------------------------------------
// Catalog (plans)
// ---------------------------------------------------------------------
export type VariationKey = 'monthly' | 'annual' | 'promo_monthly' | 'promo_annual'
export interface PlanForSquare {
  name: string; currency: string
  monthly_price_cents: number | null; annual_price_cents: number | null
  promo_monthly_price_cents: number | null; promo_annual_price_cents: number | null
  square_plan_id: string | null
  square_variations: Partial<Record<VariationKey, { id: string; price: number }>>
}

/** Prices that need a (new) Square variation: missing, or price changed (existing subscribers keep theirs). */
export function variationsToCreate(p: PlanForSquare): { key: VariationKey; price: number; cadence: 'MONTHLY' | 'ANNUAL'; name: string }[] {
  const want: [VariationKey, number | null, 'MONTHLY' | 'ANNUAL', string][] = [
    ['monthly', p.monthly_price_cents, 'MONTHLY', `${p.name} — monthly`],
    ['annual', p.annual_price_cents, 'ANNUAL', `${p.name} — annual`],
    ['promo_monthly', p.promo_monthly_price_cents, 'MONTHLY', `${p.name} — monthly (promotion)`],
    ['promo_annual', p.promo_annual_price_cents, 'ANNUAL', `${p.name} — annual (promotion)`],
  ]
  return want.filter(([key, price]) => price !== null && p.square_variations[key]?.price !== price)
    .map(([key, price, cadence, name]) => ({ key, price: price!, cadence, name }))
}

export function variationObject(planId: string, v: { price: number; cadence: 'MONTHLY' | 'ANNUAL'; name: string }, currency: string) {
  return {
    type: 'SUBSCRIPTION_PLAN_VARIATION',
    id: '#variation',
    subscription_plan_variation_data: {
      name: v.name.slice(0, 255),
      subscription_plan_id: planId,
      phases: [{ cadence: v.cadence, ordinal: 0, pricing: { type: 'STATIC', price_money: { amount: v.price, currency } } }],
    },
  }
}

/** Which price applies to a new subscription right now (promotion if active and offered). */
export function chooseVariation(
  plan: PlanForSquare & { promo_label: string | null; promo_ends_at: string | null },
  interval: 'monthly' | 'annual', now = Date.now(),
): { key: VariationKey; price: number; promo: boolean } | null {
  const promoActive = !!plan.promo_label && (!plan.promo_ends_at || Date.parse(plan.promo_ends_at) > now)
  const promoPrice = interval === 'monthly' ? plan.promo_monthly_price_cents : plan.promo_annual_price_cents
  if (promoActive && promoPrice !== null) return { key: interval === 'monthly' ? 'promo_monthly' : 'promo_annual', price: promoPrice, promo: true }
  const price = interval === 'monthly' ? plan.monthly_price_cents : plan.annual_price_cents
  return price === null ? null : { key: interval, price, promo: false }
}
