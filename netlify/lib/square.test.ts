import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { chooseVariation, invoiceIsPastDue, invoiceRow, subscriptionRow, variationsToCreate, verifyWebhookSignature, type PlanForSquare } from './square'
import { cardColumns, planTrialEnd, trialStartDate } from './billing'

const URL_ = 'https://example.test/api/square-webhook'
const sign = (body: string, key = 'secret-key') => createHmac('sha256', key).update(URL_ + body).digest('base64')

describe('webhook signature', () => {
  const body = '{"event_id":"e1","type":"subscription.updated"}'
  it('accepts a valid signature', () => expect(verifyWebhookSignature(body, sign(body), URL_, 'secret-key')).toBe(true))
  it('rejects a tampered body, wrong key, wrong URL or missing header', () => {
    expect(verifyWebhookSignature(body + ' ', sign(body), URL_, 'secret-key')).toBe(false)
    expect(verifyWebhookSignature(body, sign(body, 'other'), URL_, 'secret-key')).toBe(false)
    expect(verifyWebhookSignature(body, sign(body), URL_ + '/x', 'secret-key')).toBe(false)
    expect(verifyWebhookSignature(body, null, URL_, 'secret-key')).toBe(false)
    expect(verifyWebhookSignature(body, 'not base64!!', URL_, 'secret-key')).toBe(false)
  })
})

describe('subscription mapping', () => {
  it('maps Square statuses and keeps past due only while active', () => {
    expect(subscriptionRow({ id: 's', status: 'ACTIVE', charged_through_date: '2027-01-01' }, null)).toMatchObject({ status: 'active', current_period_end: '2027-01-01' })
    expect(subscriptionRow({ id: 's', status: 'ACTIVE' }, '2026-12-01T00:00:00Z')).toMatchObject({ status: 'past_due', past_due_since: '2026-12-01T00:00:00Z' })
    expect(subscriptionRow({ id: 's', status: 'PENDING' }, null).status).toBe('pending')
    expect(subscriptionRow({ id: 's', status: 'DEACTIVATED' }, '2026-12-01T00:00:00Z')).toMatchObject({ status: 'canceled', past_due_since: null })
  })
  it('detects overdue invoices', () => {
    const inv = (status: string, due: string) => ({ id: 'i', status, payment_requests: [{ due_date: due }] })
    expect(invoiceIsPastDue(inv('UNPAID', '2026-12-01'), '2026-12-02')).toBe(true)
    expect(invoiceIsPastDue(inv('PAID', '2026-12-01'), '2026-12-02')).toBe(false)
    expect(invoiceIsPastDue(inv('SCHEDULED', '2026-12-01'), '2026-12-02')).toBe(false)
    expect(invoiceIsPastDue(inv('UNPAID', '2026-12-10'), '2026-12-02')).toBe(false)
  })
  it('stores invoice amounts and only https receipt links', () => {
    const row = invoiceRow({ id: 'i1', status: 'PAID', invoice_number: '0001', public_url: 'javascript:alert(1)', payment_requests: [{ due_date: '2026-12-01', computed_amount_money: { amount: 1900, currency: 'USD' } }] }, 'org')
    expect(row).toMatchObject({ amount_cents: 1900, currency: 'USD', public_url: null, status: 'PAID' })
    expect(row.paid_at).not.toBeNull()
  })
  it('formats card details', () => {
    expect(cardColumns({ card_brand: 'AMERICAN_EXPRESS', last_4: '1234', exp_month: 3, exp_year: 2029 })).toEqual({ card_brand: 'American Express', card_last4: '1234', card_exp: '03/29' })
  })
})

describe('plans', () => {
  const plan: PlanForSquare & { promo_label: string | null; promo_ends_at: string | null } = {
    name: 'Pro', currency: 'USD', monthly_price_cents: 2900, annual_price_cents: 29000, promo_monthly_price_cents: 1900, promo_annual_price_cents: null,
    square_plan_id: 'P', square_variations: { monthly: { id: 'v1', price: 2900 }, annual: { id: 'v2', price: 25000 } }, promo_label: 'Launch', promo_ends_at: null,
  }
  it('creates variations only for new or changed prices', () => {
    expect(variationsToCreate(plan).map((v) => v.key)).toEqual(['annual', 'promo_monthly'])
  })
  it('uses the promotional price while the promotion runs', () => {
    expect(chooseVariation(plan, 'monthly')).toEqual({ key: 'promo_monthly', price: 1900, promo: true })
    expect(chooseVariation(plan, 'annual')).toEqual({ key: 'annual', price: 29000, promo: false })
    expect(chooseVariation({ ...plan, promo_ends_at: '2020-01-01T00:00:00Z' }, 'monthly')).toEqual({ key: 'monthly', price: 2900, promo: false })
    expect(chooseVariation({ ...plan, annual_price_cents: null }, 'annual')).toBeNull()
  })
  it('starts billing when the trial ends', () => {
    const now = new Date('2026-12-21T12:00:00Z')
    expect(trialStartDate('2027-01-04T15:00:00Z', 'America/Chicago', now)).toBe('2027-01-04')
    expect(trialStartDate('2026-12-01T00:00:00Z', 'UTC', now)).toBeNull()
    expect(trialStartDate(null, 'UTC', now)).toBeNull()
  })
})

describe('planTrialEnd', () => {
  const start = '2027-01-01T00:00:00.000Z'
  it('keeps the trial when the plan has no own length', () => expect(planTrialEnd(start, '2027-01-15T00:00:00.000Z', null)).toBe('2027-01-15T00:00:00.000Z'))
  it('extends to a longer plan trial', () => expect(planTrialEnd(start, '2027-01-15T00:00:00.000Z', 30)).toBe('2027-01-31T00:00:00.000Z'))
  it('never shortens an existing trial', () => expect(planTrialEnd(start, '2027-01-15T00:00:00.000Z', 7)).toBe('2027-01-15T00:00:00.000Z'))
})
