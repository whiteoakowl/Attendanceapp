-- pgTAP tests for Phase 2: students, classes, check-in rules, history, isolation.
begin;
select plan(40);

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
end $$;
create or replace function pg_temp.as_postgres() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;

-- Check-ins are clamped to "now or earlier", so the fixed times below (09:00-13:04 local) must already
-- have happened today. Run the organization in a fixed-offset zone where it is currently 14:00-23:59.
create temp table tt as
  with h as (select extract(hour from now() at time zone 'UTC')::int as h),
       x as (select greatest(h - 23, -14) as x from h)
  select case when x < 0 then 'Etc/GMT-' || abs(x) else 'Etc/GMT+' || x end as tzname from x;
alter table tt add column ld date;
update tt set ld = (now() at time zone tzname)::date;
grant select on tt to authenticated, service_role;

-- Fixtures: two approved orgs (UTC to make late math predictable), one pending org.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, email_confirmed_at, created_at, updated_at) values
 ('10000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','t-a@x.test','{"registration":{"organization_name":"T Alpha","terms_accepted":true,"timezone":"UTC"}}', now(), now(), now()),
 ('10000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','t-b@x.test','{"registration":{"organization_name":"T Beta","terms_accepted":true,"timezone":"UTC"}}', now(), now(), now()),
 ('10000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','t-c@x.test','{"registration":{"organization_name":"T Pending","terms_accepted":true,"timezone":"UTC"}}', now(), now(), now());
update public.organizations set approval_status = 'approved', day_start_time = '09:00', late_after_minutes = 10, timezone = (select tzname from tt)
 where name in ('T Alpha', 'T Beta');

create temp table ids as select
  (select id from public.organizations where name = 'T Alpha') as a,
  (select id from public.organizations where name = 'T Beta') as b,
  (select id from public.organizations where name = 'T Pending') as p;
grant select on ids to authenticated;

select pg_temp.as_user('10000000-0000-0000-0000-0000000000a1');
insert into public.students (organization_id, student_code, first_name, last_name) values
  ((select a from ids), 'A100', 'Ava', 'Stone'),
  ((select a from ids), 'A101', 'Ben', 'Okafor');
insert into public.students (organization_id, first_name, last_name) values ((select a from ids), 'Cy', 'Auto');
select ok((select student_code ~ '^\d{6}$' from public.students where first_name = 'Cy'), 'student code generated when blank');
select is((select barcode_value from public.students where student_code = 'A100'), 'A100', 'barcode defaults to student code');
select throws_ok($$insert into public.students (organization_id, student_code, first_name, last_name) values ((select a from ids), 'a100', 'Dup', 'X')$$,
  '23505', null, 'student codes are unique per org (case-insensitive)');

insert into public.classes (organization_id, name, start_time, late_after_minutes) values ((select a from ids), 'Math', '13:00', 5);
insert into public.classes (organization_id, name) values ((select a from ids), 'Art');
insert into public.class_enrollments (organization_id, class_id, student_id)
  select (select a from ids), c.id, s.id from public.classes c, public.students s where c.name in ('Math','Art') and s.student_code = 'A100';

-- ---------- check-in rules (overall session; day starts 09:00 UTC, late after 10 min) ----------
create temp table r (k text, v jsonb);
grant all on r to authenticated;
insert into r values ('in1', public.check_in_out((select a from ids), 'A100', 'in', null, '00000000-0000-0000-0000-000000000001', ((select ld from tt) + time '09:05') at time zone (select tzname from tt), 'scanner'));
select is((select v->>'result' from r where k='in1'), 'checked_in', 'check-in succeeds');
select is((select v->>'status' from r where k='in1'), 'present', 'on-time check-in is present');
select is((select v->'student'->>'first_name' from r where k='in1'), 'Ava', 'result includes student name');
select is((select jsonb_array_length(v->'student'->'classes') from r where k='in1'), 2, 'result includes class names');

insert into r values ('in2', public.check_in_out((select a from ids), 'a100', 'in', null, '00000000-0000-0000-0000-000000000002', ((select ld from tt) + time '09:06') at time zone (select tzname from tt), 'id'));
select is((select v->>'result' from r where k='in2'), 'already_checked_in', 'duplicate check-in prevented');

insert into r values ('replay', public.check_in_out((select a from ids), 'A100', 'in', null, '00000000-0000-0000-0000-000000000001', now(), 'scanner'));
select is((select v->>'result' from r where k='replay'), 'checked_in', 'replayed event returns original result');
select is((select (v->>'replayed')::boolean from r where k='replay'), true, 'replay is flagged');

insert into r values ('late', public.check_in_out((select a from ids), 'A101', 'in', null, gen_random_uuid(), ((select ld from tt) + time '09:30') at time zone (select tzname from tt), 'id'));
select is((select v->>'status' from r where k='late'), 'late', 'check-in after threshold is late');

insert into r values ('out_no_in', public.check_in_out((select a from ids), (select student_code from public.students where first_name='Cy'), 'out', null, gen_random_uuid(), ((select ld from tt) + time '09:40') at time zone (select tzname from tt), 'id'));
select is((select v->>'result' from r where k='out_no_in'), 'not_checked_in', 'check-out without check-in is identified');

insert into r values ('out', public.check_in_out((select a from ids), 'A100', 'out', null, gen_random_uuid(), ((select ld from tt) + time '09:50') at time zone (select tzname from tt), 'id'));
select is((select v->>'result' from r where k='out'), 'checked_out', 'check-out succeeds');
insert into r values ('out2', public.check_in_out((select a from ids), 'A100', 'out', null, gen_random_uuid(), ((select ld from tt) + time '09:51') at time zone (select tzname from tt), 'id'));
select is((select v->>'result' from r where k='out2'), 'already_checked_out', 'duplicate check-out prevented');

insert into r values ('unknown', public.check_in_out((select a from ids), 'NOPE', 'in', null, gen_random_uuid(), now(), 'id'));
select is((select v->>'result' from r where k='unknown'), 'not_found', 'unknown ID reported');

-- ---------- class vs overall independence ----------
select is((select count(*)::int from public.attendance_records r join public.attendance_sessions s on s.id = r.session_id
           where s.class_id is not null), 0, 'overall check-in does not create class attendance');

insert into r values ('cls', public.check_in_out((select a from ids), 'A100', 'in', (select id from public.classes where name='Math'), gen_random_uuid(), ((select ld from tt) + time '13:04') at time zone (select tzname from tt), 'id'));
select is((select v->>'status' from r where k='cls'), 'present', 'class uses its own start time (13:00 + 5)');
insert into r values ('cls_late', public.check_in_out((select a from ids), 'A100', 'in', (select id from public.classes where name='Art'), gen_random_uuid(), ((select ld from tt) + time '09:15') at time zone (select tzname from tt), 'id'));
select is((select v->>'status' from r where k='cls_late'), 'late', 'class without start time inherits organization rules');
insert into r values ('not_enrolled', public.check_in_out((select a from ids), 'A101', 'in', (select id from public.classes where name='Math'), gen_random_uuid(), now(), 'id'));
select is((select v->>'result' from r where k='not_enrolled'), 'not_enrolled', 'non-enrolled student rejected for class');
select is((select count(*)::int from public.attendance_sessions where organization_id = (select a from ids) and class_id is null), 1,
  'exactly one overall session per day');
select is((select count(*)::int from public.attendance_records r join public.attendance_sessions s on s.id = r.session_id
           where s.class_id is null and r.student_id = (select id from public.students where student_code='A100')), 1,
  'one overall record per student even with multiple classes');

-- ---------- manual corrections + history ----------
select is(public.set_attendance((select id from public.attendance_sessions where class_id is null and organization_id = (select a from ids)),
  array[(select id from public.students where student_code='A101')], 'present', 'Bus was late', 'Excused late arrival', true), 1, 'manual correction applied');
select is((select new_status::text || '|' || old_status::text || '|' || reason from public.attendance_record_changes
           where student_id = (select id from public.students where student_code='A101') order by id desc limit 1),
  'present|late|Excused late arrival', 'correction captured with old status and reason');
select ok((select changed_by = '10000000-0000-0000-0000-0000000000a1' from public.attendance_record_changes order by id desc limit 1), 'change attributed to user');
select throws_ok($$update public.attendance_records set status = 'absent'$$, '42501', null, 'records cannot be edited directly');
select throws_ok($$delete from public.attendance_record_changes$$, '42501', null, 'history cannot be deleted');

-- ---------- grid + dashboard ----------
select is((select jsonb_array_length(public.attendance_grid((select a from ids), null, (select ld from tt) - 7, (select ld from tt)) -> 'students')), 3, 'overall grid lists all active students');
select is((select jsonb_array_length(public.attendance_grid((select a from ids), (select id from public.classes where name='Math'), (select ld from tt), (select ld from tt)) -> 'students')), 1, 'class grid lists enrolled students');
select is((public.dashboard_summary((select a from ids), (select ld from tt)) ->> 'present')::int, 2, 'dashboard present count (best status per student)');
select is((public.dashboard_summary((select a from ids), (select ld from tt)) ->> 'not_checked_in')::int, 1, 'dashboard not-checked-in count');

-- ---------- history ----------
select ok((public.attendance_history((select a from ids), (select ld from tt) - 1, (select ld from tt)) ->> 'total')::int >= 3, 'history lists record changes');
select is((public.attendance_history((select a from ids), (select ld from tt) - 1, (select ld from tt), null, false, 'A101', 'manual') -> 'rows' -> 0 ->> 'reason'),
  'Excused late arrival', 'history filters by student and source');

-- ---------- import ----------
select is((public.import_students((select a from ids), 'roster.csv',
  '[{"student_code":"A100","first_name":"Ava","last_name":"Changed"},{"student_code":"N1","first_name":"New","last_name":"Kid","classes":["Science","Math"]}]', 'skip') ->> 'created')::int, 1,
  'import creates new students and skips existing in skip mode');
select is((select last_name from public.students where student_code = 'A100'), 'Stone', 'skip mode does not overwrite');
select is((select count(*)::int from public.class_enrollments e join public.students s on s.id = e.student_id where s.student_code = 'N1'), 2,
  'import enrolls into existing and newly created classes');

-- ---------- isolation ----------
select pg_temp.as_user('10000000-0000-0000-0000-0000000000b1');
select is((select count(*)::int from public.students), 0, 'other organization sees no students');
select throws_ok($$select public.check_in_out((select a from ids), 'A100', 'in')$$, '42501', null, 'cannot check in at another organization');

select pg_temp.as_user('10000000-0000-0000-0000-0000000000c1');
select throws_ok($$insert into public.students (organization_id, first_name, last_name) values ((select p from ids), 'X', 'Y')$$,
  '42501', null, 'pending organization cannot add students');

select throws_ok($$select public.attendance_history((select a from ids), (select ld from tt), (select ld from tt))$$, '42501', null, 'cannot read another organization history');

select pg_temp.as_postgres();
set local role anon;
select throws_ok($$select public.check_in_out('00000000-0000-0000-0000-000000000000', 'A100', 'in')$$, '42501', null, 'anonymous users cannot call attendance functions');
reset role;
select * from finish();
rollback;
