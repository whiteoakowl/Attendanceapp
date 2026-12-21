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
  source: 'id' | 'camera' | 'scanner'
}

/** Scan made on a paired kiosk device (sent with the device token, not a user session). */
export interface PendingKioskScan {
  client_event_id: string
  code: string
  direction: 'in' | 'out'
  occurred_at: string
}

export function createScanQueue<T extends { client_event_id: string }>(key: string) {
  let cache: T[] = []
  let loaded = false
  let flushing = false
  const listeners = new Set<() => void>()
  const emit = () => listeners.forEach((l) => l())

  async function load() {
    if (loaded) return
    if (typeof indexedDB === 'undefined') { loaded = true; return }
    try { cache = ((await get(key)) as T[] | undefined) ?? [] } catch { cache = [] }
    loaded = true
    emit()
  }
  void load()

  /** Queues a scan. Returns false if it could only be kept in memory (device storage unavailable). */
  async function enqueue(scan: T) {
    await load()
    cache = [...cache, scan]
    emit()
    try { await set(key, cache); return true } catch { return false }
  }

  async function remove(id: string) {
    cache = cache.filter((s) => s.client_event_id !== id)
    await set(key, cache).catch(() => undefined)
    emit()
  }

  /**
   * Sends queued scans in order. `send` resolves when the server answered (success or a business
   * error such as "not found") and rejects on network failure, which stops the flush.
   */
  async function flush(send: (s: T) => Promise<unknown>) {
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

  function usePending() {
    return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => cache)
  }

  /** Drops everything (used when a kiosk device is unpaired and its scans can no longer be sent). */
  async function clear() {
    cache = []
    await set(key, cache).catch(() => undefined)
    emit()
  }

  return { enqueue, flush, usePending, clear }
}

const staffQueue = createScanQueue<PendingScan>('rc.pendingScans.v1')
export const enqueue = staffQueue.enqueue
export const flushQueue = staffQueue.flush
export function usePendingScans(org?: string) {
  const all = staffQueue.usePending()
  return org ? all.filter((s) => s.org === org) : all
}

/** True when a failure means "could not reach the server" (so the scan should be queued). */
export function isNetworkError(err: unknown) {
  const msg = String((err as { message?: string })?.message ?? err)
  return !navigator.onLine || /Failed to fetch|NetworkError|Load failed|network|fetch failed|timeout|Cannot reach the server/i.test(msg)
}
