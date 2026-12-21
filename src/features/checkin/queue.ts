import { get, set } from 'idb-keyval'
import { useSyncExternalStore } from 'react'

/**
 * Durable queue for scans made while offline. Each scan carries a client_event_id, so replaying is
 * idempotent on the server. Items are removed only after the server answers.
 */
export interface PendingScan {
  client_event_id: string
  org: string
  code: string
  direction: 'in' | 'out'
  class_id: string | null
  occurred_at: string
  source: 'id' | 'camera' | 'scanner' | 'kiosk'
  kiosk?: { slug: string; token: string }
}

const KEY = 'rc.pendingScans.v1'
let cache: PendingScan[] = []
let loaded = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

async function load() {
  if (loaded) return
  if (typeof indexedDB === 'undefined') { loaded = true; return }
  try { cache = ((await get(KEY)) as PendingScan[] | undefined) ?? [] } catch { cache = [] }
  loaded = true
  emit()
}
void load()

/** Queues a scan. Returns false if it could only be kept in memory (device storage unavailable). */
export async function enqueue(scan: PendingScan) {
  await load()
  cache = [...cache, scan]
  emit()
  try { await set(KEY, cache); return true } catch { return false }
}

async function remove(id: string) {
  cache = cache.filter((s) => s.client_event_id !== id)
  await set(KEY, cache).catch(() => undefined)
  emit()
}

let flushing = false
/**
 * Sends queued scans in order. `send` resolves with 'done' when the server answered (success or a
 * business error such as "not found") and rejects on network failure, which stops the flush.
 */
export async function flushQueue(send: (s: PendingScan) => Promise<unknown>) {
  await load()
  if (flushing || !cache.length) return 0
  flushing = true
  let sent = 0
  try {
    for (const scan of [...cache]) {
      try { await send(scan) } catch { break }
      await remove(scan.client_event_id)
      sent++
    }
  } finally { flushing = false }
  return sent
}

export function usePendingScans(org?: string) {
  const all = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => cache)
  return org ? all.filter((s) => s.org === org) : all
}

/** True when a failure means "could not reach the server" (so the scan should be queued). */
export function isNetworkError(err: unknown) {
  const msg = String((err as { message?: string })?.message ?? err)
  return !navigator.onLine || /Failed to fetch|NetworkError|Load failed|network|fetch failed|timeout/i.test(msg)
}
