import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Upload, XCircle } from 'lucide-react'
import { useCurrentOrg } from '@/app/org'
import { Alert, Badge, Button, Checkbox, PageHeader, Panel, PanelHeader, SegmentedTabs, Select, Spinner, Table, TBody, Td, Th, THead, Tr, toast } from '@/design-system'
import { cn } from '@/lib/cn'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { parseSpreadsheet, type ParsedSheet } from '@/lib/files'
import { useClasses } from './api'
import { buildRows, guessMapping, IMPORT_FIELDS, type ImportRow, type Mapping } from './importLogic'

type Step = 'upload' | 'map' | 'preview' | 'done'
interface Summary { created: number; updated: number; skipped: number; enrolled: number; classes_created: number; errors: { row: number; message: string }[] }

export function ImportPage() {
  const me = useCurrentOrg()
  const orgId = me.organization.id
  const qc = useQueryClient()
  const classes = useClasses(orgId)
  const [step, setStep] = useState<Step>('upload')
  const [file, setFile] = useState<File | null>(null)
  const [sheet, setSheet] = useState<ParsedSheet | null>(null)
  const [mapping, setMapping] = useState<Mapping>({})
  const [extraClass, setExtraClass] = useState('')
  const [rows, setRows] = useState<ImportRow[]>([])
  const [mode, setMode] = useState<'skip' | 'update'>('skip')
  const [skipPossibleDupes, setSkipPossibleDupes] = useState(true)
  const [busy, setBusy] = useState(false)
  const [parseError, setParseError] = useState<string | null>(null)
  const [summary, setSummary] = useState<Summary | null>(null)
  const [filter, setFilter] = useState<'all' | 'new' | 'existing' | 'issues'>('all')

  const onFile = async (f: File) => {
    setParseError(null); setBusy(true)
    try {
      const s = await parseSpreadsheet(f)
      if (s.rows.length > 5000) throw new Error(`This file has ${s.rows.length.toLocaleString()} rows. Import up to 5,000 at a time.`)
      setFile(f); setSheet(s); setMapping(guessMapping(s.headers)); setStep('map')
    } catch (e) { setParseError(errorMessage(e)) } finally { setBusy(false) }
  }

  const canPreview = (mapping.first_name !== undefined && mapping.last_name !== undefined) || mapping.full_name !== undefined

  const preview = async () => {
    if (!sheet) return
    setBusy(true)
    try {
      const built = buildRows(sheet.rows, mapping, extraClass ? classes.data?.find((c) => c.id === extraClass)?.name ?? null : null)
      // Existing students by ID (chunked) and possible duplicates by name for rows without an ID.
      const codes = [...new Set(built.map((r) => r.data.student_code).filter(Boolean) as string[])]
      const byCode = new Map<string, { id: string; name: string }>()
      for (let i = 0; i < codes.length; i += 300) {
        const { data, error } = await supabase.from('students').select('id, student_code, first_name, last_name').eq('organization_id', orgId).is('deleted_at', null).in('student_code', codes.slice(i, i + 300))
        if (error) throw error
        data.forEach((s) => byCode.set(s.student_code.toLowerCase(), { id: s.id, name: `${s.first_name} ${s.last_name}` }))
      }
      const noCode = built.filter((r) => !r.data.student_code && r.data.last_name)
      const nameKeys = new Set<string>()
      if (noCode.length) {
        const lastNames = [...new Set(noCode.map((r) => r.data.last_name))]
        for (let i = 0; i < lastNames.length; i += 200) {
          const { data, error } = await supabase.from('students').select('first_name, last_name').eq('organization_id', orgId).is('deleted_at', null).in('last_name', lastNames.slice(i, i + 200))
          if (error) throw error
          data.forEach((s) => nameKeys.add(`${s.first_name}|${s.last_name}`.toLowerCase()))
        }
      }
      for (const r of built) {
        const ex = r.data.student_code && byCode.get(r.data.student_code.toLowerCase())
        if (ex) r.existing = ex
        else if (!r.data.student_code && nameKeys.has(`${r.data.first_name}|${r.data.last_name}`.toLowerCase())) {
          r.possibleDuplicate = true
          r.warnings.push('A student with this name already exists')
        }
      }
      setRows(built); setStep('preview')
    } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }

  const stats = useMemo(() => ({
    total: rows.length,
    invalid: rows.filter((r) => r.errors.length).length,
    existing: rows.filter((r) => r.existing && !r.errors.length).length,
    fresh: rows.filter((r) => !r.existing && !r.errors.length).length,
    dupes: rows.filter((r) => r.possibleDuplicate && !r.errors.length).length,
    warnings: rows.filter((r) => r.warnings.length && !r.errors.length).length,
  }), [rows])
  const toImport = rows.filter((r) => !r.errors.length && !(skipPossibleDupes && r.possibleDuplicate))
  const shown = rows.filter((r) => filter === 'all' || (filter === 'new' && !r.existing && !r.errors.length) || (filter === 'existing' && r.existing) || (filter === 'issues' && (r.errors.length || r.warnings.length)))

  const runImport = async () => {
    setBusy(true)
    const { data, error } = await supabase.rpc('import_students', { org: orgId, file_name: file?.name ?? 'import', rows: toImport.map((r) => r.data) as never, mode, create_classes: true })
    setBusy(false)
    if (error) return toast.error(errorMessage(error))
    setSummary(data as unknown as Summary); setStep('done')
    await Promise.all(['students', 'classes', 'class-counts', 'class-roster', 'grades'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
  }

  const reset = () => { setStep('upload'); setFile(null); setSheet(null); setRows([]); setSummary(null); setExtraClass(''); setFilter('all') }
  const steps: [Step, string][] = [['upload', 'Upload'], ['map', 'Map columns'], ['preview', 'Review'], ['done', 'Done']]
  const stepIdx = steps.findIndex(([s]) => s === step)

  return (
    <>
      <PageHeader title="Import members" description="Add students and class rosters from Excel (.xlsx) or CSV." />
      <ol className="mb-4 flex items-center gap-2 text-sm">
        {steps.map(([s, label], i) => (
          <li key={s} className="flex items-center gap-2">
            <span className={cn('flex size-6 items-center justify-center rounded-full text-xs font-semibold', i < stepIdx ? 'bg-accent text-white' : i === stepIdx ? 'bg-accent-soft text-accent-ink ring-1 ring-accent' : 'bg-subtle text-muted')}>{i + 1}</span>
            <span className={i === stepIdx ? 'font-medium text-ink' : 'text-muted'}>{label}</span>
            {i < steps.length - 1 && <span className="mx-1 h-px w-6 bg-line" />}
          </li>
        ))}
      </ol>

      {step === 'upload' && (
        <Panel>
          <DropZone busy={busy} onFile={onFile} />
          {parseError && <Alert tone="danger" className="mx-4 mb-4">{parseError}</Alert>}
          <div className="border-t border-line px-4 py-3 text-sm text-muted">
            Expected columns (any order, header row required): <strong className="text-ink-2">First name</strong>, <strong className="text-ink-2">Last name</strong> (or a single Name column), and optionally Student ID, Preferred name, Grade, Class (separate several with “;”), Parent name, Parent email, Parent phone, Barcode.{' '}
            <button className="text-accent hover:underline" onClick={downloadTemplate}>Download template</button>
          </div>
        </Panel>
      )}

      {step === 'map' && sheet && (
        <div className="grid gap-4 xl:grid-cols-[420px_minmax(0,1fr)]">
          <Panel className="h-fit">
            <PanelHeader title="Match columns" description={<>{file?.name} · {sheet.rows.length.toLocaleString()} rows</>} />
            <div className="flex flex-col gap-2 p-4">
              {IMPORT_FIELDS.map((f) => (
                <div key={f.key} className="grid grid-cols-[150px_1fr] items-center gap-2">
                  <label className="text-sm text-ink-2" htmlFor={`map-${f.key}`}>{f.label}</label>
                  <Select id={`map-${f.key}`} inputSize="sm" value={mapping[f.key] ?? ''} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value === '' ? undefined : Number(e.target.value) })}>
                    <option value="">— Not imported —</option>
                    {sheet.headers.map((h, i) => <option key={i} value={i}>{h}</option>)}
                  </Select>
                </div>
              ))}
              <div className="mt-2 grid grid-cols-[150px_1fr] items-center gap-2 border-t border-line pt-3">
                <label className="text-sm text-ink-2" htmlFor="extra-class">Also add everyone to</label>
                <Select id="extra-class" inputSize="sm" value={extraClass} onChange={(e) => setExtraClass(e.target.value)}>
                  <option value="">— No extra class —</option>
                  {classes.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </div>
              {!canPreview && <Alert tone="warning" className="mt-2">Match First name and Last name, or a Full name column.</Alert>}
              <div className="mt-2 flex justify-between">
                <Button onClick={reset}>Back</Button>
                <Button variant="primary" disabled={!canPreview} loading={busy} onClick={preview}>Review import</Button>
              </div>
            </div>
          </Panel>
          <Panel className="min-w-0">
            <PanelHeader title="File preview" description="First 8 rows" />
            <Table>
              <THead><tr>{sheet.headers.map((h, i) => <Th key={i}>{h}</Th>)}</tr></THead>
              <TBody>{sheet.rows.slice(0, 8).map((r, i) => <Tr key={i}>{r.map((c, j) => <Td key={j} className="max-w-48 truncate">{c}</Td>)}</Tr>)}</TBody>
            </Table>
          </Panel>
        </div>
      )}

      {step === 'preview' && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <Stat label="Rows in file" value={stats.total} />
            <Stat label="New students" value={stats.fresh} tone="success" />
            <Stat label="Already exist (by ID)" value={stats.existing} tone="accent" />
            <Stat label="Possible duplicates" value={stats.dupes} tone="warning" />
            <Stat label="Rows with errors" value={stats.invalid} tone="danger" />
          </div>
          <Panel>
            <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-col gap-2">
                <span className="text-sm font-medium text-ink">For students that already exist (matched by Student ID):</span>
                <div className="flex flex-wrap gap-4 text-sm">
                  <label className="flex items-center gap-1.5"><input type="radio" className="accent-accent" checked={mode === 'skip'} onChange={() => setMode('skip')} />Keep existing information (only add class enrollments)</label>
                  <label className="flex items-center gap-1.5"><input type="radio" className="accent-accent" checked={mode === 'update'} onChange={() => setMode('update')} />Overwrite with values from the file</label>
                </div>
                {stats.dupes > 0 && <Checkbox checked={skipPossibleDupes} onChange={(e) => setSkipPossibleDupes(e.target.checked)} label={`Skip ${stats.dupes} rows that look like existing students (same name, no ID)`} />}
              </div>
              <div className="flex gap-2">
                <Button onClick={() => setStep('map')}>Back</Button>
                <Button variant="primary" loading={busy} disabled={!toImport.length} onClick={runImport}>Import {toImport.length.toLocaleString()} rows</Button>
              </div>
            </div>
            {mode === 'update' && stats.existing > 0 && <Alert tone="warning" className="m-3">{stats.existing} existing students will have their details replaced by non-empty values from this file.</Alert>}
            <div className="border-b border-line px-3 py-2">
              <SegmentedTabs value={filter} onChange={setFilter} items={[
                { value: 'all', label: 'All', count: stats.total }, { value: 'new', label: 'New', count: stats.fresh },
                { value: 'existing', label: 'Existing', count: stats.existing }, { value: 'issues', label: 'Issues', count: rows.filter((r) => r.errors.length || r.warnings.length).length },
              ]} />
            </div>
            <div className="max-h-[60vh] overflow-auto">
              <Table>
                <THead><tr><Th>Line</Th><Th>Result</Th><Th>Name</Th><Th>Student ID</Th><Th>Grade</Th><Th>Classes</Th><Th>Notes</Th></tr></THead>
                <TBody>
                  {shown.slice(0, 500).map((r) => (
                    <Tr key={r.line} className={r.errors.length ? 'bg-absent/40' : undefined}>
                      <Td className="text-muted tabular">{r.line}</Td>
                      <Td>{r.errors.length ? <Badge tone="danger">Error</Badge> : r.existing ? <Badge tone="accent">{mode === 'update' ? 'Update' : 'Exists'}</Badge> : r.possibleDuplicate && skipPossibleDupes ? <Badge tone="warning">Skip</Badge> : <Badge tone="success">New</Badge>}</Td>
                      <Td className="font-medium text-ink">{r.data.last_name}{r.data.last_name && r.data.first_name ? ', ' : ''}{r.data.first_name}</Td>
                      <Td className="font-mono text-xs">{r.data.student_code ?? <span className="text-faint">auto</span>}</Td>
                      <Td>{r.data.grade ?? ''}</Td>
                      <Td className="max-w-48 truncate">{r.data.classes.join(', ')}</Td>
                      <Td className="text-xs">
                        {r.errors.map((e) => <p key={e} className="flex items-center gap-1 text-danger"><XCircle className="size-3" />{e}</p>)}
                        {r.warnings.map((w) => <p key={w} className="flex items-center gap-1 text-late-ink"><AlertTriangle className="size-3" />{w}</p>)}
                        {r.existing && <p className="text-muted">Matches {r.existing.name}</p>}
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
              {shown.length > 500 && <p className="p-3 text-center text-sm text-muted">Showing first 500 of {shown.length.toLocaleString()} rows.</p>}
            </div>
          </Panel>
        </div>
      )}

      {step === 'done' && summary && (
        <Panel className="max-w-2xl">
          <div className="flex flex-col gap-4 p-5">
            <div className="flex items-center gap-2"><CheckCircle2 className="size-5 text-present-ink" /><h2 className="text-lg font-semibold">Import complete</h2></div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <Stat label="Students created" value={summary.created} tone="success" />
              <Stat label="Students updated" value={summary.updated} tone="accent" />
              <Stat label="Existing kept" value={summary.skipped} />
              <Stat label="Class enrollments added" value={summary.enrolled} />
              <Stat label="Classes created" value={summary.classes_created} />
              <Stat label="Rows failed" value={summary.errors.length} tone={summary.errors.length ? 'danger' : undefined} />
            </div>
            {summary.errors.length > 0 && (
              <Alert tone="danger" title="Some rows could not be imported">
                <ul className="mt-1 list-disc pl-4">{summary.errors.slice(0, 20).map((e) => <li key={e.row}>Row {e.row} of import: {e.message}</li>)}</ul>
              </Alert>
            )}
            <div className="flex gap-2"><Link to="/app/members"><Button variant="primary">View members</Button></Link><Button onClick={reset}>Import another file</Button></div>
          </div>
        </Panel>
      )}
    </>
  )
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'success' | 'accent' | 'warning' | 'danger' }) {
  const c = { success: 'text-present-ink', accent: 'text-accent-ink', warning: 'text-late-ink', danger: 'text-absent-ink' }
  return <div className="rounded-panel border border-line bg-surface px-3 py-2"><p className="text-xs text-muted">{label}</p><p className={cn('text-lg font-semibold tabular', tone && c[tone])}>{value.toLocaleString()}</p></div>
}

function DropZone({ onFile, busy }: { onFile: (f: File) => void; busy: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return (
    <div className="p-4">
      <div role="button" tabIndex={0} onClick={() => input.current?.click()} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f) }}
        className={cn('flex flex-col items-center justify-center gap-2 rounded-panel border-2 border-dashed px-6 py-12 text-center transition-colors', over ? 'border-accent bg-accent-soft' : 'border-line-strong hover:bg-subtle')}>
        {busy ? <Spinner className="size-6" /> : <span className="flex size-11 items-center justify-center rounded-full bg-accent-soft text-accent">{over ? <Upload className="size-5" /> : <FileSpreadsheet className="size-5" />}</span>}
        <p className="text-base font-medium text-ink">Drop a .xlsx or .csv file here</p>
        <p className="text-sm text-muted">or click to browse · up to 5,000 rows, 10 MB</p>
        <input ref={input} type="file" className="hidden" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f) }} />
      </div>
    </div>
  )
}

function downloadTemplate() {
  void import('@/lib/files').then(({ exportCsv }) => exportCsv([
    ['Student ID', 'First name', 'Last name', 'Preferred name', 'Grade', 'Class', 'Parent name', 'Parent email', 'Parent phone'],
  ], 'member-import-template.csv'))
}
