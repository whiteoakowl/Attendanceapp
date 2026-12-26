-- pgTAP tests for Phase 3: absence form settings, access code, public submission, dedupe, attendance integration.
begin;
select plan(28);

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
end $$;
create or replace function pg_temp.as_service() returns void language plpgsql as $$
begin perform set_config('role', 'service_role', true); perform set_config('request.jwt.claims', '{"role":"service_role"}', true); end $$;
create or replace function pg_temp.as_postgres() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, email_confirmed_at, created_at, updated_at) values
 ('30000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','abs-a@x.test','{"registration":{"organization_name":"Abs Alpha","terms_accepted":true,"timezone":"UTC"}}', now(), now(), now()),
 ('30000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','abs-b@x.test','{"registration":{"organization_name":"Abs Beta","terms_accepted":true,"timezone":"UTC"}}', now(), now(), now()),
 ('30000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','abs-v@x.test','{}', now(), now(), now());
update public.organizations set approval_status = 'approved' where name in ('Abs Alpha', 'Abs Beta');
create temp table ids as select
  (select id from public.organizations where name = 'Abs Alpha') as a,
  (select id from public.organizations where name = 'Abs Beta') as b;
grant select on ids to authenticated, service_role;
insert into public.organization_members (organization_id, user_id, role) values ((select a from ids), '30000000-0000-0000-0000-0000000000a2', 'viewer');

select pg_temp.as_user('30000000-0000-0000-0000-0000000000a1');
insert into public.students (organization_id, student_code, first_name, last_name) values
  ((select a from ids), 'S1', 'Maya', 'Lopez'), ((select a from ids), 'S2', 'Theo', 'Grant');
insert into public.classes (organization_id, name, meeting_days) values ((select a from ids), 'Band', '{}'),
  ((select a from ids), 'Chess', array[((extract(dow from current_date)::int + 1) % 7)::smallint]);
insert into public.class_enrollments (organization_id, class_id, student_id)
  select (select a from ids), c.id, s.id from public.classes c, public.students s where c.name in ('Band', 'Chess') and s.student_code = 'S1';

-- ---------- form settings ----------
select ok((public.get_absence_form((select a from ids)) ->> 'access_code') ~ '^[A-Z2-9]{6}$', 'form created on first read with a 6-char access code');
select is((public.get_absence_form((select a from ids)) ->> 'published')::boolean, false, 'form starts unpublished');
select lives_ok($$select public.update_absence_form((select a from ids), '{"published":true,"title":"Absence line","questions":[{"id":"q1","label":"Bus route?","type":"short_text","required":false}]}')$$, 'admin updates and publishes form');
select throws_ok($$select public.update_absence_form((select a from ids), '{"questions":[{"id":"q1","label":"","type":"weird"}]}')$$, '22023', null, 'invalid question rejected');
select throws_ok($$select public.update_absence_form((select a from ids), '{"access_code":"ABC"}')$$, '22023', null, 'access code cannot be set through update');
create temp table codes as select public.regenerate_absence_code((select a from ids)) as c;
grant select on codes to service_role, authenticated;
select is((select c from codes), (public.get_absence_form((select a from ids)) ->> 'access_code'), 'regenerated code is stored');

select pg_temp.as_user('30000000-0000-0000-0000-0000000000a2');
select ok(not (public.get_absence_form((select a from ids)) ? 'access_code'), 'viewer cannot see access code');
select throws_ok($$select public.update_absence_form((select a from ids), '{"title":"x"}')$$, '42501', null, 'viewer cannot edit form');
select throws_ok($$select public.absence_form_public('x')$$, '42501', null, 'authenticated users cannot call public service functions');

select pg_temp.as_postgres();
set local role anon;
select throws_ok($$select public.submit_absence('00000000-0000-0000-0000-000000000000', '{}')$$, '42501', null, 'anon cannot submit directly');
reset role;

-- ---------- public flow (service role, as the Netlify function) ----------
select pg_temp.as_service();
create temp table slugs as select slug from public.absence_forms where organization_id = (select a from ids);
select is((public.absence_form_public((select slug from slugs)) ->> 'title'), 'Absence line', 'published form is public by slug');
select ok(not (public.absence_form_public((select slug from slugs)) ? 'access_code'), 'public form config does not leak access code');
select is(public.absence_check_code((select slug from slugs), 'WRONG1'), null, 'wrong code rejected');
select is(public.absence_check_code((select slug from slugs), lower((select c from codes))), (select a from ids), 'right code (case-insensitive) unlocks');
select is(jsonb_array_length(public.absence_search_students((select a from ids), 'M')), 0, 'search requires 2+ characters');
select is(public.absence_search_students((select a from ids), 'ma') -> 0 ->> 'label', 'Maya L.', 'search returns first name + last initial only');
select ok(not ((public.absence_search_students((select a from ids), 'ma') -> 0) ? 'student_code'), 'search does not expose student IDs');
select ok(public.rate_limit_hit('t:1', 2, 60) and public.rate_limit_hit('t:1', 2, 60) and not public.rate_limit_hit('t:1', 2, 60), 'rate limiter blocks after max hits');

create temp table subs (k text, v jsonb);
grant all on subs to authenticated, service_role;
insert into subs select 's1', public.submit_absence((select a from ids), jsonb_build_object(
  'student_id', (select id from public.students where student_code = 'S1'), 'start_date', current_date, 'reason', 'Illness',
  'submitter_name', 'Ana Lopez', 'idempotency_key', '00000000-0000-0000-0000-00000000aaaa'));
select is((select v ->> 'status' from subs where k = 's1'), 'approved', 'auto-approved submission');
select is((select count(*)::int from public.attendance_records r join public.attendance_sessions s on s.id = r.session_id
  where r.student_id = (select id from public.students where student_code = 'S1') and s.session_date = current_date and r.status = 'absent'), 2,
  'absent in overall + class meeting every day, not in class meeting another weekday');
insert into subs select 's1b', public.submit_absence((select a from ids), jsonb_build_object(
  'student_id', (select id from public.students where student_code = 'S1'), 'start_date', current_date, 'reason', 'Illness', 'submitter_name', 'Ana Lopez'));
select ok((select (v ->> 'duplicate')::boolean and v ->> 'id' = (select v ->> 'id' from subs where k = 's1') from subs where k = 's1b'), 'resubmission returns existing absence');
select is((select count(*)::int from public.absence_submissions where organization_id = (select a from ids)), 1, 'no duplicate absence created');

-- Student already checked in → absence does not overwrite
select pg_temp.as_postgres();
select public.check_in_out((select a from ids), 'S2', 'in') from (select set_config('request.jwt.claims', '{"sub":"30000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true)) x;
select pg_temp.as_service();
insert into subs select 's2', public.submit_absence((select a from ids), jsonb_build_object(
  'student_id', (select id from public.students where student_code = 'S2'), 'start_date', current_date, 'reason', 'Illness', 'submitter_name', 'Pat Grant'));
select is((select r.status::text from public.attendance_records r join public.attendance_sessions s on s.id = r.session_id
  where r.student_id = (select id from public.students where student_code = 'S2') and s.class_id is null and s.session_date = current_date) in ('present', 'late'), true,
  'absence does not overwrite a student who already checked in');
select throws_ok($$select public.submit_absence((select b from ids), jsonb_build_object('student_id', (select id from public.students where student_code = 'S1'), 'start_date', current_date, 'reason', 'x', 'submitter_name', 'x'))$$,
  '42501', null, 'cannot submit for unpublished form / other organization');

-- ---------- review ----------
select pg_temp.as_user('30000000-0000-0000-0000-0000000000a1');
select is((public.review_absence((select (v ->> 'id')::uuid from subs where k = 's1'), 'rejected', 'Duplicate call') ->> 'records_changed')::int, -2, 'rejecting reverts both absences');
select is((select count(*)::int from public.attendance_records r where r.absence_id is not null), 0, 'absence links cleared');
select is((public.list_absences((select a from ids)) ->> 'total')::int, 2, 'list shows submissions');

select pg_temp.as_user('30000000-0000-0000-0000-0000000000b1');
select is((public.list_absences((select b from ids)) ->> 'total')::int, 0, 'other org sees none');

select pg_temp.as_postgres();
select * from finish();
rollback;
