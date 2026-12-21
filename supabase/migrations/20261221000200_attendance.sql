-- =====================================================================
-- Phase 2 — Members, classes and attendance.
-- Attendance writes go through RPCs (transactional, role-checked,
-- timezone-correct). Every change to a record is captured in
-- attendance_record_changes by trigger and can never be edited.
-- =====================================================================
create extension if not exists pg_trgm with schema extensions;

create type public.attendance_status as enum ('present', 'late', 'absent', 'not_checked_in');
create type public.student_status as enum ('active', 'inactive', 'archived');

-- Read access: any active member of an approved organization.
create or replace function private.can_read(org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_org_role(org, 'viewer') and private.org_is_active(org)
$$;
create or replace function private.can_write(org uuid, min_role public.org_role default 'staff')
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_org_role(org, min_role) and private.org_is_active(org)
$$;
grant execute on function private.can_read(uuid), private.can_write(uuid, public.org_role) to authenticated;

create or replace function private.require_write(org uuid, min_role public.org_role default 'staff')
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_write(org, min_role) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- students
-- ---------------------------------------------------------------------
create table public.students (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  student_code text not null check (student_code ~ '^[A-Za-z0-9._-]{1,32}$'),
  barcode_value text not null check (barcode_value ~ '^[ -~]{1,64}$'),
  first_name text not null check (char_length(btrim(first_name)) between 1 and 80),
  last_name text not null check (char_length(btrim(last_name)) between 1 and 80),
  preferred_name text check (char_length(preferred_name) <= 80),
  email text check (email is null or (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  grade text check (char_length(grade) <= 20),
  guardian_name text check (char_length(guardian_name) <= 120),
  guardian_email text check (guardian_email is null or (char_length(guardian_email) <= 254 and guardian_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  guardian_phone text check (char_length(guardian_phone) <= 32),
  notes text check (char_length(notes) <= 2000),
  status public.student_status not null default 'active',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index students_code_uq on public.students (organization_id, lower(student_code)) where deleted_at is null;
create unique index students_barcode_uq on public.students (organization_id, lower(barcode_value)) where deleted_at is null;
create index students_name_idx on public.students (organization_id, last_name, first_name) where deleted_at is null;
create index students_search_idx on public.students using gin
  ((lower(first_name || ' ' || last_name || ' ' || coalesce(preferred_name, '') || ' ' || student_code)) extensions.gin_trgm_ops);
create trigger students_updated before update on public.students for each row execute function private.set_updated_at();

-- Unique random 6-digit code when none is supplied.
create or replace function private.students_defaults()
returns trigger language plpgsql set search_path = '' as $$
declare candidate text; tries int := 0;
begin
  new.first_name := btrim(new.first_name);
  new.last_name := btrim(new.last_name);
  new.preferred_name := nullif(btrim(coalesce(new.preferred_name, '')), '');
  new.email := nullif(lower(btrim(coalesce(new.email, ''))), '');
  new.guardian_email := nullif(lower(btrim(coalesce(new.guardian_email, ''))), '');
  new.student_code := nullif(btrim(coalesce(new.student_code, '')), '');
  if new.student_code is null then
    loop
      candidate := lpad((floor(random() * 900000) + 100000)::int::text, 6, '0');
      exit when not exists (select 1 from public.students s where s.organization_id = new.organization_id
                            and lower(s.student_code) = candidate and s.deleted_at is null);
      tries := tries + 1;
      if tries > 50 then raise exception 'Could not generate a student ID'; end if;
    end loop;
    new.student_code := candidate;
  end if;
  new.barcode_value := coalesce(nullif(btrim(coalesce(new.barcode_value, '')), ''), new.student_code);
  return new;
end $$;
create trigger students_defaults before insert or update on public.students for each row execute function private.students_defaults();

-- ---------------------------------------------------------------------
-- classes & enrollments
-- ---------------------------------------------------------------------
create table public.classes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text check (char_length(description) <= 1000),
  teacher text check (char_length(teacher) <= 120),
  location text check (char_length(location) <= 120),
  meeting_days smallint[] not null default '{}' check (meeting_days <@ array[0,1,2,3,4,5,6]::smallint[]),
  start_time time,
  end_time time,
  late_after_minutes int check (late_after_minutes between 0 and 600),
  color text not null default '#6366f1' check (color ~ '^#[0-9a-fA-F]{6}$'),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index classes_name_uq on public.classes (organization_id, lower(name)) where archived_at is null;
create index classes_org_idx on public.classes (organization_id, name);
create trigger classes_updated before update on public.classes for each row execute function private.set_updated_at();

create table public.class_enrollments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  class_id uuid not null references public.classes (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (class_id, student_id)
);
create index class_enrollments_student_idx on public.class_enrollments (student_id);
create index class_enrollments_org_idx on public.class_enrollments (organization_id);

-- Enrollment rows must belong to the same organization as both parents.
create or replace function private.enrollment_same_org()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.classes where id = new.class_id and organization_id = new.organization_id)
     or not exists (select 1 from public.students where id = new.student_id and organization_id = new.organization_id) then
    raise exception 'Class and student must belong to the same organization' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger class_enrollments_org before insert or update on public.class_enrollments
  for each row execute function private.enrollment_same_org();

-- ---------------------------------------------------------------------
-- import batches
-- ---------------------------------------------------------------------
create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  file_name text not null check (char_length(file_name) <= 255),
  summary jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index import_batches_org_idx on public.import_batches (organization_id, created_at desc);

-- ---------------------------------------------------------------------
-- attendance
-- ---------------------------------------------------------------------
create table public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  session_date date not null,
  class_id uuid references public.classes (id) on delete cascade, -- NULL = overall group session
  start_time time not null,
  late_after_minutes int not null check (late_after_minutes between 0 and 600),
  notes text check (char_length(notes) <= 1000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index attendance_sessions_uq on public.attendance_sessions
  (organization_id, session_date, coalesce(class_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index attendance_sessions_org_date_idx on public.attendance_sessions (organization_id, session_date);

create table public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  session_id uuid not null references public.attendance_sessions (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  status public.attendance_status not null default 'not_checked_in',
  check_in_at timestamptz,
  check_out_at timestamptz,
  check_in_source text check (check_in_source in ('manual', 'id', 'camera', 'scanner', 'kiosk', 'absence_form', 'import')),
  check_out_source text check (check_out_source in ('manual', 'id', 'camera', 'scanner', 'kiosk')),
  checked_in_by uuid references auth.users (id) on delete set null,
  checked_out_by uuid references auth.users (id) on delete set null,
  kiosk_id uuid,
  note text check (char_length(note) <= 1000),
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, student_id)
);
create index attendance_records_session_idx on public.attendance_records (session_id, status);
create index attendance_records_student_idx on public.attendance_records (organization_id, student_id);
create trigger attendance_records_updated before update on public.attendance_records for each row execute function private.set_updated_at();

create table public.check_in_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  session_id uuid references public.attendance_sessions (id) on delete cascade,
  record_id uuid references public.attendance_records (id) on delete cascade,
  student_id uuid references public.students (id) on delete cascade,
  direction text not null check (direction in ('in', 'out')),
  scanned_code text not null check (char_length(scanned_code) <= 64),
  source text not null check (source in ('id', 'camera', 'scanner', 'kiosk')),
  result jsonb not null,
  occurred_at timestamptz not null,
  actor_user_id uuid references auth.users (id) on delete set null,
  kiosk_id uuid,
  client_event_id uuid not null,
  created_at timestamptz not null default now(),
  unique (organization_id, client_event_id)
);
create index check_in_events_org_time_idx on public.check_in_events (organization_id, occurred_at desc);

-- Append-only change history.
create table public.attendance_record_changes (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  record_id uuid not null references public.attendance_records (id) on delete cascade,
  session_id uuid not null,
  student_id uuid not null,
  old_status public.attendance_status,
  new_status public.attendance_status not null,
  old_check_in_at timestamptz, new_check_in_at timestamptz,
  old_check_out_at timestamptz, new_check_out_at timestamptz,
  old_note text, new_note text,
  source text,
  reason text,
  changed_by uuid references auth.users (id) on delete set null,
  changed_at timestamptz not null default now()
);
create index attendance_record_changes_org_idx on public.attendance_record_changes (organization_id, changed_at desc);
create index attendance_record_changes_record_idx on public.attendance_record_changes (record_id, changed_at desc);

create or replace function private.track_attendance_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.status = new.status and old.check_in_at is not distinct from new.check_in_at
     and old.check_out_at is not distinct from new.check_out_at and old.note is not distinct from new.note then
    return new;
  end if;
  insert into public.attendance_record_changes (organization_id, record_id, session_id, student_id,
    old_status, new_status, old_check_in_at, new_check_in_at, old_check_out_at, new_check_out_at, old_note, new_note,
    source, reason, changed_by)
  values (new.organization_id, new.id, new.session_id, new.student_id,
    case when tg_op = 'UPDATE' then old.status end, new.status,
    case when tg_op = 'UPDATE' then old.check_in_at end, new.check_in_at,
    case when tg_op = 'UPDATE' then old.check_out_at end, new.check_out_at,
    case when tg_op = 'UPDATE' then old.note end, new.note,
    nullif(current_setting('app.change_source', true), ''),
    nullif(current_setting('app.change_reason', true), ''),
    coalesce((select auth.uid()), nullif(current_setting('app.change_actor', true), '')::uuid));
  return new;
end $$;
create trigger attendance_records_history after insert or update on public.attendance_records
  for each row execute function private.track_attendance_change();

-- =====================================================================
-- Attendance functions
-- =====================================================================

-- Gets or creates the session for a date (class_id NULL = overall group).
create or replace function private.ensure_session(org uuid, d date, cls uuid)
returns public.attendance_sessions language plpgsql security definer set search_path = '' as $$
declare s public.attendance_sessions; o public.organizations; c public.classes;
begin
  select * into s from public.attendance_sessions
   where organization_id = org and session_date = d and class_id is not distinct from cls;
  if s.id is not null then return s; end if;
  select * into o from public.organizations where id = org;
  if cls is not null then
    select * into c from public.classes where id = cls and organization_id = org;
    if c.id is null then raise exception 'Class not found' using errcode = 'P0002'; end if;
  end if;
  insert into public.attendance_sessions (organization_id, session_date, class_id, start_time, late_after_minutes, created_by)
  values (org, d, cls, coalesce(c.start_time, o.day_start_time), coalesce(c.late_after_minutes, o.late_after_minutes), (select auth.uid()))
  on conflict do nothing
  returning * into s;
  if s.id is null then
    select * into s from public.attendance_sessions
     where organization_id = org and session_date = d and class_id is not distinct from cls;
  end if;
  return s;
end $$;

-- Public: add an attendance date (creates the session explicitly).
create or replace function public.create_attendance_session(org uuid, session_date date, class uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s public.attendance_sessions;
begin
  perform private.require_write(org);
  s := private.ensure_session(org, session_date, class);
  perform private.log_audit(org, 'attendance.session_created', 'attendance_session', s.id::text,
    jsonb_build_object('date', session_date, 'class_id', class));
  return s.id;
end $$;

create or replace function public.delete_attendance_session(session uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.attendance_sessions;
begin
  select * into s from public.attendance_sessions where id = session;
  if s.id is null then raise exception 'Session not found' using errcode = 'P0002'; end if;
  perform private.require_write(s.organization_id, 'admin');
  if exists (select 1 from public.attendance_records where session_id = session and status <> 'not_checked_in') then
    raise exception 'This date has attendance recorded and cannot be removed' using errcode = '22023';
  end if;
  delete from public.attendance_sessions where id = session;
  perform private.log_audit(s.organization_id, 'attendance.session_deleted', 'attendance_session', session::text,
    jsonb_build_object('date', s.session_date, 'class_id', s.class_id));
end $$;

/*
  Core check-in / check-out. Shared by staff screens and the kiosk.
  - Resolves the scanned code to a student (barcode or student ID, case-insensitive).
  - Idempotent per client_event_id (offline replays return the original result).
  - Late status is computed from the session start time in the organization's time zone.
*/
create or replace function private.process_scan(
  org uuid, code text, direction text, cls uuid, client_event uuid, at_time timestamptz,
  src text, actor uuid, kiosk uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.organizations;
  st public.students;
  s public.attendance_sessions;
  r public.attendance_records;
  prior jsonb;
  local_date date;
  late_cutoff timestamptz;
  new_status public.attendance_status;
  res jsonb;
  clean text := btrim(coalesce(code, ''));
  class_names text[];
begin
  if direction not in ('in', 'out') then raise exception 'Invalid direction' using errcode = '22023'; end if;
  if clean = '' or char_length(clean) > 64 then
    return jsonb_build_object('result', 'not_found', 'message', 'No ID was entered');
  end if;

  select result into prior from public.check_in_events where organization_id = org and client_event_id = client_event;
  if prior is not null then return prior || jsonb_build_object('replayed', true); end if;

  select * into o from public.organizations where id = org;
  -- Clamp client-supplied timestamps (offline replays) to the last 24 hours and never the future.
  at_time := least(greatest(coalesce(at_time, now()), now() - interval '24 hours'), now());
  local_date := (at_time at time zone o.timezone)::date;

  select * into st from public.students
   where organization_id = org and deleted_at is null
     and (lower(barcode_value) = lower(clean) or lower(student_code) = lower(clean))
   order by (lower(barcode_value) = lower(clean)) desc limit 1;

  if st.id is null then
    res := jsonb_build_object('result', 'not_found', 'message', 'No student matches this ID');
  elsif st.status <> 'active' then
    res := jsonb_build_object('result', 'inactive', 'message', 'This student is not active');
  elsif cls is not null and not exists (select 1 from public.class_enrollments where class_id = cls and student_id = st.id) then
    res := jsonb_build_object('result', 'not_enrolled', 'message', 'Student is not enrolled in this class');
  end if;

  if res is null then
    s := private.ensure_session(org, local_date, cls);
    insert into public.attendance_records (organization_id, session_id, student_id)
    values (org, s.id, st.id) on conflict (session_id, student_id) do nothing;
    select * into r from public.attendance_records where session_id = s.id and student_id = st.id for update;

    perform set_config('app.change_source', src, true);
    if actor is not null then perform set_config('app.change_actor', actor::text, true); end if;

    if direction = 'in' then
      if r.check_in_at is not null then
        res := jsonb_build_object('result', 'already_checked_in', 'message', 'Already checked in', 'time', r.check_in_at);
      else
        late_cutoff := ((s.session_date + s.start_time) at time zone o.timezone) + make_interval(mins => s.late_after_minutes);
        new_status := case when at_time > late_cutoff then 'late' else 'present' end;
        update public.attendance_records
           set status = new_status, check_in_at = at_time, check_in_source = src, checked_in_by = actor,
               kiosk_id = coalesce(kiosk, kiosk_id), updated_by = actor
         where id = r.id returning * into r;
        res := jsonb_build_object('result', 'checked_in', 'status', new_status, 'time', at_time,
          'message', case when new_status = 'late' then 'Checked in — late' else 'Checked in' end);
      end if;
    else
      if r.check_in_at is null then
        res := jsonb_build_object('result', 'not_checked_in', 'message', 'This student has not checked in today');
      elsif r.check_out_at is not null then
        res := jsonb_build_object('result', 'already_checked_out', 'message', 'Already checked out', 'time', r.check_out_at);
      else
        update public.attendance_records
           set check_out_at = at_time, check_out_source = src, checked_out_by = actor, updated_by = actor
         where id = r.id returning * into r;
        res := jsonb_build_object('result', 'checked_out', 'status', r.status, 'time', at_time, 'message', 'Checked out');
      end if;
    end if;

    select array_agg(c.name order by c.name) into class_names
      from public.class_enrollments e join public.classes c on c.id = e.class_id and c.archived_at is null
     where e.student_id = st.id;
    res := res || jsonb_build_object(
      'student', jsonb_build_object('id', st.id, 'first_name', st.first_name, 'last_name', st.last_name,
        'preferred_name', st.preferred_name, 'student_code', st.student_code, 'classes', coalesce(to_jsonb(class_names), '[]'::jsonb)),
      'session_id', s.id, 'record_id', r.id, 'check_in_at', r.check_in_at, 'check_out_at', r.check_out_at);
  end if;

  insert into public.check_in_events (organization_id, session_id, record_id, student_id, direction, scanned_code,
    source, result, occurred_at, actor_user_id, kiosk_id, client_event_id)
  values (org, s.id, r.id, st.id, direction, left(clean, 64), src, res, at_time, actor, kiosk, client_event)
  on conflict (organization_id, client_event_id) do nothing;
  return res;
end $$;
revoke execute on function private.process_scan(uuid, text, text, uuid, uuid, timestamptz, text, uuid, uuid) from public;

create or replace function public.check_in_out(
  org uuid, code text, direction text, class uuid default null, client_event_id uuid default gen_random_uuid(),
  occurred_at timestamptz default now(), source text default 'id')
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_write(org);
  if source not in ('id', 'camera', 'scanner') then raise exception 'Invalid source' using errcode = '22023'; end if;
  return private.process_scan(org, code, direction, class, client_event_id, occurred_at, source, (select auth.uid()), null);
end $$;

-- Manual status edit / correction for one or many students.
create or replace function public.set_attendance(
  session uuid, student_ids uuid[], new_status public.attendance_status,
  note text default null, reason text default null, update_note boolean default false)
returns int language plpgsql security definer set search_path = '' as $$
declare s public.attendance_sessions; n int;
begin
  select * into s from public.attendance_sessions where id = session;
  if s.id is null then raise exception 'Session not found' using errcode = 'P0002'; end if;
  perform private.require_write(s.organization_id);
  if s.class_id is not null and exists (
       select 1 from unnest(student_ids) sid
       where not exists (select 1 from public.class_enrollments e where e.class_id = s.class_id and e.student_id = sid)) then
    raise exception 'All students must be enrolled in this class' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(student_ids) sid
             where not exists (select 1 from public.students t where t.id = sid and t.organization_id = s.organization_id)) then
    raise exception 'Unknown student' using errcode = '22023';
  end if;

  perform set_config('app.change_source', 'manual', true);
  perform set_config('app.change_reason', coalesce(left(reason, 500), ''), true);

  insert into public.attendance_records (organization_id, session_id, student_id)
  select s.organization_id, s.id, sid from unnest(student_ids) sid
  on conflict (session_id, student_id) do nothing;

  update public.attendance_records r
     set status = new_status,
         note = case when update_note then nullif(left(btrim(coalesce(set_attendance.note, '')), 1000), '') else r.note end,
         -- Present/late set manually without a time: stamp the check-in so totals and reports stay consistent.
         check_in_at = case when new_status in ('present', 'late') then coalesce(r.check_in_at, now())
                            when new_status in ('absent', 'not_checked_in') then null else r.check_in_at end,
         check_in_source = case when new_status in ('present', 'late') then coalesce(r.check_in_source, 'manual')
                                when new_status in ('absent', 'not_checked_in') then null else r.check_in_source end,
         check_out_at = case when new_status in ('absent', 'not_checked_in') then null else r.check_out_at end,
         updated_by = (select auth.uid())
   where r.session_id = s.id and r.student_id = any(student_ids);
  get diagnostics n = row_count;
  return n;
end $$;

-- Clear a check-out (e.g. scanned out by mistake).
create or replace function public.undo_check_out(session uuid, student uuid, reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.attendance_sessions;
begin
  select * into s from public.attendance_sessions where id = session;
  if s.id is null then raise exception 'Session not found' using errcode = 'P0002'; end if;
  perform private.require_write(s.organization_id);
  perform set_config('app.change_source', 'manual', true);
  perform set_config('app.change_reason', coalesce(left(reason, 500), ''), true);
  update public.attendance_records set check_out_at = null, check_out_source = null, checked_out_by = null, updated_by = (select auth.uid())
   where session_id = session and student_id = student;
end $$;

/*
  Spreadsheet data for one roster (class or overall) over a date range.
  Students are the roster (enrolled + active, or all active for overall). Missing records = not checked in.
*/
create or replace function public.attendance_grid(org uuid, class uuid, from_date date, to_date date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_read(org) then raise exception 'Not authorized' using errcode = '42501'; end if;
  if to_date - from_date > 62 then raise exception 'Choose a range of at most 63 days' using errcode = '22023'; end if;
  return jsonb_build_object(
    'students', coalesce((
      select jsonb_agg(jsonb_build_object('id', st.id, 'student_code', st.student_code, 'first_name', st.first_name,
        'last_name', st.last_name, 'preferred_name', st.preferred_name, 'grade', st.grade,
        'classes', (select coalesce(jsonb_agg(c.name order by c.name), '[]'::jsonb) from public.class_enrollments e
                    join public.classes c on c.id = e.class_id and c.archived_at is null where e.student_id = st.id))
        order by st.last_name, st.first_name)
      from public.students st
      where st.organization_id = org and st.deleted_at is null and st.status = 'active'
        and (class is null or exists (select 1 from public.class_enrollments e where e.class_id = class and e.student_id = st.id))
    ), '[]'::jsonb),
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'date', s.session_date, 'start_time', s.start_time,
        'late_after_minutes', s.late_after_minutes) order by s.session_date)
      from public.attendance_sessions s
      where s.organization_id = org and s.class_id is not distinct from class and s.session_date between from_date and to_date
    ), '[]'::jsonb),
    'records', coalesce((
      select jsonb_agg(jsonb_build_object('session_id', r.session_id, 'student_id', r.student_id, 'status', r.status,
        'check_in_at', r.check_in_at, 'check_out_at', r.check_out_at, 'note', r.note))
      from public.attendance_records r
      join public.attendance_sessions s on s.id = r.session_id
      where s.organization_id = org and s.class_id is not distinct from class and s.session_date between from_date and to_date
    ), '[]'::jsonb)
  );
end $$;

-- Dashboard: one round trip for the overview screen.
create or replace function public.dashboard_summary(org uuid, day date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare tz text;
begin
  if not private.can_read(org) then raise exception 'Not authorized' using errcode = '42501'; end if;
  select timezone into tz from public.organizations where id = org;
  return (
    with roster as (
      select id from public.students where organization_id = org and deleted_at is null and status = 'active'
    ),
    -- Best status per student across every session that day (present > late > absent).
    best as (
      select r.student_id,
             min(case r.status when 'present' then 1 when 'late' then 2 when 'absent' then 3 else 4 end) as rank
      from public.attendance_records r join public.attendance_sessions s on s.id = r.session_id
      where s.organization_id = org and s.session_date = day
      group by r.student_id
    ),
    events as (
      select * from public.check_in_events e
      where e.organization_id = org and (e.occurred_at at time zone tz)::date = day
    ),
    trend as (
      select d::date as day,
        count(distinct r.student_id) filter (where r.status = 'present') as present,
        count(distinct r.student_id) filter (where r.status = 'late') as late,
        count(distinct r.student_id) filter (where r.status = 'absent') as absent
      from generate_series(day - 13, day, interval '1 day') d
      left join public.attendance_sessions s on s.organization_id = org and s.session_date = d::date
      left join public.attendance_records r on r.session_id = s.id
      group by d order by d
    )
    select jsonb_build_object(
      'total_students', (select count(*) from roster),
      'present', (select count(*) from best where rank = 1),
      'late', (select count(*) from best where rank = 2),
      'absent', (select count(*) from best where rank = 3),
      'not_checked_in', (select count(*) from roster where id not in (select student_id from best where rank <= 3)),
      'check_ins', (select count(*) from events where direction = 'in' and result ->> 'result' = 'checked_in'),
      'check_outs', (select count(*) from events where direction = 'out' and result ->> 'result' = 'checked_out'),
      'trend', (select jsonb_agg(jsonb_build_object('day', t.day, 'present', t.present, 'late', t.late, 'absent', t.absent)) from trend t),
      'recent', coalesce((
        select jsonb_agg(x) from (
          select jsonb_build_object('id', e.id, 'direction', e.direction, 'occurred_at', e.occurred_at, 'source', e.source,
            'result', e.result ->> 'result', 'status', e.result ->> 'status',
            'name', coalesce(st.preferred_name, st.first_name) || ' ' || st.last_name, 'class_id', ses.class_id,
            'class_name', c.name) as x
          from events e left join public.students st on st.id = e.student_id
          left join public.attendance_sessions ses on ses.id = e.session_id
          left join public.classes c on c.id = ses.class_id
          where e.student_id is not null
          order by e.occurred_at desc limit 25) q), '[]'::jsonb),
      'late_list', coalesce((
        select jsonb_agg(x) from (
          select jsonb_build_object('student_id', st.id, 'name', coalesce(st.preferred_name, st.first_name) || ' ' || st.last_name,
            'check_in_at', r.check_in_at, 'class_name', coalesce(c.name, 'Overall')) as x
          from public.attendance_records r join public.attendance_sessions s on s.id = r.session_id
          join public.students st on st.id = r.student_id left join public.classes c on c.id = s.class_id
          where s.organization_id = org and s.session_date = day and r.status = 'late'
          order by r.check_in_at desc nulls last limit 25) q), '[]'::jsonb),
      'changes', coalesce((
        select jsonb_agg(x) from (
          select jsonb_build_object('id', h.id, 'name', coalesce(st.preferred_name, st.first_name) || ' ' || st.last_name,
            'old_status', h.old_status, 'new_status', h.new_status, 'reason', h.reason, 'changed_at', h.changed_at,
            'class_name', coalesce(c.name, 'Overall'), 'by', p.full_name) as x
          from public.attendance_record_changes h join public.attendance_sessions s on s.id = h.session_id
          join public.students st on st.id = h.student_id left join public.classes c on c.id = s.class_id
          left join public.user_profiles p on p.id = h.changed_by
          where h.organization_id = org and s.session_date = day and h.source = 'manual'
          order by h.changed_at desc limit 15) q), '[]'::jsonb)
    )
  );
end $$;

/*
  Import students. rows: [{student_code?, first_name, last_name, preferred_name?, email?, grade?, guardian_name?,
  guardian_email?, guardian_phone?, barcode_value?, classes?: [names]}]
  mode: 'skip' leaves existing students untouched; 'update' overwrites provided non-empty fields.
  Classes named in the file are created when missing (create_classes=true) and students enrolled.
*/
create or replace function public.import_students(org uuid, file_name text, rows jsonb, mode text, create_classes boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  row jsonb;
  existing public.students;
  sid uuid;
  created int := 0; updated int := 0; skipped int := 0; enrolled int := 0; classes_created int := 0;
  errors jsonb := '[]'::jsonb;
  cname text;
  cid uuid;
  idx int := 0;
  batch uuid;
  code text;
begin
  perform private.require_write(org);
  if mode not in ('skip', 'update') then raise exception 'Invalid mode' using errcode = '22023'; end if;
  if jsonb_typeof(rows) <> 'array' or jsonb_array_length(rows) > 5000 then
    raise exception 'Import up to 5,000 rows at a time' using errcode = '22023';
  end if;

  for row in select * from jsonb_array_elements(rows) loop
    idx := idx + 1;
    begin
      code := nullif(btrim(coalesce(row ->> 'student_code', '')), '');
      existing := null;
      if code is not null then
        select * into existing from public.students
         where organization_id = org and lower(student_code) = lower(code) and deleted_at is null;
      end if;

      if existing.id is not null then
        sid := existing.id;
        if mode = 'update' then
          update public.students set
            first_name = coalesce(nullif(btrim(row ->> 'first_name'), ''), first_name),
            last_name = coalesce(nullif(btrim(row ->> 'last_name'), ''), last_name),
            preferred_name = coalesce(nullif(btrim(row ->> 'preferred_name'), ''), preferred_name),
            email = coalesce(nullif(btrim(row ->> 'email'), ''), email),
            grade = coalesce(nullif(btrim(row ->> 'grade'), ''), grade),
            guardian_name = coalesce(nullif(btrim(row ->> 'guardian_name'), ''), guardian_name),
            guardian_email = coalesce(nullif(btrim(row ->> 'guardian_email'), ''), guardian_email),
            guardian_phone = coalesce(nullif(btrim(row ->> 'guardian_phone'), ''), guardian_phone),
            barcode_value = coalesce(nullif(btrim(row ->> 'barcode_value'), ''), barcode_value)
          where id = sid;
          updated := updated + 1;
        else
          skipped := skipped + 1;
        end if;
      else
        insert into public.students (organization_id, student_code, barcode_value, first_name, last_name, preferred_name,
          email, grade, guardian_name, guardian_email, guardian_phone, created_by)
        values (org, code, nullif(btrim(coalesce(row ->> 'barcode_value', '')), ''), row ->> 'first_name', row ->> 'last_name',
          row ->> 'preferred_name', row ->> 'email', nullif(btrim(coalesce(row ->> 'grade', '')), ''),
          nullif(btrim(coalesce(row ->> 'guardian_name', '')), ''), row ->> 'guardian_email',
          nullif(btrim(coalesce(row ->> 'guardian_phone', '')), ''), (select auth.uid()))
        returning id into sid;
        created := created + 1;
      end if;

      if jsonb_typeof(row -> 'classes') = 'array' then
        for cname in select btrim(value) from jsonb_array_elements_text(row -> 'classes') where btrim(value) <> '' loop
          select id into cid from public.classes where organization_id = org and lower(name) = lower(cname) and archived_at is null;
          if cid is null and create_classes then
            insert into public.classes (organization_id, name) values (org, left(cname, 120)) returning id into cid;
            classes_created := classes_created + 1;
          end if;
          if cid is not null then
            insert into public.class_enrollments (organization_id, class_id, student_id) values (org, cid, sid)
            on conflict do nothing;
            if found then enrolled := enrolled + 1; end if;
          end if;
        end loop;
      end if;
    exception when others then
      errors := errors || jsonb_build_object('row', idx, 'message', sqlerrm);
    end;
  end loop;

  insert into public.import_batches (organization_id, file_name, summary, created_by)
  values (org, left(coalesce(file_name, 'import'), 255), jsonb_build_object('created', created, 'updated', updated, 'skipped', skipped,
    'enrolled', enrolled, 'classes_created', classes_created, 'errors', jsonb_array_length(errors), 'mode', mode), (select auth.uid()))
  returning id into batch;
  perform private.log_audit(org, 'students.imported', 'import_batch', batch::text,
    jsonb_build_object('created', created, 'updated', updated, 'skipped', skipped));

  return jsonb_build_object('batch_id', batch, 'created', created, 'updated', updated, 'skipped', skipped,
    'enrolled', enrolled, 'classes_created', classes_created, 'errors', errors);
end $$;

-- Copy a class (settings + optionally its roster).
create or replace function public.duplicate_class(class uuid, new_name text, include_students boolean default true)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.classes; nid uuid;
begin
  select * into c from public.classes where id = class;
  if c.id is null then raise exception 'Class not found' using errcode = 'P0002'; end if;
  perform private.require_write(c.organization_id);
  insert into public.classes (organization_id, name, description, teacher, location, meeting_days, start_time, end_time, late_after_minutes, color)
  values (c.organization_id, left(btrim(new_name), 120), c.description, c.teacher, c.location, c.meeting_days, c.start_time, c.end_time, c.late_after_minutes, c.color)
  returning id into nid;
  if include_students then
    insert into public.class_enrollments (organization_id, class_id, student_id)
    select c.organization_id, nid, student_id from public.class_enrollments where class_id = class;
  end if;
  return nid;
end $$;

-- =====================================================================
-- Privileges + RLS
-- =====================================================================
revoke all on public.students, public.classes, public.class_enrollments, public.import_batches, public.attendance_sessions,
  public.attendance_records, public.check_in_events, public.attendance_record_changes from anon, authenticated;

grant select, insert, update on public.students to authenticated;
grant select, insert, update, delete on public.classes to authenticated;
grant select, insert, delete on public.class_enrollments to authenticated;
grant select on public.import_batches, public.attendance_sessions, public.attendance_records, public.check_in_events,
  public.attendance_record_changes to authenticated;

alter table public.students enable row level security;
alter table public.classes enable row level security;
alter table public.class_enrollments enable row level security;
alter table public.import_batches enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.attendance_records enable row level security;
alter table public.check_in_events enable row level security;
alter table public.attendance_record_changes enable row level security;

create policy students_select on public.students for select to authenticated using (private.can_read(organization_id));
create policy students_insert on public.students for insert to authenticated with check (private.can_write(organization_id));
create policy students_update on public.students for update to authenticated
  using (private.can_write(organization_id)) with check (private.can_write(organization_id));

create policy classes_select on public.classes for select to authenticated using (private.can_read(organization_id));
create policy classes_insert on public.classes for insert to authenticated with check (private.can_write(organization_id));
create policy classes_update on public.classes for update to authenticated
  using (private.can_write(organization_id)) with check (private.can_write(organization_id));
create policy classes_delete on public.classes for delete to authenticated using (private.can_write(organization_id, 'admin'));

create policy enrollments_select on public.class_enrollments for select to authenticated using (private.can_read(organization_id));
create policy enrollments_insert on public.class_enrollments for insert to authenticated with check (private.can_write(organization_id));
create policy enrollments_delete on public.class_enrollments for delete to authenticated using (private.can_write(organization_id));

create policy import_batches_select on public.import_batches for select to authenticated using (private.can_read(organization_id));
create policy sessions_select on public.attendance_sessions for select to authenticated using (private.can_read(organization_id));
create policy records_select on public.attendance_records for select to authenticated using (private.can_read(organization_id));
create policy events_select on public.check_in_events for select to authenticated using (private.can_read(organization_id));
create policy changes_select on public.attendance_record_changes for select to authenticated using (private.can_read(organization_id));

grant execute on function public.create_attendance_session(uuid, date, uuid), public.delete_attendance_session(uuid),
  public.check_in_out(uuid, text, text, uuid, uuid, timestamptz, text),
  public.set_attendance(uuid, uuid[], public.attendance_status, text, text, boolean),
  public.undo_check_out(uuid, uuid, text), public.attendance_grid(uuid, uuid, date, date),
  public.dashboard_summary(uuid, date), public.import_students(uuid, text, jsonb, text, boolean),
  public.duplicate_class(uuid, text, boolean) to authenticated;

-- Realtime for live spreadsheets (RLS applies to change events).
alter publication supabase_realtime add table public.attendance_records;

-- ---------------------------------------------------------------------
-- Attendance history (audit trail of every record change), paginated
-- ---------------------------------------------------------------------
create or replace function public.attendance_history(
  org uuid, from_date date, to_date date, class uuid default null, overall_only boolean default false,
  search text default null, change_source text default null, page_size int default 50, page int default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  q text := nullif(trim(coalesce(search, '')), '');
  result jsonb;
begin
  if not private.can_read(org) then raise exception 'Not authorized' using errcode = '42501'; end if;
  if to_date - from_date > 366 then raise exception 'Date range is limited to one year' using errcode = '22023'; end if;
  page_size := least(greatest(page_size, 1), 200);
  with h as (
    select h.*, s.session_date, s.class_id, c.name as class_name,
           st.first_name, st.last_name, st.preferred_name, st.student_code, p.full_name as by_name
    from public.attendance_record_changes h
    join public.attendance_sessions s on s.id = h.session_id
    join public.students st on st.id = h.student_id
    left join public.classes c on c.id = s.class_id
    left join public.user_profiles p on p.id = h.changed_by
    where h.organization_id = org and s.session_date between from_date and to_date
      and (class is null or s.class_id = class)
      and (not overall_only or s.class_id is null)
      and (change_source is null or h.source = change_source)
      and (q is null or st.first_name ilike '%' || q || '%' or st.last_name ilike '%' || q || '%'
           or st.preferred_name ilike '%' || q || '%' or st.student_code ilike q || '%')
  )
  select jsonb_build_object(
    'total', (select count(*) from h),
    'rows', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('id', h.id, 'session_date', h.session_date, 'class_name', coalesce(h.class_name, 'Overall'),
        'student_id', h.student_id, 'student_code', h.student_code,
        'name', coalesce(h.preferred_name, h.first_name) || ' ' || h.last_name,
        'old_status', h.old_status, 'new_status', h.new_status,
        'old_check_in_at', h.old_check_in_at, 'new_check_in_at', h.new_check_in_at,
        'old_check_out_at', h.old_check_out_at, 'new_check_out_at', h.new_check_out_at,
        'old_note', h.old_note, 'new_note', h.new_note,
        'source', h.source, 'reason', h.reason, 'by', h.by_name, 'changed_at', h.changed_at) as x
      from h order by h.changed_at desc, h.id desc
      limit page_size offset page * page_size) r), '[]'::jsonb)
  ) into result;
  return result;
end $$;
grant execute on function public.attendance_history(uuid, date, date, uuid, boolean, text, text, int, int) to authenticated;

-- Functions are callable only by signed-in users (each also checks org access). Public endpoints are granted explicitly.
revoke execute on all functions in schema public from anon, public;
grant execute on function public.get_invite(text) to anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, public;
