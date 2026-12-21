// Phase 6 end-to-end: report center previews, filters, CSV/XLSX/PDF downloads matching the database,
// print layout, export center, audit logging.
// Usage: node e2e/phase6.mjs [screenshotDir]
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { APP, check, chromium, createUser, login, shots, sql } from './lib.mjs'
const require = createRequire(import.meta.url)
const { PDFDocument } = require('pdf-lib')
const { readSheet } = await import('read-excel-file/node')

const SHOTS = shots(process.argv[2] ?? 'test-results/phase6')
const stamp = Date.now()
const tag = String(stamp % 100000)
const owner = await createUser({ email: `p6owner${stamp}@example.test`, name: 'Jordan Reports', org: `Cedar Club ${tag}`, timezone: 'UTC' })
const org = owner.orgId
const names = [['Ana', 'Adams'], ['Ben', 'Brown'], ['Cara', 'Cole'], ['Dev', 'Diaz'], ['Eli', 'Evans'], ['Fay', 'Ford']]
sql(`insert into students (organization_id, student_code, first_name, last_name, grade, guardian_name, guardian_phone) values
  ${names.map(([f, l], i) => `('${org}', 'R${tag}${i}', '${f}', '${l}', '${5 + (i % 3)}', 'Parent ${l}', '555-010${i}')`).join(', ')}`)
sql(`insert into classes (organization_id, name, meeting_days, start_time, end_time) values ('${org}', 'Chess', '{1,3}', '15:00', '16:00')`)
const chess = sql(`select id from classes where organization_id = '${org}' and name = 'Chess'`)
sql(`insert into class_enrollments (organization_id, class_id, student_id) select '${org}', '${chess}', id from students where organization_id = '${org}' and student_code in ('R${tag}0', 'R${tag}1', 'R${tag}2')`)
// Today: 3 check in to the overall group (one checks out), 2 to Chess, one unknown scan.
const scan = (code, dir, cls = 'null') => sql(`select private.process_scan('${org}', '${code}', '${dir}', ${cls === 'null' ? 'null' : `'${cls}'`}, gen_random_uuid(), now(), 'id', null, null)`)
for (const i of [0, 1, 2]) scan(`R${tag}${i}`, 'in')
scan(`R${tag}0`, 'out')
scan(`R${tag}0`, 'in', chess); scan(`R${tag}1`, 'in', chess)
scan('UNKNOWN1', 'in')
const today = sql(`select (now() at time zone 'UTC')::date`)
const historyCount = Number(sql(`select count(*) from attendance_records where organization_id = '${org}'`))

const browser = await chromium.launch()
const errors = []
try {
  const { ctx, p } = await login(browser, owner)
  p.on('pageerror', (e) => { errors.push(e.message); console.log('  [pageerror]', e.message) })
  const download = async (button) => {
    const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: button, exact: true }).click()])
    const path = `${SHOTS}/${d.suggestedFilename()}`
    await d.saveAs(path)
    return { path, name: d.suggestedFilename() }
  }
  const count = async () => Number((await p.getByTestId('report-count').textContent()).match(/[\d,]+/)[0].replace(/,/g, ''))

  console.log('Daily attendance')
  await p.goto(`${APP}/app/reports`)
  await p.getByTestId('report-title').getByText('Daily attendance — Overall group').waitFor()
  check(await count() === 6, 'daily report lists every active member (6)')
  const table = p.getByTestId('report-table')
  check(await table.getByRole('row', { name: /Diaz/ }).getByText('Not checked in').isVisible(), 'members without a record show as not checked in')
  await p.getByRole('group', { name: 'Status filter' }).getByRole('button', { name: 'Not checked in' }).click()
  await p.waitForFunction(() => document.querySelector('[data-testid="report-count"]')?.textContent?.startsWith('3 '))
  check(await count() === 3, 'status filter narrows rows')
  check(p.url().includes('status=not_checked_in'), 'filters are kept in the URL')
  await p.getByRole('group', { name: 'Status filter' }).getByRole('button', { name: 'Not checked in' }).click()
  await p.getByLabel('Attendance').selectOption({ label: 'Chess' })
  await p.getByTestId('report-title').getByText('Daily attendance — Chess').waitFor()
  check(await count() === 3, 'class daily report lists enrolled members (3)')
  await p.waitForTimeout(300)
  await p.screenshot({ path: `${SHOTS}/01-daily.png` })

  const csv = await download('CSV')
  const lines = readFileSync(csv.path, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r\n/)
  check(lines.length === 4 && lines[0].startsWith('ID,Last name'), `CSV has header + 3 rows (${csv.name})`)
  const xlsx = await download('Excel')
  const sheet = await readSheet(readFileSync(xlsx.path))
  check(sheet.length === 4 && sheet[0][0] === 'ID', 'Excel has header + 3 rows')
  const pdf = await download('PDF')
  const doc = await PDFDocument.load(readFileSync(pdf.path))
  const { width } = doc.getPage(0).getSize()
  check(doc.getPageCount() >= 1 && Math.round(width) === 792, 'PDF is landscape Letter')

  console.log('History matches database row for row')
  await p.goto(`${APP}/app/reports?report=history&from=${today}&to=${today}`)
  await p.getByTestId('report-title').getByText(/Attendance history/).waitFor()
  check(await count() === historyCount, `history rows = attendance_records (${historyCount})`)
  const hcsv = await download('CSV')
  check(readFileSync(hcsv.path, 'utf8').trim().split(/\r\n/).length === historyCount + 1, 'history CSV row count matches database')

  console.log('Monthly grid')
  await p.goto(`${APP}/app/reports?report=monthly`)
  await p.getByTestId('report-title').getByText(/Monthly attendance — Overall group/).waitFor()
  const day = String(Number(today.slice(8)))
  const headers = await table.locator('th').allTextContents()
  check(headers.includes(day) && headers.includes('Rate'), 'monthly grid has day columns and totals')
  const ana = await table.getByRole('row', { name: /Adams/ }).locator('td').allTextContents()
  check(['P', 'L'].includes(ana[headers.indexOf(day)]) && ana.at(-1) === '100%', 'monthly cell and rate for a member')
  await p.waitForTimeout(300)
  await p.screenshot({ path: `${SHOTS}/02-monthly.png` })

  console.log('Member report')
  await p.goto(`${APP}/app/reports?report=student&from=${today}&to=${today}`)
  await p.getByText('Choose a member to see this report.').waitFor()
  await p.getByRole('button', { name: 'Member', exact: true }).click()
  await p.getByLabel('Search members').fill('Adams')
  await p.getByRole('menuitem', { name: /Ana Adams/ }).click()
  await p.getByTestId('report-title').getByText(/Attendance report — Ana Adams/).waitFor()
  check(await count() === 2, 'member report: overall + Chess session')
  check(await p.getByText(/Attendance rate 100%/).isVisible(), 'member report summary')

  console.log('Logs and rosters')
  await p.goto(`${APP}/app/reports?report=checkins&from=${today}&to=${today}`)
  await p.getByTestId('report-title').getByText(/Check-in log/).waitFor()
  check(await count() === 6, 'check-in log includes every scan (6)')
  check(await table.getByText('(not recognized)').isVisible(), 'unknown scans are listed')
  await p.getByLabel('Only problems').click()
  await p.waitForFunction(() => document.querySelector('[data-testid="report-count"]')?.textContent?.startsWith('1 '))
  check(true, 'problems-only filter')
  await p.goto(`${APP}/app/reports?report=checkouts&from=${today}&to=${today}`)
  await p.getByTestId('report-title').getByText(/Check-out log/).waitFor()
  check(await count() === 1, 'check-out log')
  await p.goto(`${APP}/app/reports?report=class-roster`)
  await p.getByText('Choose a class to see this report.').waitFor()
  await p.getByLabel('Class', { exact: true }).selectOption({ label: 'Chess' })
  await p.getByTestId('report-title').getByText('Class roster — Chess').waitFor()
  check(await count() === 3 && await table.getByText('Parent Adams').isVisible(), 'class roster with guardian contacts')

  console.log('Print')
  await p.goto(`${APP}/app/reports?report=member-roster`)
  await p.getByTestId('report-title').getByText('Member roster').waitFor()
  await p.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++ } })
  await p.getByRole('button', { name: 'Print', exact: true }).click()
  await p.waitForFunction(() => window.__printed === 1)
  check(true, 'print opens the browser print dialog')
  await p.emulateMedia({ media: 'print' })
  check(!(await p.getByRole('navigation', { name: 'Reports' }).isVisible()) && await p.getByTestId('report-paper').isVisible(), 'print layout shows only the report')
  await p.screenshot({ path: `${SHOTS}/03-print.png` })
  await p.emulateMedia({ media: 'screen' })

  console.log('Export center')
  await p.goto(`${APP}/app/reports/exports`)
  const [d2] = await Promise.all([p.waitForEvent('download'), p.getByRole('listitem').filter({ hasText: 'Active member roster' }).getByRole('button', { name: 'Excel' }).click()])
  const rpath = `${SHOTS}/${d2.suggestedFilename()}`
  await d2.saveAs(rpath)
  check((await readSheet(readFileSync(rpath))).length === 7, 'export center roster: header + 6 members')
  await p.waitForTimeout(300)
  await p.screenshot({ path: `${SHOTS}/04-export-center.png` })

  const audited = Number(sql(`select count(*) from audit_logs where organization_id = '${org}' and action = 'report.exported'`))
  check(audited === 6, `exports are written to the audit log (${audited})`)
  await ctx.close()
  check(errors.length === 0, 'no page errors')
  console.log('\nAll Phase 6 E2E checks passed.')
} finally {
  await browser.close()
}
