-- Migration: 20261227000000_raise_user_progress_jsonb_bounds.sql
-- Description: Raise uncompressed JSONB size CHECK bounds on public.user_progress
--   so heavily active students are no longer blocked with SQLSTATE 23514.
--
--   Background (2026-12-27 live audit):
--   PostgreSQL evaluates pg_column_size(col) inside CHECK constraints on the
--   UNCOMPRESSED in-memory JSONB datum before TOAST compression (~6-8x).
--   As a result, students with 1,200-2,200 attempted questions (~101-245 KB on disk)
--   or 39+ mock tests (~81 KB on disk) crossed the DEC-323 caps (1 MB progress_records,
--   512 KB mock_history), silently freezing cloud backup for 16 users and driving
--   retry-loop egress to 3.00 / 5 GB.
--
--   New limits remain bounded against abuse while giving real students ample headroom:
--     - progress_records: 1 MB -> 8 MB (8,388,608 B uncompressed; ~1 MB TOASTed on disk)
--     - mock_history:     512 KB -> 4 MB (4,194,304 B uncompressed; ~0.5 MB TOASTed on disk)
--     - notes:            256 KB -> 1 MB (1,048,576 B uncompressed; current max is ~111 KB)

DO $$
BEGIN
  -- 1. public.user_progress.progress_records: 1 MB -> 8 MB
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'user_progress_progress_records_size_check'
      AND conrelid = 'public.user_progress'::regclass
  ) THEN
    ALTER TABLE public.user_progress
      DROP CONSTRAINT user_progress_progress_records_size_check;
  END IF;

  ALTER TABLE public.user_progress
    ADD CONSTRAINT user_progress_progress_records_size_check
    CHECK (pg_column_size(progress_records) <= 8388608) NOT VALID;
  ALTER TABLE public.user_progress
    VALIDATE CONSTRAINT user_progress_progress_records_size_check;

  -- 2. public.user_progress.mock_history: 512 KB -> 4 MB
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'user_progress_mock_history_size_check'
      AND conrelid = 'public.user_progress'::regclass
  ) THEN
    ALTER TABLE public.user_progress
      DROP CONSTRAINT user_progress_mock_history_size_check;
  END IF;

  ALTER TABLE public.user_progress
    ADD CONSTRAINT user_progress_mock_history_size_check
    CHECK (mock_history IS NULL OR pg_column_size(mock_history) <= 4194304) NOT VALID;
  ALTER TABLE public.user_progress
    VALIDATE CONSTRAINT user_progress_mock_history_size_check;

  -- 3. public.user_progress.notes: 256 KB -> 1 MB
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'user_progress_notes_size_check'
      AND conrelid = 'public.user_progress'::regclass
  ) THEN
    ALTER TABLE public.user_progress
      DROP CONSTRAINT user_progress_notes_size_check;
  END IF;

  ALTER TABLE public.user_progress
    ADD CONSTRAINT user_progress_notes_size_check
    CHECK (notes IS NULL OR pg_column_size(notes) <= 1048576) NOT VALID;
  ALTER TABLE public.user_progress
    VALIDATE CONSTRAINT user_progress_notes_size_check;
END $$;

