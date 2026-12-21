# Rollcall — Attendance management SaaS

React 19 + Vite + TypeScript on Netlify (static site + Functions), Supabase (Postgres, Auth, Storage,
Realtime) and Square subscriptions. Installable as a Progressive Web App.
Architecture, schema and the original phase plan: [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md).

## What is in the app

| Area | Screens |
|---|---|
| Public | Homepage with pricing (`/`), registration, sign-in, password reset, legal pages, code-locked absence form (`/absence/:slug`), kiosk runtime (`/kiosk`) |
| Attendance | Dashboard, class attendance spreadsheets, overall group spreadsheet, check-in/out (ID, USB/Bluetooth scanner, camera), history |
| Members | Roster, class rosters, CSV/XLSX import with confirmation before overwriting |
| Absences | Form builder (questions, access code, publish), submissions review, absence log |
| Design studio | Name tag designer (text, fields, barcode, QR, logo, shapes), templates, duplex printing with schedules on the back, member schedules |
| Kiosk | Kiosk dashboard, designer with live preview, device pairing codes, exit PIN, lock-down guides |
| Reports | Rosters, daily/monthly/member attendance, absences, check-in/out logs; print, PDF, Excel, CSV; export center |
| Settings | Organization, staff and roles, subscription and billing |
| Platform | Organization approvals (with Telnyx SMS), plans and pricing, billing settings, comp/trial controls |

### Account states

* Registration → **pending** until a platform admin approves it. Pending, denied and suspended
  organizations cannot use the app.
* Approval starts a free trial (default 14 days, set in *Plans & Pricing*). Billing opens only after approval.
* **Full access**: in trial, subscription active or pending, canceled but still paid through the period,
  past due but within the grace period (default 7 days), billing switched off platform-wide, or comped.
* Otherwise the organization is **read-only**: everyone can view and export, nothing new can be recorded
  (enforced by row-level security; kiosks and the absence form stop accepting submissions). A banner explains
  why and links to billing.

## Local development

Requirements: Node 20+, Docker.

```bash
npm install
npx supabase start            # local Postgres/Auth/Storage + Mailpit (emails) at http://127.0.0.1:54324
npx supabase status -o env    # copy API_URL / ANON_KEY / SERVICE_ROLE_KEY into .env.local (see .env.example)
npm run dev                   # http://localhost:5173 — also serves netlify/functions at /api/*
```

Make yourself the platform operator (approves organizations, manages plans). After signing up and verifying:

```sql
insert into platform_admins (user_id) select id from auth.users where email = 'you@example.com';
```

### Tests

```bash
npm run lint && npm run typecheck
npm test                      # unit tests (Vitest): app helpers, Square mapping, webhook signatures
npx supabase test db          # pgTAP (177 tests): RLS isolation, roles, attendance, absences, kiosks, reports, billing
npm run build                 # also fails if server secrets leak into dist/
node e2e/phase1.mjs … phase7.mjs   # browser E2E (needs supabase + `npm run dev` running)
```

`e2e/phase7.mjs` tests billing against a local **mock** of the Square API (`e2e/mock-square.mjs`). Add these
test values to `.env.local` and restart `npm run dev` before running it:

```
SQUARE_API_BASE=http://localhost:4010
SQUARE_ENVIRONMENT=sandbox
SQUARE_ACCESS_TOKEN=test-access-token
SQUARE_APPLICATION_ID=sandbox-sq0idb-test
SQUARE_LOCATION_ID=LTEST123
SQUARE_WEBHOOK_SIGNATURE_KEY=test-signature-key
SQUARE_WEBHOOK_URL=http://localhost:5173/api/square-webhook
```

Other scripts: `node scripts/marketing-screens.mjs` re-captures the homepage screenshots from a seeded demo
organization; `node scripts/render-icons.mjs` re-renders the PWA icons.

## Deployment runbook

### 1. Supabase (hosted project)
1. `npx supabase link --project-ref <ref>` then `npx supabase db push` to apply `supabase/migrations`.
2. Auth → URL configuration: Site URL = your Netlify URL; add `https://<site>/**` to the redirect URLs.
3. Auth → Providers → Email: keep "Confirm email" on; minimum password length 8, letters + digits.
4. Auth → SMTP: configure a real SMTP provider (the built-in one is for testing and heavily rate-limited).
5. Optional: Auth → Bot protection → Cloudflare Turnstile (same site key as `VITE_TURNSTILE_SITE_KEY`).
6. Add the first platform admin with the SQL above.

### 2. Netlify environment variables

| Variable | Scope | Notes |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Build + functions | Public values. |
| `VITE_TURNSTILE_SITE_KEY` | Build | Optional bot check on registration. |
| `SUPABASE_SERVICE_ROLE_KEY` | Functions | **Secret.** Never prefix with `VITE_`. |
| `APP_URL` | Functions | e.g. `https://app.example.com` (links in SMS and invites). |
| `FORM_TOKEN_SECRET` | Functions | **Secret.** Signs absence-form sessions. `openssl rand -base64 48` |
| `TURNSTILE_SECRET_KEY` | Functions | **Secret.** Optional; bot check is skipped when unset. |
| `TELNYX_API_KEY` | Functions | **Secret.** Approval/denial/suspension SMS. |
| `TELNYX_FROM_NUMBER` and/or `TELNYX_MESSAGING_PROFILE_ID` | Functions | US numbers need A2P 10DLC registration. |
| `SQUARE_ENVIRONMENT` | Functions | `sandbox` or `production`. |
| `SQUARE_ACCESS_TOKEN` | Functions | **Secret.** From the Square Developer Dashboard. |
| `SQUARE_APPLICATION_ID`, `SQUARE_LOCATION_ID` | Functions | Public identifiers, handed to the card form. |
| `SQUARE_WEBHOOK_SIGNATURE_KEY` | Functions | **Secret.** From the webhook subscription. |
| `SQUARE_WEBHOOK_URL` | Functions | Exactly the notification URL registered in Square: `https://<site>/api/square-webhook`. |
| `SQUARE_VERSION` | Functions | Optional API version pin (default `2025-01-23`). |

Without Telnyx credentials, approvals still work. The SMS is recorded as `skipped` and shown to the admin.
Without Square credentials, the billing page says online payments are not set up, and organizations stay
on their trial (or can be comped by a platform admin).

### 3. Square
1. Create an application in the Square Developer Dashboard. Use sandbox credentials first.
2. Webhooks → add a subscription to `https://<site>/api/square-webhook` for `subscription.created`,
   `subscription.updated`, `invoice.payment_made`, `invoice.scheduled_charge_failed`, `invoice.updated`,
   `invoice.canceled`. Copy the signature key into `SQUARE_WEBHOOK_SIGNATURE_KEY`.
3. In the app, open **Plans & Pricing** as a platform admin. Create the plans, then press **Publish** on each
   to create the Square catalog plan and price variations. Unpublished prices cannot be bought.
   A changed price becomes a new variation; existing subscribers keep their price.
4. Test a sandbox checkout with Square's test cards, then switch to production credentials.

### 4. After deploy
* Visit `/` (homepage and pricing), register a test organization, approve it, and subscribe in sandbox.
* The service worker (`/sw.js`) and manifests are served with `Cache-Control: no-cache` (see `netlify.toml`);
  installed apps update on the next visit after a deploy.
* Replace the placeholder Terms and Privacy pages (`src/features/legal/LegalPage.tsx`) with reviewed text before launch.

## Security model (summary)

- RLS on every table. Role checks run in `SECURITY DEFINER` SQL functions with an empty `search_path`.
- Organizations cannot approve themselves: `approval_status` changes only via a platform-admin function.
- The service-role key, Square token, webhook key and Telnyx key are used only in Netlify Functions, after
  the caller's own permissions were checked. `npm run build` fails if any of them appear in `dist/`.
- Payments are never trusted from the browser. The browser only sends a single-use card token from Square's
  card form. Subscription state is stored from Square API responses. Webhooks are HMAC-verified,
  de-duplicated by event id, and only trigger a fresh read from the Square API.
- Kiosk devices hold a revocable device token (stored hashed); the absence form needs the organization's
  access code and only reveals a first name and last initial when searching.
- Invite tokens are SHA-256 hashed, single use, expire after 7 days and are bound to the invited email.
- Public functions are rate limited per IP or device.

## Limits worth knowing

- A web page cannot lock a device. Kiosk mode runs full-screen with a PIN-protected exit; use the device's
  own Guided Access / screen pinning / kiosk mode (see *Kiosk Setup*) to keep it there.
- The PWA installs from the browser; it is not distributed through the App Store or Google Play.
- Offline: check-in and kiosk scans are queued on the device and shown as waiting to sync; other edits need
  a connection. The app opens offline only on a device that has used it online before.
- Reports are capped at 20,000 rows and 366 days per run. PDF exports use standard fonts (Latin characters).
- The plan *organization limit* is shown on the pricing page but not enforced (each account owns one organization).
