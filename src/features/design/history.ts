import { useCallback, useReducer } from 'react'

/** Undo/redo history. `commit` with the same coalesce key within 800 ms replaces the last entry (typing, nudging). */
interface State<T> { past: T[]; present: T; future: T[]; lastKey: string | null; lastAt: number }
type Action<T> = { type: 'commit'; value: T; key?: string } | { type: 'undo' } | { type: 'redo' } | { type: 'reset'; value: T }
const LIMIT = 100

function reducer<T>(s: State<T>, a: Action<T>): State<T> {
  switch (a.type) {
    case 'commit': {
      if (a.value === s.present) return s
      const now = Date.now()
      const coalesce = a.key && a.key === s.lastKey && now - s.lastAt < 800
      return { past: coalesce ? s.past : [...s.past, s.present].slice(-LIMIT), present: a.value, future: [], lastKey: a.key ?? null, lastAt: now }
    }
    case 'undo': return s.past.length ? { past: s.past.slice(0, -1), present: s.past[s.past.length - 1]!, future: [s.present, ...s.future], lastKey: null, lastAt: 0 } : s
    case 'redo': return s.future.length ? { past: [...s.past, s.present], present: s.future[0]!, future: s.future.slice(1), lastKey: null, lastAt: 0 } : s
    case 'reset': return { past: [], present: a.value, future: [], lastKey: null, lastAt: 0 }
  }
}

export function useHistory<T>(initial: T) {
  const [s, dispatch] = useReducer(reducer<T>, { past: [], present: initial, future: [], lastKey: null, lastAt: 0 })
  return {
    value: s.present,
    canUndo: s.past.length > 0,
    canRedo: s.future.length > 0,
    commit: useCallback((value: T, key?: string) => dispatch({ type: 'commit', value, key }), []),
    undo: useCallback(() => dispatch({ type: 'undo' }), []),
    redo: useCallback(() => dispatch({ type: 'redo' }), []),
    reset: useCallback((value: T) => dispatch({ type: 'reset', value }), []),
  }
}

export const historyReducer = reducer
