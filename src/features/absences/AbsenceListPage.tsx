import { useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Download, Inbox, Plus, Search, X } from 'lucide-react'
import { hasRole, useCurrentOrg } from '@/app/org'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { exportCsv } from '@/lib/files'
import { Alert, Badge, Button, DescriptionList, Drawer, EmptyState, Field, IconButton, Input, Modal, PageHeader, Pagination, Panel, SegmentedTabs, Select, Spinner, Table, TBody, Td, Textarea, Th, THead, Toolbar, Tr, toast, useDebounced } from '@/design-system'
import { useClasses } from '../members/api'
import { addDays, formatDay, todayIn } from '../attendance/status'
import type { AbsenceRow } from './types'

const PAGE = 50
type StatusFilter = 'pending' | 'approved' | 'rejected' | 'all'
const tone = { pending: 'warning', approved: 'success', rejected: 'neutral' } as const
const range = (a: AbsenceRow) => (a.start_date === a.end_date ? formatDay(a.start_date) : `${formatDay(a.start_date, { month: 'short', day: 'numeric' })} – ${formatDay(a.end_date)}`)
const days = (a: AbsenceRow) => Math.round((Date.parse(a.end_date) - Date.parse(a.start_date)) / 86400000) + 1

/** mode "submissions" = review inbox; mode "log" = approved absences by date. */
export function AbsenceListPage({ mode }: { mode: 'submissions' | 'log' }) {
  const me = useCurrentOrg()
  const org = me.organization
  const canEdit = hasRole(me, 'staff')
  const qc = useQueryClient()
  const today = todayIn(org.timezone)
  const classes = useClasses(org.id)
  const [status, setStatus] = useState<StatusFilter>(mode === 'log' ? 'approved' : 'pending')
  const [search, setSearch] = useState('')
  const [from, setFrom] = useState(mode === 'log' ? addDays(today, -30) : '')
  const [to, setTo] = useState(mode === 'log' ? addDays(today, 30) : '')
  const [cls, setCls] = useState('')
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<AbsenceRow | null>(null)
  const [recording, setRecording] = useState(false)
  const debounced = useDebounced(search)
  const args = { org: org.id, status_filter: status === 'all' ? undefined : status, from_date: from || undefined, to_date: to || undefined, search: debounced || undefined, class: cls || undefined }
  const q = useQuery({
    queryKey: ['absences', args, page],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('list_absences', { ...args, page_size: PAGE, page })
      if (error) throw error
      return data as unknown as { total: number; counts: Partial<Record<StatusFilter, number>> | null; rows: AbsenceRow[] }
    },
  })
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['absences'] }); void qc.invalidateQueries({ queryKey: ['grid'] }); void qc.invalidateQueries({ queryKey: ['dashboard'] }) }
  const reset = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setPage(0) }

  const review = async (a: AbsenceRow, next: 'approved' | 'rejected', note?: string) => {
    const { data, error } = await supabase.rpc('review_absence', { submission: a.id, new_status: next, note })
    if (error) { toast.error(errorMessage(error)); return }
    const n = (data as { records_changed?: number }).records_changed ?? 0
    toast.success(next === 'approved' ? `Approved — ${n} attendance record${n === 1 ? '' : 's'} marked absent` : `Rejected${n < 0 ? ` — ${-n} absence mark${n === -1 ? '' : 's'} removed` : ''}`)
    setOpen(null); refresh()
  }

  const exportAll = async () => {
    const rows: AbsenceRow[] = []
    for (let p = 0; ; p++) {
      const { data, error } = await supabase.rpc('list_absences', { ...args, page_size: 500, page: p })
      if (error) return toast.error(errorMessage(error))
      const d = data as unknown as { total: number; rows: AbsenceRow[] }
      rows.push(...d.rows)
      if (rows.length >= d.total || !d.rows.length) break
    }
    const qs = [...new Set(rows.flatMap((r) => r.answers.map((a) => a.label)))]
    exportCsv([
      ['Student', 'Student ID', 'Grade', 'First day', 'Last day', 'Days', 'Reason', 'Details', 'Status', 'Submitted by', 'Relationship', 'Email', 'Phone', 'Received', 'Reviewed by', 'Review note', ...qs],
      ...rows.map((r) => [r.student_name, r.student_code, r.grade ?? '', r.start_date, r.end_date, days(r), r.reason ?? '', r.details ?? '', r.status, r.submitter_name,
        r.submitter_relationship ?? '', r.submitter_email ?? '', r.submitter_phone ?? '', new Date(r.created_at).toLocaleString(undefined, { timeZone: org.timezone }),
        r.reviewer ?? '', r.review_note ?? '', ...qs.map((l) => { const a = r.answers.find((x) => x.label === l); return a ? (typeof a.value === 'boolean' ? (a.value ? 'Yes' : 'No') : a.value) : '' })]),
    ], `absences-${mode}-${today}.csv`)
  }

  const counts = q.data?.counts ?? {}
  return (
    <>
      <PageHeader title={mode === 'log' ? 'Absence log' : 'Absence submissions'}
        description={mode === 'log' ? 'Approved absences by date — from the public form and recorded by staff.' : 'Review absences reported through your form. Approving marks the student absent; rejecting removes those marks.'}
        actions={canEdit && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setRecording(true)}>Record absence</Button>} />
      <Panel>
        <Toolbar>
          {mode === 'submissions' && (
            <SegmentedTabs value={status} onChange={reset(setStatus)} items={[
              { value: 'pending', label: 'Pending', count: counts.pending ?? 0 }, { value: 'approved', label: 'Approved', count: counts.approved ?? 0 },
              { value: 'rejected', label: 'Rejected', count: counts.rejected ?? 0 }, { value: 'all', label: 'All' }]} />
          )}
          <Input aria-label="Search absences" placeholder="Search student, reason, submitter" value={search} onChange={(e) => reset(setSearch)(e.target.value)} leading={<Search className="size-3.5" />} className="w-60" />
          <Input type="date" aria-label="From" value={from} onChange={(e) => reset(setFrom)(e.target.value)} className="w-36" />
          <span className="text-muted">–</span>
          <Input type="date" aria-label="To" value={to} min={from || undefined} onChange={(e) => reset(setTo)(e.target.value)} className="w-36" />
          <Select aria-label="Class" value={cls} onChange={(e) => reset(setCls)(e.target.value)} className="w-40">
            <option value="">All classes</option>{classes.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Button className="ml-auto" icon={<Download className="size-3.5" />} disabled={!q.data?.total} onClick={() => void exportAll()}>Export CSV</Button>
        </Toolbar>
        {q.error && <Alert tone="danger" className="m-3">{errorMessage(q.error)}</Alert>}
        {!q.data ? <div className="flex justify-center p-10"><Spinner className="size-5" /></div>
          : q.data.rows.length === 0 ? <EmptyState icon={<Inbox className="size-6" />} title={status === 'pending' && mode === 'submissions' ? 'Nothing to review' : 'No absences found'} description="Try other filters or a wider date range." />
          : (
            <div className={cn('overflow-x-auto', q.isFetching && 'opacity-70')}>
              <Table>
                <THead><Tr><Th>Student</Th><Th>Dates</Th><Th>Reason</Th><Th>Reported by</Th><Th>Received</Th><Th>Status</Th>{canEdit && mode === 'submissions' && <Th className="w-20" />}</Tr></THead>
                <TBody>
                  {q.data.rows.map((a) => (
                    <Tr key={a.id} interactive onClick={() => setOpen(a)}>
                      <Td><div className="font-medium">{a.student_name}</div><div className="text-xs text-muted">{a.student_code}{a.grade && ` · Grade ${a.grade}`}</div></Td>
                      <Td className="whitespace-nowrap"><div>{range(a)}</div>{days(a) > 1 && <div className="text-xs text-muted">{days(a)} days</div>}</Td>
                      <Td className="max-w-56"><div className="truncate">{a.reason ?? '—'}</div>{a.details && <div className="truncate text-xs text-muted">{a.details}</div>}</Td>
                      <Td><div className="truncate">{a.submitter_name}</div><div className="text-xs text-muted">{a.source === 'staff' ? 'Staff' : a.submitter_relationship ?? 'Form'}</div></Td>
                      <Td className="whitespace-nowrap text-xs text-muted">{new Date(a.created_at).toLocaleString(undefined, { timeZone: org.timezone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</Td>
                      <Td><Badge tone={tone[a.status]}>{a.status[0]!.toUpperCase() + a.status.slice(1)}</Badge></Td>
                      {canEdit && mode === 'submissions' && (
                        <Td onClick={(e) => e.stopPropagation()}>
                          <div className="flex gap-0.5">
                            {a.status !== 'approved' && <IconButton size="sm" label={`Approve ${a.student_name}`} icon={<Check className="size-4 text-present-ink" />} onClick={() => void review(a, 'approved')} />}
                            {a.status !== 'rejected' && <IconButton size="sm" label={`Reject ${a.student_name}`} icon={<X className="size-4 text-absent-ink" />} onClick={() => void review(a, 'rejected')} />}
                          </div>
                        </Td>
                      )}
                    </Tr>
                  ))}
                </TBody>
              </Table>
              <Pagination page={page} pageSize={PAGE} total={q.data.total} onPage={setPage} />
            </div>
          )}
      </Panel>
      <AbsenceDrawer absence={open} canEdit={canEdit} tz={org.timezone} onClose={() => setOpen(null)} onReview={review} onSaved={() => { setOpen(null); refresh() }} />
      {recording && <RecordAbsenceModal orgId={org.id} today={today} onClose={() => setRecording(false)} onSaved={() => { setRecording(false); refresh() }} />}
    </>
  )
}

function AbsenceDrawer({ absence: a, canEdit, tz, onClose, onReview, onSaved }: {
  absence: AbsenceRow | null; canEdit: boolean; tz: string; onClose: () => void
  onReview: (a: AbsenceRow, s: 'approved' | 'rejected', note?: string) => Promise<void>; onSaved: () => void
}) {
  const [note, setNote] = useState('')
  const [edit, setEdit] = useState<{ start: string; end: string; reason: string; details: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [lastId, setLastId] = useState<string | null>(null)
  if ((a?.id ?? null) !== lastId) { setLastId(a?.id ?? null); setNote(''); setEdit(null) }
  if (!a) return null
  const saveEdit = async () => {
    if (!edit) return
    setBusy(true)
    const { error } = await supabase.rpc('update_absence', { submission: a.id, new_start: edit.start, new_end: edit.end, new_reason: edit.reason, new_details: edit.details })
    setBusy(false)
    if (error) return toast.error(errorMessage(error))
    toast.success('Absence updated'); onSaved()
  }
  const act = async (s: 'approved' | 'rejected') => { setBusy(true); await onReview(a, s, note || undefined); setBusy(false) }
  return (
    <Drawer open onOpenChange={(o) => !o && onClose()} title={a.student_name} description={<span className="flex items-center gap-2">{range(a)} <Badge tone={tone[a.status]}>{a.status}</Badge></span>}
      footer={canEdit && (edit ? <>
        <Button onClick={() => setEdit(null)}>Cancel</Button>
        <Button variant="primary" loading={busy} disabled={!edit.start || edit.end < edit.start} onClick={() => void saveEdit()}>Save changes</Button>
      </> : <>
        <Button className="mr-auto" onClick={() => setEdit({ start: a.start_date, end: a.end_date, reason: a.reason ?? '', details: a.details ?? '' })}>Edit</Button>
        {a.status !== 'rejected' && <Button variant="danger-ghost" loading={busy} onClick={() => void act('rejected')}>Reject</Button>}
        {a.status !== 'approved' && <Button variant="primary" loading={busy} onClick={() => void act('approved')}>Approve</Button>}
      </>)}>
      {edit ? (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2">
            <Field label="First day"><Input type="date" value={edit.start} onChange={(e) => setEdit({ ...edit, start: e.target.value, end: edit.end < e.target.value ? e.target.value : edit.end })} /></Field>
            <Field label="Last day"><Input type="date" value={edit.end} min={edit.start} onChange={(e) => setEdit({ ...edit, end: e.target.value })} /></Field>
          </div>
          <Field label="Reason"><Input value={edit.reason} maxLength={200} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} /></Field>
          <Field label="Details"><Textarea rows={3} maxLength={2000} value={edit.details} onChange={(e) => setEdit({ ...edit, details: e.target.value })} /></Field>
          {a.status === 'approved' && <Alert tone="info">Attendance marks move to the new dates when you save.</Alert>}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <DescriptionList items={[
            { label: 'Student ID', value: a.student_code },
            { label: 'Dates', value: `${range(a)} (${days(a)} day${days(a) === 1 ? '' : 's'})` },
            { label: 'Reason', value: a.reason ?? '—' },
            { label: 'Details', value: a.details ? <span className="whitespace-pre-line">{a.details}</span> : '—' },
            ...a.answers.map((x) => ({ label: x.label, value: typeof x.value === 'boolean' ? (x.value ? 'Yes' : 'No') : x.value || '—' })),
            { label: 'Reported by', value: `${a.submitter_name}${a.submitter_relationship ? ` (${a.submitter_relationship})` : ''}` },
            { label: 'Email', value: a.submitter_email ? <a className="text-accent hover:underline" href={`mailto:${a.submitter_email}`}>{a.submitter_email}</a> : '—' },
            { label: 'Phone', value: a.submitter_phone ? <a className="text-accent hover:underline" href={`tel:${a.submitter_phone}`}>{a.submitter_phone}</a> : '—' },
            { label: 'Received', value: new Date(a.created_at).toLocaleString(undefined, { timeZone: tz }) },
            ...(a.reviewed_at ? [{ label: a.source === 'staff' ? 'Recorded by' : 'Reviewed by', value: `${a.reviewer ?? 'Unknown'} · ${new Date(a.reviewed_at).toLocaleString(undefined, { timeZone: tz })}` }] : []),
            ...(a.review_note ? [{ label: 'Review note', value: a.review_note }] : []),
          ]} />
          {canEdit && a.status !== 'approved' && a.status !== 'rejected' && (
            <Field label="Note for the record" hint="Optional, saved with your decision"><Textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          )}
        </div>
      )}
    </Drawer>
  )
}

function RecordAbsenceModal({ orgId, today, onClose, onSaved }: { orgId: string; today: string; onClose: () => void; onSaved: () => void }) {
  const [q, setQ] = useState('')
  const [student, setStudent] = useState<{ id: string; name: string } | null>(null)
  const [start, setStart] = useState(today)
  const [end, setEnd] = useState(today)
  const [reason, setReason] = useState('')
  const [details, setDetails] = useState('')
  const [busy, setBusy] = useState(false)
  const debounced = useDebounced(q)
  const results = useQuery({
    queryKey: ['record-absence-search', orgId, debounced],
    enabled: debounced.trim().length >= 2 && !student,
    queryFn: async () => {
      const t = debounced.replace(/[%_,()]/g, '').trim()
      const { data, error } = await supabase.from('students').select('id, first_name, preferred_name, last_name, student_code').eq('organization_id', orgId).is('deleted_at', null)
        .or(`first_name.ilike.${t}%,last_name.ilike.${t}%,preferred_name.ilike.${t}%,student_code.ilike.${t}%`).order('last_name').limit(8)
      if (error) throw error
      return data
    },
  })
  const save = async () => {
    if (!student) return
    setBusy(true)
    const { error } = await supabase.rpc('record_absence', { org: orgId, student: student.id, from_date: start, to_date: end, reason, details })
    setBusy(false)
    if (error) return toast.error(errorMessage(error))
    toast.success('Absence recorded'); onSaved()
  }
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Record an absence" description="For absences reported by phone or in person. Recorded absences are approved immediately."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!student || !start || end < start} onClick={() => void save()}>Record absence</Button></>}>
      <div className="flex flex-col gap-3">
        <Field label="Student" required>
          {student ? (
            <div className="flex h-8 items-center gap-2 rounded-control border border-line bg-subtle px-2.5 text-sm"><span className="flex-1 font-medium">{student.name}</span><button className="text-xs text-accent hover:underline" onClick={() => { setStudent(null); setQ('') }}>Change</button></div>
          ) : (
            <div className="relative">
              <Input autoFocus placeholder="Search by name or ID" value={q} onChange={(e) => setQ(e.target.value)} leading={<Search className="size-3.5" />} />
              {debounced.trim().length >= 2 && (
                <ul className="absolute z-10 mt-1 w-full rounded-control border border-line bg-surface py-1 shadow-pop">
                  {results.isLoading && <li className="px-3 py-1.5 text-sm text-muted">Searching…</li>}
                  {results.data?.length === 0 && <li className="px-3 py-1.5 text-sm text-muted">No students found</li>}
                  {results.data?.map((s) => (
                    <li key={s.id}><button className="flex w-full justify-between px-3 py-1.5 text-left text-sm hover:bg-subtle" onClick={() => setStudent({ id: s.id, name: `${s.preferred_name || s.first_name} ${s.last_name}` })}>
                      <span>{s.preferred_name || s.first_name} {s.last_name}</span><span className="font-mono text-xs text-muted">{s.student_code}</span></button></li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="First day" required><Input type="date" value={start} onChange={(e) => { setStart(e.target.value); if (end < e.target.value) setEnd(e.target.value) }} /></Field>
          <Field label="Last day" required><Input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} /></Field>
        </div>
        <Field label="Reason"><Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></Field>
        <Field label="Details"><Textarea rows={2} maxLength={2000} value={details} onChange={(e) => setDetails(e.target.value)} /></Field>
      </div>
    </Modal>
  )
}

export const AbsenceSubmissionsPage = () => <AbsenceListPage mode="submissions" />
export const AbsenceLogPage = () => <AbsenceListPage mode="log" />
