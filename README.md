# Rollcall — Attendance management SaaS

React 19 + Vite + TypeScript on Netlify (static site + Functions), Supabase (Postgres, Auth, Storage,
Realtime) and Square subscriptions. Installable as a Progressive Web App.
Architecture, schema and the original phase plan: [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md).
Running it in production (deploys, monitoring, backups and recovery, spam): [`docs/OPERATIONS.md`](docs/OPERATIONS.md).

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
| Platform | Organization approvals (with Telnyx SMS and *Mark as spam*), plans and pricing, billing settings, comp/trial controls, System health (errors, signup protection, blocked domains) |
| Account | Profile, password, two-step verification (authenticator app; required for platform admins) |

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
bash scripts/write-test-env.sh  # writes .env.local from the running stack (Square points at the test mock)
npm run dev                   # http://localhost:5173 — also serves netlify/functions at /api/*
```

Make yourself the platform operator (approves organizations, manages plans). After signing up and verifying:

```sql
insert into platform_admins (user_id) select id from auth.users where email = 'you@example.com';
```

Platform pages then ask you to set up an authenticator app (two-step verification is required for admins).

### Tests

```bash
npm run lint && npm run typecheck
npm test                      # unit tests (Vitest): app helpers, Square mapping, webhook signatures, error grouping
npx supabase test db          # pgTAP (221 tests): tenant isolation sweep, roles, attendance, absences, kiosks,
                              #   reports, billing, signup spam hook, admin two-step verification
npm run build                 # config check + type check + build; fails if server secrets leak into dist/
node e2e/phase1.mjs … phase9.mjs   # browser E2E (needs supabase + `npm run dev` running; phase8 has no suite)
bash scripts/backup-drill.sh  # backup → wipe → restore → compare, on the local stack (destroys local data)
```

The same checks run on GitHub for every push (`.github/workflows/ci.yml`). `e2e/phase7.mjs` tests billing
against a local **mock** of the Square API (`e2e/mock-square.mjs`), using the test values that
`scripts/write-test-env.sh` puts in `.env.local`.

Other scripts: `node scripts/marketing-screens.mjs` re-captures the homepage screenshots from a seeded demo
organization; `node scripts/render-icons.mjs` re-renders the PWA icons.

## Deployment runbook

### 1. Supabase (hosted project)
1. `npx supabase link --project-ref <ref>` then `npx supabase db push` to apply `supabase/migrations`.
   Enable the **pg_cron** extension first (Database → Extensions) so the nightly cleanup job is scheduled.
2. Auth → URL configuration: Site URL = your Netlify URL; add `https://<site>/**` to the redirect URLs.
3. Auth → Providers → Email: keep "Confirm email" on; minimum password length 8, letters + digits.
4. Auth → SMTP: configure a real SMTP provider (the built-in one is for testing and heavily rate-limited),
   then raise Auth → Rate limits → emails per hour to suit.
5. **Auth → Hooks → Before User Created → Postgres function `private.before_user_created`.** This is the
   signup spam filter; without it, signups are only protected by CAPTCHA and approval. (`npx supabase
   config push` applies this and the MFA setting from `supabase/config.jsonc`.)
6. **Auth → Bot protection → Cloudflare Turnstile**, using the secret key that matches `VITE_TURNSTILE_SITE_KEY`.
   Create the Turnstile widget at dash.cloudflare.com for your site's domain.
7. Auth → Multi-Factor → keep **TOTP (app authenticator)** enabled (required for platform admins).
8. Database → Backups: on a paid plan, enable **Point-in-Time Recovery**. Then set up the nightly off-site
   backup (docs/OPERATIONS.md §3).
9. Add the first platform admin with the SQL above.

### 2. Netlify environment variables

| Variable | Scope | Notes |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Build + functions | Public values. |
| `VITE_TURNSTILE_SITE_KEY` | Build | Bot check (Cloudflare Turnstile) on sign-up, sign-in, password reset and the absence form. **Required for production builds** (or set `ALLOW_NO_CAPTCHA=true`). |
| `SUPABASE_SERVICE_ROLE_KEY` | Builds + Functions | **Secret.** Never prefix with `VITE_`. The Builds scope lets the production config check see it. |
| `APP_URL` | Functions | e.g. `https://app.example.com` (links in SMS and invites). |
| `FORM_TOKEN_SECRET` | Functions | **Secret.** Signs absence-form sessions. `openssl rand -base64 48` |
| `TURNSTILE_SECRET_KEY` | Builds + Functions | **Secret.** Required with the site key; the absence form refuses submissions if the site key is set but this is missing. |
| `TELNYX_API_KEY` | Functions | **Secret.** Approval/denial/suspension SMS. |
| `TELNYX_FROM_NUMBER` and/or `TELNYX_MESSAGING_PROFILE_ID` | Functions | US numbers need A2P 10DLC registration. |
| `SQUARE_ENVIRONMENT` | Functions | `sandbox` or `production`. |
| `SQUARE_ACCESS_TOKEN` | Functions | **Secret.** From the Square Developer Dashboard. |
| `SQUARE_APPLICATION_ID`, `SQUARE_LOCATION_ID` | Functions | Public identifiers, handed to the card form. |
| `SQUARE_WEBHOOK_SIGNATURE_KEY` | Functions | **Secret.** From the webhook subscription. |
| `SQUARE_WEBHOOK_URL` | Functions | Exactly the notification URL registered in Square: `https://<site>/api/square-webhook`. |
| `SQUARE_VERSION` | Functions | Optional API version pin (default `2025-01-23`). |
| `SKIP_CONFIG_CHECK` | Build | Emergency only: `true` skips the production config check. |

Production builds (`CONTEXT=production` on Netlify) run `scripts/check-production-config.mjs` first. The build
stops if a required value is missing, if Square is half configured, or if a secret uses the `VITE_` prefix.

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

### 4. Deploy pipeline, monitoring and backups
Production deploys run from GitHub Actions after CI passes: migrations, then build and publish, then a smoke
test with automatic rollback. The nightly backup and uptime monitoring are set up there too. Follow
[`docs/OPERATIONS.md`](docs/OPERATIONS.md) §1–3 to set them up.

### 5. After deploy
* Visit `/` (homepage and pricing), register a test organization, approve it, and subscribe in sandbox.
* Point an uptime monitor at `https://<site>/api/health`.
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
- Public functions are rate limited per IP or device; staff invitations per sender and organization.
- Every new account passes a Supabase Auth hook (`private.before_user_created`). It refuses disposable email
  domains, honeypot or instant submissions, links in names, and too many signups per address or domain.
  CAPTCHA covers every auth form, and new organizations still need approval. See docs/OPERATIONS.md §5.
- Platform-admin powers need a session verified with an authenticator app (aal2). This is enforced in
  `private.is_platform_admin()`, which every admin policy and function uses.
- A test sweep checks every table that has an `organization_id`. Another organization's member and anonymous
  visitors must see nothing in any of them, and new tables are covered automatically. It also checks that
  every table has RLS and only the two intended functions are callable anonymously.
- Errors from browsers and functions are recorded (with secrets stripped from URLs) and shown under System
  health; `/api/health` serves uptime monitors.

## Limits worth knowing

- A web page cannot lock a device. Kiosk mode runs full-screen with a PIN-protected exit; use the device's
  own Guided Access / screen pinning / kiosk mode (see *Kiosk Setup*) to keep it there.
- The PWA installs from the browser; it is not distributed through the App Store or Google Play.
- Offline: check-in and kiosk scans are queued on the device and shown as waiting to sync; other edits need
  a connection. The app opens offline only on a device that has used it online before.
- Reports are capped at 20,000 rows and 366 days per run. PDF exports use standard fonts (Latin characters).
- The plan *organization limit* is shown on the pricing page but not enforced (each account owns one organization).
- CAPTCHA, the Supabase Auth hook settings, PITR backups and SMTP are configured in the Supabase and Cloudflare
  dashboards. The app cannot switch them on by itself; the production config check covers only the Netlify side.
