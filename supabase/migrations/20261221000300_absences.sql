-- =====================================================================
-- Phase 3: absence forms, submissions, and attendance integration
-- =====================================================================
-- The public form is unlocked with an organization access code (shared with families). All public
-- traffic goes through a Netlify function using the service role; none of these functions are callable
-- by anon. Approved absences mark the overall attendance (and enrolled class sessions, if enabled) as
-- absent for each date, without overwriting a record where the student already checked in.

create table public.absence_forms (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 80),
  published boolean not null default false,
  access_code text not null check (access_code ~ '^[A-Z0-9]{4,12}$'),
  title text not null default 'Report an absence' check (char_length(title) between 1 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  show_logo boolean not null default true,
  header_image_path text check (char_length(header_image_path) <= 300),
  primary_color text not null default '#4f46e5' check (primary_color ~ '^#[0-9a-fA-F]{6}$'),
  background_color text not null default '#f6f7f9' check (background_color ~ '^#[0-9a-fA-F]{6}$'),
  reason_options text[] not null default array['Illness', 'Medical appointment', 'Family matter', 'Travel', 'Other'],
  require_reason boolean not null default true,
  allow_date_range boolean not null default true,
  ask_contact_phone boolean not null default true,
  questions jsonb not null default '[]'::jsonb check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) <= 20),
  confirmation_message text not null default 'Thank you. The absence has been recorded.' check (char_length(confirmation_message) <= 1000),
  auto_approve boolean not null default true,
  apply_to_classes boolean not null default true,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create type public.absence_status as enum ('pending', 'approved', 'rejected');

create table public.absence_submissions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  start_date date not null,
  end_date date not null,
  reason text check (char_length(reason) <= 200),
  details text check (char_length(details) <= 2000),
  answers jsonb not null default '[]'::jsonb,
  submitter_name text not null check (char_length(submitter_name) between 1 and 120),
  submitter_email text check (char_length(submitter_email) <= 254),
  submitter_phone text check (char_length(submitter_phone) <= 32),
  submitter_relationship text check (char_length(submitter_relationship) <= 60),
  status public.absence_status not null default 'pending',
  review_note text check (char_length(review_note) <= 1000),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  source text not null default 'form' check (source in ('form', 'staff')),
  idempotency_key uuid,
  submitted_ip text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date and end_date - start_date <= 30)
);
create index absence_submissions_org_idx on public.absence_submissions (organization_id, created_at desc);
create index absence_submissions_dates_idx on public.absence_submissions (organization_id, start_date, end_date);
create unique index absence_submissions_idem on public.absence_submissions (organization_id, idempotency_key) where idempotency_key is not null;
-- One live absence per student per date range: repeated submissions return the existing one.
create unique index absence_submissions_dedupe on public.absence_submissions (organization_id, student_id, start_date, end_date)
  where status <> 'rejected';

alter table public.attendance_records add column absence_id uuid references public.absence_submissions (id) on delete set null;

create table public.rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  hits int not null default 0
);

create trigger absence_forms_touch before update on public.absence_forms for each row execute function private.set_updated_at();
create trigger absence_submissions_touch before update on public.absence_submissions for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function private.new_access_code()
returns text language sql volatile set search_path = '' as $$
  -- 6 characters without ambiguous 0/O/1/I.
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, i) % 32), 1), '')
  from (select extensions.gen_random_bytes(6) as b) x, generate_series(0, 5) i
$$;

create or replace function private.ensure_absence_form(org uuid)
returns public.absence_forms language plpgsql security definer set search_path = '' as $$
declare f public.absence_forms; o public.organizations;
begin
  select * into f from public.absence_forms where organization_id = org;
  if f.organization_id is not null then return f; end if;
  select * into o from public.organizations where id = org;
  insert into public.absence_forms (organization_id, slug, access_code, title)
  values (org, o.slug, private.new_access_code(), 'Report an absence')
  on conflict (organization_id) do nothing
  returning * into f;
  if f.organization_id is null then select * into f from public.absence_forms where organization_id = org; end if;
  return f;
end $$;

/** Fixed-window rate limiter. Returns true when the call is allowed. */
create or replace function public.rate_limit_hit(bucket text, max_hits int, window_seconds int)
returns boolean language plpgsql security definer set search_path = '' as $$
declare r public.rate_limits;
begin
  insert into public.rate_limits as rl (key, window_start, hits) values (bucket, now(), 1)
  on conflict (key) do update set
    hits = case when rl.window_start < now() - make_interval(secs => window_seconds) then 1 else rl.hits + 1 end,
    window_start = case when rl.window_start < now() - make_interval(secs => window_seconds) then now() else rl.window_start end
  returning * into r;
  if random() < 0.01 then delete from public.rate_limits where window_start < now() - interval '1 day'; end if;
  return r.hits <= max_hits;
end $$;

-- Applies an approved absence to attendance: overall session + (optionally) each enrolled class that meets that day.
create or replace function private.apply_absence(sub public.absence_submissions)
returns int language plpgsql security definer set search_path = '' as $$
declare
  f public.absence_forms;
  d date;
  s public.attendance_sessions;
  c record;
  changed int := 0;
  n int;
  note_text text := left('Absence reported' || coalesce(': ' || sub.reason, ''), 1000);
begin
  select * into f from public.absence_forms where organization_id = sub.organization_id;
  perform set_config('app.change_source', 'absence_form', true);
  perform set_config('app.change_reason', left('Absence report' || coalesce(' — ' || sub.reason, ''), 500), true);
  for d in select generate_series(sub.start_date, sub.end_date, interval '1 day')::date loop
    for c in
      select null::uuid as class_id
      union all
      select cl.id from public.class_enrollments e join public.classes cl on cl.id = e.class_id
       where e.student_id = sub.student_id and cl.archived_at is null and coalesce(f.apply_to_classes, true)
         and (cardinality(cl.meeting_days) = 0 or extract(isodow from d)::smallint = any (cl.meeting_days))
    loop
      s := private.ensure_session(sub.organization_id, d, c.class_id);
      insert into public.attendance_records (organization_id, session_id, student_id, status, note, absence_id, check_in_source)
      values (sub.organization_id, s.id, sub.student_id, 'absent', note_text, sub.id, 'absence_form')
      on conflict (session_id, student_id) do update
        set status = 'absent', absence_id = sub.id, note = coalesce(public.attendance_records.note, excluded.note),
            check_in_source = 'absence_form'
        where public.attendance_records.status = 'not_checked_in' and public.attendance_records.check_in_at is null;
      get diagnostics n = row_count;
      changed := changed + n;
    end loop;
  end loop;
  return changed;
end $$;

-- Reverts records that are still "absent" because of this absence (never touches records changed since).
create or replace function private.revert_absence(sub_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform set_config('app.change_source', 'absence_form', true);
  perform set_config('app.change_reason', 'Absence report withdrawn', true);
  update public.attendance_records set status = 'not_checked_in', absence_id = null,
         note = case when note like 'Absence reported%' then null else note end
   where absence_id = sub_id and status = 'absent' and check_in_at is null;
  get diagnostics n = row_count;
  update public.attendance_records set absence_id = null where absence_id = sub_id;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- Staff/admin API
-- ---------------------------------------------------------------------
create or replace function public.get_absence_form(org uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f public.absence_forms;
begin
  if not private.can_read(org) then raise exception 'Not authorized' using errcode = '42501'; end if;
  f := private.ensure_absence_form(org);
  -- The access code is visible to admins only.
  return to_jsonb(f) - case when private.has_org_role(org, 'admin') then 'none' else 'access_code' end;
end $$;

create or replace function public.update_absence_form(org uuid, patch jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f public.absence_forms; k text;
  allowed text[] := array['slug', 'published', 'title', 'description', 'show_logo', 'header_image_path', 'primary_color',
    'background_color', 'reason_options', 'require_reason', 'allow_date_range', 'ask_contact_phone', 'questions',
    'confirmation_message', 'auto_approve', 'apply_to_classes'];
begin
  perform private.require_write(org, 'admin');
  perform private.ensure_absence_form(org);
  for k in select jsonb_object_keys(patch) loop
    if not k = any (allowed) then raise exception 'Unknown field %', k using errcode = '22023'; end if;
  end loop;
  if patch ? 'questions' then perform private.validate_questions(patch -> 'questions'); end if;
  update public.absence_forms set
    slug = coalesce(lower(patch ->> 'slug'), slug),
    published = coalesce((patch ->> 'published')::boolean, published),
    title = coalesce(patch ->> 'title', title),
    description = coalesce(patch ->> 'description', description),
    show_logo = coalesce((patch ->> 'show_logo')::boolean, show_logo),
    header_image_path = case when patch ? 'header_image_path' then nullif(patch ->> 'header_image_path', '') else header_image_path end,
    primary_color = coalesce(patch ->> 'primary_color', primary_color),
    background_color = coalesce(patch ->> 'background_color', background_color),
    reason_options = case when patch ? 'reason_options'
      then (select coalesce(array_agg(left(btrim(x), 60)) filter (where btrim(x) <> ''), '{}') from jsonb_array_elements_text(patch -> 'reason_options') x)
      else reason_options end,
    require_reason = coalesce((patch ->> 'require_reason')::boolean, require_reason),
    allow_date_range = coalesce((patch ->> 'allow_date_range')::boolean, allow_date_range),
    ask_contact_phone = coalesce((patch ->> 'ask_contact_phone')::boolean, ask_contact_phone),
    questions = coalesce(patch -> 'questions', questions),
    confirmation_message = coalesce(patch ->> 'confirmation_message', confirmation_message),
    auto_approve = coalesce((patch ->> 'auto_approve')::boolean, auto_approve),
    apply_to_classes = coalesce((patch ->> 'apply_to_classes')::boolean, apply_to_classes),
    updated_by = (select auth.uid())
  where organization_id = org returning * into f;
  perform private.log_audit(org, 'absence_form.updated', 'absence_form', org::text, jsonb_build_object('fields', (select jsonb_agg(k2) from jsonb_object_keys(patch) k2)));
  return to_jsonb(f);
exception when unique_violation then
  raise exception 'That link name is already taken' using errcode = '23505';
end $$;

create or replace function private.validate_questions(q jsonb)
returns void language plpgsql immutable set search_path = '' as $$
declare item jsonb;
begin
  for item in select * from jsonb_array_elements(q) loop
    if jsonb_typeof(item) <> 'object' or coalesce(item ->> 'id', '') !~ '^[a-z0-9_-]{1,40}$'
       or char_length(coalesce(item ->> 'label', '')) not between 1 and 200
       or coalesce(item ->> 'type', '') not in ('short_text', 'long_text', 'select', 'checkbox', 'date') then
      raise exception 'Invalid question definition' using errcode = '22023';
    end if;
    if item ->> 'type' = 'select' and (jsonb_typeof(item -> 'options') <> 'array' or jsonb_array_length(item -> 'options') = 0) then
      raise exception 'Dropdown questions need at least one option' using errcode = '22023';
    end if;
  end loop;
end $$;

create or replace function public.regenerate_absence_code(org uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare code text := private.new_access_code();
begin
  perform private.require_write(org, 'admin');
  perform private.ensure_absence_form(org);
  update public.absence_forms set access_code = code, updated_by = (select auth.uid()) where organization_id = org;
  perform private.log_audit(org, 'absence_form.code_regenerated', 'absence_form', org::text);
  return code;
end $$;

create or replace function public.review_absence(submission uuid, new_status public.absence_status, note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare sub public.absence_submissions; prev public.absence_status; applied int := 0;
begin
  select * into sub from public.absence_submissions where id = submission for update;
  if sub.id is null then raise exception 'Absence not found' using errcode = 'P0002'; end if;
  perform private.require_write(sub.organization_id);
  prev := sub.status;
  if prev = new_status and note is null then return to_jsonb(sub); end if;
  if new_status <> 'rejected' and exists (select 1 from public.absence_submissions x where x.organization_id = sub.organization_id
      and x.student_id = sub.student_id and x.start_date = sub.start_date and x.end_date = sub.end_date and x.status <> 'rejected' and x.id <> sub.id) then
    raise exception 'Another absence already covers these dates for this student' using errcode = '23505';
  end if;
  update public.absence_submissions set status = new_status, review_note = coalesce(note, review_note),
    reviewed_by = (select auth.uid()), reviewed_at = now() where id = submission returning * into sub;
  if prev = 'approved' and new_status <> 'approved' then applied := -private.revert_absence(sub.id); end if;
  if new_status = 'approved' and prev <> 'approved' then applied := private.apply_absence(sub); end if;
  perform private.log_audit(sub.organization_id, 'absence.' || new_status::text, 'absence_submission', sub.id::text,
    jsonb_build_object('from', prev, 'note', note));
  return to_jsonb(sub) || jsonb_build_object('records_changed', applied);
end $$;

-- Edit dates/reason/details. If approved, attendance is re-synced to the new dates.
create or replace function public.update_absence(submission uuid, new_start date, new_end date, new_reason text, new_details text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare sub public.absence_submissions;
begin
  select * into sub from public.absence_submissions where id = submission for update;
  if sub.id is null then raise exception 'Absence not found' using errcode = 'P0002'; end if;
  perform private.require_write(sub.organization_id);
  if sub.status = 'approved' then perform private.revert_absence(sub.id); end if;
  update public.absence_submissions set start_date = new_start, end_date = new_end,
    reason = nullif(btrim(new_reason), ''), details = nullif(btrim(new_details), '') where id = submission returning * into sub;
  if sub.status = 'approved' then perform private.apply_absence(sub); end if;
  perform private.log_audit(sub.organization_id, 'absence.edited', 'absence_submission', sub.id::text,
    jsonb_build_object('start_date', new_start, 'end_date', new_end));
  return to_jsonb(sub);
exception when unique_violation then
  raise exception 'Another absence already covers these dates for this student' using errcode = '23505';
end $$;

-- Staff can record an absence directly (phone call, email) — approved immediately.
create or replace function public.record_absence(org uuid, student uuid, from_date date, to_date date, reason text, details text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare sub public.absence_submissions; name text;
begin
  perform private.require_write(org);
  if not exists (select 1 from public.students where id = student and organization_id = org and deleted_at is null) then
    raise exception 'Student not found' using errcode = 'P0002';
  end if;
  select coalesce(nullif(full_name, ''), email) into name from public.user_profiles where id = (select auth.uid());
  insert into public.absence_submissions (organization_id, student_id, start_date, end_date, reason, details, submitter_name,
    submitter_relationship, status, source, reviewed_by, reviewed_at)
  values (org, student, from_date, to_date, nullif(btrim(reason), ''), nullif(btrim(details), ''), coalesce(name, 'Staff'),
    'Staff', 'approved', 'staff', (select auth.uid()), now())
  returning * into sub;
  perform private.apply_absence(sub);
  perform private.log_audit(org, 'absence.recorded', 'absence_submission', sub.id::text);
  return to_jsonb(sub);
exception when unique_violation then
  raise exception 'An absence for these dates is already recorded for this student' using errcode = '23505';
end $$;

create or replace function public.list_absences(org uuid, status_filter text default null, from_date date default null, to_date date default null,
  search text default null, class uuid default null, page_size int default 50, page int default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare q text := nullif(btrim(coalesce(search, '')), ''); result jsonb;
begin
  if not private.can_read(org) then raise exception 'Not authorized' using errcode = '42501'; end if;
  page_size := least(greatest(page_size, 1), 500);
  with a as (
    select a.*, st.first_name, st.last_name, st.preferred_name, st.student_code, st.grade, p.full_name as reviewer
    from public.absence_submissions a join public.students st on st.id = a.student_id
    left join public.user_profiles p on p.id = a.reviewed_by
    where a.organization_id = org
      and (status_filter is null or a.status::text = status_filter)
      and (from_date is null or a.end_date >= from_date)
      and (to_date is null or a.start_date <= to_date)
      and (class is null or exists (select 1 from public.class_enrollments e where e.student_id = a.student_id and e.class_id = class))
      and (q is null or st.first_name ilike '%' || q || '%' or st.last_name ilike '%' || q || '%' or st.preferred_name ilike '%' || q || '%'
           or st.student_code ilike q || '%' or a.submitter_name ilike '%' || q || '%' or a.reason ilike '%' || q || '%')
  )
  select jsonb_build_object(
    'total', (select count(*) from a),
    'counts', (select jsonb_object_agg(s, n) from (select status::text s, count(*) n from public.absence_submissions where organization_id = org group by status) c),
    'rows', coalesce((select jsonb_agg(x) from (
      select to_jsonb(a) - 'submitted_ip' - 'idempotency_key' || jsonb_build_object('student_name', coalesce(a.preferred_name, a.first_name) || ' ' || a.last_name) as x
      from a order by case when status_filter is null and a.status = 'pending' then 0 else 1 end, a.start_date desc, a.created_at desc
      limit page_size offset page * page_size) r), '[]'::jsonb)
  ) into result;
  return result;
end $$;

-- ---------------------------------------------------------------------
-- Public API (service role only, called by the Netlify function)
-- ---------------------------------------------------------------------
create or replace function public.absence_form_public(form_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('organization_id', f.organization_id, 'organization_name', o.name, 'logo_path', case when f.show_logo then o.logo_path end,
    'title', f.title, 'description', f.description, 'header_image_path', f.header_image_path, 'primary_color', f.primary_color,
    'background_color', f.background_color, 'reason_options', to_jsonb(f.reason_options), 'require_reason', f.require_reason,
    'allow_date_range', f.allow_date_range, 'ask_contact_phone', f.ask_contact_phone, 'questions', f.questions,
    'confirmation_message', f.confirmation_message, 'timezone', o.timezone)
  from public.absence_forms f join public.organizations o on o.id = f.organization_id
  where f.slug = lower(form_slug) and f.published and private.org_is_active(o.id)
$$;

create or replace function public.absence_check_code(form_slug text, code text)
returns uuid language sql stable security definer set search_path = '' as $$
  select f.organization_id from public.absence_forms f
  where f.slug = lower(form_slug) and f.published and private.org_is_active(f.organization_id)
    and f.access_code = upper(regexp_replace(coalesce(code, ''), '\s', '', 'g'))
$$;

-- Type-ahead for families who entered the code: minimal data only (first name, last initial, grade).
create or replace function public.absence_search_students(org uuid, q text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare term text := btrim(coalesce(q, ''));
begin
  if char_length(term) < 2 then return '[]'::jsonb; end if;
  term := replace(replace(replace(term, '\', ''), '%', ''), '_', '');
  return coalesce((select jsonb_agg(x) from (
    select jsonb_build_object('id', s.id, 'label', coalesce(s.preferred_name, s.first_name) || ' ' || left(s.last_name, 1) || '.',
      'grade', s.grade) as x
    from public.students s
    where s.organization_id = org and s.deleted_at is null and s.status = 'active'
      and (s.first_name ilike term || '%' or s.last_name ilike term || '%' or s.preferred_name ilike term || '%'
           or (s.first_name || ' ' || s.last_name) ilike term || '%' or s.student_code = term)
    order by s.first_name, s.last_name limit 8) r), '[]'::jsonb);
end $$;

create or replace function public.submit_absence(org uuid, payload jsonb, ip text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  f public.absence_forms;
  sub public.absence_submissions;
  st public.students;
  key uuid := nullif(payload ->> 'idempotency_key', '')::uuid;
  d1 date := (payload ->> 'start_date')::date;
  d2 date := coalesce(nullif(payload ->> 'end_date', '')::date, (payload ->> 'start_date')::date);
  tz text;
begin
  select * into f from public.absence_forms where organization_id = org and published;
  if f.organization_id is null or not private.org_is_active(org) then raise exception 'Form not available' using errcode = '42501'; end if;
  select * into st from public.students where id = (payload ->> 'student_id')::uuid and organization_id = org and deleted_at is null and status = 'active';
  if st.id is null then raise exception 'Student not found' using errcode = 'P0002'; end if;
  if not f.allow_date_range then d2 := d1; end if;
  select timezone into tz from public.organizations where id = org;
  if d1 < (now() at time zone tz)::date - 7 or d1 > (now() at time zone tz)::date + 180 then
    raise exception 'Choose a date within the next six months' using errcode = '22023';
  end if;
  if d2 < d1 or d2 - d1 > 30 then raise exception 'The date range can be at most 31 days' using errcode = '22023'; end if;
  if f.require_reason and nullif(btrim(payload ->> 'reason'), '') is null then raise exception 'A reason is required' using errcode = '22023'; end if;

  -- Same request replayed (double click, retry): return what was stored.
  if key is not null then
    select * into sub from public.absence_submissions where organization_id = org and idempotency_key = key;
    if sub.id is not null then return jsonb_build_object('id', sub.id, 'status', sub.status, 'duplicate', true); end if;
  end if;
  -- Same student and dates already reported: don't create a second absence.
  select * into sub from public.absence_submissions
   where organization_id = org and student_id = st.id and start_date = d1 and end_date = d2 and status <> 'rejected';
  if sub.id is not null then return jsonb_build_object('id', sub.id, 'status', sub.status, 'duplicate', true); end if;

  insert into public.absence_submissions (organization_id, student_id, start_date, end_date, reason, details, answers,
    submitter_name, submitter_email, submitter_phone, submitter_relationship, status, idempotency_key, submitted_ip)
  values (org, st.id, d1, d2, left(nullif(btrim(payload ->> 'reason'), ''), 200), left(nullif(btrim(payload ->> 'details'), ''), 2000),
    coalesce(payload -> 'answers', '[]'::jsonb), left(btrim(payload ->> 'submitter_name'), 120), left(nullif(btrim(payload ->> 'submitter_email'), ''), 254),
    left(private.normalize_phone(payload ->> 'submitter_phone'), 32), left(nullif(btrim(payload ->> 'submitter_relationship'), ''), 60),
    case when f.auto_approve then 'approved' else 'pending' end::public.absence_status, key, left(ip, 64))
  on conflict do nothing
  returning * into sub;
  if sub.id is null then
    select * into sub from public.absence_submissions
     where organization_id = org and student_id = st.id and start_date = d1 and end_date = d2 and status <> 'rejected';
    return jsonb_build_object('id', sub.id, 'status', sub.status, 'duplicate', true);
  end if;
  if sub.status = 'approved' then perform private.apply_absence(sub); end if;
  insert into public.audit_logs (organization_id, actor_id, action, entity, entity_id, details)
  values (org, null, 'absence.submitted', 'absence_submission', sub.id::text, jsonb_build_object('auto_approved', f.auto_approve));
  return jsonb_build_object('id', sub.id, 'status', sub.status, 'duplicate', false);
end $$;

-- ---------------------------------------------------------------------
-- Security
-- ---------------------------------------------------------------------
alter table public.absence_forms enable row level security;
alter table public.absence_submissions enable row level security;
alter table public.rate_limits enable row level security;

revoke all on public.absence_forms, public.absence_submissions, public.rate_limits from anon, authenticated;
-- Reads go through RPCs (so the access code stays admin-only); submissions are readable by members.
grant select on public.absence_submissions to authenticated;
create policy absence_submissions_select on public.absence_submissions for select to authenticated using (private.can_read(organization_id));

revoke execute on all functions in schema public from anon, public;
grant execute on function public.get_invite(text) to anon, authenticated;
grant execute on function public.get_absence_form(uuid), public.update_absence_form(uuid, jsonb), public.regenerate_absence_code(uuid),
  public.review_absence(uuid, public.absence_status, text), public.update_absence(uuid, date, date, text, text),
  public.record_absence(uuid, uuid, date, date, text, text),
  public.list_absences(uuid, text, date, date, text, uuid, int, int) to authenticated;
revoke execute on function public.absence_form_public(text), public.absence_check_code(text, text), public.absence_search_students(uuid, text),
  public.submit_absence(uuid, jsonb, text), public.rate_limit_hit(text, int, int) from authenticated;
grant execute on function public.absence_form_public(text), public.absence_check_code(text, text), public.absence_search_students(uuid, text),
  public.submit_absence(uuid, jsonb, text), public.rate_limit_hit(text, int, int) to service_role;
revoke execute on function private.apply_absence(public.absence_submissions), private.revert_absence(uuid),
  private.ensure_absence_form(uuid), private.new_access_code() from public;

-- Header images for absence forms (public bucket; org admins write under their org folder).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('form-assets', 'form-assets', true, 3145728, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;
create policy form_assets_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'form-assets' and private.storage_org_admin(name));
create policy form_assets_update on storage.objects for update to authenticated
  using (bucket_id = 'form-assets' and private.storage_org_admin(name)) with check (bucket_id = 'form-assets' and private.storage_org_admin(name));
create policy form_assets_delete on storage.objects for delete to authenticated
  using (bucket_id = 'form-assets' and private.storage_org_admin(name));
