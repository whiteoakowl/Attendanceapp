import { describe, expect, it } from 'vitest'
import { fingerprint } from './errors'

describe('error fingerprint', () => {
  it('groups the same error with different ids, numbers and quoted values', () => {
    const a = fingerprint('client', 'Student 4f1c2a3b-1111-2222-3333-444455556666 not found in row 12', 'Error\n    at load (https://x/assets/a.js:1:200)')
    const b = fingerprint('client', 'Student 9a8b7c6d-1111-2222-3333-444455556666 not found in row 90', 'Error\n    at load (https://x/assets/a.js:1:999)')
    expect(a).toBe(b)
    expect(fingerprint('client', `Cannot read "name"`)).toBe(fingerprint('client', `Cannot read "email"`))
  })
  it('separates different causes and sources', () => {
    expect(fingerprint('client', 'x is undefined', 'at a (f.js:1:1)')).not.toBe(fingerprint('client', 'x is undefined', 'at b (f.js:1:1)'))
    expect(fingerprint('client', 'boom')).not.toBe(fingerprint('function', 'boom'))
  })
  it('is a short stable hex id', () => {
    expect(fingerprint('client', 'boom')).toMatch(/^[0-9a-f]{32}$/)
  })
})
