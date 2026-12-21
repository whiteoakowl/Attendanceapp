import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Alert, Spinner } from '@/design-system'

/**
 * Square Web Payments SDK card field. Card numbers are entered inside Square's own iframe and never
 * touch this app; tokenize() returns a single-use token that the billing function exchanges for a
 * card on file using the server-side access token.
 */
interface SquareCard {
  attach(el: HTMLElement): Promise<void>
  tokenize(): Promise<{ status: string; token?: string; errors?: { message: string }[] }>
  destroy(): Promise<boolean>
}
interface SquarePayments {
  card(): Promise<SquareCard>
  verifyBuyer(token: string, details: Record<string, unknown>): Promise<{ token?: string } | null>
}
declare global {
  interface Window { Square?: { payments(appId: string, locationId: string): SquarePayments } }
}

const SDK_URL = { sandbox: 'https://sandbox.web.squarecdn.com/v1/square.js', production: 'https://web.squarecdn.com/v1/square.js' }
let loading: Promise<void> | null = null

function loadSdk(env: 'sandbox' | 'production') {
  if (window.Square) return Promise.resolve()
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = SDK_URL[env]
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => { loading = null; reject(new Error('Could not load the secure card form. Check your connection and try again.')) }
    document.head.appendChild(s)
  })
  return loading
}

export interface CardFieldHandle {
  /** Returns a card token plus a buyer-verification token (3-D Secure) when Square requires one. */
  tokenize(opts: { amountCents: number; currency: string; contactName?: string; email?: string }): Promise<{ card_token: string; verification_token: string | null }>
}

export const CardField = forwardRef<CardFieldHandle, { applicationId: string; locationId: string; environment: 'sandbox' | 'production' }>(
  function CardField({ applicationId, locationId, environment }, ref) {
    const host = useRef<HTMLDivElement>(null)
    const state = useRef<{ payments: SquarePayments; card: SquareCard } | null>(null)
    const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
      let cancelled = false
      let card: SquareCard | null = null
      loadSdk(environment)
        .then(async () => {
          const payments = window.Square!.payments(applicationId, locationId)
          card = await payments.card()
          if (cancelled) return void card.destroy()
          await card.attach(host.current!)
          state.current = { payments, card }
          setStatus('ready')
        })
        .catch((e: unknown) => { if (!cancelled) { setStatus('error'); setError(e instanceof Error ? e.message : 'The card form could not start.') } })
      return () => { cancelled = true; state.current = null; void card?.destroy() }
    }, [applicationId, locationId, environment])

    useImperativeHandle(ref, () => ({
      async tokenize({ amountCents, currency, contactName, email }) {
        const s = state.current
        if (!s) throw new Error('The card form is still loading.')
        const result = await s.card.tokenize()
        if (result.status !== 'OK' || !result.token) throw new Error(result.errors?.[0]?.message ?? 'Check the card details and try again.')
        let verification: string | null
        try {
          const v = await s.payments.verifyBuyer(result.token, {
            amount: (amountCents / 100).toFixed(2), currencyCode: currency, intent: 'STORE',
            billingContact: { ...(contactName ? { givenName: contactName } : {}), ...(email ? { email } : {}) },
          })
          verification = v?.token ?? null
        } catch (e) {
          throw new Error(e instanceof Error && e.message ? `Card verification failed: ${e.message}` : 'Card verification failed.', { cause: e })
        }
        return { card_token: result.token, verification_token: verification }
      },
    }), [])

    return (
      <div className="relative">
        {status === 'loading' && <div className="absolute inset-0 flex items-center justify-center"><Spinner /></div>}
        {status === 'error' && <Alert tone="danger">{error}</Alert>}
        {/* Square measures this element when attaching, so it stays laid out while loading. */}
        <div ref={host} data-testid="square-card" className={status === 'error' ? 'hidden' : 'min-h-24'} />
        {status === 'ready' && <p className="mt-1 text-xs text-muted">Card details are entered securely with Square and never stored by Rollcall.</p>}
      </div>
    )
  },
)
