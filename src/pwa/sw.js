/* Rollcall service worker. Built by vite.config.ts (rollcallServiceWorker), which fills in the build id
 * and the list of built files. It makes the app shell and code available offline; it never caches API
 * or database traffic, so attendance data always comes from (and goes to) the server. Scans taken while
 * offline are kept by the app itself in IndexedDB and shown as waiting to sync. */
const BUILD = '__BUILD_ID__'
const PRECACHE = __PRECACHE__
const SHELL = `rc-shell-${BUILD}`
const ASSETS = 'rc-assets'
const STATIC = 'rc-static'
const MAX_ASSETS = 400

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL)
    await shell.addAll(['/', '/manifest.webmanifest', '/kiosk.webmanifest', '/favicon.svg', '/icons/icon-192.png'])
    const assets = await caches.open(ASSETS)
    const have = new Set((await assets.keys()).map((r) => new URL(r.url).pathname))
    // Hashed files never change, so only new ones are fetched.
    await Promise.all(PRECACHE.filter((f) => !have.has(f)).map((f) => assets.add(f).catch(() => undefined)))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('rc-shell-') && key !== SHELL) await caches.delete(key)
    // Keep recent builds' code (an open tab may still lazy-load it) but cap the cache size.
    const assets = await caches.open(ASSETS)
    const keys = await assets.keys()
    const current = new Set(PRECACHE)
    const stale = keys.filter((r) => !current.has(new URL(r.url).pathname))
    for (const r of stale.slice(0, Math.max(0, keys.length - MAX_ASSETS))) await assets.delete(r)
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return

  if (req.mode === 'navigate') {
    // Network first so deploys show up immediately; the cached shell lets the app open offline.
    event.respondWith((async () => {
      try {
        const res = await fetch(req)
        if (res.ok && res.type === 'basic' && (res.headers.get('content-type') || '').includes('text/html')) {
          const copy = res.clone()
          caches.open(SHELL).then((c) => c.put('/', copy))
        }
        return res
      } catch {
        return (await caches.match('/', { cacheName: SHELL, ignoreVary: true })) || Response.error()
      }
    })())
    return
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith((async () => {
      // Hashed files never vary; ignore Vary (e.g. Origin on module script requests) when matching.
      const hit = await caches.match(req, { cacheName: ASSETS, ignoreVary: true })
      if (hit) return hit
      const res = await fetch(req)
      if (res.ok) { const copy = res.clone(); caches.open(ASSETS).then((c) => c.put(req, copy)) }
      return res
    })())
    return
  }

  if (/^\/(icons|marketing)\/|^\/(favicon\.svg|manifest\.webmanifest|kiosk\.webmanifest)$/.test(url.pathname)) {
    // Stale-while-revalidate for small public files.
    event.respondWith((async () => {
      const hit = await caches.match(req, { ignoreVary: true })
      const update = fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(STATIC).then((c) => c.put(req, copy)) } return res }).catch(() => hit || Response.error())
      return hit || update
    })())
  }
})
