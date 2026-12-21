// Phase 4 end-to-end: templates, designer (insert, edit, undo/redo, nudge, layers, autosave), schedules, print PDF.
// Usage: node e2e/phase4.mjs [screenshotDir]
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { APP, check, chromium, createUser, login, shots, sql } from './lib.mjs'
const { PDFDocument } = createRequire(import.meta.url)('pdf-lib')

const SHOTS = shots(process.argv[2] ?? 'test-results/phase4')
const stamp = Date.now()
const tag = String(stamp % 100000)
const owner = await createUser({ email: `p4owner${stamp}@example.test`, name: 'Casey Designer', org: `Harbor Arts ${tag}` })
const org = owner.orgId
sql(`insert into students (organization_id, student_code, first_name, last_name, preferred_name, grade) values
  ('${org}', 'D1${tag}', 'Isabella', 'Montgomery-Whitfield', 'Izzy', '7'), ('${org}', 'D2${tag}', 'Liam', 'Ng', null, '6'), ('${org}', 'D3${tag}', 'Sofia', 'Ramos', null, '6')`)
sql(`insert into classes (organization_id, name, meeting_days, start_time, end_time, location, teacher) values
  ('${org}', 'Ceramics', '{1,3}', '15:30', '16:45', 'Studio B', 'Ms. Ortiz'), ('${org}', 'Jazz Band', '{2}', '08:00', '08:50', 'Band Room', 'Mr. Cole')`)
sql(`insert into class_enrollments (organization_id, class_id, student_id) select '${org}', c.id, s.id from classes c, students s
  where c.organization_id = '${org}' and s.organization_id = '${org}' and (s.student_code = 'D1${tag}' or (c.name = 'Ceramics' and s.student_code = 'D2${tag}'))`)
const elementCount = (id) => Number(sql(`select jsonb_array_length(front->'elements') from name_tag_templates where id='${id}'`))

const browser = await chromium.launch()
try {
  const { ctx, p } = await login(browser, owner)
  const errors = []
  p.on('pageerror', (e) => { errors.push(e.message); console.log('  [pageerror]', e.message) })

  console.log('Templates')
  await p.goto(`${APP}/app/design/templates`)
  await p.getByText('Classic name tag').waitFor()
  await p.waitForTimeout(800)
  await p.screenshot({ path: `${SHOTS}/01-templates.png` })
  await p.getByRole('button', { name: 'Use template' }).first().click()
  await p.getByRole('dialog').getByLabel('Name').fill('Spring Showcase badge')
  await p.getByRole('button', { name: 'Create and open' }).click()
  await p.waitForURL(/\/app\/design\/name-tags\/[0-9a-f-]{36}$/)
  const id = p.url().split('/').pop()
  check(sql(`select name || '|' || back_mode from name_tag_templates where id='${id}'`) === 'Spring Showcase badge|schedule', 'template copied into organization designs')
  const base = elementCount(id)

  console.log('Designer')
  await p.getByTestId('design-canvas').locator('canvas').first().waitFor()
  await p.getByTestId('add-text').click()
  await p.getByLabel('Text content').fill('Welcome {{first_name}}!')
  await p.getByTestId('save-status').getByText('All changes saved').waitFor({ timeout: 10000 })
  check(elementCount(id) === base + 1, 'added text element autosaved')
  check(sql(`select front->'elements'->-1->>'text' from name_tag_templates where id='${id}'`) === 'Welcome {{first_name}}!', 'text with merge field saved')

  // nudge with keyboard (shift+arrow = 0.1 in)
  const x0 = Number(sql(`select front->'elements'->-1->>'x' from name_tag_templates where id='${id}'`))
  await p.getByTestId('design-canvas').click({ position: { x: 5, y: 5 } }) // blur fields (clicking empty area deselects)
  await p.getByRole('list', { name: 'Layers' }).getByRole('button', { name: /^Welcome/ }).click()
  await p.keyboard.press('Shift+ArrowRight')
  await p.keyboard.press('Shift+ArrowRight')
  await p.getByTestId('save-status').getByText('All changes saved').waitFor({ timeout: 10000 })
  await p.waitForTimeout(1200)
  const x1 = Number(sql(`select front->'elements'->-1->>'x' from name_tag_templates where id='${id}'`))
  check(Math.abs(x1 - x0 - 0.2) < 0.001, `arrow keys nudge the selection (${x0} → ${x1})`)

  // undo / redo
  await p.keyboard.press('Control+z')
  await p.keyboard.press('Control+z')
  await p.keyboard.press('Control+z')
  await p.waitForTimeout(1500)
  check(elementCount(id) === base, 'undo removes the added element')
  await p.keyboard.press('Control+Shift+z')
  await p.keyboard.press('Control+Shift+z')
  await p.keyboard.press('Control+y')
  await p.waitForTimeout(1500)
  check(elementCount(id) === base + 1, 'redo restores it')
  check(Math.abs(Number(sql(`select front->'elements'->-1->>'x' from name_tag_templates where id='${id}'`)) - x1) < 0.001
    && sql(`select front->'elements'->-1->>'text' from name_tag_templates where id='${id}'`) === 'Welcome {{first_name}}!', 'redo replays text edit and nudge')

  // barcode + duplicate + delete via keyboard
  await p.getByTestId('add-barcode').click()
  await p.keyboard.press('Control+d')
  await p.waitForTimeout(300)
  await p.keyboard.press('Delete')
  await p.waitForTimeout(1500)
  check(elementCount(id) === base + 2, 'duplicate then delete leaves one new barcode')

  // properties: bold toggle and layer hide
  await p.getByRole('list', { name: 'Layers' }).getByRole('button', { name: /^Welcome/ }).click()
  await p.getByRole('button', { name: 'Bold' }).click()
  await p.getByRole('button', { name: /^Hide Welcome/ }).click()
  await p.waitForTimeout(1500)
  check(sql(`select (front->'elements'->${base}->>'bold') || '|' || (front->'elements'->${base}->>'hidden') from name_tag_templates where id='${id}'`) === 'true|true', 'bold and hidden saved from properties and layers')
  await p.getByRole('button', { name: /^Show Welcome/ }).click()

  // preview with a real member
  await p.getByRole('button', { name: 'Sample data' }).click()
  await p.getByPlaceholder('Preview as a member…').fill('Izzy')
  await p.getByRole('menuitem', { name: /Izzy Montgomery-Whitfield/ }).click()
  await p.waitForTimeout(600)
  await p.screenshot({ path: `${SHOTS}/02-designer-front.png` })
  await p.getByRole('tab', { name: 'back' }).click()
  await p.waitForTimeout(500)
  await p.screenshot({ path: `${SHOTS}/03-designer-back-schedule.png` })
  await p.getByRole('tab', { name: 'front' }).click()
  await p.getByTestId('save-status').getByText('All changes saved').waitFor({ timeout: 10000 })
  check(errors.length === 0, 'no page errors in the designer')

  console.log('Designs & schedules')
  await p.goto(`${APP}/app/design/name-tags`)
  await p.getByText('Spring Showcase badge').waitFor()
  await p.waitForTimeout(500)
  await p.screenshot({ path: `${SHOTS}/04-designs.png` })
  await p.goto(`${APP}/app/design/schedules`)
  await p.getByText('Ceramics · Mon/Wed 3:30 PM–4:45 PM').first().waitFor()
  check(true, 'member schedules built from enrollments')
  await p.screenshot({ path: `${SHOTS}/05-schedules.png` })

  console.log('Print')
  await p.goto(`${APP}/app/design/print?template=${id}`)
  await p.getByTestId('print-count').getByText('3 members · 3 tags').waitFor()
  await p.waitForTimeout(800)
  await p.screenshot({ path: `${SHOTS}/06-print.png`, fullPage: true })
  await p.getByRole('button', { name: 'Create PDF' }).click()
  await p.getByText(/PDF ready: 3 tags on 2 pages/).waitFor({ timeout: 60000 })
  const dl = p.waitForEvent('download')
  await p.getByRole('button', { name: 'Download' }).click()
  const pdfPath = `${SHOTS}/tags.pdf`
  await (await dl).saveAs(pdfPath)
  const pdf = await PDFDocument.load(readFileSync(pdfPath))
  const [w, h] = [pdf.getPage(0).getWidth(), pdf.getPage(0).getHeight()]
  check(pdf.getPageCount() === 2 && w === 612 && h === 792, `PDF has front + back Letter pages (${pdf.getPageCount()} pages, ${w}×${h})`)
  check(readFileSync(pdfPath).length > 50000, 'PDF contains rendered tag images')

  await p.getByLabel('Members').selectOption('class')
  await p.getByLabel('Class', { exact: true }).selectOption({ label: 'Ceramics' })
  await p.getByTestId('print-count').getByText('2 members · 2 tags').waitFor()
  check(true, 'class filter selects enrolled members')
  const dl2 = p.waitForEvent('download')
  await p.getByRole('button', { name: 'Alignment test page' }).click()
  check((await dl2).suggestedFilename() === 'duplex-alignment-test.pdf', 'duplex alignment test page downloads')


  await ctx.close()
  console.log('\nAll Phase 4 E2E checks passed.')
} finally {
  await browser.close()
}
