import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useCurrentOrg } from '@/app/org'
import { Button, EmptyState, FullPageSpinner, PageHeader, Panel, Select } from '@/design-system'
import { useClasses } from '../members/api'
import { AttendanceSheet } from './AttendanceSheet'

export function ClassAttendancePage() {
  const me = useCurrentOrg()
  const classes = useClasses(me.organization.id)
  const [params, setParams] = useSearchParams()
  const [fallback] = useState<string | null>(null)
  if (classes.isLoading) return <FullPageSpinner />
  const list = classes.data ?? []
  const cls = list.find((c) => c.id === params.get('class')) ?? list.find((c) => c.id === fallback) ?? list[0]
  return (
    <>
      <PageHeader title="Class attendance" description="One spreadsheet per class roster. Click any cell to change a status."
        actions={list.length > 0 && <div className="w-60"><Select aria-label="Class" value={cls?.id} onChange={(e) => setParams({ class: e.target.value })}>{list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></div>} />
      {!cls ? (
        <Panel><EmptyState title="No classes yet" description="Create a class and add students to get an attendance spreadsheet." action={<Link to="/app/members/classes"><Button variant="primary">Go to class rosters</Button></Link>} /></Panel>
      ) : <AttendanceSheet key={cls.id} classId={cls.id} className={cls.name} />}
    </>
  )
}

export function OverallAttendancePage() {
  return (
    <>
      <PageHeader title="Overall group attendance" description="Master spreadsheet for every active member — one record per student per day, independent of class attendance." />
      <AttendanceSheet classId={null} className="Overall" showClassColumn />
    </>
  )
}
