import { useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, CalendarDays, FileDown, FileSpreadsheet, FileText, Tag } from 'lucide-react'
import { useCurrentOrg } from '@/app/org'
import { errorMessage } from '@/lib/errors'
import { Button, PageHeader, Panel, toast } from '@/design-system'
import { addDays, todayIn } from '@/features/attendance/status'
import { REPORTS, reportByKey, type ReportParams } from './definitions'
import { downloadReport, type ExportFormat } from './run'

interface Quick { key: string; label: string; params: (today: string) => ReportParams; formats: ExportFormat[] }

const QUICK: Quick[] = [
  { key: 'member-roster', label: 'Active member roster', params: () => ({ status: 'active' }), formats: ['xlsx', 'csv', 'pdf'] },
  { key: 'daily', label: 'Today — overall group attendance', params: (t) => ({ date: t }), formats: ['xlsx', 'csv', 'pdf'] },
  { key: 'monthly', label: 'This month — overall group grid', params: (t) => ({ month: t.slice(0, 7) }), formats: ['xlsx', 'pdf'] },
  { key: 'history', label: 'Last 30 days — all attendance records', params: (t) => ({ from: addDays(t, -29), to: t, scope: 'all' }), formats: ['xlsx', 'csv'] },
  { key: 'checkins', label: 'Today — check-in log', params: (t) => ({ from: t, to: t, scope: 'all' }), formats: ['xlsx', 'csv', 'pdf'] },
  { key: 'checkouts', label: 'Today — check-out log', params: (t) => ({ from: t, to: t, scope: 'all' }), formats: ['xlsx', 'csv', 'pdf'] },
  { key: 'absences', label: 'Last 30 days — absence submissions', params: (t) => ({ from: addDays(t, -29), to: t }), formats: ['xlsx', 'csv'] },
]

const ICON = { csv: FileDown, xlsx: FileSpreadsheet, pdf: FileText }
const LABEL = { csv: 'CSV', xlsx: 'Excel', pdf: 'PDF' }

export function ExportCenterPage() {
  const org = useCurrentOrg().organization
  const today = todayIn(org.timezone)
  const [busy, setBusy] = useState<string | null>(null)
  const run = async (q: Quick, format: ExportFormat) => {
    const def = reportByKey(q.key)!
    setBusy(`${q.key}:${format}`)
    try {
      const res = await downloadReport(org.id, org.name, def, q.params(today), { tz: org.timezone, className: null, studentName: null }, format)
      toast.success(`${def.title}: ${res.rows.length.toLocaleString()} rows exported`)
    } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(null) }
  }
  return (
    <>
      <PageHeader title="Export center" description="One-click downloads of common reports. Use Reports for custom filters, print previews and other classes." />
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Panel>
          <ul className="divide-y divide-line">
            {QUICK.map((q) => (
              <li key={q.key + q.label} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                <span className="min-w-0 flex-1 text-sm font-medium">{q.label}</span>
                {q.formats.map((f) => {
                  const Icon = ICON[f]
                  return <Button key={f} size="sm" icon={<Icon className="size-3.5" />} loading={busy === `${q.key}:${f}`} disabled={!!busy} onClick={() => void run(q, f)}>{LABEL[f]}</Button>
                })}
              </li>
            ))}
          </ul>
        </Panel>
        <div className="flex flex-col gap-3">
          <Panel className="p-4">
            <h2 className="text-sm font-semibold">All reports</h2>
            <ul className="mt-2 flex flex-col">
              {REPORTS.map((r) => (
                <li key={r.key}><Link to={`/app/reports?report=${r.key}`} className="flex items-center justify-between rounded-control px-2 py-1.5 text-sm hover:bg-subtle">{r.title}<ArrowRight className="size-3.5 text-muted" /></Link></li>
              ))}
            </ul>
          </Panel>
          <Panel className="p-4">
            <h2 className="text-sm font-semibold">From the design studio</h2>
            <Link to="/app/design/print" className="mt-2 flex items-center gap-2 rounded-control px-2 py-1.5 text-sm hover:bg-subtle"><Tag className="size-3.5" /> Name tags — print-ready PDF</Link>
            <Link to="/app/design/schedules" className="flex items-center gap-2 rounded-control px-2 py-1.5 text-sm hover:bg-subtle"><CalendarDays className="size-3.5" /> Member schedules — print or Excel</Link>
          </Panel>
        </div>
      </div>
    </>
  )
}
