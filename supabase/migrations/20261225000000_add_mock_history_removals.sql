-- Migration: 20261225000000_add_mock_history_removals.sql
-- Adds nullable JSONB tombstone array for explicitly deleted mock test attempts.
-- Mirrors bookmark_removals (DEC-111): NULL is treated as empty for backward compatibility.
-- Includes 256 KB JSONB size bound matching 20261201000000_bound_jsonb_and_prune_sync_log.sql.

alter table public.user_progress
  add column if not exists mock_history_removals jsonb default null;

comment on column public.user_progress.mock_history_removals is
  'Mock test attempt IDs explicitly deleted by the user (tombstone set for union-merge)';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'user_progress_mock_history_removals_size_check'
      and conrelid = 'public.user_progress'::regclass
  ) then
    alter table public.user_progress
      add constraint user_progress_mock_history_removals_size_check
      check (mock_history_removals is null or pg_column_size(mock_history_removals) <= 262144) not valid;
    alter table public.user_progress
      validate constraint user_progress_mock_history_removals_size_check;
  end if;
end $$;

