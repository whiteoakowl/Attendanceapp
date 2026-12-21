import { useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ArrowDownAZ, CalendarPlus, ChevronDown, ChevronLeft, ChevronRight, Download, MoreHorizontal, Search, StickyNote, Trash2 } from 'lucide-react'
import { hasRole, useCurrentOrg } from '@/app/org'
import {
  Alert, Button, ConfirmModal, EmptyState, IconButton, Input, Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger,
  Panel, Select, Spinner, StatTile, Toolbar, TriCheckbox, toast,
} from '@/design-system'
import { cn } from '@/lib/cn'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { exportCsv, exportXlsx, type CellValue } from '@/lib/files'
import { StatusPopover } from './StatusPopover'
import { STATUS_META, STATUSES, addDays, formatDay, formatTime, todayIn, type AttendanceStatus } from './status'
import { gridKey, indexRecords, sessionTotals, useAttendanceGrid, type GridData } from './useGrid'

type Range = 7 | 14 | 31
type Sort = 'last' | 'first' | 'code'

const mondayOf = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); const dow = (d.getUTCDay() + 6) % 7; return addDays(iso, -dow) }

export function AttendanceSheet({ classId, className, showClassColumn }: { classId: string | null; className: string; showClassColumn?: boolean }) {
  const me = useCurrentOrg()
  const orgId = me.organization.id
  const tz = me.organization.timezone
  const canEdit = hasRole(me, 'staff')
  const isAdmin = hasRole(me, 'admin')
  const qc = useQueryClient()
  const today = todayIn(tz)
  const [range, setRange] = useState<Range>(7)
  const [from, setFrom] = useState(() => mondayOf(today))
  const to = addDays(from, range - 1)
  const grid = useAttendanceGrid(orgId, classId, from, to)
  const key = gridKey(orgId, classId, from, to)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<Sort>('last')
  const [focusId, setFocusId] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState<AttendanceStatus | 'all'>('all')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [newDate, setNewDate] = useState(today)
  const [delSession, setDelSession] = useState<string | null>(null)

  const data = grid.data
  const sessions = useMemo(() => data?.sessions ?? [], [data])
  const focus = sessions.find((s) => s.id === focusId) ?? sessions.find((s) => s.date === today) ?? sessions[sessions.length - 1] ?? null
  const recs = useMemo(() => indexRecords(data?.records ?? []), [data])

  const students = useMemo(() => {
    const q = search.trim().toLowerCase()
    let list = (data?.students ?? []).filter((s) => !q || `${s.first_name} ${s.last_name} ${s.preferred_name ?? ''} ${s.student_code}`.toLowerCase().includes(q))
    if (focus && statusFilter !== 'all') list = list.filter((s) => (recs.get(`${focus.id}:${s.id}`)?.status ?? 'not_checked_in') === statusFilter)
    const cmp = { last: (a: typeof list[0], b: typeof list[0]) => a.last_name.localeCompare(b.last_name) || a.first_name.localeCompare(b.first_name),
      first: (a: typeof list[0], b: typeof list[0]) => (a.preferred_name || a.first_name).localeCompare(b.preferred_name || b.first_name),
      code: (a: typeof list[0], b: typeof list[0]) => a.student_code.localeCompare(b.student_code, undefined, { numeric: true }) }[sort]
    return [...list].sort(cmp)
  }, [data, search, sort, focus, statusFilter, recs])

  const totals = data && focus ? sessionTotals(data, focus.id) : null

  const addSession = async (date: string) => {
    const { data: id, error } = await supabase.rpc('create_attendance_session', { org: orgId, session_date: date, class: classId ?? undefined })
    if (error) return toast.error(errorMessage(error))
    if (date < from || date > to) setFrom(mondayOf(date))
    await qc.invalidateQueries({ queryKey: ['grid', orgId] })
    setFocusId(id as string)
    toast.success(`Added ${formatDay(date)}`)
  }

  const setStatus = async (sessionId: string, studentIds: string[], status: AttendanceStatus, note = '', reason = '', noteChanged = false) => {
    // Optimistic update
    const prev = qc.getQueryData<GridData>(key)
    qc.setQueryData<GridData>(key, (p) => {
      if (!p) return p
      const ids = new Set(studentIds)
      const others = p.records.filter((r) => !(r.session_id === sessionId && ids.has(r.student_id)))
      const updated = studentIds.map((sid) => {
        const old = p.records.find((r) => r.session_id === sessionId && r.student_id === sid)
        const present = status === 'present' || status === 'late'
        return { session_id: sessionId, student_id: sid, status, note: noteChanged ? note || null : old?.note ?? null,
          check_in_at: present ? old?.check_in_at ?? new Date().toISOString() : null, check_out_at: present ? old?.check_out_at ?? null : null }
      })
      return { ...p, records: [...others, ...updated] }
    })
    const { error } = await supabase.rpc('set_attendance', { session: sessionId, student_ids: studentIds, new_status: status, note, reason, update_note: noteChanged })
    if (error) { qc.setQueryData(key, prev); return toast.error(errorMessage(error)) }
    void qc.invalidateQueries({ queryKey: ['dashboard'] })
  }

  const removeSession = async () => {
    const { error } = await supabase.rpc('delete_attendance_session', { session: delSession! })
    setDelSession(null)
    if (error) return toast.error(errorMessage(error))
    toast.success('Date removed'); await qc.invalidateQueries({ queryKey: key })
  }

  const doExport = async (kind: 'csv' | 'xlsx') => {
    if (!data) return
    const header: CellValue[] = ['Student ID', 'Last name', 'First name', ...(showClassColumn ? ['Classes'] : []), ...sessions.map((s) => s.date)]
    const rows: CellValue[][] = students.map((st) => [st.student_code, st.last_name, st.preferred_name || st.first_name, ...(showClassColumn ? [st.classes.join('; ')] : []),
      ...sessions.map((s) => STATUS_META[recs.get(`${s.id}:${st.id}`)?.status ?? 'not_checked_in'].label)])
    const sums: CellValue[][] = (['present', 'late', 'absent', 'not_checked_in'] as const).map((k) => ['', `Total ${STATUS_META[k].label.toLowerCase()}`, '', ...(showClassColumn ? [''] : []), ...sessions.map((s) => sessionTotals(data, s.id)[k])])
    const table = [header, ...rows, [], ...sums]
    const name = `attendance-${className.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${from}-to-${to}`
    if (kind === 'csv') exportCsv(table, `${name}.csv`)
    else await exportXlsx(table, `${name}.xlsx`, className, [12, 16, 16, ...(showClassColumn ? [24] : []), ...sessions.map(() => 12)])
  }

  // Virtualized rows
  const scroller = useRef<HTMLDivElement>(null)
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual returns a mutable instance by design
  const virt = useVirtualizer({ count: students.length, getScrollElement: () => scroller.current, estimateSize: () => 36, overscan: 12 })
  const fixedCols = showClassColumn ? '28px minmax(180px,1.4fr) 90px minmax(120px,1fr)' : '28px minmax(180px,1.4fr) 90px'
  const extraOverall = !!showClassColumn && !!focus
  const cols = `${fixedCols} ${extraOverall ? '72px 72px ' : ''}${sessions.map(() => '76px').join(' ')}`
  const allSel = students.length > 0 && students.every((s) => selected.has(s.id))

  return (
    <div className="flex flex-col gap-3">
      {focus && totals && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <StatTile label={`Roster · ${formatDay(focus.date)}`} value={data!.students.length} />
          <StatTile label="Present" tone="present" value={totals.present} />
          <StatTile label="Late" tone="late" value={totals.late} />
          <StatTile label="Absent" tone="absent" value={totals.absent} />
          <StatTile label="Not checked in" tone="pending" value={totals.not_checked_in} />
          <StatTile label="Checked out" value={totals.checked_out} />
        </div>
      )}
      <Panel className="min-w-0">
        <Toolbar>
          <div className="flex items-center gap-1">
            <IconButton label="Previous range" icon={<ChevronLeft className="size-4" />} onClick={() => setFrom(addDays(from, -range))} />
            <Button size="md" onClick={() => setFrom(mondayOf(today))}>Today</Button>
            <IconButton label="Next range" icon={<ChevronRight className="size-4" />} onClick={() => setFrom(addDays(from, range))} />
            <span className="ml-1 text-sm font-medium whitespace-nowrap text-ink-2 tabular">{formatDay(from, { month: 'short', day: 'numeric' })} – {formatDay(to, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
          </div>
          <div className="w-28"><Select aria-label="Range" value={range} onChange={(e) => setRange(Number(e.target.value) as Range)}><option value={7}>1 week</option><option value={14}>2 weeks</option><option value={31}>31 days</option></Select></div>
          <div className="w-full sm:w-52"><Input leading={<Search className="size-4" />} placeholder="Search students" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search students" /></div>
          <div className="w-40"><Select aria-label="Filter by status on focused date" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as AttendanceStatus | 'all')} disabled={!focus}>
            <option value="all">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{STATUS_META[s].label}</option>)}
          </Select></div>
          <Menu>
            <MenuTrigger asChild><IconButton label="Sort" icon={<ArrowDownAZ className="size-4" />} /></MenuTrigger>
            <MenuContent><MenuLabel>Sort by</MenuLabel>
              {([['last', 'Last name'], ['first', 'First name'], ['code', 'Student ID']] as const).map(([k, l]) => <MenuItem key={k} onSelect={() => setSort(k)}>{sort === k ? '✓ ' : ''}{l}</MenuItem>)}
            </MenuContent>
          </Menu>
          <div className="ml-auto flex items-center gap-2">
            {canEdit && (
              <div className="flex items-center gap-1">
                <Input type="date" aria-label="Attendance date" className="w-38" value={newDate} onChange={(e) => setNewDate(e.target.value)} />
                <Button icon={<CalendarPlus className="size-4" />} disabled={!newDate} onClick={() => void addSession(newDate)}>Add date</Button>
              </div>
            )}
            <Menu>
              <MenuTrigger asChild><Button icon={<Download className="size-4" />} disabled={!sessions.length}>Export <ChevronDown className="size-3.5" /></Button></MenuTrigger>
              <MenuContent><MenuItem onSelect={() => void doExport('xlsx')}>Excel (.xlsx)</MenuItem><MenuItem onSelect={() => void doExport('csv')}>CSV</MenuItem></MenuContent>
            </Menu>
          </div>
        </Toolbar>
        {selected.size > 0 && focus && canEdit && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-accent-soft/60 px-3 py-1.5 text-sm">
            <span className="font-medium text-accent-ink">{selected.size} selected — set {formatDay(focus.date)} to</span>
            {STATUSES.map((s) => <Button key={s} size="sm" onClick={() => { void setStatus(focus.id, [...selected], s); setSelected(new Set()) }}><span className={cn('size-2 rounded-full', STATUS_META[s].dot)} />{STATUS_META[s].label}</Button>)}
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
          </div>
        )}
        {grid.isLoading ? <div className="flex justify-center p-10"><Spinner /></div> : grid.error ? <Alert tone="danger" className="m-3">{errorMessage(grid.error)}</Alert> : !data!.students.length ? (
          <EmptyState title="No students on this roster" description={classId ? 'Add students to this class under Class Rosters.' : 'Add or import members first.'} />
        ) : !sessions.length ? (
          <EmptyState icon={<CalendarPlus className="size-5" />} title="No attendance dates in this range"
            description="Dates are added automatically when students check in, or add one now to take attendance manually."
            action={canEdit && <Button variant="primary" onClick={() => void addSession(today)}>Add today ({formatDay(today)})</Button>} />
        ) : (
          <div ref={scroller} className="max-h-[calc(100dvh-300px)] min-h-64 overflow-auto" role="grid" aria-label={`${className} attendance`} aria-rowcount={students.length + 1}>
            <div style={{ gridTemplateColumns: cols, minWidth: 'max-content' }} className="sticky top-0 z-20 grid h-14 border-b border-line bg-subtle text-xs font-medium text-muted" role="row">
              <div className="sticky left-0 z-10 flex items-center justify-center bg-subtle">{canEdit && <TriCheckbox label="Select all" checked={allSel} indeterminate={!allSel && selected.size > 0} onChange={(v) => setSelected(v ? new Set(students.map((s) => s.id)) : new Set())} />}</div>
              <div className="sticky left-7 z-10 flex items-center bg-subtle px-2 uppercase">Student <span className="ml-1 normal-case text-faint">({students.length})</span></div>
              <div className="flex items-center px-2 uppercase">ID</div>
              {showClassColumn && <div className="flex items-center px-2 uppercase">Classes</div>}
              {extraOverall && <><div className="flex items-center justify-center px-1 uppercase">In</div><div className="flex items-center justify-center px-1 uppercase">Out</div></>}
              {sessions.map((s) => {
                const t = sessionTotals(data!, s.id)
                return (
                  <div key={s.id} className={cn('group relative flex flex-col items-center justify-center border-l border-line', focus?.id === s.id && 'bg-accent-soft text-accent-ink')}>
                    <button className="flex flex-col items-center leading-tight" onClick={() => setFocusId(s.id)} title="Show totals for this date">
                      <span className="font-semibold text-ink-2">{formatDay(s.date, { weekday: 'short' })}</span>
                      <span className="tabular">{formatDay(s.date, { month: 'numeric', day: 'numeric' })}</span>
                      <span className="mt-0.5 text-[10px] tabular"><span className="text-present-ink">{t.present}</span>·<span className="text-late-ink">{t.late}</span>·<span className="text-absent-ink">{t.absent}</span></span>
                    </button>
                    {isAdmin && (
                      <Menu>
                        <MenuTrigger asChild><button aria-label={`Options for ${s.date}`} className="absolute top-0.5 right-0.5 hidden rounded p-0.5 hover:bg-line group-hover:block"><MoreHorizontal className="size-3" /></button></MenuTrigger>
                        <MenuContent>
                          {STATUSES.slice(0, 3).map((st) => <MenuItem key={st} onSelect={() => void setStatus(s.id, students.filter((x) => !recs.get(`${s.id}:${x.id}`) || recs.get(`${s.id}:${x.id}`)!.status === 'not_checked_in').map((x) => x.id), st)}>Mark everyone not checked in as {STATUS_META[st].label}</MenuItem>)}
                          <MenuSeparator /><MenuItem danger icon={<Trash2 />} onSelect={() => setDelSession(s.id)}>Remove date</MenuItem>
                        </MenuContent>
                      </Menu>
                    )}
                  </div>
                )
              })}
            </div>
            <div style={{ height: virt.getTotalSize(), minWidth: 'max-content' }} className="relative">
              {virt.getVirtualItems().map((v) => {
                const st = students[v.index]!
                const fr = focus ? recs.get(`${focus.id}:${st.id}`) : undefined
                return (
                  <div key={st.id} role="row" style={{ gridTemplateColumns: cols, transform: `translateY(${v.start}px)` }}
                    className={cn('absolute top-0 left-0 grid h-9 w-full border-b border-line text-sm', selected.has(st.id) ? 'bg-accent-soft/50' : 'bg-surface hover:bg-subtle/60')}>
                    <div className="sticky left-0 z-10 flex items-center justify-center bg-inherit">{canEdit && <TriCheckbox label={`Select ${st.first_name}`} checked={selected.has(st.id)} onChange={(c) => { const n = new Set(selected); if (c) n.add(st.id); else n.delete(st.id); setSelected(n) }} />}</div>
                    <div className="sticky left-7 z-10 flex min-w-0 items-center bg-inherit px-2"><span className="truncate font-medium text-ink">{st.last_name}, {st.preferred_name || st.first_name}</span></div>
                    <div className="flex items-center px-2 font-mono text-xs text-muted">{st.student_code}</div>
                    {showClassColumn && <div className="flex min-w-0 items-center px-2 text-xs text-muted"><span className="truncate">{st.classes.join(', ') || '—'}</span></div>}
                    {extraOverall && <>
                      <div className="flex items-center justify-center text-xs text-ink-2 tabular">{formatTime(fr?.check_in_at, tz)}</div>
                      <div className="flex items-center justify-center text-xs text-ink-2 tabular">{formatTime(fr?.check_out_at, tz)}</div>
                    </>}
                    {sessions.map((s) => {
                      const r = recs.get(`${s.id}:${st.id}`)
                      const status = r?.status ?? 'not_checked_in'
                      return (
                        <div key={s.id} role="gridcell" className={cn('flex items-center justify-center border-l border-line px-1', focus?.id === s.id && 'bg-accent-soft/30')}>
                          <StatusPopover record={r} tz={tz} disabled={!canEdit} title={`${st.first_name} ${st.last_name} · ${formatDay(s.date)}`}
                            onSave={(v) => void setStatus(s.id, [st.id], v.status, v.note, v.reason, v.noteChanged)}>
                            <button aria-label={`${st.first_name} ${st.last_name}, ${s.date}: ${STATUS_META[status].label}`}
                              className={cn('relative flex h-6 w-full items-center justify-center rounded text-xs font-semibold', STATUS_META[status].cell, canEdit && 'hover:ring-2 hover:ring-accent/40')}>
                              {STATUS_META[status].short}
                              {r?.note && <StickyNote className="absolute top-0.5 right-0.5 size-2.5 opacity-70" aria-label="Has note" />}
                            </button>
                          </StatusPopover>
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3 border-t border-line px-3 py-2 text-xs text-muted">
          {STATUSES.map((s) => <span key={s} className="flex items-center gap-1"><span className={cn('inline-flex size-4 items-center justify-center rounded text-[10px] font-semibold', STATUS_META[s].cell)}>{STATUS_META[s].short}</span>{STATUS_META[s].label}</span>)}
          <span className="ml-auto">Updates live as students check in.</span>
        </div>
      </Panel>
      <ConfirmModal open={!!delSession} onOpenChange={(o) => !o && setDelSession(null)} danger title="Remove this date?" confirmLabel="Remove"
        description="Only dates with no attendance recorded can be removed." onConfirm={() => void removeSession()} />
    </div>
  )
}
