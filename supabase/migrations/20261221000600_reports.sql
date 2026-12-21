-- =====================================================================
-- Phase 6: report data
-- =====================================================================
-- One read-only entry point for the report center. The same rows feed the on-screen preview, print,
-- CSV, XLSX and PDF, so every export matches the database exactly. Times are returned as timestamptz
-- and formatted in the organization's time zone by the client.
--
--   report(org, kind, params) → { rows: [...], truncated: bool, meta: {...} }
--
-- kinds and params (all dates are YYYY-MM-DD):
--   roster      class_id?, status ('active'|'inactive'|'all')
--   daily       date, class_id? (null = overall group), statuses?[]
--   monthly     month (YYYY-MM), class_id?
--   history     from, to, class_id? | overall_only?, student_id?, statuses?[]
--   student     student_id, from, to
--   absences    from, to, statuses?[] (pending/approved/rejected), student_id?
--   (any kind)  export: 'csv'|'xlsx'|'pdf'|'print' — marks a download/print, which is written to the audit log
--   events      direction ('in'|'out'), from, to, class_id? | overall_only?, student_id?, problems_only?

create or replace function public.report(org uuid, kind text, params jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  max_rows constant int := 20000;
  tz text;
  cls uuid := nullif(params ->> 'class_id', '')::uuid;
  overall_only boolean := coalesce((params ->> 'overall_only')::boolean, false);
  stu uuid := nullif(params ->> 'student_id', '')::uuid;
  d_from date := nullif(params ->> 'from', '')::date;
  d_to date := nullif(params ->> 'to', '')::date;
  statuses text[] := case when jsonb_typeof(params -> 'statuses') = 'array' and jsonb_array_length(params -> 'statuses') > 0
                          then array(select jsonb_array_elements_text(params -> 'statuses')) end;
  rows jsonb;
  meta jsonb := '{}'::jsonb;
  n int;
  day date;
  m_start date;
  m_end date;
begin
  if not private.can_read(org) then raise exception 'Not authorized' using errcode = '42501'; end if;
  select timezone into tz from public.organizations where id = org;
  if cls is not null and not exists (select 1 from public.classes where id = cls and organization_id = org) then
    raise exception 'Class not found' using errcode = '22023';
  end if;
  if stu is not null and not exists (select 1 from public.students where id = stu and organization_id = org) then
    raise exception 'Student not found' using errcode = '22023';
  end if;
  if kind in ('history', 'student', 'absences', 'events') then
    if d_from is null or d_to is null then raise exception 'Choose a date range' using errcode = '22023'; end if;
    if d_to < d_from then raise exception 'The end date is before the start date' using errcode = '22023'; end if;
    if d_to - d_from > 366 then raise exception 'Choose a range of at most one year' using errcode = '22023'; end if;
  end if;

  if kind = 'roster' then
    select jsonb_agg(x order by x.last_name, x.first_name) into rows from (
      select st.student_code, st.last_name, st.first_name, st.preferred_name, st.grade, st.status, st.email,
             st.guardian_name, st.guardian_phone, st.guardian_email,
             (select string_agg(c.name, ', ' order by c.name) from public.class_enrollments e
                join public.classes c on c.id = e.class_id and c.archived_at is null where e.student_id = st.id) as classes
        from public.students st
       where st.organization_id = org and st.deleted_at is null
         and (coalesce(params ->> 'status', 'active') = 'all' or st.status::text = coalesce(params ->> 'status', 'active'))
         and (cls is null or exists (select 1 from public.class_enrollments e where e.class_id = cls and e.student_id = st.id))
       limit max_rows + 1) x;
    if cls is not null then
      select jsonb_build_object('class', jsonb_build_object('name', c.name, 'teacher', c.teacher, 'location', c.location,
        'meeting_days', c.meeting_days, 'start_time', c.start_time, 'end_time', c.end_time)) into meta from public.classes c where c.id = cls;
    end if;

  elsif kind = 'daily' then
    day := coalesce(nullif(params ->> 'date', '')::date, (now() at time zone tz)::date);
    with s as (
      select id from public.attendance_sessions where organization_id = org and session_date = day and class_id is not distinct from cls
    ), roster as (
      -- Everyone expected (active, enrolled for a class) plus anyone who has a record that day.
      select st.id from public.students st
       where st.organization_id = org and st.deleted_at is null and st.status = 'active'
         and (cls is null or exists (select 1 from public.class_enrollments e where e.class_id = cls and e.student_id = st.id))
      union
      select r.student_id from public.attendance_records r join s on s.id = r.session_id
    )
    select jsonb_agg(x order by x.last_name, x.first_name) into rows from (
      select st.student_code, st.last_name, st.first_name, st.preferred_name, st.grade,
             coalesce(r.status::text, 'not_checked_in') as status, r.check_in_at, r.check_out_at,
             r.check_in_source, r.check_out_source, r.note, (r.absence_id is not null) as from_absence_form
        from roster
        join public.students st on st.id = roster.id
        left join lateral (select r.* from public.attendance_records r join s on s.id = r.session_id where r.student_id = st.id limit 1) r on true
       where statuses is null or coalesce(r.status::text, 'not_checked_in') = any(statuses)
       limit max_rows + 1) x;
    meta := jsonb_build_object('date', day, 'session_exists', exists (
      select 1 from public.attendance_sessions where organization_id = org and session_date = day and class_id is not distinct from cls));

  elsif kind = 'monthly' then
    m_start := to_date(coalesce(nullif(params ->> 'month', ''), to_char(now() at time zone tz, 'YYYY-MM')) || '-01', 'YYYY-MM-DD');
    m_end := (m_start + interval '1 month - 1 day')::date;
    with sess as (
      select id, session_date from public.attendance_sessions
       where organization_id = org and class_id is not distinct from cls and session_date between m_start and m_end
    ), roster as (
      select st.id from public.students st
       where st.organization_id = org and st.deleted_at is null and st.status = 'active'
         and (cls is null or exists (select 1 from public.class_enrollments e where e.class_id = cls and e.student_id = st.id))
      union
      select r.student_id from public.attendance_records r join sess on sess.id = r.session_id
    ), cells as (
      select roster.id as student_id, sess.session_date, coalesce(r.status::text, 'not_checked_in') as status
        from roster cross join sess
        left join public.attendance_records r on r.session_id = sess.id and r.student_id = roster.id
    )
    , agg as (
      select student_id, jsonb_object_agg(session_date, status) as days,
             count(*) filter (where status = 'present') as present, count(*) filter (where status = 'late') as late,
             count(*) filter (where status = 'absent') as absent, count(*) filter (where status = 'not_checked_in') as not_checked_in
        from cells group by student_id
    )
    select jsonb_agg(x order by x.last_name, x.first_name) into rows from (
      select st.student_code, st.last_name, st.first_name, st.preferred_name, st.grade, coalesce(agg.days, '{}'::jsonb) as days,
             coalesce(agg.present, 0) as present, coalesce(agg.late, 0) as late, coalesce(agg.absent, 0) as absent,
             coalesce(agg.not_checked_in, 0) as not_checked_in
        from roster join public.students st on st.id = roster.id
        left join agg on agg.student_id = st.id
       limit max_rows + 1) x;
    meta := jsonb_build_object('month_start', m_start, 'month_end', m_end,
      'session_dates', coalesce((select jsonb_agg(session_date order by session_date) from public.attendance_sessions
        where organization_id = org and class_id is not distinct from cls and session_date between m_start and m_end), '[]'::jsonb));

  elsif kind = 'history' then
    select jsonb_agg(x order by x.session_date desc, x.class_name nulls first, x.last_name, x.first_name) into rows from (
      select s.session_date, c.name as class_name, st.student_code, st.last_name, st.first_name, st.preferred_name, st.grade,
             r.status, r.check_in_at, r.check_out_at, r.check_in_source, r.check_out_source, r.note,
             (r.absence_id is not null) as from_absence_form
        from public.attendance_records r
        join public.attendance_sessions s on s.id = r.session_id
        join public.students st on st.id = r.student_id
        left join public.classes c on c.id = s.class_id
       where r.organization_id = org and s.session_date between d_from and d_to
         and (cls is null or s.class_id = cls) and (not overall_only or s.class_id is null)
         and (stu is null or r.student_id = stu)
         and (statuses is null or r.status::text = any(statuses))
       order by s.session_date desc
       limit max_rows + 1) x;

  elsif kind = 'student' then
    if stu is null then raise exception 'Choose a student' using errcode = '22023'; end if;
    -- Every session the student was expected at (overall group + classes they are enrolled in) or has a record for.
    select jsonb_agg(x order by x.session_date desc, x.class_name nulls first) into rows from (
      select s.session_date, c.name as class_name, coalesce(r.status::text, 'not_checked_in') as status,
             r.check_in_at, r.check_out_at, r.check_in_source, r.check_out_source, r.note, (r.absence_id is not null) as from_absence_form
        from public.attendance_sessions s
        left join public.classes c on c.id = s.class_id
        left join public.attendance_records r on r.session_id = s.id and r.student_id = stu
       where s.organization_id = org and s.session_date between d_from and d_to
         and (r.id is not null or s.class_id is null
              or exists (select 1 from public.class_enrollments e where e.class_id = s.class_id and e.student_id = stu))
         and (statuses is null or coalesce(r.status::text, 'not_checked_in') = any(statuses))
       limit max_rows + 1) x;
    select jsonb_build_object('student', jsonb_build_object('student_code', st.student_code, 'first_name', st.first_name,
      'last_name', st.last_name, 'preferred_name', st.preferred_name, 'grade', st.grade, 'status', st.status,
      'classes', (select coalesce(jsonb_agg(c.name order by c.name), '[]'::jsonb) from public.class_enrollments e
                  join public.classes c on c.id = e.class_id and c.archived_at is null where e.student_id = st.id)))
      into meta from public.students st where st.id = stu;

  elsif kind = 'absences' then
    select jsonb_agg(x order by x.start_date desc, x.created_at desc) into rows from (
      select a.created_at, a.start_date, a.end_date, st.student_code, st.last_name, st.first_name, st.preferred_name, st.grade,
             a.status, a.reason, a.details, a.submitter_name, a.submitter_relationship, a.submitter_email, a.submitter_phone,
             a.source, a.review_note, a.reviewed_at, p.full_name as reviewed_by
        from public.absence_submissions a
        join public.students st on st.id = a.student_id
        left join public.user_profiles p on p.id = a.reviewed_by
       where a.organization_id = org and a.start_date <= d_to and a.end_date >= d_from
         and (stu is null or a.student_id = stu)
         and (statuses is null or a.status::text = any(statuses))
       order by a.start_date desc
       limit max_rows + 1) x;

  elsif kind = 'events' then
    if coalesce(params ->> 'direction', '') not in ('in', 'out') then raise exception 'Invalid direction' using errcode = '22023'; end if;
    select jsonb_agg(x order by x.occurred_at desc) into rows from (
      select e.occurred_at, e.direction, e.result ->> 'result' as result, e.result ->> 'message' as message, e.scanned_code,
             st.student_code, st.last_name, st.first_name, st.preferred_name, c.name as class_name,
             e.source, coalesce(p.full_name, k.name) as recorded_by
        from public.check_in_events e
        left join public.students st on st.id = e.student_id
        left join public.attendance_sessions s on s.id = e.session_id
        left join public.classes c on c.id = s.class_id
        left join public.user_profiles p on p.id = e.actor_user_id
        left join public.kiosks k on k.id = e.kiosk_id
       where e.organization_id = org and e.direction = params ->> 'direction'
         and e.occurred_at >= (d_from::timestamp at time zone tz) and e.occurred_at < ((d_to + 1)::timestamp at time zone tz)
         and (cls is null or s.class_id = cls) and (not overall_only or (s.id is not null and s.class_id is null))
         and (stu is null or e.student_id = stu)
         and (not coalesce((params ->> 'problems_only')::boolean, false)
              or e.result ->> 'result' not in ('checked_in', 'checked_out'))
       order by e.occurred_at desc
       limit max_rows + 1) x;

  else
    raise exception 'Unknown report' using errcode = '22023';
  end if;

  rows := coalesce(rows, '[]'::jsonb);
  n := jsonb_array_length(rows);
  if n > max_rows then rows := rows - max_rows; end if;
  -- Downloads and prints are audited; on-screen previews are not.
  if params ? 'export' then
    perform private.log_audit(org, 'report.exported', 'report', kind,
      jsonb_build_object('format', params ->> 'export', 'params', params - 'export', 'rows', least(n, max_rows)));
  end if;
  return jsonb_build_object('rows', rows, 'truncated', n > max_rows, 'max_rows', max_rows, 'meta', meta, 'timezone', tz,
                            'generated_at', now());
end $$;

revoke execute on function public.report(uuid, text, jsonb) from anon, public;
grant execute on function public.report(uuid, text, jsonb) to authenticated;
