import { describe, expect, it } from 'vitest'
import { isNetworkError } from './queue'

describe('isNetworkError', () => {
  it('detects fetch failures', () => {
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true })
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true)
    expect(isNetworkError(new Error('Not authorized'))).toBe(false)
  })
})
