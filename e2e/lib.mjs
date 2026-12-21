// Shared helpers for E2E scripts (local Supabase + Vite dev server).
import { createRequire } from 'node:module'
import { execSync } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
export const { chromium } = createRequire(import.meta.url)('playwright')

export const APP = 'http://localhost:5173'
export const env = Object.fromEntries(readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)))
export const sql = (q) => execSync(`psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -tAc "${q.replace(/"/g, '\\"')}"`, { env: { ...process.env, PGPASSWORD: 'postgres' } }).toString().trim()
export const check = (cond, msg) => { if (!cond) throw new Error(`FAILED: ${msg}`); console.log(`  ✓ ${msg}`) }
export const shots = (dir) => { mkdirSync(dir, { recursive: true }); return dir }
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Creates a confirmed user; with `org`, also an organization (approved unless status given) owned by them. */
export async function createUser({ email, password = 'Passw0rd!x', name = 'Test User', org, status = 'approved', timezone = 'America/Chicago' }) {
  const body = { email, password, email_confirm: true, user_metadata: { full_name: name } }
  if (org) body.user_metadata.registration = { organization_name: org, organization_type: 'school', admin_name: name, timezone, terms_accepted: true, terms_version: '2026-12' }
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then((r) => r.json())
  if (!res.id) throw new Error(`createUser failed: ${JSON.stringify(res)}`)
  let orgId = null
  if (org) {
    orgId = sql(`select organization_id from organization_members where user_id = '${res.id}'`)
    if (!orgId) throw new Error('organization not created')
    if (status !== 'pending') sql(`update organizations set approval_status = '${status}' where id = '${orgId}'`)
  }
  return { id: res.id, email, password, orgId }
}

export async function login(browser, user, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opts })
  const p = await ctx.newPage()
  await p.goto(`${APP}/login`)
  await p.getByLabel('Email').fill(user.email)
  await p.getByLabel(/^Password/).fill(user.password)
  await p.getByRole('button', { name: 'Sign in' }).click()
  await p.waitForURL((u) => u.pathname.startsWith('/app'))
  return { ctx, p }
}

/** Types like a USB keyboard-wedge scanner: fast keystrokes then Enter, with no field focused. */
export async function wedgeScan(p, code) {
  await p.evaluate(() => (document.activeElement instanceof HTMLElement) && document.activeElement.blur())
  for (const ch of code) await p.keyboard.press(ch, { delay: 0 })
  await p.keyboard.press('Enter')
}
