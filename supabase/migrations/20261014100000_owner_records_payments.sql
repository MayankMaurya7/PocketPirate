-- TEMPORARY: an owner may record a payment between two other members.
--
-- Migration 006 lets a member record a payment only when they are one of
-- the two parties: nobody records a payment between two others. Groups in
-- use have asked for the owner to be able to enter settlements the two
-- parties made between themselves (one person keeps the books for the
-- flat), so this relaxes the INSERT policy for owners only.
--
-- Everything else is unchanged: the recorder is still `created_by` (the
-- activity trail and "recorded by" stay honest), both parties must still
-- be current members, and editing / deleting a payment still follows
-- migration 012 (any member when edits are open to all, else only the two
-- parties — an owner who is not a party and not under an open policy
-- cannot correct what they recorded; the parties can).
--
-- Planned to be reverted once a proper "request a settlement / confirm"
-- flow exists. To roll back: drop the policy below and recreate 006's
-- `settlements_insert_party_member` (same predicate without the owner
-- branch).


-- ---------------------------------------------------------------------------
-- 1. Policy
-- ---------------------------------------------------------------------------

drop policy "settlements_insert_party_member" on public.settlements;

-- Allows: a member to record a payment they are a party to, or an OWNER to
-- record one between any two current members. `created_by` is always the
-- caller.
create policy "settlements_insert_party_or_owner_members"
  on public.settlements for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (
      from_user_id = (select auth.uid())
      or to_user_id = (select auth.uid())
      or private.is_group_owner(group_id, (select auth.uid()))
    )
    and private.is_group_member(group_id, from_user_id)
    and private.is_group_member(group_id, to_user_id)
  );


-- ---------------------------------------------------------------------------
-- 2. Self-check
-- ---------------------------------------------------------------------------

do $$
declare
  _policies integer;
begin
  select count(*)
  into   _policies
  from   pg_policies
  where  schemaname = 'public'
    and  tablename  = 'settlements';

  if _policies <> 4 then
    raise exception 'expected 4 policies on settlements, found %', _policies;
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename  = 'settlements'
      and policyname = 'settlements_insert_party_or_owner_members'
      and cmd = 'INSERT'
      and roles = '{authenticated}'
      and with_check like '%is_group_owner%'
  ) then
    raise exception 'settlements_insert_party_or_owner_members is missing or misconfigured';
  end if;

  if exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and policyname = 'settlements_insert_party_member'
  ) then
    raise exception 'old policy settlements_insert_party_member still exists';
  end if;

  -- The owner helper runs as the caller inside the policy (migration 002).
  if not has_function_privilege('authenticated', 'private.is_group_owner(uuid, uuid)', 'execute') then
    raise exception 'authenticated cannot execute private.is_group_owner';
  end if;

  if has_any_column_privilege('anon', 'public.settlements', 'insert')
     or has_any_column_privilege('anon', 'public.settlements', 'select')
  then
    raise exception 'anon must not touch settlements';
  end if;
end;
$$;
