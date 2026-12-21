import { supabase } from '@/lib/supabase'
import { exportCsv, exportXlsx } from '@/lib/files'
import { STATUS_META, type AttendanceStatus } from '@/features/attendance/status'
import { serverParams, toTable, type Ctx, type ReportDef, type ReportParams, type ReportResult } from './definitions'
import { exportPdf } from './pdf'

export type ExportFormat = 'csv' | 'xlsx' | 'pdf'

/** Runs public.report(). With a format, the call is recorded in the audit log as an export. */
export async function runReport(orgId: string, def: ReportDef, p: ReportParams, exportFormat?: ExportFormat | 'print') {
  const params = { ...serverParams(def, p), ...(exportFormat ? { export: exportFormat } : {}) }
  const { data, error } = await supabase.rpc('report', { org: orgId, kind: def.kind, params: params as never })
  if (error) throw error
  return data as unknown as ReportResult
}

export function studentSummary(rows: Record<string, unknown>[]) {
  const c = { present: 0, late: 0, absent: 0, not_checked_in: 0 }
  for (const r of rows) { const k = r.status as keyof typeof c; if (k in c) c[k]++ }
  const total = rows.length
  return { ...c, rate: total ? `${Math.round(((c.present + c.late) / total) * 100)}%` : '—' }
}

export function filterSummary(def: ReportDef, p: ReportParams) {
  const parts: string[] = []
  if (p.statuses?.length && (def.filters.includes('attendanceStatus') || def.filters.includes('absenceStatus'))) {
    parts.push(`Status: ${p.statuses.map((s) => STATUS_META[s as AttendanceStatus]?.label ?? s[0]!.toUpperCase() + s.slice(1)).join(', ')}`)
  }
  if (def.filters.includes('rosterStatus')) parts.push(`Members: ${p.status === 'all' ? 'all' : p.status ?? 'active'}`)
  if (def.filters.includes('problemsOnly') && p.problems_only) parts.push('Problems only')
  return parts.join(' · ') || null
}

export function subtitleFor(def: ReportDef, p: ReportParams, result: ReportResult | null) {
  const s = def.kind === 'student' && result ? studentSummary(result.rows) : null
  return [
    s ? `Present ${s.present} · Late ${s.late} · Absent ${s.absent} · Not checked in ${s.not_checked_in} · Attendance rate ${s.rate}` : null,
    filterSummary(def, p),
  ].filter(Boolean) as string[]
}

/** Re-reads the database and downloads the report. Returns the result (e.g. to warn about truncation). */
export async function downloadReport(orgId: string, orgName: string, def: ReportDef, p: ReportParams, ctx: Ctx, format: ExportFormat) {
  const fresh = await runReport(orgId, def, p, format)
  const cols = def.columns(fresh, ctx)
  const table = toTable(cols, fresh.rows)
  const name = def.fileName(p, ctx)
  if (format === 'csv') exportCsv(table, `${name}.csv`)
  if (format === 'xlsx') await exportXlsx(table, `${name}.xlsx`, def.title, cols.map((c) => c.width ?? 14))
  if (format === 'pdf') {
    await exportPdf({
      title: def.heading(p, ctx, fresh), subtitle: subtitleFor(def, p, fresh), organization: orgName, table, landscape: def.landscape,
      fileName: `${name}.pdf`, align: cols.map((c) => c.align ?? 'left'), statusAt: (r, i) => cols[i]?.status?.(fresh.rows[r]!) ?? null,
    })
  }
  return fresh
}
