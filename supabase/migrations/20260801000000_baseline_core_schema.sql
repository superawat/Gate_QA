-- Migration: 20260801000000_baseline_core_schema.sql
-- Description: Track the previously untracked baseline schema for the three
--              core user-data tables (LOW / INFO-1 in plan/dec_26/1st_dec_security.md):
--                * public.profiles      (1:1 mirror of auth.users)
--                * public.user_progress (practice state + cloud sync payload)
--                * public.sync_log      (append-only audit log)
--
-- Context: these tables were provisioned through the Supabase SQL dashboard
-- before migration tracking existed, so `supabase/migrations/` only held the
-- incremental `ALTER TABLE` patches. This migration records the base shape so a
-- fresh project can be rebuilt from the repository, while remaining a strict
-- no-op against the live project (everything is `if not exists` / guarded).
--
-- Later tracked migrations remain authoritative for their own columns
-- (aptitude/DA/ISRO ids, tombstones, size bounds, pruning trigger), so every
-- statement here is idempotent and safe to re-run.

-- ---------------------------------------------------------------------------
-- 1. public.profiles
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text,
  avatar_url text,
  created_at timestamptz default pg_catalog.now(),
  updated_at timestamptz default pg_catalog.now()
);

alter table public.profiles
  add column if not exists email text,
  add column if not exists full_name text,
  add column if not exists avatar_url text,
  add column if not exists created_at timestamptz default pg_catalog.now(),
  add column if not exists updated_at timestamptz default pg_catalog.now();

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_id_fkey'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_id_fkey
      foreign key (id) references auth.users (id) on delete cascade;
  end if;
end
$$;

comment on table public.profiles is 'Mirror of auth.users, provisioned by the on_auth_user_created trigger';

-- ---------------------------------------------------------------------------
-- 2. public.user_progress
-- ---------------------------------------------------------------------------
create table if not exists public.user_progress (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  bookmarks jsonb default '[]'::jsonb,
  notes jsonb default '{}'::jsonb,
  solved_questions jsonb default '[]'::jsonb,
  mock_history jsonb default '[]'::jsonb,
  data_version integer default 1,
  last_synced_at timestamptz default pg_catalog.now(),
  progress_records jsonb not null default '{"aptitude": {}, "standard": {}}'::jsonb
);

alter table public.user_progress
  add column if not exists bookmarks jsonb default '[]'::jsonb,
  add column if not exists notes jsonb default '{}'::jsonb,
  add column if not exists solved_questions jsonb default '[]'::jsonb,
  add column if not exists mock_history jsonb default '[]'::jsonb,
  add column if not exists data_version integer default 1,
  add column if not exists last_synced_at timestamptz default pg_catalog.now(),
  add column if not exists progress_records jsonb not null default '{"aptitude": {}, "standard": {}}'::jsonb;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'user_progress_pkey'
      and conrelid = 'public.user_progress'::regclass
  ) then
    alter table public.user_progress add constraint user_progress_pkey primary key (user_id);
  end if;
end
$$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'user_progress_user_id_fkey'
      and conrelid = 'public.user_progress'::regclass
  ) then
    alter table public.user_progress
      add constraint user_progress_user_id_fkey
      foreign key (user_id) references public.profiles (id) on delete cascade;
  end if;
end
$$;

comment on table public.user_progress is 'Authoritative cloud sync payload for solved questions, bookmarks, notes, mock history, and attempt records';
comment on column public.user_progress.solved_questions is 'Canonical GATE CSE question IDs solved by the user (JSONB array)';
comment on column public.user_progress.progress_records is 'Namespaced practice attempt records used for streaks and activity heatmaps';

-- ---------------------------------------------------------------------------
-- 3. public.sync_log
-- ---------------------------------------------------------------------------
create table if not exists public.sync_log (
  id bigserial primary key,
  user_id uuid references public.profiles (id) on delete cascade,
  action text not null,
  payload_snapshot jsonb,
  device_info text,
  created_at timestamptz default pg_catalog.now()
);

alter table public.sync_log
  add column if not exists user_id uuid references public.profiles (id) on delete cascade,
  add column if not exists action text,
  add column if not exists payload_snapshot jsonb,
  add column if not exists device_info text,
  add column if not exists created_at timestamptz default pg_catalog.now();

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'sync_log_pkey'
      and conrelid = 'public.sync_log'::regclass
  ) then
    alter table public.sync_log add constraint sync_log_pkey primary key (id);
  end if;
end
$$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'sync_log_user_id_fkey'
      and conrelid = 'public.sync_log'::regclass
  ) then
    alter table public.sync_log
      add constraint sync_log_user_id_fkey
      foreign key (user_id) references public.profiles (id) on delete cascade;
  end if;
end
$$;

comment on table public.sync_log is 'Append-only, per-user sync audit log (bounded by the pruning trigger in 20261201000000_bound_jsonb_and_prune_sync_log.sql)';

-- ---------------------------------------------------------------------------
-- 4. Row Level Security (private per-user data only)
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.user_progress enable row level security;
alter table public.sync_log enable row level security;

drop policy if exists "Users can read their own profile" on public.profiles;
create policy "Users can read their own profile"
  on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "Users can read their own progress" on public.user_progress;
drop policy if exists "Users can insert their own progress" on public.user_progress;
drop policy if exists "Users can update their own progress" on public.user_progress;

create policy "Users can read their own progress"
  on public.user_progress
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert their own progress"
  on public.user_progress
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their own progress"
  on public.user_progress
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can insert their own sync logs" on public.sync_log;
create policy "Users can insert their own sync logs"
  on public.sync_log
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 5. Least-privilege table grants (anon has no DML anywhere)
-- ---------------------------------------------------------------------------
revoke all on table public.user_progress, public.profiles, public.sync_log from public, anon, authenticated;
grant select, insert, update on table public.user_progress to authenticated;
grant select on table public.profiles to authenticated;
grant insert on table public.sync_log to authenticated;
