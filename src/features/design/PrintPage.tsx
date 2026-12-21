import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Download, ExternalLink, FileCheck2, Printer, Search, X } from 'lucide-react'
import { useCurrentOrg } from '@/app/org'
import { publicLogoUrl } from '@/lib/supabase'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { downloadBlob } from '@/lib/files'
import { Alert, Button, Checkbox, EmptyState, Field, FullPageSpinner, Input, PageHeader, Panel, PanelHeader, Select, toast, useDebounced } from '@/design-system'
import { useClasses } from '../members/api'
import { fetchStudentsForPrint, useStudentSearch, useTemplates, type StudentWithSchedule } from './api'
import { TagThumb } from './Editor'
import { backDoc } from './render'
import { backSlots, frontSlots, layoutFits, SHEETS, type SheetLayout } from './model'
import { buildPdf, buildTestPage, effectiveLayout, planJob } from './print'

type Scope = 'all' | 'class' | 'pick'

export function PrintPage() {
  const me = useCurrentOrg()
  const org = me.organization
  const templates = useTemplates(org.id)
  const classes = useClasses(org.id)
  const [params] = useSearchParams()
  const [templateId, setTemplateId] = useState<string | null>(params.get('template'))
  const [scope, setScope] = useState<Scope>('all')
  const [classId, setClassId] = useState('')
  const [picked, setPicked] = useState<Map<string, StudentWithSchedule>>(new Map())
  const [sheetId, setSheetId] = useState('avery-5395')
  const [custom, setCustom] = useState<SheetLayout>(SHEETS.find((s) => s.id === 'custom')!)
  const [sides, setSides] = useState<'front' | 'both' | 'back'>('both')
  const [flip, setFlip] = useState<'long' | 'short'>('long')
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [cropMarks, setCropMarks] = useState(false)
  const [skip, setSkip] = useState(0)
  const [copies, setCopies] = useState(1)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [result, setResult] = useState<{ url: string; name: string; tags: number; pages: number } | null>(null)
  const abort = useRef<AbortController | null>(null)

  const template = templates.data?.find((t) => t.id === templateId) ?? templates.data?.find((t) => t.is_default) ?? templates.data?.[0]
  const base = sheetId === 'custom' ? custom : SHEETS.find((s) => s.id === sheetId)!
  const layout = template ? effectiveLayout(base, template) : base
  const back = template ? backDoc(template.back_mode, template.back, template.width_in, template.height_in) : null
  const effectiveSides = back ? sides : 'front'

  const students = useQuery({
    queryKey: ['print-students', org.id, scope, classId, [...picked.keys()].join()],
    enabled: scope !== 'class' || !!classId,
    queryFn: () => scope === 'pick' ? Promise.resolve([...picked.values()]) : fetchStudentsForPrint(org.id, { classId: scope === 'class' ? classId : null }),
  })
  const list = students.data ?? []
  const plan = planJob(list, layout, skip, copies)
  const sizeMismatch = template && sheetId !== 'single' && sheetId !== 'custom' && (Math.abs(base.tagW - template.width_in) > 0.02 || Math.abs(base.tagH - template.height_in) > 0.02)
  const fits = layoutFits(layout)
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url) }, [result])

  const generate = async () => {
    if (!template || !list.length) return
    abort.current = new AbortController()
    setResult(null); setProgress({ done: 0, total: 1 })
    try {
      const blob = await buildPdf({ template, students: list, layout: base, sides: effectiveSides, flip, backOffset: offset, cropMarks, skip, copies, dpi: 300,
        orgName: org.name, logoUrl: publicLogoUrl(org.logo_path), onProgress: (done, total) => setProgress({ done, total }), signal: abort.current.signal })
      const name = `${template.name.replace(/[^\w-]+/g, '-').toLowerCase()}-${list.length}-tags.pdf`
      setResult({ url: URL.createObjectURL(blob), name, tags: plan.tags.length, pages: plan.sheets * (effectiveSides === 'both' ? 2 : 1) })
      toast.success('PDF ready')
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast.error(`Could not create the PDF: ${errorMessage(e)}`)
    } finally { setProgress(null) }
  }
  const testPage = async () => downloadBlob(await buildTestPage(layout, flip, offset), 'duplex-alignment-test.pdf')

  if (templates.isLoading) return <FullPageSpinner />
  if (!templates.data?.length) {
    return <><PageHeader title="Print name tags" /><Panel><EmptyState title="No designs yet" description="Create a name tag design first, then print it for your members." action={<Link to="/app/design/templates"><Button variant="primary">Choose a template</Button></Link>} /></Panel></>
  }

  return (
    <>
      <PageHeader title="Print name tags" description="Creates a print-ready PDF at 300 DPI. Print at 100% scale (“Actual size”), not “Fit to page”." />
      <div className="grid gap-3 xl:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <Panel>
            <PanelHeader title="1. Design and members" />
            <div className="flex flex-col gap-3 p-3">
              <Field label="Design">
                <Select value={template?.id} onChange={(e) => setTemplateId(e.target.value)}>{templates.data.map((t) => <option key={t.id} value={t.id}>{t.name}{t.is_default ? ' (default)' : ''}</option>)}</Select>
              </Field>
              <Field label="Members">
                <Select value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
                  <option value="all">All active members</option><option value="class">Members of a class</option><option value="pick">Choose members…</option>
                </Select>
              </Field>
              {scope === 'class' && <Field label="Class"><Select value={classId} onChange={(e) => setClassId(e.target.value)}><option value="">Choose a class…</option>{classes.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>}
              {scope === 'pick' && <MemberPicker orgId={org.id} picked={picked} onChange={setPicked} />}
              <div className="flex items-center gap-3">
                <Field label="Copies each" className="w-24"><Input type="number" min={1} max={10} value={copies} onChange={(e) => setCopies(Math.max(1, Math.min(10, Number(e.target.value) || 1)))} /></Field>
                <p className="mt-5 text-sm text-muted" data-testid="print-count">{students.isFetching ? 'Loading…' : `${list.length} member${list.length === 1 ? '' : 's'} · ${plan.tags.length} tag${plan.tags.length === 1 ? '' : 's'}`}</p>
              </div>
            </div>
          </Panel>
          <Panel>
            <PanelHeader title="2. Paper" />
            <div className="flex flex-col gap-3 p-3">
              <Field label="Sheet"><Select value={sheetId} onChange={(e) => { setSheetId(e.target.value); setSkip(0) }}>{SHEETS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>
              {sheetId === 'custom' && (
                <div className="grid grid-cols-3 gap-2">
                  {([['cols', 'Columns', 1], ['rows', 'Rows', 1], ['marginLeft', 'Left margin', 0.01], ['marginTop', 'Top margin', 0.01], ['gapX', 'Column gap', 0.01], ['gapY', 'Row gap', 0.01]] as const).map(([k, l, step]) => (
                    <Field key={k} label={l}><Input type="number" step={step} min={0} value={custom[k]} onChange={(e) => setCustom({ ...custom, [k]: Math.max(k === 'cols' || k === 'rows' ? 1 : 0, Number(e.target.value) || 0) })} /></Field>
                  ))}
                  <Field label="Paper"><Select value={custom.pageW === 8.27 ? 'a4' : 'letter'} onChange={(e) => setCustom({ ...custom, ...(e.target.value === 'a4' ? { pageW: 8.27, pageH: 11.69 } : { pageW: 8.5, pageH: 11 }) })}><option value="letter">Letter</option><option value="a4">A4</option></Select></Field>
                </div>
              )}
              {sizeMismatch && <Alert tone="warning">This design is {template!.width_in} × {template!.height_in} in but the labels are {base.tagW} × {base.tagH} in. Tags will be scaled to fit.</Alert>}
              {!fits && <Alert tone="danger">These settings don’t fit on the page. Reduce columns, rows, margins or gaps.</Alert>}
              {layout.cols * layout.rows > 1 && <Field label="Start at label" hint="Skip labels already used on a partial sheet"><Select value={skip} onChange={(e) => setSkip(Number(e.target.value))}>{Array.from({ length: layout.cols * layout.rows }, (_, i) => <option key={i} value={i}>{i + 1}</option>)}</Select></Field>}
              <Checkbox checked={cropMarks} onChange={(e) => setCropMarks(e.target.checked)} label="Crop marks (for cutting plain paper)" />
            </div>
          </Panel>
          <Panel>
            <PanelHeader title="3. Two-sided printing" />
            <div className="flex flex-col gap-3 p-3">
              {!back ? <p className="text-sm text-muted">This design is one-sided. Add a back (or class schedule) in the designer to print both sides.</p> : <>
                <Field label="Print"><Select value={sides} onChange={(e) => setSides(e.target.value as typeof sides)}><option value="both">Front and back (duplex)</option><option value="front">Fronts only</option><option value="back">Backs only</option></Select></Field>
                {sides !== 'front' && <>
                  <Field label="Printer flips on" hint="Most printers use long-edge for portrait pages"><Select value={flip} onChange={(e) => setFlip(e.target.value as 'long' | 'short')}><option value="long">Long edge (book style)</option><option value="short">Short edge (notepad style)</option></Select></Field>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Back offset → (in)"><Input type="number" step={0.01} value={offset.x} onChange={(e) => setOffset({ ...offset, x: Number(e.target.value) || 0 })} /></Field>
                    <Field label="Back offset ↓ (in)"><Input type="number" step={0.01} value={offset.y} onChange={(e) => setOffset({ ...offset, y: Number(e.target.value) || 0 })} /></Field>
                  </div>
                  <Button size="sm" icon={<FileCheck2 className="size-3.5" />} onClick={() => void testPage()}>Alignment test page</Button>
                  <p className="text-xs text-muted">For printers without automatic duplex: print the odd pages, put the stack back in the tray as your printer requires, then print the even pages.</p>
                </>}
              </>}
            </div>
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <Panel>
            <PanelHeader title="Preview — sheet 1" description={`${plan.sheets} sheet${plan.sheets === 1 ? '' : 's'}${effectiveSides === 'both' ? ` · ${plan.sheets * 2} PDF pages` : ''}`}
              actions={<div className="flex gap-2">
                {progress ? <Button onClick={() => abort.current?.abort()} icon={<X className="size-4" />}>Cancel</Button> : null}
                <Button variant="primary" icon={<Printer className="size-4" />} loading={!!progress} disabled={!template || !list.length || !fits} onClick={() => void generate()}>Create PDF</Button>
              </div>} />
            {progress && <div className="px-3 pt-3"><div className="h-1.5 overflow-hidden rounded-full bg-subtle"><div className="h-full bg-accent transition-[width]" style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div><p className="mt-1 text-xs text-muted">Rendering {progress.done} of {progress.total}…</p></div>}
            {result && (
              <div className="m-3 flex flex-wrap items-center gap-2 rounded-control border border-present-ink/20 bg-present p-3 text-sm text-present-ink" role="status">
                <span className="flex-1 font-medium">PDF ready: {result.tags} tags on {result.pages} page{result.pages === 1 ? '' : 's'}.</span>
                <a href={result.url} target="_blank" rel="noreferrer"><Button size="sm" icon={<ExternalLink className="size-3.5" />}>Open to print</Button></a>
                <Button size="sm" variant="primary" icon={<Download className="size-3.5" />} onClick={() => { const a = document.createElement('a'); a.href = result.url; a.download = result.name; a.click() }}>Download</Button>
              </div>
            )}
            <div className="flex flex-wrap justify-center gap-6 p-4">
              {template && <SheetPreview label="Front" layout={layout} slots={frontSlots(layout)} skip={skip} docFor={() => template.front} students={list} template={template} orgName={org.name} logo={org.logo_path} copies={copies} show={effectiveSides !== 'back'} />}
              {template && back && effectiveSides !== 'front' && <SheetPreview label={`Back (${flip}-edge flip)`} layout={layout} slots={backSlots(layout, flip, offset)} skip={skip} docFor={() => back} students={list} template={template} orgName={org.name} logo={org.logo_path} copies={copies} show />}
            </div>
          </Panel>
        </div>
      </div>
    </>
  )
}

function SheetPreview({ label, layout, slots, skip, docFor, students, template, orgName, logo, copies, show }: {
  label: string; layout: SheetLayout; slots: ReturnType<typeof frontSlots>; skip: number; docFor: () => import('./model').DesignDoc
  students: StudentWithSchedule[]; template: { width_in: number; height_in: number }; orgName: string; logo: string | null; copies: number; show: boolean
}) {
  if (!show) return null
  const scale = Math.min(300 / layout.pageW, 390 / layout.pageH)
  const tags = students.flatMap((s) => Array.from({ length: copies }, () => s))
  const logoUrl = publicLogoUrl(logo)
  return (
    <figure className="flex flex-col items-center gap-1.5">
      <div className="relative bg-white shadow-[0_1px_4px_rgb(0_0_0/0.18)]" style={{ width: layout.pageW * scale, height: layout.pageH * scale }}>
        {slots.map((s, i) => {
          const st = i >= skip ? tags[i - skip] : undefined
          return (
            <div key={i} className={cn('absolute flex items-center justify-center overflow-hidden outline outline-1 outline-dashed', st ? 'outline-line' : 'outline-line-strong bg-subtle')} style={{ left: s.x * scale, top: s.y * scale, width: s.w * scale, height: s.h * scale }}>
              {st ? <TagThumb doc={docFor()} widthIn={template.width_in} heightIn={template.height_in} ctx={{ student: st, orgName, logoUrl }} maxW={s.w * scale} maxH={s.h * scale} />
                : <span className="text-[10px] text-faint">{i < skip ? 'skipped' : ''}</span>}
            </div>
          )
        })}
      </div>
      <figcaption className="text-xs text-muted">{label}</figcaption>
    </figure>
  )
}

function MemberPicker({ orgId, picked, onChange }: { orgId: string; picked: Map<string, StudentWithSchedule>; onChange: (m: Map<string, StudentWithSchedule>) => void }) {
  const [q, setQ] = useState('')
  const debounced = useDebounced(q)
  const res = useStudentSearch(orgId, debounced)
  const toggle = (s: StudentWithSchedule) => { const m = new Map(picked); if (m.has(s.id)) m.delete(s.id); else m.set(s.id, s); onChange(m) }
  const chosen = useMemo(() => [...picked.values()], [picked])
  return (
    <div className="flex flex-col gap-2">
      <Input placeholder="Search members" value={q} onChange={(e) => setQ(e.target.value)} leading={<Search className="size-3.5" />} aria-label="Search members to print" />
      <ul className="max-h-48 overflow-y-auto rounded-control border border-line">
        {res.data?.map((s) => (
          <li key={s.id}><label className="flex cursor-pointer items-center gap-2 px-2 py-1 text-sm hover:bg-subtle">
            <input type="checkbox" className="accent-accent" checked={picked.has(s.id)} onChange={() => toggle(s)} />
            <span className="flex-1">{s.preferred_name || s.first_name} {s.last_name}</span><span className="font-mono text-xs text-muted">{s.student_code}</span>
          </label></li>
        ))}
        {res.data?.length === 0 && <li className="px-2 py-1.5 text-sm text-muted">No matches</li>}
      </ul>
      {chosen.length > 0 && <div className="flex flex-wrap gap-1">{chosen.map((s) => <button key={s.id} onClick={() => toggle(s)} className="flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent-ink">{s.first_name} {s.last_name}<X className="size-3" /></button>)}</div>}
    </div>
  )
}
