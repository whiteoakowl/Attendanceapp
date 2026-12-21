/** Pure import helpers (column guessing, validation) — unit tested. */

export const IMPORT_FIELDS = [
  { key: 'student_code', label: 'Student ID', aliases: ['student id', 'id', 'student number', 'student #', 'student_id', 'code', 'member id'] },
  { key: 'first_name', label: 'First name', aliases: ['first name', 'first', 'given name', 'firstname', 'first_name'] },
  { key: 'last_name', label: 'Last name', aliases: ['last name', 'last', 'surname', 'family name', 'lastname', 'last_name'] },
  { key: 'full_name', label: 'Full name (split automatically)', aliases: ['name', 'full name', 'student name', 'student'] },
  { key: 'preferred_name', label: 'Preferred name', aliases: ['preferred name', 'nickname', 'preferred', 'goes by'] },
  { key: 'grade', label: 'Grade', aliases: ['grade', 'grade level', 'year', 'level'] },
  { key: 'email', label: 'Student email', aliases: ['email', 'student email', 'e-mail'] },
  { key: 'guardian_name', label: 'Parent/guardian name', aliases: ['parent', 'parent name', 'guardian', 'guardian name', 'family', 'family name', 'parent/guardian'] },
  { key: 'guardian_email', label: 'Parent email', aliases: ['parent email', 'guardian email', 'family email'] },
  { key: 'guardian_phone', label: 'Parent phone', aliases: ['parent phone', 'guardian phone', 'phone', 'family phone'] },
  { key: 'barcode_value', label: 'Barcode', aliases: ['barcode', 'badge', 'card number'] },
  { key: 'classes', label: 'Class(es)', aliases: ['class', 'classes', 'class name', 'course', 'section', 'group', 'roster'] },
] as const

export type FieldKey = (typeof IMPORT_FIELDS)[number]['key']
export type Mapping = Partial<Record<FieldKey, number>>

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9#/ ]/g, ' ').replace(/\s+/g, ' ').trim()

export function guessMapping(headers: string[]): Mapping {
  const m: Mapping = {}
  const used = new Set<number>()
  for (const f of IMPORT_FIELDS) {
    const idx = headers.findIndex((h, i) => !used.has(i) && (f.aliases as readonly string[]).includes(norm(h)))
    if (idx >= 0) { m[f.key] = idx; used.add(idx) }
  }
  if (m.first_name !== undefined && m.last_name !== undefined) delete m.full_name
  return m
}

export interface ImportRow {
  line: number
  data: { student_code?: string; first_name: string; last_name: string; preferred_name?: string; grade?: string; email?: string; guardian_name?: string; guardian_email?: string; guardian_phone?: string; barcode_value?: string; classes: string[] }
  errors: string[]
  warnings: string[]
  existing?: { id: string; name: string }
  possibleDuplicate?: boolean
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const CODE = /^[A-Za-z0-9._-]{1,32}$/

export function splitName(full: string): [string, string] {
  const s = full.trim()
  if (s.includes(',')) { const [last, first] = s.split(',', 2); return [first!.trim(), last!.trim()] }
  const parts = s.split(/\s+/)
  if (parts.length === 1) return [parts[0]!, '']
  return [parts.slice(0, -1).join(' '), parts[parts.length - 1]!]
}

export function buildRows(rows: string[][], mapping: Mapping, extraClass: string | null): ImportRow[] {
  const get = (r: string[], k: FieldKey) => (mapping[k] === undefined ? '' : (r[mapping[k]!] ?? '').trim())
  const out = rows.map((r, i): ImportRow => {
    let first = get(r, 'first_name'), last = get(r, 'last_name')
    if ((!first || !last) && get(r, 'full_name')) { const [f, l] = splitName(get(r, 'full_name')); first ||= f; last ||= l }
    const classes = get(r, 'classes').split(/[;|]/).map((c) => c.trim()).filter(Boolean)
    if (extraClass && !classes.some((c) => c.toLowerCase() === extraClass.toLowerCase())) classes.push(extraClass)
    const d: ImportRow['data'] = {
      student_code: get(r, 'student_code') || undefined, first_name: first, last_name: last,
      preferred_name: get(r, 'preferred_name') || undefined, grade: get(r, 'grade') || undefined, email: get(r, 'email') || undefined,
      guardian_name: get(r, 'guardian_name') || undefined, guardian_email: get(r, 'guardian_email') || undefined,
      guardian_phone: get(r, 'guardian_phone') || undefined, barcode_value: get(r, 'barcode_value') || undefined, classes,
    }
    const errors: string[] = [], warnings: string[] = []
    if (!d.first_name) errors.push('Missing first name')
    if (!d.last_name) errors.push('Missing last name')
    if (d.first_name.length > 80 || d.last_name.length > 80) errors.push('Name is too long')
    if (d.student_code && !CODE.test(d.student_code)) errors.push('Student ID may only contain letters, numbers, . _ -')
    if (d.email && !EMAIL.test(d.email)) { warnings.push('Invalid student email (ignored)'); d.email = undefined }
    if (d.guardian_email && !EMAIL.test(d.guardian_email)) { warnings.push('Invalid parent email (ignored)'); d.guardian_email = undefined }
    if (!d.student_code) warnings.push('No student ID — one will be generated')
    if (!d.classes.length && mapping.classes !== undefined) warnings.push('No class')
    return { line: i + 2, data: d, errors, warnings }
  })
  // Duplicate IDs inside the file
  const seen = new Map<string, number>()
  for (const row of out) {
    const c = row.data.student_code?.toLowerCase()
    if (!c) continue
    if (seen.has(c)) row.errors.push(`Duplicate student ID in file (also on line ${seen.get(c)})`)
    else seen.set(c, row.line)
  }
  return out
}
