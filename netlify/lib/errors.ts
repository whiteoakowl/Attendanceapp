import { createHash } from 'node:crypto'
import { adminClient } from './supabase'

/** Groups occurrences of the same problem: numbers, ids and quoted values are blurred out of the message. */
export function fingerprint(source: string, message: string, stack?: string | null) {
  const normalized = message
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
    .replace(/(["'`]).*?\1/g, ':v')
    .replace(/\d+/g, '#')
  const frame = (stack ?? '').split('\n').map((l) => l.trim()).find((l) => l.startsWith('at ') || l.includes('@'))
    ?.replace(/\?[^):]*/g, '').replace(/:\d+:\d+/g, '') ?? ''
  return createHash('sha256').update(`${source}|${normalized}|${frame}`).digest('hex').slice(0, 32)
}

export interface ErrorRecord {
  source: 'client' | 'function' | 'webhook'
  message: string
  detail?: string | null
  url?: string | null
  release?: string | null
  user_agent?: string | null
  user_id?: string | null
}

/** Stores an error event. Never throws: monitoring must not break the request that failed. */
export async function recordError(e: ErrorRecord) {
  try {
    const message = e.message.slice(0, 500) || 'Unknown error'
    const { error } = await adminClient().from('error_events').insert({
      source: e.source,
      fingerprint: fingerprint(e.source, message, e.detail),
      message,
      detail: e.detail?.slice(0, 4000) ?? null,
      url: e.url?.slice(0, 500) ?? null,
      release: e.release?.slice(0, 64) ?? null,
      user_agent: e.user_agent?.slice(0, 300) ?? null,
      user_id: e.user_id ?? null,
    })
    if (error) console.error('error_events insert failed', error.message)
  } catch (err) {
    console.error('recordError failed', err)
  }
}

/** Records an unexpected exception thrown inside a Netlify Function. */
export function recordFunctionError(req: Request, err: unknown) {
  const e = err instanceof Error ? err : new Error(String((err as { message?: string })?.message ?? err))
  return recordError({
    source: 'function',
    message: `${new URL(req.url).pathname.replace(/^\/(\.netlify\/functions|api)\//, '')}: ${e.message}`,
    detail: e.stack ?? null,
    url: new URL(req.url).pathname,
    user_agent: req.headers.get('user-agent'),
  })
}
