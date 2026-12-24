-- Tidy initial schema
-- Lists and items are private to their owner. Row Level Security (RLS) is the
-- authorization boundary: it applies to every request made with the public
-- anon key, including hand-crafted REST calls that bypass the web UI.
--
-- Security model:
--   * anon (signed out) has no table privileges at all.
--   * authenticated users can only SELECT/INSERT/UPDATE/DELETE rows they own.
--   * inserts may only set user-facing columns (name / list_id + text);
--     ownership columns always come from auth.uid() defaults.
--   * items carry user_id and reference (list_id, user_id) on lists, so an item
--     can never belong to a list owned by someone else, even at the table level.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid()
    references auth.users (id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  constraint lists_name_trimmed check (name = btrim(name)),
  constraint lists_name_length check (char_length(name) between 1 and 60),
  constraint lists_id_user_id_key unique (id, user_id)
);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null,
  user_id uuid not null default auth.uid()
    references auth.users (id) on delete cascade,
  text text not null,
  done boolean not null default false,
  created_at timestamptz not null default now(),
  constraint items_text_trimmed check (text = btrim(text)),
  constraint items_text_length check (char_length(text) between 1 and 200),
  constraint items_list_owner_fkey
    foreign key (list_id, user_id)
    references public.lists (id, user_id)
    on delete cascade
);

create index lists_user_id_created_at_idx
  on public.lists (user_id, created_at);

create index items_list_id_created_at_idx
  on public.items (list_id, created_at);

create index items_user_id_idx
  on public.items (user_id);

-- ---------------------------------------------------------------------------
-- Keep-alive RPC (used only by the daily Vercel cron, see api/keepalive.ts)
-- Executes a real query against Postgres without exposing any user data, so
-- the free-tier project registers activity and is not paused for inactivity.
-- ---------------------------------------------------------------------------

create or replace function public.keepalive()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select true;
$$;

revoke all on function public.keepalive() from public;
grant execute on function public.keepalive() to anon;

-- ---------------------------------------------------------------------------
-- Privileges (least privilege; RLS still applies on top of these grants)
-- ---------------------------------------------------------------------------

revoke all on table public.lists from anon, authenticated;
revoke all on table public.items from anon, authenticated;

grant select on table public.lists to authenticated;
grant insert (name) on table public.lists to authenticated;
grant update (name) on table public.lists to authenticated;
grant delete on table public.lists to authenticated;

grant select on table public.items to authenticated;
grant insert (list_id, text) on table public.items to authenticated;
grant update (text, done) on table public.items to authenticated;
grant delete on table public.items to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.lists enable row level security;
alter table public.items enable row level security;

create policy "lists_select_own"
  on public.lists
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "lists_insert_own"
  on public.lists
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "lists_update_own"
  on public.lists
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "lists_delete_own"
  on public.lists
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Items must be owned by the caller AND live in a list owned by the caller.
-- The EXISTS subquery reads public.lists under the caller's own RLS context.

create policy "items_select_own"
  on public.items
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.lists l
      where l.id = list_id
        and l.user_id = (select auth.uid())
    )
  );

create policy "items_insert_own"
  on public.items
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.lists l
      where l.id = list_id
        and l.user_id = (select auth.uid())
    )
  );

create policy "items_update_own"
  on public.items
  for update
  to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.lists l
      where l.id = list_id
        and l.user_id = (select auth.uid())
    )
  )
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.lists l
      where l.id = list_id
        and l.user_id = (select auth.uid())
    )
  );

create policy "items_delete_own"
  on public.items
  for delete
  to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.lists l
      where l.id = list_id
        and l.user_id = (select auth.uid())
    )
  );

comment on table public.lists is 'Private lists. Access is restricted to the owning user by RLS.';
comment on table public.items is 'Private list items. Access is restricted through both user_id and list ownership by RLS.';

-- Ask PostgREST to pick up the new keepalive RPC immediately.
notify pgrst, 'reload schema';
