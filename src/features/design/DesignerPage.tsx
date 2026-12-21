import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import {
  AlignCenterHorizontal, AlignCenterVertical, ArrowDown, ArrowLeft, ArrowUp, Barcode, Bold, Braces, CalendarDays, Circle, Copy, Eye, EyeOff, Image as ImageIcon,
  Italic, Lock, Magnet, Minus, Plus, Printer, QrCode, Redo2, Square, Trash2, Type, Underline, Undo2, Unlock, Building2,
} from 'lucide-react'
import { hasRole, useCurrentOrg } from '@/app/org'
import { publicLogoUrl, supabase } from '@/lib/supabase'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { Alert, Button, Field, FullPageSpinner, IconButton, Input, Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger, Select, Textarea, Tooltip, toast } from '@/design-system'
import { useTemplate, useStudentSearch, type TemplateRow } from './api'
import { DesignCanvas, clampToPage } from './Editor'
import { useHistory } from './history'
import { backDoc } from './render'
import {
  clamp, elementLabel, FONTS, makeElement, MERGE_FIELDS, newId, round3, SAMPLE_STUDENT, TAG_SIZES,
  type BackMode, type DesignDoc, type DesignElement, type ElementType, type MergeStudent, type TemplateData, type TextEl,
} from './model'

type Doc = TemplateData
const pickDoc = (t: TemplateRow): Doc => ({ name: t.name, category: t.category, width_in: t.width_in, height_in: t.height_in, front: t.front, back: t.back, back_mode: t.back_mode })

export function DesignerPage() {
  const { id } = useParams()
  const t = useTemplate(id)
  if (t.error) return <Alert tone="danger">{errorMessage(t.error)}</Alert>
  if (!t.data) return <FullPageSpinner />
  return <Designer key={t.data.id} template={t.data} />
}

function Designer({ template }: { template: TemplateRow }) {
  const me = useCurrentOrg()
  const org = me.organization
  const canEdit = hasRole(me, 'staff')
  const qc = useQueryClient()
  const navigate = useNavigate()
  const h = useHistory<Doc>(pickDoc(template))
  const d = h.value
  const [side, setSide] = useState<'front' | 'back'>('front')
  const [selected, setSelected] = useState<string[]>([])
  const [zoom, setZoom] = useState(() => clamp(Math.min((window.innerWidth - 640) / (template.width_in * 96), (window.innerHeight - 220) / (template.height_in * 96)), 0.5, 4))
  const [guides, setGuides] = useState(true)
  const [student, setStudent] = useState<(MergeStudent & { id?: string }) | null>(null)
  const ctx = useMemo(() => ({ student: student ?? SAMPLE_STUDENT, orgName: org.name, logoUrl: publicLogoUrl(org.logo_path) }), [student, org])

  const editingBack = side === 'back' && d.back_mode === 'design'
  const doc: DesignDoc = useMemo(() => (side === 'front' ? d.front : editingBack ? (d.back ?? { background: '#ffffff', elements: [] }) : backDoc(d.back_mode, d.back, d.width_in, d.height_in) ?? d.front), [d, side, editingBack])
  const readOnly = !canEdit || (side === 'back' && d.back_mode !== 'design')
  const sel = doc.elements.filter((e) => selected.includes(e.id))
  const one = sel.length === 1 ? sel[0]! : null

  const setDoc = useCallback((next: DesignDoc, key?: string) => {
    h.commit(side === 'front' ? { ...d, front: next } : { ...d, back: next }, key)
  }, [d, h, side])
  const patchEls = useCallback((patches: Record<string, Partial<DesignElement>>, key?: string) => {
    setDoc({ ...doc, elements: doc.elements.map((e) => (patches[e.id] ? ({ ...e, ...patches[e.id] } as DesignElement) : e)) }, key)
  }, [doc, setDoc])
  const patchSel = (patch: Partial<DesignElement>, key?: string) => patchEls(Object.fromEntries(selected.map((id) => [id, patch])), key)

  const add = (type: ElementType, extra: Partial<DesignElement> = {}) => {
    const el = makeElement(type, d.width_in, d.height_in, extra)
    setDoc({ ...doc, elements: [...doc.elements, el] })
    setSelected([el.id])
  }
  const remove = () => { if (!selected.length) return; setDoc({ ...doc, elements: doc.elements.filter((e) => !selected.includes(e.id) || e.locked) }); setSelected([]) }
  const duplicate = (els = sel) => {
    const copies = els.map((e) => ({ ...e, id: newId(), x: round3(e.x + 0.1), y: round3(e.y + 0.1), locked: false }))
    setDoc({ ...doc, elements: [...doc.elements, ...copies] }); setSelected(copies.map((c) => c.id))
  }
  const reorder = (dir: 1 | -1 | 'top' | 'bottom') => {
    if (!one) return
    const els = [...doc.elements]
    const i = els.findIndex((e) => e.id === one.id)
    els.splice(i, 1)
    const j = dir === 'top' ? els.length : dir === 'bottom' ? 0 : clamp(i + dir, 0, els.length)
    els.splice(j, 0, one)
    setDoc({ ...doc, elements: els })
  }
  const align = (how: 'h' | 'v') => patchEls(Object.fromEntries(sel.map((e) => [e.id, how === 'h' ? { x: round3((d.width_in - e.w) / 2) } : { y: round3((d.height_in - e.h) / 2) }])))

  // -------------------------------------------------------------- autosave
  const [saveState, setSaveState] = useState<'saved' | 'pending' | 'saving' | 'error'>('saved')
  const lastSaved = useRef(JSON.stringify(pickDoc(template)))
  useEffect(() => {
    if (!canEdit) return
    const json = JSON.stringify(d)
    if (json === lastSaved.current) return
    setSaveState('pending')
    const t = setTimeout(async () => {
      setSaveState('saving')
      const { error } = await supabase.from('name_tag_templates').update({
        name: d.name.trim() || 'Untitled design', category: d.category, width_in: d.width_in, height_in: d.height_in,
        front: d.front as never, back: d.back as never, back_mode: d.back_mode,
      }).eq('id', template.id)
      if (error) { setSaveState('error'); toast.error(`Not saved: ${errorMessage(error)}`); return }
      lastSaved.current = json
      setSaveState('saved')
      void qc.invalidateQueries({ queryKey: ['templates', org.id] })
    }, 900)
    return () => clearTimeout(t)
  }, [d, canEdit, template.id, qc, org.id])
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (saveState !== 'saved') e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [saveState])

  // -------------------------------------------------------------- keyboard shortcuts
  const clip = useRef<DesignElement[]>([])
  const textArea = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [contenteditable=true]')) return
      const mod = e.metaKey || e.ctrlKey
      const k = e.key.toLowerCase()
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) h.redo(); else h.undo(); return }
      if (mod && k === 'y') { e.preventDefault(); h.redo(); return }
      if (readOnly) return
      if (mod && k === 'a') { e.preventDefault(); setSelected(doc.elements.filter((x) => !x.locked && !x.hidden).map((x) => x.id)); return }
      if (!selected.length) return
      if (k === 'delete' || k === 'backspace') { e.preventDefault(); remove() }
      else if (mod && k === 'd') { e.preventDefault(); duplicate() }
      else if (mod && k === 'c') { clip.current = sel }
      else if (mod && k === 'v' && clip.current.length) { e.preventDefault(); duplicate(clip.current) }
      else if (k === 'escape') setSelected([])
      else if (k === 'enter' && one?.type === 'text') { e.preventDefault(); textArea.current?.focus(); textArea.current?.select() }
      else if (mod && k === ']') { e.preventDefault(); reorder(e.shiftKey ? 'top' : 1) }
      else if (mod && k === '[') { e.preventDefault(); reorder(e.shiftKey ? 'bottom' : -1) }
      else if (k.startsWith('arrow')) {
        e.preventDefault()
        const step = e.shiftKey ? 0.1 : 0.01
        const dx = k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0, dy = k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0
        patchEls(Object.fromEntries(sel.filter((x) => !x.locked).map((x) => [x.id, { x: round3(x.x + dx), y: round3(x.y + dy) }])), 'nudge')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // -------------------------------------------------------------- images
  const fileInput = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const uploadImage = async (file: File) => {
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) return toast.error('Use a PNG, JPEG, WebP or SVG image.')
    if (file.size > 5 * 1024 * 1024) return toast.error('Images must be 5 MB or smaller.')
    setUploading(true)
    const ext = file.type === 'image/svg+xml' ? 'svg' : file.type.split('/')[1]
    const path = `${org.id}/${crypto.randomUUID()}.${ext}`
    const { error } = await supabase.storage.from('design-assets').upload(path, file, { contentType: file.type, cacheControl: '31536000' })
    setUploading(false)
    if (error) return toast.error(errorMessage(error))
    const src = supabase.storage.from('design-assets').getPublicUrl(path).data.publicUrl
    const img = await new Promise<HTMLImageElement>((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(i); i.src = src })
    const ratio = img.naturalWidth && img.naturalHeight ? img.naturalHeight / img.naturalWidth : 1
    const w = Math.min(1.2, d.width_in * 0.5)
    add('image', { src, w, h: round3(Math.min(d.height_in * 0.8, w * ratio)), x: round3((d.width_in - w) / 2), y: 0.2 })
  }

  const setSize = (w: number, hh: number) => {
    const W = clamp(w, 1, 11), H = clamp(hh, 1, 11)
    h.commit({ ...d, width_in: W, height_in: H, front: clampToPage(d.front, W, H), back: d.back && clampToPage(d.back, W, H) })
  }

  const status = { saved: 'All changes saved', pending: 'Unsaved changes', saving: 'Saving…', error: 'Save failed' }[saveState]
  return (
    <div className="flex h-full flex-col">
      {/* Top bar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-2">
        <Tooltip content="All designs" side="bottom"><IconButton label="Back to designs" icon={<ArrowLeft className="size-4" />} onClick={() => navigate('/app/design/name-tags')} /></Tooltip>
        <Input aria-label="Design name" value={d.name} disabled={!canEdit} maxLength={120} onChange={(e) => h.commit({ ...d, name: e.target.value }, 'name')} className="w-56 font-medium" />
        <span className={cn('text-xs', saveState === 'error' ? 'text-danger' : 'text-muted')} data-testid="save-status">{canEdit ? status : 'View only'}</span>
        <div className="mx-1 h-5 w-px bg-line" />
        <IconButton label="Undo (Ctrl+Z)" icon={<Undo2 className="size-4" />} disabled={!h.canUndo} onClick={h.undo} />
        <IconButton label="Redo (Ctrl+Shift+Z)" icon={<Redo2 className="size-4" />} disabled={!h.canRedo} onClick={h.redo} />
        <div className="mx-1 h-5 w-px bg-line" />
        <IconButton label="Zoom out" icon={<Minus className="size-4" />} onClick={() => setZoom((z) => clamp(z / 1.2, 0.3, 6))} />
        <button className="w-12 text-center text-xs tabular text-ink-2 hover:text-accent" title="Fit" onClick={() => setZoom(clamp(Math.min((window.innerWidth - 640) / (d.width_in * 96), (window.innerHeight - 220) / (d.height_in * 96)), 0.3, 6))}>{Math.round(zoom * 100)}%</button>
        <IconButton label="Zoom in" icon={<Plus className="size-4" />} onClick={() => setZoom((z) => clamp(z * 1.2, 0.3, 6))} />
        <IconButton label={guides ? 'Snapping on' : 'Snapping off'} icon={<Magnet className={cn('size-4', guides && 'text-accent')} />} onClick={() => setGuides(!guides)} />
        <div className="flex rounded-control border border-line p-0.5" role="tablist" aria-label="Side">
          {(['front', 'back'] as const).map((s) => (
            <button key={s} role="tab" aria-selected={side === s} onClick={() => { setSide(s); setSelected([]) }}
              className={cn('h-6 rounded-[4px] px-2.5 text-xs font-medium capitalize', side === s ? 'bg-accent-soft text-accent-ink' : 'text-muted hover:text-ink')}>{s}</button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <PreviewPicker orgId={org.id} value={student} onChange={setStudent} />
          <Button variant="primary" icon={<Printer className="size-4" />} onClick={() => navigate(`/app/design/print?template=${template.id}`)}>Print</Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Left: insert + layers */}
        <aside className="hidden w-52 shrink-0 flex-col overflow-y-auto border-r border-line bg-surface md:flex">
          <div className="p-2">
            <div className="mb-1.5 px-1 text-[11px] font-semibold tracking-wide text-faint uppercase">Insert</div>
            <div className="grid grid-cols-3 gap-1.5">
              <ToolButton icon={<Type className="size-4" />} label={'Text'} disabled={readOnly} onClick={() => add('text')} testId="add-text" />
              <Menu>
                <MenuTrigger asChild>
                  <button type="button" disabled={readOnly} className="flex flex-col items-center gap-1 rounded-control border border-line bg-surface px-1 py-2 text-[11px] font-medium text-ink-2 hover:border-accent hover:text-accent disabled:opacity-40"><Braces className="size-4" />Field</button>
                </MenuTrigger>
                <MenuContent align="start">
                  <MenuLabel>Insert merge field</MenuLabel>
                  {MERGE_FIELDS.map((f) => <MenuItem key={f.key} onSelect={() => one?.type === 'text' ? patchSel({ text: `${(one as TextEl).text}{{${f.key}}}` } as Partial<TextEl>) : add('text', { text: `{{${f.key}}}` } as Partial<TextEl>)}>{f.label}</MenuItem>)}
                </MenuContent>
              </Menu>
              <ToolButton icon={<Square className="size-4" />} label={'Box'} disabled={readOnly} onClick={() => add('rect')} />
              <ToolButton icon={<Circle className="size-4" />} label={'Ellipse'} disabled={readOnly} onClick={() => add('ellipse')} />
              <ToolButton icon={<Minus className="size-4" />} label={'Line'} disabled={readOnly} onClick={() => add('line')} />
              <ToolButton icon={<ImageIcon className="size-4" />} label={uploading ? '…' : 'Image'} disabled={readOnly} onClick={() => fileInput.current?.click()} />
              <ToolButton icon={<Building2 className="size-4" />} label={'Logo'} disabled={readOnly} onClick={() => add('logo')} />
              <ToolButton icon={<Barcode className="size-4" />} label={'Barcode'} disabled={readOnly} onClick={() => add('barcode')} testId="add-barcode" />
              <ToolButton icon={<QrCode className="size-4" />} label={'QR'} disabled={readOnly} onClick={() => add('qrcode')} />
              <ToolButton icon={<CalendarDays className="size-4" />} label={'Schedule'} disabled={readOnly} onClick={() => add('schedule')} />
            </div>
            <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void uploadImage(f) }} />
          </div>
          <div className="border-t border-line p-2">
            <div className="mb-1 px-1 text-[11px] font-semibold tracking-wide text-faint uppercase">Layers</div>
            {doc.elements.length === 0 && <p className="px-1 text-xs text-muted">Nothing here yet.</p>}
            <ul className="flex flex-col gap-0.5" aria-label="Layers">
              {[...doc.elements].reverse().map((e) => (
                <li key={e.id} className={cn('group flex items-center gap-1 rounded-control px-1.5 py-1 text-xs', selected.includes(e.id) ? 'bg-accent-soft text-accent-ink' : 'hover:bg-subtle')}>
                  <button className={cn('min-w-0 flex-1 truncate text-left', e.hidden && 'text-faint line-through')} onClick={(ev) => setSelected(ev.shiftKey ? [...selected, e.id] : [e.id])}>{elementLabel(e)}</button>
                  {!readOnly && <>
                    <button aria-label={e.hidden ? `Show ${elementLabel(e)}` : `Hide ${elementLabel(e)}`} className="text-faint hover:text-ink" onClick={() => patchEls({ [e.id]: { hidden: !e.hidden } })}>{e.hidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}</button>
                    <button aria-label={e.locked ? `Unlock ${elementLabel(e)}` : `Lock ${elementLabel(e)}`} className="text-faint hover:text-ink" onClick={() => patchEls({ [e.id]: { locked: !e.locked } })}>{e.locked ? <Lock className="size-3.5" /> : <Unlock className="size-3.5 opacity-0 group-hover:opacity-100" />}</button>
                  </>}
                </li>
              ))}
            </ul>
          </div>
        </aside>

        {/* Canvas */}
        <div className="relative min-w-0 flex-1">
          {side === 'back' && d.back_mode === 'schedule' && <div className="absolute top-8 left-1/2 z-10 -translate-x-1/2 rounded-full bg-ink/80 px-3 py-1 text-xs text-white">The back shows each member’s class schedule automatically</div>}
          {side === 'back' && d.back_mode === 'none' && <div className="absolute inset-0 z-10 flex items-center justify-center"><div className="rounded-panel border border-line bg-surface p-4 text-center text-sm shadow-pop"><p className="mb-2">This design is one-sided.</p>
            {canEdit && <div className="flex gap-2"><Button size="sm" onClick={() => h.commit({ ...d, back_mode: 'schedule' })}>Show class schedule on back</Button><Button size="sm" onClick={() => h.commit({ ...d, back_mode: 'design', back: d.back ?? { background: '#ffffff', elements: [] } })}>Design the back</Button></div>}</div></div>}
          <DesignCanvas doc={doc} widthIn={d.width_in} heightIn={d.height_in} ctx={ctx} zoom={zoom} selected={selected} readOnly={readOnly}
            onSelect={setSelected} onChange={(p) => patchEls(p)} showGuides={guides} />
        </div>

        {/* Right: properties */}
        <aside className="w-64 shrink-0 overflow-y-auto border-l border-line bg-surface p-3" aria-label="Properties">
          {readOnly && !canEdit && <Alert tone="info" className="mb-3">You have view-only access.</Alert>}
          {sel.length === 0 ? (
            <div className="flex flex-col gap-3">
              <h2 className="text-sm font-semibold">Design</h2>
              <Field label="Size">
                <Select value={TAG_SIZES.find((s) => s.w === d.width_in && s.h === d.height_in)?.id ?? 'custom'} disabled={!canEdit} onChange={(e) => { const s = TAG_SIZES.find((x) => x.id === e.target.value); if (s) setSize(s.w, s.h) }}>
                  {TAG_SIZES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}<option value="custom">Custom size</option>
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <NumberField label="Width (in)" value={d.width_in} min={1} max={11} disabled={!canEdit} onCommit={(v) => setSize(v, d.height_in)} />
                <NumberField label="Height (in)" value={d.height_in} min={1} max={11} disabled={!canEdit} onCommit={(v) => setSize(d.width_in, v)} />
              </div>
              <ColorInput label={side === 'front' ? 'Front background' : 'Back background'} value={doc.background} disabled={readOnly} onChange={(v) => setDoc({ ...doc, background: v }, 'bg')} />
              <Field label="Back side">
                <Select value={d.back_mode} disabled={!canEdit} onChange={(e) => { const m = e.target.value as BackMode; h.commit({ ...d, back_mode: m, back: m === 'design' ? d.back ?? { background: '#ffffff', elements: [] } : d.back }) }}>
                  <option value="none">None (one-sided)</option><option value="schedule">Member’s class schedule</option><option value="design">Custom design</option>
                </Select>
              </Field>
              <Field label="Category"><Input value={d.category} maxLength={40} disabled={!canEdit} onChange={(e) => h.commit({ ...d, category: e.target.value }, 'cat')} /></Field>
              <div className="rounded-control bg-subtle p-2.5 text-xs text-muted">
                <p className="mb-1 font-medium text-ink-2">Shortcuts</p>
                Delete · Ctrl+D duplicate · Ctrl+C/V · arrows nudge (Shift ×10) · Ctrl+]/[ order · Enter edit text · Shift-click multi-select
              </div>
            </div>
          ) : (
            <Properties key={selected.join()} els={sel} one={one} readOnly={readOnly} patch={patchSel} textArea={textArea}
              onDelete={remove} onDuplicate={() => duplicate()} onOrder={reorder} onAlign={align} />
          )}
        </aside>
      </div>
    </div>
  )
}

function PreviewPicker({ orgId, value, onChange }: { orgId: string; value: (MergeStudent & { id?: string }) | null; onChange: (s: (MergeStudent & { id?: string }) | null) => void }) {
  const [q, setQ] = useState('')
  const list = useStudentSearch(orgId, q)
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button size="sm" icon={<Eye className="size-3.5" />}>{value ? `${value.preferred_name || value.first_name} ${value.last_name}` : 'Sample data'}</Button>
      </MenuTrigger>
      <MenuContent className="w-64">
        <div className="p-1.5" onKeyDown={(e) => e.stopPropagation()}><Input inputSize="sm" placeholder="Preview as a member…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus /></div>
        <MenuItem onSelect={() => onChange(null)}>Sample data (Alex Johnson)</MenuItem>
        {list.data?.map((s) => <MenuItem key={s.id} onSelect={() => onChange(s)}>{s.preferred_name || s.first_name} {s.last_name} <span className="ml-auto font-mono text-xs text-muted">{s.student_code}</span></MenuItem>)}
      </MenuContent>
    </Menu>
  )
}

function NumberField({ label, value, onCommit, min = -20, max = 20, step = 0.01, disabled, suffix }: { label: string; value: number; onCommit: (v: number) => void; min?: number; max?: number; step?: number; disabled?: boolean; suffix?: string }) {
  const [text, setText] = useState(String(round3(value)))
  const [prev, setPrev] = useState(value)
  if (prev !== value) { setPrev(value); setText(String(round3(value))) }
  const commit = () => { const v = Number(text); if (Number.isFinite(v)) onCommit(clamp(v, min, max)); else setText(String(round3(value))) }
  return (
    <Field label={label}>
      <div className="relative">
        <Input inputMode="decimal" value={text} disabled={disabled} onChange={(e) => setText(e.target.value)} onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit()
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const v = clamp(round3(value + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)), min, max); onCommit(v) }
          }} className="pr-7 tabular" />
        {suffix && <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs text-faint">{suffix}</span>}
      </div>
    </Field>
  )
}

function ColorInput({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const [text, setText] = useState(value)
  const [prev, setPrev] = useState(value)
  if (prev !== value) { setPrev(value); setText(value) }
  return (
    <Field label={label}>
      <div className="flex items-center gap-1.5">
        <input type="color" aria-label={`${label} color`} disabled={disabled} value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value)} className="h-8 w-9 shrink-0 cursor-pointer rounded-control border border-line bg-surface p-0.5" />
        <Input value={text} disabled={disabled} maxLength={7} className="font-mono" onChange={(e) => { setText(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value) }} />
      </div>
    </Field>
  )
}

function Properties({ els, one, readOnly, patch, textArea, onDelete, onDuplicate, onOrder, onAlign }: {
  els: DesignElement[]; one: DesignElement | null; readOnly: boolean; patch: (p: Partial<DesignElement>, key?: string) => void
  textArea: React.RefObject<HTMLTextAreaElement | null>
  onDelete: () => void; onDuplicate: () => void; onOrder: (d: 1 | -1 | 'top' | 'bottom') => void; onAlign: (h: 'h' | 'v') => void
}) {
  const p = <T extends DesignElement>(x: Partial<T>, key?: string) => patch(x as Partial<DesignElement>, key)
  return (
    <fieldset disabled={readOnly} className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="truncate text-sm font-semibold">{one ? elementLabel(one) : `${els.length} items`}</h2>
        <div className="flex">
          <IconButton size="sm" label="Duplicate (Ctrl+D)" icon={<Copy className="size-3.5" />} onClick={onDuplicate} />
          <IconButton size="sm" label="Delete" icon={<Trash2 className="size-3.5" />} onClick={onDelete} />
        </div>
      </div>
      <div className="flex gap-1">
        <IconButton size="sm" variant="secondary" label="Center horizontally" icon={<AlignCenterVertical className="size-3.5" />} onClick={() => onAlign('h')} />
        <IconButton size="sm" variant="secondary" label="Center vertically" icon={<AlignCenterHorizontal className="size-3.5" />} onClick={() => onAlign('v')} />
        {one && <>
          <IconButton size="sm" variant="secondary" label="Bring forward" icon={<ArrowUp className="size-3.5" />} onClick={() => onOrder(1)} />
          <IconButton size="sm" variant="secondary" label="Send backward" icon={<ArrowDown className="size-3.5" />} onClick={() => onOrder(-1)} />
        </>}
      </div>
      {one && <>
        <div className="grid grid-cols-2 gap-2">
          <NumberField label="X (in)" value={one.x} onCommit={(v) => p({ x: v })} />
          <NumberField label="Y (in)" value={one.y} onCommit={(v) => p({ y: v })} />
          <NumberField label="Width" value={one.w} min={0.05} max={11} onCommit={(v) => p({ w: v })} />
          <NumberField label="Height" value={one.h} min={0.02} max={11} onCommit={(v) => p({ h: v })} />
          <NumberField label="Rotation °" value={one.rotation} min={-360} max={360} step={1} onCommit={(v) => p({ rotation: v })} />
          <NumberField label="Opacity %" value={Math.round(one.opacity * 100)} min={0} max={100} step={1} onCommit={(v) => p({ opacity: v / 100 })} />
        </div>
        <Field label="Layer name"><Input value={one.name ?? ''} placeholder={elementLabel({ ...one, name: undefined })} maxLength={40} onChange={(e) => p({ name: e.target.value || undefined }, 'name')} /></Field>
      </>}

      {one?.type === 'text' && (() => { const t = one as TextEl; return <>
        <Field label="Text" hint="Use merge fields like {{first_name}}"><Textarea ref={textArea} rows={3} value={t.text} maxLength={500} onChange={(e) => p<TextEl>({ text: e.target.value }, 'text')} aria-label="Text content" /></Field>
        <Field label="Font"><Select value={t.fontFamily} onChange={(e) => p<TextEl>({ fontFamily: e.target.value })}>{FONTS.map((f) => <option key={f} style={{ fontFamily: f }}>{f}</option>)}</Select></Field>
        <div className="grid grid-cols-2 gap-2">
          <NumberField label={t.autoFit ? 'Max size (pt)' : 'Size (pt)'} value={t.fontSize} min={4} max={200} step={1} onCommit={(v) => p<TextEl>({ fontSize: v })} />
          <ColorInput label="Color" value={t.fill} onChange={(v) => p<TextEl>({ fill: v }, 'fill')} />
        </div>
        <div className="flex flex-wrap gap-1">
          <Toggle on={!!t.bold} label="Bold" icon={<Bold className="size-3.5" />} onClick={() => p<TextEl>({ bold: !t.bold })} />
          <Toggle on={!!t.italic} label="Italic" icon={<Italic className="size-3.5" />} onClick={() => p<TextEl>({ italic: !t.italic })} />
          <Toggle on={!!t.underline} label="Underline" icon={<Underline className="size-3.5" />} onClick={() => p<TextEl>({ underline: !t.underline })} />
          <Toggle on={!!t.uppercase} label="Uppercase" icon={<span className="text-[10px] font-bold">AA</span>} onClick={() => p<TextEl>({ uppercase: !t.uppercase })} />
          <Select inputSize="sm" aria-label="Horizontal alignment" value={t.align} onChange={(e) => p<TextEl>({ align: e.target.value as TextEl['align'] })} className="w-20"><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></Select>
          <Select inputSize="sm" aria-label="Vertical alignment" value={t.verticalAlign} onChange={(e) => p<TextEl>({ verticalAlign: e.target.value as TextEl['verticalAlign'] })} className="w-20"><option value="top">Top</option><option value="middle">Middle</option><option value="bottom">Bottom</option></Select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <NumberField label="Line height" value={t.lineHeight} min={0.6} max={3} step={0.05} onCommit={(v) => p<TextEl>({ lineHeight: v })} />
          <NumberField label="Letter spacing" value={t.letterSpacing} min={-5} max={20} step={0.5} onCommit={(v) => p<TextEl>({ letterSpacing: v })} />
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-accent" checked={t.autoFit} onChange={(e) => p<TextEl>({ autoFit: e.target.checked })} />Shrink to fit long names</label>
      </> })()}

      {one && (one.type === 'rect' || one.type === 'ellipse') && <>
        <ColorInput label="Fill" value={one.fill} onChange={(v) => p({ fill: v } as never, 'fill')} />
        <div className="grid grid-cols-2 gap-2">
          <ColorInput label="Border" value={one.stroke} onChange={(v) => p({ stroke: v } as never, 'stroke')} />
          <NumberField label="Border (pt)" value={one.strokeWidth} min={0} max={20} step={0.5} onCommit={(v) => p({ strokeWidth: v } as never)} />
        </div>
        {one.type === 'rect' && <NumberField label="Corner radius (in)" value={one.cornerRadius ?? 0} min={0} max={2} onCommit={(v) => p({ cornerRadius: v } as never)} />}
      </>}
      {one?.type === 'line' && <>
        <div className="grid grid-cols-2 gap-2">
          <ColorInput label="Color" value={one.stroke} onChange={(v) => p({ stroke: v } as never, 'stroke')} />
          <NumberField label="Weight (pt)" value={one.strokeWidth} min={0.25} max={20} step={0.25} onCommit={(v) => p({ strokeWidth: v } as never)} />
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-accent" checked={!!one.dash} onChange={(e) => p({ dash: e.target.checked } as never)} />Dashed</label>
      </>}
      {one && (one.type === 'image' || one.type === 'logo') && <>
        <Field label="Fit"><Select value={one.fit} onChange={(e) => p({ fit: e.target.value } as never)}><option value="contain">Fit inside</option><option value="cover">Fill and crop</option></Select></Field>
        {one.type === 'logo' && <p className="text-xs text-muted">Uses your organization logo from Settings.</p>}
      </>}
      {one && (one.type === 'barcode' || one.type === 'qrcode') && <>
        <Field label="Value" hint="Usually {{barcode}} or {{student_id}}"><Input value={one.value} maxLength={200} onChange={(e) => p({ value: e.target.value } as never, 'value')} className="font-mono" /></Field>
        <ColorInput label="Color" value={one.color} onChange={(v) => p({ color: v } as never, 'color')} />
        {one.type === 'barcode' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-accent" checked={one.showText} onChange={(e) => p({ showText: e.target.checked } as never)} />Show value under bars</label>}
        <p className="text-xs text-muted">Print barcodes at least 1.5 in wide for reliable scanning.</p>
      </>}
      {one?.type === 'schedule' && <>
        <Field label="Title"><Input value={one.title} maxLength={60} onChange={(e) => p({ title: e.target.value } as never, 'title')} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <NumberField label="Text size (pt)" value={one.fontSize} min={5} max={24} step={0.5} onCommit={(v) => p({ fontSize: v } as never)} />
          <ColorInput label="Accent" value={one.accent} onChange={(v) => p({ accent: v } as never, 'accent')} />
        </div>
        <p className="text-xs text-muted">Lists the member’s classes with days, times and rooms.</p>
      </>}
      {els.length > 1 && <p className="text-xs text-muted">Drag any selected item to move them together.</p>}
    </fieldset>
  )
}

function ToolButton({ icon, label, onClick, disabled, testId }: { icon: React.ReactNode; label: string; onClick: () => void; disabled?: boolean; testId?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} data-testid={testId}
      className="flex flex-col items-center gap-1 rounded-control border border-line bg-surface px-1 py-2 text-[11px] font-medium text-ink-2 hover:border-accent hover:text-accent disabled:opacity-40">
      {icon}{label}
    </button>
  )
}

function Toggle({ on, label, icon, onClick }: { on: boolean; label: string; icon: React.ReactNode; onClick: () => void }) {
  return <button type="button" aria-label={label} aria-pressed={on} title={label} onClick={onClick}
    className={cn('flex size-7 items-center justify-center rounded-control border', on ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line text-ink-2 hover:bg-subtle')}>{icon}</button>
}

