import { describe, expect, it } from 'vitest'
import { fillName, withDefaults, DEFAULT_THEME } from './types'
import { ago } from './util'

describe('kiosk helpers', () => {
  it('fills the name placeholder and tidies punctuation', () => {
    expect(fillName('You’re checked in, {{name}}!', 'Maya L.')).toBe('You’re checked in, Maya L.!')
    expect(fillName('Welcome {{name}}!', undefined)).toBe('Welcome!')
  })
  it('merges partial theme/content with defaults', () => {
    const { theme, content } = withDefaults({ primary: '#000000' }, null)
    expect(theme).toEqual({ ...DEFAULT_THEME, primary: '#000000' })
    expect(content.in_label).toBe('Check in')
  })
  it('formats relative times', () => {
    const now = Date.parse('2026-12-21T12:00:00Z')
    expect(ago('2026-12-21T11:59:30Z', now)).toBe('just now')
    expect(ago('2026-12-21T11:45:00Z', now)).toBe('15 min ago')
    expect(ago('2026-12-21T09:00:00Z', now)).toBe('3 h ago')
  })
})
