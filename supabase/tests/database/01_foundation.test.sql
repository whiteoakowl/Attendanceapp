-- pgTAP tests for Phase 1: registration, approval, invites, RLS isolation.
-- Run with:  npx supabase test db
begin;
select plan(31);

-- ---------- helpers ----------
create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
end $$;
create or replace function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
end $$;
create or replace function pg_temp.as_postgres() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- ---------- fixtures ----------
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values
 ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'alice@a.test',
  '{"full_name":"Alice A","registration":{"organization_name":"Alpha Academy","organization_type":"school","admin_name":"Alice A","contact_phone":"(555) 201-0001","sms_opt_in":true,"timezone":"America/Chicago","terms_accepted":true,"terms_version":"2026-12"}}', now(), now()),
 ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bob@b.test',
  '{"full_name":"Bob B","registration":{"organization_name":"Beta Club","terms_accepted":true,"terms_version":"2026-12"}}', now(), now()),
 ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'carol@a.test',
  '{"full_name":"Carol Staff"}', now(), now()),
 ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ops@platform.test',
  '{"full_name":"Platform Ops"}', now(), now());

select is((select count(*)::int from public.user_profiles where id = '00000000-0000-0000-0000-0000000000a1'), 1,
  'signup creates a profile');
select is((select count(*)::int from public.organizations where created_by in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1')), 0,
  'no organization is created before email verification');

update auth.users set email_confirmed_at = now() where id in
 ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1',
  '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1');

select is((select count(*)::int from public.organizations where created_by in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1')), 2, 'verification creates organizations from registration data');
select is((select approval_status::text from public.organizations where name = 'Alpha Academy'), 'pending',
  'new organization is pending approval');
select is((select contact_phone from public.organizations where name = 'Alpha Academy'), '+15552010001',
  'phone is normalized to E.164');
select is((select timezone from public.organizations where name = 'Alpha Academy'), 'America/Chicago', 'timezone saved');
select is((select role::text from public.organization_members m join public.organizations o on o.id = m.organization_id
           where o.name = 'Alpha Academy'), 'owner', 'registrant becomes owner');
select is((select count(*)::int from public.membership_requests where requested_by in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1')), 2, 'membership request recorded');
select ok((select terms_accepted_at is not null from public.user_profiles where id = '00000000-0000-0000-0000-0000000000a1'),
  'terms acceptance stored');

insert into public.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000d1');

-- ---------- isolation ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select is((select count(*)::int from public.organizations), 1, 'Bob sees only his own organization');
select is((select count(*)::int from public.organizations where name = 'Alpha Academy'), 0, 'Bob cannot see Alpha');
select is((select count(*)::int from public.user_profiles where email = 'alice@a.test'), 0, 'Bob cannot see Alice''s profile');
select is((select count(*)::int from public.membership_requests), 1, 'Bob sees only his own membership request');

select pg_temp.as_anon();
select throws_ok('select count(*) from public.organizations', '42501', null, 'anon has no access to organizations');

-- ---------- approval workflow ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$update public.organizations set approval_status = 'approved' where name = 'Alpha Academy'$$,
  '42501', null, 'org owner cannot self-approve');
select throws_ok($$select public.admin_set_organization_status((select id from public.organizations where name='Alpha Academy'), 'approved')$$,
  '42501', null, 'non-platform-admin cannot call approval RPC');
select lives_ok($$update public.organizations set late_after_minutes = 15 where name = 'Alpha Academy'$$,
  'org owner can update settings');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select is((select count(*)::int from public.organizations where name in ('Alpha Academy','Beta Club')), 2, 'platform admin sees organizations of every tenant');
select is((public.admin_set_organization_status((select id from public.organizations where name='Alpha Academy'), 'approved', 'ok') ->> 'status'),
  'approved', 'platform admin approves');
select throws_ok($$select public.admin_set_organization_status((select id from public.organizations where name='Alpha Academy'), 'denied')$$,
  '22023', null, 'invalid transition approved -> denied is rejected');
select lives_ok($$insert into public.organization_admin_notes (organization_id, author_id, body)
  values ((select id from public.organizations where name='Alpha Academy'), '00000000-0000-0000-0000-0000000000d1', 'Called to verify.')$$,
  'platform admin adds internal note');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select is((select count(*)::int from public.organization_admin_notes), 0, 'org owner cannot read platform notes');
select ok((select count(*) > 0 from public.audit_logs where action = 'organization.approved'), 'approval is audited');

-- ---------- invites ----------
create temp table t_invite (token text);
grant all on t_invite to authenticated;
insert into t_invite select public.create_invite((select id from public.organizations where name='Alpha Academy'), 'Carol@A.test', 'staff') ->> 'token';

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select throws_ok($$select public.accept_invite((select token from t_invite))$$, '42501', null,
  'invite cannot be accepted by a different email');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select ok((public.accept_invite((select token from t_invite))) is not null, 'invited user accepts invite');
select throws_ok($$select public.accept_invite((select token from t_invite))$$, '22023', null, 'invite cannot be reused');
select is((select count(*)::int from public.organizations where name = 'Alpha Academy'), 1, 'staff now sees the organization');
select throws_ok($$select public.create_invite((select id from public.organizations where name='Alpha Academy'), 'x@y.test', 'staff')$$,
  '42501', null, 'staff cannot invite');
select lives_ok($$update public.organizations set name = 'Hacked' where name = 'Alpha Academy'$$,
  'staff update statement runs but RLS matches no rows');

-- ---------- owner protection ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$select public.update_member((select id from public.organization_members where user_id = '00000000-0000-0000-0000-0000000000a1'), 'admin', 'active')$$,
  '22023', null, 'last owner cannot be demoted');

select pg_temp.as_postgres();
select ok(not exists (select 1 from public.organizations where name = 'Hacked'), 'staff edit had no effect');

select * from finish();
rollback;
