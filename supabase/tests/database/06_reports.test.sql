-- pgTAP tests for Phase 6: report() data matches the attendance tables and respects tenancy.
begin;
select plan(17);

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
end $$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, email_confirmed_at, created_at, updated_at) values
 ('60000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','r-a@x.test','{"registration":{"organization_name":"Rep Alpha","terms_accepted":true,"timezone":"UTC"}}', now(), now(), now()),
 ('60000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','r-b@x.test','{"registration":{"organization_name":"Rep Beta","terms_accepted":true,"timezone":"UTC"}}', now(), now(), now()),
 ('60000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','r-v@x.test','{}', now(), now(), now());
update public.organizations set approval_status = 'approved' where name in ('Rep Alpha', 'Rep Beta');
create temp table ids as select
  (select id from public.organizations where name = 'Rep Alpha') as a,
  (select id from public.organizations where name = 'Rep Beta') as b;
grant select on ids to authenticated;
insert into public.organization_members (organization_id, user_id, role) values ((select a from ids), '60000000-0000-0000-0000-0000000000a2', 'viewer');

select pg_temp.as_user('60000000-0000-0000-0000-0000000000a1');
insert into public.students (organization_id, student_code, first_name, last_name, status) values
  ((select a from ids), 'R1', 'Ana', 'Adams', 'active'), ((select a from ids), 'R2', 'Ben', 'Brown', 'active'),
  ((select a from ids), 'R3', 'Cy', 'Cole', 'inactive');
insert into public.classes (organization_id, name) values ((select a from ids), 'Robotics');
insert into public.class_enrollments (organization_id, class_id, student_id)
  select (select a from ids), c.id, s.id from public.classes c, public.students s where c.name = 'Robotics' and s.student_code = 'R1';
select public.check_in_out((select a from ids), 'R1', 'in', null, '60000000-0000-0000-0000-00000000e001', now(), 'id');
select public.check_in_out((select a from ids), 'R1', 'out', null, '60000000-0000-0000-0000-00000000e002', now(), 'id');
select public.check_in_out((select a from ids), 'NOPE', 'in', null, '60000000-0000-0000-0000-00000000e003', now(), 'id');
create temp table cls as select id from public.classes where name = 'Robotics';
grant select on cls to authenticated;
create temp table today as select (now() at time zone 'UTC')::date as d;
grant select on today to authenticated;

select pg_temp.as_user('60000000-0000-0000-0000-0000000000a2');
select is(jsonb_array_length(public.report((select a from ids), 'roster', '{}') -> 'rows'), 2, 'roster: active members by default');
select is(jsonb_array_length(public.report((select a from ids), 'roster', '{"status":"all"}') -> 'rows'), 3, 'roster: all members');
select is(public.report((select a from ids), 'roster', jsonb_build_object('class_id', (select id from public.classes where name = 'Robotics'))) -> 'rows' -> 0 ->> 'student_code', 'R1', 'class roster lists enrolled members');
select is(public.report((select a from ids), 'roster', jsonb_build_object('class_id', (select id from public.classes where name = 'Robotics'))) -> 'meta' -> 'class' ->> 'name', 'Robotics', 'class roster carries class details');

create temp table daily as select public.report((select a from ids), 'daily', jsonb_build_object('date', (select d from today))) as r;
select is(jsonb_array_length((select r from daily) -> 'rows'), 2, 'daily: one row per expected member');
select is((select x ->> 'status' from daily, jsonb_array_elements(r -> 'rows') x where x ->> 'student_code' = 'R1') in ('present', 'late'), true, 'daily: recorded status');
select is((select x ->> 'status' from daily, jsonb_array_elements(r -> 'rows') x where x ->> 'student_code' = 'R2'), 'not_checked_in', 'daily: missing record is not checked in');
select is(jsonb_array_length(public.report((select a from ids), 'daily', jsonb_build_object('date', (select d from today), 'statuses', '["present","late"]'::jsonb)) -> 'rows'), 1, 'daily: status filter');

create temp table monthly as select public.report((select a from ids), 'monthly', jsonb_build_object('month', to_char((select d from today), 'YYYY-MM'))) as r;
select is((select (x ->> 'present')::int + (x ->> 'late')::int from monthly, jsonb_array_elements(r -> 'rows') x where x ->> 'student_code' = 'R1'), 1, 'monthly: totals per member');
select is((select x -> 'days' ->> (select d from today)::text from monthly, jsonb_array_elements(r -> 'rows') x where x ->> 'student_code' = 'R2'), 'not_checked_in', 'monthly: day cells');

select is(jsonb_array_length(public.report((select a from ids), 'history', jsonb_build_object('from', (select d from today), 'to', (select d from today))) -> 'rows'),
  (select count(*)::int from public.attendance_records where organization_id = (select a from ids)), 'history: matches attendance_records row for row');
select is(jsonb_array_length(public.report((select a from ids), 'student', jsonb_build_object('student_id', (select id from public.students where student_code = 'R1'),
  'from', (select d from today), 'to', (select d from today))) -> 'rows'), 1, 'student report: one row per session');
select is(jsonb_array_length(public.report((select a from ids), 'events', jsonb_build_object('direction', 'in', 'from', (select d from today), 'to', (select d from today))) -> 'rows'), 2, 'check-in log includes unknown scans');
select is(jsonb_array_length(public.report((select a from ids), 'events', jsonb_build_object('direction', 'out', 'from', (select d from today), 'to', (select d from today))) -> 'rows'), 1, 'check-out log');
select throws_ok($$select public.report((select a from ids), 'history', '{"from":"2026-01-01","to":"2028-01-01"}')$$, '22023', null, 'ranges over a year are refused');

select pg_temp.as_user('60000000-0000-0000-0000-0000000000b1');
select throws_ok($$select public.report((select a from ids), 'roster', '{}')$$, '42501', null, 'other organizations cannot read reports');
select throws_ok($$select public.report((select b from ids), 'roster', jsonb_build_object('class_id', (select id from cls)))$$, '22023', null, 'cannot reference another organization''s class');

select * from finish();
rollback;
