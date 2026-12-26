import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { InstallAppButton, registerServiceWorker } from '@/pwa/pwa'
import { useUpdateAvailable } from '@/pwa/updates'
import { Link } from 'react-router'
import { Delete, Expand, MonitorSmartphone, Pause, Play, Unplug } from 'lucide-react'
import { publicLogoUrl } from '@/lib/supabase'
import { Alert, Button, FullPageSpinner, Input } from '@/design-system'
import { CameraScanner } from '@/features/checkin/CameraScanner'
import { useKeyboardScanner } from '@/features/checkin/useKeyboardScanner'
import { feedback } from '@/features/checkin/feedback'
import type { PendingKioskScan } from '@/features/checkin/queue'
import { cachedConfig, deviceToken, isOffline, KioskApiError, kioskApi, kioskQueue, sendScan } from './device'
import { KioskScreen, type KioskStep } from './KioskScreen'
import { OUTCOME_TONE, withDefaults, type DeviceKiosk, type ScanResult } from './types'

/**
 * Kiosk runtime at /kiosk. Runs on a paired device without any user login. A web page cannot lock
 * the device: this screen goes full screen, hides navigation, resets when idle and asks for the exit
 * PIN before leaving. Device-level lock-down (Guided Access, screen pinning) is set up on the device.
 */
export function KioskRuntimePage() {
  const [token, setToken] = useState(() => deviceToken.get())
  const [notice, setNotice] = useState<string | null>(null)
  useEffect(() => {
    document.title = 'Kiosk'
    // Installing from this page creates a full-screen kiosk app that opens straight to /kiosk.
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')
    const prev = link?.getAttribute('href')
    link?.setAttribute('href', '/kiosk.webmanifest')
    registerServiceWorker()
    return () => { if (link && prev) link.setAttribute('href', prev) }
  }, [])

  const unpaired = useCallback((message: string) => {
    deviceToken.clear()
    void kioskQueue.clear()
    setNotice(message)
    setToken(null)
  }, [])

  if (!token) return <PairScreen notice={notice} onPaired={(t) => { deviceToken.set(t); setNotice(null); setToken(t) }} />
  return <KioskLoader token={token} onUnpaired={unpaired} />
}

function KioskLoader({ token, onUnpaired }: { token: string; onUnpaired: (msg: string) => void }) {
  const [kiosk, setKiosk] = useState<DeviceKiosk | null>(() => cachedConfig.get())
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const { kiosk: k } = await kioskApi<{ kiosk: DeviceKiosk }>({ action: 'config', token })
      cachedConfig.set(k)
      setKiosk(k); setLoadError(null)
    } catch (e) {
      if (e instanceof KioskApiError && e.status === 401) onUnpaired('This device was unpaired by an administrator. Pair it again to continue.')
      else setLoadError((e as Error).message)
    }
  }, [token, onUnpaired])

  useEffect(() => {
    // Initial load and periodic refresh pick up design changes made in the Kiosk Designer.
    const first = window.setTimeout(() => void load(), 0)
    const id = window.setInterval(() => void load(), 5 * 60_000)
    const online = () => void load()
    window.addEventListener('online', online)
    return () => { window.clearTimeout(first); window.clearInterval(id); window.removeEventListener('online', online) }
  }, [load])

  if (!kiosk) {
    if (!loadError) return <FullPageSpinner label="Starting kiosk…" />
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-sm"><Alert tone="danger" title="The kiosk could not start">{loadError}</Alert>
          <Button className="mt-3" onClick={() => void load()}>Try again</Button></div>
      </div>
    )
  }
  if (kiosk.unavailable) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-canvas p-6 text-center">
        <MonitorSmartphone className="size-10 text-muted" />
        <h1 className="text-xl font-semibold">{kiosk.name} is not available</h1>
        <p className="max-w-sm text-sm text-muted">
          {kiosk.unavailable === 'kiosk' ? 'An administrator turned this kiosk off. Turn it back on in Kiosk Dashboard.'
            : 'The organization’s account is not active right now. Check-ins are paused.'}
        </p>
        <Button onClick={() => void load()}>Check again</Button>
      </div>
    )
  }
  return <KioskRunner key={kiosk.kiosk_id} kiosk={kiosk} token={token} onUnpaired={onUnpaired} />
}

function KioskRunner({ kiosk, token, onUnpaired }: { kiosk: DeviceKiosk; token: string; onUnpaired: (msg: string) => void }) {
  const initialStep: KioskStep = kiosk.mode === 'choose' ? 'choose' : 'enter'
  const initialDirection = kiosk.mode === 'out' ? 'out' : 'in'
  const [started, setStarted] = useState(false)
  const [step, setStep] = useState<KioskStep>(initialStep)
  const [direction, setDirection] = useState<'in' | 'out'>(initialDirection)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ScanResult | null>(null)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [online, setOnline] = useState(() => navigator.onLine)
  const [exit, setExit] = useState<'closed' | 'pin' | 'paused'>('closed')
  const pendingCode = useRef<string | null>(null)
  const pending = kioskQueue.usePending()
  const busyRef = useRef(false)

  // Kiosks run unattended for days: take a new deploy automatically, but only while nobody is using the
  // screen, the device is online and no saved scans are waiting to be sent.
  const updateAvailable = useUpdateAvailable()
  useEffect(() => {
    if (!updateAvailable || !online || pending.length || step !== initialStep || code || result || busy) return
    const t = window.setTimeout(() => window.location.reload(), 60_000)
    return () => window.clearTimeout(t)
  }, [updateAvailable, online, pending.length, step, initialStep, code, result, busy])

  const { theme, content } = withDefaults(kiosk.theme, kiosk.content)
  const view = useMemo(() => ({
    layout: kiosk.layout, mode: kiosk.mode, inputs: kiosk.inputs, theme, content, organization_name: kiosk.organization_name,
    logoUrl: publicLogoUrl(kiosk.logo_path), class_name: kiosk.class_name, timezone: kiosk.timezone,
  }), [kiosk, theme, content])

  const reset = useCallback(() => {
    setStep(initialStep); setDirection(initialDirection); setCode(''); setResult(null); setCameraOpen(false); pendingCode.current = null
  }, [initialStep, initialDirection])

  // ---- online/offline + replaying saved scans ----
  const flush = useCallback(async () => {
    const sent = await kioskQueue.flush(async (s) => {
      try { await sendScan(token, s) } catch (e) {
        if (isOffline(e) || (e instanceof KioskApiError && e.status === 429)) throw e
        // Any other answer (e.g. the ID no longer exists) is final: the server has seen the scan.
      }
    })
    return sent
  }, [token])
  useEffect(() => {
    const up = () => { setOnline(true); void flush() }
    const down = () => setOnline(false)
    window.addEventListener('online', up); window.addEventListener('offline', down)
    const id = window.setInterval(() => { if (navigator.onLine) void flush() }, 30_000)
    const first = window.setTimeout(() => void flush(), 0)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); window.clearInterval(id); window.clearTimeout(first) }
  }, [flush])

  // ---- scanning ----
  const submit = useCallback(async (raw: string, dir: 'in' | 'out') => {
    const value = raw.trim()
    if (!value || busyRef.current) return
    busyRef.current = true; setBusy(true)
    const scan: PendingKioskScan = { client_event_id: crypto.randomUUID(), code: value, direction: dir, occurred_at: new Date().toISOString() }
    let res: ScanResult
    try {
      res = await sendScan(token, scan)
    } catch (e) {
      if (isOffline(e)) {
        const stored = await kioskQueue.enqueue(scan)
        setOnline(navigator.onLine)
        res = stored ? { result: 'queued', message: 'Saved — will confirm when online' }
          : { result: 'error', message: 'Offline and this device could not save the scan. Please see a staff member.' }
      } else {
        res = { result: 'error', message: (e as Error).message }
      }
    }
    busyRef.current = false; setBusy(false)
    if (res.result === 'unpaired') { onUnpaired('This device was unpaired by an administrator. Pair it again to continue.'); return }
    if (kiosk.sound) feedback(OUTCOME_TONE[res.result] === 'success' ? 'success' : OUTCOME_TONE[res.result] === 'error' ? 'error' : 'warning')
    setResult(res); setStep('result'); setCode(''); setCameraOpen(false)
  }, [token, kiosk.sound, onUnpaired])

  const onScan = useCallback((value: string) => {
    if (exit !== 'closed' || !started) return
    if (step === 'choose') { pendingCode.current = value; setCode(value); return }
    void submit(value, direction)
  }, [exit, started, step, direction, submit])
  useKeyboardScanner(onScan, { enabled: kiosk.inputs.includes('scanner') && started && exit === 'closed' })

  // ---- timers: result auto-dismiss and idle reset ----
  useEffect(() => {
    if (step !== 'result') return
    const id = window.setTimeout(reset, kiosk.result_seconds * 1000)
    return () => window.clearTimeout(id)
  }, [step, reset, kiosk.result_seconds])

  const idle = useRef<number | null>(null)
  useEffect(() => {
    if (exit !== 'closed') return
    const arm = () => {
      if (idle.current) window.clearTimeout(idle.current)
      idle.current = window.setTimeout(reset, kiosk.idle_seconds * 1000)
    }
    arm()
    const events = ['pointerdown', 'keydown'] as const
    events.forEach((e) => window.addEventListener(e, arm, true))
    return () => { events.forEach((e) => window.removeEventListener(e, arm, true)); if (idle.current) window.clearTimeout(idle.current) }
  }, [reset, kiosk.idle_seconds, exit])

  // ---- full screen + screen wake lock (best effort; not every browser supports them) ----
  const wake = useRef<{ release: () => Promise<void> } | null>(null)
  const requestWake = async () => {
    try {
      const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }
      wake.current = (await nav.wakeLock?.request('screen')) ?? null
    } catch { /* not supported */ }
  }
  const start = async () => {
    setStarted(true)
    try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }) } catch { /* not supported (e.g. iPhone) */ }
    await requestWake()
  }
  useEffect(() => {
    // The browser drops the wake lock when the tab is hidden; take it again when the kiosk is visible.
    if (!started) return
    const again = () => { if (document.visibilityState === 'visible') void requestWake() }
    document.addEventListener('visibilitychange', again)
    return () => { document.removeEventListener('visibilitychange', again); void wake.current?.release().catch(() => undefined) }
  }, [started])
  useEffect(() => {
    // Leaving the page by accident (swipe back, closing the tab) asks for confirmation.
    if (!started) return
    const warn = (e: BeforeUnloadEvent) => { if (exit !== 'paused') e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [started, exit])

  const requestExit = () => setExit(kiosk.has_exit_pin ? 'pin' : 'paused')

  return (
    <div className="fixed inset-0">
      <KioskScreen view={view} step={step} direction={direction} code={code} busy={busy} result={result}
        offline={!online} pending={pending.length} cameraOpen={cameraOpen}
        camera={cameraOpen ? <CameraScanner paused={busy} onScan={(v) => void submit(v, direction)} /> : null}
        onChoose={(d) => {
          setDirection(d); setStep('enter')
          if (pendingCode.current) { const v = pendingCode.current; pendingCode.current = null; void submit(v, d) }
        }}
        onBack={reset} onCode={setCode} onSubmit={() => void submit(code, direction)} onDone={reset}
        onToggleCamera={() => setCameraOpen((v) => !v)} onExitRequest={requestExit} />

      {!started && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-ink/80 p-6 text-center text-white backdrop-blur-sm">
          <MonitorSmartphone className="size-10" />
          <div>
            <h1 className="text-2xl font-semibold">{kiosk.name}</h1>
            <p className="mt-1 text-sm text-white/80">Paired as “{kiosk.device_name}”</p>
          </div>
          <Button variant="primary" size="lg" icon={<Play className="size-4" />} onClick={() => void start()}>Start kiosk</Button>
          <p className="max-w-md text-xs text-white/70">
            Starting goes full screen where the browser allows it and keeps the screen awake. To stop people leaving the kiosk,
            also turn on your device’s lock-down feature (Guided Access on iPad, Screen pinning on Android). A web page cannot lock the device by itself.
          </p>
        </div>
      )}

      {exit === 'pin' && <PinPad token={token} onCancel={() => setExit('closed')} onOk={() => setExit('paused')} />}
      {exit === 'paused' && (
        <PausedPanel kiosk={kiosk} token={token} pending={pending.length}
          onResume={() => { setExit('closed'); reset(); void start() }}
          onUnpaired={() => onUnpaired('This device was unpaired.')} />
      )}
    </div>
  )
}

function PinPad({ token, onOk, onCancel }: { token: string; onOk: () => void; onCancel: () => void }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const check = async (value: string) => {
    setBusy(true); setError(null)
    try { await kioskApi({ action: 'pin', token, pin: value }); onOk() } catch (e) {
      setError(isOffline(e) ? 'Cannot check the PIN while offline.' : (e as Error).message); setPin('')
    } finally { setBusy(false) }
  }
  const press = (k: string) => {
    if (k === 'back') setPin((p) => p.slice(0, -1))
    else if (k === 'ok') void check(pin)
    else if (pin.length < 8) setPin((p) => p + k)
  }
  return (
    <div role="dialog" aria-modal aria-label="Exit PIN" className="absolute inset-0 z-30 flex items-center justify-center bg-ink/70 p-4">
      <div className="w-full max-w-xs rounded-panel bg-surface p-4 shadow-xl">
        <h2 className="text-center text-base font-semibold">Enter exit PIN</h2>
        <div aria-live="polite" className="my-3 flex h-8 items-center justify-center gap-2" data-testid="pin-dots">
          {Array.from({ length: Math.max(4, pin.length) }, (_, i) => (
            <span key={i} className={`size-3 rounded-full ${i < pin.length ? 'bg-ink' : 'bg-line-strong'}`} />
          ))}
        </div>
        {error && <p className="mb-2 text-center text-sm text-danger">{error}</p>}
        <div className="grid grid-cols-3 gap-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'ok'].map((k) => (
            <button key={k} type="button" disabled={busy || (k === 'ok' && pin.length < 4)} onClick={() => press(k)}
              aria-label={k === 'back' ? 'Delete' : k === 'ok' ? 'Unlock' : k}
              className={`flex h-12 items-center justify-center rounded-control text-lg font-semibold ${k === 'ok' ? 'bg-accent text-white disabled:opacity-50' : 'bg-subtle hover:bg-line'}`}>
              {k === 'back' ? <Delete className="size-5" /> : k === 'ok' ? 'OK' : k}
            </button>
          ))}
        </div>
        <Button variant="ghost" className="mt-2 w-full" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  )
}

function PausedPanel({ kiosk, token, pending, onResume, onUnpaired }: {
  kiosk: DeviceKiosk; token: string; pending: number; onResume: () => void; onUnpaired: () => void
}) {
  const [confirm, setConfirm] = useState(false)
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined) }, [])
  const unpair = async () => {
    setBusy(true); setError(null)
    try { await kioskApi({ action: 'unpair', token, pin }); onUnpaired() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div role="dialog" aria-modal aria-label="Kiosk paused" className="absolute inset-0 z-30 flex items-center justify-center bg-ink/70 p-4">
      <div className="w-full max-w-sm rounded-panel bg-surface p-4 shadow-xl">
        <div className="flex items-center gap-2"><Pause className="size-4 text-muted" /><h2 className="text-base font-semibold">Kiosk paused</h2></div>
        <p className="mt-1 text-sm text-muted">{kiosk.name} · {kiosk.device_name}</p>
        {pending > 0 && <Alert tone="warning" className="mt-3">{pending} scans are saved on this device and have not been sent yet. Keep this device paired until they sync.</Alert>}
        <div className="mt-3 flex flex-col gap-2">
          <Button variant="primary" icon={<Expand className="size-4" />} onClick={onResume}>Resume kiosk</Button>
          <Link to="/app/kiosk" className="inline-flex h-8 items-center justify-center rounded-control border border-line text-sm font-medium hover:bg-subtle">Open Kiosk Dashboard (sign-in required)</Link>
          {!confirm ? (
            <Button variant="danger-ghost" icon={<Unplug className="size-4" />} onClick={() => setConfirm(true)}>Unpair this device…</Button>
          ) : (
            <div className="rounded-control border border-line p-3">
              <p className="text-sm">This device stops working as a kiosk until it is paired again{pending > 0 ? ` and its ${pending} unsent scans are lost` : ''}.</p>
              {kiosk.has_exit_pin && <Input className="mt-2" type="password" inputMode="numeric" aria-label="Exit PIN" placeholder="Exit PIN" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} />}
              {error && <p className="mt-2 text-sm text-danger">{error}</p>}
              <div className="mt-2 flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button>
                <Button size="sm" variant="danger" loading={busy} onClick={() => void unpair()}>Unpair</Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function PairScreen({ notice, onPaired }: { notice: string | null; onPaired: (token: string) => void }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pair = async () => {
    setBusy(true); setError(null)
    try { const { token } = await kioskApi<{ token: string }>({ action: 'claim', code }); onPaired(token) } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas p-6">
      <form className="w-full max-w-sm rounded-panel border border-line bg-surface p-5 shadow-sm" onSubmit={(e) => { e.preventDefault(); void pair() }}>
        <MonitorSmartphone className="size-8 text-accent" />
        <h1 className="mt-2 text-lg font-semibold">Set up this device as a kiosk</h1>
        <p className="mt-1 text-sm text-muted">An administrator creates a pairing code in <b>Kiosk Dashboard → Pair a device</b>. Enter it here. Codes work once and expire after 15 minutes.</p>
        {notice && <Alert tone="warning" className="mt-3">{notice}</Alert>}
        <label className="mt-4 block text-sm font-medium" htmlFor="pair-code">Pairing code</label>
        <Input id="pair-code" className="mt-1 text-center font-mono text-lg tracking-[0.3em] uppercase" inputSize="lg" autoComplete="off" autoCapitalize="characters"
          value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))} placeholder="XXXXXXXX" />
        {error && <p className="mt-2 text-sm text-danger">{error}</p>}
        <Button type="submit" variant="primary" className="mt-3 w-full" disabled={code.length < 8} loading={busy}>Pair device</Button>
        <p className="mt-4 text-xs text-muted">Signed in as an admin on this device? Open <Link className="text-accent hover:underline" to="/app/kiosk">Kiosk Dashboard</Link> and choose <b>Launch on this device</b>.</p>
        <InstallAppButton className="mt-2 w-full justify-center" />
      </form>
    </div>
  )
}
