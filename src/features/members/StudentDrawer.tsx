import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, ArchiveRestore } from 'lucide-react'
import { useCurrentOrg, hasRole } from '@/app/org'
import { Alert, Badge, Button, Drawer, Field, Input, Select, Spinner, Textarea, toast } from '@/design-system'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { barcodeSvg } from '@/lib/barcode'
import { STATUS_META, formatDay, formatTime } from '../attendance/status'
import { useClasses, type Student } from './api'

const opt = (max: number) => z.string().trim().max(max)
const optEmail = z.union([z.literal(''), z.email('Enter a valid email')])
const schema = z.object({
  first_name: z.string().trim().min(1, 'Required').max(80),
  last_name: z.string().trim().min(1, 'Required').max(80),
  preferred_name: opt(80),
  student_code: z.string().trim().max(32).regex(/^[A-Za-z0-9._-]*$/, 'Letters, numbers, . _ - only'),
  barcode_value: z.string().trim().max(64).regex(/^[ -~]*$/, 'Plain characters only'),
  grade: opt(20),
  email: optEmail,
  guardian_name: opt(120),
  guardian_email: optEmail,
  guardian_phone: opt(32),
  notes: opt(2000),
  status: z.enum(['active', 'inactive', 'archived']),
})
type Values = z.infer<typeof schema>

const empty: Values = { first_name: '', last_name: '', preferred_name: '', student_code: '', barcode_value: '', grade: '', email: '', guardian_name: '', guardian_email: '', guardian_phone: '', notes: '', status: 'active' }

export function StudentDrawer({ studentId, open, onClose }: { studentId: string | null; open: boolean; onClose: () => void }) {
  const me = useCurrentOrg()
  const orgId = me.organization.id
  const canEdit = hasRole(me, 'staff')
  const qc = useQueryClient()
  const classes = useClasses(orgId)
  const [tab, setTab] = useState<'details' | 'attendance'>('details')
  const [selectedClasses, setSelectedClasses] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)

  const student = useQuery({
    queryKey: ['student', studentId],
    enabled: !!studentId && open,
    queryFn: async () => {
      const { data, error } = await supabase.from('students').select('*, class_enrollments(class_id)').eq('id', studentId!).single()
      if (error) throw error
      return data as Student & { class_enrollments: { class_id: string }[] }
    },
  })

  const { register, handleSubmit, reset, formState: { errors, isSubmitting, isDirty } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: empty })
  const [classesDirty, setClassesDirty] = useState(false)

  // Reset local state when the drawer opens for a different student (adjusted during render, not in an effect).
  const [loadedFor, setLoadedFor] = useState<{ open: boolean; id: string | null; data: unknown } | null>(null)
  if (open && (loadedFor?.open !== open || loadedFor.id !== studentId || loadedFor.data !== student.data)) {
    const switched = loadedFor?.id !== studentId || !loadedFor.open
    setLoadedFor({ open, id: studentId, data: student.data })
    if (switched) { setTab('details'); setError(null); setClassesDirty(false) }
    if (!studentId) setSelectedClasses(new Set())
    else if (student.data) setSelectedClasses(new Set(student.data.class_enrollments.map((e) => e.class_id)))
  } else if (!open && loadedFor?.open) setLoadedFor({ open: false, id: null, data: null })

  useEffect(() => {
    if (!open) return
    if (!studentId) { reset(empty); return }
    const s = student.data
    if (s) reset({ ...empty, ...Object.fromEntries(Object.entries(s).filter(([k]) => k in empty).map(([k, v]) => [k, v ?? ''])) } as Values)
  }, [open, studentId, student.data, reset])

  const onSubmit = handleSubmit(async (v) => {
    setError(null)
    const payload = {
      ...v,
      preferred_name: v.preferred_name || null, grade: v.grade || null, email: v.email || null, guardian_name: v.guardian_name || null,
      guardian_email: v.guardian_email || null, guardian_phone: v.guardian_phone || null, notes: v.notes || null,
      student_code: v.student_code, barcode_value: v.barcode_value,
    }
    let id = studentId
    if (id) {
      const { error } = await supabase.from('students').update(payload).eq('id', id)
      if (error) return setError(duplicateMessage(error))
    } else {
      const { data, error } = await supabase.from('students').insert({ ...payload, organization_id: orgId }).select('id').single()
      if (error) return setError(duplicateMessage(error))
      id = data.id
    }
    // Sync class enrollments
    const before = new Set(student.data?.class_enrollments.map((e) => e.class_id) ?? [])
    const add = [...selectedClasses].filter((c) => !before.has(c))
    const remove = [...before].filter((c) => !selectedClasses.has(c))
    if (add.length) {
      const { error } = await supabase.from('class_enrollments').insert(add.map((class_id) => ({ organization_id: orgId, class_id, student_id: id! })))
      if (error) return setError(errorMessage(error))
    }
    if (remove.length) {
      const { error } = await supabase.from('class_enrollments').delete().eq('student_id', id!).in('class_id', remove)
      if (error) return setError(errorMessage(error))
    }
    await Promise.all(['students', 'student', 'class-counts', 'grades', 'class-roster'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
    toast.success(studentId ? 'Student updated' : 'Student added')
    onClose()
  })

  const setStatus = async (status: 'active' | 'archived') => {
    const { error } = await supabase.from('students').update({ status }).eq('id', studentId!)
    if (error) return toast.error(errorMessage(error))
    await Promise.all(['students', 'student'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
    toast.success(status === 'archived' ? 'Student archived' : 'Student restored')
  }

  const s = student.data
  const title = studentId ? (s ? `${s.first_name} ${s.last_name}` : 'Student') : 'Add student'
  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()} title={title}
      description={s ? <span className="flex items-center gap-2">ID {s.student_code} <Badge tone={s.status === 'active' ? 'success' : 'neutral'}>{s.status}</Badge></span> : undefined}
      footer={tab === 'details' && canEdit ? <>
        {s && (s.status === 'archived'
          ? <Button icon={<ArchiveRestore className="size-4" />} className="mr-auto" onClick={() => setStatus('active')}>Restore</Button>
          : <Button variant="danger-ghost" icon={<Archive className="size-4" />} className="mr-auto" onClick={() => setStatus('archived')}>Archive</Button>)}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={isSubmitting} disabled={!!studentId && !isDirty && !classesDirty} onClick={onSubmit}>{studentId ? 'Save' : 'Add student'}</Button>
      </> : undefined}
    >
      {studentId && student.isLoading ? <div className="flex justify-center p-8"><Spinner /></div> : (
        <>
          {studentId && (
            <div className="mb-4 inline-flex h-8 rounded-control bg-subtle p-0.5" role="tablist">
              {(['details', 'attendance'] as const).map((t) => (
                <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                  className={`h-7 rounded-[5px] px-3 text-sm font-medium capitalize ${tab === t ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`}>{t}</button>
              ))}
            </div>
          )}
          {tab === 'attendance' && studentId ? <StudentAttendance studentId={studentId} tz={me.organization.timezone} /> : (
            <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
              {error && <Alert tone="danger">{error}</Alert>}
              <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-2">
                <Field label="First name" required error={errors.first_name?.message}><Input autoFocus={!studentId} {...register('first_name')} /></Field>
                <Field label="Last name" required error={errors.last_name?.message}><Input {...register('last_name')} /></Field>
                <Field label="Preferred name" error={errors.preferred_name?.message}><Input {...register('preferred_name')} /></Field>
                <Field label="Grade" error={errors.grade?.message}><Input {...register('grade')} /></Field>
                <Field label="Student ID" error={errors.student_code?.message} hint={studentId ? undefined : 'Leave blank to generate one.'}><Input {...register('student_code')} /></Field>
                <Field label="Barcode value" error={errors.barcode_value?.message} hint="Defaults to the student ID."><Input {...register('barcode_value')} /></Field>
                <Field label="Email" error={errors.email?.message} className="sm:col-span-2"><Input type="email" {...register('email')} /></Field>
                <Field label="Status"><Select {...register('status')}><option value="active">Active</option><option value="inactive">Inactive</option><option value="archived">Archived</option></Select></Field>
              </fieldset>
              <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-2">
                <legend className="mb-2 text-xs font-semibold tracking-wider text-faint uppercase">Family / parent</legend>
                <Field label="Parent or guardian name" className="sm:col-span-2"><Input {...register('guardian_name')} /></Field>
                <Field label="Parent email" error={errors.guardian_email?.message}><Input type="email" {...register('guardian_email')} /></Field>
                <Field label="Parent phone"><Input type="tel" {...register('guardian_phone')} /></Field>
              </fieldset>
              <div>
                <p className="mb-2 text-xs font-semibold tracking-wider text-faint uppercase">Classes</p>
                {!classes.data?.length ? <p className="text-sm text-muted">No classes yet. Create them under Class Rosters.</p> : (
                  <div className="flex flex-wrap gap-1.5">
                    {classes.data.map((c) => {
                      const on = selectedClasses.has(c.id)
                      return (
                        <button type="button" key={c.id} disabled={!canEdit} aria-pressed={on}
                          onClick={() => { const n = new Set(selectedClasses); if (on) n.delete(c.id); else n.add(c.id); setSelectedClasses(n); setClassesDirty(true) }}
                          className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-sm transition-colors ${on ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line text-ink-2 hover:bg-subtle'}`}>
                          <span className="size-2 rounded-full" style={{ background: c.color }} />{c.name}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
              <Field label="Notes"><Textarea rows={2} disabled={!canEdit} {...register('notes')} /></Field>
              {s && <BarcodePreview value={s.barcode_value} />}
            </form>
          )}
        </>
      )}
    </Drawer>
  )
}

function duplicateMessage(err: { code?: string; message: string }) {
  if (err.code === '23505') return /barcode/.test(err.message) ? 'Another student already uses this barcode value.' : 'Another student already uses this student ID.'
  return errorMessage(err)
}

export function BarcodePreview({ value }: { value: string }) {
  const [svg, setSvg] = useState<string | null>(null)
  const [err, setErr] = useState(false)
  useEffect(() => { let on = true; barcodeSvg(value).then((s) => on && setSvg(s)).catch(() => on && setErr(true)); return () => { on = false } }, [value])
  return (
    <div>
      <p className="mb-2 text-xs font-semibold tracking-wider text-faint uppercase">Barcode</p>
      <div className="flex h-20 items-center justify-center rounded-panel border border-line bg-white p-2">
        {err ? <span className="text-sm text-danger">Cannot render this barcode value.</span> : svg ? <div className="h-full [&>svg]:h-full [&>svg]:w-auto" dangerouslySetInnerHTML={{ __html: svg }} /> : <Spinner />}
      </div>
    </div>
  )
}

function StudentAttendance({ studentId, tz }: { studentId: string; tz: string }) {
  const q = useQuery({
    queryKey: ['student-attendance', studentId],
    queryFn: async () => {
      const { data, error } = await supabase.from('attendance_records')
        .select('id, status, check_in_at, check_out_at, note, attendance_sessions!inner(session_date, class_id, classes(name))')
        .eq('student_id', studentId).order('session_date', { referencedTable: 'attendance_sessions', ascending: false }).limit(200)
      if (error) throw error
      return (data as unknown as { id: string; status: keyof typeof STATUS_META; check_in_at: string | null; check_out_at: string | null; note: string | null; attendance_sessions: { session_date: string; class_id: string | null; classes: { name: string } | null } }[])
        .sort((a, b) => b.attendance_sessions.session_date.localeCompare(a.attendance_sessions.session_date))
    },
  })
  if (q.isLoading) return <div className="flex justify-center p-8"><Spinner /></div>
  if (q.error) return <Alert tone="danger">{errorMessage(q.error)}</Alert>
  const rows = q.data ?? []
  const counts = rows.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {} as Record<string, number>)
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-2 text-center">
        {(['present', 'late', 'absent'] as const).map((s) => (
          <div key={s} className={`rounded-panel px-2 py-2 ${STATUS_META[s].cell}`}><p className="text-lg font-semibold tabular">{counts[s] ?? 0}</p><p className="text-xs">{STATUS_META[s].label}</p></div>
        ))}
      </div>
      {!rows.length ? <p className="text-sm text-muted">No attendance recorded yet.</p> : (
        <ul className="divide-y divide-line rounded-panel border border-line text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-3 py-2">
              <span className="w-28 shrink-0 tabular text-ink-2">{formatDay(r.attendance_sessions.session_date, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
              <span className="min-w-0 flex-1 truncate text-muted">{r.attendance_sessions.classes?.name ?? 'Overall'}</span>
              <span className="hidden text-xs text-muted tabular sm:block">{formatTime(r.check_in_at, tz)}{r.check_out_at && ` – ${formatTime(r.check_out_at, tz)}`}</span>
              <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${STATUS_META[r.status].cell}`}>{STATUS_META[r.status].label}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
