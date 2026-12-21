# Rollcall — Attendance management SaaS

React + Vite + TypeScript on Netlify, Supabase (Postgres, Auth, Storage, Realtime), Square billing (Phase 7).
See [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md) for architecture, schema and phase plan.

## Status

| Phase | Scope | State |
|---|---|---|
| 1 Foundation | Design system, app shell, registration + email verification, approval workflow, platform admin console, org settings, staff invites/roles, RLS | **Done** |
| 2–8 | Attendance, absences, design studio, kiosk, reports, billing/marketing/PWA, QA | Not started. Their navigation items open a "not built yet" screen. |

## Local development

Requirements: Node 20+, Docker.

```bash
npm install
npx supabase start            # local Postgres/Auth/Storage + Mailpit (emails) at http://127.0.0.1:54324
npx supabase status -o env    # copy API_URL / ANON_KEY / SERVICE_ROLE_KEY into .env.local (see .env.example)
npm run dev                   # http://localhost:5173 — also serves netlify/functions at /api/*
```

Make yourself the platform operator (approves organizations). After signing up and verifying:

```sql
insert into platform_admins (user_id) select id from auth.users where email = 'you@example.com';
```

### Tests

```bash
npm test                      # unit tests (Vitest)
npx supabase test db          # pgTAP: registration, approval, invites, cross-organization RLS isolation
node e2e/phase1.mjs           # browser E2E (needs supabase + dev server running)
npm run lint && npm run typecheck && npm run build   # build also fails if server secrets leak into dist/
```

## Deployment

**Supabase (hosted project)**
1. `npx supabase link --project-ref <ref>` then `npx supabase db push` to apply `supabase/migrations`.
2. Auth → URL configuration: Site URL = your Netlify URL; add `https://<site>/**` to redirect URLs.
3. Auth → Providers → Email: keep "Confirm email" on; set minimum password length 8, letters + digits.
4. Auth → SMTP: configure a real SMTP provider (the built-in one is for testing and heavily rate-limited).
5. Optional: Auth → Bot protection → Cloudflare Turnstile (set the same site key in `VITE_TURNSTILE_SITE_KEY`).

**Netlify** — environment variables (Site settings → Environment variables):

| Variable | Scope | Notes |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Build + functions | Public values. |
| `VITE_TURNSTILE_SITE_KEY` | Build | Optional. |
| `SUPABASE_SERVICE_ROLE_KEY` | Functions only | **Secret.** Never prefix with `VITE_`. |
| `TELNYX_API_KEY` | Functions only | **Secret.** Approval/denial/suspension SMS. |
| `TELNYX_FROM_NUMBER` and/or `TELNYX_MESSAGING_PROFILE_ID` | Functions only | US numbers need A2P 10DLC registration. |
| `APP_URL` | Functions | e.g. `https://app.example.com` (used in SMS and invite links). |

Without Telnyx credentials, decisions still work. The SMS is recorded as `skipped` in `notification_log`
and shown to the admin.

## Security model (summary)

- RLS on every table. Role checks run in `SECURITY DEFINER` SQL functions with an empty `search_path`.
- Organizations cannot approve themselves: `approval_status` has no client UPDATE grant and changes only via `admin_set_organization_status` (platform admins).
- Invite tokens are stored as SHA-256 hashes, are single-use, expire after 7 days, and are bound to the invited email.
- The service-role key is used only inside Netlify Functions, after the caller's own permissions were checked by RLS.
