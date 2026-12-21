import { STATUS_META, formatDay, type AttendanceStatus } from '@/features/attendance/status'
import type { CellValue } from '@/lib/files'

/** Server kinds accepted by public.report(). */
export type ReportKind = 'roster' | 'daily' | 'monthly' | 'history' | 'student' | 'absences' | 'events'

export interface ReportParams {
  class_id?: string | null
  /** 'overall' selects overall-group sessions only (history and logs). */
  scope?: 'all' | 'overall' | 'class'
  student_id?: string | null
  date?: string
  month?: string
  from?: string
  to?: string
  statuses?: string[]
  status?: 'active' | 'inactive' | 'all'
  problems_only?: boolean
}

export interface ReportResult {
  rows: Record<string, unknown>[]
  truncated: boolean
  max_rows: number
  meta: Record<string, unknown>
  timezone: string
  generated_at: string
}

export interface Column {
  header: string
  value: (row: Record<string, unknown>) => CellValue
  /** Excel column width (characters). */
  width?: number
  align?: 'right' | 'center'
  /** For attendance status cells (colored in preview). */
  status?: (row: Record<string, unknown>) => string | null
}

export interface Ctx { tz: string; className: string | null; studentName: string | null }

type FilterKey = 'date' | 'month' | 'range' | 'class' | 'classRequired' | 'scope' | 'student' | 'studentRequired' | 'attendanceStatus' | 'absenceStatus' | 'rosterStatus' | 'problemsOnly'

export interface ReportDef {
  key: string
  group: 'Rosters' | 'Attendance' | 'Logs'
  title: string
  description: string
  kind: ReportKind
  filters: FilterKey[]
  /** Extra fixed params sent to the server. */
  fixed?: Record<string, unknown>
  landscape?: boolean
  columns: (result: ReportResult, ctx: Ctx) => Column[]
  heading: (p: ReportParams, ctx: Ctx, result?: ReportResult) => string
  fileName: (p: ReportParams, ctx: Ctx) => string
}

// ---------- formatting helpers ----------
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v))
export const personName = (r: Record<string, unknown>) =>
  r.last_name ? `${s(r.last_name)}, ${s(r.preferred_name) || s(r.first_name)}` : ''
const time = (tz: string) => (v: unknown) => v ? new Date(String(v)).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: tz }) : ''
const dateTime = (tz: string) => (v: unknown) => v ? new Date(String(v)).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: tz }) : ''
const day = (v: unknown) => (v ? formatDay(String(v), { year: 'numeric', month: 'short', day: 'numeric' }) : '')
export const statusLabel = (v: unknown) => STATUS_META[v as AttendanceStatus]?.label ?? s(v)
const SOURCE: Record<string, string> = { manual: 'Manual', id: 'ID entry', camera: 'Camera', scanner: 'Scanner', kiosk: 'Kiosk', absence_form: 'Absence form', import: 'Import' }
const source = (v: unknown) => SOURCE[s(v)] ?? s(v)
const RESULT: Record<string, string> = {
  checked_in: 'Checked in', checked_out: 'Checked out', already_checked_in: 'Already checked in', already_checked_out: 'Already checked out',
  not_checked_in: 'Not checked in yet', not_found: 'ID not found', inactive: 'Inactive member', not_enrolled: 'Not enrolled',
}
const scopeLabel = (p: ReportParams, ctx: Ctx) => p.scope === 'overall' ? 'Overall group' : ctx.className ?? 'All attendance'
const slug = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const range = (p: ReportParams) => p.from === p.to ? day(p.from) : `${day(p.from)} – ${day(p.to)}`

const memberCols: Column[] = [
  { header: 'ID', value: (r) => s(r.student_code), width: 12 },
  { header: 'Last name', value: (r) => s(r.last_name), width: 16 },
  { header: 'First name', value: (r) => s(r.first_name), width: 14 },
  { header: 'Preferred', value: (r) => s(r.preferred_name), width: 12 },
  { header: 'Grade', value: (r) => s(r.grade), width: 7 },
]
const recordCols = (tz: string): Column[] => [
  { header: 'Status', value: (r) => statusLabel(r.status), status: (r) => s(r.status), width: 14 },
  { header: 'Check-in', value: (r) => time(tz)(r.check_in_at), width: 10 },
  { header: 'Check-out', value: (r) => time(tz)(r.check_out_at), width: 10 },
  { header: 'In via', value: (r) => source(r.check_in_source), width: 12 },
  { header: 'Out via', value: (r) => source(r.check_out_source), width: 12 },
  { header: 'Note', value: (r) => [s(r.note), r.from_absence_form ? 'Absence form' : ''].filter(Boolean).join(' · '), width: 30 },
]

export const REPORTS: ReportDef[] = [
  {
    key: 'class-roster', group: 'Rosters', title: 'Class roster', description: 'Members enrolled in one class, with guardian contacts.',
    kind: 'roster', filters: ['classRequired', 'rosterStatus'],
    columns: () => [...memberCols, { header: 'Guardian', value: (r) => s(r.guardian_name), width: 18 }, { header: 'Guardian phone', value: (r) => s(r.guardian_phone), width: 15 }, { header: 'Guardian email', value: (r) => s(r.guardian_email), width: 24 }],
    heading: (_p, ctx) => `Class roster — ${ctx.className ?? ''}`,
    fileName: (_p, ctx) => `class-roster-${slug(ctx.className ?? 'class')}`,
  },
  {
    key: 'member-roster', group: 'Rosters', title: 'Member roster', description: 'Every member of the organization with classes and contacts.',
    kind: 'roster', filters: ['rosterStatus'], landscape: true,
    columns: () => [...memberCols, { header: 'Status', value: (r) => s(r.status).replace(/^./, (c) => c.toUpperCase()), width: 9 }, { header: 'Email', value: (r) => s(r.email), width: 24 }, { header: 'Classes', value: (r) => s(r.classes), width: 30 },
      { header: 'Guardian', value: (r) => s(r.guardian_name), width: 18 }, { header: 'Guardian phone', value: (r) => s(r.guardian_phone), width: 15 }],
    heading: () => 'Member roster',
    fileName: () => 'member-roster',
  },
  {
    key: 'daily', group: 'Attendance', title: 'Daily attendance', description: 'One day for the overall group or a class, including members not checked in.',
    kind: 'daily', filters: ['date', 'class', 'attendanceStatus'], landscape: true,
    columns: (_r, ctx) => [...memberCols, ...recordCols(ctx.tz)],
    heading: (p, ctx) => `Daily attendance — ${ctx.className ?? 'Overall group'} — ${day(p.date)}`,
    fileName: (p, ctx) => `daily-attendance-${slug(ctx.className ?? 'overall')}-${p.date}`,
  },
  {
    key: 'monthly', group: 'Attendance', title: 'Monthly attendance', description: 'A month-at-a-glance grid with totals and attendance rate per member.',
    kind: 'monthly', filters: ['month', 'class'], landscape: true,
    columns: (res) => {
      const start = String(res.meta.month_start ?? '')
      const end = String(res.meta.month_end ?? '')
      const sessions = new Set((res.meta.session_dates as string[] | undefined) ?? [])
      const days: string[] = []
      for (let d = start; d && d <= end; d = new Date(Date.parse(`${d}T12:00:00Z`) + 864e5).toISOString().slice(0, 10)) days.push(d)
      const total = sessions.size
      return [
        { header: 'ID', value: (r) => s(r.student_code), width: 10 },
        { header: 'Name', value: personName, width: 22 },
        ...days.map((d): Column => ({
          header: String(Number(d.slice(8))), width: 3.5, align: 'center',
          value: (r) => sessions.has(d) ? STATUS_META[(r.days as Record<string, AttendanceStatus>)[d] ?? 'not_checked_in']?.short ?? '' : '',
          status: (r) => sessions.has(d) ? ((r.days as Record<string, string>)[d] ?? 'not_checked_in') : null,
        })),
        { header: 'P', value: (r) => Number(r.present), width: 4, align: 'right' },
        { header: 'L', value: (r) => Number(r.late), width: 4, align: 'right' },
        { header: 'A', value: (r) => Number(r.absent), width: 4, align: 'right' },
        { header: '–', value: (r) => Number(r.not_checked_in), width: 4, align: 'right' },
        { header: 'Rate', value: (r) => total ? `${Math.round(((Number(r.present) + Number(r.late)) / total) * 100)}%` : '', width: 6, align: 'right' },
      ]
    },
    heading: (p, ctx) => `Monthly attendance — ${ctx.className ?? 'Overall group'} — ${p.month ? new Date(`${p.month}-15T12:00:00Z`).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }) : ''}`,
    fileName: (p, ctx) => `monthly-attendance-${slug(ctx.className ?? 'overall')}-${p.month}`,
  },
  {
    key: 'history', group: 'Attendance', title: 'Attendance history', description: 'Every attendance record in a date range, filterable by class, member and status.',
    kind: 'history', filters: ['range', 'scope', 'student', 'attendanceStatus'], landscape: true,
    columns: (_r, ctx) => [{ header: 'Date', value: (r) => day(r.session_date), width: 13 }, { header: 'Attendance', value: (r) => s(r.class_name) || 'Overall group', width: 16 },
      ...memberCols, ...recordCols(ctx.tz)],
    heading: (p, ctx) => `Attendance history — ${scopeLabel(p, ctx)}${ctx.studentName ? ` — ${ctx.studentName}` : ''} — ${range(p)}`,
    fileName: (p) => `attendance-history-${p.from}-to-${p.to}`,
  },
  {
    key: 'student', group: 'Attendance', title: 'Member attendance report', description: 'One member’s attendance across the overall group and their classes, with totals.',
    kind: 'student', filters: ['studentRequired', 'range', 'attendanceStatus'],
    columns: (_r, ctx) => [{ header: 'Date', value: (r) => day(r.session_date), width: 13 }, { header: 'Attendance', value: (r) => s(r.class_name) || 'Overall group', width: 16 },
      ...recordCols(ctx.tz)],
    heading: (p, ctx) => `Attendance report — ${ctx.studentName ?? ''} — ${range(p)}`,
    fileName: (p, ctx) => `attendance-${slug(ctx.studentName ?? 'member')}-${p.from}-to-${p.to}`,
  },
  {
    key: 'absences', group: 'Logs', title: 'Absence submissions', description: 'Absences reported through the form or recorded by staff, with review status.',
    kind: 'absences', filters: ['range', 'student', 'absenceStatus'], landscape: true,
    columns: (_r, ctx) => [
      { header: 'Submitted', value: (r) => dateTime(ctx.tz)(r.created_at), width: 18 },
      { header: 'From', value: (r) => day(r.start_date), width: 13 }, { header: 'To', value: (r) => day(r.end_date), width: 13 },
      { header: 'ID', value: (r) => s(r.student_code), width: 10 }, { header: 'Member', value: personName, width: 22 },
      { header: 'Status', value: (r) => s(r.status).replace(/^./, (c) => c.toUpperCase()), width: 10 },
      { header: 'Reason', value: (r) => s(r.reason), width: 16 }, { header: 'Details', value: (r) => s(r.details), width: 30 },
      { header: 'Submitted by', value: (r) => [s(r.submitter_name), s(r.submitter_relationship)].filter(Boolean).join(' · '), width: 20 },
      { header: 'Contact', value: (r) => [s(r.submitter_email), s(r.submitter_phone)].filter(Boolean).join(' · '), width: 24 },
      { header: 'Reviewed', value: (r) => [s(r.reviewed_by), r.reviewed_at ? dateTime(ctx.tz)(r.reviewed_at) : ''].filter(Boolean).join(' · '), width: 22 },
      { header: 'Review note', value: (r) => s(r.review_note), width: 24 },
    ],
    heading: (p, ctx) => `Absence submissions${ctx.studentName ? ` — ${ctx.studentName}` : ''} — ${range(p)}`,
    fileName: (p) => `absences-${p.from}-to-${p.to}`,
  },
  ...(['in', 'out'] as const).map((direction): ReportDef => ({
    key: direction === 'in' ? 'checkins' : 'checkouts', group: 'Logs',
    title: direction === 'in' ? 'Check-in log' : 'Check-out log',
    description: direction === 'in' ? 'Every check-in scan, including IDs that were not recognized.' : 'Every check-out scan with time and method.',
    kind: 'events', fixed: { direction }, filters: ['range', 'scope', 'student', 'problemsOnly'], landscape: true,
    columns: (_r, ctx) => [
      { header: 'Time', value: (r) => dateTime(ctx.tz)(r.occurred_at), width: 18 },
      { header: 'ID', value: (r) => s(r.student_code) || s(r.scanned_code), width: 12 },
      { header: 'Member', value: (r) => personName(r) || '(not recognized)', width: 22 },
      { header: 'Attendance', value: (r) => r.last_name ? s(r.class_name) || 'Overall group' : '', width: 16 },
      { header: 'Result', value: (r) => RESULT[s(r.result)] ?? s(r.message), width: 18 },
      { header: 'Method', value: (r) => source(r.source), width: 10 },
      { header: 'Recorded by', value: (r) => s(r.recorded_by), width: 18 },
    ],
    heading: (p, ctx) => `${direction === 'in' ? 'Check-in' : 'Check-out'} log — ${scopeLabel(p, ctx)} — ${range(p)}`,
    fileName: (p) => `${direction === 'in' ? 'check-in' : 'check-out'}-log-${p.from}-to-${p.to}`,
  })),
]

export const reportByKey = (key: string | null) => REPORTS.find((r) => r.key === key) ?? null

/** Params sent to public.report() for a definition + UI params. */
export function serverParams(def: ReportDef, p: ReportParams): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(def.fixed ?? {}) }
  const f = new Set(def.filters)
  if (f.has('date')) out.date = p.date
  if (f.has('month')) out.month = p.month
  if (f.has('range')) { out.from = p.from; out.to = p.to }
  if (f.has('class') || f.has('classRequired')) out.class_id = p.class_id || null
  if (f.has('scope')) { out.class_id = p.scope === 'class' ? p.class_id || null : null; out.overall_only = p.scope === 'overall' }
  if (f.has('student') || f.has('studentRequired')) out.student_id = p.student_id || null
  if ((f.has('attendanceStatus') || f.has('absenceStatus')) && p.statuses?.length) out.statuses = p.statuses
  if (f.has('rosterStatus')) out.status = p.status ?? 'active'
  if (f.has('problemsOnly') && p.problems_only) out.problems_only = true
  return out
}

/** What is still missing before the report can run, if anything. */
export function missing(def: ReportDef, p: ReportParams): string | null {
  const f = new Set(def.filters)
  if (f.has('classRequired') && !p.class_id) return 'Choose a class'
  if (f.has('studentRequired') && !p.student_id) return 'Choose a member'
  if (f.has('scope') && p.scope === 'class' && !p.class_id) return 'Choose a class'
  if (f.has('range') && (!p.from || !p.to)) return 'Choose a date range'
  if (f.has('date') && !p.date) return 'Choose a date'
  if (f.has('month') && !p.month) return 'Choose a month'
  return null
}

export function toTable(cols: Column[], rows: Record<string, unknown>[]): CellValue[][] {
  return [cols.map((c) => c.header), ...rows.map((r) => cols.map((c) => c.value(r)))]
}
