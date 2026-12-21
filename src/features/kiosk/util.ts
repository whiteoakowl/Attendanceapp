import type { KioskMode } from './types'

export const MODE_LABEL: Record<KioskMode, string> = { in: 'Check in only', out: 'Check out only', choose: 'Check in & out' }

/** "just now", "5 min ago", "3 h ago", or a date. */
export function ago(iso: string, now = Date.now()) {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
