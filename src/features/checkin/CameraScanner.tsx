import { useEffect, useRef, useState } from 'react'
import { CameraOff, SwitchCamera } from 'lucide-react'
import { Alert, Button, Select, Spinner } from '@/design-system'

interface Detector { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> }
declare global { interface Window { BarcodeDetector?: new (o: { formats: string[] }) => Detector } }

const FORMATS = ['code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'qr_code', 'itf', 'codabar']
const CAM_KEY = 'rc.cameraId'

/**
 * Live camera barcode scanner. Uses the native BarcodeDetector where available (fast, Chrome/Android)
 * and falls back to ZXing (iOS Safari, Firefox). Repeated reads of the same code are suppressed.
 */
export function CameraScanner({ onScan, paused }: { onScan: (code: string) => void; paused?: boolean }) {
  const video = useRef<HTMLVideoElement>(null)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [deviceId, setDeviceId] = useState<string | null>(() => localStorage.getItem(CAM_KEY))
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(true)
  const last = useRef<{ code: string; at: number }>({ code: '', at: 0 })
  const cb = useRef(onScan)
  const pausedRef = useRef(paused)
  useEffect(() => { cb.current = onScan; pausedRef.current = paused }, [onScan, paused])

  useEffect(() => {
    let stream: MediaStream | null = null
    let stopped = false
    let raf = 0
    let zxingControls: { stop: () => void } | null = null
    const emit = (code: string) => {
      const now = Date.now()
      if (pausedRef.current) return
      if (code === last.current.code && now - last.current.at < 3000) return
      last.current = { code, at: now }
      cb.current(code)
    }
    ;(async () => {
      setStarting(true); setError(null)
      if (!navigator.mediaDevices?.getUserMedia) { setError('This browser cannot access the camera. Use HTTPS and a current browser.'); setStarting(false); return }
      try {
        const constraints: MediaStreamConstraints = { audio: false, video: deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } } }
        if (window.BarcodeDetector) {
          stream = await navigator.mediaDevices.getUserMedia(constraints)
          if (stopped) return
          video.current!.srcObject = stream
          await video.current!.play()
          const detector = new window.BarcodeDetector({ formats: FORMATS })
          const tick = async () => {
            if (stopped) return
            try { const codes = await detector.detect(video.current!); if (codes[0]?.rawValue) emit(codes[0].rawValue) } catch { /* frame not ready */ }
            raf = window.setTimeout(tick, 120) as unknown as number
          }
          void tick()
        } else {
          const { BrowserMultiFormatReader } = await import('@zxing/browser')
          const reader = new BrowserMultiFormatReader()
          zxingControls = await reader.decodeFromConstraints(constraints, video.current!, (result) => { if (result) emit(result.getText()) })
          if (stopped) zxingControls.stop()
        }
        const all = await navigator.mediaDevices.enumerateDevices()
        if (!stopped) setDevices(all.filter((d) => d.kind === 'videoinput'))
      } catch (e) {
        const name = (e as DOMException).name
        setError(name === 'NotAllowedError' ? 'Camera permission was denied. Allow camera access in your browser settings, then try again.'
          : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'No camera was found on this device.' : 'Could not start the camera.')
        if (name === 'OverconstrainedError') localStorage.removeItem(CAM_KEY)
      } finally { if (!stopped) setStarting(false) }
    })()
    return () => {
      stopped = true
      clearTimeout(raf)
      zxingControls?.stop()
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [deviceId])

  const nextCamera = () => {
    if (devices.length < 2) return
    const i = devices.findIndex((d) => d.deviceId === deviceId)
    const next = devices[(i + 1) % devices.length]!.deviceId
    localStorage.setItem(CAM_KEY, next); setDeviceId(next)
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="relative aspect-[4/3] overflow-hidden rounded-panel bg-ink">
        <video ref={video} className="size-full object-cover" muted playsInline />
        {!error && <div className="pointer-events-none absolute inset-x-[12%] top-1/2 h-1/3 -translate-y-1/2 rounded-panel border-2 border-white/80 shadow-[0_0_0_9999px_rgb(0_0_0/0.25)]" />}
        {starting && !error && <div className="absolute inset-0 flex items-center justify-center text-white"><Spinner className="size-6" /></div>}
        {error && <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-white"><CameraOff className="size-6" /><p className="text-sm">{error}</p></div>}
        {paused && !error && <div className="absolute inset-x-0 bottom-0 bg-ink/70 py-1 text-center text-xs text-white">Processing…</div>}
      </div>
      {devices.length > 1 && (
        <div className="flex gap-2">
          <Select inputSize="sm" aria-label="Camera" value={deviceId ?? ''} onChange={(e) => { localStorage.setItem(CAM_KEY, e.target.value); setDeviceId(e.target.value) }}>
            {!deviceId && <option value="">Default camera</option>}
            {devices.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>)}
          </Select>
          <Button size="sm" icon={<SwitchCamera className="size-3.5" />} onClick={nextCamera}>Flip</Button>
        </div>
      )}
      {error && <Alert tone="warning">On iPhone/iPad, camera scanning requires Safari over HTTPS. You can always type the student ID instead.</Alert>}
    </div>
  )
}
