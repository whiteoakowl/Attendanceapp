import { z } from 'zod'
import { handler, HttpError, json, rpcError } from '../lib/http'
import { adminClient, callerClient } from '../lib/supabase'
import { idempotencyKey, square, squareHttpError, variationObject, variationsToCreate, type PlanForSquare } from '../lib/square'

/**
 * Platform admin: publishes a plan's prices to the Square Catalog. Each price becomes a subscription
 * plan variation. A changed price creates a new variation (Square variations are fixed once people
 * subscribe), so existing subscribers keep the price they signed up for.
 */
const Body = z.object({ action: z.literal('sync'), plan_id: z.uuid() })

export default handler(async (req, raw) => {
  const parsed = Body.safeParse(raw)
  if (!parsed.success) throw new HttpError(400, 'Invalid request')
  const { client } = await callerClient(req)
  const { data: me, error: meErr } = await client.rpc('get_my_context')
  if (meErr) throw rpcError(meErr)
  if (!(me as { is_platform_admin?: boolean }).is_platform_admin) throw new HttpError(403, 'Only platform administrators can manage plans.')

  const db = adminClient()
  const { data: plan, error } = await db.from('subscription_plans').select('*').eq('id', parsed.data.plan_id).maybeSingle()
  if (error) throw error
  if (!plan) throw new HttpError(404, 'Plan not found')
  const p: PlanForSquare = { ...plan, square_variations: (plan.square_variations ?? {}) as PlanForSquare['square_variations'] }

  try {
    let planId = p.square_plan_id
    if (!planId) {
      const res = await square<{ catalog_object: { id: string } }>('POST', '/v2/catalog/object', {
        idempotency_key: `plan-${plan.id}`, object: { type: 'SUBSCRIPTION_PLAN', id: '#plan', subscription_plan_data: { name: plan.name.slice(0, 255) } },
      })
      planId = res.catalog_object.id
      await db.from('subscription_plans').update({ square_plan_id: planId }).eq('id', plan.id)
    }
    const variations = { ...p.square_variations }
    const created: string[] = []
    for (const v of variationsToCreate(p)) {
      const res = await square<{ catalog_object: { id: string } }>('POST', '/v2/catalog/object', {
        idempotency_key: idempotencyKey(), object: variationObject(planId, v, plan.currency),
      })
      variations[v.key] = { id: res.catalog_object.id, price: v.price }
      created.push(v.key)
    }
    const { error: e2 } = await db.from('subscription_plans')
      .update({ square_variations: variations as never, square_synced_at: new Date().toISOString() }).eq('id', plan.id)
    if (e2) throw e2
    return json(200, { square_plan_id: planId, created, variations })
  } catch (e) {
    throw squareHttpError(e)
  }
})
