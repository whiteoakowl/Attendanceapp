// Phase 2 end-to-end: members, classes, import, check-in/out (ID, wedge scanner, offline), spreadsheets, dashboard, history.
// Usage: node e2e/phase2.mjs [screenshotDir]
import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { APP, check, chromium, createUser, login, shots, sleep, sql, wedgeScan } from './lib.mjs'

const SHOTS = shots(process.argv[2] ?? 'test-results/phase2')
const stamp = Date.now()
const tag = String(stamp % 100000)
const owner = await createUser({ email: `p2owner${stamp}@example.test`, name: 'Riley Owner', org: `Cedar Hill School ${tag}` })
// Scans in this run count as on time whatever the hour: the day starts this hour and late begins 10 hours later.
sql(`update organizations set day_start_time = date_trunc('hour', now() at time zone timezone)::time, late_after_minutes = 600 where id = '${owner.orgId}'`)
const viewer = await createUser({ email: `p2viewer${stamp}@example.test`, name: 'Val Viewer' })
sql(`insert into organization_members (organization_id, user_id, role) values ('${owner.orgId}', '${viewer.id}', 'viewer')`)
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const org = owner.orgId
const code = (s) => `${s}${tag}`

const csvPath = `${SHOTS}/roster.csv`
writeFileSync(csvPath, [
  'Student ID,First Name,Last Name,Grade,Class,Parent Email',
  `${code('B1')},Ben,Ortiz,5,Algebra ${tag};Choir ${tag},ben.parent@example.test`,
  `${code('B2')},Cara,Nguyen,5,Choir ${tag},not-an-email`,
  `${code('B3')},Dev,Patel,6,,`,
  `${code('B3')},Dup,Row,6,,`,
].join('\n'))
const xlsxPath = `${SHOTS}/roster.xlsx`
execSync(`python3 -c "
import openpyxl,sys
wb=openpyxl.Workbook(); ws=wb.active
ws.append(['Name','Student ID','Grade'])
ws.append(['Eli Brooks','${code('X1')}','4'])
ws.append(['Fay Kim','${code('X2')}','4'])
wb.save(sys.argv[1])" ${xlsxPath}`)

const browser = await chromium.launch()
try {
  let { ctx, p } = await login(browser, owner)
  p.on('pageerror', (e) => console.log('  [pageerror]', e.message))

  // ------------------------------------------------------------- classes
  console.log('Classes')
  await p.goto(`${APP}/app/members/classes`)
  for (const [name, start] of [[`Algebra ${tag}`, '00:01'], [`Choir ${tag}`, '23:59']]) {
    await p.getByRole('button', { name: 'New class' }).first().click()
    await p.getByLabel('Class name').fill(name)
    await p.getByLabel('Start time').fill(start)
    await p.getByLabel('Late after (minutes)').fill('5')
    await p.getByRole('button', { name: 'Create class' }).click()
    await p.getByRole('dialog').waitFor({ state: 'detached' })
  }
  check(sql(`select count(*) from classes where organization_id='${org}'`) === '2', 'two classes created')

  // ------------------------------------------------------------- add student manually
  console.log('Members')
  await p.goto(`${APP}/app/members`)
  await p.getByRole('button', { name: 'Add student' }).first().click()
  await p.getByLabel('First name').fill('Ava')
  await p.getByLabel('Last name').fill('Stone')
  await p.getByLabel('Student ID').fill(code('A1'))
  await p.getByRole('button', { name: `Algebra ${tag}` }).click()
  await p.screenshot({ path: `${SHOTS}/01-add-student.png` })
  await p.getByRole('dialog').getByRole('button', { name: 'Add student' }).click()
  await p.getByRole('dialog').waitFor({ state: 'detached' })
  check(sql(`select count(*) from students s join class_enrollments e on e.student_id=s.id where s.student_code='${code('A1')}'`) === '1', 'student created and enrolled in class')
  await p.getByLabel('Search members').fill('Stone')
  await p.getByText('Stone').first().waitFor()

  // duplicate ID is rejected with a friendly message
  await p.getByRole('button', { name: 'Add student' }).first().click()
  await p.getByLabel('First name').fill('Other')
  await p.getByLabel('Last name').fill('Kid')
  await p.getByLabel('Student ID').fill(code('A1'))
  await p.getByRole('dialog').getByRole('button', { name: 'Add student' }).click()
  await p.getByRole('dialog').getByText(/already/i).first().waitFor()
  check(true, 'duplicate student ID rejected')
  await p.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()

  // ------------------------------------------------------------- import CSV
  console.log('Import')
  await p.goto(`${APP}/app/members/import`)
  await p.locator('input[type=file]').setInputFiles(csvPath)
  await p.getByRole('button', { name: 'Review import' }).click()
  await p.getByText('Rows with errors').waitFor()
  await p.screenshot({ path: `${SHOTS}/02-import-preview.png`, fullPage: true })
  await p.getByRole('button', { name: /^Import \d/ }).click()
  await p.getByText('Students created').waitFor()
  await p.screenshot({ path: `${SHOTS}/03-import-done.png` })
  check(sql(`select count(*) from students where organization_id='${org}' and student_code like 'B%${tag}'`) === '3', 'CSV import created 3 students (duplicate row rejected)')
  check(sql(`select count(*) from class_enrollments e join students s on s.id=e.student_id where s.student_code='${code('B1')}'`) === '2', 'import enrolled into two classes')
  check(sql(`select coalesce(guardian_email,'null') from students where student_code='${code('B2')}' and organization_id='${org}'`) === 'null', 'invalid email dropped')

  // re-import keeps existing data
  sql(`update students set grade='7' where student_code='${code('B3')}' and organization_id='${org}'`)
  await p.getByRole('button', { name: 'Import another file' }).click()
  await p.locator('input[type=file]').setInputFiles(csvPath)
  await p.getByRole('button', { name: 'Review import' }).click()
  await p.getByRole('button', { name: /^Import \d/ }).click()
  await p.getByText('Existing kept').waitFor()
  check(sql(`select grade from students where student_code='${code('B3')}' and organization_id='${org}'`) === '7', 're-import does not overwrite existing student without confirmation')

  await p.getByRole('button', { name: 'Import another file' }).click()
  await p.locator('input[type=file]').setInputFiles(xlsxPath)
  await p.getByRole('button', { name: 'Review import' }).click()
  await p.getByRole('button', { name: /^Import \d/ }).click()
  await p.getByText('Students created').waitFor()
  check(sql(`select first_name||' '||last_name from students where student_code='${code('X1')}' and organization_id='${org}'`) === 'Eli Brooks', 'XLSX import with single Name column')

  // ------------------------------------------------------------- check-in
  console.log('Check in / out')
  await p.goto(`${APP}/app/attendance/check-in`)
  const result = p.getByTestId('scan-result')
  const scan = async (value) => { await p.getByLabel('Student ID').fill(value); await p.getByLabel('Student ID').press('Enter'); await sleep(150); await p.waitForFunction(() => !document.querySelector('form button[type=submit] svg.animate-spin')) }
  await scan(code('A1'))
  await result.waitFor()
  check(await result.getAttribute('data-result') === 'checked_in', 'ID entry checks in (overall)')
  await p.screenshot({ path: `${SHOTS}/04-checkin.png` })
  await scan(code('A1'))
  await p.waitForFunction(() => document.querySelector('[data-testid=scan-result]')?.getAttribute('data-result') === 'already_checked_in')
  check(true, 'duplicate check-in prevented')
  await wedgeScan(p, code('B1'))
  await p.getByTestId('scan-result').getByText('Ben Ortiz').waitFor()
  check(sql(`select r.status from attendance_records r join attendance_sessions s on s.id=r.session_id join students st on st.id=r.student_id where s.class_id is null and st.student_code='${code('B1')}'`) === 'present', 'USB keyboard-wedge scan checks in without a focused field')
  await scan('NOPE-0000')
  await p.waitForFunction(() => document.querySelector('[data-testid=scan-result]')?.getAttribute('data-result') === 'not_found')
  check(true, 'unknown ID reported')

  await p.getByLabel('Attendance for').selectOption({ label: `Algebra ${tag}` })
  await scan(code('A1'))
  await p.waitForFunction(() => document.querySelector('[data-testid=scan-result]')?.getAttribute('data-result') === 'checked_in')
  check(await result.getByText('Late', { exact: true }).isVisible(), 'class check-in after start time is late')
  await scan(code('B2'))
  await p.waitForFunction(() => document.querySelector('[data-testid=scan-result]')?.getAttribute('data-result') === 'not_enrolled')
  check(true, 'student not enrolled in class is rejected')
  check(sql(`select count(*) from attendance_records r join attendance_sessions s on s.id=r.session_id where s.organization_id='${org}' and s.class_id is null and r.student_id=(select id from students where student_code='${code('A1')}')`) === '1', 'class check-in did not create a second overall record')

  await p.getByLabel('Attendance for').selectOption({ label: 'Overall group' })
  await p.getByRole('radio', { name: 'Check out' }).click()
  await scan(code('A1'))
  await p.waitForFunction(() => document.querySelector('[data-testid=scan-result]')?.getAttribute('data-result') === 'checked_out')
  check(true, 'check-out recorded')
  await scan(code('B3'))
  await p.waitForFunction(() => document.querySelector('[data-testid=scan-result]')?.getAttribute('data-result') === 'not_checked_in')
  check(true, 'check-out without check-in is flagged')

  // offline queue
  await p.getByRole('radio', { name: 'Check in' }).click()
  await ctx.setOffline(true)
  await p.evaluate(() => window.dispatchEvent(new Event('offline')))
  await scan(code('B2'))
  await p.getByText('Saved offline — not yet recorded').waitFor()
  await p.getByText('You are offline', { exact: true }).waitFor()
  await p.screenshot({ path: `${SHOTS}/05-offline.png` })
  const b2 = `select count(*) from attendance_records r join attendance_sessions s on s.id=r.session_id join students st on st.id=r.student_id where s.class_id is null and st.student_code='${code('B2')}' and r.status='present'`
  check(sql(b2) === '0', 'offline scan is not recorded on the server yet')
  await p.close()
  await ctx.setOffline(false)
  p = await ctx.newPage()
  await p.goto(`${APP}/app/attendance/check-in`)
  await p.getByText(/offline scan.*synced/).waitFor({ timeout: 15000 })
  check(sql(b2) === '1', 'offline scan survives reload and syncs when back online')

  // ------------------------------------------------------------- overall spreadsheet
  console.log('Spreadsheets')
  await p.goto(`${APP}/app/attendance/overall`)
  const cell = (first, last) => p.getByRole('button', { name: `${first} ${last}, ${today}: `, exact: false })
  await cell('Ava', 'Stone').waitFor()
  check((await cell('Ava', 'Stone').getAttribute('aria-label')).endsWith('Present'), 'overall sheet shows check-in')
  await p.screenshot({ path: `${SHOTS}/06-overall-sheet.png` })
  await cell('Dev', 'Patel').click()
  await p.getByRole('radio', { name: 'Absent' }).click()
  await p.getByLabel('Note').fill('Called in sick')
  await p.getByRole('button', { name: 'Save' }).click()
  await p.waitForFunction((t) => document.querySelector(`[aria-label="Dev Patel, ${t}: Absent"]`), today)
  check(sql(`select r.status||'|'||r.note from attendance_records r join attendance_sessions s on s.id=r.session_id join students st on st.id=r.student_id where s.class_id is null and st.student_code='${code('B3')}'`) === 'absent|Called in sick', 'manual status + note saved')
  await cell('Dev', 'Patel').click()
  await p.getByRole('radio', { name: 'Present' }).click()
  await p.getByLabel('Reason for correction').fill('Arrived after nurse visit')
  await p.getByRole('button', { name: 'Save' }).click()
  await p.waitForFunction((t) => document.querySelector(`[aria-label="Dev Patel, ${t}: Present"]`), today)
  check(sql(`select reason from attendance_record_changes where student_id=(select id from students where student_code='${code('B3')}') order by id desc limit 1`) === 'Arrived after nurse visit', 'correction reason recorded in history')

  // live update from another device
  sql(`select 1`)
  await p.goto(`${APP}/app/attendance/classes`)
  await p.getByLabel('Class', { exact: true }).selectOption({ label: `Algebra ${tag}` })
  await cell('Ava', 'Stone').waitFor()
  check((await cell('Ava', 'Stone').getAttribute('aria-label')).endsWith('Late'), 'class sheet shows late status')
  await p.screenshot({ path: `${SHOTS}/07-class-sheet.png` })

  // export
  const dl = p.waitForEvent('download')
  await p.getByRole('button', { name: /Export/ }).click()
  await p.getByRole('menuitem', { name: /Excel/ }).click()
  const file = await dl
  check(file.suggestedFilename().endsWith('.xlsx'), 'class sheet exports to Excel')

  // ------------------------------------------------------------- dashboard + history
  console.log('Dashboard & history')
  await p.goto(`${APP}/app`)
  await p.getByText('Last 14 days').waitFor()
  await p.screenshot({ path: `${SHOTS}/08-dashboard.png` })
  const presentTile = await p.getByRole('group', { name: 'Present', exact: true }).innerText()
  check(presentTile.split('\n')[1] === '4', `dashboard present count = 4 (${presentTile.replace(/\n/g, ' ')})`)
  await p.goto(`${APP}/app/attendance/history`)
  await p.getByText('Arrived after nurse visit').waitFor()
  await p.screenshot({ path: `${SHOTS}/09-history.png` })
  check(true, 'history page lists the correction')

  // ------------------------------------------------------------- viewer is read-only
  console.log('Viewer')
  const v = await login(browser, viewer)
  await v.p.goto(`${APP}/app/attendance/overall`)
  await v.p.getByRole('button', { name: `Ava Stone, ${today}: Present` }).waitFor()
  await v.p.getByRole('button', { name: `Ava Stone, ${today}: Present` }).click()
  check(!(await v.p.getByRole('radio', { name: 'Absent' }).isVisible()), 'viewer cannot edit attendance cells')
  check(!(await v.p.getByRole('link', { name: 'Check In / Out' }).isVisible()), 'check-in hidden from viewer nav')
  await v.p.goto(`${APP}/app/attendance/check-in`)
  check(!(await v.p.getByLabel('Student ID').isVisible()), 'viewer cannot open the check-in screen')
  await v.ctx.close()

  // ------------------------------------------------------------- mobile
  console.log('Mobile')
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, storageState: await ctx.storageState() })
  const mp = await m.newPage()
  await mp.goto(`${APP}/app/attendance/check-in`)
  await mp.getByLabel('Student ID').waitFor()
  await mp.screenshot({ path: `${SHOTS}/10-mobile-checkin.png`, fullPage: true })
  await mp.goto(`${APP}/app`)
  await mp.getByText('Last 14 days').waitFor()
  await mp.screenshot({ path: `${SHOTS}/11-mobile-dashboard.png`, fullPage: true })
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  check(!overflow, 'dashboard has no horizontal overflow on mobile')
  await m.close()

  console.log('\nAll Phase 2 E2E checks passed.')
} finally {
  await browser.close()
}
