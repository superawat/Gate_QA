-- Migration: 20261201000000_bound_jsonb_and_prune_sync_log.sql
-- Description: Remediate [MEDIUM-1] (Unbounded Supabase JSONB Columns & Unlimited sync_log Growth).
--   1. Prunes legacy public.sync_log rows to at most 10 most recent entries per user and normalizes
--      any oversized legacy snapshots/metadata so constraints validate cleanly.
--   2. Adds idempotent PostgreSQL CHECK constraints capping pg_column_size(...) on all JSONB
--      columns and char_length(...) on text metadata columns across user_progress, user_tracker,
--      and sync_log.
--   3. Adds secondary indexes on public.sync_log(user_id, created_at DESC, id DESC) and
--      public.sync_log(created_at DESC).
--   4. Installs a hardened SECURITY DEFINER AFTER INSERT trigger (SET search_path = '') to
--      automatically retain only the latest 10 sync_log rows per user.

-- ---------------------------------------------------------------------------
-- 1. One-time cleanup & normalization of existing public.sync_log rows
-- ---------------------------------------------------------------------------
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY user_id
      ORDER BY created_at DESC NULLS LAST, id DESC
    ) AS rn
  FROM public.sync_log
)
DELETE FROM public.sync_log AS logs
USING ranked
WHERE logs.id = ranked.id
  AND ranked.rn > 10;

UPDATE public.sync_log
SET
  payload_snapshot = CASE
    WHEN payload_snapshot IS NOT NULL AND pg_column_size(payload_snapshot) > 8192
      THEN '{"legacy_truncated": true}'::jsonb
    ELSE payload_snapshot
  END,
  device_info = CASE
    WHEN device_info IS NOT NULL AND char_length(device_info) > 512
      THEN left(device_info, 512)
    ELSE device_info
  END,
  action = CASE
    WHEN char_length(action) > 64
      THEN left(action, 64)
    ELSE action
  END
WHERE (payload_snapshot IS NOT NULL AND pg_column_size(payload_snapshot) > 8192)
   OR (device_info IS NOT NULL AND char_length(device_info) > 512)
   OR char_length(action) > 64;

-- ---------------------------------------------------------------------------
-- 2. Idempotent CHECK constraints on user_progress, user_tracker, and sync_log
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  spec RECORD;
BEGIN
  FOR spec IN
    SELECT *
    FROM (
      VALUES
        -- public.user_progress
        ('public', 'user_progress', 'bookmarks',                  'user_progress_bookmarks_size_check',                  'bookmarks IS NULL OR pg_column_size(bookmarks) <= 262144'),
        ('public', 'user_progress', 'bookmark_removals',          'user_progress_bookmark_removals_size_check',          'bookmark_removals IS NULL OR pg_column_size(bookmark_removals) <= 262144'),
        ('public', 'user_progress', 'notes',                      'user_progress_notes_size_check',                      'notes IS NULL OR pg_column_size(notes) <= 262144'),
        ('public', 'user_progress', 'solved_questions',           'user_progress_solved_questions_size_check',           'solved_questions IS NULL OR pg_column_size(solved_questions) <= 524288'),
        ('public', 'user_progress', 'solved_removals',            'user_progress_solved_removals_size_check',            'solved_removals IS NULL OR pg_column_size(solved_removals) <= 524288'),
        ('public', 'user_progress', 'solved_timestamps',          'user_progress_solved_timestamps_size_check',          'solved_timestamps IS NULL OR pg_column_size(solved_timestamps) <= 524288'),
        ('public', 'user_progress', 'mock_history',               'user_progress_mock_history_size_check',               'mock_history IS NULL OR pg_column_size(mock_history) <= 524288'),
        ('public', 'user_progress', 'progress_records',           'user_progress_progress_records_size_check',           'pg_column_size(progress_records) <= 1048576'),
        ('public', 'user_progress', 'aptitude_solved',            'user_progress_aptitude_solved_size_check',            'pg_column_size(aptitude_solved) <= 1048576'),
        ('public', 'user_progress', 'aptitude_bookmarks',         'user_progress_aptitude_bookmarks_size_check',         'pg_column_size(aptitude_bookmarks) <= 524288'),
        ('public', 'user_progress', 'aptitude_bookmark_removals', 'user_progress_aptitude_bookmark_removals_size_check', 'aptitude_bookmark_removals IS NULL OR pg_column_size(aptitude_bookmark_removals) <= 524288'),
        ('public', 'user_progress', 'aptitude_solved_removals',   'user_progress_aptitude_solved_removals_size_check',   'aptitude_solved_removals IS NULL OR pg_column_size(aptitude_solved_removals) <= 1048576'),
        ('public', 'user_progress', 'aptitude_solved_timestamps', 'user_progress_aptitude_solved_timestamps_size_check', 'aptitude_solved_timestamps IS NULL OR pg_column_size(aptitude_solved_timestamps) <= 1048576'),
        ('public', 'user_progress', 'da_solved',                  'user_progress_da_solved_size_check',                  'pg_column_size(da_solved) <= 262144'),
        ('public', 'user_progress', 'da_bookmarks',               'user_progress_da_bookmarks_size_check',               'pg_column_size(da_bookmarks) <= 262144'),
        ('public', 'user_progress', 'da_bookmark_removals',       'user_progress_da_bookmark_removals_size_check',       'da_bookmark_removals IS NULL OR pg_column_size(da_bookmark_removals) <= 262144'),
        ('public', 'user_progress', 'da_solved_removals',         'user_progress_da_solved_removals_size_check',         'da_solved_removals IS NULL OR pg_column_size(da_solved_removals) <= 262144'),
        ('public', 'user_progress', 'da_solved_timestamps',       'user_progress_da_solved_timestamps_size_check',       'da_solved_timestamps IS NULL OR pg_column_size(da_solved_timestamps) <= 262144'),
        ('public', 'user_progress', 'isro_solved',                'user_progress_isro_solved_size_check',                'pg_column_size(isro_solved) <= 262144'),
        ('public', 'user_progress', 'isro_bookmarks',             'user_progress_isro_bookmarks_size_check',             'pg_column_size(isro_bookmarks) <= 262144'),
        ('public', 'user_progress', 'isro_bookmark_removals',     'user_progress_isro_bookmark_removals_size_check',     'isro_bookmark_removals IS NULL OR pg_column_size(isro_bookmark_removals) <= 262144'),
        ('public', 'user_progress', 'isro_solved_removals',       'user_progress_isro_solved_removals_size_check',       'isro_solved_removals IS NULL OR pg_column_size(isro_solved_removals) <= 262144'),
        ('public', 'user_progress', 'isro_solved_timestamps',     'user_progress_isro_solved_timestamps_size_check',     'isro_solved_timestamps IS NULL OR pg_column_size(isro_solved_timestamps) <= 262144'),

        -- public.user_tracker
        ('public', 'user_tracker',  'visible_columns',            'user_tracker_visible_columns_size_check',             'pg_column_size(visible_columns) <= 8192'),
        ('public', 'user_tracker',  'cse_theory',                 'user_tracker_cse_theory_size_check',                  'pg_column_size(cse_theory) <= 262144'),
        ('public', 'user_tracker',  'cse_revisions',              'user_tracker_cse_revisions_size_check',               'pg_column_size(cse_revisions) <= 262144'),
        ('public', 'user_tracker',  'cse_custom_fields',          'user_tracker_cse_custom_fields_size_check',           'pg_column_size(cse_custom_fields) <= 262144'),
        ('public', 'user_tracker',  'cse_notes',                  'user_tracker_cse_notes_size_check',                   'pg_column_size(cse_notes) <= 262144'),
        ('public', 'user_tracker',  'da_theory',                  'user_tracker_da_theory_size_check',                   'pg_column_size(da_theory) <= 262144'),
        ('public', 'user_tracker',  'da_revisions',               'user_tracker_da_revisions_size_check',                'pg_column_size(da_revisions) <= 262144'),
        ('public', 'user_tracker',  'da_custom_fields',           'user_tracker_da_custom_fields_size_check',            'pg_column_size(da_custom_fields) <= 262144'),
        ('public', 'user_tracker',  'da_notes',                   'user_tracker_da_notes_size_check',                    'pg_column_size(da_notes) <= 262144'),
        ('public', 'user_tracker',  'exam_date_cse',              'user_tracker_exam_date_cse_length_check',             'char_length(exam_date_cse) <= 32'),
        ('public', 'user_tracker',  'exam_date_da',               'user_tracker_exam_date_da_length_check',              'char_length(exam_date_da) <= 32'),

        -- public.sync_log
        ('public', 'sync_log',      'payload_snapshot',           'sync_log_payload_snapshot_size_check',                'payload_snapshot IS NULL OR pg_column_size(payload_snapshot) <= 8192'),
        ('public', 'sync_log',      'device_info',                'sync_log_device_info_length_check',                   'device_info IS NULL OR char_length(device_info) <= 512'),
        ('public', 'sync_log',      'action',                     'sync_log_action_length_check',                        'char_length(action) <= 64')
    ) AS t(schema_name, table_name, column_name, constraint_name, check_expr)
  LOOP
    -- Guard both column existence (e.g. if optional track migrations have not yet run)
    -- and constraint existence so the migration is safely idempotent.
    IF EXISTS (
      SELECT 1
      FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = spec.schema_name
        AND c.relname = spec.table_name
        AND a.attname = spec.column_name
        AND a.attnum > 0
        AND NOT a.attisdropped
    ) AND NOT EXISTS (
      SELECT 1
      FROM pg_constraint con
      JOIN pg_class c ON c.oid = con.conrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = spec.schema_name
        AND c.relname = spec.table_name
        AND con.conname = spec.constraint_name
    ) THEN
      EXECUTE format(
        'ALTER TABLE %I.%I ADD CONSTRAINT %I CHECK (%s)',
        spec.schema_name,
        spec.table_name,
        spec.constraint_name,
        spec.check_expr
      );
    END IF;
  END LOOP;
END
$$;

-- ---------------------------------------------------------------------------
-- 3. Secondary indexes on public.sync_log for O(1) per-user retention pruning
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS sync_log_user_id_created_at_idx
  ON public.sync_log (user_id, created_at DESC NULLS LAST, id DESC);

CREATE INDEX IF NOT EXISTS sync_log_created_at_idx
  ON public.sync_log (created_at DESC);

-- ---------------------------------------------------------------------------
-- 4. Automatic per-user sync_log retention trigger (retains latest 10 rows/user)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prune_user_sync_log()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.user_id IS NULL THEN
    RETURN NEW;
  END IF;

  DELETE FROM public.sync_log
  WHERE id IN (
    SELECT id
    FROM public.sync_log
    WHERE user_id = NEW.user_id
    ORDER BY created_at DESC NULLS LAST, id DESC
    OFFSET 10
  );

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prune_user_sync_log() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_prune_user_sync_log ON public.sync_log;
CREATE TRIGGER trg_prune_user_sync_log
  AFTER INSERT ON public.sync_log
  FOR EACH ROW
  EXECUTE FUNCTION public.prune_user_sync_log();
