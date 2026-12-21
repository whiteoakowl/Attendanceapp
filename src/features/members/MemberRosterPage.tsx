import { useState } from 'react'
import { Link } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Archive, Download, FileInput, Search, UserPlus, Users, ClipboardList, ChevronDown } from 'lucide-react'
import { hasRole, useCurrentOrg } from '@/app/org'
import {
  Alert, Badge, Button, EmptyState, Input, Menu, MenuContent, MenuItem, MenuTrigger, PageHeader, Pagination, Panel, Select,
  Spinner, Table, TBody, Td, Th, THead, Toolbar, Tr, TriCheckbox, toast, useDebounced,
} from '@/design-system'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { exportCsv, exportXlsx, type CellValue } from '@/lib/files'
import { PAGE_SIZE, useClasses, useGrades, useStudents, type StudentFilters } from './api'
import { StudentDrawer } from './StudentDrawer'

export function MemberRosterPage() {
  const me = useCurrentOrg()
  const orgId = me.organization.id
  const canEdit = hasRole(me, 'staff')
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState<Omit<StudentFilters, 'search'>>({ classId: null, status: 'active', grade: null })
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [drawer, setDrawer] = useState<{ open: boolean; id: string | null }>({ open: false, id: null })
  const debounced = useDebounced(search)
  const f: StudentFilters = { ...filters, search: debounced }
  const students = useStudents(orgId, f, page)
  const classes = useClasses(orgId)
  const grades = useGrades(orgId)
  const classById = new Map(classes.data?.map((c) => [c.id, c]) ?? [])

  const setFilter = <K extends keyof typeof filters>(k: K, v: (typeof filters)[K]) => { setFilters((p) => ({ ...p, [k]: v })); setPage(0); setSelected(new Set()) }
  const rows = students.data?.rows ?? []
  const allOnPage = rows.length > 0 && rows.every((r) => selected.has(r.id))

  const bulkAssign = async (classId: string) => {
    const { error } = await supabase.from('class_enrollments').upsert([...selected].map((student_id) => ({ organization_id: orgId, class_id: classId, student_id })), { onConflict: 'class_id,student_id', ignoreDuplicates: true })
    if (error) return toast.error(errorMessage(error))
    toast.success(`${selected.size} added to ${classById.get(classId)?.name}`)
    setSelected(new Set())
    await Promise.all(['students', 'class-counts', 'class-roster'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
  }
  const bulkStatus = async (status: 'active' | 'archived') => {
    const { error } = await supabase.from('students').update({ status }).in('id', [...selected])
    if (error) return toast.error(errorMessage(error))
    toast.success(`${selected.size} ${status === 'archived' ? 'archived' : 'restored'}`)
    setSelected(new Set())
    await qc.invalidateQueries({ queryKey: ['students'] })
  }

  const doExport = async (kind: 'csv' | 'xlsx') => {
    // Export every row matching the current filters (not just this page).
    let q = supabase.from('students').select(f.classId ? '*, class_enrollments!inner(class_id)' : '*, class_enrollments(class_id)')
      .eq('organization_id', orgId).is('deleted_at', null).order('last_name').order('first_name').limit(10000)
    if (f.status !== 'all') q = q.eq('status', f.status)
    if (f.classId) q = q.eq('class_enrollments.class_id', f.classId)
    if (f.grade) q = q.eq('grade', f.grade)
    const { data, error } = await q
    if (error) return toast.error(errorMessage(error))
    const all = data as unknown as { student_code: string; first_name: string; last_name: string; preferred_name: string | null; grade: string | null; email: string | null; guardian_name: string | null; guardian_email: string | null; guardian_phone: string | null; barcode_value: string; status: string; class_enrollments: { class_id: string }[] }[]
    const table: CellValue[][] = [['Student ID', 'First name', 'Last name', 'Preferred name', 'Grade', 'Classes', 'Email', 'Parent/guardian', 'Parent email', 'Parent phone', 'Barcode', 'Status'],
      ...all.map((s) => [s.student_code, s.first_name, s.last_name, s.preferred_name, s.grade, s.class_enrollments.map((e) => classById.get(e.class_id)?.name).filter(Boolean).join('; '), s.email, s.guardian_name, s.guardian_email, s.guardian_phone, s.barcode_value, s.status])]
    const name = `members-${new Date().toISOString().slice(0, 10)}`
    if (kind === 'csv') exportCsv(table, `${name}.csv`)
    else await exportXlsx(table, `${name}.xlsx`, 'Members', [12, 14, 16, 14, 8, 30, 24, 20, 24, 16, 14, 10])
  }

  return (
    <>
      <PageHeader title="Member roster" description="Everyone in your organization."
        actions={<>
          <Menu>
            <MenuTrigger asChild><Button icon={<Download className="size-4" />}>Export <ChevronDown className="size-3.5" /></Button></MenuTrigger>
            <MenuContent><MenuItem onSelect={() => void doExport('xlsx')}>Excel (.xlsx)</MenuItem><MenuItem onSelect={() => void doExport('csv')}>CSV</MenuItem></MenuContent>
          </Menu>
          {canEdit && <Link to="/app/members/import"><Button icon={<FileInput className="size-4" />}>Import</Button></Link>}
          {canEdit && <Button variant="primary" icon={<UserPlus className="size-4" />} onClick={() => setDrawer({ open: true, id: null })}>Add student</Button>}
        </>}
      />
      <Panel>
        <Toolbar>
          <div className="w-full sm:w-64"><Input leading={<Search className="size-4" />} placeholder="Search name, ID or parent" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0) }} aria-label="Search members" /></div>
          <div className="w-40"><Select aria-label="Filter by class" value={filters.classId ?? ''} onChange={(e) => setFilter('classId', e.target.value || null)}>
            <option value="">All classes</option>{classes.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select></div>
          <div className="w-32"><Select aria-label="Filter by grade" value={filters.grade ?? ''} onChange={(e) => setFilter('grade', e.target.value || null)}>
            <option value="">All grades</option>{grades.data?.map((g) => <option key={g} value={g}>Grade {g}</option>)}
          </Select></div>
          <div className="w-32"><Select aria-label="Filter by status" value={filters.status} onChange={(e) => setFilter('status', e.target.value as StudentFilters['status'])}>
            <option value="active">Active</option><option value="inactive">Inactive</option><option value="archived">Archived</option><option value="all">All statuses</option>
          </Select></div>
          {selected.size > 0 && canEdit && (
            <div className="ml-auto flex items-center gap-2">
              <span className="text-sm text-muted">{selected.size} selected</span>
              <Menu>
                <MenuTrigger asChild><Button size="sm" icon={<ClipboardList className="size-3.5" />}>Add to class</Button></MenuTrigger>
                <MenuContent>{classes.data?.length ? classes.data.map((c) => <MenuItem key={c.id} onSelect={() => void bulkAssign(c.id)}>{c.name}</MenuItem>) : <MenuItem disabled>No classes</MenuItem>}</MenuContent>
              </Menu>
              {filters.status === 'archived'
                ? <Button size="sm" onClick={() => void bulkStatus('active')}>Restore</Button>
                : <Button size="sm" variant="danger-ghost" icon={<Archive className="size-3.5" />} onClick={() => void bulkStatus('archived')}>Archive</Button>}
            </div>
          )}
        </Toolbar>
        {students.isLoading ? <div className="flex justify-center p-10"><Spinner /></div> : students.error ? <Alert tone="danger" className="m-3">{errorMessage(students.error)}</Alert> : !rows.length ? (
          <EmptyState icon={<Users className="size-5" />} title={debounced || filters.classId || filters.grade ? 'No members match these filters' : 'No members yet'}
            description={debounced ? undefined : 'Add students one at a time or import a roster from Excel or CSV.'}
            action={canEdit && !debounced ? <div className="flex gap-2"><Link to="/app/members/import"><Button>Import roster</Button></Link><Button variant="primary" onClick={() => setDrawer({ open: true, id: null })}>Add student</Button></div> : undefined} />
        ) : (
          <>
            <Table>
              <THead><tr>
                {canEdit && <Th className="w-9"><TriCheckbox label="Select all on page" checked={allOnPage} indeterminate={!allOnPage && rows.some((r) => selected.has(r.id))}
                  onChange={(v) => { const n = new Set(selected); rows.forEach((r) => (v ? n.add(r.id) : n.delete(r.id))); setSelected(n) }} /></Th>}
                <Th>Name</Th><Th>Student ID</Th><Th className="hidden md:table-cell">Grade</Th><Th>Classes</Th><Th className="hidden lg:table-cell">Parent / guardian</Th><Th className="hidden md:table-cell">Status</Th>
              </tr></THead>
              <TBody>
                {rows.map((s) => (
                  <Tr key={s.id} onClick={() => setDrawer({ open: true, id: s.id })}>
                    {canEdit && <Td><TriCheckbox label={`Select ${s.first_name}`} checked={selected.has(s.id)} onChange={(v) => { const n = new Set(selected); if (v) n.add(s.id); else n.delete(s.id); setSelected(n) }} /></Td>}
                    <Td><span className="font-medium text-ink">{s.last_name}, {s.first_name}</span>{s.preferred_name && <span className="ml-1.5 text-muted">“{s.preferred_name}”</span>}</Td>
                    <Td className="font-mono text-xs tabular">{s.student_code}</Td>
                    <Td className="hidden md:table-cell">{s.grade ?? '—'}</Td>
                    <Td><div className="flex max-w-xs flex-wrap gap-1">{s.class_enrollments.map((e) => classById.get(e.class_id)).filter(Boolean).slice(0, 3).map((c) => (
                      <span key={c!.id} className="inline-flex h-5 items-center gap-1 rounded-full bg-subtle px-2 text-xs text-ink-2"><span className="size-1.5 rounded-full" style={{ background: c!.color }} />{c!.name}</span>
                    ))}{s.class_enrollments.length > 3 && <span className="text-xs text-muted">+{s.class_enrollments.length - 3}</span>}</div></Td>
                    <Td className="hidden text-muted lg:table-cell">{s.guardian_name ?? '—'}</Td>
                    <Td className="hidden md:table-cell"><Badge tone={s.status === 'active' ? 'success' : 'neutral'}>{s.status}</Badge></Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
            <Pagination page={page} pageSize={PAGE_SIZE} total={students.data!.count} onPage={setPage} />
          </>
        )}
      </Panel>
      <StudentDrawer open={drawer.open} studentId={drawer.id} onClose={() => setDrawer({ open: false, id: null })} />
    </>
  )
}
