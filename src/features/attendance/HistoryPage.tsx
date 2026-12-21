import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Download, History, Search } from 'lucide-react'
import { useCurrentOrg } from '@/app/org'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/cn'
import { exportCsv } from '@/lib/files'
import { Alert, Button, EmptyState, Input, PageHeader, Pagination, Panel, Select, Spinner, Table, TBody, Td, Th, THead, Toolbar, Tr, toast, useDebounced } from '@/design-system'
import { useClasses } from '../members/api'
import { addDays, formatDay, formatTime, STATUS_META, todayIn, type AttendanceStatus } from './status'

interface Row {
  id: number; session_date: string; class_name: string; student_code: string; name: string
  old_status: AttendanceStatus | null; new_status: AttendanceStatus
  old_check_in_at: string | null; new_check_in_at: string | null; old_check_out_at: string | null; new_check_out_at: string | null
  old_note: string | null; new_note: string | null; source: string | null; reason: string | null; by: string | null; changed_at: string
}
const SOURCES: Record<string, string> = { manual: 'Manual edit', id: 'ID entry', camera: 'Camera scan', scanner: 'Barcode scanner', kiosk: 'Kiosk', absence_form: 'Absence form', import: 'Import' }
const PAGE = 50

export function HistoryPage() {
  const org = useCurrentOrg().organization
  const today = todayIn(org.timezone)
  const classes = useClasses(org.id, true)
  const [from, setFrom] = useState(addDays(today, -6))
  const [to, setTo] = useState(today)
  const [scope, setScope] = useState('')
  const [source, setSource] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const debounced = useDebounced(search)
  const args = { org: org.id, from_date: from, to_date: to, class: scope && scope !== 'overall' ? scope : undefined, overall_only: scope === 'overall', search: debounced || undefined, change_source: source || undefined }
  const q = useQuery({
    queryKey: ['history', args, page],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('attendance_history', { ...args, page_size: PAGE, page })
      if (error) throw error
      return data as unknown as { total: number; rows: Row[] }
    },
  })
  const reset = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setPage(0) }

  const exportAll = async () => {
    const rows: Row[] = []
    for (let p = 0; ; p++) {
      const { data, error } = await supabase.rpc('attendance_history', { ...args, page_size: 200, page: p })
      if (error) return toast.error(error.message)
      const d = data as unknown as { total: number; rows: Row[] }
      rows.push(...d.rows)
      if (rows.length >= d.total || d.rows.length === 0) break
    }
    const objs = rows.map((r) => ({
      'Changed at': new Date(r.changed_at).toLocaleString(undefined, { timeZone: org.timezone }), 'Attendance date': r.session_date, Attendance: r.class_name,
      'Student ID': r.student_code, Student: r.name, From: r.old_status ? STATUS_META[r.old_status].label : '', To: STATUS_META[r.new_status].label,
      'Check-in': formatTime(r.new_check_in_at, org.timezone), 'Check-out': formatTime(r.new_check_out_at, org.timezone),
      Source: SOURCES[r.source ?? ''] ?? r.source ?? '', Reason: r.reason ?? '', Note: r.new_note ?? '', By: r.by ?? '',
    }))
    const head = Object.keys(objs[0] ?? {})
    exportCsv([head, ...objs.map((o) => Object.values(o))], `attendance-history-${from}-to-${to}.csv`)
  }

  const describe = (r: Row) => {
    const parts: string[] = []
    if (r.old_check_out_at !== r.new_check_out_at) parts.push(r.new_check_out_at ? `Out ${formatTime(r.new_check_out_at, org.timezone)}` : 'Check-out cleared')
    if (r.old_check_in_at !== r.new_check_in_at && r.new_check_in_at) parts.push(`In ${formatTime(r.new_check_in_at, org.timezone)}`)
    if (r.old_note !== r.new_note && r.new_note) parts.push(`Note: ${r.new_note}`)
    return parts.join(' · ')
  }

  return (
    <>
      <PageHeader title="Attendance history" description="Every change to every attendance record — scans, manual corrections, and who made them." />
      <Panel>
        <Toolbar>
          <Input aria-label="Search student" placeholder="Search student or ID" value={search} onChange={(e) => reset(setSearch)(e.target.value)} leading={<Search className="size-3.5" />} className="w-56" />
          <Input type="date" aria-label="From" value={from} max={to} onChange={(e) => e.target.value && reset(setFrom)(e.target.value)} className="w-36" />
          <span className="text-muted">–</span>
          <Input type="date" aria-label="To" value={to} min={from} onChange={(e) => e.target.value && reset(setTo)(e.target.value)} className="w-36" />
          <Select aria-label="Attendance" value={scope} onChange={(e) => reset(setScope)(e.target.value)} className="w-44">
            <option value="">All attendance</option><option value="overall">Overall group</option>
            {classes.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select aria-label="Source" value={source} onChange={(e) => reset(setSource)(e.target.value)} className="w-40">
            <option value="">All sources</option>{Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Button className="ml-auto" icon={<Download className="size-3.5" />} disabled={!q.data?.total} onClick={() => void exportAll()}>Export CSV</Button>
        </Toolbar>
        {q.error && <Alert tone="danger" className="m-3">{(q.error as Error).message}</Alert>}
        {!q.data ? <div className="flex justify-center p-10"><Spinner className="size-5" /></div>
          : q.data.rows.length === 0 ? <EmptyState icon={<History className="size-6" />} title="No changes found" description="Try a wider date range or clear the filters." />
          : (
            <div className={cn('overflow-x-auto', q.isFetching && 'opacity-70')}>
              <Table>
                <THead><Tr><Th>When</Th><Th>Student</Th><Th>Attendance</Th><Th>Change</Th><Th>Details</Th><Th>Source</Th><Th>By</Th></Tr></THead>
                <TBody>
                  {q.data.rows.map((r) => (
                    <Tr key={r.id}>
                      <Td className="whitespace-nowrap text-xs tabular-nums">{new Date(r.changed_at).toLocaleString(undefined, { timeZone: org.timezone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</Td>
                      <Td><div className="font-medium">{r.name}</div><div className="text-xs text-muted">{r.student_code}</div></Td>
                      <Td className="whitespace-nowrap"><div>{r.class_name}</div><div className="text-xs text-muted">{formatDay(r.session_date)}</div></Td>
                      <Td className="whitespace-nowrap">
                        {r.old_status && <><span className={cn('rounded px-1 text-xs', STATUS_META[r.old_status].cell)}>{STATUS_META[r.old_status].label}</span><span className="px-1 text-faint">→</span></>}
                        <span className={cn('rounded px-1 text-xs', STATUS_META[r.new_status].cell)}>{STATUS_META[r.new_status].label}</span>
                      </Td>
                      <Td className="max-w-72 text-xs"><div className="truncate">{describe(r)}</div>{r.reason && <div className="truncate text-muted">Reason: {r.reason}</div>}</Td>
                      <Td className="whitespace-nowrap text-xs">{SOURCES[r.source ?? ''] ?? r.source ?? '—'}</Td>
                      <Td className="whitespace-nowrap text-xs">{r.by ?? (r.source === 'kiosk' ? 'Kiosk' : '—')}</Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
              <Pagination page={page} pageSize={PAGE} total={q.data.total} onPage={setPage} />
            </div>
          )}
      </Panel>
    </>
  )
}
