import { useEffect, useState, useSyncExternalStore } from 'react'
import { Download, Share, SquarePlus, WifiOff } from 'lucide-react'
import { Button, Modal } from '@/design-system'

let registered = false
/**
 * Registers the service worker in production builds. Called by the signed-in app and the kiosk, not the
 * public homepage, so casual visitors do not download the whole app for offline use.
 */
export function registerServiceWorker() {
  if (registered || !import.meta.env.PROD || !('serviceWorker' in navigator)) return
  registered = true
  const go = () => navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('Service worker registration failed', e))
  if (document.readyState === 'complete') void go()
  else window.addEventListener('load', () => void go(), { once: true })
}

interface InstallPromptEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

// The browser fires beforeinstallprompt once, possibly before React mounts, so keep it at module level.
let deferred: InstallPromptEvent | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallPromptEvent; notify() })
  window.addEventListener('appinstalled', () => { deferred = null; notify() })
}
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l) }

export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

/** iPhone/iPad Safari has no install prompt; people add the app from the Share menu instead. */
const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

/** Install support: 'prompt' (browser can show its install dialog), 'ios' (manual steps) or null. */
export function useInstall() {
  const event = useSyncExternalStore(subscribe, () => deferred, () => null)
  const mode: 'prompt' | 'ios' | null = isStandalone() ? null : event ? 'prompt' : isIos() ? 'ios' : null
  const install = async () => {
    if (!deferred) return false
    await deferred.prompt()
    const { outcome } = await deferred.userChoice
    deferred = null
    notify()
    return outcome === 'accepted'
  }
  return { mode, install }
}

/** "Install app" control for headers and menus. Renders nothing when installing is not possible. */
export function InstallAppButton({ className }: { className?: string }) {
  const { mode, install } = useInstall()
  const [iosHelp, setIosHelp] = useState(false)
  if (!mode) return null
  return (
    <>
      <Button size="sm" variant="ghost" className={className} icon={<Download className="size-4" />} onClick={() => (mode === 'prompt' ? void install() : setIosHelp(true))}>
        Install app
      </Button>
      <Modal open={iosHelp} onOpenChange={setIosHelp} size="sm" title="Add Rollcall to your Home Screen"
        footer={<Button variant="primary" onClick={() => setIosHelp(false)}>Done</Button>}>
        <ol className="flex flex-col gap-3 text-sm text-ink-2">
          <li className="flex gap-2"><span className="font-semibold">1.</span><span>Open this page in Safari and tap <Share className="inline size-4 align-text-bottom" aria-label="Share" /> Share.</span></li>
          <li className="flex gap-2"><span className="font-semibold">2.</span><span>Choose <SquarePlus className="inline size-4 align-text-bottom" aria-hidden /> <strong>Add to Home Screen</strong>, then tap Add.</span></li>
          <li className="flex gap-2"><span className="font-semibold">3.</span><span>Open Rollcall from its icon. It runs full-screen, like an app.</span></li>
        </ol>
        <p className="mt-3 text-xs text-muted">Rollcall is a web app; it is not distributed through the App Store.</p>
      </Modal>
    </>
  )
}

export function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  return online
}

/** App-wide notice while the device has no connection. */
export function OfflineBanner() {
  const online = useOnline()
  if (online) return null
  return (
    <div data-app-chrome data-testid="offline-banner" role="alert" className="flex shrink-0 items-center gap-2 border-b border-late-ink/15 bg-late px-3 py-1.5 text-sm text-late-ink lg:px-4">
      <WifiOff className="size-4 shrink-0" />
      <p className="min-w-0"><strong className="font-semibold">You are offline.</strong> Changes cannot be saved until the connection returns. Check-in scans are kept on this device and sent automatically once you are back online.</p>
    </div>
  )
}
