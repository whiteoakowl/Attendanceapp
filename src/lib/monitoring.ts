import { supabase } from './supabase'

export const RELEASE = __RELEASE__

/**
 * Sends unexpected errors to /api/report-error, where platform admins see them grouped under
 * Platform → System health. Reports carry the message, stack and page path only: no form data,
 * no query strings and no URL fragments (which can hold tokens).
 */
const IGNORE = [
  /ResizeObserver loop/i,
  /Failed to fetch|NetworkError|Load failed|Cannot reach the server/i, // offline: handled and shown in the UI
  /dynamically imported module|Importing a module script failed|ChunkLoadError/i, // stale deploy: page reloads
  /AbortError|The operation was aborted/i,
]
const sent = new Map<string, number>()
let budget = 20

export function safePath(href: string) {
  try {
    const u = new URL(href, window.location.origin)
    // Invite, absence-form and kiosk links contain secrets; keep the route shape only.
    return u.pathname.replace(/\/[A-Za-z0-9_-]{20,}(?=\/|$)/g, '/:token').slice(0, 300)
  } catch {
    return ''
  }
}

export function reportError(error: unknown, context?: string) {
  const err = error instanceof Error ? error : new Error(typeof error === 'string' ? error : JSON.stringify(error ?? 'Unknown error'))
  const message = `${err.name && err.name !== 'Error' ? `${err.name}: ` : ''}${err.message}`.slice(0, 500)
  if (!message || IGNORE.some((r) => r.test(message))) return
  if (import.meta.env.DEV) console.warn('[reportError]', context ?? '', err)
  const key = message + (err.stack?.split('\n')[1] ?? '')
  const last = sent.get(key) ?? 0
  if (budget <= 0 || Date.now() - last < 60_000) return
  sent.set(key, Date.now())
  budget--
  void (async () => {
    const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }))
    const token = data.session?.access_token
    await fetch('/api/report-error', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ message, stack: [context, err.stack].filter(Boolean).join('\n').slice(0, 4000), url: safePath(window.location.href), release: RELEASE }),
    }).catch(() => undefined)
  })()
}

export function installErrorReporting() {
  window.addEventListener('error', (e) => reportError(e.error ?? e.message, 'window.onerror'))
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason, 'unhandledrejection'))
}

const RELOAD_KEY = 'rc.chunkReload'
/** After a deploy, an open tab may ask for code files that no longer exist. Reload once to pick up the new version. */
export function isStaleChunkError(error: unknown) {
  return /dynamically imported module|Importing a module script failed|ChunkLoadError|error loading dynamically/i.test(String((error as Error)?.message ?? error))
}
export function reloadForNewVersion() {
  const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0)
  if (Date.now() - last < 30_000) return false
  sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
  window.location.reload()
  return true
}
