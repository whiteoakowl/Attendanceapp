import { useCallback, useEffect, useRef, useState } from 'react'
import { env } from '@/lib/env'

declare global {
  interface Window {
    turnstile?: { render: (el: HTMLElement, opts: Record<string, unknown>) => string; reset: (id?: string) => void; remove: (id: string) => void }
  }
}
const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SRC}"]`)
    const s = existing ?? Object.assign(document.createElement('script'), { src: SRC, async: true })
    s.addEventListener('load', () => resolve())
    s.addEventListener('error', () => reject(new Error('Could not load bot protection')))
    if (!existing) document.head.appendChild(s)
  })
}

/** Cloudflare Turnstile. Renders nothing when VITE_TURNSTILE_SITE_KEY is not configured. */
export function Turnstile({ onToken }: { onToken: (token: string | null) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!env.turnstileSiteKey || !ref.current) return
    let id: string | undefined
    let cancelled = false
    loadScript().then(() => {
      if (cancelled || !ref.current || !window.turnstile) return
      id = window.turnstile.render(ref.current, {
        sitekey: env.turnstileSiteKey,
        callback: (t: string) => onToken(t),
        'expired-callback': () => onToken(null),
        'error-callback': () => onToken(null),
      })
    })
    return () => {
      cancelled = true
      if (id && window.turnstile) window.turnstile.remove(id)
    }
  }, [onToken])
  if (!env.turnstileSiteKey) return null
  return <div ref={ref} className="min-h-[65px]" />
}

export const captchaRequired = () => !!env.turnstileSiteKey

/**
 * Turnstile state for a form. Tokens are single use, so call `reset()` after every request that sent one
 * (successful or not); remounting the widget fetches a fresh token.
 */
export function useCaptcha() {
  const [token, setToken] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)
  const onToken = useCallback((t: string | null) => setToken(t), [])
  const reset = useCallback(() => { setToken(null); setNonce((n) => n + 1) }, [])
  return {
    token: token ?? undefined,
    missing: captchaRequired() && !token,
    reset,
    element: <Turnstile key={nonce} onToken={onToken} />,
  }
}

export const CAPTCHA_MISSING = 'Please complete the verification challenge.'
