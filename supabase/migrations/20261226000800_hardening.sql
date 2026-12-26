-- =====================================================================
-- Phase 9: production hardening
--   * Signup spam protection (Supabase "before user created" auth hook)
--   * Two-step verification required for platform administrators
--   * Error monitoring (client + server error events)
--   * Nightly maintenance (purges stale signups, old logs)
-- =====================================================================

-- ---------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------
alter table public.platform_settings
  add column signups_enabled boolean not null default true,
  add column signup_ip_daily_limit int not null default 5 check (signup_ip_daily_limit between 1 and 1000),
  add column signup_domain_daily_limit int not null default 25 check (signup_domain_daily_limit between 1 and 10000),
  add column require_admin_mfa boolean not null default true;

-- ---------------------------------------------------------------------
-- Blocked email domains (disposable inboxes and domains marked as spam)
-- ---------------------------------------------------------------------
create table public.blocked_email_domains (
  domain text primary key check (domain = lower(domain) and domain ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' and char_length(domain) <= 253),
  reason text not null default 'disposable' check (reason in ('disposable', 'spam', 'manual')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.blocked_email_domains enable row level security;
create policy blocked_domains_admin_select on public.blocked_email_domains for select to authenticated using (private.is_platform_admin());
create policy blocked_domains_admin_insert on public.blocked_email_domains for insert to authenticated with check (private.is_platform_admin());
create policy blocked_domains_admin_delete on public.blocked_email_domains for delete to authenticated using (private.is_platform_admin());

insert into public.blocked_email_domains (domain) values
  ('10minutemail.com'), ('10minutemail.net'), ('20minutemail.com'), ('33mail.com'), ('anonbox.net'),
  ('burnermail.io'), ('discard.email'), ('dispostable.com'), ('dropmail.me'), ('emailondeck.com'),
  ('fakeinbox.com'), ('fakemail.net'), ('getairmail.com'), ('getnada.com'), ('guerrillamail.biz'),
  ('guerrillamail.com'), ('guerrillamail.de'), ('guerrillamail.info'), ('guerrillamail.net'), ('guerrillamail.org'),
  ('guerrillamailblock.com'), ('harakirimail.com'), ('inboxbear.com'), ('incognitomail.org'), ('mail.tm'),
  ('mailcatch.com'), ('maildrop.cc'), ('mailinator.com'), ('mailinator.net'), ('mailnesia.com'),
  ('mailpoof.com'), ('mintemail.com'), ('mohmal.com'), ('moakt.com'), ('mytemp.email'),
  ('nada.email'), ('sharklasers.com'), ('spam4.me'), ('spambox.us'), ('spamgourmet.com'),
  ('temp-mail.io'), ('temp-mail.org'), ('tempail.com'), ('tempinbox.com'), ('tempmail.com'),
  ('tempmail.dev'), ('tempmail.net'), ('tempmailo.com'), ('tempr.email'), ('throwawaymail.com'),
  ('trashmail.com'), ('trashmail.de'), ('trashmail.net'), ('yopmail.com'), ('yopmail.fr'),
  ('yopmail.net'), ('mailsac.com'), ('emailfake.com'), ('crazymailing.com'), ('tmpmail.org');

-- ---------------------------------------------------------------------
-- Signup attempts (every account creation passes the hook below)
-- ---------------------------------------------------------------------
create table public.signup_attempts (
  id bigint generated always as identity primary key,
  email text not null,
  domain text not null,
  ip_address text,
  outcome text not null check (outcome in ('allowed', 'blocked')),
  reason text not null,
  created_at timestamptz not null default now()
);
create index signup_attempts_ip_idx on public.signup_attempts (ip_address, created_at desc);
create index signup_attempts_domain_idx on public.signup_attempts (domain, created_at desc);
create index signup_attempts_created_idx on public.signup_attempts (created_at desc);
alter table public.signup_attempts enable row level security;
create policy signup_attempts_admin_select on public.signup_attempts for select to authenticated using (private.is_platform_admin());

-- Decides whether an account may be created. Runs inside Supabase Auth for every new user (sign-up form,
-- direct API calls and admin invites alike), so bots cannot skip it by calling the Auth API directly.
create or replace function private.before_user_created(event jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u jsonb := coalesce(event -> 'user', '{}'::jsonb);
  v_email text := lower(btrim(coalesce(u ->> 'email', '')));
  v_domain text := split_part(lower(btrim(coalesce(u ->> 'email', ''))), '@', 2);
  meta jsonb := coalesce(u -> 'user_metadata', u -> 'raw_user_meta_data', '{}'::jsonb);
  reg jsonb := meta -> 'registration';
  v_ip text := nullif(left(coalesce(event -> 'metadata' ->> 'ip_address', ''), 64), '');
  s public.platform_settings;
  why text;
  n int;
begin
  select * into s from public.platform_settings;

  -- People invited by an organization are expected; their invite was created by an administrator.
  if exists (select 1 from public.organization_invites i
              where lower(i.email) = v_email and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()) then
    insert into public.signup_attempts (email, domain, ip_address, outcome, reason) values (v_email, v_domain, v_ip, 'allowed', 'invite');
    return '{}'::jsonb;
  end if;

  why := case
    when v_domain = '' then 'no_email'
    when not s.signups_enabled then 'signups_paused'
    when exists (select 1 from public.blocked_email_domains b where v_domain = b.domain or v_domain like '%.' || b.domain) then 'blocked_domain'
    when reg is null or jsonb_typeof(reg) <> 'object' then 'no_registration'
    when coalesce(reg ->> 'hp', '') <> '' then 'honeypot'
    when coalesce(reg ->> 'elapsed_ms', '') !~ '^\d{1,12}$' or (reg ->> 'elapsed_ms')::bigint < 2500 then 'too_fast'
    when concat_ws(' ', reg ->> 'organization_name', reg ->> 'admin_name') ~* '(https?://|www\.|<\s*[a-z/])' then 'link_in_name'
  end;

  if why is null and v_ip is not null then
    select count(*) into n from public.signup_attempts
     where ip_address = v_ip and outcome = 'allowed' and created_at > now() - interval '1 day';
    if n >= s.signup_ip_daily_limit then why := 'ip_limit'; end if;
  end if;
  if why is null then
    select count(*) into n from public.signup_attempts
     where domain = v_domain and outcome = 'allowed' and created_at > now() - interval '1 day';
    if n >= s.signup_domain_daily_limit then why := 'domain_limit'; end if;
  end if;

  insert into public.signup_attempts (email, domain, ip_address, outcome, reason)
  values (v_email, v_domain, v_ip, case when why is null then 'allowed' else 'blocked' end, coalesce(why, 'registration'));

  if why is null then return '{}'::jsonb; end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', case when why in ('ip_limit', 'domain_limit') then 429 else 400 end,
    'message', case why
      when 'signups_paused' then 'New registrations are paused right now. Please try again later.'
      when 'blocked_domain' then 'Please register with a permanent email address, such as your work email.'
      when 'ip_limit' then 'Too many registrations from your network today. Please try again tomorrow.'
      when 'domain_limit' then 'Too many registrations from this email domain today. Please try again tomorrow.'
      else 'We could not create your account. Please refresh the page and try again.'
    end));
end $$;

revoke execute on function private.before_user_created(jsonb) from public, anon, authenticated;
grant usage on schema private to supabase_auth_admin;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;

-- ---------------------------------------------------------------------
-- Two-step verification for platform administrators
-- ---------------------------------------------------------------------
-- A platform admin only counts as one in a session verified with a second factor (aal2), unless the
-- requirement is switched off in platform settings. Every admin RPC and RLS policy uses this function.
create or replace function private.is_platform_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins where user_id = (select auth.uid()))
     and (coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
          or not coalesce((select require_admin_mfa from public.platform_settings), true))
$$;

create or replace function public.get_my_context()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from public.user_profiles p where p.id = (select auth.uid())),
    'is_platform_admin', private.is_platform_admin(),
    'admin_mfa_required', exists (select 1 from public.platform_admins where user_id = (select auth.uid()))
                          and not private.is_platform_admin(),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'member_id', m.id, 'role', m.role,
        'organization', jsonb_build_object(
          'id', o.id, 'name', o.name, 'slug', o.slug, 'approval_status', o.approval_status,
          'timezone', o.timezone, 'logo_path', o.logo_path,
          'billing', case when o.approval_status = 'approved' then private.billing_summary(o.id) end)) order by o.name)
      from public.organization_members m
      join public.organizations o on o.id = m.organization_id and o.deleted_at is null
      where m.user_id = (select auth.uid()) and m.status = 'active'), '[]'::jsonb),
    'pending_registration', (select (u.raw_user_meta_data -> 'registration') is not null
                             from auth.users u where u.id = (select auth.uid()))
  )
$$;

-- ---------------------------------------------------------------------
-- Security settings (platform admin)
-- ---------------------------------------------------------------------
create or replace function public.admin_security_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  return jsonb_build_object(
    'settings', (select jsonb_build_object('signups_enabled', signups_enabled, 'signup_ip_daily_limit', signup_ip_daily_limit,
                   'signup_domain_daily_limit', signup_domain_daily_limit, 'require_admin_mfa', require_admin_mfa)
                 from public.platform_settings),
    'last_24h', (select jsonb_build_object(
                   'allowed', count(*) filter (where outcome = 'allowed'),
                   'blocked', count(*) filter (where outcome = 'blocked'))
                 from public.signup_attempts where created_at > now() - interval '1 day'),
    'blocked_by_reason', coalesce((select jsonb_object_agg(reason, n) from (
                   select reason, count(*) n from public.signup_attempts
                    where outcome = 'blocked' and created_at > now() - interval '7 days' group by reason) r), '{}'::jsonb),
    'pending_organizations', (select count(*) from public.organizations where approval_status = 'pending' and deleted_at is null)
  );
end $$;

create or replace function public.admin_update_security(
  signups_enabled boolean, signup_ip_daily_limit int, signup_domain_daily_limit int, require_admin_mfa boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  -- Switching the two-step requirement off must itself come from a verified session.
  if not require_admin_mfa and coalesce((select auth.jwt()) ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'Verify with your authenticator app before turning off two-step verification' using errcode = '42501';
  end if;
  update public.platform_settings s set
    signups_enabled = admin_update_security.signups_enabled,
    signup_ip_daily_limit = admin_update_security.signup_ip_daily_limit,
    signup_domain_daily_limit = admin_update_security.signup_domain_daily_limit,
    require_admin_mfa = admin_update_security.require_admin_mfa
  where s.id;
  perform private.log_audit(null, 'platform.security_updated', 'platform_settings', 'security',
    jsonb_build_object('signups_enabled', signups_enabled, 'ip_limit', signup_ip_daily_limit,
                       'domain_limit', signup_domain_daily_limit, 'require_admin_mfa', require_admin_mfa));
end $$;

-- Denies a pending registration as spam: no notification is sent, the domain can be blocked, and the
-- account is banned by the calling server function (Auth admin API).
create or replace function public.admin_mark_spam(org uuid, block_domain boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.organizations;
  owner uuid;
  v_domain text;
begin
  if not private.is_platform_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  select * into o from public.organizations where id = org and deleted_at is null for update;
  if o.id is null then raise exception 'Organization not found' using errcode = 'P0002'; end if;
  if o.approval_status <> 'pending' then raise exception 'Only pending registrations can be marked as spam' using errcode = '22023'; end if;

  update public.organizations set approval_status = 'denied' where id = org;
  update public.membership_requests set status = 'denied', decided_by = (select auth.uid()), decided_at = now(),
         decision_reason = 'Spam' where organization_id = org;
  select user_id into owner from public.organization_members where organization_id = org and role = 'owner' limit 1;
  v_domain := split_part(lower(o.contact_email), '@', 2);
  if block_domain and v_domain ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' then
    insert into public.blocked_email_domains (domain, reason, created_by) values (v_domain, 'spam', (select auth.uid()))
    on conflict (domain) do nothing;
  end if;
  perform private.log_audit(org, 'organization.spam', 'organization', org::text,
    jsonb_build_object('block_domain', block_domain, 'domain', v_domain));
  return jsonb_build_object('owner_id', owner, 'domain', v_domain);
end $$;

-- ---------------------------------------------------------------------
-- Error monitoring
-- ---------------------------------------------------------------------
create table public.error_events (
  id bigint generated always as identity primary key,
  source text not null check (source in ('client', 'function', 'webhook')),
  fingerprint text not null check (char_length(fingerprint) <= 64),
  message text not null check (char_length(message) <= 500),
  detail text check (char_length(detail) <= 4000),
  url text check (char_length(url) <= 500),
  release text check (char_length(release) <= 64),
  user_agent text check (char_length(user_agent) <= 300),
  user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index error_events_created_idx on public.error_events (created_at desc);
create index error_events_fingerprint_idx on public.error_events (fingerprint, created_at desc);
alter table public.error_events enable row level security;
create policy error_events_admin_select on public.error_events for select to authenticated using (private.is_platform_admin());
create policy error_events_admin_delete on public.error_events for delete to authenticated using (private.is_platform_admin());

create or replace function public.admin_error_summary(days int default 7)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  return jsonb_build_object(
    'groups', coalesce((select jsonb_agg(g order by g.last_seen desc) from (
      select e.fingerprint, e.source, (array_agg(e.message order by e.created_at desc))[1] as message,
             (array_agg(e.detail order by e.created_at desc))[1] as detail,
             (array_agg(e.url order by e.created_at desc))[1] as url,
             (array_agg(e.release order by e.created_at desc))[1] as release,
             count(*) as count, count(distinct e.user_id) as users, min(e.created_at) as first_seen, max(e.created_at) as last_seen
        from public.error_events e
       where e.created_at > now() - make_interval(days => greatest(1, least(days, 90)))
       group by e.fingerprint, e.source
       order by max(e.created_at) desc limit 200) g), '[]'::jsonb),
    'last_24h', (select count(*) from public.error_events where created_at > now() - interval '1 day'),
    'webhook_failures_24h', (select count(*) from public.billing_events where error is not null and received_at > now() - interval '1 day'),
    'sms_failures_7d', (select count(*) from public.notification_log where status = 'failed' and created_at > now() - interval '7 days')
  );
end $$;

-- ---------------------------------------------------------------------
-- Maintenance
-- ---------------------------------------------------------------------
create or replace function private.maintenance()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  stale int; attempts int; errors int; limits int;
begin
  -- Accounts that never confirmed their email (abandoned or fake signups) and never joined anything.
  with gone as (
    delete from auth.users u
     where u.email_confirmed_at is null and u.created_at < now() - interval '14 days'
       and not exists (select 1 from public.organization_members m where m.user_id = u.id)
       and not exists (select 1 from public.platform_admins a where a.user_id = u.id)
    returning 1)
  select count(*) into stale from gone;
  delete from public.signup_attempts where created_at < now() - interval '90 days';
  get diagnostics attempts = row_count;
  delete from public.error_events where created_at < now() - interval '90 days';
  get diagnostics errors = row_count;
  delete from public.rate_limits where window_start < now() - interval '1 day';
  get diagnostics limits = row_count;
  return jsonb_build_object('stale_signups', stale, 'signup_attempts', attempts, 'error_events', errors, 'rate_limits', limits);
end $$;
revoke execute on function private.maintenance() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('rollcall-maintenance', '17 3 * * *', 'select private.maintenance()');
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------
revoke execute on function public.admin_security_overview(), public.admin_update_security(boolean, int, int, boolean),
  public.admin_mark_spam(uuid, boolean), public.admin_error_summary(int) from public, anon;
grant execute on function public.admin_security_overview(), public.admin_update_security(boolean, int, int, boolean),
  public.admin_mark_spam(uuid, boolean), public.admin_error_summary(int) to authenticated;
grant select, insert, delete on public.blocked_email_domains to authenticated;
grant select on public.signup_attempts to authenticated;
grant select, delete on public.error_events to authenticated;
revoke all on public.blocked_email_domains, public.signup_attempts, public.error_events from anon;
