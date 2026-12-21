# Attendance SaaS — Implementation Plan

Status: **implemented, phases 1–8 complete** (see README for setup, deployment and known limits) · Prepared 2026-12-21 · Updated 2026-12-21

---

## 0. Repository inspection

| Item | Finding |
|---|---|
| Commits | None. Branch `claude/focused-wright-i0h1ur` has no history. |
| Remote branches | None (`git ls-remote origin` returns nothing). |
| Files | None other than `.git`. |
| Existing Supabase schema / migrations | None in repo. |
| Existing Netlify config | None. |

**Conclusion:** there is no existing application, so nothing needs preserving or migrating.
If a Supabase project already exists with tables in it, or if code lives in another repo or
branch, say so before Phase 1 starts and this plan will be reconciled with it.

---

## 1. Proposed architecture

```
┌──────────────────────────── Netlify ────────────────────────────┐
│  Static SPA (Vite + React + TS)          Netlify Functions       │
│  ├─ /            marketing (prerendered)  ├─ square-checkout      │
│  ├─ /app/*       authenticated app        ├─ square-webhook       │
│  ├─ /kiosk/:slug kiosk shell              ├─ public-absence       │
│  └─ /absence/:slug public form            ├─ kiosk-scan           │
│                                           ├─ notify (email)       │
│                                           └─ admin-actions        │
└───────────────┬───────────────────────────────┬─────────────────┘
                │ anon key + user JWT (RLS)     │ service-role key (server only)
                ▼                               ▼
┌──────────────────────────── Supabase ───────────────────────────┐
│ Auth · Postgres (RLS on every table) · Storage · Realtime        │
│ SQL RPC functions for transactional ops (check-in, import, etc.) │
└─────────────────────────────────────────────────────────────────┘
                                ▲
                       Square (Subscriptions, Checkout, Webhooks)
```

### Stack

| Concern | Choice | Reason |
|---|---|---|
| Build | Vite + React 19 + TypeScript (strict) | Fast builds and code-splitting; static output suits Netlify. |
| Routing | React Router (data router) with lazy routes | Heavy screens (designer, reports, kiosk builder) load only when opened. |
| Server state | TanStack Query | Caching and request dedup, plus optimistic updates for check-ins. |
| Styling | Tailwind CSS with design tokens as CSS variables | Enforces the 8px scale and one shared palette. |
| Primitives | Radix UI (menus, dialogs, popovers, tabs, tooltips) | Accessible behaviour; we own all visual styling. |
| Icons | Lucide | One consistent outline icon set. |
| Tables / spreadsheets | TanStack Table + TanStack Virtual | Sorting and filtering, with row virtualisation for large rosters. |
| Forms | React Hook Form + Zod | The same Zod schemas validate in the browser and in Netlify Functions. |
| Charts | Recharts (only on dashboard and reports) | Lightweight; lazy-loaded. |
| CSV | Papaparse | Streaming parse with a worker. |
| XLSX read/write | ExcelJS | Maintained, no CDN-only install, and writes styled sheets. |
| PDF | jsPDF + jspdf-autotable (reports); pdf-lib (print sheets) | Reports need tables; print sheets need exact placement in inches. |
| Barcodes (generate) | bwip-js (Code 128 default, QR optional) | Vector output for print. |
| Barcodes (scan) | Native `BarcodeDetector` when available, else `@zxing/browser` | Native is faster on Android/Chrome; ZXing covers iOS Safari. |
| Canvas editor | Konva / react-konva | Transforms, hit-testing, layering, export to high-DPI image. |
| PWA | vite-plugin-pwa (Workbox) | Manifest, icons, install prompt, app-shell caching. |
| Offline queue | IndexedDB (idb-keyval) | Holds pending scans with visible sync status; scans are never dropped silently. |
| Server code | Netlify Functions (TypeScript) | The only place that holds the service-role key and Square secrets. |
| Notifications (non-auth) | **Telnyx** Messaging API (SMS) via a Netlify Function | Decision D4. Approval/denial/suspension notices go by SMS to the administrator's mobile number. Every attempt is logged in `notification_log`. Supabase Auth still sends the verification and password-reset emails. |
| Bot protection | Cloudflare Turnstile | Used on the public absence form and on registration (Supabase Auth supports it natively). |
| Tests | Vitest (unit), Playwright (E2E), pgTAP (RLS / SQL) | RLS isolation is tested in SQL, not assumed. |

### Folder layout

```
src/
  app/            routes, layouts, providers, route guards
  design-system/  tokens.css, Button, Input, Select, Table, Modal, Drawer, Toast, StatCard…
  features/
    auth/ orgs/ students/ classes/ import/ attendance/ checkin/ scanning/
    absences/ designer/ printing/ schedules/ kiosk/ reports/ billing/ admin/
  lib/            supabase client, query keys, formatters, barcode, offline queue
  marketing/      public site (separate layout + bundle)
netlify/functions/
supabase/
  migrations/     ordered SQL migrations (schema, RLS, functions, seeds for templates)
  tests/          pgTAP RLS tests
docs/
```

---

## 2. Design system (Phase 1 deliverable)

- **Spacing:** 4px half-step only for icon gaps; everything else 8 / 16 / 24 / 32.
- **Type:** Inter (self-hosted via @fontsource). Body 14px, table 13px, page title 20px/600, section 15px/600. No display-size headings inside the app.
- **Control heights:** 32px default, 28px compact (tables/toolbars), 40px touch (check-in, kiosk, mobile).
- **Radius:** 6px controls, 8px panels, 12px modals.
- **Colour:** neutral slate base, one indigo accent, semantic status set:
  - Present `#DCFCE7 / #166534`, Late `#FEF3C7 / #92400E`, Absent `#FEE2E2 / #991B1B`, Not checked in `#F1F5F9 / #475569`.
  - Every status also has an icon or letter, so it does not rely on colour alone.
- **Elevation:** a 1px border is the default. Shadows only for popovers, menus and modals.
- **Layout:** collapsible 240px→56px sidebar, 48px top bar with org switcher, date picker, search (⌘K) and user menu. Page content is full-width with a sticky toolbar row instead of hero headers.
- **Dark mode:** tokens are designed for it; it ships later unless requested.

A `/app/_design` route (staff-only) renders every component for visual QA.

---

## 3. Database schema

All tables have `id uuid pk default gen_random_uuid()`, `created_at`, `updated_at` (trigger).
Every tenant table carries `organization_id uuid not null references organizations` with an index,
and soft-deletable tables have `deleted_at timestamptz`.

### Identity & tenancy
| Table | Key columns | Notes |
|---|---|---|
| `user_profiles` | `id = auth.users.id`, full_name, phone | 1:1 with auth user. |
| `platform_admins` | user_id | You, the SaaS operator. Approves organizations. |
| `organizations` | name, slug (unique), org_type, contact_*, timezone, `approval_status` (pending/approved/denied/suspended), `day_start_time`, `late_after_minutes`, logo_path, settings jsonb | Timezone is required for correct "today" and lateness. |
| `organization_members` | org_id, user_id, `role` (owner/admin/staff/viewer), permissions jsonb, status | unique(org_id, user_id). |
| `organization_invites` | org_id, email, role, token_hash, expires_at, accepted_at | Token stored hashed. |
| `membership_requests` | org_id, submitted_by, details jsonb, decided_by, decided_at, decision, internal_notes | Registration record and approval history. |

### Billing
| Table | Key columns |
|---|---|
| `subscription_plans` | name, description, monthly_price_cents, annual_price_cents, currency, features jsonb, member_limit, trial_days, promo jsonb, is_active, sort, `square_plan_id`, `square_monthly_variation_id`, `square_annual_variation_id` |
| `subscriptions` | org_id, plan_id, interval, status (trialing/active/past_due/canceled/paused), square_customer_id, square_subscription_id (unique), current_period_end, cancel_at |
| `billing_events` | square_event_id (unique — idempotency), type, payload jsonb, processed_at |

### Members & classes
| Table | Key columns | Notes |
|---|---|---|
| `families` | org_id, display_name, primary_email, phone | |
| `students` | org_id, family_id, student_code (unique per org), first_name, last_name, preferred_name, email, grade, `barcode_value` (unique per org), status (active/inactive/archived), deleted_at | `student_code` is the human ID; barcode defaults to it. |
| `classes` | org_id, name, teacher, location, schedule jsonb (days/time), start_time override, late_after override, archived_at | A class roster is a class plus its enrollments. |
| `class_enrollments` | class_id, student_id, org_id | unique(class_id, student_id). |
| `member_schedules` | org_id, student_id, items jsonb (or rows: title, time, location, notes) | Generated from enrollments, with optional manual lines. |
| `import_batches` | org_id, file_path, mapping jsonb, summary jsonb, created_by | Import audit and undo reference. |

### Attendance (the core)
| Table | Key columns | Notes |
|---|---|---|
| `attendance_sessions` | org_id, `session_date date`, `class_id uuid null`, label, start_time, late_after | **class_id NULL = the overall-group session.** Unique index on `(org_id, session_date, coalesce(class_id, '00000000-…'))`. |
| `attendance_records` | session_id, org_id, student_id, `status` (present/late/absent/not_checked_in), check_in_at, check_out_at, checked_in_by, checked_out_by, source (manual/id/camera/scanner/kiosk/absence_form), note, absence_submission_id | **unique(session_id, student_id)**, so one student has one row per session. A student enrolled in three classes still has exactly one overall-group row that day. |
| `check_in_events` | org_id, record_id, student_id, direction (in/out), occurred_at, actor_user_id, kiosk_id, source, `client_event_id uuid unique` | Append-only event log. `client_event_id` makes offline replays idempotent. |
| `attendance_record_changes` | record_id, old_status, new_status, old/new times, changed_by, reason, changed_at | Written by trigger; RLS allows insert-only via trigger and never update/delete. |

"Not checked in" is not stored for every student every day. A row is **materialised lazily**:
the spreadsheet RPC left-joins enrollments to records and shows missing rows as *not checked in*.
Rows are created on first action. This keeps the table small and makes "add a date" instant.
Totals are computed by one grouped query per visible date range. If profiling shows a need, a
`session_daily_totals` table can be kept up to date by trigger.

### Absences
| Table | Key columns |
|---|---|
| `absence_forms` | org_id, public_slug (unique, random), title, description, theme jsonb, header_image_path, questions jsonb (typed schema), confirmation_message, requires_approval, is_published |
| `absence_submissions` | org_id, form_id, student_id, absence_date, answers jsonb, reason, submitter_name, submitter_contact, status (received/approved/rejected), `dedupe_key` unique, ip_hash, created_at |

Applying a submission creates or updates the overall-group record, and each class record for
classes that meet that day, as `absent` with `source='absence_form'`. If the student has already
checked in, the record is not overwritten; the submission is flagged for review instead.

### Design studio & kiosk
| Table | Key columns |
|---|---|
| `name_tag_templates` | org_id **null = system template**, category, name, width_in, height_in, document jsonb, thumbnail_path |
| `name_tag_designs` | org_id, name, width_in, height_in, document jsonb, version int, updated_by |
| `label_layouts` | org_id null = preset, paper (letter/a4), cols, rows, margins, gaps (inches) |
| `kiosk_configurations` | org_id, name, public_slug, layout jsonb, theme jsonb, actions jsonb, idle_seconds, show_fields, is_active |
| `kiosk_devices` | kiosk_id, device_name, `token_hash`, last_seen_at, revoked_at | A paired device holds a secret token instead of a user login. |
| `kiosk_sessions` | kiosk_id, device_id, started_at, ended_at, scan_count |

### Operations
| Table | Notes |
|---|---|
| `export_jobs` | For large exports run in a background function; file written to a private bucket and served by a signed URL. |
| `audit_logs` | org_id, actor, action, entity, entity_id, diff jsonb, ip_hash. Append-only. |
| `rate_limits` | key, window_start, count. Used by public functions. |

### Storage buckets
`org-logos` (public read, org-scoped write), `design-assets` (private, signed URLs),
`form-assets` (public read for published forms), `imports` (private, auto-purged after 30 days),
`exports` (private, expiring). Object paths start with `{organization_id}/`, and storage
policies check that prefix against membership. Uploads are checked for MIME type and size
both client-side and in the storage policy.

### Key indexes
`attendance_records(session_id, status)`, `attendance_records(org_id, student_id)`,
`attendance_sessions(org_id, session_date)`, `check_in_events(org_id, occurred_at desc)`,
`students(org_id, last_name, first_name) where deleted_at is null`,
trigram index on student names for search, `class_enrollments(student_id)`,
`absence_submissions(org_id, absence_date)`.

---

## 4. Security model

1. **RLS on every table**, with no exceptions. Helper functions are `security definer stable`
   and declared with `set search_path = ''`:
   - `auth_org_role(org uuid) returns role`
   - `has_org_role(org uuid, min role) returns bool`
   - `org_is_active(org uuid)`: approved, not suspended, and billing in good standing.

   Policies use the `(select auth.uid())` form so Postgres evaluates it once per query.
2. **Transactional writes go through SQL RPCs**, for example `check_in(student_code, direction,
   scope, client_event_id)`, `apply_import(batch)` and `correct_record(...)`. Each RPC re-checks
   the caller's role inside the function, so the client never writes multi-table changes directly.
3. **Public surfaces never query tables directly.**
   - *Absence form* (decision D3 — decided): the form is **locked by an organization access
     code** that the organization gives to its members. Without the code the page shows only
     the form title and a code prompt. A correct code (checked server-side, rate-limited)
     returns a short-lived signed form token; with it the family can search/select their student
     (type-ahead: preferred/first name, last name, class — no IDs or contact data), pick a date and submit.
     Admins can view and regenerate the code; regenerating invalidates the old one immediately.
     Submission goes through a Netlify Function: token check → Turnstile → rate limit → Zod → RPC.
   - *Kiosk*: the device is paired once by an admin, which stores a random token in
     localStorage (only its hash is kept in the DB). Scans go to `kiosk-scan`, which returns
     only preferred/first name, last initial and result. No roster is ever downloaded to the kiosk.
4. **Secrets:** the service-role key, Square access token and webhook signature key, Resend key
   and Turnstile secret live only in Netlify environment variables. The client bundle contains
   only `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SQUARE_APP_ID`, `VITE_SQUARE_LOCATION_ID`
   and `VITE_TURNSTILE_SITEKEY`. A CI grep fails the build if a server key name appears in `dist/`.
5. **Headers** (netlify.toml): strict CSP (Square SDK and Turnstile origins allow-listed),
   `X-Frame-Options: DENY` except kiosk, `Referrer-Policy: strict-origin-when-cross-origin`,
   `Permissions-Policy: camera=(self)`.
6. **Audit:** every status correction, role change, approval decision, import and export is written to `audit_logs`.
7. **Child data:** data minimisation (email optional, no DOB), no student PII in URLs,
   export and delete-student tooling, a configurable retention period for check-in events, and
   a privacy notice template. FERPA/COPPA/GDPR obligations depend on your customers. The app
   supports compliance but is not legal certification.

### Account state matrix (decision D2 — proposed)

| Approval | Billing | Access |
|---|---|---|
| pending | any | "Awaiting approval" screen; may view plans and start checkout. Card is not charged until approval (Square subscription created with a start date after approval, or checkout deferred until approval). |
| approved | trialing / active | Full access. |
| approved | past_due | Full access for a 7-day grace period with a banner, then read-only (exports allowed). |
| approved | canceled / none | Read-only plus billing page. Kiosk and public form disabled. |
| denied | any | Sign-in shows the denial notice. No data access. |
| suspended | any | Blocked. Platform admin can reactivate. |

These rules are enforced in `org_is_active()` (RLS / RPC), not only in the UI.

---

## 5. Key technical designs & challenges

| # | Challenge | Approach |
|---|---|---|
| 1 | **Spreadsheet scale** (500 students × 30 dates) | RPC `attendance_grid(org, class_or_overall, from, to)` returns compact rows. The grid virtualises rows and pins the name columns. Only the visible date window loads, never the full history. Edits are optimistic, then reconciled. |
| 2 | **Real-time without load** | Subscribe to Realtime `attendance_records` filtered by `session_id=in.(…)` for the dates on screen only. Unsubscribe on leave. Dashboard counts refetch on a debounced invalidation rather than per-event. |
| 3 | **USB/Bluetooth scanner detection** | A global key listener while the scan view is armed buffers characters arriving < 35 ms apart and ending in Enter/Tab, with min length 3. Human typing is ignored. Focus does not matter, and the buffer is not lost when the mouse is used. The threshold and suffix are configurable per org. |
| 4 | **Camera scanning** | Prefer `BarcodeDetector` and fall back to ZXing in a worker. Includes a camera selector (`enumerateDevices`), torch where supported, a 2.5 s per-code cooldown, and an audio + haptic confirmation. Requires HTTPS, so a Netlify deploy preview is used for device testing. |
| 5 | **Offline check-ins** | Every scan gets a `client_event_id` and goes to IndexedDB first. A persistent banner shows "Offline — N scans waiting". Replay is idempotent on the server. Students cannot be *looked up* offline (no roster cached on kiosks), so offline scans show "Saved — will confirm when online". |
| 6 | **Late calculation** | Done server-side in `check_in()` using the org timezone and class override (`now() at time zone org.tz > session.start + late_after`). The client clock is never trusted. |
| 7 | **Class vs overall attendance** (decision D1 — decided) | **Fully independent.** An Overall check-in/out touches only the overall-group session; a Class check-in/out touches only that class session. There is still exactly one overall row per student per day. |
| 8 | **Name tag editor** | react-konva. The document model is in inches (JSON: objects with type, x, y, w, h, rotation, locked, zIndex, props). Undo/redo uses an immutable history of patches, with autosave debounced 1.5 s and version-checked. Merge fields are `{{first_name}}` text tokens and a barcode object bound to `barcode_value`. Fonts are a curated self-hosted set so the canvas and PDF match exactly. |
| 9 | **Print alignment & duplex** | pdf-lib places each tag at exact inch positions. The back page mirrors positions: **long-edge flip** reverses column order within each row; **short-edge flip** reverses row order. There are per-printer X/Y nudge offsets, a calibration test sheet, and manual-duplex instructions (print fronts, reinsert, print backs). Tags are rendered at 300 DPI with text kept as vector where possible. |
| 10 | **Square subscriptions** | Plans live in `subscription_plans`. When the operator saves a plan, an admin function upserts the matching Square Catalog `SUBSCRIPTION_PLAN` and variations. Square treats priced variations as effectively immutable once subscribers exist, so a price change creates a **new variation** and existing subscribers keep theirs. Checkout uses the Web Payments SDK card tokenisation → function creates the customer, card and subscription. Webhooks (`subscription.created/updated`, `invoice.payment_made`, `invoice.scheduled_charge_failed`, `payment.updated`) are HMAC-SHA256 verified against the notification URL + raw body, de-duplicated by `event_id`, and the subscription is then re-fetched from the Square API before the DB is updated. Client redirects are never trusted. |
| 11 | **Imports** | Parse in a Web Worker. The mapping step auto-matches headers and remembers per-org mappings. The preview marks new / unchanged / conflicting (field-level diff) / invalid rows. Conflicts default to "skip" and require explicit "overwrite". Applied in a single `apply_import` RPC transaction with an `import_batches` record. |
| 12 | **Marketing SEO** | Marketing routes are prerendered to static HTML at build time (react-dom/server script), so they are crawlable and fast and ship separately from the app bundle. |
| 13 | **Kiosk lock-down** | A web page cannot lock the OS. The kiosk uses the Fullscreen API, hides all navigation, resets on idle, and an exit PIN guards leaving. The settings page has step-by-step guides for iPad Guided Access, Android Screen Pinning / managed kiosk, Chrome OS kiosk, and Windows Assigned Access. |
| 14 | **Testing infra** | Local Supabase needs Docker, which this cloud container may not have. RLS tests (pgTAP) run in CI (GitHub Actions with Supabase CLI) or against a dedicated test project. Square tests use sandbox credentials plus a deploy preview URL for webhooks. |

---

## 6. Phase plan

Each phase ends with migrations applied, tests passing, a deploy preview, and a short
verification report listing what works, what was tested, and anything deferred.

| Phase | Scope | Exit criteria |
|---|---|---|
| **1 Foundation** | Vite/TS scaffold, lint/format/CI, netlify.toml with headers, design tokens + core component library, app shell (sidebar/top bar/⌘K), Supabase migrations: tenancy, profiles, members, invites, requests, audit, helpers, RLS. Registration (email verify, Turnstile), login, reset password, pending-approval screen, platform admin console (approve/deny/suspend/reactivate/notes), org settings, staff invites & roles. | pgTAP proves cross-org isolation. A user can register, verify, be approved and invite staff. |
| **2 Attendance** | Students, families, classes, enrollments, barcode generation, CSV/XLSX import wizard, class and overall spreadsheets, sessions/dates, status edits with reason + history, check-in/out page (ID, camera, USB scanner), lateness, realtime, offline queue, dashboard stats. | Full scan→grid round trip on desktop and phone. Totals verified against SQL. Duplicate prevention verified. |
| **3 Absences** | Form builder + preview + publish, public form + Netlify function, auto-absent integration, dedupe, log with review/approve/export. | Public submission marks the record absent. A second submission doesn't duplicate. An invalid ID is rejected without revealing whether the student exists. |
| **4 Design studio** | Konva editor (full object toolset, layers, guides, snapping, rulers, shortcuts, undo/redo, autosave), template gallery (system templates seeded via migration), merge fields, schedules editor, print screen with layouts, front/back preview, duplex flip, calibration, PDF. | 30 students print front/back with matching order on Letter and A4. Design reopens identical. |
| **5 Kiosk** | Kiosk builder (block layout, templates, live preview), device pairing, kiosk runtime, idle reset, exit PIN, setup guides. | Paired tablet checks in/out with scanner and camera, and shows no other student data. |
| **6 Reports** | Report center with filters, print previews, CSV/XLSX/PDF for every listed report, background export jobs for large ranges. | Exports match DB queries row-for-row in tests. |
| **7 SaaS business** | Marketing site (real screenshots captured from the app), pricing driven by `subscription_plans`, plan admin, Square checkout + webhooks + billing page (history, renewal, cancel, update card), access matrix enforcement, PWA (manifest, icons, install prompt, offline page). | Sandbox: subscribe, renew, fail, cancel each update access correctly. Installable on Android/iOS/desktop. |
| **8 QA** | Full Playwright workflow suite from your list, security review (RLS audit, secrets scan, CSP, rate limits), Lighthouse/perf budgets, mobile pass, deployment runbook. | All listed tests green or explicitly reported. |

---

## 7. Decisions

- **D1 — decided:** overall and class attendance are independent.
- **D3 — decided:** absence form locked by an organization access code given to members.
- **D4 — decided:** Telnyx for approval notifications (SMS). Requires a Telnyx messaging profile and
  a sending number; US numbers need A2P 10DLC brand/campaign registration before carriers deliver
  reliably. Registration collects a mobile number with explicit SMS consent.
  Supabase's built-in auth SMTP is rate-limited and meant for testing; configure custom SMTP
  in Supabase before launch for verification/reset emails.
- **D2 — pending confirmation:** Phase 1 implements the matrix in §4 as the default; it is
  isolated in `org_access_state()` so it can be changed in one place.
- **D5. Accounts & credentials** (entered as Netlify/Supabase env vars, never in chat or the repo): Supabase project URL + anon key (service-role key into Netlify only), Square sandbox app, and the Netlify site. Is a Supabase project already created?
