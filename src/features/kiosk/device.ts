import { createScanQueue, type PendingKioskScan } from '@/features/checkin/queue'
import type { DeviceKiosk, ScanResult } from './types'

/** Client for /api/kiosk. Kiosk devices never use a Supabase session: they send their device token. */
export class KioskApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export async function kioskApi<T>(body: Record<string, unknown>): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api/kiosk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    throw new KioskApiError(0, 'Cannot reach the server. Check your internet connection.')
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T
  if (!res.ok) throw new KioskApiError(res.status, data.error || `Request failed (${res.status})`)
  return data
}

/** A network failure (status 0) or a server outage: the scan is queued and retried (replays are idempotent). */
export const isOffline = (e: unknown) => e instanceof KioskApiError ? e.status === 0 || e.status >= 500 : true

const TOKEN_KEY = 'rc.kioskToken'
const CONFIG_KEY = 'rc.kioskConfig'

export const deviceToken = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(CONFIG_KEY) },
}

/** Last config seen, so a kiosk restarted without internet can still show its screen and queue scans. */
export const cachedConfig = {
  get: (): DeviceKiosk | null => { try { return JSON.parse(localStorage.getItem(CONFIG_KEY) ?? 'null') as DeviceKiosk | null } catch { return null } },
  set: (k: DeviceKiosk) => localStorage.setItem(CONFIG_KEY, JSON.stringify(k)),
}

export const kioskQueue = createScanQueue<PendingKioskScan>('rc.kioskPendingScans.v1')

export const sendScan = (token: string, s: PendingKioskScan) =>
  kioskApi<ScanResult>({ action: 'scan', token, code: s.code, direction: s.direction, client_event_id: s.client_event_id, occurred_at: s.occurred_at })
