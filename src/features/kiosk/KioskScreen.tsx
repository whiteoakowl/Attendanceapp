import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AlertTriangle, ArrowLeft, Camera, CheckCircle2, CloudOff, Delete, Keyboard, LogIn, LogOut, ScanBarcode, Settings, XCircle } from 'lucide-react'
import { cn } from '@/lib/cn'
import { fillName, OUTCOME_TONE, type KioskContent, type KioskInput, type KioskLayout, type KioskMode, type KioskTheme, type ScanResult } from './types'

export interface KioskView {
  layout: KioskLayout
  mode: KioskMode
  inputs: KioskInput[]
  theme: KioskTheme
  content: KioskContent
  organization_name: string
  logoUrl: string | null
  class_name: string | null
  timezone: string
}

export type KioskStep = 'choose' | 'enter' | 'result'

export interface KioskScreenProps {
  view: KioskView
  step: KioskStep
  direction: 'in' | 'out'
  code: string
  busy?: boolean
  result?: ScanResult | null
  offline?: boolean
  pending?: number
  /** Rendered in place of the keypad when the camera is open. */
  camera?: ReactNode
  cameraOpen?: boolean
  preview?: boolean
  onChoose?: (d: 'in' | 'out') => void
  onBack?: () => void
  onCode?: (code: string) => void
  onSubmit?: () => void
  onDone?: () => void
  onToggleCamera?: () => void
  onExitRequest?: () => void
}

/**
 * The kiosk screen. Pure presentation: the runtime and the designer preview both render it. Sizes are
 * in `em` relative to a base that follows the container (container query units), so the same markup
 * works full-screen on a tablet and scaled down in the designer.
 */
export function KioskScreen(p: KioskScreenProps) {
  const { view } = p
  const t = view.theme
  const vars = {
    '--k-primary': t.primary, '--k-bg': t.background, '--k-surface': t.surface, '--k-text': t.text,
    '--k-radius': t.corners === 'soft' ? '0.9em' : '0.2em',
    background: t.background, color: t.text,
  } as CSSProperties

  const brand = (light: boolean) => (
    <div className="flex min-w-0 items-center gap-[0.6em]">
      {view.content.show_logo && view.logoUrl && <img src={view.logoUrl} alt="" className="h-[2.4em] w-auto max-w-[8em] object-contain" />}
      <span className={cn('truncate text-[1.05em] font-semibold', light ? 'text-white' : '')}>{view.organization_name}</span>
    </div>
  )

  return (
    <div className="h-full w-full overflow-hidden [container-type:size]">
      <div data-testid="kiosk-screen" className="relative flex h-full w-full select-none flex-col font-sans" style={{ ...vars, fontSize: `calc(${t.scale} * clamp(6px, max(2.3cqmin, 1.45cqmax), 30px))` }}>
        {p.offline || (p.pending ?? 0) > 0 ? (
          <div role="status" className={cn('flex items-center justify-center gap-[0.5em] px-[1em] py-[0.45em] text-[0.85em] font-medium',
            p.offline ? 'bg-amber-400 text-amber-950' : 'bg-sky-500 text-white')}>
            {p.offline ? <CloudOff className="h-[1.1em] w-[1.1em]" /> : null}
            {p.offline
              ? `Offline — ${p.pending ?? 0} ${p.pending === 1 ? 'scan' : 'scans'} saved on this device, waiting to sync`
              : `Syncing ${p.pending} saved ${p.pending === 1 ? 'scan' : 'scans'}…`}
          </div>
        ) : null}

        {view.layout === 'split' ? (
          <div className="flex min-h-0 flex-1">
            <aside className="flex w-[40%] flex-col justify-between p-[2em] text-white" style={{ background: t.primary }}>
              {brand(true)}
              <div>
                <h1 className="text-[2.6em] font-bold leading-[1.05] tracking-tight">{view.content.title}</h1>
                {view.content.subtitle && <p className="mt-[0.4em] text-[1.25em] opacity-90">{view.content.subtitle}</p>}
                {view.class_name && <p className="mt-[0.8em] inline-block rounded-full bg-white/20 px-[0.8em] py-[0.2em] text-[0.9em]">{view.class_name}</p>}
              </div>
              <div className="flex items-end justify-between gap-[1em] text-[0.85em] opacity-90">
                <span>{view.content.footer}</span>
                {view.content.show_clock && <Clock tz={view.timezone} />}
              </div>
            </aside>
            <main className="flex min-w-0 flex-1 items-center justify-center p-[1.6em]"><Interaction {...p} /></main>
          </div>
        ) : (
          <>
            <header className="flex items-center justify-between gap-[1em] px-[1.6em] pt-[1.2em]">
              {brand(false)}
              {view.content.show_clock && <span className="text-[1.05em] font-medium opacity-80"><Clock tz={view.timezone} /></span>}
            </header>
            <main className="flex min-h-0 flex-1 flex-col items-center justify-center gap-[1.2em] px-[1.6em] py-[1em] text-center">
              {(p.step !== 'result' || view.layout === 'centered') && (
                <div>
                  <h1 className={cn('font-bold leading-[1.05] tracking-tight', view.layout === 'minimal' ? 'text-[3.4em]' : 'text-[2.4em]')}>{view.content.title}</h1>
                  {view.content.subtitle && <p className="mt-[0.3em] text-[1.2em] opacity-75">{view.content.subtitle}</p>}
                  {view.class_name && <p className="mt-[0.5em] text-[0.95em] font-medium" style={{ color: t.primary }}>{view.class_name}</p>}
                </div>
              )}
              <Interaction {...p} />
            </main>
            {view.content.footer && <footer className="pb-[1em] text-center text-[0.85em] opacity-60">{view.content.footer}</footer>}
          </>
        )}

        {p.onExitRequest && <ExitCorner onExit={p.onExitRequest} />}
      </div>
    </div>
  )
}

function Interaction(p: KioskScreenProps) {
  const { view } = p
  if (p.step === 'result' && p.result) return <ResultCard result={p.result} content={view.content} onDone={p.onDone} />
  if (p.step === 'choose') {
    return (
      <div className="grid w-full max-w-[30em] grid-cols-2 gap-[1em]">
        {(['in', 'out'] as const).map((d) => (
          <button key={d} type="button" onClick={() => p.onChoose?.(d)}
            className="flex aspect-[4/3] flex-col items-center justify-center gap-[0.5em] text-[1.5em] font-semibold text-white shadow-lg transition-transform active:scale-[0.98]"
            style={{ background: d === 'in' ? 'var(--k-primary)' : 'var(--k-text)', borderRadius: 'var(--k-radius)', color: d === 'in' ? '#fff' : 'var(--k-bg)' }}>
            {d === 'in' ? <LogIn className="h-[1.6em] w-[1.6em]" /> : <LogOut className="h-[1.6em] w-[1.6em]" />}
            {d === 'in' ? view.content.in_label : view.content.out_label}
          </button>
        ))}
      </div>
    )
  }
  return <Entry {...p} />
}

function Entry(p: KioskScreenProps) {
  const { view } = p
  const keypad = view.inputs.includes('keypad')
  const camera = view.inputs.includes('camera')
  const scanner = view.inputs.includes('scanner')
  const [typing, setTyping] = useState(keypad)
  const showKeypad = keypad && !p.cameraOpen && (view.layout !== 'minimal' || typing)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (!p.preview && !p.cameraOpen) input.current?.focus({ preventScroll: true }) }, [p.preview, p.cameraOpen, p.step])
  const label = p.direction === 'in' ? view.content.in_label : view.content.out_label
  const press = (k: string) => {
    if (k === 'clear') p.onCode?.('')
    else if (k === 'back') p.onCode?.(p.code.slice(0, -1))
    else if (p.code.length < 32) p.onCode?.(p.code + k)
  }

  return (
    <div className="flex w-full max-w-[26em] flex-col items-stretch gap-[0.8em]">
      <div className="flex items-center justify-between gap-[0.5em] text-[0.95em]">
        {view.mode === 'choose' ? (
          <button type="button" onClick={p.onBack} className="inline-flex items-center gap-[0.3em] rounded-full px-[0.6em] py-[0.2em] font-medium opacity-80 hover:opacity-100">
            <ArrowLeft className="h-[1.1em] w-[1.1em]" /> Back
          </button>
        ) : <span />}
        <span className="rounded-full px-[0.8em] py-[0.15em] font-semibold text-white" style={{ background: p.direction === 'in' ? 'var(--k-primary)' : 'var(--k-text)', color: p.direction === 'in' ? '#fff' : 'var(--k-bg)' }}>
          {label}
        </span>
      </div>

      <p className={cn('text-center font-medium', view.layout === 'minimal' ? 'text-[1.5em]' : 'text-[1.15em]')}>{view.content.prompt}</p>

      {view.layout === 'minimal' && !p.cameraOpen && !showKeypad && (
        <div className="flex justify-center py-[0.6em]">
          <ScanBarcode className="h-[5em] w-[5em] animate-pulse" style={{ color: 'var(--k-primary)' }} aria-hidden />
        </div>
      )}

      <form className="flex gap-[0.5em]" onSubmit={(e) => { e.preventDefault(); p.onSubmit?.() }}>
        <input ref={input} value={p.code} onChange={(e) => p.onCode?.(e.target.value.slice(0, 32))} aria-label="Member ID"
          placeholder="ID" autoComplete="off" autoCapitalize="characters" spellCheck={false} inputMode={keypad ? 'none' : 'text'}
          readOnly={p.preview}
          className={cn('min-w-0 flex-1 border-2 bg-[var(--k-surface)] px-[0.6em] py-[0.35em] text-center text-[1.6em] font-semibold tracking-[0.12em] outline-none focus:border-[var(--k-primary)]',
            view.layout === 'minimal' && !showKeypad && 'sr-only')}
          style={{ borderRadius: 'var(--k-radius)', borderColor: 'color-mix(in srgb, var(--k-text) 15%, transparent)', color: 'var(--k-text)' }} />
        {(!showKeypad && view.layout !== 'minimal') && (
          <button type="submit" disabled={!p.code.trim() || p.busy} className="px-[1em] text-[1.1em] font-semibold text-white disabled:opacity-50"
            style={{ background: 'var(--k-primary)', borderRadius: 'var(--k-radius)' }}>{p.busy ? '…' : 'Go'}</button>
        )}
      </form>

      {p.cameraOpen ? (
        <div className="overflow-hidden" style={{ borderRadius: 'var(--k-radius)' }}>{p.camera}</div>
      ) : showKeypad ? (
        <>
          <div className="grid grid-cols-3 gap-[0.5em]" role="group" aria-label="Keypad">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'].map((k) => (
              <button key={k} type="button" onClick={() => press(k)} aria-label={k === 'back' ? 'Delete' : k === 'clear' ? 'Clear' : k}
                className="flex h-[2.6em] items-center justify-center text-[1.45em] font-semibold shadow-sm transition-transform active:scale-95"
                style={{ background: 'var(--k-surface)', borderRadius: 'var(--k-radius)', color: 'var(--k-text)' }}>
                {k === 'back' ? <Delete className="h-[1em] w-[1em]" /> : k === 'clear' ? <span className="text-[0.6em] uppercase tracking-wide opacity-70">Clear</span> : k}
              </button>
            ))}
          </div>
          <button type="button" onClick={p.onSubmit} disabled={!p.code.trim() || p.busy}
            className="h-[2.4em] text-[1.4em] font-semibold text-white shadow-md transition-opacity disabled:opacity-50"
            style={{ background: p.direction === 'in' ? 'var(--k-primary)' : 'var(--k-text)', color: p.direction === 'in' ? '#fff' : 'var(--k-bg)', borderRadius: 'var(--k-radius)' }}>
            {p.busy ? 'One moment…' : label}
          </button>
        </>
      ) : null}

      <div className="flex flex-wrap items-center justify-center gap-[0.5em] text-[0.85em]">
        {scanner && (
          <span className="inline-flex items-center gap-[0.35em] opacity-70"><ScanBarcode className="h-[1.2em] w-[1.2em]" /> Barcode scanner ready</span>
        )}
        {camera && (
          <button type="button" onClick={p.onToggleCamera} className="inline-flex items-center gap-[0.35em] rounded-full border px-[0.8em] py-[0.25em] font-medium"
            style={{ borderColor: 'color-mix(in srgb, var(--k-text) 20%, transparent)' }}>
            {p.cameraOpen ? <><Keyboard className="h-[1.2em] w-[1.2em]" /> {keypad ? 'Use keypad' : 'Close camera'}</> : <><Camera className="h-[1.2em] w-[1.2em]" /> Scan with camera</>}
          </button>
        )}
        {view.layout === 'minimal' && keypad && !p.cameraOpen && (
          <button type="button" onClick={() => setTyping((v) => !v)} className="inline-flex items-center gap-[0.35em] rounded-full border px-[0.8em] py-[0.25em] font-medium"
            style={{ borderColor: 'color-mix(in srgb, var(--k-text) 20%, transparent)' }}>
            <Keyboard className="h-[1.2em] w-[1.2em]" /> {typing ? 'Hide keypad' : 'Type ID instead'}
          </button>
        )}
      </div>
    </div>
  )
}

function ResultCard({ result, content, onDone }: { result: ScanResult; content: KioskContent; onDone?: () => void }) {
  const tone = OUTCOME_TONE[result.result]
  const color = { success: '#16a34a', warning: '#d97706', error: '#dc2626', info: '#0284c7' }[tone]
  const Icon = { success: CheckCircle2, warning: AlertTriangle, error: XCircle, info: CloudOff }[tone]
  const headline = result.result === 'checked_in' ? fillName(content.success_in, result.name)
    : result.result === 'checked_out' ? fillName(content.success_out, result.name)
    : result.result === 'queued' ? 'Saved — will confirm when online'
    : result.name ? `${result.name}: ${result.message}` : result.message
  const time = result.time ? new Date(result.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : null
  const detail = {
    queued: 'This device is offline. The scan is stored here and will be sent automatically.',
    checked_in: time && (result.status === 'late' ? `Late arrival · ${time}` : time),
    checked_out: time,
    already_checked_in: time && `Checked in at ${time}`,
    already_checked_out: time && `Checked out at ${time}`,
  }[result.result as string] ?? (tone === 'error' ? 'Please see a staff member.' : null)
  return (
    <div data-testid="kiosk-result" data-result={result.result} role="status" aria-live="assertive"
      className="flex w-full max-w-[30em] flex-col items-center gap-[0.6em] p-[1.6em] text-center shadow-xl"
      style={{ background: 'var(--k-surface)', borderRadius: 'var(--k-radius)', color: 'var(--k-text)' }}>
      <Icon className="h-[4.5em] w-[4.5em]" style={{ color }} aria-hidden />
      <p className="text-[2em] font-bold leading-tight">{headline}</p>
      {detail && <p className="text-[1.05em] opacity-70">{detail}</p>}
      {onDone && (
        <button type="button" onClick={onDone} className="mt-[0.4em] px-[1.6em] py-[0.4em] text-[1.1em] font-semibold text-white"
          style={{ background: 'var(--k-primary)', borderRadius: 'var(--k-radius)' }}>Done</button>
      )}
    </div>
  )
}

function Clock({ tz }: { tz: string }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 15_000); return () => clearInterval(id) }, [])
  let text: string
  try { text = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: tz }) } catch { text = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) }
  return <time>{text}</time>
}

/** Staff exit: press and hold the corner button for 2 seconds (prevents accidental exits). */
function ExitCorner({ onExit }: { onExit: () => void }) {
  const timer = useRef<number | null>(null)
  const [holding, setHolding] = useState(false)
  const stop = () => { if (timer.current) window.clearTimeout(timer.current); timer.current = null; setHolding(false) }
  return (
    <button type="button" aria-label="Exit kiosk (press and hold)" title="Staff: press and hold to exit"
      onPointerDown={() => { setHolding(true); timer.current = window.setTimeout(() => { stop(); onExit() }, 2000) }}
      onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.shiftKey) onExit() }}
      className="absolute bottom-[0.6em] left-[0.6em] flex h-[2.2em] w-[2.2em] items-center justify-center rounded-full opacity-25 transition-opacity hover:opacity-60 focus-visible:opacity-100">
      <Settings className={cn('h-[1.2em] w-[1.2em]', holding && 'animate-spin')} />
    </button>
  )
}
