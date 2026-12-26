# Operating Rollcall in production

This runbook covers deployment, monitoring, backups and recovery, updates, and handling spam.
Setup steps for a new installation are in the [README](../README.md#deployment-runbook).

## 1. Deployment pipeline

```
push / pull request ─▶ CI (.github/workflows/ci.yml)
                         ├─ lint, types, unit tests, production build, dependency audit
                         ├─ database: migrations from scratch, 221 pgTAP tests, generated types current
                         └─ browser tests: phases 1–7 and 9 against a local Supabase stack
merge to main ─▶ CI passes ─▶ Deploy (.github/workflows/deploy.yml)
                         1. remember the live Netlify deploy
                         2. supabase db push (migrations)
                         3. netlify deploy --build --prod (runs the production config check)
                         4. smoke test: /api/health and the home page
                         5. smoke test failed ─▶ previous deploy restored automatically
```

**One-time setup**

1. Netlify → Site configuration → Build & deploy → Continuous deployment → **Stop builds**. This way only the
   workflow publishes production, always after migrations. Deploy previews can stay on; point them at a
   separate *staging* Supabase project (Netlify lets you scope environment variables to "Deploy previews").
2. GitHub → Settings → Environments → **production**. Add a required reviewer if you want a manual go-ahead.
   Secrets: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD`, `NETLIFY_AUTH_TOKEN`,
   `NETLIFY_SITE_ID`. Variable: `SITE_URL`.
3. GitHub → Settings → Branches → protect `main`: require pull requests and the CI checks.

**Production config check.** `npm run build` starts with `scripts/check-production-config.mjs`. In the Netlify
production context it stops the deploy if any of these is true:
- Supabase, `APP_URL` or `FORM_TOKEN_SECRET` is missing.
- CAPTCHA keys are missing.
- Square is only partly configured or still points at the test mock.
- A secret is named with the public `VITE_` prefix.

Give server variables the **Builds** scope as well as Functions, so the check can see them. For an emergency
deploy only: `SKIP_CONFIG_CHECK=true`.

**Rolling back.** Netlify → Deploys → pick the last good deploy → *Publish deploy* (instant). Database
migrations are forward-only, so write them to be backward compatible (see §4). Then a code rollback is
always safe.

## 2. Monitoring

| What | Where | Alert |
|---|---|---|
| Browser errors (uncaught exceptions, crashed screens) | Platform → **System health → Errors** | Review daily; the count is on the page |
| Server function failures (5xx) | Same page, marked *Server* | Same |
| Square webhook failures | System health tile (from `billing_events.error`) | Same |
| Text message failures | System health tile (from `notification_log`) | Same |
| Uptime | `GET /api/health` (200 = functions reach the database, 503 = not) | **Set up an external monitor**: UptimeRobot, Better Stack or similar, every 1–5 minutes |
| Function logs | Netlify → Logs → Functions | — |
| Database, auth and API logs | Supabase → Logs | — |

**What error reports contain.** Each report has the message, the stack trace, the page path and the release.
Secrets are stripped from URLs (invite, absence and kiosk tokens become `:token`), and query strings and
fragments are dropped. Form contents are never sent. Reports are rate limited per address. Errors are kept
90 days.

## 3. Backups and disaster recovery

**Layers**

1. **Supabase backups.** Daily backups come with the Pro plan. Enable **Point-in-Time Recovery** (an add-on)
   for restores to any second, which is recommended once real attendance data is stored.
2. **Off-site nightly backup.** `.github/workflows/backup.yml` runs at 07:23 UTC. It saves:
   - the database roles and schema
   - all data in `public` and `auth` (including sign-in accounts)
   - every Storage file

   Everything is encrypted with [age](https://age-encryption.org) and kept 30 days as a workflow artifact.

   Setup:
   - Run `age-keygen -o rollcall-backup.key` and store the key file **offline** (password manager or safe).
   - Put the printed public key in the secret `BACKUP_AGE_RECIPIENT`.
   - Add the secrets `SUPABASE_DB_URL` (session pooler string), `SUPABASE_URL` and
     `SUPABASE_SERVICE_ROLE_KEY` to the production environment.
3. **Customer exports.** Organizations can export their own rosters and attendance at any time (Reports → Export
   center).

**Restore (into a new or existing Supabase project)**

```bash
# 1. Get the backup: GitHub → Actions → Backup → run → artifact, then decrypt
age -d -i rollcall-backup.key rollcall-YYYYMMDDTHHMMZ.tar.gz.age | tar -xz -C restore/

# 2. Schema: apply the migrations to the target project
npx supabase link --project-ref <target> && npx supabase db push

# 3. Data (one transaction; nothing changes if any step fails)
bash scripts/restore-db.sh restore/ "postgresql://postgres.<ref>:<password>@<pooler-host>:5432/postgres"

# 4. Files
SUPABASE_URL=https://<target>.supabase.co SUPABASE_SERVICE_ROLE_KEY=… node scripts/restore-storage.mjs restore/storage
```

If you restored into a new project:
- Update the Netlify Supabase variables and redeploy.
- Re-apply the Auth settings from the README: hook, CAPTCHA, SMTP and redirect URLs.
- Re-register the Square webhook URL if the site URL changed.

**Practice it.** `bash scripts/backup-drill.sh` runs the same backup on the local stack, wipes it, restores it
and compares row counts table by table. Run it after schema changes. Last run: all 37 tables matched, Storage
files were restored, and restored accounts could sign in.

**Targets** (with PITR enabled): data loss up to a few minutes (RPO); about an hour to restore (RTO). Without
PITR, up to 24 hours of data can be lost.

## 4. Updates and compatibility

- **Browsers.** Current Chrome, Edge, Firefox and Safari (macOS and iOS/iPadOS 16+). The build targets
  widely available baseline features.
- **New versions reach users.**
  - Every build has a release id. Open tabs check `/version.json` every 15 minutes and when they regain focus,
    then show *"A new version is available — Reload"*.
  - Kiosks reload on their own when the screen is idle, online, and has no saved scans waiting.
  - If an old tab tries to load code a deploy removed, it reloads once instead of crashing.
- **Database changes must be backward compatible** (expand → migrate → contract). The old code keeps running
  for a few minutes after migrations apply.
  - Add new columns as nullable or with defaults.
  - Never rename or drop a column the live code reads in the same release. Remove it one release later.
  - Recreate functions with the same signature, or add a new one and drop the old one later.
- **Dependencies.** Dependabot opens weekly update pull requests (`.github/dependabot.yml`), and each one runs
  the full CI. CI also fails on high-severity advisories in production dependencies. For big upgrades (React,
  Vite, Supabase JS), read the release notes and run the browser suites.
- **Supabase and Square API versions.** The Square API version is pinned (`SQUARE_VERSION`). Supabase CLI and
  JS client updates arrive through Dependabot.

## 5. Spam and abuse

Every new account passes `private.before_user_created`, a Supabase Auth hook that runs inside Supabase. So it
also stops bots that call the Auth API directly and never load the website. It refuses:

| Check | Default |
|---|---|
| Disposable email domains (60 seeded) and domains you block | on |
| Hidden "honeypot" field filled in | on |
| Form submitted faster than a person can (under 2.5 s) or without the form | on |
| Links in organization or person names | on |
| Accounts per network address per day | 5 |
| Accounts per email domain per day | 25 |

**Other layers**
- **CAPTCHA.** Cloudflare Turnstile is shown on sign-up, sign-in, password reset, resend-verification and the
  absence form. It is enforced by Supabase Auth and by the absence function, and production builds require
  it.
- **Approval.** New organizations can do nothing until a platform admin approves them.
- **Rate limits.**
  - Staff invitations: 30 per sender per hour, 100 per organization per day.
  - Absence form: 20 submissions per address per hour, 1,000 per organization per day. Code guesses are
    limited too.
  - Error reports are rate limited.
- **Cleanup.** A nightly job (`pg_cron`, 03:17 UTC) deletes accounts that never confirmed their email after
  14 days. It also prunes logs older than 90 days.

**During a spam wave**
1. Platform → System health → **Signups & security**. See what is being blocked and from where.
2. Untick **Accept new registrations** to pause sign-ups. Invited staff can still join.
3. Block the domains being used. For each spam registration in Organizations, use **Mark as spam**. This
   denies it without a text message and bans the account; it can also block the domain.
4. Lower the per-address limit if the attack comes from a few addresses.

## 6. Access and accounts

- **Platform admins** must use an authenticator app (TOTP) by default. Admin powers apply only to sessions
  verified with a code. This is enforced in the database, not only in the screens. Turning the requirement
  off needs a verified session.
- **A lost authenticator.** Remove the factor in the Supabase SQL editor:
  `delete from auth.mfa_factors where user_id = (select id from auth.users where email = '…');`. The person
  then signs in with their password and sets it up again from their profile.
- **Every user** can turn on two-step verification under *Your profile*.
- **Who is a platform admin:** `select u.email from platform_admins p join auth.users u on u.id = p.user_id;`
