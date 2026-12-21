import { useMemo, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, KeyRound, MonitorPlay } from 'lucide-react'
import { useCurrentOrg } from '@/app/org'
import { publicLogoUrl, supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/cn'
import { Alert, Badge, Button, Checkbox, EmptyState, Field, FullPageSpinner, Input, PageHeader, Panel, SegmentedTabs, Select, toast } from '@/design-system'
import { useClasses } from '@/features/members/api'
import { toDb, useKiosk, useKiosks } from './api'
import { KioskScreen, type KioskStep } from './KioskScreen'
import { DEFAULT_CONTENT, KIOSK_TEMPLATES, type KioskContent, type KioskInput, type KioskRow, type KioskSettings, type KioskTheme, type ScanResult } from './types'
import { MODE_LABEL } from './util'

/** /app/kiosk/designer — choose which kiosk to design. */
export function KioskDesignerIndexPage() {
  const org = useCurrentOrg().organization
  const kiosks = useKiosks(org.id)
  if (kiosks.isLoading) return <FullPageSpinner />
  if (kiosks.data?.length === 1) return <Navigate to={kiosks.data[0]!.id} replace />
  return (
    <>
      <PageHeader title="Kiosk designer" description="Choose a kiosk to design." />
      {!kiosks.data?.length ? (
        <Panel><EmptyState icon={<MonitorPlay className="size-6" />} title="No kiosks yet" description="Create a kiosk in Kiosk Dashboard first."
          action={<Link to="/app/kiosk" className="text-sm font-medium text-accent hover:underline">Go to Kiosk Dashboard</Link>} /></Panel>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {kiosks.data.map((k) => (
            <Link key={k.id} to={k.id} className="flex items-center gap-3 rounded-panel border border-line bg-surface p-2.5 hover:border-line-strong">
              <span className="h-12 w-16 shrink-0 rounded-[4px] border border-black/5" style={{ background: k.layout === 'split' ? `linear-gradient(90deg, ${k.theme.primary} 40%, ${k.theme.background} 40%)` : k.theme.background }} />
              <span className="min-w-0"><span className="block truncate font-medium">{k.name}</span><span className="block text-xs text-muted">{MODE_LABEL[k.mode]}</span></span>
            </Link>
          ))}
        </div>
      )}
    </>
  )
}

/** /app/kiosk/designer/:id */
export function KioskDesignerPage() {
  const { id } = useParams()
  const kiosk = useKiosk(id)
  if (kiosk.isLoading) return <FullPageSpinner />
  if (!kiosk.data) return <Alert tone="danger">{kiosk.error ? errorMessage(kiosk.error) : 'Kiosk not found.'}</Alert>
  return <Designer key={kiosk.data.id} saved={kiosk.data} />
}

type Tab = 'look' | 'text' | 'behavior' | 'security'
type PreviewState = 'start' | 'entering' | 'success' | 'warning' | 'error' | 'offline'
const FRAMES = { tablet: { label: 'Tablet', ratio: 4 / 3 }, portrait: { label: 'Portrait', ratio: 3 / 4 }, wide: { label: 'Wide screen', ratio: 16 / 9 } } as const

const pick = (k: KioskRow): KioskSettings => ({
  name: k.name, template: k.template, layout: k.layout, mode: k.mode, class_id: k.class_id, inputs: k.inputs, name_format: k.name_format,
  idle_seconds: k.idle_seconds, result_seconds: k.result_seconds, sound: k.sound, is_active: k.is_active, theme: k.theme, content: k.content,
})

function Designer({ saved }: { saved: KioskRow }) {
  const me = useCurrentOrg()
  const org = me.organization
  const qc = useQueryClient()
  const classes = useClasses(org.id)
  const [d, setD] = useState<KioskSettings>(() => pick(saved))
  const [tab, setTab] = useState<Tab>('look')
  const [state, setState] = useState<PreviewState>('start')
  const [frame, setFrame] = useState<keyof typeof FRAMES>('tablet')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dirty = JSON.stringify(d) !== JSON.stringify(pick(saved))
  const set = <K extends keyof KioskSettings>(k: K, v: KioskSettings[K]) => setD((p) => ({ ...p, [k]: v }))
  const setTheme = <K extends keyof KioskTheme>(k: K, v: KioskTheme[K]) => setD((p) => ({ ...p, theme: { ...p.theme, [k]: v } }))
  const setContent = <K extends keyof KioskContent>(k: K, v: KioskContent[K]) => setD((p) => ({ ...p, content: { ...p.content, [k]: v } }))

  const save = async () => {
    if (!d.name.trim()) { setError('Enter a kiosk name'); return }
    if (!d.inputs.length) { setError('Choose at least one way to enter an ID'); return }
    setSaving(true); setError(null)
    const { error } = await supabase.from('kiosks').update(toDb({ ...d, name: d.name.trim() })).eq('id', saved.id)
    setSaving(false)
    if (error) return setError(errorMessage(error))
    toast.success('Kiosk saved. Paired devices pick up changes within 5 minutes or on restart.')
    await Promise.all([qc.invalidateQueries({ queryKey: ['kiosk', saved.id] }), qc.invalidateQueries({ queryKey: ['kiosks', org.id] }), qc.invalidateQueries({ queryKey: ['kiosk-overview', org.id] })])
  }

  const applyTemplate = (key: string) => {
    const t = KIOSK_TEMPLATES.find((x) => x.key === key)
    if (t) setD((p) => ({ ...p, ...t.settings, template: t.key }))
  }

  const className = classes.data?.find((c) => c.id === d.class_id)?.name ?? null
  const view = useMemo(() => ({
    layout: d.layout, mode: d.mode, inputs: d.inputs, theme: d.theme, content: d.content, organization_name: org.name,
    logoUrl: publicLogoUrl(org.logo_path), class_name: className, timezone: org.timezone,
  }), [d, org, className])
  const sample = SAMPLE_RESULTS[state]
  const step: KioskStep = sample ? 'result' : state === 'entering' || d.mode !== 'choose' ? 'enter' : 'choose'
  const ratio = FRAMES[frame].ratio

  return (
    <>
      <PageHeader title={<span className="flex items-center gap-2"><Link to="/app/kiosk" aria-label="Back to kiosks" className="text-muted hover:text-ink"><ArrowLeft className="size-4" /></Link>{saved.name}</span>}
        description="Design what people see. Changes apply to every device paired with this kiosk."
        actions={<>
          <Badge tone={saved.is_active ? 'success' : 'neutral'} dot>{saved.is_active ? 'On' : 'Off'}</Badge>
          <Button variant="primary" disabled={!dirty} loading={saving} onClick={() => void save()}>Save changes</Button>
        </>} />
      {error && <Alert tone="danger" className="mb-3">{error}</Alert>}
      <div className="grid gap-3 xl:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        <Panel className="flex min-w-0 flex-col">
          <div className="border-b border-line p-2">
            <SegmentedTabs value={tab} onChange={setTab} items={[{ value: 'look', label: 'Look' }, { value: 'text', label: 'Text' }, { value: 'behavior', label: 'Behavior' }, { value: 'security', label: 'Exit PIN' }]} />
          </div>
          <div className="flex flex-col gap-3 p-3">
            {tab === 'look' && <>
              <Field label="Kiosk name" required><Input value={d.name} maxLength={80} onChange={(e) => set('name', e.target.value)} /></Field>
              <Field label="Template" hint="Applies a layout, colors and behavior. Your text is replaced with the template's.">
                <Select aria-label="Template" value="" onChange={(e) => applyTemplate(e.target.value)}>
                  <option value="">Apply a template…</option>
                  {KIOSK_TEMPLATES.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
                </Select>
              </Field>
              <Field label="Layout">
                <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Layout">
                  {(['centered', 'split', 'minimal'] as const).map((l) => (
                    <button key={l} type="button" role="radio" aria-checked={d.layout === l} onClick={() => set('layout', l)}
                      className={cn('flex flex-col items-center gap-1 rounded-control border p-2 text-xs font-medium capitalize', d.layout === l ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line hover:border-line-strong')}>
                      <LayoutIcon layout={l} />{l}
                    </button>
                  ))}
                </div>
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <ColorField label="Accent" value={d.theme.primary} onChange={(v) => setTheme('primary', v)} />
                <ColorField label="Background" value={d.theme.background} onChange={(v) => setTheme('background', v)} />
                <ColorField label="Panels & keys" value={d.theme.surface} onChange={(v) => setTheme('surface', v)} />
                <ColorField label="Text" value={d.theme.text} onChange={(v) => setTheme('text', v)} />
              </div>
              <ContrastNote theme={d.theme} />
              <div className="grid grid-cols-2 gap-2">
                <Field label="Corners">
                  <Select value={d.theme.corners} onChange={(e) => setTheme('corners', e.target.value as KioskTheme['corners'])}>
                    <option value="soft">Rounded</option><option value="crisp">Square</option>
                  </Select>
                </Field>
                <Field label={`Text size · ${Math.round(d.theme.scale * 100)}%`}>
                  <input type="range" min={0.8} max={1.3} step={0.05} value={d.theme.scale} aria-label="Text size" className="mt-2 w-full accent-[var(--color-accent)]"
                    onChange={(e) => setTheme('scale', Number(e.target.value))} />
                </Field>
              </div>
              <Checkbox checked={d.content.show_logo} onChange={(e) => setContent('show_logo', e.target.checked)} label={org.logo_path ? 'Show organization logo' : 'Show organization logo (upload one in Settings → Organization)'} />
              <Checkbox checked={d.content.show_clock} onChange={(e) => setContent('show_clock', e.target.checked)} label="Show clock" />
            </>}

            {tab === 'text' && <>
              <Field label="Title"><Input value={d.content.title} maxLength={60} onChange={(e) => setContent('title', e.target.value)} /></Field>
              <Field label="Subtitle"><Input value={d.content.subtitle} maxLength={100} onChange={(e) => setContent('subtitle', e.target.value)} /></Field>
              <Field label="Instructions"><Input value={d.content.prompt} maxLength={100} onChange={(e) => setContent('prompt', e.target.value)} /></Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Check-in button"><Input value={d.content.in_label} maxLength={24} onChange={(e) => setContent('in_label', e.target.value)} /></Field>
                <Field label="Check-out button"><Input value={d.content.out_label} maxLength={24} onChange={(e) => setContent('out_label', e.target.value)} /></Field>
              </div>
              <Field label="After checking in" hint="{{name}} is replaced with the member's name."><Input value={d.content.success_in} maxLength={100} onChange={(e) => setContent('success_in', e.target.value)} /></Field>
              <Field label="After checking out"><Input value={d.content.success_out} maxLength={100} onChange={(e) => setContent('success_out', e.target.value)} /></Field>
              <Field label="Footer"><Input value={d.content.footer} maxLength={100} onChange={(e) => setContent('footer', e.target.value)} /></Field>
              <Button size="sm" variant="ghost" className="self-start" onClick={() => setD((p) => ({ ...p, content: { ...DEFAULT_CONTENT, show_logo: p.content.show_logo, show_clock: p.content.show_clock } }))}>Reset text to defaults</Button>
            </>}

            {tab === 'behavior' && <>
              <Field label="What people do here">
                <Select aria-label="What people do here" value={d.mode} onChange={(e) => set('mode', e.target.value as KioskSettings['mode'])}>
                  <option value="in">Check in only</option><option value="out">Check out only</option><option value="choose">Choose check in or check out</option>
                </Select>
              </Field>
              <Field label="Records attendance for" hint="Overall group attendance and class attendance are recorded separately.">
                <Select aria-label="Records attendance for" value={d.class_id ?? ''} onChange={(e) => set('class_id', e.target.value || null)}>
                  <option value="">Overall group</option>
                  {(classes.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
              <fieldset className="flex flex-col gap-1.5">
                <legend className="mb-1 text-sm font-medium">Ways to enter an ID</legend>
                {([['keypad', 'On-screen number keypad'], ['scanner', 'USB or Bluetooth barcode scanner'], ['camera', 'Device camera (scan badge barcode or QR)']] as [KioskInput, string][]).map(([k, label]) => (
                  <Checkbox key={k} label={label} checked={d.inputs.includes(k)}
                    onChange={(e) => set('inputs', e.target.checked ? [...d.inputs, k] : d.inputs.filter((x) => x !== k))} />
                ))}
                {d.inputs.length === 0 && <p className="text-xs text-danger">Choose at least one.</p>}
                {d.inputs.includes('keypad') && <p className="text-xs text-muted">The keypad has digits only. IDs with letters work with a scanner, camera or keyboard.</p>}
              </fieldset>
              <Field label="Name shown after a scan">
                <Select value={d.name_format} onChange={(e) => set('name_format', e.target.value as KioskSettings['name_format'])}>
                  <option value="first_last_initial">First name and last initial (Maya L.)</option>
                  <option value="first">First name only</option>
                  <option value="full">Full name</option>
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Reset after idle (s)" hint="10–600"><Input type="number" min={10} max={600} value={d.idle_seconds} onChange={(e) => set('idle_seconds', clampInt(e.target.value, 10, 600))} /></Field>
                <Field label="Show result for (s)" hint="2–30"><Input type="number" min={2} max={30} value={d.result_seconds} onChange={(e) => set('result_seconds', clampInt(e.target.value, 2, 30))} /></Field>
              </div>
              <Checkbox checked={d.sound} onChange={(e) => set('sound', e.target.checked)} label="Play a sound and vibrate after each scan" />
              <Checkbox checked={d.is_active} onChange={(e) => set('is_active', e.target.checked)} label="Kiosk is on (devices accept check-ins)" />
            </>}

            {tab === 'security' && <PinSettings kiosk={saved} />}
          </div>
        </Panel>

        <Panel className="flex min-w-0 flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-2">
            <SegmentedTabs value={state} onChange={setState} items={[
              { value: 'start', label: 'Start' }, { value: 'entering', label: 'Typing' }, { value: 'success', label: 'Success' },
              { value: 'warning', label: 'Already in' }, { value: 'error', label: 'Not found' }, { value: 'offline', label: 'Offline' },
            ]} />
            <SegmentedTabs value={frame} onChange={setFrame} items={Object.entries(FRAMES).map(([k, f]) => ({ value: k as keyof typeof FRAMES, label: f.label }))} />
          </div>
          <div className="flex flex-1 items-center justify-center bg-subtle p-4">
            <div data-testid="kiosk-preview" className="w-full overflow-hidden rounded-[14px] border-[6px] border-ink shadow-lg"
              style={{ aspectRatio: String(ratio), maxWidth: ratio < 1 ? 'min(100%, 26rem)' : 'min(100%, 52rem)' }}>
              <KioskScreen preview view={view} step={step} direction={d.mode === 'out' ? 'out' : 'in'} code={state === 'entering' ? '1042' : ''}
                result={sample} offline={state === 'offline'} pending={state === 'offline' ? 1 : 0}
                onChoose={() => setState('entering')} onBack={() => setState('start')} onDone={() => setState('start')} />
            </div>
          </div>
        </Panel>
      </div>
    </>
  )
}

const SAMPLE_RESULTS: Record<PreviewState, ScanResult | null> = {
  start: null,
  entering: null,
  success: { result: 'checked_in', message: 'Checked in', name: 'Maya L.', status: 'present', time: new Date().toISOString() },
  warning: { result: 'already_checked_in', message: 'Already checked in', name: 'Maya L.', time: new Date().toISOString() },
  error: { result: 'not_found', message: 'No student matches this ID' },
  offline: { result: 'queued', message: 'Saved — will confirm when online' },
}

const clampInt = (v: string, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(v) || min)))

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value)
  const [prev, setPrev] = useState(value)
  if (prev !== value) { setPrev(value); setText(value) }
  return (
    <Field label={label}>
      <div className="flex gap-1.5">
        <input type="color" aria-label={`${label} color`} value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value)}
          className="h-8 w-9 shrink-0 cursor-pointer rounded-control border border-line bg-surface p-0.5" />
        <Input className="font-mono" value={text} maxLength={7} aria-label={`${label} hex`}
          onChange={(e) => { setText(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value.toLowerCase()) }} />
      </div>
    </Field>
  )
}

/** WCAG contrast check for the two pairs that carry text: text on background, and white on the accent. */
function ContrastNote({ theme }: { theme: KioskTheme }) {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
  }
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m) as [number, number]; return (x + 0.05) / (y + 0.05) }
  const valid = [theme.text, theme.background, theme.primary].every((h) => /^#[0-9a-f]{6}$/i.test(h))
  if (!valid) return null
  const issues = [
    ratio(theme.text, theme.background) < 4.5 && 'Text is hard to read on the background',
    ratio('#ffffff', theme.primary) < 3 && 'White button text is hard to read on the accent color',
  ].filter(Boolean)
  return issues.length ? <Alert tone="warning">{issues.join('. ')}.</Alert> : null
}

function LayoutIcon({ layout }: { layout: 'centered' | 'split' | 'minimal' }) {
  return (
    <svg viewBox="0 0 40 28" className="h-7 w-10" aria-hidden>
      <rect x="0.5" y="0.5" width="39" height="27" rx="3" className="fill-surface stroke-line-strong" />
      {layout === 'split' && <rect x="0.5" y="0.5" width="15" height="27" rx="3" className="fill-accent/70" />}
      {layout === 'centered' && <><rect x="12" y="5" width="16" height="3" rx="1" className="fill-ink/60" /><rect x="13" y="11" width="14" height="12" rx="1.5" className="fill-ink/15" /></>}
      {layout === 'split' && <rect x="21" y="7" width="14" height="14" rx="1.5" className="fill-ink/15" />}
      {layout === 'minimal' && <><rect x="8" y="8" width="24" height="4" rx="1" className="fill-ink/60" /><rect x="15" y="15" width="10" height="7" rx="1" className="fill-accent/70" /></>}
    </svg>
  )
}

function PinSettings({ kiosk }: { kiosk: KioskRow }) {
  const qc = useQueryClient()
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const update = async (value: string | null) => {
    setBusy(true); setError(null)
    const { error } = await supabase.rpc('set_kiosk_pin', { kiosk: kiosk.id, pin: value as string })
    setBusy(false)
    if (error) return setError(errorMessage(error))
    setPin('')
    toast.success(value ? 'Exit PIN saved' : 'Exit PIN removed')
    await qc.invalidateQueries({ queryKey: ['kiosk', kiosk.id] })
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">Staff leave the kiosk by pressing and holding the small gear in the bottom-left corner for 2 seconds, then entering this PIN. The PIN is stored hashed and checked on the server.</p>
      <div className="flex items-center gap-2 text-sm"><KeyRound className="size-4 text-muted" />
        {kiosk.has_exit_pin ? <Badge tone="success" dot>Exit PIN is set</Badge> : <Badge tone="warning" dot>No exit PIN — anyone can exit</Badge>}
      </div>
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void update(pin) }}>
        <Field label={kiosk.has_exit_pin ? 'New PIN' : 'PIN'} hint="4–8 digits" className="flex-1">
          <Input type="password" inputMode="numeric" autoComplete="new-password" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} />
        </Field>
        <Button type="submit" variant="primary" loading={busy} disabled={pin.length < 4} className="mb-[22px]">Save PIN</Button>
      </form>
      {kiosk.has_exit_pin && <Button variant="danger-ghost" className="self-start" disabled={busy} onClick={() => void update(null)}>Remove PIN</Button>}
      {error && <Alert tone="danger">{error}</Alert>}
      <Alert tone="info">The PIN keeps people from leaving the kiosk screen, not the device. Turn on Guided Access (iPad) or screen pinning (Android) too. See the <Link className="font-medium text-accent hover:underline" to="/app/kiosk/settings">setup guide</Link>.</Alert>
    </div>
  )
}
