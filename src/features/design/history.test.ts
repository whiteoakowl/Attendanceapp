import { describe, expect, it } from 'vitest'
import { historyReducer } from './history'

const init = { past: [] as number[], present: 0, future: [] as number[], lastKey: null, lastAt: 0 }
describe('design history', () => {
  it('undoes and redoes', () => {
    let s = historyReducer(init, { type: 'commit', value: 1 })
    s = historyReducer(s, { type: 'commit', value: 2 })
    s = historyReducer(s, { type: 'undo' })
    expect(s.present).toBe(1)
    s = historyReducer(s, { type: 'redo' })
    expect(s.present).toBe(2)
    s = historyReducer(s, { type: 'undo' })
    s = historyReducer(s, { type: 'commit', value: 5 })
    expect(s.future).toEqual([])
  })
  it('coalesces rapid edits with the same key', () => {
    let s = historyReducer(init, { type: 'commit', value: 1, key: 'text' })
    s = historyReducer(s, { type: 'commit', value: 2, key: 'text' })
    s = historyReducer(s, { type: 'commit', value: 3, key: 'text' })
    expect(s.past).toEqual([0])
    expect(historyReducer(s, { type: 'undo' }).present).toBe(0)
  })
})
