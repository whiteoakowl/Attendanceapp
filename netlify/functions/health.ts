import { adminClient } from '../lib/supabase'

/**
 * Uptime check for external monitors (UptimeRobot, Better Stack, Pingdom…): GET /api/health returns 200
 * when the site's functions can reach the database, 503 otherwise. Reveals nothing about configuration.
 */
export default async (req: Request) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405 })
  const started = Date.now()
  let database: 'ok' | 'error' = 'error'
  try {
    const { error } = await adminClient().from('platform_settings').select('id').limit(1)
    if (!error) database = 'ok'
    else console.error('health: database error', error.message)
  } catch (e) {
    console.error('health: check failed', e)
  }
  const ok = database === 'ok'
  return new Response(JSON.stringify({ ok, database, latency_ms: Date.now() - started, time: new Date().toISOString() }), {
    status: ok ? 200 : 503,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}
