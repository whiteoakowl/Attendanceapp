import { describe, expect, it } from 'vitest'
import { backSlots, fillMerge, frontSlots, layoutFits, mergeValues, SAMPLE_STUDENT, scheduleLines, SHEETS } from './model'

const avery = SHEETS.find((s) => s.id === 'avery-5395')!
describe('sheet layout', () => {
  it('places tags left-to-right, top-to-bottom', () => {
    const s = frontSlots(avery)
    expect(s).toHaveLength(8)
    expect(s[0]).toMatchObject({ x: 0.6875, y: 0.5938 })
    expect(s[1]!.x).toBeCloseTo(0.6875 + 3.375 + 0.375)
    expect(s[2]!.y).toBeCloseTo(0.5938 + 2.333 + 0.1667)
  })
  it('built-in sheets fit on the page', () => {
    for (const l of SHEETS.filter((x) => x.pageW)) expect(layoutFits(l), l.id).toBe(true)
  })
  it('long-edge duplex mirrors columns; short-edge mirrors rows', () => {
    const f = frontSlots(avery)
    const long = backSlots(avery, 'long')
    expect(long[0]!.x).toBeCloseTo(f[1]!.x) // left column's back lands in the right column position
    expect(long[0]!.y).toBeCloseTo(f[0]!.y)
    const short = backSlots(avery, 'short')
    expect(short[0]!.y).toBeCloseTo(11 - f[0]!.y - f[0]!.h) // physically behind the top-row tag after a short-edge flip
    expect(short[0]!.x).toBeCloseTo(f[0]!.x)
    expect(backSlots(avery, 'long', { x: 0.05, y: -0.02 })[0]!.x).toBeCloseTo(f[1]!.x + 0.05)
  })
})

describe('merge fields', () => {
  it('fills known fields and leaves unknown ones visible', () => {
    const v = mergeValues({ student: SAMPLE_STUDENT, orgName: 'Oak School', logoUrl: null, date: 'Dec 1' })
    expect(fillMerge('Hi {{display_name}} ({{ student_id }}) {{nope}}', v)).toBe('Hi Alex (204518) {{nope}}')
    expect(v.full_name).toBe('Alex Johnson')
    expect(v.organization).toBe('Oak School')
  })
  it('formats schedules sorted by day', () => {
    const lines = scheduleLines(SAMPLE_STUDENT.classes)
    expect(lines[0]).toEqual({ when: 'Mon/Wed 3:30 PM–4:30 PM', name: 'Robotics Club', where: 'Room 12 · Mr. Patel' })
    expect(lines[1]!.when).toBe('Tue/Thu 8:00 AM–8:45 AM')
  })
})
