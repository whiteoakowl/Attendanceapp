// Phase 3 end-to-end: absence form builder, public code-locked form, dedupe, review, attendance integration.
// Usage: node e2e/phase3.mjs [screenshotDir]
import { APP, check, chromium, createUser, login, shots, sql } from './lib.mjs'

const SHOTS = shots(process.argv[2] ?? 'test-results/phase3')
const stamp = Date.now()
const tag = String(stamp % 100000)
const owner = await createUser({ email: `p3owner${stamp}@example.test`, name: 'Jordan Admin', org: `Willow Creek ${tag}` })
const org = owner.orgId
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
sql(`insert into students (organization_id, student_code, first_name, last_name, grade) values
  ('${org}', 'M${tag}', 'Mila', 'Fernandez', '3'), ('${org}', 'N${tag}', 'Noah', 'Whitaker', '4'), ('${org}', 'O${tag}', 'Olive', 'Chen', '4')`)
sql(`insert into classes (organization_id, name) values ('${org}', 'Robotics ${tag}')`)
sql(`insert into class_enrollments (organization_id, class_id, student_id) select '${org}', c.id, s.id from classes c, students s
  where c.name = 'Robotics ${tag}' and s.student_code = 'M${tag}'`)
const recordStatus = (code, overall = true) => sql(`select coalesce((select r.status::text from attendance_records r join attendance_sessions s on s.id = r.session_id join students st on st.id = r.student_id
  where st.student_code = '${code}' and s.session_date = '${today}' and s.class_id is ${overall ? '' : 'not '}null), 'none')`)

const browser = await chromium.launch()
try {
  const { ctx, p } = await login(browser, owner)
  p.on('pageerror', (e) => console.log('  [pageerror]', e.message))

  // ------------------------------------------------------------- builder
  console.log('Form builder')
  await p.goto(`${APP}/app/absences/form`)
  await p.getByLabel('Title').fill('Report a Willow Creek absence')
  await p.getByLabel('Description').fill('Use this form before 9 AM on the day of the absence.')
  await p.getByRole('tab', { name: /Questions/ }).click()
  await p.getByRole('button', { name: 'Add question' }).click()
  await p.getByLabel('Question 1').fill('Will your child ride the bus home?')
  await p.getByLabel('Question type').selectOption('select')
  await p.getByLabel('Options').fill('Yes\nNo')
  await p.getByRole('checkbox', { name: 'Required' }).check()
  await p.getByText('Will your child ride the bus home?').last().waitFor()
  check(true, 'live preview shows the new question')
  await p.getByRole('button', { name: 'Save changes' }).click()
  await p.getByText('Absence form saved').first().waitFor()
  check(sql(`select title || '|' || jsonb_array_length(questions) from absence_forms where organization_id='${org}'`) === 'Report a Willow Creek absence|1', 'form content and question saved')
  await p.getByRole('tab', { name: 'Sharing' }).click()
  const code = (await p.getByTestId('access-code').innerText()).trim()
  check(/^[A-Z2-9]{6}$/.test(code), `access code shown to admin (${code})`)
  const slug = sql(`select slug from absence_forms where organization_id='${org}'`)
  await p.screenshot({ path: `${SHOTS}/01-builder.png` })

  // unpublished form is not public
  const anon = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const a = await anon.newPage()
  a.on('pageerror', (e) => console.log('  [pageerror anon]', e.message))
  await a.goto(`${APP}/absence/${slug}`)
  await a.getByText('Form not available').waitFor()
  check(true, 'unpublished form is not available')

  await p.getByRole('button', { name: 'Publish', exact: true }).click()
  await p.getByText('Published', { exact: true }).waitFor()
  check(sql(`select published from absence_forms where organization_id='${org}'`) === 't', 'form published')

  // ------------------------------------------------------------- public form
  console.log('Public form')
  await a.goto(`${APP}/absence/${slug}`)
  await a.getByLabel('Access code').waitFor()
  check(!(await a.getByText('Mila').isVisible()), 'nothing about students shown before the code')
  await a.getByLabel('Access code').fill('WRONG9')
  await a.getByRole('button', { name: 'Continue' }).click()
  await a.getByText('That access code is not correct.').waitFor()
  check(true, 'wrong access code rejected')
  await a.getByLabel('Access code').fill(code.toLowerCase())
  await a.getByRole('button', { name: 'Continue' }).click()
  await a.getByText('Report a Willow Creek absence').waitFor()
  await a.screenshot({ path: `${SHOTS}/02-public-form.png`, fullPage: true })

  await a.getByRole('combobox', { name: 'Student' }).waitFor().catch(async (e) => { await a.screenshot({ path: `${SHOTS}/err.png` }); throw e })
  const searchResp = a.waitForResponse((r) => r.url().includes('/api/absence') && r.request().postData()?.includes('"search"'))
  await a.getByRole('combobox', { name: 'Student' }).fill('mil')
  const body = await (await searchResp).text()
  check(body.includes('Mila F.') && !body.includes('Fernandez') && !body.includes(`M${tag}`), 'type-ahead returns first name + initial only')
  await a.getByRole('option', { name: /Mila F\./ }).click()
  await a.getByRole('button', { name: 'Submit absence' }).click()
  await a.getByText('Choose a reason').waitFor()
  check(await a.getByText('Enter your name').isVisible(), 'client validation for required fields')
  await a.getByRole('radio', { name: 'Illness' }).click()
  await a.getByLabel(/Will your child ride the bus home/).selectOption('No')
  await a.getByLabel('Your name').fill('Rosa Fernandez')
  await a.getByLabel('Relationship').selectOption('Parent')
  await a.getByLabel('Email').fill('rosa@example.test')
  await a.getByLabel('Additional details').fill('Fever since last night')
  await a.getByRole('button', { name: 'Submit absence' }).click()
  await a.getByText('Absence submitted').waitFor()
  await a.screenshot({ path: `${SHOTS}/03-confirmation.png` })
  check(sql(`select status from absence_submissions where organization_id='${org}'`) === 'approved', 'submission auto-approved')
  check(recordStatus(`M${tag}`) === 'absent', 'overall attendance marked absent')
  check(recordStatus(`M${tag}`, false) === 'absent', 'enrolled class marked absent')
  check(sql(`select answers->0->>'value' from absence_submissions where organization_id='${org}'`) === 'No', 'custom answer stored')

  // same absence again → no duplicate
  await a.getByRole('button', { name: 'Report another absence' }).click()
  await a.getByRole('combobox', { name: 'Student' }).fill('Mila')
  await a.getByRole('option', { name: /Mila F\./ }).click()
  await a.getByRole('radio', { name: 'Illness' }).click()
  await a.getByLabel(/Will your child ride the bus home/).selectOption('No')
  await a.getByLabel('Your name').fill('Rosa Fernandez')
  await a.getByRole('button', { name: 'Submit absence' }).click()
  await a.getByText('We already have this absence').waitFor()
  check(sql(`select count(*) from absence_submissions where organization_id='${org}'`) === '1', 'duplicate submission did not create a second absence')

  // checked-in student is not overwritten
  sql(`select set_config('request.jwt.claims', '{"sub":"${owner.id}","role":"authenticated"}', false)`)
  await p.goto(`${APP}/app/attendance/check-in`)
  await p.getByLabel('Student ID').fill(`O${tag}`)
  await p.getByLabel('Student ID').press('Enter')
  await p.getByTestId('scan-result').waitFor()

  // ------------------------------------------------------------- manual review mode
  console.log('Review')
  await p.goto(`${APP}/app/absences/form`)
  await p.getByRole('tab', { name: 'Behavior' }).click()
  await p.getByRole('checkbox', { name: /Approve submissions automatically/ }).uncheck()
  await p.getByRole('button', { name: 'Save changes' }).click()
  await p.getByText('Absence form saved').first().waitFor()

  await a.getByRole('button', { name: 'Report another absence' }).click()
  for (const name of ['Noah', 'Olive']) {
    await a.getByRole('combobox', { name: 'Student' }).fill(name)
    await a.getByRole('option', { name: new RegExp(`${name} `) }).click()
    await a.getByRole('radio', { name: 'Family matter' }).click()
    await a.getByLabel(/Will your child ride the bus home/).selectOption('Yes')
    await a.getByLabel('Your name').fill('Sam Guardian')
    await a.getByRole('button', { name: 'Submit absence' }).click()
    await a.getByText('Staff will review it shortly.').waitFor()
    await a.getByRole('button', { name: 'Report another absence' }).click()
  }
  check(recordStatus(`N${tag}`) === 'none', 'pending absence does not change attendance')

  await p.goto(`${APP}/app/absences/submissions`)
  await p.getByRole('cell', { name: /^Noah Whitaker/ }).waitFor()
  await p.screenshot({ path: `${SHOTS}/04-submissions.png` })
  await p.getByRole('cell', { name: /^Noah Whitaker/ }).click()
  await p.getByLabel('Note for the record').fill('Confirmed by phone')
  await p.getByRole('dialog').getByRole('button', { name: 'Approve' }).click()
  await p.getByText(/Approved — 1 attendance record/).waitFor()
  check(recordStatus(`N${tag}`) === 'absent', 'approving marks attendance absent')
  await p.getByRole('button', { name: 'Approve Olive Chen' }).click()
  await p.getByText(/Approved — 0 attendance records/).waitFor()
  check(recordStatus(`O${tag}`) === 'present' || recordStatus(`O${tag}`) === 'late', 'student who already checked in stays present')

  await p.getByRole('tab', { name: /^Approved/ }).click()
  await p.getByRole('button', { name: 'Reject Mila Fernandez' }).click()
  await p.getByText(/Rejected — 2 absence marks removed/).waitFor()
  check(recordStatus(`M${tag}`) === 'not_checked_in', 'rejecting reverts attendance')

  // staff-recorded absence
  await p.getByRole('button', { name: 'Record absence' }).click()
  await p.getByPlaceholder('Search by name or ID').fill('Mila')
  await p.getByRole('button', { name: /Mila Fernandez/ }).click()
  await p.getByRole('dialog').getByLabel('Reason').fill('Doctor appointment (called office)')
  await p.getByRole('dialog').getByRole('button', { name: 'Record absence' }).click()
  await p.getByText('Absence recorded').waitFor()
  check(recordStatus(`M${tag}`) === 'absent', 'staff-recorded absence marks attendance')

  // ------------------------------------------------------------- log + history
  await p.goto(`${APP}/app/absences/log`)
  await p.getByRole('cell', { name: /Doctor appointment/ }).waitFor()
  await p.screenshot({ path: `${SHOTS}/05-log.png` })
  const dl = p.waitForEvent('download')
  await p.getByRole('button', { name: 'Export CSV' }).click()
  check((await dl).suggestedFilename().endsWith('.csv'), 'absence log exports CSV')
  check(sql(`select count(*) from attendance_record_changes h join students st on st.id = h.student_id where st.student_code='M${tag}' and h.source='absence_form'`) >= '3', 'absence changes recorded in attendance history')

  // ------------------------------------------------------------- rate limit
  console.log('Abuse protection')
  let last = 0
  for (let i = 0; i < 12; i++) {
    last = (await fetch(`${APP}/api/absence`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.77' }, body: JSON.stringify({ action: 'unlock', slug, code: `BAD${i}` }) })).status
  }
  check(last === 429, 'repeated wrong codes are rate limited')
  const forged = await fetch(`${APP}/api/absence`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'search', token: 'eyJvcmciOiJ4In0.bad', q: 'Mila' }) })
  check(forged.status === 401, 'forged form token rejected')

  // ------------------------------------------------------------- mobile
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const mp = await m.newPage()
  await mp.goto(`${APP}/absence/${slug}`)
  await mp.getByLabel('Access code').fill(code)
  await mp.getByRole('button', { name: 'Continue' }).click()
  await mp.getByRole('combobox', { name: 'Student' }).waitFor()
  await mp.screenshot({ path: `${SHOTS}/06-mobile-form.png`, fullPage: true })
  check(!(await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'public form fits mobile width')
  await m.close(); await anon.close(); await ctx.close()
  console.log('\nAll Phase 3 E2E checks passed.')
} finally {
  await browser.close()
}
