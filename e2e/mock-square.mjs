// A small in-memory stand-in for the parts of the Square API Rollcall uses, for local E2E tests only.
// It mirrors Square's request/response shapes (Catalog, Customers, Cards, Subscriptions, Invoices)
// closely enough to exercise our server code; it is not a substitute for testing against the sandbox.
import { createServer } from 'node:http'
import { createHmac, randomUUID } from 'node:crypto'

export function startMockSquare({ port = 4010, token = 'test-access-token' } = {}) {
  const state = { catalog: new Map(), customers: new Map(), cards: new Map(), subscriptions: new Map(), invoices: new Map(), requests: [], idem: new Map() }
  const id = (p) => `${p}_${randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`
  const err = (status, code, category, detail) => ({ status, body: { errors: [{ code, category, detail }] } })

  const routes = [
    ['POST', /^\/v2\/catalog\/object$/, (b) => {
      const obj = { ...b.object, id: id(b.object.type === 'SUBSCRIPTION_PLAN' ? 'PLAN' : 'VAR'), version: 1 }
      state.catalog.set(obj.id, obj)
      return { body: { catalog_object: obj } }
    }],
    ['POST', /^\/v2\/customers$/, (b) => {
      const c = { id: id('CUST'), company_name: b.company_name, email_address: b.email_address, reference_id: b.reference_id }
      state.customers.set(c.id, c)
      return { body: { customer: c } }
    }],
    ['POST', /^\/v2\/cards$/, (b) => {
      if (b.source_id === 'cnon:card-declined') return err(402, 'CARD_DECLINED', 'PAYMENT_METHOD_ERROR', 'Card declined.')
      if (!state.customers.has(b.card?.customer_id)) return err(400, 'NOT_FOUND', 'INVALID_REQUEST_ERROR', 'Customer not found')
      const second = b.source_id === 'cnon:card-mastercard'
      const card = { id: id('CARD'), card_brand: second ? 'MASTERCARD' : 'VISA', last_4: second ? '4444' : '1111', exp_month: 12, exp_year: 2030, customer_id: b.card.customer_id, verification_token: b.verification_token ?? null }
      state.cards.set(card.id, card)
      return { body: { card } }
    }],
    ['GET', /^\/v2\/cards\/([^/]+)$/, (_b, [cid]) => (state.cards.has(cid) ? { body: { card: state.cards.get(cid) } } : err(404, 'NOT_FOUND', 'INVALID_REQUEST_ERROR', 'Card not found'))],
    ['POST', /^\/v2\/subscriptions$/, (b) => {
      if (!state.catalog.has(b.plan_variation_id)) return err(400, 'NOT_FOUND', 'INVALID_REQUEST_ERROR', 'Plan variation not found')
      const today = new Date().toISOString().slice(0, 10)
      const s = { id: id('SUB'), location_id: b.location_id, plan_variation_id: b.plan_variation_id, customer_id: b.customer_id, card_id: b.card_id,
        start_date: b.start_date ?? today, status: (b.start_date ?? today) > today ? 'PENDING' : 'ACTIVE', timezone: b.timezone, actions: [] }
      if (s.status === 'ACTIVE') s.charged_through_date = addMonths(today, 1)
      state.subscriptions.set(s.id, s)
      return { body: { subscription: publicSub(s) } }
    }],
    ['GET', /^\/v2\/subscriptions\/([^/]+)$/, (_b, [sid], q) => {
      const s = state.subscriptions.get(sid)
      if (!s) return err(404, 'NOT_FOUND', 'INVALID_REQUEST_ERROR', 'Subscription not found')
      return { body: { subscription: publicSub(s, q.get('include') === 'actions') } }
    }],
    ['PUT', /^\/v2\/subscriptions\/([^/]+)$/, (b, [sid]) => {
      const s = state.subscriptions.get(sid)
      if (b.subscription?.card_id) s.card_id = b.subscription.card_id
      return { body: { subscription: publicSub(s) } }
    }],
    ['POST', /^\/v2\/subscriptions\/([^/]+)\/swap-plan$/, (b, [sid]) => {
      const s = state.subscriptions.get(sid)
      s.actions.push({ id: id('ACT'), type: 'SWAP_PLAN', effective_date: s.charged_through_date ?? s.start_date, new_plan_variation_id: b.new_plan_variation_id })
      return { body: { subscription: publicSub(s), actions: s.actions } }
    }],
    ['POST', /^\/v2\/subscriptions\/([^/]+)\/cancel$/, (_b, [sid]) => {
      const s = state.subscriptions.get(sid)
      s.canceled_date = s.charged_through_date ?? s.start_date
      s.actions.push({ id: id('ACT'), type: 'CANCEL', effective_date: s.canceled_date })
      return { body: { subscription: publicSub(s), actions: s.actions } }
    }],
    ['DELETE', /^\/v2\/subscriptions\/([^/]+)\/actions\/([^/]+)$/, (_b, [sid, aid]) => {
      const s = state.subscriptions.get(sid)
      const a = s.actions.find((x) => x.id === aid)
      if (!a) return err(404, 'NOT_FOUND', 'INVALID_REQUEST_ERROR', 'Action not found')
      s.actions = s.actions.filter((x) => x.id !== aid)
      if (a.type === 'CANCEL') delete s.canceled_date
      return { body: { subscription: publicSub(s) } }
    }],
    ['POST', /^\/v2\/invoices\/search$/, (b) => {
      const ids = b.query?.filter?.customer_ids ?? []
      return { body: { invoices: [...state.invoices.values()].filter((i) => ids.includes(i.primary_recipient.customer_id)) } }
    }],
  ]

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`)
    let raw = ''
    for await (const c of req) raw += c
    const body = raw ? JSON.parse(raw) : undefined
    state.requests.push({ method: req.method, path: url.pathname, body, auth: req.headers.authorization, version: req.headers['square-version'] })
    let out = err(404, 'NOT_FOUND', 'INVALID_REQUEST_ERROR', `No mock for ${req.method} ${url.pathname}`)
    if (req.headers.authorization !== `Bearer ${token}`) out = err(401, 'UNAUTHORIZED', 'AUTHENTICATION_ERROR', 'Bad token')
    else {
      for (const [m, re, fn] of routes) {
        const match = req.method === m && url.pathname.match(re)
        if (!match) continue
        // Square replays the original response for a repeated idempotency key.
        const key = body?.idempotency_key && `${m} ${url.pathname} ${body.idempotency_key}`
        if (key && state.idem.has(key)) { out = state.idem.get(key); break }
        out = fn(body, match.slice(1), url.searchParams)
        if (key && !out.status) state.idem.set(key, out)
        break
      }
    }
    res.writeHead(out.status ?? 200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(out.body))
  })
  server.listen(port)

  return {
    state,
    close: () => new Promise((r) => { server.closeAllConnections(); server.close(r) }),
    requests: (path) => state.requests.filter((r) => (typeof path === 'string' ? r.path === path : path.test(r.path))),
    /** Simulates Square starting billing: the subscription becomes ACTIVE and is paid through next month. */
    activate(sid) { const s = state.subscriptions.get(sid); s.status = 'ACTIVE'; s.charged_through_date = addMonths(new Date().toISOString().slice(0, 10), 1); return s },
    addInvoice(sid, { status, amount, dueDate }) {
      const s = state.subscriptions.get(sid)
      const inv = { id: id('INV'), invoice_number: String(state.invoices.size + 1).padStart(6, '0'), status, subscription_id: sid, primary_recipient: { customer_id: s.customer_id },
        payment_requests: [{ due_date: dueDate, computed_amount_money: { amount, currency: 'USD' } }], public_url: `https://squareupsandbox.com/pay-invoice/${randomUUID()}`, updated_at: new Date().toISOString() }
      state.invoices.set(inv.id, inv)
      return inv
    },
    setInvoiceStatus(iid, status) { state.invoices.get(iid).status = status },
  }
}

function publicSub(s, withActions = false) {
  const { actions, ...rest } = s
  return withActions ? { ...rest, actions } : rest
}
function addMonths(day, n) { const d = new Date(`${day}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10) }

/** Signs a webhook body the way Square does (HMAC-SHA256 of notification URL + body, base64). */
export const signWebhook = (url, body, key) => createHmac('sha256', key).update(url + body).digest('base64')

/** Stand-in for Square's Web Payments SDK served to the browser in tests (the real one cannot load here). */
export const FAKE_WEB_SDK = `
window.Square = { payments(appId, locationId) {
  window.__squareInit = { appId, locationId };
  return {
    async card() {
      let host;
      return {
        async attach(el) { host = typeof el === 'string' ? document.querySelector(el) : el; host.innerHTML = '<input aria-label="Card number" style="width:100%;height:40px;border:1px solid #ccc;border-radius:6px;padding:0 8px">'; },
        async tokenize() {
          const v = host.querySelector('input').value.replace(/\\s/g, '');
          if (!v) return { status: 'Invalid', errors: [{ message: 'Enter a card number.' }] };
          return { status: 'OK', token: v === '4000000000000002' ? 'cnon:card-declined' : v.startsWith('5') ? 'cnon:card-mastercard' : 'cnon:card-nonce-ok' };
        },
        async destroy() { return true; },
      };
    },
    async verifyBuyer(token, details) { window.__verifyDetails = details; return { token: 'verf-' + token.slice(5) }; },
  };
} };`
