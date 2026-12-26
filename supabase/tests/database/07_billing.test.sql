-- pgTAP tests for Phase 7: trial, access matrix (read-only when billing lapses), plans, member limit.
begin;
select plan(29);

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
end $$;
create or replace function pg_temp.as_postgres() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, email_confirmed_at, created_at, updated_at) values
 ('70000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','b-a@x.test','{"registration":{"organization_name":"Bill Alpha","terms_accepted":true,"timezone":"UTC"}}', now(), now(), now()),
 ('70000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','b-adm@x.test','{}', now(), now(), now()),
 ('70000000-0000-0000-0000-0000000000a3','00000000-0000-0000-0000-000000000000','authenticated','authenticated','b-staff@x.test','{}', now(), now(), now()),
 ('70000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','b-plat@x.test','{}', now(), now(), now());
create temp table ids as select (select id from public.organizations where name = 'Bill Alpha') as a;
grant select on ids to authenticated, anon;
insert into public.organization_members (organization_id, user_id, role) values
  ((select a from ids), '70000000-0000-0000-0000-0000000000a2', 'admin'), ((select a from ids), '70000000-0000-0000-0000-0000000000a3', 'staff');
insert into public.platform_admins (user_id) values ('70000000-0000-0000-0000-0000000000f1');

select is((select trial_ends_at from public.organizations where id = (select a from ids)), null, 'no trial while pending');
update public.organizations set approval_status = 'approved' where id = (select a from ids);
select ok((select trial_ends_at between now() + interval '13 days' and now() + interval '15 days' from public.organizations where id = (select a from ids)), 'approval starts the default 14-day trial');
select ok((select trial_started_at between now() - interval '1 minute' and now() from public.organizations where id = (select a from ids)), 'trial start recorded');

select pg_temp.as_user('70000000-0000-0000-0000-0000000000a3');
select is((select (m -> 'organization' -> 'billing' ->> 'state') from jsonb_array_elements(public.get_my_context() -> 'memberships') m), 'trial', 'context shows trial state');
select lives_ok($$insert into public.students (organization_id, student_code, first_name, last_name) values ((select a from ids), 'B1', 'Ann', 'Lee')$$, 'writes allowed during trial');

-- Trial over, no subscription → read-only
select pg_temp.as_postgres();
update public.organizations set trial_ends_at = now() - interval '1 day' where id = (select a from ids);
select pg_temp.as_user('70000000-0000-0000-0000-0000000000a3');
select is((select (m -> 'organization' -> 'billing' ->> 'access') from jsonb_array_elements(public.get_my_context() -> 'memberships') m), 'read_only', 'expired trial is read-only');
select throws_ok($$insert into public.students (organization_id, student_code, first_name, last_name) values ((select a from ids), 'B2', 'Bo', 'Kim')$$, '42501', null, 'read-only blocks writes');
select is((select count(*) from public.students where organization_id = (select a from ids)), 1::bigint, 'read-only still allows reading');
select lives_ok($$select public.report((select a from ids), 'roster', '{"export":"csv"}')$$, 'read-only still allows exports');
select throws_ok($$select public.check_in_out((select a from ids), 'B1', 'in')$$, '42501', null, 'read-only blocks check-in');
select pg_temp.as_postgres();
select is(private.org_is_active((select a from ids)), false, 'kiosks and public form are disabled (org not active)');

-- Subscription states
insert into public.subscriptions (organization_id, status, current_period_end) values ((select a from ids), 'active', current_date + 20);
select is(private.billing_ok((select a from ids)), true, 'active subscription restores access');
update public.subscriptions set status = 'past_due', past_due_since = now() - interval '3 days' where organization_id = (select a from ids);
select is(private.billing_ok((select a from ids)), true, 'past due within grace keeps access');
update public.subscriptions set past_due_since = now() - interval '8 days' where organization_id = (select a from ids);
select is(private.billing_ok((select a from ids)), false, 'past due beyond the 7-day grace is read-only');
update public.subscriptions set status = 'canceled', past_due_since = null, current_period_end = current_date + 3 where organization_id = (select a from ids);
select is(private.billing_ok((select a from ids)), true, 'canceled but paid through keeps access');
select is(private.billing_summary((select a from ids)) ->> 'state', 'canceling', 'canceled-but-paid-through shows as canceling');
update public.subscriptions set current_period_end = current_date - 1 where organization_id = (select a from ids);
select is(private.billing_ok((select a from ids)), false, 'canceled after the paid period is read-only');
update public.organizations set billing_exempt = true where id = (select a from ids);
select is(private.billing_ok((select a from ids)), true, 'exempt organizations keep access');
update public.organizations set billing_exempt = false where id = (select a from ids);
update public.platform_settings set require_payment = false;
select is(private.billing_ok((select a from ids)), true, 'payment can be switched off platform-wide');
update public.platform_settings set require_payment = true;

-- Plans and member limit
insert into public.subscription_plans (name, monthly_price_cents, annual_price_cents, member_limit, promo_label, promo_monthly_price_cents, promo_ends_at)
  values ('Starter', 1900, 19000, 1, 'Launch', 900, now() + interval '5 days'), ('Old', 100, null, null, null, null, null);
update public.subscription_plans set is_active = false where name = 'Old';
update public.subscriptions set status = 'active', current_period_end = current_date + 20, plan_id = (select id from public.subscription_plans where name = 'Starter') where organization_id = (select a from ids);
select pg_temp.as_user('70000000-0000-0000-0000-0000000000a3');
select throws_ok($$insert into public.students (organization_id, student_code, first_name, last_name) values ((select a from ids), 'B3', 'Cy', 'Ng')$$, '22023', null, 'plan member limit enforced');
select lives_ok($$insert into public.students (organization_id, student_code, first_name, last_name, status) values ((select a from ids), 'B4', 'Di', 'Ng', 'inactive')$$, 'inactive members do not count');

select pg_temp.as_postgres();
set local role anon;
select is((select count(*) from jsonb_array_elements(public.public_plans() -> 'plans') p where p ->> 'name' in ('Starter', 'Old')), 1::bigint, 'public pricing lists only active plans');
select is((select p -> 'promo' ->> 'monthly_price_cents' from jsonb_array_elements(public.public_plans() -> 'plans') p where p ->> 'name' = 'Starter'), '900', 'active promotion is shown');
select is((select p -> 'purchasable' from jsonb_array_elements(public.public_plans() -> 'plans') p where p ->> 'name' = 'Starter'), '{"monthly": false, "annual": false}'::jsonb, 'unpublished prices are not purchasable');
reset role;
-- Once the current (promotional) monthly price is published to Square, monthly can be bought; annual is still unpublished.
update public.subscription_plans set square_variations = '{"monthly": {"id": "V1", "price": 1900}, "promo_monthly": {"id": "V2", "price": 900}, "annual": {"id": "V3", "price": 1}}' where name = 'Starter';
select is((select p -> 'purchasable' from jsonb_array_elements(public.public_plans() -> 'plans') p where p ->> 'name' = 'Starter'), '{"monthly": true, "annual": false}'::jsonb, 'purchasable follows the published price for the current offer');

select pg_temp.as_user('70000000-0000-0000-0000-0000000000a3');
select throws_ok($$select public.billing_overview((select a from ids))$$, '42501', null, 'staff cannot view billing');
select throws_ok($$insert into public.subscription_plans (name, monthly_price_cents) values ('Hack', 1)$$, '42501', null, 'members cannot create plans');
select pg_temp.as_user('70000000-0000-0000-0000-0000000000a2');
select throws_ok($$select public.billing_caller_context((select a from ids))$$, '42501', null, 'only the owner can manage billing');
select pg_temp.as_user('70000000-0000-0000-0000-0000000000f1');
select lives_ok($$update public.subscription_plans set monthly_price_cents = 2900 where name = 'Starter'$$, 'platform admin manages plans');

select * from finish();
rollback;
