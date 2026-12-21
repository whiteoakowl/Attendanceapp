import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, CameraOff, CheckCircle2, CloudOff, LogIn, LogOut, RefreshCw, ScanLine, Volume2, VolumeX, XCircle, AlertTriangle, Undo2 } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useCurrentOrg } from '@/app/org'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/cn'
import { Alert, Badge, Button, Input, PageHeader, Panel, PanelHeader, Select, toast } from '@/design-system'
import { useClasses } from '../members/api'
import { formatTime, STATUS_META, type AttendanceStatus } from '../attendance/status'
import { CameraScanner } from './CameraScanner'
import { useKeyboardScanner } from './useKeyboardScanner'
import { enqueue, flushQueue, isNetworkError, usePendingScans, type PendingScan } from './queue'
import { feedback, setSoundEnabled, soundEnabled } from './feedback'

export interface ScanResult {
  result: 'checked_in' | 'already_checked_in' | 'not_checked_in' | 'already_checked_out' | 'checked_out' | 'not_found' | 'inactive' | 'not_enrolled'
  message: string
  status?: AttendanceStatus
  time?: string
  replayed?: boolean
  record_id?: string
  session_id?: string
  student?: { id: string; first_name: string; last_name: string; preferred_name: string | null; student_code: string; classes: string[] }
}
interface LogEntry { id: string; code: string; direction: 'in' | 'out'; at: string; res: ScanResult | null; queued?: boolean; scope: string }

const OK = new Set(['checked_in', 'checked_out'])
const WARN = new Set(['already_checked_in', 'already_checked_out', 'not_checked_in', 'not_enrolled'])
export const resultTone = (r: ScanResult['result']) => (OK.has(r) ? 'success' : WARN.has(r) ? 'warning' : 'error') as 'success' | 'warning' | 'error'

async function sendScan(s: PendingScan): Promise<ScanResult> {
  const { data, error } = await supabase.rpc('check_in_out', {
    org: s.org, code: s.code, direction: s.direction, class: s.class_id ?? undefined,
    client_event_id: s.client_event_id, occurred_at: s.occurred_at, source: s.source,
  })
  if (error) throw error
  return data as unknown as ScanResult
}

export function CheckInPage() {
  const me = useCurrentOrg()
  const org = me.organization
  const qc = useQueryClient()
  const classes = useClasses(org.id)
  const [direction, setDirection] = useState<'in' | 'out'>(() => (sessionStorage.getItem('rc.scanDir') as 'in' | 'out') ?? 'in')
  const [scope, setScope] = useState<string>(() => sessionStorage.getItem('rc.scanScope') ?? '')
  const [code, setCode] = useState('')
  const [camera, setCamera] = useState(false)
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState<LogEntry | null>(null)
  const [log, setLog] = useState<LogEntry[]>([])
  const [online, setOnline] = useState(navigator.onLine)
  const [sound, setSound] = useState(soundEnabled)
  const pending = usePendingScans(org.id)
  const input = useRef<HTMLInputElement>(null)
  const busyRef = useRef(false)

  useEffect(() => { sessionStorage.setItem('rc.scanDir', direction); sessionStorage.setItem('rc.scanScope', scope) }, [direction, scope])
  const scopeClass = classes.data?.find((c) => c.id === scope)
  const scopeLabel = scopeClass?.name ?? 'Overall group'

  const flush = useCallback(async () => {
    const n = await flushQueue(async (s) => {
      // Keep the scan queued unless the server rejected the input itself (e.g. an invalid value).
      const res = await sendScan(s).catch((e: { code?: string; message?: string }) => {
        if (isNetworkError(e) || !['22023', '22P02', '23514'].includes(e.code ?? '')) throw e
        return { result: 'not_found', message: e.message ?? 'Rejected' } as ScanResult
      })
      setLog((l) => l.map((x) => (x.id === s.client_event_id ? { ...x, res, queued: false } : x)))
    })
    if (n) {
      toast.success(`${n} offline scan${n === 1 ? '' : 's'} synced`)
      void qc.invalidateQueries({ queryKey: ['grid'] })
    }
  }, [qc])

  useEffect(() => {
    const up = () => { setOnline(true); void flush() }
    const down = () => setOnline(false)
    window.addEventListener('online', up); window.addEventListener('offline', down)
    void flush()
    const t = setInterval(() => { if (navigator.onLine) void flush() }, 20000)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); clearInterval(t) }
  }, [flush])

  const submit = useCallback(async (raw: string, source: PendingScan['source']) => {
    const value = raw.trim()
    if (!value || busyRef.current) return
    busyRef.current = true; setBusy(true)
    const scan: PendingScan = { client_event_id: crypto.randomUUID(), org: org.id, code: value, direction, class_id: scope || null, occurred_at: new Date().toISOString(), source }
    const entry: LogEntry = { id: scan.client_event_id, code: value, direction, at: scan.occurred_at, res: null, scope: scopeLabel }
    try {
      if (!navigator.onLine) throw new TypeError('Failed to fetch')
      const res = await sendScan(scan)
      entry.res = res
      feedback(resultTone(res.result))
      if (OK.has(res.result)) void qc.invalidateQueries({ queryKey: ['grid'] })
    } catch (e) {
      if (isNetworkError(e)) {
        if (!(await enqueue(scan))) toast.warning('This browser could not save the scan to device storage. Keep this page open until it syncs.')
        entry.queued = true
        feedback('warning')
      } else {
        entry.res = { result: 'not_found', message: (e as Error).message }
        feedback('error')
      }
    } finally {
      busyRef.current = false; setBusy(false)
      setLast(entry); setLog((l) => [entry, ...l].slice(0, 100)); setCode('')
      if (!camera) input.current?.focus()
    }
  }, [org.id, direction, scope, scopeLabel, qc, camera])

  useKeyboardScanner((c) => void submit(c, 'scanner'))

  const undoCheckout = async (r: ScanResult) => {
    if (!r.session_id || !r.student) return
    const { error } = await supabase.rpc('undo_check_out', { session: r.session_id, student: r.student.id, reason: 'Undo from check-in screen' })
    if (error) return toast.error(error.message)
    toast.success('Check-out undone')
    setLast((l) => (l ? { ...l, res: l.res && { ...l.res, result: 'checked_in', message: 'Check-out undone' } } : l))
    void qc.invalidateQueries({ queryKey: ['grid'] })
  }

  return (
    <>
      <PageHeader title="Check in / out" description="Type or scan a student ID. USB and Bluetooth scanners work anywhere on this page — no need to click the field first."
        actions={<>
          <Button size="sm" variant="ghost" icon={sound ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5" />} onClick={() => { setSoundEnabled(!sound); setSound(!sound) }}>{sound ? 'Sound on' : 'Sound off'}</Button>
        </>} />

      {(!online || pending.length > 0) && (
        <Alert tone="warning" className="mb-3" title={!online ? 'You are offline' : `${pending.length} scan${pending.length === 1 ? '' : 's'} waiting to sync`}>
          <div className="flex flex-wrap items-center gap-2">
            <span>{!online ? 'Scans are saved on this device and will sync automatically when the connection returns. They are not recorded in attendance until then.' : 'These scans are stored on this device and have not reached the server yet.'}{pending.length > 0 && ` Pending: ${pending.length}.`}</span>
            {online && pending.length > 0 && <Button size="sm" icon={<RefreshCw className="size-3.5" />} onClick={() => void flush()}>Sync now</Button>}
          </div>
        </Alert>
      )}

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="flex flex-col gap-3">
          <Panel className="p-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <div className="mb-1 text-xs font-medium text-muted">Mode</div>
                <div className="flex rounded-control border border-line p-0.5" role="radiogroup" aria-label="Mode">
                  {(['in', 'out'] as const).map((d) => (
                    <button key={d} role="radio" aria-checked={direction === d} onClick={() => setDirection(d)}
                      className={cn('flex h-7 items-center gap-1.5 rounded-[5px] px-3 text-sm font-medium', direction === d ? (d === 'in' ? 'bg-present text-present-ink' : 'bg-late text-late-ink') : 'text-muted hover:bg-subtle')}>
                      {d === 'in' ? <LogIn className="size-3.5" /> : <LogOut className="size-3.5" />}Check {d}
                    </button>
                  ))}
                </div>
              </div>
              <label className="min-w-48 flex-1">
                <div className="mb-1 text-xs font-medium text-muted">Attendance for</div>
                <Select aria-label="Attendance for" value={scope} onChange={(e) => setScope(e.target.value)}>
                  <option value="">Overall group</option>
                  {classes.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </label>
              <Button icon={camera ? <CameraOff className="size-4" /> : <Camera className="size-4" />} onClick={() => setCamera((c) => !c)}>{camera ? 'Stop camera' : 'Use camera'}</Button>
            </div>
            <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); void submit(code, 'id') }}>
              <div className="min-w-0 flex-1"><Input ref={input} autoFocus inputSize="lg" aria-label="Student ID" placeholder="Student ID or barcode" value={code} onChange={(e) => setCode(e.target.value)}
                autoComplete="off" autoCapitalize="off" spellCheck={false} inputMode="text" leading={<ScanLine className="size-4" />} className="font-mono" /></div>
              <Button type="submit" size="lg" variant="primary" loading={busy} disabled={!code.trim()}>Check {direction}</Button>
            </form>
            {camera && <div className="mt-3 max-w-md"><CameraScanner paused={busy} onScan={(c) => void submit(c, 'camera')} /></div>}
          </Panel>

          <ResultCard entry={last} tz={org.timezone} onUndo={undoCheckout} />
        </div>

        <Panel className="flex max-h-[70vh] flex-col">
          <PanelHeader title="Recent scans" description="This device, this session" actions={log.length > 0 && <Button size="sm" variant="ghost" onClick={() => setLog([])}>Clear</Button>} />
          <ul className="min-h-0 flex-1 divide-y divide-line overflow-auto">
            {log.length === 0 && <li className="p-4 text-sm text-muted">No scans yet.</li>}
            {log.map((e) => {
              const tone = e.queued ? 'warning' : e.res ? resultTone(e.res.result) : 'warning'
              const s = e.res?.student
              return (
                <li key={e.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <span className={cn('size-2 shrink-0 rounded-full', tone === 'success' ? 'bg-present-ink' : tone === 'warning' ? 'bg-late-ink' : 'bg-absent-ink')} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{s ? `${s.preferred_name || s.first_name} ${s.last_name}` : e.code}</div>
                    <div className="truncate text-xs text-muted">{e.queued ? 'Saved offline — waiting to sync' : e.res?.message} · {e.scope}</div>
                  </div>
                  <div className="text-right text-xs text-muted">
                    <div>{e.direction === 'in' ? 'In' : 'Out'}</div>
                    <div>{formatTime(e.at, org.timezone)}</div>
                  </div>
                </li>
              )
            })}
          </ul>
        </Panel>
      </div>
    </>
  )
}

function ResultCard({ entry, tz, onUndo }: { entry: LogEntry | null; tz: string; onUndo: (r: ScanResult) => void }) {
  if (!entry) {
    return (
      <Panel className="flex min-h-40 flex-col items-center justify-center gap-2 p-6 text-center text-muted">
        <ScanLine className="size-8 text-faint" />
        <p className="text-sm">Ready to scan. Results appear here.</p>
      </Panel>
    )
  }
  if (entry.queued) {
    return (
      <Panel className="flex items-center gap-4 border-late-ink/30 bg-late p-5" role="status" aria-live="polite">
        <CloudOff className="size-10 shrink-0 text-late-ink" />
        <div>
          <div className="text-lg font-semibold text-late-ink">Saved offline — not yet recorded</div>
          <p className="text-sm text-late-ink/90">ID {entry.code} will be sent automatically when the internet connection returns.</p>
        </div>
      </Panel>
    )
  }
  const r = entry.res!
  const tone = resultTone(r.result)
  const s = r.student
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'warning' ? AlertTriangle : XCircle
  const box = tone === 'success' ? 'bg-present text-present-ink border-present-ink/25' : tone === 'warning' ? 'bg-late text-late-ink border-late-ink/25' : 'bg-absent text-absent-ink border-absent-ink/25'
  return (
    <Panel className={cn('flex items-start gap-4 p-5', box)} role="status" aria-live="polite" data-testid="scan-result" data-result={r.result}>
      <Icon className="size-10 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="text-xl font-semibold">{s ? `${s.preferred_name || s.first_name} ${s.last_name}` : `ID ${entry.code}`}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{r.message}</span>
          {r.time && <span>· {formatTime(r.time, tz)}</span>}
          {r.status && r.result === 'checked_in' && <Badge className={STATUS_META[r.status].cell}>{STATUS_META[r.status].label}</Badge>}
          {r.replayed && <Badge>Already processed</Badge>}
        </div>
        {s && <div className="mt-1 text-xs opacity-80">ID {s.student_code}{s.classes.length > 0 && ` · ${s.classes.join(', ')}`} · {entry.scope}</div>}
      </div>
      {r.result === 'checked_out' && r.session_id && <Button size="sm" icon={<Undo2 className="size-3.5" />} onClick={() => onUndo(r)}>Undo</Button>}
    </Panel>
  )
}
