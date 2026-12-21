import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { CalendarDays, ChevronDown, FileDown, FileSpreadsheet, FileText, Printer, Tag, X } from 'lucide-react'
import { flushSync } from 'react-dom'
import { useCurrentOrg } from '@/app/org'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/cn'
import { Alert, Button, Checkbox, Input, Menu, MenuContent, MenuItem, MenuTrigger, PageHeader, Panel, Select, Spinner, toast } from '@/design-system'
import { useClasses } from '@/features/members/api'
import { STATUS_META, addDays, todayIn, type AttendanceStatus } from '@/features/attendance/status'
import { REPORTS, missing, reportByKey, serverParams, type Column, type Ctx, type ReportDef, type ReportParams, type ReportResult } from './definitions'
import { downloadReport, runReport, subtitleFor } from './run'

const PREVIEW_ROWS = 300
const ABSENCE_STATUSES = ['pending', 'approved', 'rejected'] as const

function useParamsState(tz: string) {
  const [sp, setSp] = useSearchParams()
  const today = todayIn(tz)
  const p: ReportParams = {
    class_id: sp.get('class'), scope: (sp.get('scope') as ReportParams['scope']) ?? 'all', student_id: sp.get('student'),
    date: sp.get('date') ?? today, month: sp.get('month') ?? today.slice(0, 7),
    from: sp.get('from') ?? addDays(today, -6), to: sp.get('to') ?? today,
    statuses: sp.get('status')?.split(',').filter(Boolean) ?? [], status: (sp.get('roster') as ReportParams['status']) ?? 'active',
    problems_only: sp.get('problems') === '1',
  }
  const keys: Record<string, string> = { class_id: 'class', student_id: 'student', statuses: 'status', status: 'roster', problems_only: 'problems' }
  // Build from the live URL: two quick changes in a row must not overwrite each other.
  const set = (patch: Partial<ReportParams> & { report?: string }) => setSp(() => {
    const next = new URLSearchParams(window.location.search)
    for (const [k, v] of Object.entries(patch)) {
      const key = keys[k] ?? k
      const val = Array.isArray(v) ? v.join(',') : typeof v === 'boolean' ? (v ? '1' : '') : v ?? ''
      if (val) next.set(key, String(val)); else next.delete(key)
    }
    return next
  }, { replace: true })
  return { reportKey: sp.get('report') ?? 'daily', p, set, today }
}

export function ReportsPage() {
  const me = useCurrentOrg()
  const org = me.organization
  const tz = org.timezone
  const { reportKey, p, set } = useParamsState(tz)
  const def = reportByKey(reportKey) ?? REPORTS[0]!
  const classes = useClasses(org.id, true)
  const student = useStudentName(org.id, p.student_id)
  const ctx: Ctx = {
    tz,
    className: (def.filters.includes('scope') ? (p.scope === 'class' ? p.class_id : null) : p.class_id)
      ? classes.data?.find((c) => c.id === p.class_id)?.name ?? null : null,
    studentName: p.student_id ? student.data ?? null : null,
  }
  const need = missing(def, p)
  const params = serverParams(def, p)
  const report = useQuery({
    queryKey: ['report', org.id, def.kind, params],
    enabled: !need,
    placeholderData: keepPreviousData,
    queryFn: () => runReport(org.id, def, p),
  })
  const data = !need && report.data && !report.isPlaceholderData ? report.data : null
  const cols = useMemo(() => (data ? def.columns(data, ctx) : []), [data, def, ctx.tz, ctx.className, ctx.studentName]) // eslint-disable-line react-hooks/exhaustive-deps
  const heading = def.heading(p, ctx, data ?? undefined)
  const subtitle = subtitleFor(def, p, data)

  const [busy, setBusy] = useState<string | null>(null)
  const [printRows, setPrintRows] = useState<ReportResult | null>(null)
  useEffect(() => {
    const done = () => setPrintRows(null)
    window.addEventListener('afterprint', done)
    return () => window.removeEventListener('afterprint', done)
  }, [])

  const download = async (format: 'csv' | 'xlsx' | 'pdf' | 'print') => {
    setBusy(format)
    try {
      // Exports always re-read the database (and are written to the audit log).
      const fresh = format === 'print' ? await runReport(org.id, def, p, 'print') : await downloadReport(org.id, org.name, def, p, ctx, format)
      if (format === 'print') {
        flushSync(() => setPrintRows(fresh))
        window.print()
      }
      if (fresh.truncated) toast.warning(`Only the first ${fresh.max_rows.toLocaleString()} rows were included. Narrow the filters for a complete export.`)
    } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(null) }
  }

  const shown = printRows ?? data
  const shownCols = printRows ? def.columns(printRows, ctx) : cols
  const visible = shown ? (printRows ? shown.rows : shown.rows.slice(0, PREVIEW_ROWS)) : []

  return (
    <>
      <div data-print-hide><PageHeader title="Reports" description="Preview, print and download attendance, rosters and logs. Every export is read straight from your records." /></div>
      {def.landscape && <style>{'@media print { @page { size: letter landscape; } }'}</style>}
      <div className="grid gap-3 lg:grid-cols-[14rem_minmax(0,1fr)] print:block">
        <nav aria-label="Reports" data-print-hide className="flex flex-col gap-3">
          {(['Rosters', 'Attendance', 'Logs'] as const).map((g) => (
            <div key={g}>
              <p className="mb-1 px-2 text-xs font-semibold tracking-wide text-muted uppercase">{g}</p>
              {REPORTS.filter((r) => r.group === g).map((r) => (
                <button key={r.key} type="button" onClick={() => set({ report: r.key })} aria-current={r.key === def.key ? 'page' : undefined}
                  className={cn('block w-full rounded-control px-2 py-1.5 text-left text-sm', r.key === def.key ? 'bg-accent-soft font-medium text-accent-ink' : 'text-ink-2 hover:bg-subtle')}>
                  {r.title}
                </button>
              ))}
            </div>
          ))}
          <div>
            <p className="mb-1 px-2 text-xs font-semibold tracking-wide text-muted uppercase">Design studio</p>
            <Link to="/app/design/print" className="flex items-center gap-2 rounded-control px-2 py-1.5 text-sm text-ink-2 hover:bg-subtle"><Tag className="size-3.5" /> Name tags (PDF)</Link>
            <Link to="/app/design/schedules" className="flex items-center gap-2 rounded-control px-2 py-1.5 text-sm text-ink-2 hover:bg-subtle"><CalendarDays className="size-3.5" /> Member schedules</Link>
          </div>
        </nav>

        <div className="flex min-w-0 flex-col gap-3">
          <Panel className="p-3" data-print-hide>
            <div className="flex flex-wrap items-end gap-2">
              <Filters def={def} p={p} set={set} classes={classes.data ?? []} orgId={org.id} studentName={ctx.studentName} />
              <div className="ml-auto flex flex-wrap gap-1.5">
                <Button size="sm" icon={<Printer className="size-3.5" />} disabled={!data || !!busy} loading={busy === 'print'} onClick={() => void download('print')}>Print</Button>
                <Button size="sm" icon={<FileText className="size-3.5" />} disabled={!data || !!busy} loading={busy === 'pdf'} onClick={() => void download('pdf')}>PDF</Button>
                <Button size="sm" icon={<FileSpreadsheet className="size-3.5" />} disabled={!data || !!busy} loading={busy === 'xlsx'} onClick={() => void download('xlsx')}>Excel</Button>
                <Button size="sm" icon={<FileDown className="size-3.5" />} disabled={!data || !!busy} loading={busy === 'csv'} onClick={() => void download('csv')}>CSV</Button>
              </div>
            </div>
            <p className="mt-2 text-xs text-muted">{def.description}</p>
          </Panel>

          {need ? <Alert tone="info">{need} to see this report.</Alert>
            : report.error ? <Alert tone="danger">{errorMessage(report.error)}</Alert>
            : !shown ? <div className="flex justify-center py-16"><Spinner className="size-5" /></div>
            : (
              <div data-testid="report-paper" className={cn('min-w-0 rounded-panel border border-line bg-surface p-5 shadow-sm print:border-0 print:p-0 print:shadow-none', report.isFetching && !printRows && 'opacity-60')}>
                <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs text-muted">{org.name}</p>
                    <h2 className="text-lg font-semibold" data-testid="report-title">{heading}</h2>
                    {subtitle.map((l) => <p key={l} className="text-xs text-muted">{l}</p>)}
                  </div>
                  <p className="text-xs text-muted" data-testid="report-count">{shown.rows.length.toLocaleString()} {shown.rows.length === 1 ? 'row' : 'rows'}{shown.truncated ? ' (limit reached)' : ''}</p>
                </header>
                {shown.truncated && <Alert tone="warning" className="mb-3">This report reached the {shown.max_rows.toLocaleString()}-row limit. Narrow the date range or filters for a complete export.</Alert>}
                {def.kind === 'daily' && shown.meta.session_exists === false && <Alert tone="info" className="mb-3">No attendance has been taken for this day yet, so everyone shows as not checked in.</Alert>}
                {shown.rows.length === 0 ? <p className="py-10 text-center text-sm text-muted">No records match these filters.</p> : (
                  <div className="overflow-x-auto print:overflow-visible">
                    <PreviewTable cols={shownCols} rows={visible} compact={shownCols.length > 20} />
                  </div>
                )}
                {!printRows && shown.rows.length > PREVIEW_ROWS && (
                  <p className="mt-2 text-xs text-muted">Showing the first {PREVIEW_ROWS} of {shown.rows.length.toLocaleString()} rows. Print and downloads include every row.</p>
                )}
              </div>
            )}
        </div>
      </div>
    </>
  )
}

function PreviewTable({ cols, rows, compact }: { cols: Column[]; rows: Record<string, unknown>[]; compact: boolean }) {
  return (
    <table className={cn('w-full border-collapse', compact ? 'text-[11px]' : 'text-[13px]')} data-testid="report-table">
      <thead>
        <tr>{cols.map((c, i) => <th key={i} className={cn('border-b-2 border-line-strong px-1.5 py-1 text-left font-semibold whitespace-nowrap', compact && 'px-[3px]', c.align === 'right' && 'text-right', c.align === 'center' && 'text-center')}>{c.header}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((r, ri) => (
          <tr key={ri} className="border-b border-line break-inside-avoid">
            {cols.map((c, i) => {
              const st = c.status?.(r)
              const v = c.value(r)
              return (
                <td key={i} className={cn('px-1.5 py-1 align-top', c.align === 'right' && 'text-right tabular', c.align === 'center' && 'text-center',
                  st && STATUS_META[st as AttendanceStatus]?.cell, compact && 'px-[3px] whitespace-nowrap')}>
                  {v instanceof Date ? v.toLocaleString() : v === null || v === undefined ? '' : String(v)}
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Filters({ def, p, set, classes, orgId, studentName }: {
  def: ReportDef; p: ReportParams; set: (x: Partial<ReportParams>) => void; classes: { id: string; name: string; archived_at: string | null }[]; orgId: string; studentName: string | null
}) {
  const f = new Set(def.filters)
  const classOptions = classes.map((c) => <option key={c.id} value={c.id}>{c.name}{c.archived_at ? ' (archived)' : ''}</option>)
  return (
    <>
      {f.has('date') && <Lbl text="Date"><Input type="date" inputSize="sm" aria-label="Date" value={p.date} onChange={(e) => set({ date: e.target.value })} /></Lbl>}
      {f.has('month') && <Lbl text="Month"><Input type="month" inputSize="sm" aria-label="Month" value={p.month} onChange={(e) => set({ month: e.target.value })} /></Lbl>}
      {f.has('range') && <>
        <Lbl text="From"><Input type="date" inputSize="sm" aria-label="From" value={p.from} max={p.to} onChange={(e) => set({ from: e.target.value })} /></Lbl>
        <Lbl text="To"><Input type="date" inputSize="sm" aria-label="To" value={p.to} min={p.from} onChange={(e) => set({ to: e.target.value })} /></Lbl>
      </>}
      {(f.has('class') || f.has('classRequired')) && (
        <Lbl text={f.has('classRequired') ? 'Class' : 'Attendance'}>
          <Select inputSize="sm" aria-label={f.has('classRequired') ? 'Class' : 'Attendance'} value={p.class_id ?? ''} onChange={(e) => set({ class_id: e.target.value || null })}>
            <option value="">{f.has('classRequired') ? 'Choose a class…' : 'Overall group'}</option>
            {classOptions}
          </Select>
        </Lbl>
      )}
      {f.has('scope') && (
        <Lbl text="Attendance">
          <Select inputSize="sm" aria-label="Attendance" value={p.scope === 'class' ? p.class_id ?? '' : p.scope}
            onChange={(e) => { const v = e.target.value; set(v === 'all' || v === 'overall' ? { scope: v, class_id: null } : { scope: 'class', class_id: v }) }}>
            <option value="all">All (overall and classes)</option>
            <option value="overall">Overall group only</option>
            <optgroup label="Class">{classOptions}</optgroup>
          </Select>
        </Lbl>
      )}
      {(f.has('student') || f.has('studentRequired')) && (
        <Lbl text="Member"><StudentSelect orgId={orgId} value={p.student_id ?? null} label={studentName} required={f.has('studentRequired')} onChange={(id) => set({ student_id: id })} /></Lbl>
      )}
      {f.has('rosterStatus') && (
        <Lbl text="Members">
          <Select inputSize="sm" aria-label="Members" value={p.status} onChange={(e) => set({ status: e.target.value as ReportParams['status'] })}>
            <option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All</option>
          </Select>
        </Lbl>
      )}
      {f.has('attendanceStatus') && <StatusChips options={['present', 'late', 'absent', 'not_checked_in'].map((s) => ({ value: s, label: STATUS_META[s as AttendanceStatus].label }))} value={p.statuses ?? []} onChange={(v) => set({ statuses: v })} />}
      {f.has('absenceStatus') && <StatusChips options={ABSENCE_STATUSES.map((s) => ({ value: s, label: s[0]!.toUpperCase() + s.slice(1) }))} value={p.statuses ?? []} onChange={(v) => set({ statuses: v })} />}
      {f.has('problemsOnly') && <div className="pb-1.5"><Checkbox label="Only problems (not recognized, duplicates)" checked={!!p.problems_only} onChange={(e) => set({ problems_only: e.target.checked })} /></div>}
    </>
  )
}

function Lbl({ text, children }: { text: string; children: React.ReactNode }) {
  return <div className="flex flex-col gap-1"><span className="text-xs font-medium text-muted">{text}</span>{children}</div>
}

function StatusChips({ options, value, onChange }: { options: { value: string; label: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium text-muted">Status</span>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Status filter">
        {options.map((o) => {
          const on = value.includes(o.value)
          return (
            <button key={o.value} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o.value) : [...value, o.value])}
              className={cn('h-7 rounded-full border px-2.5 text-xs font-medium', on ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line text-ink-2 hover:border-line-strong')}>
              {o.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function useStudentName(orgId: string, id: string | null | undefined) {
  return useQuery({
    queryKey: ['student-name', orgId, id],
    enabled: !!id,
    staleTime: 300_000,
    queryFn: async () => {
      const { data } = await supabase.from('students').select('first_name, last_name, preferred_name, student_code').eq('organization_id', orgId).eq('id', id!).maybeSingle()
      return data ? `${data.preferred_name || data.first_name} ${data.last_name} (${data.student_code})` : null
    },
  })
}

function StudentSelect({ orgId, value, label, required, onChange }: { orgId: string; value: string | null; label: string | null; required: boolean; onChange: (id: string | null) => void }) {
  const [q, setQ] = useState('')
  const list = useQuery({
    queryKey: ['report-student-search', orgId, q],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let query = supabase.from('students').select('id, first_name, last_name, preferred_name, student_code').eq('organization_id', orgId).is('deleted_at', null).order('last_name').limit(20)
      const t = q.replace(/[%_,()]/g, '').trim()
      if (t) query = query.or(`first_name.ilike.${t}%,last_name.ilike.${t}%,preferred_name.ilike.${t}%,student_code.ilike.${t}%`)
      const { data, error } = await query
      if (error) throw error
      return data
    },
  })
  return (
    <div className="flex items-center gap-1">
      <Menu>
        <MenuTrigger asChild>
          <Button size="sm" className="max-w-56 justify-between" aria-label="Member">
            <span className="truncate">{value ? label ?? 'Loading…' : required ? 'Choose a member…' : 'All members'}</span><ChevronDown className="size-3.5 text-muted" />
          </Button>
        </MenuTrigger>
        <MenuContent className="w-72" align="start">
          <div className="p-1.5" onKeyDown={(e) => e.stopPropagation()}><Input inputSize="sm" placeholder="Search name or ID…" aria-label="Search members" value={q} onChange={(e) => setQ(e.target.value)} autoFocus /></div>
          <div className="max-h-72 overflow-y-auto">
            {list.data?.map((s) => (
              <MenuItem key={s.id} onSelect={() => onChange(s.id)}>{s.preferred_name || s.first_name} {s.last_name} <span className="ml-auto font-mono text-xs text-muted">{s.student_code}</span></MenuItem>
            ))}
            {list.data?.length === 0 && <p className="px-3 py-2 text-sm text-muted">No members found.</p>}
          </div>
        </MenuContent>
      </Menu>
      {value && !required && <Button size="sm" variant="ghost" aria-label="Clear member" icon={<X className="size-3.5" />} onClick={() => onChange(null)} />}
    </div>
  )
}
