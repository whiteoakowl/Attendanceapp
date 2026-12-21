-- =====================================================================
-- Phase 1 — Foundation: identity, tenancy, approval workflow, audit.
-- Every table has RLS enabled. Multi-row/privileged writes go through
-- SECURITY DEFINER functions that re-check the caller's permissions.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------
create type public.org_role as enum ('viewer', 'staff', 'admin', 'owner');
create type public.approval_status as enum ('pending', 'approved', 'denied', 'suspended');
create type public.member_status as enum ('active', 'disabled');

-- ---------------------------------------------------------------------
-- Generic helpers
-- ---------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create or replace function private.role_rank(r public.org_role)
returns int language sql immutable set search_path = '' as $$
  select case r when 'viewer' then 1 when 'staff' then 2 when 'admin' then 3 when 'owner' then 4 end
$$;

-- ---------------------------------------------------------------------
-- user_profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------
create table public.user_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null default '' check (char_length(full_name) <= 120),
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),
  terms_accepted_at timestamptz,
  terms_version text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger user_profiles_updated before update on public.user_profiles
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- platform_admins (the SaaS operator; granted only via SQL)
-- ---------------------------------------------------------------------
create table public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- organizations
-- ---------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  org_type text not null default 'other' check (org_type in
    ('school', 'after_school', 'tutoring', 'camp', 'sports', 'religious', 'nonprofit', 'business', 'other')),
  contact_name text not null default '' check (char_length(contact_name) <= 120),
  contact_email text not null default '' check (char_length(contact_email) <= 254),
  contact_phone text check (contact_phone is null or contact_phone ~ '^\+[1-9][0-9]{7,14}$'),
  sms_opt_in boolean not null default false,
  website text check (website is null or char_length(website) <= 255),
  address_line1 text check (char_length(address_line1) <= 200),
  address_line2 text check (char_length(address_line2) <= 200),
  city text check (char_length(city) <= 100),
  region text check (char_length(region) <= 100),
  postal_code text check (char_length(postal_code) <= 20),
  country text not null default 'US' check (char_length(country) between 2 and 2),
  timezone text not null default 'America/New_York',
  day_start_time time not null default '09:00',
  late_after_minutes int not null default 10 check (late_after_minutes between 0 and 600),
  logo_path text check (char_length(logo_path) <= 300),
  approval_status public.approval_status not null default 'pending',
  approved_at timestamptz,
  suspended_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index organizations_status_idx on public.organizations (approval_status, created_at desc) where deleted_at is null;
create trigger organizations_updated before update on public.organizations
  for each row execute function private.set_updated_at();

create or replace function private.validate_org_timezone()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'Invalid time zone: %', new.timezone using errcode = '22023';
  end if;
  return new;
end $$;
create trigger organizations_tz before insert or update of timezone on public.organizations
  for each row execute function private.validate_org_timezone();

-- ---------------------------------------------------------------------
-- organization_members
-- ---------------------------------------------------------------------
create table public.organization_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.org_role not null default 'staff',
  status public.member_status not null default 'active',
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, user_id)
);
create index organization_members_user_idx on public.organization_members (user_id) where status = 'active';
create trigger organization_members_updated before update on public.organization_members
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- organization_invites (token stored only as SHA-256 hash)
-- ---------------------------------------------------------------------
create table public.organization_invites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email text not null check (char_length(email) <= 254),
  role public.org_role not null default 'staff' check (role <> 'owner'),
  token_hash text not null unique,
  invited_by uuid references auth.users (id) on delete set null,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index organization_invites_org_idx on public.organization_invites (organization_id, created_at desc);

-- ---------------------------------------------------------------------
-- membership_requests (registration record + decision)
-- ---------------------------------------------------------------------
create table public.membership_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations (id) on delete cascade,
  requested_by uuid references auth.users (id) on delete set null,
  details jsonb not null default '{}'::jsonb,
  status public.approval_status not null default 'pending',
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  decision_reason text check (char_length(decision_reason) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger membership_requests_updated before update on public.membership_requests
  for each row execute function private.set_updated_at();

-- Platform-internal notes about an organization (never visible to the org)
create table public.organization_admin_notes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index organization_admin_notes_org_idx on public.organization_admin_notes (organization_id, created_at desc);

-- ---------------------------------------------------------------------
-- audit_logs (append-only)
-- ---------------------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  organization_id uuid references public.organizations (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_org_idx on public.audit_logs (organization_id, created_at desc);

-- ---------------------------------------------------------------------
-- notification_log (outbound SMS etc. — written by server functions)
-- ---------------------------------------------------------------------
create table public.notification_log (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations (id) on delete cascade,
  channel text not null check (channel in ('sms', 'email')),
  template text not null,
  recipient text not null,
  status text not null check (status in ('sent', 'failed', 'skipped')),
  provider_message_id text,
  error text,
  created_at timestamptz not null default now()
);
create index notification_log_org_idx on public.notification_log (organization_id, created_at desc);

-- =====================================================================
-- Authorization helpers (SECURITY DEFINER to avoid RLS recursion)
-- =====================================================================
create or replace function private.is_platform_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins where user_id = (select auth.uid()))
$$;

create or replace function private.org_role(org uuid)
returns public.org_role language sql stable security definer set search_path = '' as $$
  select m.role from public.organization_members m
  where m.organization_id = org and m.user_id = (select auth.uid()) and m.status = 'active'
$$;

create or replace function private.has_org_role(org uuid, min_role public.org_role)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.role_rank(private.org_role(org)) >= private.role_rank(min_role), false)
$$;

-- Central place that decides whether an organization may use the app.
-- Phase 7 extends this with billing state (see docs/IMPLEMENTATION_PLAN.md §4).
create or replace function private.org_is_active(org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.organizations o
                 where o.id = org and o.approval_status = 'approved' and o.deleted_at is null)
$$;

create or replace function private.log_audit(org uuid, act text, ent text, ent_id text, det jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_logs (organization_id, actor_id, action, entity, entity_id, details)
  values (org, (select auth.uid()), act, ent, ent_id, coalesce(det, '{}'::jsonb))
$$;

grant execute on function private.is_platform_admin(), private.org_role(uuid),
  private.has_org_role(uuid, public.org_role), private.org_is_active(uuid), private.role_rank(public.org_role)
  to authenticated, service_role;
revoke execute on function private.log_audit(uuid, text, text, text, jsonb) from public;

-- =====================================================================
-- Organization creation (shared by signup trigger and RPC)
-- =====================================================================
create or replace function private.slugify(input text)
returns text language sql immutable set search_path = '' as $$
  select coalesce(nullif(trim(both '-' from left(regexp_replace(lower(input), '[^a-z0-9]+', '-', 'g'), 40)), ''), 'org')
$$;

create or replace function private.normalize_phone(input text)
returns text language plpgsql immutable set search_path = '' as $$
declare digits text := regexp_replace(coalesce(input, ''), '[^0-9+]', '', 'g');
begin
  if digits = '' then return null; end if;
  if digits ~ '^[0-9]{10}$' then return '+1' || digits; end if;   -- US/CA 10-digit
  if digits ~ '^1[0-9]{10}$' then return '+' || digits; end if;
  if digits ~ '^\+[1-9][0-9]{7,14}$' then return digits; end if;
  raise exception 'Invalid phone number' using errcode = '22023';
end $$;

create or replace function private.create_organization(owner_id uuid, reg jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  org_id uuid;
  org_name text := btrim(coalesce(reg ->> 'organization_name', ''));
  v_type text := coalesce(nullif(reg ->> 'organization_type', ''), 'other');
  v_phone text := private.normalize_phone(reg ->> 'contact_phone');
  v_tz text := coalesce(nullif(reg ->> 'timezone', ''), 'America/New_York');
  v_email text;
begin
  if char_length(org_name) < 2 then
    raise exception 'Organization name is required' using errcode = '22023';
  end if;
  if coalesce((reg ->> 'terms_accepted')::boolean, false) is not true then
    raise exception 'Terms must be accepted' using errcode = '22023';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = v_tz) then
    v_tz := 'America/New_York';
  end if;
  select email into v_email from auth.users where id = owner_id;

  insert into public.organizations
    (name, slug, org_type, contact_name, contact_email, contact_phone, sms_opt_in,
     website, address_line1, address_line2, city, region, postal_code, country, timezone, created_by)
  values
    (org_name,
     private.slugify(org_name) || '-' || substr(encode(extensions.gen_random_bytes(4), 'hex'), 1, 6),
     v_type,
     left(btrim(coalesce(reg ->> 'admin_name', '')), 120),
     coalesce(v_email, ''),
     v_phone,
     coalesce((reg ->> 'sms_opt_in')::boolean, false) and v_phone is not null,
     nullif(left(btrim(coalesce(reg ->> 'website', '')), 255), ''),
     nullif(left(btrim(coalesce(reg ->> 'address_line1', '')), 200), ''),
     nullif(left(btrim(coalesce(reg ->> 'address_line2', '')), 200), ''),
     nullif(left(btrim(coalesce(reg ->> 'city', '')), 100), ''),
     nullif(left(btrim(coalesce(reg ->> 'region', '')), 100), ''),
     nullif(left(btrim(coalesce(reg ->> 'postal_code', '')), 20), ''),
     upper(coalesce(nullif(left(reg ->> 'country', 2), ''), 'US')),
     v_tz,
     owner_id)
  returning id into org_id;

  insert into public.organization_members (organization_id, user_id, role) values (org_id, owner_id, 'owner');

  insert into public.membership_requests (organization_id, requested_by, details)
  values (org_id, owner_id, reg - 'terms_accepted' || jsonb_build_object('terms_version', reg ->> 'terms_version'));

  update public.user_profiles
     set terms_accepted_at = now(), terms_version = reg ->> 'terms_version',
         phone = coalesce(phone, v_phone),
         full_name = case when full_name = '' then left(btrim(coalesce(reg ->> 'admin_name', '')), 120) else full_name end
   where id = owner_id;

  insert into public.audit_logs (organization_id, actor_id, action, entity, entity_id)
  values (org_id, owner_id, 'organization.registered', 'organization', org_id::text);
  return org_id;
end $$;
revoke execute on function private.create_organization(uuid, jsonb) from public;

-- Auth trigger: profile on signup; organization once the email is verified.
create or replace function private.handle_auth_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare reg jsonb := new.raw_user_meta_data -> 'registration';
begin
  if tg_op = 'INSERT' then
    insert into public.user_profiles (id, email, full_name)
    values (new.id, coalesce(new.email, ''), left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120))
    on conflict (id) do nothing;
  elsif new.email is distinct from old.email then
    update public.user_profiles set email = coalesce(new.email, '') where id = new.id;
  end if;

  if new.email_confirmed_at is not null
     and (tg_op = 'INSERT' or old.email_confirmed_at is null)
     and reg is not null
     and not exists (select 1 from public.organization_members where user_id = new.id) then
    begin
      perform private.create_organization(new.id, reg);
    exception when others then
      -- Never block authentication; the user completes registration in-app instead.
      raise warning 'Registration for user % not completed: %', new.id, sqlerrm;
    end;
  end if;
  return new;
end $$;

create trigger on_auth_user_change
  after insert or update of email, email_confirmed_at on auth.users
  for each row execute function private.handle_auth_user();

-- =====================================================================
-- RPCs (public schema = callable through the API)
-- =====================================================================

-- Completes registration for a signed-in user who has no organization yet.
create or replace function public.register_organization(registration jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if exists (select 1 from public.organization_members where user_id = (select auth.uid())) then
    raise exception 'You already belong to an organization' using errcode = '23505';
  end if;
  return private.create_organization((select auth.uid()), registration);
end $$;

-- Session bootstrap: one round-trip for everything the shell needs.
create or replace function public.get_my_context()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from public.user_profiles p where p.id = (select auth.uid())),
    'is_platform_admin', private.is_platform_admin(),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'member_id', m.id, 'role', m.role,
        'organization', jsonb_build_object(
          'id', o.id, 'name', o.name, 'slug', o.slug, 'approval_status', o.approval_status,
          'timezone', o.timezone, 'logo_path', o.logo_path)) order by o.name)
      from public.organization_members m
      join public.organizations o on o.id = m.organization_id and o.deleted_at is null
      where m.user_id = (select auth.uid()) and m.status = 'active'), '[]'::jsonb),
    'pending_registration', (select (u.raw_user_meta_data -> 'registration') is not null
                             from auth.users u where u.id = (select auth.uid()))
  )
$$;

-- Platform admin: change approval status. Returns contact info for notification.
create or replace function public.admin_set_organization_status(
  org uuid, new_status public.approval_status, reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  cur public.approval_status;
  o public.organizations;
begin
  if not private.is_platform_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  select approval_status into cur from public.organizations where id = org and deleted_at is null for update;
  if cur is null then raise exception 'Organization not found' using errcode = 'P0002'; end if;

  if not (
       (cur = 'pending'   and new_status in ('approved', 'denied'))
    or (cur = 'approved'  and new_status = 'suspended')
    or (cur = 'suspended' and new_status = 'approved')
    or (cur = 'denied'    and new_status = 'approved')
  ) then
    raise exception 'Cannot change status from % to %', cur, new_status using errcode = '22023';
  end if;

  update public.organizations
     set approval_status = new_status,
         approved_at = case when new_status = 'approved' then now() else approved_at end,
         suspended_at = case when new_status = 'suspended' then now() when new_status = 'approved' then null else suspended_at end
   where id = org
  returning * into o;

  update public.membership_requests
     set status = new_status, decided_by = (select auth.uid()), decided_at = now(),
         decision_reason = nullif(left(btrim(coalesce(reason, '')), 1000), '')
   where organization_id = org;

  perform private.log_audit(org, 'organization.' || new_status::text, 'organization', org::text,
    jsonb_build_object('from', cur, 'to', new_status, 'reason', reason));

  return jsonb_build_object('id', o.id, 'name', o.name, 'previous_status', cur, 'status', o.approval_status,
    'contact_name', o.contact_name, 'contact_phone', o.contact_phone, 'sms_opt_in', o.sms_opt_in);
end $$;

-- Invites ---------------------------------------------------------------
create or replace function public.create_invite(org uuid, invite_email text, invite_role public.org_role)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  token text := encode(extensions.gen_random_bytes(24), 'hex');
  v_email text := lower(btrim(invite_email));
  inv_id uuid;
begin
  if not private.has_org_role(org, 'admin') then raise exception 'Not authorized' using errcode = '42501'; end if;
  if invite_role = 'owner' then raise exception 'Invite as admin, then transfer ownership' using errcode = '22023'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Invalid email' using errcode = '22023'; end if;
  if exists (select 1 from public.organization_members m join public.user_profiles p on p.id = m.user_id
             where m.organization_id = org and lower(p.email) = v_email) then
    raise exception 'That person is already a member' using errcode = '23505';
  end if;
  -- Revoke any outstanding invite for the same address
  update public.organization_invites set revoked_at = now()
   where organization_id = org and lower(email) = v_email and accepted_at is null and revoked_at is null;

  insert into public.organization_invites (organization_id, email, role, token_hash, invited_by)
  values (org, v_email, invite_role, encode(extensions.digest(token, 'sha256'), 'hex'), (select auth.uid()))
  returning id into inv_id;

  perform private.log_audit(org, 'invite.created', 'organization_invite', inv_id::text,
    jsonb_build_object('email', v_email, 'role', invite_role));
  return jsonb_build_object('id', inv_id, 'token', token, 'email', v_email);
end $$;

create or replace function public.revoke_invite(invite uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare org uuid;
begin
  select organization_id into org from public.organization_invites where id = invite;
  if org is null or not private.has_org_role(org, 'admin') then raise exception 'Not authorized' using errcode = '42501'; end if;
  update public.organization_invites set revoked_at = now() where id = invite and accepted_at is null;
  perform private.log_audit(org, 'invite.revoked', 'organization_invite', invite::text);
end $$;

-- Public-safe invite preview (token holder only learns org name + role + email)
create or replace function public.get_invite(token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('organization_name', o.name, 'email', i.email, 'role', i.role,
    'valid', i.accepted_at is null and i.revoked_at is null and i.expires_at > now())
  from public.organization_invites i join public.organizations o on o.id = i.organization_id
  where i.token_hash = encode(extensions.digest(token, 'sha256'), 'hex')
$$;

create or replace function public.accept_invite(token text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  inv public.organization_invites;
  me uuid := (select auth.uid());
  my_email text;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  select * into inv from public.organization_invites
   where token_hash = encode(extensions.digest(token, 'sha256'), 'hex') for update;
  if inv.id is null or inv.accepted_at is not null or inv.revoked_at is not null or inv.expires_at <= now() then
    raise exception 'This invitation is invalid or has expired' using errcode = '22023';
  end if;
  select lower(email) into my_email from auth.users where id = me;
  if my_email is distinct from lower(inv.email) then
    raise exception 'This invitation was sent to a different email address' using errcode = '42501';
  end if;

  insert into public.organization_members (organization_id, user_id, role, invited_by)
  values (inv.organization_id, me, inv.role, inv.invited_by)
  on conflict (organization_id, user_id) do update set role = excluded.role, status = 'active';

  update public.organization_invites set accepted_at = now(), accepted_by = me where id = inv.id;
  perform private.log_audit(inv.organization_id, 'invite.accepted', 'organization_invite', inv.id::text);
  return inv.organization_id;
end $$;

-- Member management ---------------------------------------------------------
create or replace function public.update_member(member uuid, new_role public.org_role, new_status public.member_status)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.organization_members; my_role public.org_role;
begin
  select * into m from public.organization_members where id = member for update;
  if m.id is null then raise exception 'Member not found' using errcode = 'P0002'; end if;
  my_role := private.org_role(m.organization_id);
  if my_role is null or private.role_rank(my_role) < private.role_rank('admin') then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  -- Only owners can touch owners or grant ownership.
  if (m.role = 'owner' or new_role = 'owner') and my_role <> 'owner' then
    raise exception 'Only an owner can change ownership' using errcode = '42501';
  end if;
  if m.role = 'owner' and (new_role <> 'owner' or new_status <> 'active')
     and (select count(*) from public.organization_members
          where organization_id = m.organization_id and role = 'owner' and status = 'active') <= 1 then
    raise exception 'An organization must keep at least one active owner' using errcode = '22023';
  end if;
  update public.organization_members set role = new_role, status = new_status where id = member;
  perform private.log_audit(m.organization_id, 'member.updated', 'organization_member', member::text,
    jsonb_build_object('from_role', m.role, 'to_role', new_role, 'from_status', m.status, 'to_status', new_status));
end $$;

create or replace function public.remove_member(member uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.organization_members; my_role public.org_role;
begin
  select * into m from public.organization_members where id = member for update;
  if m.id is null then raise exception 'Member not found' using errcode = 'P0002'; end if;
  my_role := private.org_role(m.organization_id);
  if my_role is null or private.role_rank(my_role) < private.role_rank('admin') then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if m.role = 'owner' and my_role <> 'owner' then
    raise exception 'Only an owner can remove an owner' using errcode = '42501';
  end if;
  if m.role = 'owner' and (select count(*) from public.organization_members
      where organization_id = m.organization_id and role = 'owner' and status = 'active') <= 1 then
    raise exception 'An organization must keep at least one active owner' using errcode = '22023';
  end if;
  delete from public.organization_members where id = member;
  perform private.log_audit(m.organization_id, 'member.removed', 'organization_member', member::text,
    jsonb_build_object('user_id', m.user_id, 'role', m.role));
end $$;

-- =====================================================================
-- Privileges: deny by default, then grant what policies allow.
-- =====================================================================
revoke all on public.user_profiles, public.platform_admins, public.organizations, public.organization_members,
  public.organization_invites, public.membership_requests, public.organization_admin_notes,
  public.audit_logs, public.notification_log from anon, authenticated;

grant select on public.user_profiles to authenticated;
grant update (full_name, phone) on public.user_profiles to authenticated;
grant select on public.platform_admins to authenticated;
grant select on public.organizations to authenticated;
grant update (name, org_type, contact_name, contact_email, contact_phone, sms_opt_in, website,
  address_line1, address_line2, city, region, postal_code, country, timezone,
  day_start_time, late_after_minutes, logo_path) on public.organizations to authenticated;
grant select on public.organization_members to authenticated;
grant select on public.organization_invites to authenticated;
grant select on public.membership_requests to authenticated;
grant select, insert on public.organization_admin_notes to authenticated;
grant select on public.audit_logs to authenticated;
grant select on public.notification_log to authenticated;

revoke execute on all functions in schema public from anon, public;
grant execute on function public.get_invite(text) to anon, authenticated;
grant execute on function public.register_organization(jsonb), public.get_my_context(),
  public.admin_set_organization_status(uuid, public.approval_status, text),
  public.create_invite(uuid, text, public.org_role), public.revoke_invite(uuid),
  public.accept_invite(text), public.update_member(uuid, public.org_role, public.member_status),
  public.remove_member(uuid) to authenticated;

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table public.user_profiles enable row level security;
alter table public.platform_admins enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.organization_invites enable row level security;
alter table public.membership_requests enable row level security;
alter table public.organization_admin_notes enable row level security;
alter table public.audit_logs enable row level security;
alter table public.notification_log enable row level security;

-- Profiles: yourself, people in your organizations, platform admins.
create policy profiles_select on public.user_profiles for select to authenticated using (
  id = (select auth.uid())
  or (select private.is_platform_admin())
  or exists (select 1 from public.organization_members them
             where them.user_id = user_profiles.id
               and private.has_org_role(them.organization_id, 'viewer'))
);
create policy profiles_update on public.user_profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy platform_admins_select on public.platform_admins for select to authenticated
  using (user_id = (select auth.uid()));

create policy organizations_select on public.organizations for select to authenticated using (
  (select private.is_platform_admin()) or private.has_org_role(id, 'viewer')
);
create policy organizations_update on public.organizations for update to authenticated
  using (private.has_org_role(id, 'admin') and approval_status in ('pending', 'approved'))
  with check (private.has_org_role(id, 'admin'));

create policy members_select on public.organization_members for select to authenticated using (
  user_id = (select auth.uid())
  or private.has_org_role(organization_id, 'viewer')
  or (select private.is_platform_admin())
);

create policy invites_select on public.organization_invites for select to authenticated
  using (private.has_org_role(organization_id, 'admin'));

create policy requests_select on public.membership_requests for select to authenticated using (
  (select private.is_platform_admin()) or private.has_org_role(organization_id, 'admin')
);

create policy admin_notes_select on public.organization_admin_notes for select to authenticated
  using ((select private.is_platform_admin()));
create policy admin_notes_insert on public.organization_admin_notes for insert to authenticated
  with check ((select private.is_platform_admin()) and author_id = (select auth.uid()));

create policy audit_select on public.audit_logs for select to authenticated using (
  (select private.is_platform_admin()) or private.has_org_role(organization_id, 'admin')
);

create policy notifications_select on public.notification_log for select to authenticated using (
  (select private.is_platform_admin()) or private.has_org_role(organization_id, 'admin')
);

-- =====================================================================
-- Storage: organization logos (public read, admin write, own-org folder)
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('org-logos', 'org-logos', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function private.storage_org_admin(object_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare first_folder text := split_part(object_name, '/', 1);
begin
  if first_folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return private.has_org_role(first_folder::uuid, 'admin');
end $$;
grant execute on function private.storage_org_admin(text) to authenticated;

create policy org_logos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'org-logos' and private.storage_org_admin(name));
create policy org_logos_update on storage.objects for update to authenticated
  using (bucket_id = 'org-logos' and private.storage_org_admin(name))
  with check (bucket_id = 'org-logos' and private.storage_org_admin(name));
create policy org_logos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'org-logos' and private.storage_org_admin(name));
