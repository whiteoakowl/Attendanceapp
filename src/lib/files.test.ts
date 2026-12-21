import { describe, expect, it } from 'vitest'
import { safeCell, toCsv } from './files'

describe('csv export', () => {
  it('escapes quotes, commas and newlines', () => {
    expect(toCsv([['a', 'b,c'], ['he said "hi"', 'x\ny']])).toBe('\uFEFFa,"b,c"\r\n"he said ""hi""","x\ny"')
  })
  it('neutralizes formula injection', () => {
    expect(safeCell('=HYPERLINK("x")')).toBe(`'=HYPERLINK("x")`)
    expect(safeCell('-5')).toBe(`'-5`)
    expect(safeCell(5)).toBe(5)
  })
})
