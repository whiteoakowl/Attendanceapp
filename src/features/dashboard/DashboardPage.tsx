import { useState } from 'react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, LogIn, LogOut, ScanLine, FileSpreadsheet, UserPlus } from 'lucide-react'
import { hasRole, useCurrentOrg } from '@/app/org'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/cn'
import { Alert, Button, IconButton, Input, PageHeader, Panel, PanelHeader, Spinner, StatTile } from '@/design-system'
import { addDays, formatDay, formatTime, STATUS_META, todayIn, type AttendanceStatus } from '../attendance/status'
import { TrendChart, type TrendDay } from './TrendChart'

interface Summary {
  total_students: number; present: number; late: number; absent: number; not_checked_in: number
  check_ins: number; check_outs: number; trend: TrendDay[] | null
  recent: { id: string; direction: 'in' | 'out'; occurred_at: string; source: string; result: string; status: AttendanceStatus | null; name: string; class_name: string | null }[]
  late_list: { student_id: string; name: string; check_in_at: string | null; class_name: string }[]
  changes: { id: number; name: string; old_status: AttendanceStatus | null; new_status: AttendanceStatus; reason: string | null; changed_at: string; class_name: string; by: string | null }[]
}

const RESULT_LABEL: Record<string, string> = {
  checked_in: 'Checked in', checked_out: 'Checked out', already_checked_in: 'Duplicate check-in', already_checked_out: 'Duplicate check-out',
  not_checked_in: 'Check-out without check-in', not_enrolled: 'Not enrolled', inactive: 'Inactive student', not_found: 'Unknown ID',
}

export function DashboardPage() {
  const me = useCurrentOrg()
  const org = me.organization
  const today = todayIn(org.timezone)
  const [day, setDay] = useState(today)
  const q = useQuery({
    queryKey: ['dashboard', org.id, day],
    refetchInterval: day === today ? 30_000 : false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('dashboard_summary', { org: org.id, day })
      if (error) throw error
      return data as unknown as Summary
    },
  })
  const s = q.data
  const pct = (n: number) => (s && s.total_students ? `${Math.round((n / s.total_students) * 100)}%` : '—')
  const isStaff = hasRole(me, 'staff')

  return (
    <>
      <PageHeader title={day === today ? 'Today' : formatDay(day, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
        description={`${org.name} · overall group attendance (best status per member across all sessions)`}
        actions={<div className="flex items-center gap-1">
          <IconButton label="Previous day" icon={<ChevronLeft className="size-4" />} onClick={() => setDay(addDays(day, -1))} />
          <Input type="date" aria-label="Date" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} className="w-36" />
          <IconButton label="Next day" icon={<ChevronRight className="size-4" />} disabled={day >= today} onClick={() => setDay(addDays(day, 1))} />
          {day !== today && <Button size="sm" variant="ghost" onClick={() => setDay(today)}>Today</Button>}
        </div>} />

      {q.error && <Alert tone="danger" className="mb-3">Could not load the dashboard: {(q.error as Error).message}</Alert>}
      {!s ? <div className="flex justify-center p-10"><Spinner className="size-5" /></div> : (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
            <StatTile label="Members" value={s.total_students} />
            <StatTile label="Present" value={s.present} tone="present" hint={pct(s.present)} />
            <StatTile label="Late" value={s.late} tone="late" hint={pct(s.late)} />
            <StatTile label="Absent" value={s.absent} tone="absent" hint={pct(s.absent)} />
            <StatTile label="Not checked in" value={s.not_checked_in} tone="pending" hint={pct(s.not_checked_in)} />
            <StatTile label="Check-ins / outs" value={<span>{s.check_ins}<span className="text-faint"> / </span>{s.check_outs}</span>} tone="accent" />
          </div>

          {isStaff && (
            <div className="flex flex-wrap gap-2">
              <Link to="/app/attendance/check-in"><Button variant="primary" icon={<ScanLine className="size-4" />}>Check in / out</Button></Link>
              <Link to="/app/attendance/overall"><Button icon={<FileSpreadsheet className="size-4" />}>Overall spreadsheet</Button></Link>
              <Link to="/app/members"><Button icon={<UserPlus className="size-4" />}>Add members</Button></Link>
            </div>
          )}

          <div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Panel>
              <PanelHeader title="Last 14 days" description="Members with each status per day (any session)" />
              <div className="p-3">{s.trend && <TrendChart data={s.trend} />}</div>
            </Panel>
            <Panel className="flex flex-col">
              <PanelHeader title="Late arrivals" description={`${s.late_list.length} record${s.late_list.length === 1 ? '' : 's'}`} />
              <ul className="max-h-56 divide-y divide-line overflow-auto text-sm">
                {s.late_list.length === 0 && <li className="px-3 py-3 text-muted">No late arrivals.</li>}
                {s.late_list.map((l, i) => (
                  <li key={i} className="flex items-center gap-2 px-3 py-1.5"><span className="flex-1 truncate">{l.name}</span><span className="text-xs text-muted">{l.class_name}</span><span className="w-16 text-right text-xs tabular-nums">{formatTime(l.check_in_at, org.timezone)}</span></li>
                ))}
              </ul>
            </Panel>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <Panel className="flex flex-col">
              <PanelHeader title="Recent activity" description="Latest check-in and check-out scans" />
              <ul className="max-h-80 divide-y divide-line overflow-auto text-sm">
                {s.recent.length === 0 && <li className="px-3 py-3 text-muted">No scans on this day.</li>}
                {s.recent.map((e) => {
                  const ok = e.result === 'checked_in' || e.result === 'checked_out'
                  return (
                    <li key={e.id} className="flex items-center gap-2 px-3 py-1.5">
                      {e.direction === 'in' ? <LogIn className={cn('size-3.5', ok ? 'text-present-ink' : 'text-late-ink')} /> : <LogOut className={cn('size-3.5', ok ? 'text-accent' : 'text-late-ink')} />}
                      <span className="flex-1 truncate">{e.name}</span>
                      <span className={cn('text-xs', ok ? 'text-muted' : 'text-late-ink')}>{RESULT_LABEL[e.result] ?? e.result}{e.status === 'late' && e.result === 'checked_in' ? ' · late' : ''}</span>
                      <span className="hidden w-24 truncate text-right text-xs text-muted sm:block">{e.class_name ?? 'Overall'}</span>
                      <span className="w-16 text-right text-xs tabular-nums">{formatTime(e.occurred_at, org.timezone)}</span>
                    </li>
                  )
                })}
              </ul>
            </Panel>
            <Panel className="flex flex-col">
              <PanelHeader title="Manual changes" description="Corrections made in the spreadsheets"
                actions={<Link to="/app/attendance/history" className="text-xs font-medium text-accent hover:underline">Full history</Link>} />
              <ul className="max-h-80 divide-y divide-line overflow-auto text-sm">
                {s.changes.length === 0 && <li className="px-3 py-3 text-muted">No manual changes on this day.</li>}
                {s.changes.map((c) => (
                  <li key={c.id} className="px-3 py-1.5">
                    <div className="flex items-center gap-2">
                      <span className="flex-1 truncate">{c.name} <span className="text-xs text-muted">· {c.class_name}</span></span>
                      {c.old_status && <span className={cn('rounded px-1 text-xs', STATUS_META[c.old_status].cell)}>{STATUS_META[c.old_status].label}</span>}
                      <span className="text-faint">→</span>
                      <span className={cn('rounded px-1 text-xs', STATUS_META[c.new_status].cell)}>{STATUS_META[c.new_status].label}</span>
                    </div>
                    <div className="truncate text-xs text-muted">{c.by ?? 'Unknown'} · {formatTime(c.changed_at, org.timezone)}{c.reason && ` · “${c.reason}”`}</div>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </div>
      )}
    </>
  )
}
