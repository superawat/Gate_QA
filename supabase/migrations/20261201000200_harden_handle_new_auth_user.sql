-- Migration: 20261201000200_harden_handle_new_auth_user.sql
-- Description: Remediate [LOW / INFO-1] from plan/dec_26/1st_dec_security.md.
--
-- public.handle_new_auth_user() is a SECURITY DEFINER trigger function that
-- ran with `SET search_path TO 'public'`. A SECURITY DEFINER function with a
-- mutable search_path is the classic privilege-escalation shape: whatever the
-- caller's `search_path` resolution can be influenced to point at, runs with
-- the definer's privileges.
--
-- Hardening:
--   1. `SET search_path = ''` (empty) so every object is resolved explicitly.
--   2. Schema-qualify `public.profiles` and `pg_catalog.now()`.
--   3. Revoke EXECUTE from PUBLIC / anon / authenticated (trigger-only function;
--      no client role has any reason to call it directly).
--
-- `handle_user_tracker_updated_at()` already follows this pattern, so this
-- brings the last SECURITY DEFINER helper in line with it.

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles as p (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture')
  )
  on conflict (id) do update set
    email = excluded.email,
    full_name = coalesce(excluded.full_name, p.full_name),
    avatar_url = coalesce(excluded.avatar_url, p.avatar_url),
    updated_at = pg_catalog.now();
  return new;
end;
$$;

revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

-- Re-bind the auth.users trigger to the hardened definition (idempotent).
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert or update of email, raw_user_meta_data on auth.users
  for each row execute function public.handle_new_auth_user();

-- Verification: expect `search_path=` (empty) and no client-role EXECUTE grant.
select
  n.nspname as function_schema,
  p.proname as function_name,
  p.prosecdef as security_definer,
  p.proconfig as function_settings
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'handle_new_auth_user';
