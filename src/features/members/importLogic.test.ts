import { describe, expect, it } from 'vitest'
import { buildRows, guessMapping, splitName } from './importLogic'

describe('import logic', () => {
  it('guesses common headers', () => {
    expect(guessMapping(['Student ID', 'First Name', 'Last Name', 'Class', 'Parent Email'])).toEqual({ student_code: 0, first_name: 1, last_name: 2, classes: 3, guardian_email: 4 })
  })
  it('splits names', () => {
    expect(splitName('Okafor, Ben')).toEqual(['Ben', 'Okafor'])
    expect(splitName('Mary Ann Lee')).toEqual(['Mary Ann', 'Lee'])
  })
  it('validates and detects in-file duplicates', () => {
    const rows = buildRows([['1', 'Ava', 'Stone', 'Math; Art'], ['1', 'Ben', '', ''], ['bad id!', 'Cy', 'Lo', '']], { student_code: 0, first_name: 1, last_name: 2, classes: 3 }, 'Choir')
    expect(rows[0]!.data.classes).toEqual(['Math', 'Art', 'Choir'])
    expect(rows[0]!.errors).toEqual([])
    expect(rows[1]!.errors).toContain('Missing last name')
    expect(rows[1]!.errors.some((e) => e.startsWith('Duplicate student ID'))).toBe(true)
    expect(rows[2]!.errors[0]).toMatch(/Student ID/)
  })
  it('drops invalid optional emails with a warning', () => {
    const [r] = buildRows([['Ava', 'Stone', 'nope']], { first_name: 0, last_name: 1, email: 2 }, null)
    expect(r!.data.email).toBeUndefined()
    expect(r!.warnings[0]).toMatch(/Invalid student email/)
  })
})
