// Captures real screenshots of the running app for the public homepage (public/marketing/*.jpg).
// Seeds a demo organization in the LOCAL database, drives the real screens, and saves the images.
// Usage (local Supabase + `npx vite` running): node scripts/marketing-screens.mjs
import { APP, chromium, createUser, login, sql, wedgeScan } from '../e2e/lib.mjs'
import { mkdirSync } from 'node:fs'

const OUT = 'public/marketing'
mkdirSync(OUT, { recursive: true })
const stamp = Date.now()
const owner = await createUser({ email: `demo${stamp}@example.test`, name: 'Maya Robinson', org: 'Riverside Academy', timezone: 'America/Chicago' })
const org = owner.orgId
sql(`update organizations set day_start_time = '08:00', late_after_minutes = 45, billing_exempt = true where id = '${org}'`)

const first = ['Olivia', 'Liam', 'Amara', 'Noah', 'Sofia', 'Mateo', 'Ava', 'Ethan', 'Priya', 'Lucas', 'Zoe', 'Elijah', 'Hana', 'James', 'Isabella', 'Kai', 'Mia', 'Omar', 'Chloe', 'Daniel', 'Leila', 'Henry', 'Grace', 'Diego', 'Nora', 'Samuel', 'Aaliyah', 'Leo', 'Emma', 'Yusuf', 'Ruby', 'Caleb', 'Ines', 'Jack', 'Mei', 'Theo']
const last = ['Bennett', 'Okafor', 'Nguyen', 'Garcia', 'Patel', 'Rossi', 'Kim', 'Johnson', 'Sharma', 'Martin', 'Cohen', 'Williams', 'Tanaka', 'Murphy', 'Lopez', 'Anderson', 'Chen', 'Haddad', 'Dubois', 'Park', 'Rahman', 'Clarke', 'Novak', 'Ramirez', 'Lindqvist', 'Adeyemi', 'Jackson', 'Moreau', 'Fischer', 'Aziz', 'Walsh', 'Brooks', 'Silva', 'Turner', 'Wong', 'Hughes']
sql(`insert into students (organization_id, student_code, first_name, last_name, grade, guardian_name, guardian_phone) values
  ${first.map((f, i) => `('${org}', '${String(10400 + i * 7)}', '${f}', '${last[i]}', '${6 + (i % 3)}', 'Parent ${last[i]}', '+1555010${String(i).padStart(4, '0')}')`).join(', ')}`)
sql(`insert into classes (organization_id, name, meeting_days, start_time, end_time, location, teacher) values
  ('${org}', 'Robotics Club', '{1,3,5}', '15:30', '17:00', 'Lab 2', 'Mr. Alvarez'),
  ('${org}', 'Jazz Band', '{2,4}', '15:30', '16:45', 'Music Room', 'Ms. Ito'),
  ('${org}', 'Debate Team', '{1,2,3,4,5}', '07:15', '08:00', 'Library', 'Dr. Byrne')`)
const cls = Object.fromEntries(sql(`select name || '=' || id from classes where organization_id = '${org}'`).split('\n').map((l) => l.split('=')))
sql(`insert into class_enrollments (organization_id, class_id, student_id)
  select '${org}', c.id, s.id from classes c join students s on s.organization_id = c.organization_id
  where c.organization_id = '${org}' and (abs(hashtext(c.name || s.student_code)) % 3) = 0`)

// Three weeks of history, written directly (live scans only accept the last 24 hours, by design):
// most members on time, some late, a few absent; Robotics Club meets Mon/Wed/Fri.
sql(`insert into attendance_sessions (organization_id, session_date, class_id, start_time, late_after_minutes)
  select '${org}', d::date, c.id, coalesce(c.start_time, '08:00'), 10
  from generate_series(current_date - 21, current_date - 1, '1 day') d
  cross join (select null::uuid as id, null::time as start_time, '{1,2,3,4,5}'::int[] as days
              union all select id, start_time, meeting_days from classes where id = '${cls['Robotics Club']}') c
  where extract(isodow from d)::int = any (c.days)`)
sql(`insert into attendance_records (organization_id, session_id, student_id, status, check_in_at, check_out_at, check_in_source)
  select '${org}', se.id, st.id, x.status,
    case when x.status <> 'absent' then (se.session_date + se.start_time + make_interval(mins => case when x.status = 'late' then 12 + x.r % 15 else -(x.r % 20) end)) at time zone 'America/Chicago' end,
    case when x.status <> 'absent' and se.class_id is null and x.r % 3 = 0 then (se.session_date + time '15:20' + make_interval(mins => x.r % 25)) at time zone 'America/Chicago' end,
    case when x.status <> 'absent' then (array['id','scanner','kiosk'])[1 + x.r % 3] end
  from attendance_sessions se
  join students st on st.organization_id = se.organization_id
  cross join lateral (select abs(hashtext(st.student_code || se.session_date::text || coalesce(se.class_id::text, ''))) % 100 as r) h
  cross join lateral (select h.r, case when h.r < 7 then 'absent' when h.r < 17 then 'late' else 'present' end::attendance_status as status) x
  where se.organization_id = '${org}' and se.session_date < current_date
    and (se.class_id is null or exists (select 1 from class_enrollments e where e.class_id = se.class_id and e.student_id = st.id))`)
const ids = first.map((_, i) => String(10400 + i * 7))
// Today so far
ids.slice(0, 27).forEach((code, i) => sql(`select private.process_scan('${org}', '${code}', 'in', null, gen_random_uuid(), now() - interval '${40 + i * 3} minutes', 'id', null, null)`))

const browser = await chromium.launch()
const shot = (p, name, opts = {}) => p.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 82, ...opts })
try {
  const { ctx, p } = await login(browser, owner, { viewport: { width: 1360, height: 820 }, deviceScaleFactor: 1.5 })
  await p.waitForTimeout(800)
  await p.goto(`${APP}/app`)
  await p.waitForLoadState('networkidle')
  await p.waitForTimeout(800)
  await shot(p, 'dashboard')

  await p.goto(`${APP}/app/members`)
  await p.waitForLoadState('networkidle')
  await p.waitForTimeout(800)
  await shot(p, 'members')

  await p.goto(`${APP}/app/attendance/classes`)
  await p.waitForLoadState('networkidle')
  await p.locator('select[aria-label="Class"]').selectOption({ label: 'Robotics Club' })
  await p.waitForTimeout(600)
  await p.locator('select[aria-label="Range"]').selectOption('14')
  await p.getByRole('button', { name: 'Previous range' }).click()
  await p.waitForTimeout(1200)
  await shot(p, 'attendance')

  await p.goto(`${APP}/app/attendance/check-in`)
  await p.waitForLoadState('networkidle')
  await p.waitForTimeout(600)
  for (const code of ids.slice(27, 31)) { await wedgeScan(p, code); await p.waitForTimeout(500) }
  await p.waitForTimeout(400)
  await shot(p, 'checkin')

  await p.goto(`${APP}/app/reports?report=monthly`)
  await p.waitForLoadState('networkidle')
  await p.waitForTimeout(1500)
  await shot(p, 'reports')

  await p.goto(`${APP}/app/design/templates`)
  await p.getByRole('button', { name: 'Use template' }).first().waitFor()
  await p.getByRole('button', { name: 'Use template' }).first().click()
  await p.getByRole('dialog').getByLabel('Name').fill('Open House badge')
  await p.getByRole('button', { name: 'Create and open' }).click()
  await p.waitForURL(/\/app\/design\/name-tags\/[0-9a-f-]{36}$/)
  await p.waitForTimeout(1500)
  await p.getByRole('button', { name: 'Sample data' }).click()
  await p.getByRole('menuitem', { name: /Olivia Bennett/ }).click()
  await p.getByRole('button', { name: 'Zoom out' }).click()
  await p.getByRole('button', { name: 'Zoom out' }).click()
  await p.waitForTimeout(800)
  await shot(p, 'nametags')

  await p.goto(`${APP}/app/kiosk`)
  await p.getByRole('button', { name: 'New kiosk' }).first().click()
  const dlg = p.getByRole('dialog')
  await dlg.getByLabel('Name').fill('Front Lobby')
  await dlg.getByRole('button', { name: 'Create and design' }).click()
  await p.waitForURL(/\/app\/kiosk\/designer\/[0-9a-f-]{36}$/)
  await p.getByTestId('kiosk-preview').waitFor()
  await p.waitForTimeout(1200)
  await shot(p, 'kiosk')

  await p.goto(`${APP}/app/absences/form`)
  await p.getByLabel('Title').fill('Report an absence — Riverside Academy')
  await p.getByRole('button', { name: 'Save changes' }).click()
  await p.getByText('Absence form saved').first().waitFor()
  await p.getByRole('button', { name: 'Publish', exact: true }).click()
  await p.getByText('Published', { exact: true }).waitFor()
  await p.getByRole('tab', { name: 'Sharing' }).click()
  const accessCode = (await p.getByTestId('access-code').innerText()).trim()
  const slug = sql(`select slug from absence_forms where organization_id = '${org}'`)
  const phone = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const m = await phone.newPage()
  await m.goto(`${APP}/absence/${slug}`)
  await m.getByLabel('Access code').fill(accessCode)
  await m.getByRole('button', { name: 'Continue' }).click()
  await m.getByRole('combobox', { name: 'Student' }).fill('oli')
  await m.getByRole('option', { name: /Olivia B\./ }).click()
  await m.waitForLoadState('networkidle')
  await m.waitForTimeout(800)
  await shot(m, 'absence')
  await phone.close()
  await ctx.close()
  console.log(`Saved screenshots to ${OUT}/ (demo org ${org})`)
} finally {
  await browser.close()
}
