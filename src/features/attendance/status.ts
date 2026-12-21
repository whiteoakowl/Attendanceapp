import type { Enums } from '@/lib/supabase'

export type AttendanceStatus = Enums<'attendance_status'>

export const STATUS_META: Record<AttendanceStatus, { label: string; short: string; cell: string; dot: string }> = {
  present: { label: 'Present', short: 'P', cell: 'bg-present text-present-ink', dot: 'bg-present-ink' },
  late: { label: 'Late', short: 'L', cell: 'bg-late text-late-ink', dot: 'bg-late-ink' },
  absent: { label: 'Absent', short: 'A', cell: 'bg-absent text-absent-ink', dot: 'bg-absent-ink' },
  not_checked_in: { label: 'Not checked in', short: '–', cell: 'bg-pending text-pending-ink', dot: 'bg-faint' },
}
export const STATUSES: AttendanceStatus[] = ['present', 'late', 'absent', 'not_checked_in']

export function formatTime(iso: string | null | undefined, tz?: string) {
  if (!iso) return ''
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: tz })
}

/** Today's date (YYYY-MM-DD) in the organization's time zone. */
export function todayIn(tz: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

export function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export const formatDay = (iso: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { ...opts, timeZone: 'UTC' })
