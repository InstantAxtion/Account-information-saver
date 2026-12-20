-- Personal vault. Replace the placeholder with your existing Auth user UUID.
-- Use the SQL editor in a dedicated Supabase project. Disable signups in Auth settings.
begin;
set local vault.owner_id = 'REPLACE_WITH_AUTH_USER_UUID';

do $$
begin
  if not exists (select from auth.users where id = current_setting('vault.owner_id')::uuid) then
    raise exception 'Vault owner must already exist in Authentication > Users';
  end if;
end $$;

-- Each user's vault key, itself encrypted with their login password.
create table if not exists public.vault_keys (
  user_id     uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  salt        text not null,
  iterations  integer not null,
  key_iv      text not null,
  key_ct      text not null,
  created_at  timestamptz not null default now()
);

create table if not exists public.vault_items (
  id          uuid primary key,
  user_id     uuid not null references auth.users(id) on delete cascade default auth.uid(),
  iv          text,
  ct          text,
  removed     boolean not null default false,  -- tombstone so removals sync to other devices
  updated_at  timestamptz not null default now()
);

create index if not exists vault_items_user_idx on public.vault_items (user_id, updated_at);

create or replace function public.touch_updated_at() returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists vault_items_touch on public.vault_items;
create trigger vault_items_touch before insert or update on public.vault_items
  for each row execute function public.touch_updated_at();

-- Remove the old project-wide email confirmation bypass.
drop trigger if exists auto_confirm_user on auth.users;
drop function if exists public.auto_confirm_user();

drop policy if exists "own key" on public.vault_keys;
drop policy if exists "own items" on public.vault_items;

-- Freeze the UUID into each policy at installation. No client-controlled setting
-- or editable email address participates in the authorization decision.
do $$
declare
  owner_id uuid := current_setting('vault.owner_id')::uuid;
  t text;
begin
  foreach t in array array['vault_keys', 'vault_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('drop policy if exists vault_rows on public.%I', t);
    execute format('drop policy if exists owner_only on public.%I', t);
    execute format('create policy vault_rows on public.%I for all to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    -- Restrictive so another permissive policy cannot open the vault.
    execute format('create policy owner_only on public.%I as restrictive for all to public
      using (user_id = %L::uuid and (select auth.uid()) = user_id)
      with check (user_id = %L::uuid and (select auth.uid()) = user_id)', t, owner_id, owner_id);
  end loop;
end $$;

-- Live sync between devices.
do $$ begin
  alter publication supabase_realtime add table public.vault_items;
exception when duplicate_object then null;
end $$;
commit;
