import { useState } from 'react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { CalendarDays, Download, Printer, Search } from 'lucide-react'
import { useCurrentOrg } from '@/app/org'
import { errorMessage } from '@/lib/errors'
import { exportXlsx } from '@/lib/files'
import { Alert, Button, EmptyState, Input, PageHeader, Panel, Select, Spinner, Toolbar, useDebounced } from '@/design-system'
import { useClasses } from '../members/api'
import { fetchStudentsForPrint } from './api'
import { scheduleLines } from './model'

/** Each member's weekly schedule, built from class enrollments (days, times, rooms, teachers). */
export function SchedulesPage() {
  const org = useCurrentOrg().organization
  const classes = useClasses(org.id)
  const [classId, setClassId] = useState('')
  const [search, setSearch] = useState('')
  const debounced = useDebounced(search).trim().toLowerCase()
  const q = useQuery({ queryKey: ['schedules', org.id, classId], queryFn: () => fetchStudentsForPrint(org.id, { classId: classId || null }) })
  const rows = (q.data ?? []).filter((s) => !debounced || `${s.first_name} ${s.last_name} ${s.preferred_name ?? ''} ${s.student_code}`.toLowerCase().includes(debounced))

  const exportAll = () => exportXlsx([
    ['Student ID', 'Last name', 'First name', 'Grade', 'Class', 'Days and time', 'Room / teacher'],
    ...rows.flatMap((s) => {
      const lines = scheduleLines(s.classes)
      return lines.length ? lines.map((l) => [s.student_code, s.last_name, s.preferred_name || s.first_name, s.grade ?? '', l.name, l.when, l.where]) : [[s.student_code, s.last_name, s.preferred_name || s.first_name, s.grade ?? '', '', '', '']]
    }),
  ], `member-schedules.xlsx`, 'Schedules', [12, 16, 16, 8, 24, 24, 24])

  return (
    <>
      <PageHeader title="Member schedules" description="Built from class rosters and class meeting times. Print them, export them, or put them on the back of name tags."
        actions={<>
          <Button icon={<Download className="size-4" />} disabled={!rows.length} onClick={() => void exportAll()}>Export Excel</Button>
          <Button icon={<Printer className="size-4" />} disabled={!rows.length} onClick={() => window.print()}>Print</Button>
          <Link to="/app/design/print"><Button variant="primary">Print on name tags</Button></Link>
        </>} />
      <Panel>
        <Toolbar className="print:hidden">
          <Input aria-label="Search members" placeholder="Search members" value={search} onChange={(e) => setSearch(e.target.value)} leading={<Search className="size-3.5" />} className="w-60" />
          <Select aria-label="Class" value={classId} onChange={(e) => setClassId(e.target.value)} className="w-48"><option value="">All members</option>{classes.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          <span className="ml-auto text-sm text-muted">{rows.length} members</span>
        </Toolbar>
        {q.error && <Alert tone="danger" className="m-3">{errorMessage(q.error)}</Alert>}
        {q.isLoading ? <div className="flex justify-center p-10"><Spinner className="size-5" /></div> : !rows.length ? <EmptyState icon={<CalendarDays className="size-6" />} title="No members" description="Add members and enroll them in classes to build schedules." /> : (
          <div className="grid gap-px bg-line sm:grid-cols-2 xl:grid-cols-3 print:grid-cols-2">
            {rows.map((s) => {
              const lines = scheduleLines(s.classes)
              return (
                <section key={s.id} className="break-inside-avoid bg-surface p-3">
                  <h3 className="flex items-baseline gap-2 text-sm font-semibold">{s.preferred_name || s.first_name} {s.last_name}<span className="font-mono text-xs font-normal text-muted">{s.student_code}</span>{s.grade && <span className="text-xs font-normal text-muted">Grade {s.grade}</span>}</h3>
                  {lines.length ? (
                    <ul className="mt-1.5 flex flex-col gap-1">
                      {lines.map((l, i) => <li key={i} className="border-l-2 border-accent pl-2 text-sm"><span className="font-medium">{l.name}</span>{l.when && <span className="text-ink-2"> · {l.when}</span>}{l.where && <div className="text-xs text-muted">{l.where}</div>}</li>)}
                    </ul>
                  ) : <p className="mt-1 text-sm text-muted">No classes.</p>}
                </section>
              )
            })}
          </div>
        )}
      </Panel>
    </>
  )
}
