import { recordFunctionError } from './errors'

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

export class HttpError extends Error {
  constructor(public status: number, message: string, options?: { cause?: unknown }) { super(message, options) }
}

/** Wraps a handler: POST-only, JSON body, uniform error responses that never leak internals. */
export function handler(fn: (req: Request, body: unknown) => Promise<Response>) {
  return async (req: Request) => {
    if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
    let body: unknown
    try { body = await req.json() } catch { return json(400, { error: 'Invalid JSON body' }) }
    try {
      return await fn(req, body)
    } catch (e) {
      if (e instanceof HttpError) {
        if (e.status >= 500) await recordFunctionError(req, e.cause ?? e)
        return json(e.status, { error: e.message })
      }
      console.error(e)
      await recordFunctionError(req, e)
      return json(500, { error: 'Something went wrong. Please try again.' })
    }
  }
}

/** Maps a PostgREST/RPC error to an HTTP error, exposing only messages raised intentionally by our SQL. */
export function rpcError(err: { code?: string; message: string }): HttpError {
  if (err.code === '42501') return new HttpError(403, err.message === 'Not authorized' ? 'You are not allowed to do that.' : err.message)
  if (err.code === '22023' || err.code === '23505') return new HttpError(400, err.message)
  if (err.code === 'P0002') return new HttpError(404, err.message)
  console.error('RPC error', err)
  return new HttpError(500, 'Something went wrong. Please try again.', { cause: new Error(`RPC ${err.code ?? ''}: ${err.message}`) })
}
