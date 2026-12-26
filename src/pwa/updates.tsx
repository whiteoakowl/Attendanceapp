import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { RELEASE } from '@/lib/monitoring'

const CHECK_EVERY = 15 * 60_000

async function latestRelease(): Promise<string | null> {
  try {
    const res = await fetch('/version.json', { cache: 'no-store' })
    if (!res.ok) return null
    return ((await res.json()) as { release?: string }).release ?? null
  } catch {
    return null
  }
}

/**
 * True once a newer deploy is live than the code running in this tab. Checks every 15 minutes and when
 * the tab comes back into view. Does nothing in development (there is no version.json).
 */
export function useUpdateAvailable() {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    if (import.meta.env.DEV) return
    let stop = false
    const check = async () => {
      const latest = await latestRelease()
      if (!stop && latest && latest !== RELEASE) setAvailable(true)
    }
    const onVisible = () => { if (document.visibilityState === 'visible') void check() }
    const timer = window.setInterval(check, CHECK_EVERY)
    document.addEventListener('visibilitychange', onVisible)
    void check()
    return () => { stop = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [])
  return available
}

/** Slim bar in the app shell. Reloading is the user's choice so nothing they are typing is lost. */
export function UpdateBanner() {
  const available = useUpdateAvailable()
  if (!available) return null
  return (
    <div data-app-chrome data-testid="update-banner" role="status" className="flex shrink-0 items-center gap-2 border-b border-accent/15 bg-accent-soft px-3 py-1.5 text-sm text-accent-ink lg:px-4">
      <RefreshCw className="size-4 shrink-0" />
      <p className="min-w-0 flex-1">A new version of Rollcall is available.</p>
      <button type="button" className="font-medium underline" onClick={() => window.location.reload()}>Reload</button>
    </div>
  )
}
