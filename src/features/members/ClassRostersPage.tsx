import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, ArchiveRestore, Copy, MoreHorizontal, Pencil, Plus, Search, Trash2, UserMinus, UserPlus, ClipboardList, Clock, MapPin, User } from 'lucide-react'
import { hasRole, useCurrentOrg } from '@/app/org'
import {
  Alert, Button, ConfirmModal, EmptyState, Field, IconButton, Input, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Modal,
  PageHeader, Panel, Spinner, Table, TBody, Td, Th, THead, Toolbar, Tr, TriCheckbox, toast, useDebounced, Checkbox,
} from '@/design-system'
import { cn } from '@/lib/cn'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { useClassCounts, useClasses, type ClassRow } from './api'
import { ClassModal, DAYS } from './ClassModal'
import { StudentDrawer } from './StudentDrawer'

const fmtTime = (t: string | null) => (t ? new Date(`2000-01-01T${t}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : null)

export function ClassRostersPage() {
  const me = useCurrentOrg()
  const orgId = me.organization.id
  const canEdit = hasRole(me, 'staff')
  const isAdmin = hasRole(me, 'admin')
  const qc = useQueryClient()
  const [showArchived, setShowArchived] = useState(false)
  const classes = useClasses(orgId, true)
  const counts = useClassCounts(orgId)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [modal, setModal] = useState<{ open: boolean; cls: ClassRow | null }>({ open: false, cls: null })
  const [dup, setDup] = useState<ClassRow | null>(null)
  const [del, setDel] = useState<ClassRow | null>(null)
  const list = (classes.data ?? []).filter((c) => showArchived || !c.archived_at)
  const selected = list.find((c) => c.id === selectedId) ?? list[0] ?? null

  const refresh = () => Promise.all(['classes', 'class-counts', 'class-roster', 'students'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
  const archive = async (c: ClassRow, on: boolean) => {
    const { error } = await supabase.from('classes').update({ archived_at: on ? new Date().toISOString() : null }).eq('id', c.id)
    if (error) return toast.error(error.code === '23505' ? 'An active class already uses this name.' : errorMessage(error))
    toast.success(on ? 'Class archived' : 'Class restored'); await refresh()
  }
  const remove = useMutation({
    mutationFn: async (c: ClassRow) => { const { error } = await supabase.from('classes').delete().eq('id', c.id); if (error) throw error },
    onSuccess: async () => { setDel(null); setSelectedId(null); toast.success('Class deleted'); await refresh() },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <>
      <PageHeader title="Class rosters" description="Classes, schedules and who is enrolled."
        actions={canEdit && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setModal({ open: true, cls: null })}>New class</Button>} />
      {classes.isLoading ? <div className="flex justify-center p-10"><Spinner /></div> : classes.error ? <Alert tone="danger">{errorMessage(classes.error)}</Alert> : !list.length && !showArchived ? (
        <Panel><EmptyState icon={<ClipboardList className="size-5" />} title="No classes yet" description="Create a class, then add students to its roster. Importing a roster with a class column also creates classes."
          action={canEdit && <Button variant="primary" onClick={() => setModal({ open: true, cls: null })}>New class</Button>} /></Panel>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
          <Panel className="h-fit">
            <div className="flex items-center justify-between border-b border-line px-3 py-2">
              <span className="text-sm font-semibold">{list.length} classes</span>
              <label className="flex items-center gap-1.5 text-xs text-muted"><input type="checkbox" className="accent-accent" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />Show archived</label>
            </div>
            <ul className="max-h-[60vh] overflow-y-auto p-1 lg:max-h-[calc(100dvh-220px)]">
              {list.map((c) => (
                <li key={c.id}>
                  <button onClick={() => setSelectedId(c.id)} className={cn('flex w-full items-center gap-2 rounded-control px-2 py-1.5 text-left text-sm', selected?.id === c.id ? 'bg-accent-soft' : 'hover:bg-subtle')}>
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: c.color }} />
                    <span className={cn('min-w-0 flex-1 truncate font-medium', c.archived_at ? 'text-muted line-through' : 'text-ink')}>{c.name}</span>
                    <span className="text-xs text-muted tabular">{counts.data?.get(c.id) ?? 0}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
          {selected && (
            <ClassDetail key={selected.id} cls={selected} orgId={orgId} canEdit={canEdit}
              actions={canEdit && (
                <Menu>
                  <MenuTrigger asChild><IconButton label="Class actions" icon={<MoreHorizontal className="size-4" />} /></MenuTrigger>
                  <MenuContent>
                    <MenuItem icon={<Pencil />} onSelect={() => setModal({ open: true, cls: selected })}>Edit class</MenuItem>
                    <MenuItem icon={<Copy />} onSelect={() => setDup(selected)}>Duplicate</MenuItem>
                    {selected.archived_at ? <MenuItem icon={<ArchiveRestore />} onSelect={() => void archive(selected, false)}>Restore</MenuItem>
                      : <MenuItem icon={<Archive />} onSelect={() => void archive(selected, true)}>Archive</MenuItem>}
                    {isAdmin && <><MenuSeparator /><MenuItem danger icon={<Trash2 />} onSelect={() => setDel(selected)}>Delete permanently</MenuItem></>}
                  </MenuContent>
                </Menu>
              )} />
          )}
        </div>
      )}
      <ClassModal open={modal.open} onOpenChange={(o) => setModal((m) => ({ ...m, open: o }))} orgId={orgId} cls={modal.cls} onSaved={(id) => { setSelectedId(id); void refresh() }} />
      <DuplicateModal cls={dup} onClose={() => setDup(null)} onDone={(id) => { setSelectedId(id); void refresh() }} />
      <ConfirmModal open={!!del} onOpenChange={(o) => !o && setDel(null)} danger title="Delete class permanently?" confirmLabel="Delete" loading={remove.isPending}
        description={`This removes ${del?.name}, its enrollments and all of its class attendance history. Archive instead to keep history.`} onConfirm={() => del && remove.mutate(del)} />
    </>
  )
}

function DuplicateModal({ cls, onClose, onDone }: { cls: ClassRow | null; onClose: () => void; onDone: (id: string) => void }) {
  const [name, setName] = useState('')
  const [withStudents, setWithStudents] = useState(true)
  const [busy, setBusy] = useState(false)
  const [prev, setPrev] = useState<ClassRow | null>(null)
  if (cls !== prev) { setPrev(cls); if (cls) setName(`${cls.name} (copy)`) }
  const go = async () => {
    setBusy(true)
    const { data, error } = await supabase.rpc('duplicate_class', { class: cls!.id, new_name: name, include_students: withStudents })
    setBusy(false)
    if (error) return toast.error(error.code === '23505' ? 'A class with this name already exists.' : errorMessage(error))
    toast.success('Class duplicated'); onDone(data as string); onClose()
  }
  return (
    <Modal open={!!cls} onOpenChange={(o) => !o && onClose()} size="sm" title="Duplicate class"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!name.trim()} onClick={go}>Duplicate</Button></>}>
      <div className="flex flex-col gap-3">
        <Field label="New class name"><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
        <Checkbox label="Copy the student roster" checked={withStudents} onChange={(e) => setWithStudents(e.target.checked)} />
      </div>
    </Modal>
  )
}

function ClassDetail({ cls, orgId, canEdit, actions }: { cls: ClassRow; orgId: string; canEdit: boolean; actions: React.ReactNode }) {
  const qc = useQueryClient()
  const [picker, setPicker] = useState(false)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [student, setStudent] = useState<string | null>(null)
  const roster = useQuery({
    queryKey: ['class-roster', cls.id],
    queryFn: async () => {
      const { data, error } = await supabase.from('class_enrollments').select('id, created_at, students!inner(id, student_code, first_name, last_name, preferred_name, grade, status, deleted_at)')
        .eq('class_id', cls.id).is('students.deleted_at', null)
      if (error) throw error
      return (data as unknown as { id: string; created_at: string; students: { id: string; student_code: string; first_name: string; last_name: string; preferred_name: string | null; grade: string | null; status: string } }[])
        .sort((a, b) => a.students.last_name.localeCompare(b.students.last_name) || a.students.first_name.localeCompare(b.students.first_name))
    },
  })
  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase()
    return (roster.data ?? []).filter((r) => !s || `${r.students.first_name} ${r.students.last_name} ${r.students.preferred_name ?? ''} ${r.students.student_code}`.toLowerCase().includes(s))
  }, [roster.data, search])

  const removeSelected = async () => {
    const { error } = await supabase.from('class_enrollments').delete().eq('class_id', cls.id).in('student_id', [...selected])
    if (error) return toast.error(errorMessage(error))
    toast.success(`Removed ${selected.size} from ${cls.name}`); setSelected(new Set())
    await Promise.all(['class-roster', 'class-counts', 'students'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
  }
  const schedule = [cls.meeting_days.length ? cls.meeting_days.map((d) => DAYS[d]).join(', ') : null, [fmtTime(cls.start_time), fmtTime(cls.end_time)].filter(Boolean).join(' – ') || null].filter(Boolean).join(' · ')

  return (
    <Panel className="min-w-0">
      <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[0.9375rem] font-semibold"><span className="size-2.5 rounded-full" style={{ background: cls.color }} />{cls.name}{cls.archived_at && <span className="text-xs font-normal text-muted">(archived)</span>}</h2>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
            {cls.teacher && <span className="flex items-center gap-1"><User className="size-3.5" />{cls.teacher}</span>}
            {cls.location && <span className="flex items-center gap-1"><MapPin className="size-3.5" />{cls.location}</span>}
            {schedule && <span className="flex items-center gap-1"><Clock className="size-3.5" />{schedule}</span>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {canEdit && <Button icon={<UserPlus className="size-4" />} onClick={() => setPicker(true)}>Add students</Button>}
          {actions}
        </div>
      </div>
      <Toolbar>
        <div className="w-full sm:w-60"><Input leading={<Search className="size-4" />} placeholder="Search roster" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search roster" /></div>
        <span className="text-sm text-muted">{roster.data?.length ?? 0} enrolled</span>
        {selected.size > 0 && canEdit && <Button size="sm" variant="danger-ghost" className="ml-auto" icon={<UserMinus className="size-3.5" />} onClick={removeSelected}>Remove {selected.size} from class</Button>}
      </Toolbar>
      {roster.isLoading ? <div className="flex justify-center p-8"><Spinner /></div> : !filtered.length ? (
        <EmptyState title={search ? 'No matches' : 'No students in this class'} description={search ? undefined : 'Add students from your member roster.'} />
      ) : (
        <Table>
          <THead><tr>
            {canEdit && <Th className="w-9"><TriCheckbox label="Select all" checked={filtered.every((r) => selected.has(r.students.id))} indeterminate={selected.size > 0 && !filtered.every((r) => selected.has(r.students.id))}
              onChange={(v) => setSelected(v ? new Set(filtered.map((r) => r.students.id)) : new Set())} /></Th>}
            <Th>Name</Th><Th>Student ID</Th><Th className="hidden sm:table-cell">Grade</Th><Th className="hidden sm:table-cell">Status</Th>
          </tr></THead>
          <TBody>
            {filtered.map((r) => (
              <Tr key={r.id} onClick={() => setStudent(r.students.id)}>
                {canEdit && <Td><TriCheckbox label={`Select ${r.students.first_name}`} checked={selected.has(r.students.id)} onChange={(v) => { const n = new Set(selected); if (v) n.add(r.students.id); else n.delete(r.students.id); setSelected(n) }} /></Td>}
                <Td className="font-medium text-ink">{r.students.last_name}, {r.students.preferred_name || r.students.first_name}</Td>
                <Td className="font-mono text-xs">{r.students.student_code}</Td>
                <Td className="hidden sm:table-cell">{r.students.grade ?? '—'}</Td>
                <Td className="hidden capitalize sm:table-cell">{r.students.status}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      <AddStudentsModal open={picker} onOpenChange={setPicker} cls={cls} orgId={orgId} enrolled={new Set(roster.data?.map((r) => r.students.id))} />
      <StudentDrawer open={!!student} studentId={student} onClose={() => setStudent(null)} />
    </Panel>
  )
}

function AddStudentsModal({ open, onOpenChange, cls, orgId, enrolled }: { open: boolean; onOpenChange: (o: boolean) => void; cls: ClassRow; orgId: string; enrolled: Set<string> }) {
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const q = useDebounced(search)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const results = useQuery({
    queryKey: ['student-picker', orgId, q],
    enabled: open,
    queryFn: async () => {
      let query = supabase.from('students').select('id, first_name, last_name, preferred_name, student_code, grade').eq('organization_id', orgId)
        .is('deleted_at', null).eq('status', 'active').order('last_name').order('first_name').limit(200)
      const s = q.replace(/[%_\\,()]/g, ' ').trim()
      if (s) query = query.or(`first_name.ilike.%${s}%,last_name.ilike.%${s}%,student_code.ilike.%${s}%`)
      const { data, error } = await query
      if (error) throw error
      return data
    },
  })
  const available = (results.data ?? []).filter((s) => !enrolled.has(s.id))
  const add = async () => {
    setBusy(true)
    const { error } = await supabase.from('class_enrollments').insert([...picked].map((student_id) => ({ organization_id: orgId, class_id: cls.id, student_id })))
    setBusy(false)
    if (error) return toast.error(errorMessage(error))
    toast.success(`Added ${picked.size} to ${cls.name}`); setPicked(new Set()); onOpenChange(false)
    await Promise.all(['class-roster', 'class-counts', 'students'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
  }
  return (
    <Modal open={open} onOpenChange={(o) => { if (!o) { setPicked(new Set()); setSearch('') } onOpenChange(o) }} title={`Add students to ${cls.name}`}
      footer={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button variant="primary" disabled={!picked.size} loading={busy} onClick={add}>Add {picked.size || ''} students</Button></>}>
      <div className="flex flex-col gap-2">
        <Input leading={<Search className="size-4" />} placeholder="Search by name or ID" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
        <div className="flex items-center justify-between text-xs text-muted">
          <span>{available.length} available{results.data?.length === 200 ? ' (refine search to see more)' : ''}</span>
          {available.length > 0 && <button className="text-accent hover:underline" onClick={() => setPicked(new Set([...picked, ...available.map((s) => s.id)]))}>Select all shown</button>}
        </div>
        <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-panel border border-line">
          {results.isLoading ? <li className="flex justify-center p-6"><Spinner /></li> : !available.length ? <li className="p-4 text-center text-sm text-muted">No students to add.</li> : available.map((s) => (
            <li key={s.id}>
              <label className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm hover:bg-subtle">
                <input type="checkbox" className="size-4 accent-accent" checked={picked.has(s.id)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(s.id); else n.delete(s.id); setPicked(n) }} />
                <span className="flex-1 font-medium text-ink">{s.last_name}, {s.preferred_name || s.first_name}</span>
                <span className="font-mono text-xs text-muted">{s.student_code}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  )
}
