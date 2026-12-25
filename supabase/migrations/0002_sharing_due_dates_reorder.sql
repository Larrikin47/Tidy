-- Tidy migration 0002
-- Adds due dates, manual ordering and optional list sharing on top of 0001.
--
-- Security model stays the same: every row is private by default, RLS is the
-- authorization boundary, and clients only receive the minimum column grants.
-- A list owner can invite existing Tidy users by email; invited members may
-- read the list and add/edit/complete/reorder/delete its items, while list
-- metadata (name, sharing, deletion) stays owner-only.

-- ---------------------------------------------------------------------------
-- Items: due dates and ordering
-- ---------------------------------------------------------------------------

alter table public.items
  add column if not exists due_date date,
  add column if not exists position double precision not null default 0;

-- Backfill existing rows once, preserving their creation order.
with ranked as (
  select id, row_number() over (partition by list_id order by created_at, id) as rn
  from public.items
  where position = 0
)
update public.items i
set position = ranked.rn * 1000
from ranked
where i.id = ranked.id;

create index if not exists items_list_id_position_idx
  on public.items (list_id, position);

-- New items always go to the end of their list. Only this trigger (and the
-- reorder_items RPC) may write position; clients have no grant for it.
create or replace function public.set_item_position()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.list_id::text, 0));
  select coalesce(max(i.position), 0) + 1000
    into new.position
  from public.items i
  where i.list_id = new.list_id;
  return new;
end;
$$;

revoke all on function public.set_item_position() from public, anon, authenticated;

drop trigger if exists set_item_position_before_insert on public.items;
create trigger set_item_position_before_insert
  before insert on public.items
  for each row execute function public.set_item_position();

-- Members can add items to lists shared with them. The old composite FK tied
-- an item's owner to the list owner, so replace it with a plain list FK.
-- The item's user_id keeps recording who created it.
alter table public.items drop constraint if exists items_list_owner_fkey;
alter table public.items drop constraint if exists items_list_id_fkey;
alter table public.items
  add constraint items_list_id_fkey
  foreign key (list_id) references public.lists (id) on delete cascade;

-- ---------------------------------------------------------------------------
-- List shares (collaborators)
-- ---------------------------------------------------------------------------

create table if not exists public.list_shares (
  list_id uuid not null
    references public.lists (id) on delete cascade,
  user_id uuid not null
    references auth.users (id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now(),
  primary key (list_id, user_id),
  constraint list_shares_email_length check (char_length(email) between 3 and 254)
);

create index if not exists list_shares_user_id_idx
  on public.list_shares (user_id);

-- ---------------------------------------------------------------------------
-- Access helpers
--
-- SECURITY DEFINER helpers keep list policies simple and avoid recursive RLS
-- checks between lists, list_shares and items. They only ever answer a yes/no
-- question about auth.uid() and the supplied list id.
-- ---------------------------------------------------------------------------

create or replace function public.is_list_owner(target_list_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.lists l
    where l.id = target_list_id
      and l.user_id = auth.uid()
  );
$$;

create or replace function public.can_access_list(target_list_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.lists l
    where l.id = target_list_id
      and l.user_id = auth.uid()
  )
  or exists (
    select 1
    from public.list_shares s
    where s.list_id = target_list_id
      and s.user_id = auth.uid()
  );
$$;

revoke all on function public.is_list_owner(uuid) from public, anon;
revoke all on function public.can_access_list(uuid) from public, anon;
grant execute on function public.is_list_owner(uuid) to authenticated;
grant execute on function public.can_access_list(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Privileges (least privilege; RLS applies on top of these grants)
-- ---------------------------------------------------------------------------

revoke all on table public.lists from anon, authenticated;
revoke all on table public.items from anon, authenticated;
revoke all on table public.list_shares from anon, authenticated;

grant select on table public.lists to authenticated;
grant insert (name) on table public.lists to authenticated;
grant update (name) on table public.lists to authenticated;
grant delete on table public.lists to authenticated;

grant select on table public.items to authenticated;
grant insert (list_id, text, due_date) on table public.items to authenticated;
grant update (text, done, due_date) on table public.items to authenticated;
grant delete on table public.items to authenticated;

-- Shares are read-only to clients; all writes go through the checked RPCs.
grant select on table public.list_shares to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.lists enable row level security;
alter table public.items enable row level security;
alter table public.list_shares enable row level security;

drop policy if exists "lists_select_own" on public.lists;
drop policy if exists "lists_insert_own" on public.lists;
drop policy if exists "lists_update_own" on public.lists;
drop policy if exists "lists_delete_own" on public.lists;
drop policy if exists "lists_select_accessible" on public.lists;
drop policy if exists "lists_insert_own_v2" on public.lists;
drop policy if exists "lists_update_owner" on public.lists;
drop policy if exists "lists_delete_owner" on public.lists;

create policy "lists_select_accessible"
  on public.lists
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or public.can_access_list(id)
  );

create policy "lists_insert_own_v2"
  on public.lists
  for insert
  to authenticated
  with check (user_id = (select auth.uid()));

create policy "lists_update_owner"
  on public.lists
  for update
  to authenticated
  using (public.is_list_owner(id))
  with check (
    public.is_list_owner(id)
    and user_id = (select auth.uid())
  );

create policy "lists_delete_owner"
  on public.lists
  for delete
  to authenticated
  using (public.is_list_owner(id));

drop policy if exists "items_select_own" on public.items;
drop policy if exists "items_insert_own" on public.items;
drop policy if exists "items_update_own" on public.items;
drop policy if exists "items_delete_own" on public.items;
drop policy if exists "items_select_accessible" on public.items;
drop policy if exists "items_insert_accessible" on public.items;
drop policy if exists "items_update_accessible" on public.items;
drop policy if exists "items_delete_accessible" on public.items;

create policy "items_select_accessible"
  on public.items
  for select
  to authenticated
  using (public.can_access_list(list_id));

create policy "items_insert_accessible"
  on public.items
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and public.can_access_list(list_id)
  );

create policy "items_update_accessible"
  on public.items
  for update
  to authenticated
  using (public.can_access_list(list_id))
  with check (public.can_access_list(list_id));

create policy "items_delete_accessible"
  on public.items
  for delete
  to authenticated
  using (public.can_access_list(list_id));

drop policy if exists "list_shares_select_visible" on public.list_shares;

create policy "list_shares_select_visible"
  on public.list_shares
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_list_owner(list_id)
  );

-- ---------------------------------------------------------------------------
-- Sharing RPCs
-- ---------------------------------------------------------------------------

-- Invite an existing Tidy user (by email) to collaborate on a list.
-- Returns: shared | already_shared | not_found | self | not_owner |
--          not_authenticated | invalid_email
create or replace function public.share_list(target_list_id uuid, invitee_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  normalized_email text := lower(btrim(coalesce(invitee_email, '')));
  invitee uuid;
begin
  if caller is null then
    return 'not_authenticated';
  end if;

  if not exists (
    select 1 from public.lists l
    where l.id = target_list_id and l.user_id = caller
  ) then
    return 'not_owner';
  end if;

  if normalized_email = ''
    or char_length(normalized_email) > 254
    or normalized_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
  then
    return 'invalid_email';
  end if;

  select u.id into invitee
  from auth.users u
  where lower(u.email) = normalized_email
  limit 1;

  if invitee is null then
    return 'not_found';
  end if;

  if invitee = caller then
    return 'self';
  end if;

  if exists (
    select 1 from public.list_shares s
    where s.list_id = target_list_id and s.user_id = invitee
  ) then
    return 'already_shared';
  end if;

  insert into public.list_shares (list_id, user_id, email)
  values (target_list_id, invitee, normalized_email)
  on conflict (list_id, user_id) do nothing;

  return 'shared';
end;
$$;

-- Remove a collaborator. Owner only. Returns true when a share was removed.
create or replace function public.unshare_list(target_list_id uuid, member_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null then
    return false;
  end if;

  if not exists (
    select 1 from public.lists l
    where l.id = target_list_id and l.user_id = caller
  ) then
    return false;
  end if;

  delete from public.list_shares s
  where s.list_id = target_list_id
    and s.user_id = member_user_id;

  return found;
end;
$$;

-- Persist a complete new item order for a list. The caller must be the owner
-- or a collaborator, and item_ids must be a permutation of every item in the
-- list (no missing, extra or duplicate ids).
create or replace function public.reorder_items(target_list_id uuid, item_ids uuid[])
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  supplied integer;
  expected integer;
  distinct_count integer;
  matching integer;
begin
  if caller is null or item_ids is null then
    return false;
  end if;

  if not exists (
    select 1 from public.lists l
    where l.id = target_list_id and l.user_id = caller
  ) and not exists (
    select 1 from public.list_shares s
    where s.list_id = target_list_id and s.user_id = caller
  ) then
    return false;
  end if;

  supplied := coalesce(array_length(item_ids, 1), 0);

  if exists (select 1 from unnest(item_ids) as x where x is null) then
    return false;
  end if;

  select count(*) into expected
  from public.items i
  where i.list_id = target_list_id;

  if supplied <> expected then
    return false;
  end if;

  select count(distinct x) into distinct_count
  from unnest(item_ids) as x;

  if distinct_count <> expected then
    return false;
  end if;

  select count(*) into matching
  from public.items i
  where i.list_id = target_list_id
    and i.id = any(item_ids);

  if matching <> expected then
    return false;
  end if;

  update public.items i
  set position = o.ord * 1000
  from unnest(item_ids) with ordinality as o(id, ord)
  where i.id = o.id
    and i.list_id = target_list_id;

  return true;
end;
$$;

revoke all on function public.share_list(uuid, text) from public, anon;
revoke all on function public.unshare_list(uuid, uuid) from public, anon;
revoke all on function public.reorder_items(uuid, uuid[]) from public, anon;
grant execute on function public.share_list(uuid, text) to authenticated;
grant execute on function public.unshare_list(uuid, uuid) to authenticated;
grant execute on function public.reorder_items(uuid, uuid[]) to authenticated;

comment on table public.lists is 'Lists. Private to the owner unless shared through list_shares; enforced by RLS.';
comment on table public.items is 'List items. Readable/writable by the list owner and collaborators; enforced by RLS.';
comment on table public.list_shares is 'Collaborator access to shared lists. Written only through share_list/unshare_list RPCs.';

-- Ask PostgREST to pick up the new columns, table and RPCs immediately.
notify pgrst, 'reload schema';
