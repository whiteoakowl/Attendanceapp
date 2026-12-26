-- pgTAP tests for Phase 5: kiosks, pairing, device tokens, kiosk scans.
begin;
select plan(23);

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
end $$;
create or replace function pg_temp.as_postgres() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;
create or replace function pg_temp.as_service() returns void language plpgsql as $$
begin perform set_config('role', 'service_role', true); perform set_config('request.jwt.claims', '{"role":"service_role"}', true); end $$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, email_confirmed_at, created_at, updated_at) values
 ('50000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','k-a@x.test','{"registration":{"organization_name":"Kiosk Alpha","terms_accepted":true,"timezone":"UTC"}}', now(), now(), now()),
 ('50000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','k-b@x.test','{"registration":{"organization_name":"Kiosk Beta","terms_accepted":true,"timezone":"UTC"}}', now(), now(), now()),
 ('50000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','k-v@x.test','{}', now(), now(), now());
update public.organizations set approval_status = 'approved' where name in ('Kiosk Alpha', 'Kiosk Beta');
create temp table ids as select
  (select id from public.organizations where name = 'Kiosk Alpha') as a,
  (select id from public.organizations where name = 'Kiosk Beta') as b;
create temp table t (k text primary key, v text);
grant select on ids to authenticated, service_role;
grant all on t to authenticated, service_role;
insert into public.organization_members (organization_id, user_id, role) values ((select a from ids), '50000000-0000-0000-0000-0000000000a2', 'viewer');

select pg_temp.as_user('50000000-0000-0000-0000-0000000000a1');
insert into public.students (organization_id, student_code, first_name, last_name, preferred_name) values
  ((select a from ids), 'K1', 'Margaret', 'Lopez', 'Maggie');
select lives_ok($$insert into public.kiosks (organization_id, name, mode) values ((select a from ids), 'Front desk', 'in')$$, 'admin creates a kiosk');
insert into t select 'kiosk', id::text from public.kiosks where name = 'Front desk';
select throws_ok($$select public.set_kiosk_pin((select v::uuid from t where k = 'kiosk'), '12')$$, '22023', null, 'short PIN rejected');
select lives_ok($$select public.set_kiosk_pin((select v::uuid from t where k = 'kiosk'), '2468')$$, 'admin sets exit PIN');
select is((select has_exit_pin from public.kiosks where name = 'Front desk'), true, 'has_exit_pin reflects PIN');
select throws_ok($$select exit_pin_hash from public.kiosks$$, '42501', null, 'PIN hash is not readable');
insert into t values ('token', public.pair_kiosk_device((select v::uuid from t where k = 'kiosk'), 'Lobby iPad'));
select ok((select v from t where k = 'token') ~ '^[0-9a-f]{64}$', 'pairing returns a 256-bit token');
select throws_ok($$select token_hash from public.kiosk_devices$$, '42501', null, 'token hash is not readable by members');
select pg_temp.as_postgres();
select is((select count(*) from public.kiosk_devices where token_hash = (select v from t where k = 'token')), 0::bigint, 'token is not stored in plain text');
select pg_temp.as_user('50000000-0000-0000-0000-0000000000a1');
select throws_ok($$select public.kiosk_scan((select v from t where k = 'token'), 'K1', 'in', gen_random_uuid())$$, '42501', null, 'signed-in users cannot call kiosk_scan');

select pg_temp.as_user('50000000-0000-0000-0000-0000000000a2');
select throws_ok($$insert into public.kiosks (organization_id, name) values ((select a from ids), 'V')$$, '42501', null, 'viewer cannot create kiosks');
select throws_ok($$select public.pair_kiosk_device((select v::uuid from t where k = 'kiosk'), 'X')$$, '42501', null, 'viewer cannot pair devices');
select pg_temp.as_user('50000000-0000-0000-0000-0000000000b1');
select throws_ok($$select public.create_kiosk_pairing((select v::uuid from t where k = 'kiosk'), 'X')$$, '42501', null, 'other org cannot create pairing codes');

select pg_temp.as_service();
select is(public.kiosk_device_config((select v from t where k = 'token')) ->> 'name', 'Front desk', 'device token loads kiosk config');
select is(public.kiosk_device_config('nope'), null, 'unknown token gets nothing');
insert into t values ('scan', public.kiosk_scan((select v from t where k = 'token'), 'k1', 'in', '50000000-0000-0000-0000-00000000e001')::text);
select is((select v::jsonb ->> 'result' from t where k = 'scan'), 'checked_in', 'kiosk scan checks in');
select is((select v::jsonb ->> 'name' from t where k = 'scan'), 'Maggie L.', 'kiosk shows preferred name and last initial');
select ok(not ((select v::jsonb from t where k = 'scan') ?| array['student', 'student_id', 'record_id', 'session_id']), 'kiosk scan returns no ids or student record');
select is((public.kiosk_scan((select v from t where k = 'token'), 'K1', 'in', '50000000-0000-0000-0000-00000000e001') ->> 'replayed')::boolean, true, 'replay is idempotent');
select throws_ok($$select public.kiosk_scan((select v from t where k = 'token'), 'K1', 'out', gen_random_uuid())$$, '22023', null, 'check-in-only kiosk refuses check-out');
select is((select check_in_source || ':' || (kiosk_id = (select v::uuid from t where k = 'kiosk'))::text from public.attendance_records r
           join public.students s on s.id = r.student_id where s.student_code = 'K1'), 'kiosk:true', 'record source and kiosk id stored');
select is(public.kiosk_check_pin((select v from t where k = 'token'), '1111') or not public.kiosk_check_pin((select v from t where k = 'token'), '2468'), false, 'PIN check accepts only the right PIN');

select pg_temp.as_user('50000000-0000-0000-0000-0000000000a1');
insert into t values ('code', public.create_kiosk_pairing((select v::uuid from t where k = 'kiosk'), 'Gym tablet') ->> 'code');
select pg_temp.as_service();
select ok(public.kiosk_claim_pairing(lower((select v from t where k = 'code'))) ~ '^[0-9a-f]{64}$'
          and public.kiosk_claim_pairing((select v from t where k = 'code')) is null, 'pairing code works once');
select public.kiosk_unpair((select v from t where k = 'token'));
select is(public.kiosk_scan((select v from t where k = 'token'), 'K1', 'in', gen_random_uuid()) ->> 'result', 'unpaired', 'unpaired device cannot scan');

select * from finish();
rollback;
