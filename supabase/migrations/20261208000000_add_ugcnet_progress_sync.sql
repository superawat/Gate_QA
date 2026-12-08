-- Additive UGC NET CSE cloud backup columns on public.user_progress.
-- Attempt histories remain namespaced in progress_records.ugcnet.
-- Includes 512 KB JSONB size bounds matching 20261201000000_bound_jsonb_and_prune_sync_log.sql.

alter table public.user_progress
  add column if not exists ugcnet_solved jsonb not null default '[]'::jsonb,
  add column if not exists ugcnet_solved_removals jsonb,
  add column if not exists ugcnet_solved_timestamps jsonb,
  add column if not exists ugcnet_bookmarks jsonb not null default '[]'::jsonb,
  add column if not exists ugcnet_bookmark_removals jsonb;

comment on column public.user_progress.ugcnet_solved is
  'Canonical UGC NET CSE question IDs solved by the user';
comment on column public.user_progress.ugcnet_solved_removals is
  'UGC NET CSE question unsolve tombstones mapping question UID to removal epoch timestamp';
comment on column public.user_progress.ugcnet_solved_timestamps is
  'UGC NET CSE question solve timestamps mapping question UID to solve epoch timestamp';
comment on column public.user_progress.ugcnet_bookmarks is
  'Canonical UGC NET CSE question IDs bookmarked by the user';
comment on column public.user_progress.ugcnet_bookmark_removals is
  'UGC NET CSE question IDs explicitly unbookmarked by the user (tombstone set for union-merge)';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'user_progress_ugcnet_solved_size_check'
      and conrelid = 'public.user_progress'::regclass
  ) then
    alter table public.user_progress
      add constraint user_progress_ugcnet_solved_size_check
      check (ugcnet_solved is null or pg_column_size(ugcnet_solved) <= 524288) not valid;
    alter table public.user_progress
      validate constraint user_progress_ugcnet_solved_size_check;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'user_progress_ugcnet_solved_removals_size_check'
      and conrelid = 'public.user_progress'::regclass
  ) then
    alter table public.user_progress
      add constraint user_progress_ugcnet_solved_removals_size_check
      check (ugcnet_solved_removals is null or pg_column_size(ugcnet_solved_removals) <= 524288) not valid;
    alter table public.user_progress
      validate constraint user_progress_ugcnet_solved_removals_size_check;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'user_progress_ugcnet_solved_timestamps_size_check'
      and conrelid = 'public.user_progress'::regclass
  ) then
    alter table public.user_progress
      add constraint user_progress_ugcnet_solved_timestamps_size_check
      check (ugcnet_solved_timestamps is null or pg_column_size(ugcnet_solved_timestamps) <= 524288) not valid;
    alter table public.user_progress
      validate constraint user_progress_ugcnet_solved_timestamps_size_check;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'user_progress_ugcnet_bookmarks_size_check'
      and conrelid = 'public.user_progress'::regclass
  ) then
    alter table public.user_progress
      add constraint user_progress_ugcnet_bookmarks_size_check
      check (ugcnet_bookmarks is null or pg_column_size(ugcnet_bookmarks) <= 524288) not valid;
    alter table public.user_progress
      validate constraint user_progress_ugcnet_bookmarks_size_check;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'user_progress_ugcnet_bookmark_removals_size_check'
      and conrelid = 'public.user_progress'::regclass
  ) then
    alter table public.user_progress
      add constraint user_progress_ugcnet_bookmark_removals_size_check
      check (ugcnet_bookmark_removals is null or pg_column_size(ugcnet_bookmark_removals) <= 524288) not valid;
    alter table public.user_progress
      validate constraint user_progress_ugcnet_bookmark_removals_size_check;
  end if;
end $$;

