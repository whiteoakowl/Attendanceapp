import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../src/lib/database.types'
import { HttpError } from './http'

const env = (k: string) => process.env[k]

function config() {
  const url = env('SUPABASE_URL') ?? env('VITE_SUPABASE_URL')
  const anon = env('SUPABASE_ANON_KEY') ?? env('VITE_SUPABASE_ANON_KEY')
  const service = env('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anon || !service) throw new Error('Supabase server environment is not configured')
  return { url, anon, service }
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }

/** Service-role client. Bypasses RLS — use only for writes the caller is already authorized for. */
export function adminClient(): SupabaseClient<Database> {
  const c = config()
  return createClient<Database>(c.url, c.service, noSession)
}

/** Verifies the caller's JWT and returns a client that acts as that user (RLS applies). */
export async function callerClient(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) throw new HttpError(401, 'Sign in required')
  const c = config()
  const client = createClient<Database>(c.url, c.anon, { ...noSession, global: { headers: { Authorization: `Bearer ${token}` } } })
  const { data, error } = await client.auth.getUser(token)
  if (error || !data.user) throw new HttpError(401, 'Your session has expired. Sign in again.')
  return { client, user: data.user }
}

export function appUrl(req: Request) {
  return (env('APP_URL') ?? new URL(req.url).origin).replace(/\/$/, '')
}
