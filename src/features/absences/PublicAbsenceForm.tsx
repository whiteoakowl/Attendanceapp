import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { CalendarDays, CheckCircle2, Loader2, Lock, Search, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { publicLogoUrl } from '@/lib/supabase'
import { formAssetUrl, onColor, RELATIONSHIPS, type PublicForm } from './types'

export interface StudentOption { id: string; label: string; grade: string | null }
export interface AbsenceValues {
  student: StudentOption | null
  start_date: string
  end_date: string
  multi: boolean
  reason: string
  details: string
  submitter_name: string
  submitter_email: string
  submitter_phone: string
  submitter_relationship: string
  answers: Record<string, string | boolean>
}

const field = 'h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-[15px] text-slate-900 outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand-ring)]'

export function FormShell({ form, children }: { form: Pick<PublicForm, 'primary_color' | 'background_color' | 'header_image_path' | 'logo_path' | 'organization_name' | 'title' | 'description'>; children: ReactNode }) {
  const header = formAssetUrl(form.header_image_path)
  const logo = publicLogoUrl(form.logo_path)
  const style = { '--brand': form.primary_color, '--brand-ring': `${form.primary_color}33`, '--on-brand': onColor(form.primary_color), background: form.background_color } as CSSProperties
  return (
    <div style={style} className="min-h-full px-3 py-6 sm:py-10">
      <div className="mx-auto max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {header ? <img src={header} alt="" className="h-36 w-full object-cover sm:h-44" /> : <div className="h-2" style={{ background: form.primary_color }} />}
        <div className="px-5 pt-5 pb-6 sm:px-7">
          <div className="mb-4 flex items-center gap-3">
            {logo && <img src={logo} alt="" className="size-12 rounded-lg object-contain" />}
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-slate-500">{form.organization_name}</div>
              <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{form.title}</h1>
            </div>
          </div>
          {form.description && <p className="mb-5 text-[15px] whitespace-pre-line text-slate-600">{form.description}</p>}
          {children}
        </div>
      </div>
      <p className="mt-4 text-center text-xs text-slate-500">Information you submit is shared only with {form.organization_name}.</p>
    </div>
  )
}

export function BrandButton({ loading, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) {
  return (
    <button {...rest} disabled={rest.disabled || loading}
      className={cn('inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg px-4 text-[15px] font-semibold transition-opacity disabled:opacity-60', rest.className)}
      style={{ background: 'var(--brand)', color: 'var(--on-brand)' }}>
      {loading && <Loader2 className="size-4 animate-spin" />}{children}
    </button>
  )
}

function Label({ children, required, htmlFor }: { children: ReactNode; required?: boolean; htmlFor?: string }) {
  return <label htmlFor={htmlFor} className="mb-1 block text-sm font-medium text-slate-800">{children}{required && <span className="text-red-600" aria-hidden> *</span>}</label>
}
const Err = ({ msg }: { msg?: string }) => (msg ? <p className="mt-1 text-sm text-red-600" role="alert">{msg}</p> : null)

export function CodeStep({ onUnlock, busy, error }: { onUnlock: (code: string) => void; busy?: boolean; error?: string | null }) {
  const [code, setCode] = useState('')
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (code.trim()) onUnlock(code) }} className="flex flex-col gap-3">
      <div className="flex items-center gap-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-600"><Lock className="size-4 shrink-0" />Enter the access code your organization shared with families.</div>
      <div>
        <Label htmlFor="access-code" required>Access code</Label>
        <input id="access-code" className={cn(field, 'font-mono tracking-[0.3em] uppercase')} autoComplete="off" autoCapitalize="characters" spellCheck={false}
          value={code} maxLength={12} onChange={(e) => setCode(e.target.value)} />
        <Err msg={error ?? undefined} />
      </div>
      <BrandButton type="submit" loading={busy} disabled={!code.trim()}>Continue</BrandButton>
    </form>
  )
}

export function emptyValues(today: string): AbsenceValues {
  return { student: null, start_date: today, end_date: today, multi: false, reason: '', details: '', submitter_name: '', submitter_email: '', submitter_phone: '', submitter_relationship: '', answers: {} }
}

export function validate(form: PublicForm, v: AbsenceValues, today: string) {
  const e: Record<string, string> = {}
  if (!v.student) e.student = 'Choose the student'
  if (!v.start_date) e.start_date = 'Choose a date'
  else if (v.start_date < addDaysIso(today, -7)) e.start_date = 'Date is too far in the past'
  if (v.multi && form.allow_date_range) {
    if (!v.end_date || v.end_date < v.start_date) e.end_date = 'End date must be on or after the start date'
    else if (daysBetween(v.start_date, v.end_date) > 30) e.end_date = 'At most 31 days'
  }
  if (form.require_reason && !v.reason) e.reason = 'Choose a reason'
  if (!v.submitter_name.trim()) e.submitter_name = 'Enter your name'
  if (v.submitter_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.submitter_email)) e.submitter_email = 'Enter a valid email'
  if (v.submitter_phone && v.submitter_phone.replace(/\D/g, '').length < 10) e.submitter_phone = 'Enter a valid phone number'
  for (const q of form.questions) {
    const a = v.answers[q.id]
    if (q.required && (a === undefined || a === '' || a === false)) e[`q_${q.id}`] = 'Required'
  }
  return e
}
export const addDaysIso = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)

export function AbsenceFields({ form, today, onSearch, onSubmit, busy, serverError, captcha }: {
  form: PublicForm
  today: string
  onSearch: (q: string) => Promise<StudentOption[]>
  onSubmit: (v: AbsenceValues) => void
  busy?: boolean
  serverError?: string | null
  captcha?: ReactNode
}) {
  const [v, setV] = useState<AbsenceValues>(() => emptyValues(today))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = <K extends keyof AbsenceValues>(k: K, val: AbsenceValues[K]) => setV((p) => ({ ...p, [k]: val }))
  const submit = () => {
    const e = validate(form, v, today)
    setErrors(e)
    if (Object.keys(e).length === 0) onSubmit(v)
    else document.getElementById(`f-${Object.keys(e)[0]}`)?.focus()
  }
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); submit() }} className="flex flex-col gap-4">
      <div>
        <Label htmlFor="f-student" required>Student</Label>
        <StudentPicker value={v.student} onChange={(s) => set('student', s)} onSearch={onSearch} />
        <Err msg={errors.student} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="f-start_date" required>{v.multi ? 'First day absent' : 'Date of absence'}</Label>
          <input id="f-start_date" type="date" className={field} value={v.start_date} min={addDaysIso(today, -7)} onChange={(e) => set('start_date', e.target.value)} />
          <Err msg={errors.start_date} />
        </div>
        {form.allow_date_range && v.multi && (
          <div>
            <Label htmlFor="f-end_date" required>Last day absent</Label>
            <input id="f-end_date" type="date" className={field} value={v.end_date} min={v.start_date} onChange={(e) => set('end_date', e.target.value)} />
            <Err msg={errors.end_date} />
          </div>
        )}
      </div>
      {form.allow_date_range && (
        <label className="-mt-2 flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" className="size-4 accent-[var(--brand)]" checked={v.multi} onChange={(e) => setV((p) => ({ ...p, multi: e.target.checked, end_date: p.start_date }))} />More than one day
        </label>
      )}
      {(form.reason_options.length > 0 || form.require_reason) && (
        <div>
          <Label required={form.require_reason}>Reason</Label>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Reason" id="f-reason" tabIndex={-1}>
            {form.reason_options.map((r) => (
              <button type="button" key={r} role="radio" aria-checked={v.reason === r} onClick={() => set('reason', v.reason === r ? '' : r)}
                className={cn('h-9 rounded-full border px-3.5 text-sm font-medium', v.reason === r ? 'border-[var(--brand)] bg-[var(--brand-ring)] text-slate-900' : 'border-slate-300 text-slate-700 hover:bg-slate-50')}>{r}</button>
            ))}
          </div>
          <Err msg={errors.reason} />
        </div>
      )}
      <div>
        <Label htmlFor="f-details">Additional details</Label>
        <textarea id="f-details" rows={3} maxLength={2000} className={cn(field, 'h-auto py-2')} value={v.details} onChange={(e) => set('details', e.target.value)} />
      </div>
      {form.questions.map((q) => (
        <div key={q.id}>
          {q.type !== 'checkbox' && <Label htmlFor={`f-q_${q.id}`} required={q.required}>{q.label}</Label>}
          {q.type === 'short_text' && <input id={`f-q_${q.id}`} className={field} maxLength={500} value={String(v.answers[q.id] ?? '')} onChange={(e) => set('answers', { ...v.answers, [q.id]: e.target.value })} />}
          {q.type === 'long_text' && <textarea id={`f-q_${q.id}`} rows={3} maxLength={2000} className={cn(field, 'h-auto py-2')} value={String(v.answers[q.id] ?? '')} onChange={(e) => set('answers', { ...v.answers, [q.id]: e.target.value })} />}
          {q.type === 'date' && <input id={`f-q_${q.id}`} type="date" className={field} value={String(v.answers[q.id] ?? '')} onChange={(e) => set('answers', { ...v.answers, [q.id]: e.target.value })} />}
          {q.type === 'select' && (
            <select id={`f-q_${q.id}`} className={field} value={String(v.answers[q.id] ?? '')} onChange={(e) => set('answers', { ...v.answers, [q.id]: e.target.value })}>
              <option value="">Choose…</option>{q.options?.map((o) => <option key={o}>{o}</option>)}
            </select>
          )}
          {q.type === 'checkbox' && (
            <label className="flex items-start gap-2 text-sm text-slate-800">
              <input id={`f-q_${q.id}`} type="checkbox" className="mt-0.5 size-4 accent-[var(--brand)]" checked={v.answers[q.id] === true} onChange={(e) => set('answers', { ...v.answers, [q.id]: e.target.checked })} />
              <span>{q.label}{q.required && <span className="text-red-600" aria-hidden> *</span>}</span>
            </label>
          )}
          {q.help && <p className="mt-1 text-xs text-slate-500">{q.help}</p>}
          <Err msg={errors[`q_${q.id}`]} />
        </div>
      ))}
      <fieldset className="grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold text-slate-900">Your information</legend>
        <div>
          <Label htmlFor="f-submitter_name" required>Your name</Label>
          <input id="f-submitter_name" className={field} autoComplete="name" maxLength={120} value={v.submitter_name} onChange={(e) => set('submitter_name', e.target.value)} />
          <Err msg={errors.submitter_name} />
        </div>
        <div>
          <Label htmlFor="f-submitter_relationship">Relationship</Label>
          <select id="f-submitter_relationship" className={field} value={v.submitter_relationship} onChange={(e) => set('submitter_relationship', e.target.value)}>
            <option value="">Choose…</option>{RELATIONSHIPS.map((r) => <option key={r}>{r}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor="f-submitter_email">Email</Label>
          <input id="f-submitter_email" type="email" className={field} autoComplete="email" maxLength={254} value={v.submitter_email} onChange={(e) => set('submitter_email', e.target.value)} />
          <Err msg={errors.submitter_email} />
        </div>
        {form.ask_contact_phone && (
          <div>
            <Label htmlFor="f-submitter_phone">Phone</Label>
            <input id="f-submitter_phone" type="tel" className={field} autoComplete="tel" maxLength={32} value={v.submitter_phone} onChange={(e) => set('submitter_phone', e.target.value)} />
            <Err msg={errors.submitter_phone} />
          </div>
        )}
      </fieldset>
      {captcha}
      {serverError && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{serverError}</p>}
      <BrandButton type="submit" loading={busy}>Submit absence</BrandButton>
    </form>
  )
}

function StudentPicker({ value, onChange, onSearch }: { value: StudentOption | null; onChange: (s: StudentOption | null) => void; onSearch: (q: string) => Promise<StudentOption[]> }) {
  const [q, setQ] = useState('')
  const [list, setList] = useState<StudentOption[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [active, setActive] = useState(0)
  const seq = useRef(0)
  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) return
    const id = ++seq.current
    const t = setTimeout(() => {
      setLoading(true)
      onSearch(term).then((r) => { if (id === seq.current) { setList(r); setActive(0) } }).catch(() => undefined).finally(() => { if (id === seq.current) setLoading(false) })
    }, 200)
    return () => clearTimeout(t)
  }, [q, onSearch])
  const shown = useMemo(() => (q.trim().length < 2 ? [] : list), [q, list])

  if (value) {
    return (
      <div className="flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 text-[15px]">
        <CheckCircle2 className="size-4 text-[var(--brand)]" /><span className="flex-1 font-medium text-slate-900">{value.label}</span>
        {value.grade && <span className="text-sm text-slate-500">Grade {value.grade}</span>}
        <button type="button" aria-label="Change student" onClick={() => { onChange(null); setQ('') }} className="rounded p-1 text-slate-500 hover:bg-slate-200"><X className="size-4" /></button>
      </div>
    )
  }
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
      <input id="f-student" role="combobox" aria-expanded={open && shown.length > 0} aria-controls="student-list" aria-autocomplete="list" autoComplete="off"
        className={cn(field, 'pl-9')} placeholder="Start typing the student's name" value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, shown.length - 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
          if (e.key === 'Enter' && shown[active]) { e.preventDefault(); onChange(shown[active]!) }
        }} />
      {loading && <Loader2 className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-slate-400" />}
      {open && q.trim().length >= 2 && (
        <ul id="student-list" role="listbox" className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          {shown.length === 0 && !loading && <li className="px-3 py-2 text-sm text-slate-500">No matching students. Check the spelling or contact the office.</li>}
          {shown.map((s, i) => (
            <li key={s.id} role="option" aria-selected={i === active} onMouseDown={(e) => { e.preventDefault(); onChange(s) }}
              className={cn('flex cursor-pointer items-center justify-between px-3 py-2 text-[15px]', i === active ? 'bg-slate-100' : '')}>
              <span>{s.label}</span>{s.grade && <span className="text-sm text-slate-500">Grade {s.grade}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function Confirmation({ message, duplicate, pending, onAnother }: { message: string; duplicate?: boolean; pending?: boolean; onAnother: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 py-4 text-center" role="status">
      <CheckCircle2 className="size-12" style={{ color: 'var(--brand)' }} />
      <h2 className="text-lg font-semibold text-slate-900">{duplicate ? 'We already have this absence' : 'Absence submitted'}</h2>
      <p className="text-[15px] whitespace-pre-line text-slate-600">{duplicate ? 'An absence for this student and these dates was already reported, so nothing new was added.' : message}</p>
      {pending && !duplicate && <p className="text-sm text-slate-500">Staff will review it shortly.</p>}
      <button type="button" onClick={onAnother} className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--brand)' }}><CalendarDays className="size-4" />Report another absence</button>
    </div>
  )
}
