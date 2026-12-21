-- =====================================================================
-- Phase 4: name tag templates and design assets
-- =====================================================================
-- A design document is JSON: { background, elements: [...] } with positions in inches. Documents are
-- rendered in the browser (editor, preview, print PDF), so the database only stores and validates shape.

create table public.name_tag_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  category text not null default 'custom' check (char_length(category) <= 40),
  width_in numeric(5,3) not null check (width_in between 1 and 11),
  height_in numeric(5,3) not null check (height_in between 1 and 11),
  front jsonb not null default '{"background":"#ffffff","elements":[]}'::jsonb,
  back jsonb,
  back_mode text not null default 'none' check (back_mode in ('none', 'design', 'schedule')),
  is_default boolean not null default false,
  archived_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (jsonb_typeof(front -> 'elements') = 'array' and jsonb_array_length(front -> 'elements') <= 200),
  check (back is null or (jsonb_typeof(back -> 'elements') = 'array' and jsonb_array_length(back -> 'elements') <= 200)),
  check (pg_column_size(front) + coalesce(pg_column_size(back), 0) < 500000)
);
create index name_tag_templates_org_idx on public.name_tag_templates (organization_id, updated_at desc);
create unique index name_tag_templates_default on public.name_tag_templates (organization_id) where is_default and archived_at is null;
create trigger name_tag_templates_touch before update on public.name_tag_templates for each row execute function private.set_updated_at();

create or replace function private.stamp_template()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then new.created_by := (select auth.uid()); end if;
  new.updated_by := (select auth.uid());
  return new;
end $$;
create trigger name_tag_templates_stamp before insert or update on public.name_tag_templates for each row execute function private.stamp_template();

alter table public.name_tag_templates enable row level security;
revoke all on public.name_tag_templates from anon, authenticated;
grant select, insert, update, delete on public.name_tag_templates to authenticated;
create policy templates_select on public.name_tag_templates for select to authenticated using (private.can_read(organization_id));
create policy templates_insert on public.name_tag_templates for insert to authenticated with check (private.can_write(organization_id));
create policy templates_update on public.name_tag_templates for update to authenticated
  using (private.can_write(organization_id)) with check (private.can_write(organization_id));
create policy templates_delete on public.name_tag_templates for delete to authenticated using (private.can_write(organization_id, 'admin'));

-- Images placed on designs. Public bucket (images print on badges anyway); staff write under their org folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('design-assets', 'design-assets', true, 5242880, array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'])
on conflict (id) do nothing;

create or replace function private.storage_org_staff(object_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare first_folder text := split_part(object_name, '/', 1);
begin
  if first_folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return private.can_write(first_folder::uuid);
end $$;
grant execute on function private.storage_org_staff(text) to authenticated;

create policy design_assets_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'design-assets' and private.storage_org_staff(name));
create policy design_assets_delete on storage.objects for delete to authenticated
  using (bucket_id = 'design-assets' and private.storage_org_staff(name));
