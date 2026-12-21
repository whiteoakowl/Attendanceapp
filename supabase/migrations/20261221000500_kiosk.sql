-- =====================================================================
-- Phase 5: kiosks, paired kiosk devices, kiosk scanning
-- =====================================================================
-- A kiosk is a configuration (look, behavior, which attendance it records). A kiosk *device* is a
-- browser that was paired by an admin and holds a random secret token; only the SHA-256 hash of the
-- token is stored. Kiosk devices never sign in and never download a roster: every scan goes through
-- the `kiosk` Netlify function (service role), which returns only a display name and the result.

create table public.kiosks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  template text not null default 'front-desk' check (char_length(template) <= 40),
  layout text not null default 'centered' check (layout in ('centered', 'split', 'minimal')),
  mode text not null default 'in' check (mode in ('in', 'out', 'choose')),
  class_id uuid references public.classes (id) on delete set null,
  inputs text[] not null default array['keypad', 'scanner']
    check (cardinality(inputs) between 1 and 3 and inputs <@ array['keypad', 'camera', 'scanner']),
  name_format text not null default 'first_last_initial' check (name_format in ('first', 'first_last_initial', 'full')),
  idle_seconds int not null default 30 check (idle_seconds between 10 and 600),
  result_seconds int not null default 4 check (result_seconds between 2 and 30),
  sound boolean not null default true,
  theme jsonb not null default '{}'::jsonb check (jsonb_typeof(theme) = 'object' and pg_column_size(theme) < 8000),
  content jsonb not null default '{}'::jsonb check (jsonb_typeof(content) = 'object' and pg_column_size(content) < 8000),
  is_active boolean not null default true,
  exit_pin_hash text,
  has_exit_pin boolean generated always as (exit_pin_hash is not null) stored,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index kiosks_org_idx on public.kiosks (organization_id, name);
create trigger kiosks_touch before update on public.kiosks for each row execute function private.set_updated_at();

create table public.kiosk_devices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kiosk_id uuid not null references public.kiosks (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  token_hash text not null unique,
  user_agent text check (char_length(user_agent) <= 300),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);
create index kiosk_devices_kiosk_idx on public.kiosk_devices (kiosk_id);

create table public.kiosk_pairings (
  code_hash text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kiosk_id uuid not null references public.kiosks (id) on delete cascade,
  device_name text not null check (char_length(device_name) between 1 and 80),
  created_by uuid references auth.users (id) on delete set null,
  expires_at timestamptz not null,
  used_at timestamptz
);
create index kiosk_pairings_kiosk_idx on public.kiosk_pairings (kiosk_id);

create index check_in_events_kiosk_idx on public.check_in_events (kiosk_id, occurred_at) where kiosk_id is not null;

-- The kiosk's class must belong to the same organization.
create or replace function private.check_kiosk()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.class_id is not null and not exists (
       select 1 from public.classes c where c.id = new.class_id and c.organization_id = new.organization_id) then
    raise exception 'Class not found' using errcode = '22023';
  end if;
  if tg_op = 'INSERT' then new.created_by := coalesce(new.created_by, (select auth.uid())); end if;
  return new;
end $$;
create trigger kiosks_check before insert or update on public.kiosks for each row execute function private.check_kiosk();

-- ---------------------------------------------------------------------
-- RLS: admins manage kiosks; staff and viewers can see them (not the PIN hash, see column grants).
-- ---------------------------------------------------------------------
alter table public.kiosks enable row level security;
alter table public.kiosk_devices enable row level security;
alter table public.kiosk_pairings enable row level security;
revoke all on public.kiosks, public.kiosk_devices, public.kiosk_pairings from anon, authenticated;

grant select (id, organization_id, name, template, layout, mode, class_id, inputs, name_format, idle_seconds, result_seconds,
  sound, theme, content, is_active, has_exit_pin, created_by, created_at, updated_at) on public.kiosks to authenticated;
grant insert (organization_id, name, template, layout, mode, class_id, inputs, name_format, idle_seconds, result_seconds,
  sound, theme, content, is_active) on public.kiosks to authenticated;
grant update (name, template, layout, mode, class_id, inputs, name_format, idle_seconds, result_seconds,
  sound, theme, content, is_active) on public.kiosks to authenticated;
grant delete on public.kiosks to authenticated;
create policy kiosks_select on public.kiosks for select to authenticated using (private.can_read(organization_id));
create policy kiosks_insert on public.kiosks for insert to authenticated with check (private.can_write(organization_id, 'admin'));
create policy kiosks_update on public.kiosks for update to authenticated
  using (private.can_write(organization_id, 'admin')) with check (private.can_write(organization_id, 'admin'));
create policy kiosks_delete on public.kiosks for delete to authenticated using (private.can_write(organization_id, 'admin'));

grant select (id, organization_id, kiosk_id, name, user_agent, created_by, created_at, last_seen_at, revoked_at)
  on public.kiosk_devices to authenticated;
create policy kiosk_devices_select on public.kiosk_devices for select to authenticated
  using (private.can_write(organization_id, 'admin'));

-- ---------------------------------------------------------------------
-- Admin RPCs
-- ---------------------------------------------------------------------
create or replace function private.kiosk_for_admin(kiosk uuid)
returns public.kiosks language plpgsql stable security definer set search_path = '' as $$
declare k public.kiosks;
begin
  select * into k from public.kiosks where id = kiosk;
  if k.id is null then raise exception 'Kiosk not found' using errcode = 'P0002'; end if;
  perform private.require_write(k.organization_id, 'admin');
  return k;
end $$;

create or replace function private.new_device(k public.kiosks, device_name text, ua text, actor uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into public.kiosk_devices (organization_id, kiosk_id, name, token_hash, user_agent, created_by, last_seen_at)
  values (k.organization_id, k.id, left(btrim(device_name), 80), encode(extensions.digest(token, 'sha256'), 'hex'),
          left(ua, 300), actor, now());
  return token;
end $$;

-- Pair the browser the admin is using right now. Returns the device token once.
create or replace function public.pair_kiosk_device(kiosk uuid, device_name text, user_agent text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare k public.kiosks := private.kiosk_for_admin(kiosk); token text;
begin
  if coalesce(btrim(device_name), '') = '' then raise exception 'Enter a device name' using errcode = '22023'; end if;
  token := private.new_device(k, device_name, user_agent, (select auth.uid()));
  perform private.log_audit(k.organization_id, 'kiosk.device_paired', 'kiosk', k.id::text, jsonb_build_object('device', device_name));
  return token;
end $$;

-- Create a one-time pairing code (valid 15 minutes) to type on another device at /kiosk.
create or replace function public.create_kiosk_pairing(kiosk uuid, device_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  k public.kiosks := private.kiosk_for_admin(kiosk);
  alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  code text;
  expires timestamptz := now() + interval '15 minutes';
begin
  if coalesce(btrim(device_name), '') = '' then raise exception 'Enter a device name' using errcode = '22023'; end if;
  delete from public.kiosk_pairings where kiosk_id = k.id or expires_at < now();
  select string_agg(substr(alphabet, (get_byte(b, i) % 32) + 1, 1), '' order by i) into code
    from (select extensions.gen_random_bytes(8) as b) x, generate_series(0, 7) i;
  insert into public.kiosk_pairings (code_hash, organization_id, kiosk_id, device_name, created_by, expires_at)
  values (encode(extensions.digest(code, 'sha256'), 'hex'), k.organization_id, k.id, left(btrim(device_name), 80), (select auth.uid()), expires);
  return jsonb_build_object('code', code, 'expires_at', expires);
end $$;

create or replace function public.set_kiosk_pin(kiosk uuid, pin text)
returns void language plpgsql security definer set search_path = '' as $$
declare k public.kiosks := private.kiosk_for_admin(kiosk);
begin
  if pin is not null and pin !~ '^[0-9]{4,8}$' then raise exception 'The PIN must be 4 to 8 digits' using errcode = '22023'; end if;
  update public.kiosks set exit_pin_hash = case when pin is null then null else extensions.crypt(pin, extensions.gen_salt('bf', 8)) end
   where id = k.id;
  perform private.log_audit(k.organization_id, case when pin is null then 'kiosk.pin_cleared' else 'kiosk.pin_set' end, 'kiosk', k.id::text);
end $$;

create or replace function public.revoke_kiosk_device(device uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.kiosk_devices;
begin
  select * into d from public.kiosk_devices where id = device;
  if d.id is null then raise exception 'Device not found' using errcode = 'P0002'; end if;
  perform private.require_write(d.organization_id, 'admin');
  update public.kiosk_devices set revoked_at = coalesce(revoked_at, now()) where id = d.id;
  perform private.log_audit(d.organization_id, 'kiosk.device_revoked', 'kiosk', d.kiosk_id::text, jsonb_build_object('device', d.name));
end $$;

-- Kiosk list with device counts and today's activity (organization time zone).
create or replace function public.kiosk_overview(org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare tz text; day_start timestamptz;
begin
  if not private.can_read(org) then raise exception 'Not authorized' using errcode = '42501'; end if;
  select timezone into tz from public.organizations where id = org;
  day_start := (date_trunc('day', now() at time zone tz)) at time zone tz;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', k.id, 'name', k.name, 'is_active', k.is_active, 'mode', k.mode, 'layout', k.layout, 'class_id', k.class_id,
      'class_name', c.name, 'has_exit_pin', k.has_exit_pin, 'updated_at', k.updated_at,
      'devices_active', (select count(*) from public.kiosk_devices d where d.kiosk_id = k.id and d.revoked_at is null),
      'last_seen_at', (select max(d.last_seen_at) from public.kiosk_devices d where d.kiosk_id = k.id and d.revoked_at is null),
      'scans_today', (select count(*) from public.check_in_events e where e.kiosk_id = k.id and e.occurred_at >= day_start),
      'checked_in_today', (select count(*) from public.check_in_events e where e.kiosk_id = k.id and e.occurred_at >= day_start
                             and e.result ->> 'result' = 'checked_in'),
      'checked_out_today', (select count(*) from public.check_in_events e where e.kiosk_id = k.id and e.occurred_at >= day_start
                              and e.result ->> 'result' = 'checked_out'),
      'problems_today', (select count(*) from public.check_in_events e where e.kiosk_id = k.id and e.occurred_at >= day_start
                           and e.result ->> 'result' in ('not_found', 'inactive', 'not_enrolled'))
    ) order by k.name)
    from public.kiosks k left join public.classes c on c.id = k.class_id
    where k.organization_id = org), '[]'::jsonb);
end $$;

-- Recent kiosk scans for the dashboard feed. Names are shown to signed-in members only.
create or replace function public.kiosk_activity(org uuid, kiosk uuid default null, max_rows int default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_read(org) then raise exception 'Not authorized' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(x order by x.occurred_at desc) from (
      select e.occurred_at, e.direction, e.result ->> 'result' as result, e.result ->> 'message' as message,
             k.name as kiosk_name, s.first_name, s.last_name, s.preferred_name, s.student_code
        from public.check_in_events e
        join public.kiosks k on k.id = e.kiosk_id
        left join public.students s on s.id = e.student_id
       where e.organization_id = org and e.kiosk_id is not null and (kiosk_activity.kiosk is null or e.kiosk_id = kiosk_activity.kiosk)
       order by e.occurred_at desc limit least(greatest(max_rows, 1), 200)) x), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- Service-role RPCs used by the `kiosk` Netlify function
-- ---------------------------------------------------------------------
create or replace function private.kiosk_device(token text)
returns public.kiosk_devices language sql stable security definer set search_path = '' as $$
  select d.* from public.kiosk_devices d
   where d.token_hash = encode(extensions.digest(coalesce(token, ''), 'sha256'), 'hex') and d.revoked_at is null
$$;

create or replace function public.kiosk_claim_pairing(code text, user_agent text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare p public.kiosk_pairings; k public.kiosks;
begin
  select * into p from public.kiosk_pairings
   where code_hash = encode(extensions.digest(upper(btrim(coalesce(code, ''))), 'sha256'), 'hex')
     and used_at is null and expires_at > now()
   for update;
  if p.code_hash is null then return null; end if;
  update public.kiosk_pairings set used_at = now() where code_hash = p.code_hash;
  select * into k from public.kiosks where id = p.kiosk_id;
  return private.new_device(k, p.device_name, user_agent, p.created_by);
end $$;

create or replace function public.kiosk_device_config(token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.kiosk_devices := private.kiosk_device(token); k public.kiosks; o public.organizations; cname text;
begin
  if d.id is null then return null; end if;
  select * into k from public.kiosks where id = d.kiosk_id;
  select * into o from public.organizations where id = d.organization_id;
  select name into cname from public.classes where id = k.class_id;
  if d.last_seen_at is null or d.last_seen_at < now() - interval '1 minute' then
    update public.kiosk_devices set last_seen_at = now() where id = d.id;
  end if;
  return jsonb_build_object(
    'device_name', d.name, 'kiosk_id', k.id, 'name', k.name, 'template', k.template, 'layout', k.layout, 'mode', k.mode,
    'class_name', cname, 'inputs', to_jsonb(k.inputs), 'name_format', k.name_format, 'idle_seconds', k.idle_seconds,
    'result_seconds', k.result_seconds, 'sound', k.sound, 'theme', k.theme, 'content', k.content, 'has_exit_pin', k.has_exit_pin,
    'organization_name', o.name, 'logo_path', o.logo_path, 'timezone', o.timezone,
    -- Why the kiosk cannot take scans right now, if it cannot.
    'unavailable', case when not private.org_is_active(o.id) then 'organization'
                        when not k.is_active then 'kiosk' end);
end $$;

create or replace function public.kiosk_scan(token text, code text, direction text, client_event uuid, at_time timestamptz default now())
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d public.kiosk_devices := private.kiosk_device(token);
  k public.kiosks;
  res jsonb;
  st jsonb;
  shown text;
begin
  if d.id is null then return jsonb_build_object('result', 'unpaired', 'message', 'This device is no longer paired'); end if;
  select * into k from public.kiosks where id = d.kiosk_id;
  if not private.org_is_active(k.organization_id) or not k.is_active then
    return jsonb_build_object('result', 'unavailable', 'message', 'This kiosk is not accepting check-ins right now');
  end if;
  if direction not in ('in', 'out') or (k.mode <> 'choose' and direction <> k.mode) then
    raise exception 'This kiosk does not allow that action' using errcode = '22023';
  end if;
  if client_event is null then raise exception 'Missing event id' using errcode = '22023'; end if;

  res := private.process_scan(k.organization_id, code, direction, k.class_id, client_event, at_time, 'kiosk', null, k.id);
  st := res -> 'student';
  if st is not null then
    shown := coalesce(nullif(st ->> 'preferred_name', ''), st ->> 'first_name');
    shown := case k.name_format
      when 'first' then shown
      when 'full' then shown || ' ' || (st ->> 'last_name')
      else shown || ' ' || left(st ->> 'last_name', 1) || '.' end;
  end if;
  update public.kiosk_devices set last_seen_at = now() where id = d.id;
  -- Only what the screen needs: never ids, codes, classes or other student data.
  return jsonb_strip_nulls(jsonb_build_object(
    'result', res ->> 'result', 'message', res ->> 'message', 'status', res ->> 'status',
    'time', coalesce(res ->> 'time', res ->> 'check_in_at'), 'name', shown, 'replayed', (res ->> 'replayed')::boolean));
end $$;

create or replace function public.kiosk_check_pin(token text, pin text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare d public.kiosk_devices := private.kiosk_device(token); h text;
begin
  if d.id is null then return false; end if;
  select exit_pin_hash into h from public.kiosks where id = d.kiosk_id;
  if h is null then return true; end if;
  return h = extensions.crypt(coalesce(pin, ''), h);
end $$;

-- A kiosk device unpairs itself (after the exit PIN was checked by the function).
create or replace function public.kiosk_unpair(token text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.kiosk_devices set revoked_at = now()
   where token_hash = encode(extensions.digest(coalesce(token, ''), 'sha256'), 'hex') and revoked_at is null;
end $$;

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from anon, public;
grant execute on function public.get_invite(text) to anon, authenticated;
grant execute on function public.pair_kiosk_device(uuid, text, text), public.create_kiosk_pairing(uuid, text),
  public.set_kiosk_pin(uuid, text), public.revoke_kiosk_device(uuid), public.kiosk_overview(uuid),
  public.kiosk_activity(uuid, uuid, int) to authenticated;
revoke execute on function public.kiosk_claim_pairing(text, text), public.kiosk_device_config(text),
  public.kiosk_scan(text, text, text, uuid, timestamptz), public.kiosk_check_pin(text, text), public.kiosk_unpair(text)
  from authenticated;
grant execute on function public.kiosk_claim_pairing(text, text), public.kiosk_device_config(text),
  public.kiosk_scan(text, text, text, uuid, timestamptz), public.kiosk_check_pin(text, text), public.kiosk_unpair(text)
  to service_role;
revoke execute on function private.kiosk_for_admin(uuid), private.new_device(public.kiosks, text, text, uuid),
  private.kiosk_device(text), private.check_kiosk() from public;
