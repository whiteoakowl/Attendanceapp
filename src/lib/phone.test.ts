import { describe, expect, it } from 'vitest'
import { formatPhone, normalizePhone } from './phone'

describe('normalizePhone', () => {
  it('normalizes US numbers', () => {
    expect(normalizePhone('(555) 201-0001')).toBe('+15552010001')
    expect(normalizePhone('1 555 201 0001')).toBe('+15552010001')
  })
  it('keeps international E.164', () => expect(normalizePhone('+44 20 7946 0958')).toBe('+442079460958'))
  it('rejects junk', () => {
    expect(normalizePhone('12345')).toBeNull()
    expect(normalizePhone('')).toBeNull()
  })
  it('formats', () => expect(formatPhone('+15552010001')).toBe('(555) 201-0001'))
})
