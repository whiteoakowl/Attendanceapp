-- pgTAP tests for Phase 4: name tag templates RLS and limits.
begin;
select plan(9);

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
end $$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, email_confirmed_at, created_at, updated_at) values
 ('40000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','des-a@x.test','{"registration":{"organization_name":"Des Alpha","terms_accepted":true,"timezone":"UTC"}}', now(), now(), now()),
 ('40000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','des-b@x.test','{"registration":{"organization_name":"Des Beta","terms_accepted":true,"timezone":"UTC"}}', now(), now(), now()),
 ('40000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','des-v@x.test','{}', now(), now(), now());
update public.organizations set approval_status = 'approved' where name in ('Des Alpha', 'Des Beta');
create temp table ids as select
  (select id from public.organizations where name = 'Des Alpha') as a,
  (select id from public.organizations where name = 'Des Beta') as b;
grant select on ids to authenticated;
insert into public.organization_members (organization_id, user_id, role) values ((select a from ids), '40000000-0000-0000-0000-0000000000a2', 'viewer');

select pg_temp.as_user('40000000-0000-0000-0000-0000000000a1');
select lives_ok($$insert into public.name_tag_templates (organization_id, name, width_in, height_in, front, back)
  values ((select a from ids), 'Badge', 3.375, 2.333, '{"background":"#ffffff","elements":[]}', '{"background":"#ffffff","elements":[]}')$$, 'admin creates a template');
select is((select created_by from public.name_tag_templates where name = 'Badge'), '40000000-0000-0000-0000-0000000000a1'::uuid, 'created_by stamped from auth');
select throws_ok($$insert into public.name_tag_templates (organization_id, name, width_in, height_in, front, back)
  values ((select a from ids), 'Huge', 30, 2, '{"elements":[]}', '{"elements":[]}')$$, '23514', null, 'size out of range rejected');
select throws_ok($$insert into public.name_tag_templates (organization_id, name, width_in, height_in, front, back)
  values ((select b from ids), 'Sneaky', 3, 2, '{"elements":[]}', '{"elements":[]}')$$, '42501', null, 'cannot create in another organization');

select pg_temp.as_user('40000000-0000-0000-0000-0000000000b1');
select is((select count(*) from public.name_tag_templates where organization_id = (select a from ids)), 0::bigint, 'other org cannot see templates');
update public.name_tag_templates set name = 'Hacked' where name = 'Badge';
select pg_temp.as_user('40000000-0000-0000-0000-0000000000a1');
select is((select name from public.name_tag_templates where organization_id = (select a from ids)), 'Badge', 'other org cannot update templates');

select pg_temp.as_user('40000000-0000-0000-0000-0000000000a2');
select is((select count(*) from public.name_tag_templates where organization_id = (select a from ids)), 1::bigint, 'viewer can read templates');
select throws_ok($$insert into public.name_tag_templates (organization_id, name, width_in, height_in, front, back)
  values ((select a from ids), 'V', 3, 2, '{"elements":[]}', '{"elements":[]}')$$, '42501', null, 'viewer cannot create templates');
delete from public.name_tag_templates where name = 'Badge';
select pg_temp.as_user('40000000-0000-0000-0000-0000000000a1');
select is((select count(*) from public.name_tag_templates where name = 'Badge'), 1::bigint, 'viewer cannot delete templates');

select * from finish();
rollback;
