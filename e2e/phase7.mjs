// Phase 7 end-to-end: plans admin + Square catalog sync, public homepage and pricing, subscription
// checkout, webhooks (signature, dedupe, past due), read-only mode, plan change, card update,
// cancel/resume, platform comp controls, member limits and the installable PWA.
// Needs .env.local pointing billing at the mock: SQUARE_API_BASE=http://localhost:4010 (see README).
// Usage: node e2e/phase7.mjs [screenshotDir]
import { spawn, execSync } from 'node:child_process'
import { APP, check, chromium, createUser, env, login, shots, sleep, sql } from './lib.mjs'
import { FAKE_WEB_SDK, signWebhook, startMockSquare } from './mock-square.mjs'

const SHOTS = shots(process.argv[2] ?? 'test-results/phase7')
if (env.SQUARE_API_BASE !== 'http://localhost:4010') throw new Error('Set SQUARE_API_BASE=http://localhost:4010 (and the other SQUARE_* test values) in .env.local, then restart vite.')
const square = startMockSquare({ token: env.SQUARE_ACCESS_TOKEN })
const stamp = Date.now()
const tag = String(stamp % 100000)
const errors = []

// Clean slate for plans and platform settings (local test database only).
sql(`update subscriptions set plan_id = null; delete from subscription_plans; update platform_settings set default_trial_days = 14, grace_days = 7, require_payment = true, support_email = null, support_phone = null`)

const admin = await createUser({ email: `p7admin${stamp}@example.test`, name: 'Pat Platform' })
sql(`insert into platform_admins (user_id) values ('${admin.id}')`)
sql(`update platform_settings set require_admin_mfa = false`) // two-step sign-in is covered by phase9
const owner = await createUser({ email: `p7owner${stamp}@example.test`, name: 'Olive Owner', org: `Maple Club ${tag}`, timezone: 'America/Chicago' })
const org = owner.orgId
const trialEnd = sql(`select to_char(trial_ends_at at time zone 'America/Chicago', 'YYYY-MM-DD') from organizations where id = '${org}'`)
check(!!trialEnd, `trial started on approval (ends ${trialEnd})`)

const browser = await chromium.launch()
const watch = (p, who) => p.on('pageerror', (e) => { errors.push(`${who}: ${e.message}`); console.log(`  [pageerror ${who}]`, e.message) })
const fakeSdk = (ctx) => Promise.all(['https://sandbox.web.squarecdn.com/v1/square.js', 'https://web.squarecdn.com/v1/square.js']
  .map((u) => ctx.route(u, (r) => r.fulfill({ contentType: 'application/javascript', body: FAKE_WEB_SDK }))))
const webhook = async (event, { sign = true } = {}) => {
  const body = JSON.stringify(event)
  const res = await fetch(`${APP}/api/square-webhook`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-square-hmacsha256-signature': sign ? signWebhook(env.SQUARE_WEBHOOK_URL, body, env.SQUARE_WEBHOOK_SIGNATURE_KEY) : 'bm9wZQ==' }, body,
  })
  return { status: res.status, body: await res.json() }
}
const subRow = () => Object.fromEntries(sql(`select row_to_json(s) from subscriptions s where organization_id = '${org}'`).length
  ? Object.entries(JSON.parse(sql(`select row_to_json(s) from subscriptions s where organization_id = '${org}'`))) : [])
const access = () => JSON.parse(sql(`select private.billing_summary('${org}')`))

try {
  // ------------------------------------------------------------------ plans admin
  console.log('Plans admin')
  const A = await login(browser, admin)
  watch(A.p, 'admin')
  const a = A.p
  await a.goto(`${APP}/app/admin/plans`)
  await a.getByText('No plans yet').waitFor()
  const createPlan = async ({ name, monthly, annual, limit, features, featured, promo }) => {
    await a.getByRole('button', { name: 'New plan' }).first().click()
    const d = a.getByRole('dialog')
    await d.getByLabel('Plan name').fill(name)
    await d.getByLabel('Description').fill(`${name} plan for testing`)
    await d.getByLabel('Monthly price', { exact: true }).fill(monthly)
    await d.getByLabel('Annual price', { exact: true }).fill(annual)
    if (limit) await d.getByLabel('Member limit').fill(limit)
    await d.getByLabel('Included features').fill(features)
    if (featured) await d.getByLabel(/^Featured/).check()
    if (promo) {
      await d.getByLabel('Promotion name').fill(promo.label)
      await d.getByLabel('Promotional monthly price').fill(promo.monthly)
    }
    await d.getByRole('button', { name: 'Create plan' }).click()
    await a.getByText('Plan created').first().waitFor()
  }
  // Validation
  await a.getByRole('button', { name: 'New plan' }).first().click()
  await a.getByRole('dialog').getByRole('button', { name: 'Create plan' }).click()
  await a.getByText('Enter a name').waitFor()
  check(await a.getByText('Enter a monthly or annual price').isVisible(), 'plan form validates name and price')
  await a.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()

  await createPlan({ name: 'Team', monthly: '29', annual: '290', limit: '3', features: 'Check-in by scanner\nReports and exports', featured: true })
  await createPlan({ name: 'Plus', monthly: '59', annual: '590', features: 'Everything in Team\nKiosks', promo: { label: 'Launch offer', monthly: '49' } })
  const team = sql(`select id from subscription_plans where name = 'Team'`)
  const plus = sql(`select id from subscription_plans where name = 'Plus'`)
  check(sql(`select monthly_price_cents || '|' || annual_price_cents || '|' || member_limit || '|' || array_length(features, 1) || '|' || is_featured from subscription_plans where id = '${team}'`) === '2900|29000|3|2|true', 'plan saved with prices in cents, limit and features')
  const table = a.getByTestId('plans-table')
  check(await table.getByRole('row', { name: /Team/ }).getByText('2 unpublished').isVisible(), 'unpublished prices are flagged')
  // Before publishing, the public plan cannot be bought.
  check(JSON.parse(sql(`select public_plans()`)).plans.find((p) => p.name === 'Team').purchasable.monthly === false, 'unpublished plan is not purchasable')

  await table.getByRole('row', { name: /Team/ }).getByRole('button', { name: 'Publish' }).click()
  await a.getByText('Published 2 prices to Square').first().waitFor()
  await table.getByRole('row', { name: /Plus/ }).getByRole('button', { name: 'Publish' }).click()
  await a.getByText('Published 3 prices to Square').first().waitFor()
  const vars = JSON.parse(sql(`select square_variations from subscription_plans where id = '${team}'`))
  check(vars.monthly?.price === 2900 && vars.annual?.price === 29000 && square.state.catalog.has(vars.monthly.id), 'Square variations created and stored for each price')
  const varReq = square.requests('/v2/catalog/object').find((r) => r.body.object.type === 'SUBSCRIPTION_PLAN_VARIATION' && r.body.object.subscription_plan_variation_data.phases[0].cadence === 'ANNUAL')
  check(varReq.body.object.subscription_plan_variation_data.phases[0].pricing.price_money.amount === 29000, 'annual variation priced from the plan')
  check(square.requests(/./).every((r) => r.auth === `Bearer ${env.SQUARE_ACCESS_TOKEN}` && r.version), 'every Square call carries the server token and API version')
  check(await table.getByRole('row', { name: /Team/ }).getByText('Published').isVisible(), 'plan shows as published')

  // Re-pricing creates a new variation; the old one stays for existing subscribers.
  await table.getByRole('row', { name: /Team/ }).getByRole('button', { name: /^Edit/ }).click()
  await a.getByRole('dialog').getByLabel('Annual price', { exact: true }).fill('280')
  await a.getByRole('dialog').getByRole('button', { name: 'Save plan' }).click()
  await a.getByText('Plan saved').first().waitFor()
  await table.getByRole('row', { name: /Team/ }).getByText('1 unpublished').waitFor()
  await table.getByRole('row', { name: /Team/ }).getByRole('button', { name: 'Publish' }).click()
  await a.getByText('Published 1 price to Square').first().waitFor()
  const vars2 = JSON.parse(sql(`select square_variations from subscription_plans where id = '${team}'`))
  check(vars2.annual.price === 28000 && vars2.annual.id !== vars.annual.id && vars2.monthly.id === vars.monthly.id, 'changed price gets a new variation; unchanged price keeps its id')

  // Platform settings
  await a.getByLabel('Support email').fill('help@rollcall.test')
  await a.getByLabel('Support phone').fill('(555) 010-7777')
  await a.getByRole('button', { name: 'Save settings' }).click()
  await a.getByText('Settings saved').first().waitFor()
  check(sql(`select support_email from platform_settings`) === 'help@rollcall.test', 'platform settings saved')
  await a.screenshot({ path: `${SHOTS}/01-plans-admin.png` })

  // ------------------------------------------------------------------ public homepage
  console.log('Homepage and pricing')
  const anonCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const h = await anonCtx.newPage()
  watch(h, 'anon')
  await h.goto(`${APP}/`)
  await h.getByRole('heading', { level: 1 }).waitFor()
  for (const id of ['features', 'demos', 'pricing', 'faq', 'contact']) check(await h.locator(`#${id}`).count() === 1, `homepage has #${id} section`)
  check(await h.getByRole('link', { name: 'Get started' }).first().getAttribute('href') === '/register', 'Get started links to registration')
  check(await h.getByRole('link', { name: 'Log in' }).first().getAttribute('href') === '/login', 'Log in links to sign-in')
  check(await h.getByRole('link', { name: 'View pricing' }).first().getAttribute('href') === '#pricing', 'View pricing jumps to pricing')
  const cards = h.getByTestId('plan-card')
  await cards.first().waitFor()
  check(await cards.count() === 2, 'pricing lists the active plans from the database')
  const teamCard = h.getByRole('article', { name: 'Team plan' })
  check((await teamCard.getByTestId('plan-price').innerText()).includes('$29'), 'monthly price shown')
  const plusCard = h.getByRole('article', { name: 'Plus plan' })
  check((await plusCard.getByTestId('plan-price').innerText()).includes('$49') && await plusCard.getByText('Launch offer').isVisible(), 'promotional price and label shown')
  await h.getByRole('radio', { name: /Annual/ }).click()
  check((await teamCard.getByTestId('plan-price').innerText()).includes('$280'), 'annual toggle shows annual price')
  check(await h.getByRole('radio', { name: /Annual/ }).getByText(/Save \d+%/).isVisible(), 'annual savings computed from prices')
  check(await teamCard.getByText('Up to 3 active members').isVisible(), 'member limit shown')
  check(await h.getByRole('link', { name: 'help@rollcall.test' }).isVisible(), 'contact email from platform settings')
  await h.getByText('Can the kiosk stop people from leaving the app?').click()
  check(await h.getByText(/A website cannot lock a device on its own/).isVisible(), 'FAQ expands')
  await h.getByRole('tab', { name: /Kiosk/ }).click()
  check(await h.getByRole('tabpanel').getByRole('img').getAttribute('src') === '/marketing/kiosk.jpg', 'demo tabs switch to real screenshots')
  check(await h.getByRole('link', { name: 'Privacy Policy' }).getAttribute('href') === '/privacy', 'footer has legal links')
  const imgs = await h.evaluate(async () => Promise.all([...document.images].map(async (i) => (await fetch(i.src)).ok)))
  check(imgs.every(Boolean), `all homepage images load (${imgs.length})`)
  await h.screenshot({ path: `${SHOTS}/02-home.png`, fullPage: true })
  const mob = await browser.newContext({ viewport: { width: 375, height: 812 } })
  const m = await mob.newPage()
  await m.goto(`${APP}/`)
  await m.getByTestId('plan-card').first().waitFor()
  check(await m.evaluate(() => document.documentElement.scrollWidth <= 375), 'homepage has no horizontal scroll on a phone')
  await m.getByRole('button', { name: 'Open menu' }).click()
  check(await m.getByRole('link', { name: 'Pricing' }).last().isVisible(), 'mobile menu opens')
  await mob.close()

  // ------------------------------------------------------------------ checkout
  console.log('Subscribe')
  const O = await login(browser, owner)
  watch(O.p, 'owner')
  const o = O.p
  await fakeSdk(O.ctx)
  await o.goto(`${APP}/app/settings/billing`)
  await o.getByText(/Free trial · 1[34] days left/).waitFor()
  check(await o.getByTestId('billing-plan').innerText() === 'Free trial', 'trial state shown before subscribing')
  await o.getByRole('article', { name: 'Team plan' }).getByRole('button', { name: 'Choose Team' }).click()
  const dlg = o.getByRole('dialog')
  await dlg.getByLabel('Card number').waitFor()
  check(await dlg.getByText('First charge').locator('..').getByText(/\w{3} \d+, \d{4}/).isVisible(), 'checkout shows the first charge date (end of trial)')
  check(await o.evaluate(() => window.__squareInit?.appId === 'sandbox-sq0idb-test' && window.__squareInit.locationId === 'LTEST123'), 'card form initialized with public app and location ids from the server')
  await dlg.getByLabel('Card number').fill('4000000000000002')
  await dlg.getByRole('button', { name: 'Start subscription' }).click()
  await dlg.getByText('The card was declined. Try another card or contact your bank.').waitFor()
  check(sql(`select count(*) from subscriptions where organization_id = '${org}' and square_subscription_id is not null`) === '0', 'declined card creates no subscription')
  await dlg.getByLabel('Card number').fill('4111111111111111')
  await dlg.getByRole('button', { name: 'Start subscription' }).click()
  await o.getByText('Subscribed to Team').first().waitFor()
  const subReq = square.requests('/v2/subscriptions').at(-1)
  check(subReq.body.start_date === trialEnd && subReq.body.timezone === 'America/Chicago', `Square subscription starts when the trial ends (${subReq.body.start_date})`)
  check(subReq.body.plan_variation_id === vars2.monthly.id, 'subscribed to the monthly variation')
  check(square.requests('/v2/cards').at(-1).body.verification_token === 'verf-card-nonce-ok', 'buyer verification token passed to Square')
  let s = subRow()
  check(s.status === 'pending' && s.price_cents === 2900 && s.plan_id === team && s.card_last4 === '1111', 'subscription stored from Square response (pending until trial ends)')
  check(await o.getByTestId('billing-plan').innerText() === 'Team' && (await o.getByTestId('billing-card').innerText()).includes('1111'), 'billing page shows plan and card')
  check(await o.getByTestId('billing-members').innerText() === '0 of 3', 'member usage shown against plan limit')
  check(sql(`select count(*) from audit_logs where organization_id = '${org}' and action = 'billing.subscribed'`) === '1', 'subscription audited')
  await o.screenshot({ path: `${SHOTS}/03-subscribed.png` })

  // A second subscribe attempt is refused server-side.
  const dup = await o.evaluate(async (orgId) => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'))
    const t = JSON.parse(localStorage.getItem(key)).access_token
    const r = await fetch('/api/billing', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` }, body: JSON.stringify({ action: 'subscribe', organization_id: orgId, plan_id: '00000000-0000-4000-8000-000000000000', interval: 'monthly', card_token: 'cnon:card-nonce-ok', idempotency_key: crypto.randomUUID() }) })
    return r.status
  }, org)
  check(dup === 409, 'second subscription refused')

  // Member limit from the plan (3 active members).
  sql(`insert into students (organization_id, student_code, first_name, last_name) values ('${org}', 'L1${tag}', 'A', 'One'), ('${org}', 'L2${tag}', 'B', 'Two'), ('${org}', 'L3${tag}', 'C', 'Three')`)
  let limitErr = ''
  try { execSync(`psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -tAc "insert into students (organization_id, student_code, first_name, last_name) values ('${org}', 'L4${tag}', 'D', 'Four')"`, { env: { ...process.env, PGPASSWORD: 'postgres' }, stdio: 'pipe' }) } catch (e) { limitErr = String(e.stderr) }
  check(/allows 3 active members/.test(limitErr), 'plan member limit enforced')

  // ------------------------------------------------------------------ webhooks
  console.log('Webhooks')
  const sid = s.square_subscription_id
  check((await webhook({ event_id: `bad-${stamp}`, type: 'subscription.updated', data: { id: sid } }, { sign: false })).status === 401, 'unsigned webhook rejected')
  check(sql(`select count(*) from billing_events where event_id = 'bad-${stamp}'`) === '0', 'rejected webhook not stored')
  // The trial ends and Square starts billing.
  sql(`update organizations set trial_ends_at = now() - interval '1 minute' where id = '${org}'`)
  square.activate(sid)
  const evt = { merchant_id: 'M1', type: 'subscription.updated', event_id: `evt-${stamp}`, created_at: new Date().toISOString(), data: { type: 'subscription', id: sid, object: { subscription: { id: sid, status: 'ACTIVE', customer_id: s.square_customer_id } } } }
  check((await webhook(evt)).status === 200, 'signed webhook accepted')
  s = subRow()
  check(s.status === 'active' && !!s.current_period_end, `status refreshed from Square API, not the webhook body (active through ${s.current_period_end})`)
  const again = await webhook(evt)
  check(again.status === 200 && again.body.duplicate === true, 'repeated event acknowledged without reprocessing')
  check(sql(`select count(*) from billing_events where event_id = 'evt-${stamp}' and processed_at is not null and organization_id = '${org}'`) === '1', 'event recorded once, linked to the organization')
  // A webhook whose body claims something Square does not confirm changes nothing.
  await webhook({ ...evt, event_id: `lie-${stamp}`, data: { ...evt.data, object: { subscription: { id: sid, status: 'CANCELED' } } } })
  check(subRow().status === 'active', 'webhook body cannot override Square state')

  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
  square.addInvoice(sid, { status: 'PAID', amount: 2900, dueDate: yesterday })
  const failInv = square.addInvoice(sid, { status: 'UNPAID', amount: 2900, dueDate: yesterday })
  await webhook({ type: 'invoice.scheduled_charge_failed', event_id: `inv-${stamp}`, data: { type: 'invoice', id: failInv.id, object: { invoice: { id: failInv.id, subscription_id: sid } } } })
  s = subRow()
  check(s.status === 'past_due' && !!s.past_due_since, 'unpaid due invoice marks the subscription past due')
  check(sql(`select count(*) from billing_payments where organization_id = '${org}'`) === '2', 'invoices stored as payment history')
  check(access().access === 'full' && access().state === 'past_due', 'past due keeps full access during the grace period')
  await o.reload()
  await o.getByTestId('billing-banner').waitFor()
  check(await o.getByTestId('billing-banner').getAttribute('data-state') === 'past_due', 'app banner warns about the failed payment')
  await o.getByTestId('billing-payments').getByRole('row').nth(2).waitFor()
  check(await o.getByTestId('billing-payments').getByRole('row').count() === 3, 'payment history lists invoices')
  check((await o.getByTestId('billing-payments').getByRole('link', { name: 'View' }).first().getAttribute('href')).startsWith('https://squareupsandbox.com/'), 'invoices link to their Square page')
  await o.screenshot({ path: `${SHOTS}/04-past-due.png` })

  // Grace period over: read-only.
  sql(`update subscriptions set past_due_since = now() - interval '8 days' where organization_id = '${org}'`)
  check(access().access === 'read_only', 'after the grace period the organization is read-only')
  await o.reload()
  await o.getByTestId('billing-banner').getByText(/read-only/).waitFor()
  const write = await o.evaluate(async ({ orgId, url, anon }) => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'))
    const t = JSON.parse(localStorage.getItem(key)).access_token
    const h = { apikey: anon, Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }
    const ins = await fetch(`${url}/rest/v1/classes`, { method: 'POST', headers: h, body: JSON.stringify({ organization_id: orgId, name: 'Blocked' }) })
    const read = await fetch(`${url}/rest/v1/students?select=id&organization_id=eq.${orgId}`, { headers: h }).then((r) => r.json())
    return { insert: ins.status, read: read.length }
  }, { orgId: org, url: env.VITE_SUPABASE_URL, anon: env.VITE_SUPABASE_ANON_KEY })
  check(write.insert === 403 && write.read === 3, 'read-only: writes refused by the database, data still readable')
  await o.goto(`${APP}/app/members`)
  await o.getByText('One', { exact: false }).first().waitFor()
  check(true, 'members still viewable in read-only mode')
  await o.screenshot({ path: `${SHOTS}/05-read-only.png` })

  // Card updated and the invoice paid: back to active.
  await o.goto(`${APP}/app/settings/billing`)
  await o.getByRole('button', { name: 'Update card' }).click()
  await o.getByRole('dialog').getByLabel('Card number').fill('5555555555554444')
  await o.getByRole('dialog').getByRole('button', { name: 'Save card' }).click()
  await o.getByText('Payment method updated').first().waitFor()
  const put = square.requests(new RegExp(`/v2/subscriptions/${sid}$`)).filter((r) => r.method === 'PUT').at(-1)
  check(!!put?.body.subscription.card_id, 'subscription switched to the new card in Square')
  check(subRow().card_last4 === '4444' && (await o.getByTestId('billing-card').innerText()).includes('4444'), 'new card shown')
  square.setInvoiceStatus(failInv.id, 'PAID')
  await webhook({ type: 'invoice.payment_made', event_id: `paid-${stamp}`, data: { type: 'invoice', id: failInv.id, object: { invoice: { id: failInv.id, subscription_id: sid } } } })
  check(subRow().status === 'active' && subRow().past_due_since === null && access().access === 'full', 'paid invoice restores full access')

  // ------------------------------------------------------------------ change plan, cancel, resume
  console.log('Plan change, cancel, resume')
  await o.reload()
  await o.getByRole('button', { name: 'Change plan' }).click()
  await o.getByRole('article', { name: 'Plus plan' }).getByRole('button', { name: 'Switch to Plus' }).click()
  await o.getByRole('dialog').getByRole('button', { name: 'Switch plan' }).click()
  await o.getByText('Plan change scheduled').first().waitFor()
  const plusVars = JSON.parse(sql(`select square_variations from subscription_plans where id = '${plus}'`))
  check(square.requests(`/v2/subscriptions/${sid}/swap-plan`).at(-1)?.body.new_plan_variation_id === plusVars.promo_monthly.id, 'plan swap requested at the promotional price variation')
  check(sql(`select count(*) from audit_logs where organization_id = '${org}' and action = 'billing.plan_changed'`) === '1', 'plan change audited')

  await o.getByRole('button', { name: 'Cancel subscription' }).click()
  await o.getByRole('dialog').getByRole('button', { name: 'Cancel subscription' }).click()
  await o.getByText('Subscription will cancel at the end of the period').first().waitFor()
  s = subRow()
  check(!!s.canceled_date && access().state === 'canceling' && access().access === 'full', 'canceled at period end; access continues until then')
  await o.getByRole('button', { name: 'Keep subscription' }).click()
  await o.getByText('Your subscription will continue').first().waitFor()
  check(subRow().canceled_date === null && access().state === 'active', 'resume removes the scheduled cancellation')
  await o.screenshot({ path: `${SHOTS}/06-active.png` })

  // Sync button
  await o.getByRole('button', { name: 'Refresh status' }).click()
  await o.getByText('Billing refreshed from Square').first().waitFor()
  check(true, 'manual refresh from Square works')

  // ------------------------------------------------------------------ roles
  console.log('Roles')
  const admin2 = await createUser({ email: `p7orgadmin${stamp}@example.test`, name: 'Ada Admin' })
  sql(`insert into organization_members (organization_id, user_id, role, status) values ('${org}', '${admin2.id}', 'admin', 'active')`)
  const staff = await createUser({ email: `p7staff${stamp}@example.test`, name: 'Sam Staff' })
  sql(`insert into organization_members (organization_id, user_id, role, status) values ('${org}', '${staff.id}', 'staff', 'active')`)
  const AD = await login(browser, admin2)
  await AD.p.goto(`${APP}/app/settings/billing`)
  await AD.p.getByText('Only the organization owner can change billing.').waitFor()
  check(await AD.p.getByRole('button', { name: 'Cancel subscription' }).count() === 0, 'organization admins see billing read-only')
  await AD.ctx.close()
  const ST = await login(browser, staff)
  await ST.p.goto(`${APP}/app/settings/billing`)
  await ST.p.getByText("You don't have access to this page").waitFor()
  check(true, 'staff cannot open billing')
  await ST.ctx.close()

  // ------------------------------------------------------------------ platform controls
  console.log('Platform admin billing controls')
  const trialOrg = await createUser({ email: `p7trial${stamp}@example.test`, name: 'Tina Trial', org: `Expired Club ${tag}` })
  sql(`update organizations set trial_ends_at = now() - interval '1 day' where id = '${trialOrg.orgId}'`)
  check(JSON.parse(sql(`select private.billing_summary('${trialOrg.orgId}')`)).state === 'expired', 'trial ended without a plan → expired, read-only')
  await a.goto(`${APP}/app/admin/organizations`)
  await a.getByRole('tab', { name: /^Approved/ }).click()
  await a.getByText(`Expired Club ${tag}`).click()
  const drawer = a.getByRole('dialog')
  await drawer.getByText('Trial ended').waitFor()
  await drawer.getByLabel('Complimentary (full access without paying)').check()
  await drawer.getByRole('button', { name: 'Save billing' }).click()
  await a.getByText('Billing updated').first().waitFor()
  check(JSON.parse(sql(`select private.billing_summary('${trialOrg.orgId}')`)).state === 'exempt', 'platform admin can comp an organization')
  check(sql(`select count(*) from audit_logs where organization_id = '${trialOrg.orgId}' and action = 'billing.admin_update'`) === '1', 'comp change audited')
  await a.screenshot({ path: `${SHOTS}/07-admin-org-billing.png` })

  // ------------------------------------------------------------------ PWA (production build)
  console.log('PWA')
  execSync('npm run build', { stdio: 'pipe' })
  const preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '4173', '--strictPort'], { stdio: 'pipe' })
  try {
    for (let i = 0; i < 50; i++) { try { if ((await fetch('http://localhost:4173/')).ok) break } catch { /* starting */ } await sleep(200) }
    const manifest = await (await fetch('http://localhost:4173/manifest.webmanifest')).json()
    check(manifest.display === 'standalone' && manifest.start_url === '/app' && manifest.icons.some((i) => i.purpose === 'maskable') && manifest.icons.some((i) => i.sizes === '512x512'), 'manifest: standalone, start URL, 192/512/maskable icons')
    for (const icon of manifest.icons) check((await fetch(`http://localhost:4173${icon.src}`)).headers.get('content-type') === 'image/png', `icon ${icon.src} served`)
    const sw = await (await fetch('http://localhost:4173/sw.js')).text()
    check(!sw.includes('__PRECACHE__') && /const PRECACHE = \["\/assets\//.test(sw), 'service worker built with the precache list')
    const pctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const pp = await pctx.newPage()
    watch(pp, 'pwa')
    await pp.goto('http://localhost:4173/login')
    await pp.getByLabel('Email').fill(owner.email)
    await pp.getByLabel(/^Password/).fill(owner.password)
    await pp.getByRole('button', { name: 'Sign in' }).click()
    await pp.waitForURL((u) => u.pathname.startsWith('/app'))
    await pp.evaluate(async () => { await navigator.serviceWorker.ready })
    await pp.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => pp.reload())
    await pp.waitForFunction(async () => (await caches.keys()).includes('rc-assets') && (await (await caches.open('rc-assets')).keys()).length > 20, null, { timeout: 20000 })
    check(true, 'service worker installed and precached the app')
    check(await pp.evaluate(() => document.querySelector('link[rel=manifest]')?.getAttribute('href')) === '/manifest.webmanifest', 'app pages use the main manifest')
    await pctx.setOffline(true)
    await pp.reload()
    await pp.getByTestId('offline-banner').waitFor()
    check(await pp.getByTestId('offline-banner').getByText('You are offline.').isVisible(), 'app opens offline from the cache and says it is offline')
    await pp.screenshot({ path: `${SHOTS}/08-offline.png` })
    await pp.goto('http://localhost:4173/kiosk')
    await pp.getByLabel('Pairing code').waitFor()
    check(await pp.evaluate(() => document.querySelector('link[rel=manifest]')?.getAttribute('href')) === '/kiosk.webmanifest', 'kiosk page opens offline and offers its own full-screen manifest')
    await pctx.setOffline(false)
    await pctx.close()
  } finally {
    preview.kill()
  }

  check(errors.length === 0, `no page errors (${errors.length})`)
  console.log('\nPhase 7 E2E: all checks passed')
} finally {
  await browser.close()
  await square.close()
}
