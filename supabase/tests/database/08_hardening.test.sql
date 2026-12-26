-- pgTAP tests for Phase 9: tenant isolation sweep, signup spam hook, admin two-step verification,
-- spam handling, error monitoring and maintenance.
begin;
select plan(44);

create or replace function pg_temp.as_user(uid uuid, aal text default 'aal2') returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', aal)::text, true);
end $$;
create or replace function pg_temp.as_anon() returns void language plpgsql as $$
begin perform set_config('role', 'anon', true); perform set_config('request.jwt.claims', '{"role":"anon"}', true); end $$;
create or replace function pg_temp.as_postgres() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;

-- Every table in public that belongs to an organization, read as the current role. Returns the tables in
-- which any row of the given organization is visible (permission errors count as not visible).
create or replace function pg_temp.visible_tables(org uuid) returns text[] language plpgsql as $$
declare t record; n bigint; seen text[] := '{}';
begin
  for t in select c.table_name from information_schema.columns c
             join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
            where c.table_schema = 'public' and c.column_name = 'organization_id' order by 1 loop
    begin
      execute format('select count(*) from public.%I where organization_id = $1', t.table_name) into n using org;
      if n > 0 then seen := seen || t.table_name::text; end if;
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    execute 'select count(*) from public.organizations where id = $1' into n using org;
    if n > 0 then seen := seen || 'organizations'::text; end if;
  exception when insufficient_privilege then null;
  end;
  return seen;
end $$;
grant execute on function pg_temp.visible_tables(uuid) to authenticated, anon;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, email_confirmed_at, created_at, updated_at) values
 ('90000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','h-a@x.test','{"registration":{"organization_name":"Hard Alpha","terms_accepted":true,"timezone":"UTC"}}', now(), now(), now()),
 ('90000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','h-b@x.test','{"registration":{"organization_name":"Hard Beta","terms_accepted":true,"timezone":"UTC"}}', now(), now(), now()),
 ('90000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','spammer@spam-domain.test','{"registration":{"organization_name":"Spam Co","terms_accepted":true,"timezone":"UTC"}}', now(), now(), now()),
 ('90000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','h-plat@x.test','{}', now(), now(), now());
create temp table ids as select
  (select id from public.organizations where name = 'Hard Alpha') as a,
  (select id from public.organizations where name = 'Hard Beta') as b,
  (select id from public.organizations where name = 'Spam Co') as spam;
grant select on ids to authenticated, anon;
update public.organizations set approval_status = 'approved' where id in ((select a from ids), (select b from ids));
insert into public.platform_admins (user_id) values ('90000000-0000-0000-0000-0000000000f1');

-- ---------------------------------------------------------------------------------------------------
-- Structural checks: they cover tables and functions added later, too.
-- ---------------------------------------------------------------------------------------------------
select is((select array_agg(c.relname::text order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity), null, 'every public table has row level security');
select is((select array_agg(p.tablename || '.' || p.policyname order by 1) from pg_policies p
           where p.schemaname = 'public' and p.cmd in ('SELECT', 'ALL') and btrim(p.qual) = 'true'
             and exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = p.tablename and c.column_name = 'organization_id')),
          null, 'no organization table has an allow-everyone read policy');
select is((select array_agg(p.proname::text order by 1) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')),
          array['get_invite', 'public_plans'], 'anonymous visitors can call only the public pricing and invite lookups');
select is((select array_agg(p.proname::text order by 1) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname in ('public', 'private') and p.prosecdef
             and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')),
          null, 'every security-definer function pins its search_path');
select ok(not has_schema_privilege('anon', 'private', 'usage'), 'internal helper schema is not reachable anonymously');

-- ---------------------------------------------------------------------------------------------------
-- Tenant isolation sweep
-- ---------------------------------------------------------------------------------------------------
select pg_temp.as_user('90000000-0000-0000-0000-0000000000a1');
insert into public.students (organization_id, student_code, first_name, last_name) values ((select a from ids), 'H1', 'Iris', 'Moss');
insert into public.classes (organization_id, name) values ((select a from ids), 'Robotics');
insert into public.class_enrollments (organization_id, class_id, student_id)
  select (select a from ids), c.id, s.id from public.classes c, public.students s where c.name = 'Robotics' and s.student_code = 'H1';
select public.check_in_out((select a from ids), 'H1', 'in', null, gen_random_uuid(), now(), 'id');
select ok(array_length(pg_temp.visible_tables((select a from ids)), 1) >= 6, 'members see their own organization data across tables');

select pg_temp.as_user('90000000-0000-0000-0000-0000000000b1');
select is(pg_temp.visible_tables((select a from ids)), '{}'::text[], 'another organization sees none of it, in any table');
select throws_ok($$insert into public.students (organization_id, student_code, first_name, last_name) values ((select a from ids), 'X1', 'No', 'Way')$$,
  '42501', null, 'another organization cannot write into it');
select is((select count(*) from public.students where student_code = 'H1'), 0::bigint, 'search across organizations returns nothing');
select pg_temp.as_anon();
select is(pg_temp.visible_tables((select a from ids)), '{}'::text[], 'anonymous visitors see nothing');
select pg_temp.as_postgres();

-- ---------------------------------------------------------------------------------------------------
-- Signup spam hook
-- ---------------------------------------------------------------------------------------------------
create or replace function pg_temp.signup(email text, reg jsonb, ip text default '203.0.113.7') returns jsonb language sql as $$
  select private.before_user_created(jsonb_build_object(
    'user', jsonb_build_object('email', email, 'user_metadata', case when reg is null then '{}'::jsonb else jsonb_build_object('registration', reg) end),
    'metadata', jsonb_build_object('name', 'before-user-created', 'ip_address', ip)))
$$;
create temp table good as select '{"organization_name":"Real School","admin_name":"Dana Ruiz","elapsed_ms":42000,"hp":""}'::jsonb as reg;

select is(pg_temp.signup('dana@realschool.test', (select reg from good)), '{}'::jsonb, 'a normal registration is allowed');
select is(pg_temp.signup('x@mailinator.com', (select reg from good)) -> 'error' ->> 'http_code', '400', 'disposable email domains are refused');
select is(pg_temp.signup('x@mx.yopmail.com', (select reg from good)) -> 'error' ->> 'http_code', '400', 'subdomains of blocked domains are refused');
select is(pg_temp.signup('x@ok.test', null) -> 'error' ->> 'message', 'We could not create your account. Please refresh the page and try again.', 'accounts without an organization registration are refused');
select ok(pg_temp.signup('x@ok.test', (select reg from good) || '{"hp":"http://spam"}') ? 'error', 'the hidden honeypot field catches bots');
select ok(pg_temp.signup('x@ok.test', (select reg from good) || '{"elapsed_ms":900}') ? 'error', 'forms submitted faster than a person can type are refused');
select ok(pg_temp.signup('x@ok.test', (select reg from good) - 'elapsed_ms') ? 'error', 'registrations that skipped the form are refused');
select ok(pg_temp.signup('x@ok.test', (select reg from good) || '{"admin_name":"Buy now www.cheap.example"}') ? 'error', 'links in names are refused');
select is((select count(*) from public.signup_attempts where outcome = 'blocked' and ip_address = '203.0.113.7'), 7::bigint, 'blocked attempts are logged with their reason');

select is(pg_temp.signup('a1@net-a.test', (select reg from good), '198.51.100.1'), '{}'::jsonb, 'ip limit: first signup');
select pg_temp.signup('a' || g || '@net-a.test', (select reg from good), '198.51.100.1') from generate_series(2, 5) g;
select is(pg_temp.signup('a6@net-a.test', (select reg from good), '198.51.100.1') -> 'error' ->> 'http_code', '429', 'more than 5 signups from one address in a day are refused');
select is(pg_temp.signup('b1@net-b.test', (select reg from good), '198.51.100.2'), '{}'::jsonb, 'other addresses are unaffected');

update public.platform_settings set signup_domain_daily_limit = 2;
select pg_temp.signup('c' || g || '@bulk.test', (select reg from good), '192.0.2.' || g) from generate_series(1, 2) g;
select is(pg_temp.signup('c3@bulk.test', (select reg from good), '192.0.2.3') -> 'error' ->> 'http_code', '429', 'per-domain daily limit applies across addresses');

update public.platform_settings set signups_enabled = false;
select ok(pg_temp.signup('new@fresh.test', (select reg from good), '192.0.2.50') ? 'error', 'pausing signups refuses new registrations');
insert into public.organization_invites (organization_id, email, role, token_hash) values ((select a from ids), 'invited@fresh.test', 'staff', 'test-hash-1');
select is(pg_temp.signup('Invited@fresh.test', null, '192.0.2.51'), '{}'::jsonb, 'people with a pending invitation can still create an account');
update public.platform_settings set signups_enabled = true, signup_domain_daily_limit = 25;

-- ---------------------------------------------------------------------------------------------------
-- Two-step verification for platform administrators
-- ---------------------------------------------------------------------------------------------------
select pg_temp.as_user('90000000-0000-0000-0000-0000000000f1', 'aal1');
select is((public.get_my_context() ->> 'is_platform_admin')::boolean, false, 'an admin without a verified second factor has no admin powers');
select is((public.get_my_context() ->> 'admin_mfa_required')::boolean, true, 'and is told verification is required');
select throws_ok($$select public.admin_security_overview()$$, '42501', null, 'admin functions refuse unverified sessions');
select is((select count(*) from public.organizations where id = (select a from ids)), 0::bigint, 'admin read policies refuse unverified sessions');
select pg_temp.as_user('90000000-0000-0000-0000-0000000000f1', 'aal2');
select is((public.get_my_context() ->> 'is_platform_admin')::boolean, true, 'a verified admin session has admin powers');
select is((public.admin_security_overview() -> 'settings' ->> 'require_admin_mfa')::boolean, true, 'two-step is required by default');
select lives_ok($$select public.admin_update_security(true, 5, 25, false)$$, 'a verified admin may relax the requirement');
select pg_temp.as_user('90000000-0000-0000-0000-0000000000f1', 'aal1');
select is((public.get_my_context() ->> 'is_platform_admin')::boolean, true, 'with the requirement off, password sessions are admins');
select throws_ok($$select public.admin_update_security(true, 5, 25, false)$$, '42501', null, 'but cannot change the requirement without verifying');
select pg_temp.as_postgres();
update public.platform_settings set require_admin_mfa = true;

-- ---------------------------------------------------------------------------------------------------
-- Spam handling
-- ---------------------------------------------------------------------------------------------------
select pg_temp.as_user('90000000-0000-0000-0000-0000000000a1');
select throws_ok($$select public.admin_mark_spam((select spam from ids), true)$$, '42501', null, 'only platform admins can mark spam');
select pg_temp.as_user('90000000-0000-0000-0000-0000000000f1');
select is((public.admin_mark_spam((select spam from ids), true) ->> 'owner_id')::uuid, '90000000-0000-0000-0000-0000000000c1'::uuid, 'marking spam returns the account to ban');
select is((select approval_status::text from public.organizations where id = (select spam from ids)), 'denied', 'spam registrations are denied');
select ok(exists (select 1 from public.blocked_email_domains where domain = 'spam-domain.test' and reason = 'spam'), 'and their domain can be blocked');
select throws_ok($$select public.admin_mark_spam((select a from ids), false)$$, '22023', null, 'approved organizations cannot be marked as spam');

-- ---------------------------------------------------------------------------------------------------
-- Error monitoring and maintenance
-- ---------------------------------------------------------------------------------------------------
select pg_temp.as_postgres();
insert into public.error_events (source, fingerprint, message) values ('client', 'fp1', 'TypeError: x is undefined'), ('client', 'fp1', 'TypeError: x is undefined'), ('function', 'fp2', 'billing failed');
select pg_temp.as_user('90000000-0000-0000-0000-0000000000a1');
select is((select count(*) from public.error_events), 0::bigint, 'organization users cannot read error reports');
select throws_ok($$insert into public.error_events (source, fingerprint, message) values ('client', 'x', 'y')$$, '42501', null, 'nor write them directly');
select pg_temp.as_user('90000000-0000-0000-0000-0000000000f1');
select is((select (g ->> 'count')::int from jsonb_array_elements(public.admin_error_summary(7) -> 'groups') g where g ->> 'fingerprint' = 'fp1'), 2, 'admins see errors grouped by fingerprint');

select pg_temp.as_postgres();
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
 ('90000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','stale@x.test','{}', now() - interval '20 days', now() - interval '20 days'),
 ('90000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','fresh@x.test','{}', now() - interval '2 days', now() - interval '2 days');
select is((private.maintenance() ->> 'stale_signups')::int, 1, 'maintenance removes accounts never confirmed after 14 days');
select is((select array_agg(email::text order by email) from auth.users where id in ('90000000-0000-0000-0000-0000000000e1', '90000000-0000-0000-0000-0000000000e2', '90000000-0000-0000-0000-0000000000a1')),
  array['fresh@x.test', 'h-a@x.test'], 'and keeps recent and confirmed accounts');

select * from finish();
rollback;
