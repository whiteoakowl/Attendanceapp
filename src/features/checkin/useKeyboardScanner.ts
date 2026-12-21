import { useEffect, useRef } from 'react'

/**
 * Detects USB/Bluetooth "keyboard wedge" barcode scanners: characters arrive much faster than a
 * person types and end with Enter (or Tab). Works without focusing any field, so staff never need
 * to click between scans. Typing into a normal input is left alone.
 */
export function useKeyboardScanner(onScan: (code: string) => void, { enabled = true, maxGapMs = 50, minLength = 3 } = {}) {
  const buf = useRef<{ chars: string; last: number; gaps: number[] }>({ chars: '', last: 0, gaps: [] })
  const cb = useRef(onScan)
  useEffect(() => { cb.current = onScan }, [onScan])

  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const now = performance.now()
      const b = buf.current
      if (now - b.last > 300) { b.chars = ''; b.gaps = [] }
      if (e.key === 'Enter' || e.key === 'Tab') {
        const avg = b.gaps.length ? b.gaps.reduce((a, c) => a + c, 0) / b.gaps.length : Infinity
        if (b.chars.length >= minLength && avg <= maxGapMs) { e.preventDefault(); cb.current(b.chars) }
        b.chars = ''; b.gaps = []; b.last = now
        return
      }
      if (e.key.length === 1) {
        if (b.chars) b.gaps.push(now - b.last)
        b.chars += e.key
        b.last = now
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [enabled, maxGapMs, minLength])
}
