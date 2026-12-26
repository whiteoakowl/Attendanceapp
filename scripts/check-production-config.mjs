// Runs first in `npm run build`. On Netlify production deploys (CONTEXT=production) it stops the deploy
// when required settings are missing or unsafe, instead of shipping a site that silently runs without
// spam protection or with test payment credentials. Other contexts (local, previews) only print warnings.
// Escape hatch for an emergency deploy: SKIP_CONFIG_CHECK=true.
const env = process.env
const production = env.CONTEXT === 'production'
const errors = []
const warnings = []
const need = (k, why) => { if (!env[k]) errors.push(`${k} is not set (${why})`) }

if (env.SKIP_CONFIG_CHECK === 'true') {
  console.warn('Production config check skipped (SKIP_CONFIG_CHECK=true).')
  process.exit(0)
}

need('VITE_SUPABASE_URL', 'Supabase project URL')
need('VITE_SUPABASE_ANON_KEY', 'Supabase anon key')
need('SUPABASE_SERVICE_ROLE_KEY', 'server functions; give the variable the Builds scope too, or the check cannot see it')
need('FORM_TOKEN_SECRET', 'signs absence-form sessions')
need('APP_URL', 'links in text messages and invitations')
if (env.FORM_TOKEN_SECRET && env.FORM_TOKEN_SECRET.length < 32) errors.push('FORM_TOKEN_SECRET must be at least 32 characters')
if (env.APP_URL && !env.APP_URL.startsWith('https://')) errors.push('APP_URL must start with https://')
if (env.VITE_SUPABASE_URL && !env.VITE_SUPABASE_URL.startsWith('https://')) errors.push('VITE_SUPABASE_URL must start with https://')

// Anything prefixed VITE_ is published in the browser bundle.
for (const [k, v] of Object.entries(env)) {
  if (!k.startsWith('VITE_') || !v) continue
  if (/SERVICE_ROLE|SECRET|ACCESS_TOKEN|SIGNATURE_KEY|API_KEY/i.test(k)) errors.push(`${k}: secrets must never use the VITE_ prefix`)
  if (env.SUPABASE_SERVICE_ROLE_KEY && v === env.SUPABASE_SERVICE_ROLE_KEY) errors.push(`${k} holds the service-role key`)
}

// Spam protection: the challenge is shown on sign-up, sign-in, password reset and the absence form.
if (env.ALLOW_NO_CAPTCHA !== 'true') {
  need('VITE_TURNSTILE_SITE_KEY', 'bot protection; also enable CAPTCHA (Turnstile) in Supabase Auth with the same keys')
  need('TURNSTILE_SECRET_KEY', 'bot protection for the absence form')
} else warnings.push('Running without CAPTCHA (ALLOW_NO_CAPTCHA=true). Signups still pass the server-side spam checks.')

// Payments: all or nothing, and live credentials in production.
const square = ['SQUARE_ACCESS_TOKEN', 'SQUARE_APPLICATION_ID', 'SQUARE_LOCATION_ID', 'SQUARE_WEBHOOK_SIGNATURE_KEY', 'SQUARE_WEBHOOK_URL']
const squareSet = square.filter((k) => env[k])
if (squareSet.length && squareSet.length < square.length) errors.push(`Square is partly configured; missing ${square.filter((k) => !env[k]).join(', ')}`)
if (squareSet.length === square.length) {
  if (env.SQUARE_API_BASE) errors.push('SQUARE_API_BASE is for tests only; remove it')
  if (!env.SQUARE_WEBHOOK_URL.startsWith('https://')) errors.push('SQUARE_WEBHOOK_URL must be https')
  if (env.SQUARE_ENVIRONMENT !== 'production') warnings.push(`SQUARE_ENVIRONMENT is "${env.SQUARE_ENVIRONMENT ?? 'sandbox'}": payments are test payments`)
} else if (!squareSet.length) warnings.push('Square is not configured: organizations cannot subscribe online')

if (!env.TELNYX_API_KEY) warnings.push('TELNYX_API_KEY is not set: approval text messages will be skipped')

for (const w of warnings) console.warn(`config warning: ${w}`)
if (errors.length) {
  const text = `Production configuration problems:\n  - ${errors.join('\n  - ')}`
  if (production) { console.error(text); process.exit(1) }
  console.warn(text.replace('Production configuration problems', 'Would block a production deploy'))
}
console.log(production ? 'Production config check passed.' : 'Config check finished (not a production build).')
