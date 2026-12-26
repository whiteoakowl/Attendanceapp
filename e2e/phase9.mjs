// Phase 9 E2E: signup spam protection, admin two-step verification, spam handling, error monitoring,
// health check and version updates. Needs local Supabase + `npm run dev`.
import { createHmac } from 'node:crypto'
import { APP, chromium, check, createUser, env, shots, sleep, sql } from './lib.mjs'

const SHOTS = shots('e2e/screenshots/phase9')
const stamp = Date.now()
const errors = []

/** RFC 6238 code, as an authenticator app would show it. */
function totp(secret, offset = 0) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const c of secret.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0')
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offset))
  const h = createHmac('sha1', key).update(counter).digest()
  const o = h[h.length - 1] & 15
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, '0')
}
/** Waits for the next 30-second window so a code is never reused (Supabase may refuse a repeat). */
async function freshCode(secret) {
  await sleep(30_000 - (Date.now() % 30_000) + 500)
  return totp(secret)
}

const signup = (email, registration) => fetch(`${env.SUPABASE_URL}/auth/v1/signup`, {
  method: 'POST',
  headers: { apikey: env.VITE_SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password: 'Passw0rd!x', data: registration ? { registration } : {} }),
}).then(async (r) => ({ status: r.status, body: await r.json() }))
const reg = { organization_name: 'Bot Org', admin_name: 'Bot', terms_accepted: true, elapsed_ms: 30000, hp: '' }

// Local test database: clean signup log, default security settings.
sql(`delete from signup_attempts; update platform_settings set signups_enabled = true, signup_ip_daily_limit = 5, signup_domain_daily_limit = 25, require_admin_mfa = true`)
sql(`delete from blocked_email_domains where reason <> 'disposable'`)

const browser = await chromium.launch()
const watch = (p, who) => p.on('pageerror', (e) => { if (!/e2e boom/.test(e.message)) { errors.push(`${who}: ${e.message}`); console.log(`  [pageerror ${who}]`, e.message) } })
try {
  // ------------------------------------------------------------------ health
  console.log('Health check')
  const health = await fetch(`${APP}/api/health`)
  const hj = await health.json()
  check(health.status === 200 && hj.ok && hj.database === 'ok', 'GET /api/health reports the database reachable')
  check(Object.keys(hj).sort().join() === 'database,latency_ms,ok,time', 'health check reveals no configuration')

  // ------------------------------------------------------------------ signup protection (API level)
  console.log('Signup protection')
  let r = await signup(`bot${stamp}@mailinator.com`, reg)
  check(r.status === 400 && /permanent email/.test(r.body.msg), 'disposable email domain refused by Supabase Auth')
  r = await signup(`bot${stamp}@example.test`, null)
  check(r.status === 400, 'direct API signup without the registration form refused')
  r = await signup(`bot${stamp}@example.test`, { ...reg, hp: 'https://spam.example' })
  check(r.status === 400, 'honeypot field refused')
  r = await signup(`bot${stamp}@example.test`, { ...reg, elapsed_ms: 400 })
  check(r.status === 400, 'instant form submission refused')
  r = await signup(`bot${stamp}@example.test`, { ...reg, admin_name: 'Cheap pills at www.spam.example' })
  check(r.status === 400, 'links in names refused')
  check(sql(`select count(*) from auth.users where email like 'bot${stamp}%'`) === '0', 'no accounts were created for any of them')
  check(Number(sql(`select count(*) from signup_attempts where outcome = 'blocked'`)) === 5, 'blocked attempts are logged')

  for (let i = 1; i <= 5; i++) {
    r = await signup(`ok${i}-${stamp}@example.test`, reg)
    if (r.status !== 200) throw new Error(`signup ${i} failed: ${JSON.stringify(r.body)}`)
  }
  r = await signup(`ok6-${stamp}@example.test`, reg)
  check(r.status === 429 && /Too many registrations from your network/.test(r.body.msg), 'sixth signup from one address in a day refused')
  sql(`delete from signup_attempts where outcome = 'allowed'`) // let the UI tests below sign up

  // ------------------------------------------------------------------ registration form (UI)
  console.log('Registration form')
  const v = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const vp = await v.newPage(); watch(vp, 'visitor')
  await vp.goto(`${APP}/register`)
  check(await vp.locator('input[name=company_url]').evaluate((el) => el.getBoundingClientRect().right < 0 && el.tabIndex === -1), 'honeypot field is present but off-screen and out of the tab order')
  const fill = async (email) => {
    await vp.getByLabel('Organization name').fill('Lakeside Tutors')
    await vp.getByLabel('Organization type').selectOption('school')
    await vp.getByLabel('Your name').fill('Rae Kim')
    await vp.getByLabel('Email').fill(email)
    await vp.getByLabel(/^Password/).fill('Passw0rd!x')
    await vp.getByLabel('Confirm password').fill('Passw0rd!x')
    const terms = vp.getByRole('checkbox', { name: /I agree/ })
    if (!(await terms.isChecked())) await terms.check()
  }
  await fill(`rae${stamp}@yopmail.com`)
  await sleep(2600)
  await vp.getByRole('button', { name: 'Create account' }).click()
  await vp.getByText('Please register with a permanent email address').waitFor()
  check(true, 'registration form shows the disposable-domain message')
  await fill(`rae${stamp}@lakeside.test`)
  await vp.getByRole('button', { name: 'Create account' }).click()
  await vp.waitForURL('**/check-email')
  check(sql(`select reason from signup_attempts where email = 'rae${stamp}@lakeside.test'`) === 'registration', 'a person filling in the form is let through')
  await v.close()

  // ------------------------------------------------------------------ admin two-step verification
  console.log('Admin two-step verification')
  const admin = await createUser({ email: `p9admin${stamp}@example.test`, name: 'Sam Secure' })
  sql(`insert into platform_admins (user_id) values ('${admin.id}')`)
  const actx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const a = await actx.newPage(); watch(a, 'admin')
  await a.goto(`${APP}/login`)
  await a.getByLabel('Email').fill(admin.email)
  await a.getByLabel(/^Password/).fill(admin.password)
  await a.getByRole('button', { name: 'Sign in' }).click()
  await a.waitForURL('**/app/admin/**')
  await a.getByText('Two-step verification required').waitFor()
  check(await a.getByRole('table').count() === 0, 'admin pages stay locked with a password-only session')
  await a.getByRole('button', { name: 'Set up authenticator' }).click()
  const secret = (await a.getByTestId('totp-secret').textContent()).trim()
  check(/^[A-Z2-7]{16,}$/.test(secret), 'setup shows a QR code and a manual key')
  await a.screenshot({ path: `${SHOTS}/01-enroll.png` })
  await a.getByPlaceholder('123456').fill(totp(secret))
  await a.getByRole('button', { name: 'Turn on' }).click()
  await a.getByRole('heading', { name: 'Organizations' }).waitFor()
  check(true, 'verifying the first code unlocks platform administration')

  // Second sign-in asks for a code.
  await a.getByRole('button', { name: 'Account menu' }).click()
  await a.getByRole('menuitem', { name: 'Sign out' }).click()
  await a.waitForURL((u) => !u.pathname.startsWith('/app'))
  await a.goto(`${APP}/login`)
  await a.getByLabel('Email').fill(admin.email)
  await a.getByLabel(/^Password/).fill(admin.password)
  await a.getByRole('button', { name: 'Sign in' }).click()
  await a.waitForURL('**/mfa')
  check(true, 'signing in again asks for the authenticator code')
  await a.getByLabel('Verification code').fill('000000')
  await a.getByRole('button', { name: 'Verify' }).click()
  await a.getByText('That code is not valid').waitFor()
  check(true, 'a wrong code is refused')
  await a.getByLabel('Verification code').fill(await freshCode(secret))
  await a.getByRole('button', { name: 'Verify' }).click()
  await a.waitForURL('**/app/**')
  await a.goto(`${APP}/app/admin/organizations`)
  await a.getByRole('heading', { name: 'Organizations' }).waitFor()
  check(true, 'the right code completes sign-in with admin access')

  // ------------------------------------------------------------------ spam handling
  console.log('Spam handling')
  const spammer = await createUser({ email: `seo${stamp}@spammy-${stamp}.test`, name: 'Link Builder', org: `Best SEO ${stamp}`, status: 'pending' })
  await a.goto(`${APP}/app/admin/organizations`)
  await a.getByText(`Best SEO ${stamp}`).click()
  await a.getByRole('button', { name: 'Mark as spam' }).click()
  await a.getByRole('checkbox', { name: /Also block every new signup/ }).check()
  await a.screenshot({ path: `${SHOTS}/02-spam.png` })
  await a.getByRole('dialog').getByRole('button', { name: 'Mark as spam' }).click()
  await a.getByText('Organization denied').waitFor()
  check(sql(`select approval_status from organizations where id = '${spammer.orgId}'`) === 'denied', 'spam registration denied')
  check(sql(`select banned_until > now() + interval '10 years' from auth.users where id = '${spammer.id}'`) === 't', 'spammer account banned')
  check(sql(`select count(*) from notification_log where organization_id = '${spammer.orgId}'`) === '0', 'no text message sent to a spam registration')
  r = await signup(`again@spammy-${stamp}.test`, reg)
  check(r.status === 400, 'the spam domain can no longer register')
  const banned = await fetch(`${env.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: env.VITE_SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: spammer.email, password: spammer.password }),
  })
  check(banned.status === 400, 'the banned account cannot sign in')

  // ------------------------------------------------------------------ error monitoring
  console.log('Error monitoring')
  sql(`delete from error_events`)
  await a.evaluate(() => { setTimeout(() => { throw new Error(`e2e boom ${Math.random() < 2 ? 42 : 0}`) }) })
  let seen = ''
  for (let i = 0; i < 20 && !seen; i++) { await sleep(250); seen = sql(`select message || '|' || coalesce(user_id::text, '') || '|' || url from error_events where message like '%e2e boom%' limit 1`) }
  check(seen === `e2e boom 42|${admin.id}|/app/admin/organizations`, 'uncaught browser errors are reported with user and page')
  const leaky = await fetch(`${APP}/api/report-error`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'x'.repeat(5000) }) })
  check(leaky.status === 400, 'oversized reports are refused')
  sql(`insert into error_events (source, fingerprint, message, detail) values ('function', 'fp-e2e', 'billing: Square timeout', 'Error: Square timeout\n    at refresh')`)

  await a.goto(`${APP}/app/admin/system`)
  await a.getByTestId('error-groups').waitFor()
  check(await a.getByTestId('error-groups').getByText('e2e boom 42').isVisible(), 'System health lists browser errors')
  check(await a.getByTestId('error-groups').getByText('billing: Square timeout').isVisible(), 'and server errors')
  await a.getByTestId('error-groups').getByRole('row', { name: /Square timeout/ }).getByRole('button', { name: 'Show details' }).click()
  await a.getByText('at refresh').waitFor()
  check(true, 'error details show the stack trace')
  await a.screenshot({ path: `${SHOTS}/03-errors.png` })
  await a.getByTestId('error-groups').getByRole('row', { name: /Square timeout/ }).getByRole('button', { name: 'Resolve' }).click()
  await a.getByText('Marked as resolved').waitFor()
  check(sql(`select count(*) from error_events where fingerprint = 'fp-e2e'`) === '0', 'resolving clears the group')

  // ------------------------------------------------------------------ signups & security tab
  console.log('Signups & security')
  await a.getByRole('tab', { name: 'Signups & security' }).click()
  await a.getByTestId('signup-attempts').waitFor()
  check(await a.getByTestId('signup-attempts').getByText(`bot${stamp}@mailinator.com`).isVisible(), 'signup log lists blocked attempts')
  check(await a.getByText('Disposable or blocked email domain').first().isVisible(), 'blocked reasons are summarised')
  await a.getByLabel('Domain to block').fill(`junk-${stamp}.test`)
  await a.getByRole('button', { name: 'Block domain' }).click()
  await a.getByTestId('blocked-domains').getByText(`junk-${stamp}.test`).waitFor()
  check((await signup(`x@junk-${stamp}.test`, reg)).status === 400, 'a domain blocked from the page is refused')
  await a.getByRole('button', { name: `Unblock junk-${stamp}.test` }).click()
  await a.getByTestId('blocked-domains').getByText(`junk-${stamp}.test`).waitFor({ state: 'detached' })
  check(sql(`select count(*) from blocked_email_domains where domain = 'junk-${stamp}.test'`) === '0', 'unblocking works')

  await a.getByRole('checkbox', { name: /Accept new registrations/ }).uncheck()
  await a.getByRole('button', { name: 'Save' }).click()
  await a.getByText('Security settings saved').waitFor()
  r = await signup(`paused${stamp}@example.test`, reg)
  check(r.status === 400 && /paused/.test(r.body.msg), 'pausing registrations refuses new signups')
  await a.getByRole('checkbox', { name: /Accept new registrations/ }).check()
  await a.getByRole('button', { name: 'Save' }).click()
  await a.getByText('Security settings saved').nth(0).waitFor()
  await sleep(300)
  check(sql(`select signups_enabled from platform_settings`) === 't', 'registrations reopened')
  await a.screenshot({ path: `${SHOTS}/04-security.png`, fullPage: true })

  // ------------------------------------------------------------------ invitations are capped
  console.log('Invitation limits')
  const owner = await createUser({ email: `p9owner${stamp}@example.test`, name: 'Ivy Owner', org: `Invite Club ${stamp}` })
  const tok = await fetch(`${env.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: env.VITE_SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: owner.email, password: owner.password }),
  }).then((x) => x.json())
  sql(`insert into rate_limits (key, window_start, hits) values ('invite:user:${owner.id}', now(), 30) on conflict (key) do update set hits = 30, window_start = now()`)
  const inv = await fetch(`${APP}/api/invite-staff`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok.access_token}` },
    body: JSON.stringify({ organization_id: owner.orgId, email: `staff${stamp}@example.test`, role: 'staff' }),
  })
  check(inv.status === 429, 'staff invitations are rate limited per sender')

  check(errors.length === 0, `no page errors (${errors.length})`)
  console.log('\nPhase 9 E2E: all checks passed')
} finally {
  sql(`update platform_settings set signups_enabled = true`)
  await browser.close()
}
