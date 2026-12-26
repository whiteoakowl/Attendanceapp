import { z } from 'zod'
import { handler, HttpError, json, rpcError } from '../lib/http'
import { adminClient } from '../lib/supabase'
import { clientIp, rateLimit, verifyTurnstile } from '../lib/guard'
import { issueToken, verifyToken } from '../lib/token'

/**
 * Public absence form. Flow: info (form config) → unlock (access code → signed 2h token) →
 * search (type-ahead, minimal student data) → submit (Turnstile + validation → RPC).
 * All database access uses the service role through functions that only return what the form needs.
 */
const TOKEN_TTL = 2 * 60 * 60
const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(80)
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('info'), slug }),
  z.object({ action: z.literal('unlock'), slug, code: z.string().trim().min(1).max(20) }),
  z.object({ action: z.literal('search'), token: z.string(), q: z.string().trim().max(60) }),
  z.object({
    action: z.literal('submit'), token: z.string(), turnstile: z.string().nullish(),
    absence: z.object({
      idempotency_key: z.uuid(),
      student_id: z.uuid(),
      start_date: date,
      end_date: date.nullish(),
      reason: z.string().trim().max(200).nullish(),
      details: z.string().trim().max(2000).nullish(),
      submitter_name: z.string().trim().min(1, 'Enter your name').max(120),
      submitter_email: z.union([z.email().max(254), z.literal('')]).nullish(),
      submitter_phone: z.string().trim().max(32).nullish(),
      submitter_relationship: z.string().trim().max(60).nullish(),
      answers: z.array(z.object({ id: z.string().max(40), label: z.string().max(200), value: z.union([z.string().max(2000), z.boolean()]) })).max(20).default([]),
    }),
  }),
])

interface FormToken { org: string; slug: string }

export default handler(async (req, raw) => {
  const parsed = Body.safeParse(raw)
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? 'Invalid request')
  const body = parsed.data
  const ip = clientIp(req)
  const db = adminClient()

  if (body.action === 'info') {
    await rateLimit(`absence-info:${ip}`, 120, 600)
    const { data, error } = await db.rpc('absence_form_public', { form_slug: body.slug })
    if (error) throw rpcError(error)
    if (!data) throw new HttpError(404, 'This absence form is not available.')
    const { organization_id: _org, ...form } = data as Record<string, unknown>
    void _org
    return json(200, { form })
  }

  if (body.action === 'unlock') {
    await rateLimit(`absence-code:${ip}`, 10, 900)
    await rateLimit(`absence-code-form:${body.slug}`, 200, 900)
    const { data: org, error } = await db.rpc('absence_check_code', { form_slug: body.slug, code: body.code })
    if (error) throw rpcError(error)
    if (!org) throw new HttpError(403, 'That access code is not correct.')
    return json(200, { token: issueToken<FormToken>('absence', { org, slug: body.slug }, TOKEN_TTL) })
  }

  const session = verifyToken<FormToken>('absence', body.token)
  if (!session) throw new HttpError(401, 'Your session expired. Enter the access code again.')

  if (body.action === 'search') {
    await rateLimit(`absence-search:${ip}`, 120, 600)
    const { data, error } = await db.rpc('absence_search_students', { org: session.org, q: body.q })
    if (error) throw rpcError(error)
    return json(200, { students: data })
  }

  await rateLimit(`absence-submit:${ip}`, 20, 3600)
  await rateLimit(`absence-submit-org:${session.org}`, 1000, 86_400)
  await verifyTurnstile(body.turnstile, ip)
  const { data, error } = await db.rpc('submit_absence', { org: session.org, payload: body.absence, ip })
  if (error) throw rpcError(error)
  return json(200, data)
})
