import { describe, expect, it } from 'vitest'
import { sessionTotals, type GridData } from './useGrid'

const data: GridData = {
  students: ['a', 'b', 'c', 'd'].map((id) => ({ id, student_code: id, first_name: id, last_name: id, preferred_name: null, grade: null, classes: [] })),
  sessions: [{ id: 's1', date: '2026-12-21', start_time: '09:00', late_after_minutes: 10 }],
  records: [
    { session_id: 's1', student_id: 'a', status: 'present', check_in_at: 'x', check_out_at: 'y', note: null },
    { session_id: 's1', student_id: 'b', status: 'late', check_in_at: 'x', check_out_at: null, note: null },
    { session_id: 's1', student_id: 'c', status: 'absent', check_in_at: null, check_out_at: null, note: null },
  ],
}
describe('sessionTotals', () => {
  it('counts missing records as not checked in', () => {
    expect(sessionTotals(data, 's1')).toEqual({ present: 1, late: 1, absent: 1, not_checked_in: 1, checked_out: 1 })
  })
  it('respects a student filter', () => {
    expect(sessionTotals(data, 's1', new Set(['a', 'd']))).toMatchObject({ present: 1, not_checked_in: 1, late: 0 })
  })
})
