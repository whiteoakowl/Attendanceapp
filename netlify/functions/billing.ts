import { z } from 'zod'
import { handler, HttpError, json, rpcError } from '../lib/http'
import { adminClient, callerClient } from '../lib/supabase'
import { chooseVariation, idempotencyKey, square, squareConfig, squareHttpError, subscriptionRow, type PlanForSquare, type SquareSubscription } from '../lib/square'
import { cardColumns, planTrialEnd, refreshFromSquare, trialStartDate } from '../lib/billing'

/**
 * Subscription management for organization owners. The browser only sends a one-time card token from
 * Square's Web Payments SDK; customers, cards and subscriptions are created here with the secret
 * access token, and the stored state always comes from Square's API responses.
 */
const org = z.uuid()
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('config') }),
  z.object({
    action: z.literal('subscribe'), organization_id: org, plan_id: z.uuid(), interval: z.enum(['monthly', 'annual']),
    card_token: z.string().min(10).max(2000), verification_token: z.string().max(2000).nullish(), idempotency_key: z.uuid(),
  }),
  z.object({ action: z.literal('change_plan'), organization_id: org, plan_id: z.uuid(), interval: z.enum(['monthly', 'annual']) }),
  z.object({ action: z.literal('update_card'), organization_id: org, card_token: z.string().min(10).max(2000), verification_token: z.string().max(2000).nullish() }),
  z.object({ action: z.literal('cancel'), organization_id: org }),
  z.object({ action: z.literal('resume'), organization_id: org }),
  z.object({ action: z.literal('sync'), organization_id: org }),
])

type Plan = PlanForSquare & { id: string; is_active: boolean; promo_label: string | null; promo_ends_at: string | null; trial_days: number | null }

export default handler(async (req, raw) => {
  const parsed = Body.safeParse(raw)
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? 'Invalid request')
  const body = parsed.data

  if (body.action === 'config') {
    // Public identifiers the Web Payments SDK needs (never the access token).
    const appId = process.env.SQUARE_APPLICATION_ID
    const locationId = process.env.SQUARE_LOCATION_ID
    if (!appId || !locationId || !process.env.SQUARE_ACCESS_TOKEN) return json(200, { configured: false })
    return json(200, { configured: true, application_id: appId, location_id: locationId, environment: process.env.SQUARE_ENVIRONMENT === 'production' ? 'production' : 'sandbox' })
  }

  const { client } = await callerClient(req)
  const { data: ctxData, error: ctxErr } = await client.rpc('billing_caller_context', { org: body.organization_id })
  if (ctxErr) throw rpcError(ctxErr)
  const ctx = ctxData as { organization_id: string; name: string; approval_status: string; timezone: string; email: string | null; user_id: string }
  const db = adminClient()
  const { data: sub } = await db.from('subscriptions').select('*').eq('organization_id', ctx.organization_id).maybeSingle()
  const live = sub?.square_subscription_id && ['active', 'pending', 'past_due', 'paused'].includes(sub.status)

  try {
    if (body.action === 'subscribe') {
      if (ctx.approval_status !== 'approved') throw new HttpError(409, 'Billing opens once your organization is approved.')
      if (live) throw new HttpError(409, 'This organization already has a subscription. Change the plan instead.')
      const plan = await loadPlan(body.plan_id)
      const choice = chooseVariation(plan, body.interval)
      if (!choice) throw new HttpError(400, `The ${plan.name} plan is not offered ${body.interval === 'monthly' ? 'monthly' : 'annually'}.`)
      const variation = plan.square_variations[choice.key]
      if (!variation || variation.price !== choice.price) throw new HttpError(409, 'This plan is not available for purchase yet. Please contact support.')
      const { locationId } = squareConfig()

      // Customer (one per organization), then the card on file, then the subscription.
      let customerId = sub?.square_customer_id ?? null
      if (!customerId) {
        const { customer } = await square<{ customer: { id: string } }>('POST', '/v2/customers', {
          idempotency_key: `cust-${ctx.organization_id}`, company_name: ctx.name.slice(0, 200), email_address: ctx.email ?? undefined, reference_id: ctx.organization_id,
        })
        customerId = customer.id
      }
      const { card } = await square<{ card: { id: string; card_brand?: string; last_4?: string; exp_month?: number; exp_year?: number } }>('POST', '/v2/cards', {
        idempotency_key: `card-${body.idempotency_key}`, source_id: body.card_token, verification_token: body.verification_token ?? undefined,
        card: { customer_id: customerId, reference_id: ctx.organization_id },
      })
      const { data: o } = await db.from('organizations').select('trial_started_at, trial_ends_at, timezone').eq('id', ctx.organization_id).single()
      // A plan with its own trial length replaces the default trial, counted from when the trial began.
      const trialEnds = planTrialEnd(o?.trial_started_at ?? null, o?.trial_ends_at ?? null, plan.trial_days)
      if (trialEnds !== (o?.trial_ends_at ?? null)) await db.from('organizations').update({ trial_ends_at: trialEnds }).eq('id', ctx.organization_id)
      const startDate = trialStartDate(trialEnds, o?.timezone ?? 'UTC')
      const { subscription } = await square<{ subscription: SquareSubscription }>('POST', '/v2/subscriptions', {
        idempotency_key: body.idempotency_key, location_id: locationId, plan_variation_id: variation.id,
        customer_id: customerId, card_id: card.id, timezone: o?.timezone ?? 'UTC', ...(startDate ? { start_date: startDate } : {}),
      })
      const { error } = await db.from('subscriptions').upsert({
        organization_id: ctx.organization_id, plan_id: plan.id, billing_interval: body.interval,
        price_cents: choice.price, currency: plan.currency, promo: choice.promo,
        ...subscriptionRow(subscription, null), square_customer_id: customerId, square_variation_id: variation.id, square_card_id: card.id,
        ...cardColumns(card),
      })
      if (error) throw error
      // Square already confirmed the subscription above; a failed follow-up read is retried by webhooks.
      await refreshFromSquare(db, ctx.organization_id).catch((e) => console.error('refresh after subscribe failed', e))
      await audit(db, ctx, 'billing.subscribed', { plan: plan.name, interval: body.interval, price_cents: choice.price })
    } else {
      if (!sub?.square_subscription_id) throw new HttpError(409, 'There is no subscription to change.')
      const path = `/v2/subscriptions/${encodeURIComponent(sub.square_subscription_id)}`

      if (body.action === 'change_plan') {
        const plan = await loadPlan(body.plan_id)
        const choice = chooseVariation(plan, body.interval)
        const variation = choice && plan.square_variations[choice.key]
        if (!choice || !variation || variation.price !== choice.price) throw new HttpError(409, 'That plan is not available for purchase yet.')
        if (variation.id === sub.square_variation_id) throw new HttpError(400, 'You are already on this plan.')
        await square('POST', `${path}/swap-plan`, { new_plan_variation_id: variation.id })
        await audit(db, ctx, 'billing.plan_changed', { plan: plan.name, interval: body.interval })
      }
      if (body.action === 'update_card') {
        const { card } = await square<{ card: { id: string; card_brand?: string; last_4?: string; exp_month?: number; exp_year?: number } }>('POST', '/v2/cards', {
          idempotency_key: idempotencyKey(), source_id: body.card_token, verification_token: body.verification_token ?? undefined,
          card: { customer_id: sub.square_customer_id, reference_id: ctx.organization_id },
        })
        await square('PUT', path, { subscription: { card_id: card.id } })
        await db.from('subscriptions').update({ square_card_id: card.id, ...cardColumns(card) }).eq('organization_id', ctx.organization_id)
        await audit(db, ctx, 'billing.card_updated', {})
      }
      if (body.action === 'cancel') {
        await square('POST', `${path}/cancel`, {})
        await audit(db, ctx, 'billing.canceled', {})
      }
      if (body.action === 'resume') {
        // Scheduled actions come back on the subscription object when include=actions is requested.
        const { subscription } = await square<{ subscription: SquareSubscription & { actions?: { id: string; type: string }[] } }>('GET', `${path}?include=actions`)
        const cancel = subscription.actions?.find((a) => a.type === 'CANCEL')
        if (!cancel) throw new HttpError(409, 'The subscription is not scheduled to cancel.')
        await square('DELETE', `${path}/actions/${encodeURIComponent(cancel.id)}`)
        await audit(db, ctx, 'billing.resumed', {})
      }
      await refreshFromSquare(db, ctx.organization_id)
    }
  } catch (e) {
    throw squareHttpError(e)
  }

  const { data, error } = await client.rpc('billing_overview', { org: ctx.organization_id })
  if (error) throw rpcError(error)
  return json(200, data)
})

async function loadPlan(id: string): Promise<Plan> {
  const { data, error } = await adminClient().from('subscription_plans').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  if (!data || !data.is_active) throw new HttpError(404, 'That plan is no longer available.')
  return { ...data, square_variations: (data.square_variations ?? {}) as Plan['square_variations'] } as Plan
}

async function audit(db: ReturnType<typeof adminClient>, ctx: { organization_id: string; user_id: string }, action: string, details: Record<string, unknown>) {
  const { error } = await db.from('audit_logs').insert({ organization_id: ctx.organization_id, actor_id: ctx.user_id, action, entity: 'subscription', entity_id: ctx.organization_id, details: details as never })
  if (error) console.error('audit insert failed', error)
}
