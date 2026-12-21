-- =====================================================================
-- Phase 7: plans, subscriptions (Square), billing history, access rules
-- =====================================================================
-- Access matrix (enforced here, not only in the UI):
--   approval pending / denied / suspended      → no data access (unchanged)
--   approved + billing OK                      → full access
--   approved + billing not OK                  → read-only: members can read and export; writes, kiosks
--                                                and the public absence form are disabled; owners can pay.
-- "Billing OK" = exempt, payment not required platform-wide, in trial, subscription active (including
-- canceled-but-paid-through), or past due within the grace period.
-- Subscription records are written only by Netlify functions (service role) after the Square API
-- confirms the state; nothing the browser says about a payment is trusted.

-- ---------------------------------------------------------------------
-- Platform settings (single row)
-- ---------------------------------------------------------------------
create table public.platform_settings (
  id boolean primary key default true check (id),
  default_trial_days int not null default 14 check (default_trial_days between 0 and 365),
  grace_days int not null default 7 check (grace_days between 0 and 60),
  require_payment boolean not null default true,
  support_email text check (char_length(support_email) <= 254),
  support_phone text check (char_length(support_phone) <= 40),
  updated_at timestamptz not null default now()
);
insert into public.platform_settings default values;
create trigger platform_settings_touch before update on public.platform_settings for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- Plans
-- ---------------------------------------------------------------------
create table public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  description text not null default '' check (char_length(description) <= 300),
  monthly_price_cents int check (monthly_price_cents >= 0),
  annual_price_cents int check (annual_price_cents >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  features text[] not null default '{}' check (cardinality(features) <= 30),
  member_limit int check (member_limit > 0),
  organization_limit int check (organization_limit > 0),
  trial_days int check (trial_days between 0 and 365),
  promo_label text check (char_length(promo_label) <= 60),
  promo_monthly_price_cents int check (promo_monthly_price_cents >= 0),
  promo_annual_price_cents int check (promo_annual_price_cents >= 0),
  promo_ends_at timestamptz,
  is_featured boolean not null default false,
  is_active boolean not null default true,
  sort int not null default 0,
  -- Square catalog ids, kept in step by the square-plans function:
  -- { "monthly": {"id": "...", "price": 1900}, "annual": {...}, "promo_monthly": {...}, "promo_annual": {...} }
  square_plan_id text,
  square_variations jsonb not null default '{}'::jsonb,
  square_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (monthly_price_cents is not null or annual_price_cents is not null)
);
create trigger subscription_plans_touch before update on public.subscription_plans for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- Organization billing fields + subscriptions
-- ---------------------------------------------------------------------
alter table public.organizations add column trial_started_at timestamptz, add column trial_ends_at timestamptz,
  add column billing_exempt boolean not null default false;

create table public.subscriptions (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  plan_id uuid references public.subscription_plans (id) on delete set null,
  billing_interval text check (billing_interval in ('monthly', 'annual')),
  status text not null default 'none' check (status in ('none', 'pending', 'active', 'past_due', 'canceled', 'paused')),
  price_cents int,
  currency text,
  promo boolean not null default false,
  square_customer_id text,
  square_subscription_id text unique,
  square_variation_id text,
  square_card_id text,
  card_brand text,
  card_last4 text check (card_last4 ~ '^[0-9]{4}$'),
  card_exp text,
  start_date date,
  current_period_end date,
  canceled_date date,
  past_due_since timestamptz,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger subscriptions_touch before update on public.subscriptions for each row execute function private.set_updated_at();

create table public.billing_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  square_invoice_id text not null unique,
  square_subscription_id text,
  invoice_number text,
  status text not null,
  amount_cents int,
  currency text,
  due_date date,
  paid_at timestamptz,
  public_url text check (public_url is null or public_url ~ '^https://'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index billing_payments_org_idx on public.billing_payments (organization_id, due_date desc);
create trigger billing_payments_touch before update on public.billing_payments for each row execute function private.set_updated_at();

-- Every verified webhook delivery, de-duplicated by Square's event id.
create table public.billing_events (
  event_id text primary key,
  type text not null,
  organization_id uuid references public.organizations (id) on delete set null,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error text
);

-- ---------------------------------------------------------------------
-- Trial starts when an organization is approved
-- ---------------------------------------------------------------------
create or replace function private.start_trial()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.approval_status = 'approved' and new.trial_ends_at is null then
    new.trial_started_at := now();
    new.trial_ends_at := now() + make_interval(days => (select default_trial_days from public.platform_settings));
  end if;
  return new;
end $$;
create trigger organizations_trial before insert or update of approval_status on public.organizations
  for each row execute function private.start_trial();
update public.organizations set trial_started_at = now(), trial_ends_at = now() + make_interval(days => (select default_trial_days from public.platform_settings))
 where approval_status = 'approved' and trial_ends_at is null;

-- ---------------------------------------------------------------------
-- Access rules
-- ---------------------------------------------------------------------
create or replace function private.billing_ok(org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select o.billing_exempt
        or not ps.require_payment
        or (o.trial_ends_at is not null and o.trial_ends_at > now())
        or s.status in ('active', 'pending')
        or (s.status = 'canceled' and s.current_period_end >= current_date)
        or (s.status = 'past_due' and s.past_due_since > now() - make_interval(days => ps.grace_days))
      from public.organizations o
      cross join public.platform_settings ps
      left join public.subscriptions s on s.organization_id = o.id
     where o.id = org), false)
$$;

-- Readable: approved and not deleted (members keep read and export access when billing lapses).
create or replace function private.org_is_readable(org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.organizations o where o.id = org and o.approval_status = 'approved' and o.deleted_at is null)
$$;

-- Full access (writes, kiosks, public absence form): readable and billing OK.
create or replace function private.org_is_active(org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.org_is_readable(org) and private.billing_ok(org)
$$;

create or replace function private.can_read(org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_org_role(org, 'viewer') and private.org_is_readable(org)
$$;

grant execute on function private.billing_ok(uuid), private.org_is_readable(uuid) to authenticated, service_role;

-- What the app shell shows (banners, read-only mode). Safe for any member.
create or replace function private.billing_summary(org uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'access', case when private.billing_ok(o.id) then 'full' else 'read_only' end,
    'state', case
      when o.billing_exempt then 'exempt'
      when not ps.require_payment then 'not_required'
      when s.status in ('active', 'pending') and s.canceled_date is not null then 'canceling'
      when s.status in ('active', 'pending') then 'active'
      when s.status = 'past_due' then 'past_due'
      when s.status = 'canceled' and s.current_period_end >= current_date then 'canceling'
      when o.trial_ends_at > now() then 'trial'
      when s.status = 'canceled' then 'canceled'
      else 'expired' end,
    'trial_ends_at', o.trial_ends_at,
    'grace_ends_at', case when s.status = 'past_due' then s.past_due_since + make_interval(days => ps.grace_days) end,
    'current_period_end', s.current_period_end,
    'canceled_date', s.canceled_date,
    'plan_name', p.name)
  from public.organizations o
  cross join public.platform_settings ps
  left join public.subscriptions s on s.organization_id = o.id
  left join public.subscription_plans p on p.id = s.plan_id
  where o.id = org
$$;

-- Session bootstrap now carries billing state per organization.
create or replace function public.get_my_context()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from public.user_profiles p where p.id = (select auth.uid())),
    'is_platform_admin', private.is_platform_admin(),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'member_id', m.id, 'role', m.role,
        'organization', jsonb_build_object(
          'id', o.id, 'name', o.name, 'slug', o.slug, 'approval_status', o.approval_status,
          'timezone', o.timezone, 'logo_path', o.logo_path,
          'billing', case when o.approval_status = 'approved' then private.billing_summary(o.id) end)) order by o.name)
      from public.organization_members m
      join public.organizations o on o.id = m.organization_id and o.deleted_at is null
      where m.user_id = (select auth.uid()) and m.status = 'active'), '[]'::jsonb),
    'pending_registration', (select (u.raw_user_meta_data -> 'registration') is not null
                             from auth.users u where u.id = (select auth.uid()))
  )
$$;

-- ---------------------------------------------------------------------
-- Member limit from the subscribed plan
-- ---------------------------------------------------------------------
create or replace function private.enforce_member_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare lim int; cnt int;
begin
  if new.status <> 'active' or new.deleted_at is not null then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'active' and old.deleted_at is null then return new; end if;
  select p.member_limit into lim from public.subscriptions s join public.subscription_plans p on p.id = s.plan_id
   where s.organization_id = new.organization_id and s.status in ('active', 'pending', 'past_due');
  if lim is null then return new; end if;
  select count(*) into cnt from public.students
   where organization_id = new.organization_id and status = 'active' and deleted_at is null and id <> new.id;
  if cnt >= lim then
    raise exception 'Your plan allows % active members. Upgrade the plan or deactivate members first.', lim using errcode = '22023';
  end if;
  return new;
end $$;
create trigger students_member_limit before insert or update of status, deleted_at on public.students
  for each row execute function private.enforce_member_limit();

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.platform_settings enable row level security;
alter table public.subscription_plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.billing_payments enable row level security;
alter table public.billing_events enable row level security;
revoke all on public.platform_settings, public.subscription_plans, public.subscriptions, public.billing_payments, public.billing_events from anon, authenticated;

grant select, update on public.platform_settings to authenticated;
create policy platform_settings_admin_select on public.platform_settings for select to authenticated using (private.is_platform_admin());
create policy platform_settings_admin_update on public.platform_settings for update to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());

grant select, insert, update, delete on public.subscription_plans to authenticated;
create policy plans_admin_all on public.subscription_plans for all to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());

grant select on public.subscriptions, public.billing_payments, public.billing_events to authenticated;
create policy subscriptions_admin_select on public.subscriptions for select to authenticated using (private.is_platform_admin());
create policy billing_payments_admin_select on public.billing_payments for select to authenticated using (private.is_platform_admin());
create policy billing_events_admin_select on public.billing_events for select to authenticated using (private.is_platform_admin());

-- ---------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------
-- Public pricing (marketing site and billing page). No internal ids beyond the plan id.
create or replace function public.public_plans()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'plans', coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.name, 'description', p.description, 'currency', p.currency,
      'monthly_price_cents', p.monthly_price_cents, 'annual_price_cents', p.annual_price_cents,
      'features', to_jsonb(p.features), 'member_limit', p.member_limit, 'organization_limit', p.organization_limit,
      'trial_days', greatest(coalesce(p.trial_days, 0), ps.default_trial_days), 'is_featured', p.is_featured,
      'promo', case when x.promo_on and (p.promo_monthly_price_cents is not null or p.promo_annual_price_cents is not null)
                    then jsonb_build_object('label', p.promo_label, 'monthly_price_cents', p.promo_monthly_price_cents,
                                            'annual_price_cents', p.promo_annual_price_cents, 'ends_at', p.promo_ends_at) end,
      -- Whether checkout can sell each interval: its current price has been published to Square.
      'purchasable', jsonb_build_object(
        'monthly', coalesce((p.square_variations -> x.monthly_key ->> 'price')::int = x.monthly_price, false),
        'annual', coalesce((p.square_variations -> x.annual_key ->> 'price')::int = x.annual_price, false))
      ) order by p.sort, p.monthly_price_cents nulls last)
      from public.subscription_plans p
      cross join lateral (select p.promo_label is not null and (p.promo_ends_at is null or p.promo_ends_at > now()) as promo_on) y
      cross join lateral (select y.promo_on as promo_on,
        case when y.promo_on and p.promo_monthly_price_cents is not null then 'promo_monthly' else 'monthly' end as monthly_key,
        case when y.promo_on and p.promo_monthly_price_cents is not null then p.promo_monthly_price_cents else p.monthly_price_cents end as monthly_price,
        case when y.promo_on and p.promo_annual_price_cents is not null then 'promo_annual' else 'annual' end as annual_key,
        case when y.promo_on and p.promo_annual_price_cents is not null then p.promo_annual_price_cents else p.annual_price_cents end as annual_price) x
      where p.is_active), '[]'::jsonb),
    'default_trial_days', ps.default_trial_days,
    'support_email', ps.support_email,
    'support_phone', ps.support_phone)
  from public.platform_settings ps
$$;

-- Billing page data for organization admins (owners manage; admins can view).
create or replace function public.billing_overview(org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_org_role(org, 'admin') then raise exception 'Not authorized' using errcode = '42501'; end if;
  return (
    select jsonb_build_object(
      'summary', private.billing_summary(o.id),
      'approval_status', o.approval_status,
      'can_manage', private.has_org_role(org, 'owner'),
      'active_members', (select count(*) from public.students st where st.organization_id = org and st.status = 'active' and st.deleted_at is null),
      'subscription', (select jsonb_build_object(
          'plan_id', s.plan_id, 'plan_name', p.name, 'member_limit', p.member_limit, 'billing_interval', s.billing_interval, 'status', s.status,
          'price_cents', s.price_cents, 'currency', s.currency, 'promo', s.promo, 'card_brand', s.card_brand, 'card_last4', s.card_last4,
          'card_exp', s.card_exp, 'start_date', s.start_date, 'current_period_end', s.current_period_end,
          'canceled_date', s.canceled_date, 'past_due_since', s.past_due_since, 'last_synced_at', s.last_synced_at)
        from public.subscriptions s left join public.subscription_plans p on p.id = s.plan_id
        where s.organization_id = org and s.status <> 'none'),
      'payments', coalesce((select jsonb_agg(jsonb_build_object(
          'invoice_number', b.invoice_number, 'status', b.status, 'amount_cents', b.amount_cents, 'currency', b.currency,
          'due_date', b.due_date, 'paid_at', b.paid_at, 'public_url', b.public_url) order by b.due_date desc nulls last, b.created_at desc)
        from (select * from public.billing_payments where organization_id = org order by due_date desc nulls last limit 36) b), '[]'::jsonb))
    from public.organizations o where o.id = org);
end $$;

-- Used by the billing function to confirm the caller owns the organization.
create or replace function public.billing_caller_context(org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_org_role(org, 'owner') then raise exception 'Only the organization owner can manage billing' using errcode = '42501'; end if;
  return (select jsonb_build_object('organization_id', o.id, 'name', o.name, 'approval_status', o.approval_status,
            'timezone', o.timezone, 'email', (select u.email from auth.users u where u.id = (select auth.uid())),
            'user_id', (select auth.uid()))
          from public.organizations o where o.id = org and o.deleted_at is null);
end $$;

-- Platform admin: comp an organization or change its trial.
create or replace function public.admin_set_billing(org uuid, exempt boolean, trial_ends timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  update public.organizations set billing_exempt = exempt, trial_ends_at = trial_ends where id = org;
  if not found then raise exception 'Organization not found' using errcode = 'P0002'; end if;
  perform private.log_audit(org, 'billing.admin_update', 'organization', org::text, jsonb_build_object('exempt', exempt, 'trial_ends_at', trial_ends));
end $$;

-- Platform admin: organizations with billing columns (extends the admin list).
create or replace function public.admin_billing_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('organization_id', o.id, 'billing_exempt', o.billing_exempt,
      'trial_ends_at', o.trial_ends_at, 'summary', private.billing_summary(o.id),
      'plan_name', p.name, 'status', s.status, 'billing_interval', s.billing_interval, 'current_period_end', s.current_period_end))
    from public.organizations o left join public.subscriptions s on s.organization_id = o.id
    left join public.subscription_plans p on p.id = s.plan_id where o.deleted_at is null), '[]'::jsonb);
end $$;

revoke execute on all functions in schema public from anon, public;
grant execute on function public.get_invite(text), public.public_plans() to anon, authenticated;
grant execute on function public.billing_overview(uuid), public.billing_caller_context(uuid), public.admin_set_billing(uuid, boolean, timestamptz),
  public.admin_billing_list() to authenticated;
revoke execute on function private.start_trial(), private.enforce_member_limit(), private.billing_summary(uuid) from public;
