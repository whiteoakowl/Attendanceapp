import { useCallback, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Copy, ExternalLink, Eye, ImageUp, KeyRound, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useCurrentOrg } from '@/app/org'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { Alert, Badge, Button, Checkbox, ConfirmModal, Field, FullPageSpinner, IconButton, Input, PageHeader, Panel, SegmentedTabs, Select, Textarea, toast } from '@/design-system'
import { publicFormUrl, useAbsenceForm } from './api'
import { AbsenceFields, FormShell } from './PublicAbsenceForm'
import { formAssetUrl, QUESTION_TYPES, type AbsenceFormSettings, type PublicForm, type Question, type QuestionType } from './types'

const EDITABLE = ['slug', 'published', 'title', 'description', 'show_logo', 'header_image_path', 'primary_color', 'background_color',
  'reason_options', 'require_reason', 'allow_date_range', 'ask_contact_phone', 'questions', 'confirmation_message', 'auto_approve', 'apply_to_classes'] as const
type Draft = Pick<AbsenceFormSettings, (typeof EDITABLE)[number]>
const pick = (f: AbsenceFormSettings): Draft => Object.fromEntries(EDITABLE.map((k) => [k, f[k]])) as Draft

export function AbsenceFormBuilderPage() {
  const me = useCurrentOrg()
  const org = me.organization
  const form = useAbsenceForm(org.id)
  if (form.isLoading || !form.data) return form.error ? <Alert tone="danger">{errorMessage(form.error)}</Alert> : <FullPageSpinner />
  return <Builder key={form.data.updated_at} saved={form.data} orgId={org.id} orgName={org.name} logoPath={org.logo_path} timezone={org.timezone} />
}

function Builder({ saved, orgId, orgName, logoPath, timezone }: { saved: AbsenceFormSettings; orgId: string; orgName: string; logoPath: string | null; timezone: string }) {
  const qc = useQueryClient()
  const [d, setD] = useState<Draft>(() => pick(saved))
  const [tab, setTab] = useState<'content' | 'questions' | 'behavior' | 'sharing'>('content')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [regen, setRegen] = useState(false)
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((p) => ({ ...p, [k]: v }))
  const dirty = JSON.stringify(d) !== JSON.stringify(pick(saved))

  const save = async (patch: Partial<Draft> = d) => {
    if (patch.reason_options) patch = { ...patch, reason_options: patch.reason_options.map((r) => r.trim()).filter(Boolean) }
    setSaving(true); setError(null)
    const { error } = await supabase.rpc('update_absence_form', { org: orgId, patch: patch as never })
    setSaving(false)
    if (error) { setError(errorMessage(error)); return false }
    await qc.invalidateQueries({ queryKey: ['absence-form', orgId] })
    toast.success('Absence form saved')
    return true
  }
  const togglePublish = async () => {
    if (dirty && !(await save(d))) return
    await save({ published: !saved.published })
  }

  const preview: PublicForm = { ...d, organization_name: orgName, logo_path: d.show_logo ? logoPath : null, timezone }
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const previewSearch = useCallback(async (q: string) => {
    const term = q.replace(/[%_,()]/g, '')
    const { data } = await supabase.from('students').select('id, first_name, preferred_name, last_name, grade').eq('organization_id', orgId)
      .is('deleted_at', null).eq('status', 'active').or(`first_name.ilike.${term}%,last_name.ilike.${term}%,preferred_name.ilike.${term}%`).limit(8)
    return (data ?? []).map((s) => ({ id: s.id, label: `${s.preferred_name || s.first_name} ${s.last_name.slice(0, 1)}.`, grade: s.grade }))
  }, [orgId])

  return (
    <>
      <PageHeader title="Absence form" description="Families report absences with your access code. Approved absences mark attendance automatically."
        actions={<>
          <Badge tone={saved.published ? 'success' : 'neutral'} dot>{saved.published ? 'Published' : 'Not published'}</Badge>
          <Button onClick={() => void togglePublish()} loading={saving && !dirty}>{saved.published ? 'Unpublish' : 'Publish'}</Button>
          <Button variant="primary" disabled={!dirty} loading={saving && dirty} onClick={() => void save()}>Save changes</Button>
        </>} />
      {error && <Alert tone="danger" className="mb-3">{error}</Alert>}
      <div className="grid gap-3 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <Panel className="flex flex-col">
          <div className="border-b border-line p-2">
            <SegmentedTabs value={tab} onChange={setTab} items={[{ value: 'content', label: 'Content' }, { value: 'questions', label: 'Questions', count: d.questions.length }, { value: 'behavior', label: 'Behavior' }, { value: 'sharing', label: 'Sharing' }]} />
          </div>
          <div className="flex flex-col gap-3 p-3">
            {tab === 'content' && <ContentTab d={d} set={set} orgId={orgId} />}
            {tab === 'questions' && <QuestionsTab questions={d.questions} onChange={(q) => set('questions', q)} />}
            {tab === 'behavior' && <>
              <Checkbox checked={d.auto_approve} onChange={(e) => set('auto_approve', e.target.checked)} label="Approve submissions automatically (mark students absent immediately)" />
              <Checkbox checked={d.apply_to_classes} onChange={(e) => set('apply_to_classes', e.target.checked)} label="Also mark the student absent in their classes that meet on those days" />
              <Checkbox checked={d.allow_date_range} onChange={(e) => set('allow_date_range', e.target.checked)} label="Allow multi-day absences (up to 31 days)" />
              <Checkbox checked={d.require_reason} onChange={(e) => set('require_reason', e.target.checked)} label="Require a reason" />
              <Checkbox checked={d.ask_contact_phone} onChange={(e) => set('ask_contact_phone', e.target.checked)} label="Ask for a phone number" />
              <Field label="Reasons" hint="One per line">
                <Textarea rows={5} value={d.reason_options.join('\n')} onChange={(e) => set('reason_options', e.target.value.split('\n').slice(0, 20))} />
              </Field>
              <Alert tone="info">A student who already checked in is never marked absent. Duplicate submissions for the same student and dates are ignored.</Alert>
            </>}
            {tab === 'sharing' && <SharingTab saved={saved} d={d} set={set} onRegenerate={() => setRegen(true)} />}
          </div>
        </Panel>
        <div className="min-w-0">
          <div className="mb-1.5 flex items-center gap-2 text-xs font-medium text-muted"><Eye className="size-3.5" />Live preview — submitting is disabled here. Student search shows your real roster.</div>
          <div className="overflow-hidden rounded-panel border border-line">
            <FormShell form={preview}>
              <AbsenceFields form={preview} today={today} onSearch={previewSearch} onSubmit={() => toast.info('Preview only — nothing was submitted.')} />
            </FormShell>
          </div>
        </div>
      </div>
      <ConfirmModal open={regen} onOpenChange={setRegen} title="Generate a new access code?" danger confirmLabel="Generate new code"
        description="The current code stops working immediately. Families will need the new code to submit absences."
        onConfirm={async () => {
          const { error } = await supabase.rpc('regenerate_absence_code', { org: orgId })
          if (error) return toast.error(errorMessage(error))
          setRegen(false); toast.success('New access code generated')
          await qc.invalidateQueries({ queryKey: ['absence-form', orgId] })
        }} />
    </>
  )
}

function ContentTab({ d, set, orgId }: { d: Draft; set: <K extends keyof Draft>(k: K, v: Draft[K]) => void; orgId: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const upload = async (file: File) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return toast.error('Use a PNG, JPEG or WebP image.')
    if (file.size > 3 * 1024 * 1024) return toast.error('Image must be 3 MB or smaller.')
    setUploading(true)
    const path = `${orgId}/absence-header-${Date.now()}.${file.type.split('/')[1]}`
    const { error } = await supabase.storage.from('form-assets').upload(path, file, { contentType: file.type, cacheControl: '31536000' })
    setUploading(false)
    if (error) return toast.error(errorMessage(error))
    set('header_image_path', path)
  }
  return <>
    <Field label="Title" required><Input value={d.title} maxLength={120} onChange={(e) => set('title', e.target.value)} /></Field>
    <Field label="Description" hint="Shown under the title"><Textarea rows={3} maxLength={2000} value={d.description} onChange={(e) => set('description', e.target.value)} /></Field>
    <Field label="Header image">
      <div className="flex items-center gap-2">
        <div className="flex h-12 w-24 items-center justify-center overflow-hidden rounded-control border border-line bg-subtle">
          {d.header_image_path ? <img src={formAssetUrl(d.header_image_path)!} alt="" className="size-full object-cover" /> : <ImageUp className="size-4 text-faint" />}
        </div>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f) }} />
        <Button size="sm" loading={uploading} onClick={() => input.current?.click()}>{d.header_image_path ? 'Replace' : 'Upload'}</Button>
        {d.header_image_path && <Button size="sm" variant="danger-ghost" onClick={() => set('header_image_path', null)}>Remove</Button>}
      </div>
    </Field>
    <Checkbox checked={d.show_logo} onChange={(e) => set('show_logo', e.target.checked)} label="Show organization logo" />
    <div className="grid grid-cols-2 gap-2">
      <ColorField label="Button color" value={d.primary_color} onChange={(v) => set('primary_color', v)} />
      <ColorField label="Background" value={d.background_color} onChange={(v) => set('background_color', v)} />
    </div>
    <Field label="Confirmation message" hint="Shown after a successful submission"><Textarea rows={3} maxLength={1000} value={d.confirmation_message} onChange={(e) => set('confirmation_message', e.target.value)} /></Field>
  </>
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value)
  return (
    <Field label={label}>
      <div className="flex items-center gap-1.5">
        <input type="color" aria-label={`${label} picker`} value={value} onChange={(e) => { onChange(e.target.value); setText(e.target.value) }} className="h-8 w-9 cursor-pointer rounded-control border border-line bg-surface p-0.5" />
        <Input value={text} maxLength={7} className="font-mono" onChange={(e) => { setText(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value) }} />
      </div>
    </Field>
  )
}

function QuestionsTab({ questions, onChange }: { questions: Question[]; onChange: (q: Question[]) => void }) {
  const update = (i: number, patch: Partial<Question>) => onChange(questions.map((q, j) => (j === i ? { ...q, ...patch } : q)))
  const move = (i: number, dir: -1 | 1) => { const n = [...questions]; const [x] = n.splice(i, 1); n.splice(i + dir, 0, x!); onChange(n) }
  return <>
    <p className="text-sm text-muted">Student, date, reason, details and contact fields are always included. Add your own questions below.</p>
    {questions.map((q, i) => (
      <div key={q.id} className="rounded-control border border-line p-2.5">
        <div className="flex items-center gap-1">
          <span className="w-5 text-xs text-faint tabular">{i + 1}</span>
          <Input inputSize="sm" aria-label={`Question ${i + 1}`} placeholder="Question" value={q.label} maxLength={200} onChange={(e) => update(i, { label: e.target.value })} />
          <IconButton size="sm" label="Move up" disabled={i === 0} icon={<ArrowUp className="size-3.5" />} onClick={() => move(i, -1)} />
          <IconButton size="sm" label="Move down" disabled={i === questions.length - 1} icon={<ArrowDown className="size-3.5" />} onClick={() => move(i, 1)} />
          <IconButton size="sm" label="Delete question" icon={<Trash2 className="size-3.5" />} onClick={() => onChange(questions.filter((_, j) => j !== i))} />
        </div>
        <div className="mt-2 flex items-center gap-3 pl-6">
          <Select inputSize="sm" aria-label="Question type" value={q.type} onChange={(e) => update(i, { type: e.target.value as QuestionType, options: e.target.value === 'select' ? (q.options?.length ? q.options : ['Option 1']) : undefined })} className="w-36">
            {Object.entries(QUESTION_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" className="accent-accent" checked={q.required} onChange={(e) => update(i, { required: e.target.checked })} />Required</label>
        </div>
        {q.type === 'select' && (
          <div className="mt-2 pl-6"><Textarea rows={3} aria-label="Options" placeholder="One option per line" value={(q.options ?? []).join('\n')} onChange={(e) => update(i, { options: e.target.value.split('\n').slice(0, 30) })} /></div>
        )}
      </div>
    ))}
    {questions.some((q) => !q.label.trim()) && <Alert tone="warning">Every question needs a label before you save.</Alert>}
    <Button icon={<Plus className="size-4" />} disabled={questions.length >= 20} onClick={() => onChange([...questions, { id: `q${Date.now().toString(36)}`, label: '', type: 'short_text', required: false }])}>Add question</Button>
  </>
}

function SharingTab({ saved, d, set, onRegenerate }: { saved: AbsenceFormSettings; d: Draft; set: <K extends keyof Draft>(k: K, v: Draft[K]) => void; onRegenerate: () => void }) {
  const url = publicFormUrl(saved.slug)
  const copy = (text: string, what: string) => navigator.clipboard.writeText(text).then(() => toast.success(`${what} copied`), () => toast.error('Could not copy'))
  return <>
    {!saved.published && <Alert tone="warning">The form is not published. The link shows “not available” until you publish it.</Alert>}
    <Field label="Public link">
      <div className="flex gap-1.5">
        <Input readOnly value={url} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
        <IconButton label="Copy link" variant="secondary" icon={<Copy className="size-3.5" />} onClick={() => copy(url, 'Link')} />
        <a href={url} target="_blank" rel="noreferrer"><IconButton label="Open form" variant="secondary" icon={<ExternalLink className="size-3.5" />} /></a>
      </div>
    </Field>
    <Field label="Link name" hint="Lowercase letters, numbers and dashes. Changing it breaks the old link.">
      <Input value={d.slug} maxLength={80} onChange={(e) => set('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} />
    </Field>
    <div className="rounded-control border border-line p-3">
      <div className="mb-1 flex items-center gap-1.5 text-sm font-semibold"><KeyRound className="size-4" />Access code</div>
      <p className="mb-2 text-xs text-muted">Share this with families. The form asks for it before showing anything else, and student names are only searchable after it is entered.</p>
      <div className="flex items-center gap-2">
        <code data-testid="access-code" className={cn('rounded-control bg-subtle px-3 py-1.5 font-mono text-lg font-semibold tracking-[0.25em]')}>{saved.access_code}</code>
        <IconButton label="Copy code" variant="secondary" icon={<Copy className="size-3.5" />} onClick={() => copy(saved.access_code ?? '', 'Access code')} />
        <Button size="sm" variant="ghost" icon={<RefreshCw className="size-3.5" />} onClick={onRegenerate}>New code</Button>
      </div>
    </div>
  </>
}
