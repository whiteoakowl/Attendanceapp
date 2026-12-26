// Phase 1 end-to-end workflow against the local Supabase stack + Vite dev server.
// Usage: node e2e/phase1.mjs [screenshotDir]
// Requires: `npx supabase start`, `npm run dev`, and .env.local (see README).
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
import { execSync } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'

const APP = 'http://localhost:5173'
const MAIL = 'http://127.0.0.1:54324'
const SHOTS = process.argv[2] ?? 'test-results/phase1'
mkdirSync(SHOTS, { recursive: true })
const env = Object.fromEntries(readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)))
const stamp = Date.now()
const owner = { email: `owner${stamp}@example.test`, password: 'Passw0rd!x' }
const ops = { email: `ops${stamp}@example.test`, password: 'Passw0rd!x' }
const staffEmail = `staff${stamp}@example.test`
const orgName = `Maple Grove Academy ${stamp % 10000}`

const sql = (q) => execSync(`psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -tAc "${q.replace(/"/g, '\\"')}"`, { env: { ...process.env, PGPASSWORD: 'postgres' } }).toString().trim()
const check = (cond, msg) => { if (!cond) throw new Error(`FAILED: ${msg}`); console.log(`  ✓ ${msg}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function mailLink(to, match) {
  for (let i = 0; i < 30; i++) {
    const list = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json()
    if (list.messages?.length) {
      const msg = await (await fetch(`${MAIL}/api/v1/message/${list.messages[0].ID}`)).json()
      const link = [...msg.HTML.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&')).find((h) => h.includes(match))
      if (link) return link
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`No email for ${to}`)
}

// Local test database: forget earlier runs' signups so the per-address daily limit does not apply.
sql(`delete from signup_attempts`)
const browser = await chromium.launch()
try {
  // ---------------------------------------------------------------- registration
  console.log('Registration')
  const ownerCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const p = await ownerCtx.newPage()
  await p.goto(`${APP}/register`)
  await p.getByRole('button', { name: 'Create account' }).click()
  check(await p.getByText('Enter your organization name').isVisible(), 'client validation shows errors on empty submit')
  await p.getByLabel('Organization name').fill(orgName)
  await p.getByLabel('Organization type').selectOption('school')
  await p.getByLabel('Time zone').selectOption('America/Chicago')
  await p.getByLabel('City').fill('Austin')
  await p.getByLabel('State').fill('TX')
  await p.getByLabel('Your name').fill('Morgan Lee')
  await p.getByLabel('Mobile phone').fill('(512) 555-0142')
  await p.getByRole('checkbox', { name: /Text me about/ }).check()
  await p.getByLabel('Email').fill(owner.email)
  await p.getByLabel(/^Password/).fill(owner.password)
  await p.getByLabel('Confirm password').fill('mismatch1')
  await p.getByRole('checkbox', { name: /I agree/ }).check()
  await p.getByRole('button', { name: 'Create account' }).click()
  check(await p.getByText('Passwords do not match').isVisible(), 'password mismatch rejected')
  await p.getByLabel('Confirm password').fill(owner.password)
  await p.screenshot({ path: `${SHOTS}/01-register.png`, fullPage: true })
  // The server refuses forms completed faster than a person can type (spam protection, see phase9).
  await sleep(2600)
  await p.getByRole('button', { name: 'Create account' }).click()
  await p.waitForURL('**/check-email')
  check(sql(`select count(*) from organizations where name = '${orgName}'`) === '0', 'no organization before email verification')

  const verify = await mailLink(owner.email, '/auth/v1/verify')
  await p.goto(verify)
  await p.waitForURL('**/app**')
  await p.getByText('awaiting approval').waitFor()
  check(sql(`select approval_status from organizations where name = '${orgName}'`) === 'pending', 'verified registration creates a pending organization')
  check(sql(`select contact_phone || '|' || sms_opt_in from organizations where name = '${orgName}'`) === '+15125550142|true', 'phone normalized and SMS consent stored')
  await p.screenshot({ path: `${SHOTS}/02-pending.png` })

  // ---------------------------------------------------------------- platform admin approval
  console.log('Platform approval')
  const created = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: ops.email, password: ops.password, email_confirm: true, user_metadata: { full_name: 'Platform Ops' } }),
  }).then((r) => r.json())
  sql(`insert into platform_admins (user_id) values ('${created.id}')`)
  // Two-step verification for admins is covered by phase9; this suite signs in with a password only.
  sql(`update platform_settings set require_admin_mfa = false`)

  const opsCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const a = await opsCtx.newPage()
  await a.goto(`${APP}/login`)
  await a.getByLabel('Email').fill(ops.email)
  await a.getByLabel('Password').fill(ops.password)
  await a.getByRole('button', { name: 'Sign in' }).click()
  await a.waitForURL('**/app/admin/organizations')
  await a.getByRole('cell', { name: new RegExp(orgName) }).click()
  await a.getByRole('dialog').getByText('Morgan Lee').first().waitFor()
  await a.getByRole('dialog').getByPlaceholder('Add a note…').fill('Verified by phone.')
  await a.getByRole('button', { name: 'Add note' }).click()
  await a.getByText('Verified by phone.').waitFor()
  await a.screenshot({ path: `${SHOTS}/03-admin-drawer.png` })
  await a.getByRole('button', { name: 'Approve' }).click()
  await a.getByRole('dialog', { name: /Approve organization/ }).getByRole('button', { name: 'Approve' }).click()
  await a.getByText('Organization approved').waitFor()
  check(sql(`select approval_status from organizations where name = '${orgName}'`) === 'approved', 'organization approved')
  check(sql(`select status || ':' || coalesce(error,'') from notification_log n join organizations o on o.id = n.organization_id where o.name = '${orgName}'`) === 'skipped:Telnyx is not configured',
    'SMS attempt logged (skipped: Telnyx not configured locally)')
  await a.screenshot({ path: `${SHOTS}/04-admin-approved.png` })

  // ---------------------------------------------------------------- owner uses the app
  console.log('Owner')
  await p.getByRole('button', { name: 'Check again' }).click()
  await p.getByRole('navigation', { name: 'Main' }).waitFor()
  await p.getByRole('heading', { name: 'Today' }).waitFor()
  check(true, 'approved owner lands on the dashboard')
  await p.goto(`${APP}/app/no-such-page`)
  await p.getByText('Page not found').waitFor()
  check(true, 'unknown app address shows page not found')
  await p.goto(`${APP}/app`)
  await p.getByRole('navigation', { name: 'Main' }).waitFor()
  await p.screenshot({ path: `${SHOTS}/05-shell.png` })

  await p.getByRole('link', { name: 'Organization' }).click()
  await p.getByLabel('Late after (min)').fill('15')
  await p.getByRole('button', { name: 'Save changes' }).click()
  await p.getByText('Settings saved').waitFor()
  check(sql(`select late_after_minutes from organizations where name = '${orgName}'`) === '15', 'attendance settings saved to database')
  await p.screenshot({ path: `${SHOTS}/06-org-settings.png` })

  // logo upload (generated PNG)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  await p.locator('input[type=file]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: png })
  await p.getByText('Logo updated').waitFor()
  check(sql(`select logo_path like id || '/logo-%' from organizations where name = '${orgName}'`) === 't', 'logo uploaded to org folder')

  // ---------------------------------------------------------------- invite staff
  console.log('Staff invite')
  await p.getByRole('link', { name: 'Staff & Permissions' }).click()
  await p.getByRole('button', { name: 'Invite staff' }).click()
  await p.getByRole('dialog').getByLabel('Email').fill(staffEmail)
  await p.getByRole('button', { name: 'Send invitation' }).click()
  await p.getByText(`Invitation emailed to ${staffEmail}`).waitFor()
  await p.screenshot({ path: `${SHOTS}/07-invite.png` })
  await p.getByRole('button', { name: 'Done' }).click()

  const inviteLink = await mailLink(staffEmail, '/auth/v1/verify')
  const staffCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const s = await staffCtx.newPage()
  await s.goto(inviteLink)
  await s.waitForURL('**/invite/**')
  await s.getByLabel('Choose a password').fill('Staffpass1')
  await s.getByLabel('Confirm password').fill('Staffpass1')
  await s.getByRole('button', { name: 'Set password & join' }).click()
  await s.waitForURL('**/app')
  check(sql(`select m.role from organization_members m join user_profiles u on u.id = m.user_id where u.email = '${staffEmail}'`) === 'staff', 'invited user joined as staff')
  await s.getByRole('button', { name: 'Open menu' }).click()
  await s.getByRole('navigation', { name: 'Main' }).waitFor()
  check(!(await s.getByRole('link', { name: 'Staff & Permissions' }).count()), 'staff does not see admin settings')
  await s.screenshot({ path: `${SHOTS}/08-mobile-staff-nav.png` })
  await s.goto(`${APP}/app/settings/organization`)
  await s.getByText("You don't have access to this page").waitFor()
  check(true, 'staff blocked from settings route')

  // ---------------------------------------------------------------- suspension blocks access
  console.log('Suspension')
  await a.reload()
  await a.getByRole('tab', { name: /Approved/ }).click()
  await a.getByRole('cell', { name: new RegExp(orgName) }).click()
  await a.getByRole('button', { name: 'Suspend' }).click()
  await a.getByRole('dialog', { name: /Suspend organization/ }).getByRole('textbox').fill('Unpaid invoice')
  await a.getByRole('dialog', { name: /Suspend organization/ }).getByRole('button', { name: 'Suspend' }).click()
  await a.getByText('Organization suspended').waitFor()
  await p.reload()
  await p.getByText('This organization is suspended').waitFor()
  check(true, 'owner sees suspension screen after reload')

  // ---------------------------------------------------------------- password reset
  console.log('Password reset')
  const r = await browser.newPage()
  await r.goto(`${APP}/forgot-password`)
  await r.getByLabel('Email').fill(owner.email)
  await r.getByRole('button', { name: 'Send reset link' }).click()
  await r.getByText('reset link is on its way').waitFor()
  const resetLink = await mailLink(owner.email, 'type=recovery')
  await r.goto(resetLink)
  await r.waitForURL('**/reset-password**')
  await r.getByLabel('New password').fill('Newpass123')
  await r.getByLabel('Confirm password').fill('Newpass123')
  await r.getByRole('button', { name: 'Save password' }).click()
  await r.waitForURL('**/app')
  check(true, 'password reset via email link')

  console.log('\nAll Phase 1 E2E checks passed.')
} finally {
  await browser.close()
}
