# GateQA Database and Cloud Sync

This document describes how GateQA uses Supabase for optional authentication, cloud backup, and multi-device synchronization. GateQA remains local-first: the application works without an account and local browser storage remains the immediate source of truth for the UI.

## High-level flow

```text
Guest or signed-in user
        |
        v
localStorage (instant reads/writes, offline support)
        |
        | Google OAuth session
        v
Supabase Auth (auth.users)
        |
        v
public.profiles + public.user_progress + public.user_tracker + public.sync_log
```

Cloud synchronization is a backup and cross-device layer. A network or Supabase failure must not prevent normal local practice.

## Live schema verification

The live Supabase project (`gateqa`, ref `mzulvslowjolwdqfldqo`, region `ap-southeast-1`, PostgreSQL `17.6.1.155`, status `ACTIVE_HEALTHY`) was re-verified directly via read-only Supabase MCP metadata queries and advisors on **2026-12-25**. The captured metadata is retained under [`supabase/db-schema/`](../supabase/db-schema/):

- [**`applied-migrations.md`**](../supabase/db-schema/applied-migrations.md) — Relation check for `supabase_migrations.schema_migrations` (`null`) vs. the 12 local migration files reflected in the live schema.
- [**`schema.md`**](../supabase/db-schema/schema.md) — Table columns (6 / 32 / 19 / 6), ordinal positions, defaults, PK/FK/CHECK constraints, indexes, row counts/sizes, and RLS flags.
- [**`policies-and-grants.md`**](../supabase/db-schema/policies-and-grants.md) — Active RLS policies (`USING` and `WITH CHECK`) and live role-level table grants.
- [**`jsonb-contracts.md`**](../supabase/db-schema/jsonb-contracts.md) — JSONB column definitions, `pg_column_size(...)` bounds, and live `progress_records` keys.
- [**`extensions-and-views.md`**](../supabase/db-schema/extensions-and-views.md) — Installed PostgreSQL extensions (7) and database views (5).
- [**`functions-and-triggers.md`**](../supabase/db-schema/functions-and-triggers.md) — Live `public` functions, `SECURITY DEFINER` / `search_path` posture, ACLs, and active triggers (including `auth.users`).

Verified public tables (RLS enabled and **not** forced on all four: `relrowsecurity = true`, `relforcerowsecurity = false`):

- `public.profiles` — `6` columns, `1,280` rows (`376 kB` total)
- `public.user_progress` — `32` columns, `1,277` rows (`21 MB` total; heap `1,560 kB`, indexes `56 kB`, remainder TOASTed JSONB)
- `public.user_tracker` — `19` columns, `1,137` rows (`1,344 kB` total)
- `public.sync_log` — `6` columns, `5,706` rows (`36 MB` total; heap `29 MB`, indexes `7,176 kB`, max `10` rows/user)

All foreign keys enforce `ON DELETE CASCADE`, and all **45 `CHECK` constraints** (`29` on `user_progress`, `13` on `user_tracker`, `3` on `sync_log`) plus `4` PKs and `4` FKs are validated (`convalidated = true`).

The hosted project does not contain `supabase_migrations.schema_migrations` (`to_regclass` returns `null`; Supabase MCP `list_migrations` returns `[]`). Do not create that table retroactively; verify schema state against catalog metadata instead. All **12** local SQL migrations under `supabase/migrations/` are reflected in the live schema, with one function-level drift noted in [Advisors & Live Drift](#live-advisors--drift-2026-12-25) below (`public.handle_user_tracker_updated_at()`).

---

## Free-Tier Resource Usage & Quota Audit

> **Database Size & Table Stats**: Live SQL inspection on `2026-12-25` (`pg_database_size`)  
> **Dashboard-only Quotas (Log Ingestion, Egress, MAU, File Storage)**: Last dashboard-inspected `2026-09-26` (DEC-139) — not directly readable via SQL  
> **Plan**: Supabase Free Tier (\$0/mo)  
> **Status**: Healthy & Well Within Limits

| Resource Metric | Current Usage | Free Tier Limit | Utilization | Headroom / Remaining | Source / As Of |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Database Size** | `88 MB` (`92,531,859 B`) | `500 MB` | **17.6%** | `412 MB` remaining | Live SQL (`2026-12-25`) |
| **Log Ingestion** | `0.63 GB (630 MB)` | `1.00 GB` | **63.0%** | `370 MB` remaining (grace period through early 2027) | Dashboard (`2026-09-26`, DEC-139) |
| **Egress (Network)** | `0.56 GB (560 MB)` | `5.00 GB` | **11.2%** | `4.44 GB` remaining | Dashboard (`2026-09-26`, DEC-139) |
| **Monthly Active Users (MAU)** | `270–332` | `50,000` | **~0.6%** | `49,600+` MAUs remaining | Dashboard (`2026-09-26`, DEC-139) |
| **File Storage** | `0 GB` | `1.00 GB` | **0.0%** | `1.00 GB` remaining | Dashboard (`2026-09-26`, DEC-139) |

### Live Table Footprint (`2026-12-25`)

| Table | Exact Rows | Total Size | Heap Size | Index Size | Dead Tuples | Last Autovacuum (UTC) |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| `public.profiles` | `1,280` | `376 kB` | `272 kB` | `64 kB` | `48` | `2026-12-19 05:49` |
| `public.user_progress` | `1,277` | `21 MB` | `1,560 kB` | `56 kB` | `274` | `2026-12-25 06:16` |
| `public.user_tracker` | `1,137` | `1,344 kB` | `560 kB` | `64 kB` | `57` | `2026-12-20 05:35` |
| `public.sync_log` | `5,706` | `36 MB` | `29 MB` | `7,176 kB` | `1,169` | `2026-12-24 07:17` |

> **Note on `sync_log` Footprint**: Although the pruning trigger is actively enforcing `max(rows per user) = 10`, `sync_log` currently accounts for `36 MB` (heap `29 MB` + `7,176 kB` across 4 indexes) largely because of historical large pre-DEC-323 rows (`oldest = 2026-08-10 00:45 UTC`) and index overhead. Reclaiming free pages via maintenance or removing redundant indexes is optional since total DB size is only `88 MB / 500 MB` (`17.6%`).

### Architectural Guardrails Maintaining Free-Tier Health

1. **Local-First Architecture**: App reads/writes to `localStorage` (0 ms); Supabase is only contacted for optional cross-device backup.
2. **Debounced & Throttled Sync (DEC-139)**: Writes are debounced by `750 ms` (`SYNC_DEBOUNCE_MS`) and throttled to at most 1 routine sync per `120 s` (`MIN_SYNC_INTERVAL_MS = 120_000`) per user in `src/contexts/AuthContext.jsx`.
3. **Persistent Sync Metadata & Conditional Table Syncing (DEC-139)**: Timestamps in `localStorage` (`gateqa_sync_meta`) track local updates and sync success per table. Sync requests only fetch and upsert `user_progress` when progress is dirty, and only contact `user_tracker` when the syllabus checklist is dirty.
4. **Cross-Tab Sync Deduplication (DEC-139)**: `BroadcastChannel("gateqa_sync_channel")` and `storage` event fallback cancel redundant concurrent sync timers across multiple open tabs.
5. **Sampled Audit Logging (DEC-139) & Row Pruning (DEC-323)**: `sync_log` writes are reduced to 100% on failure/first-login-merge and ~1% on routine successes, and `trg_prune_user_sync_log` caps stored rows at `10` per user.
6. **Bounded Payloads**: `CHECK` constraints enforce `pg_column_size(...)` limits across all JSONB columns on `user_progress`, `user_tracker`, and `sync_log`; raw question shards remain static assets on GitHub Pages / CDN.
7. **Zero Live Database Queries on Normal Navigation**: Navigating questions, filter tables, and tracker pages consumes `0` database queries and `0` live database bandwidth.

---

## Supabase tables

### `auth.users`

Managed by Supabase Auth. Google OAuth creates the authenticated user and supplies the UUID used as the owner key in the public tables.

### `public.profiles`

One profile row per authenticated user (`6` columns, `1,280` rows live).

| Column | Type | Nullable | Default | Purpose |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `uuid` | **No** | null | Primary Key; Foreign Key referencing `auth.users(id) ON DELETE CASCADE` |
| `email` | `text` | **No** | null | Account email address |
| `full_name` | `text` | Yes | null | Google display name or edited name |
| `avatar_url` | `text` | Yes | null | Google profile image URL |
| `created_at` | `timestamptz` | Yes | `now()` | Audit creation timestamp |
| `updated_at` | `timestamptz` | Yes | `now()` | Audit update timestamp |

Every Auth user must have a matching profile row because `user_progress.user_id`, `user_tracker.user_id`, and `sync_log.user_id` reference `profiles.id`. The database trigger `on_auth_user_created` (executing `public.handle_new_auth_user()`) creates or updates that profile from Auth metadata.

### `public.user_progress`

One row per user containing the cloud backup (`32` columns, `1,277` rows live). `user_id` is both the primary key and the owner reference.

| # | Column | Type | Nullable | Default | Size Bound (`CHECK`) | Purpose |
| ---: | :--- | :--- | :---: | :--- | ---: | :--- |
| 1 | `user_id` | `uuid` | **No** | null | — | Primary Key; references `public.profiles(id) ON DELETE CASCADE` |
| 2 | `bookmarks` | `jsonb` | Yes | `'[]'::jsonb` | `<= 262,144 B` (256 KB) | Saved GATE CSE question IDs array |
| 3 | `notes` | `jsonb` | Yes | `'{}'::jsonb` | `<= 1,048,576 B` (1 MB) | User study notes keyed by question ID (raised in DEC-466) |
| 4 | `solved_questions` | `jsonb` | Yes | `'[]'::jsonb` | `<= 524,288 B` (512 KB) | Canonical GATE CSE solved question IDs array |
| 5 | `mock_history` | `jsonb` | Yes | `'[]'::jsonb` | `<= 4,194,304 B` (4 MB) | Completed mock test attempts history (raised in DEC-466) |
| 6 | `data_version` | `integer` | Yes | `1` | — | Payload format version for schema migrations |
| 7 | `last_synced_at` | `timestamptz` | Yes | `now()` | — | Timestamp of last successful cloud write |
| 8 | `progress_records` | `jsonb` | **No** | `'{"aptitude": {}, "standard": {}}'::jsonb` | `<= 8,388,608 B` (8 MB) | Namespaced practice-attempt timelines and fallback bags (raised in DEC-466; see live keys below) |
| 9 | `aptitude_solved` | `jsonb` | **No** | `'[]'::jsonb` | `<= 1,048,576 B` (1 MB) | Canonical Aptitude solved question IDs array |
| 10 | `aptitude_bookmarks` | `jsonb` | **No** | `'[]'::jsonb` | `<= 524,288 B` (512 KB) | Canonical Aptitude bookmarked question IDs array |
| 11 | `da_solved` | `jsonb` | **No** | `'[]'::jsonb` | `<= 262,144 B` (256 KB) | Canonical GATE DA solved question IDs array |
| 12 | `da_bookmarks` | `jsonb` | **No** | `'[]'::jsonb` | `<= 262,144 B` (256 KB) | Canonical GATE DA bookmarked question IDs array |
| 13 | `bookmark_removals` | `jsonb` | Yes | `null` | `<= 262,144 B` (256 KB) | Tombstone set of explicitly unbookmarked GATE CSE IDs (DEC-111) |
| 14 | `aptitude_bookmark_removals` | `jsonb` | Yes | `null` | `<= 524,288 B` (512 KB) | Tombstone set of explicitly unbookmarked Aptitude IDs (DEC-111) |
| 15 | `da_bookmark_removals` | `jsonb` | Yes | `null` | `<= 262,144 B` (256 KB) | Tombstone set of explicitly unbookmarked GATE DA IDs (DEC-111) |
| 16 | `solved_removals` | `jsonb` | Yes | `null` | `<= 524,288 B` (512 KB) | GATE CSE unsolve tombstones `{ [uid]: epochMs }` (`20260917000000`) |
| 17 | `solved_timestamps` | `jsonb` | Yes | `null` | `<= 524,288 B` (512 KB) | GATE CSE solve timestamps `{ [uid]: epochMs }` (`20260917000000`) |
| 18 | `aptitude_solved_removals` | `jsonb` | Yes | `null` | `<= 1,048,576 B` (1 MB) | Aptitude unsolve tombstones `{ [uid]: epochMs }` (`20260917000000`) |
| 19 | `aptitude_solved_timestamps` | `jsonb` | Yes | `null` | `<= 1,048,576 B` (1 MB) | Aptitude solve timestamps `{ [uid]: epochMs }` (`20260917000000`) |
| 20 | `da_solved_removals` | `jsonb` | Yes | `null` | `<= 262,144 B` (256 KB) | GATE DA unsolve tombstones `{ [uid]: epochMs }` (`20260917000000`) |
| 21 | `da_solved_timestamps` | `jsonb` | Yes | `null` | `<= 262,144 B` (256 KB) | GATE DA solve timestamps `{ [uid]: epochMs }` (`20260917000000`) |
| 22 | `isro_solved` | `jsonb` | **No** | `'[]'::jsonb` | `<= 262,144 B` (256 KB) | Canonical ISRO CS solved question IDs array (`20261123091644`) |
| 23 | `isro_solved_removals` | `jsonb` | Yes | `null` | `<= 262,144 B` (256 KB) | ISRO CS unsolve tombstones `{ [uid]: epochMs }` |
| 24 | `isro_solved_timestamps` | `jsonb` | Yes | `null` | `<= 262,144 B` (256 KB) | ISRO CS solve timestamps `{ [uid]: epochMs }` |
| 25 | `isro_bookmarks` | `jsonb` | **No** | `'[]'::jsonb` | `<= 262,144 B` (256 KB) | Canonical ISRO CS bookmarked question IDs array |
| 26 | `isro_bookmark_removals` | `jsonb` | Yes | `null` | `<= 262,144 B` (256 KB) | Tombstone set of explicitly unbookmarked ISRO CS IDs |
| 27 | `ugcnet_solved` | `jsonb` | **No** | `'[]'::jsonb` | `<= 524,288 B` (512 KB) | Canonical UGC NET CSE solved question IDs array (DEC-354, `20261208000000`) |
| 28 | `ugcnet_solved_removals` | `jsonb` | Yes | `null` | `<= 524,288 B` (512 KB) | UGC NET CSE unsolve tombstones `{ [uid]: epochMs }` |
| 29 | `ugcnet_solved_timestamps` | `jsonb` | Yes | `null` | `<= 524,288 B` (512 KB) | UGC NET CSE solve timestamps `{ [uid]: epochMs }` |
| 30 | `ugcnet_bookmarks` | `jsonb` | **No** | `'[]'::jsonb` | `<= 524,288 B` (512 KB) | Canonical UGC NET CSE bookmarked question IDs array |
| 31 | `ugcnet_bookmark_removals` | `jsonb` | Yes | `null` | `<= 524,288 B` (512 KB) | Tombstone set of explicitly unbookmarked UGC NET CSE IDs |
| 32 | `mock_history_removals` | `jsonb` | Yes | `null` | `<= 262,144 B` (256 KB) | Tombstone array of explicitly deleted mock test attempt IDs (`20261225000000`) |

All 29 JSONB size `CHECK` constraints are validated (`convalidated = true`). For nullable columns (except the `isro_*` NOT NULL columns), the check allows `NULL`; client code treats `null` or missing removal columns as empty sets/maps.

Distinct top-level keys observed live in `progress_records` (`2026-12-25`):

- Active namespaces & state: `standard`, `aptitude`, `da`, `isro`, `ugcnet`, `streak_freeze`
- Legacy/Tier-2/3 fallback keys retained from older clients or fallback upserts: `da_solved`, `da_bookmarks`, `da_bookmark_removals`, `da_solved_removals`, `da_solved_timestamps`

All **13** local SQL migrations under `supabase/migrations/` are reflected in the live schema, including `20261123091644_add_isro_progress_sync.sql`, `20261201000000_bound_jsonb_and_prune_sync_log.sql`, `20261201000200_harden_handle_new_auth_user.sql`, `20261208000000_add_ugcnet_progress_sync.sql`, `20261225000000_add_mock_history_removals.sql`, and `20261227000000_raise_user_progress_jsonb_bounds.sql` (DEC-466). The application calls `upsert()` for this table, so the `authenticated` role needs `SELECT`, `INSERT`, and `UPDATE` access for rows it owns.

### `public.sync_log`

Append-only audit records for synchronization events (`6` columns, `5,706` rows live; oldest `2026-08-10 00:45 UTC`, newest `2026-12-25 17:51 UTC`, max `10` rows/user).

| Column | Type | Nullable | Default | Bound (`CHECK`) | Purpose |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `bigint` | **No** | `nextval('sync_log_id_seq'::regclass)` | — | Log identity (Primary Key) |
| `user_id` | `uuid` | Yes | null | — | Owning user (`ON DELETE CASCADE`) |
| `action` | `text` | **No** | null | `char_length(action) <= 64` | `first_login_merge`, `incremental_sync`, or `sync_failed` |
| `payload_snapshot` | `jsonb` | Yes | null | `NULL` or `pg_column_size <= 8,192 B` | Lightweight count summary: `{ summaryVersion, solvedCount, bookmarkCount, notesCount, mockCount, standardProgressCount, aptitudeProgressCount, daProgressCount, isroProgressCount, ugcnetProgressCount }` (or bounded failure metadata `{ stage, error, errorCode }`) |
| `device_info` | `text` | Yes | null | `NULL` or `char_length <= 512` | Browser user-agent and platform metadata |
| `created_at` | `timestamptz` | Yes | `now()` | — | Timestamp of audit entry |

> **Sampled Logging (DEC-139) & Bounded Retention (DEC-323)**: To conserve API Gateway requests and Supabase Log Ingestion quotas, `sync_log` writes are sampled. 100% of failed syncs (`sync_failed`) and initial `first_login_merge` actions are logged for diagnostic auditing. Routine `incremental_sync` successes are sampled at ~1% (`defaultSyncLogSampler`). Inserts are wrapped in defensive `try / catch` so server logging errors never block client operations. Client inserts via `buildBoundedSyncLogEntry()` clamp `device_info` (≤ 512 chars), `action` (≤ 64 chars), `error` (≤ 500 chars), and `payload_snapshot` (≤ 8,192 B). Trigger `trg_prune_user_sync_log` (live and verified: `max_per_user = 10`) retains at most 10 rows per user. The client application never reads from this table.

### `public.user_tracker`

One row per user containing preparation tracker state (`19` columns, `1,137` rows live): theory checkboxes, bounded revision summaries, custom columns (Mock/Priority/Marks), topic notes, and timer preferences.

> **Important**: Practice PYQ history, attempt timelines, and solved question IDs are **NOT** stored here (they live in `user_progress`). The Tracker derives all PYQ attempt counts, coverage percentages, and accuracy metrics in-memory at runtime.

| # | Column | Type | Nullable | Default | Bound (`CHECK`) | Purpose |
| ---: | :--- | :--- | :---: | :--- | :--- | :--- |
| 1 | `user_id` | `uuid` | **No** | null | — | Primary Key; references `public.profiles(id) ON DELETE CASCADE` |
| 2 | `active_track` | `text` | **No** | `'cse'::text` | `IN ('cse', 'da')` | Active syllabus track |
| 3 | `exam_date_cse` | `text` | **No** | `'2027-02-06'::text` | `char_length <= 32` | Configured target GATE CSE date string |
| 4 | `exam_date_da` | `text` | **No** | `'2027-02-07'::text` | `char_length <= 32` | Configured target GATE DA date string |
| 5 | `countdown_display_mode` | `text` | **No** | `'hero'::text` | `IN ('hero', 'compact', 'hidden')` | Countdown display mode |
| 6 | `show_countdown_widget` | `boolean` | **No** | `true` | — | Whether the countdown widget is enabled |
| 7 | `visible_columns` | `jsonb` | **No** | `'[]'::jsonb` | `pg_column_size <= 8,192 B` | Enabled custom columns in hierarchical table |
| 8 | `cse_theory` | `jsonb` | **No** | `'{}'::jsonb` | `pg_column_size <= 262,144 B` | CSE Theory completion map `{ [nodeId]: { isCompleted, completedAt, updatedAt } }` (LWW per node, DEC-346) |
| 9 | `cse_revisions` | `jsonb` | **No** | `'{}'::jsonb` | `pg_column_size <= 262,144 B` | Bounded CSE revision summary map `{ [nodeId]: { lastRevisedAt, lastSessionAccuracy, totalRevisionCount } }` |
| 10 | `cse_custom_fields` | `jsonb` | **No** | `'{}'::jsonb` | `pg_column_size <= 262,144 B` | Custom column values per node `{ [nodeId]: { mock, mockCount, priority, marks, target, remarks } }` |
| 11 | `cse_notes` | `jsonb` | **No** | `'{}'::jsonb` | `pg_column_size <= 262,144 B` | Topic notes with LWW timestamp & `isDeleted` tombstone |
| 12 | `da_theory` | `jsonb` | **No** | `'{}'::jsonb` | `pg_column_size <= 262,144 B` | DA Theory completion map `{ [nodeId]: { isCompleted, completedAt, updatedAt } }` (LWW per node, DEC-346) |
| 13 | `da_revisions` | `jsonb` | **No** | `'{}'::jsonb` | `pg_column_size <= 262,144 B` | Bounded DA revision summary map |
| 14 | `da_custom_fields` | `jsonb` | **No** | `'{}'::jsonb` | `pg_column_size <= 262,144 B` | Custom column values per node |
| 15 | `da_notes` | `jsonb` | **No** | `'{}'::jsonb` | `pg_column_size <= 262,144 B` | Topic notes with LWW timestamp & `isDeleted` tombstone |
| 16 | `data_version` | `integer` | **No** | `1` | — | Schema payload format version |
| 17 | `created_at` | `timestamptz` | **No** | `timezone('utc'::text, now())` | — | Creation timestamp |
| 18 | `updated_at` | `timestamptz` | **No** | `timezone('utc'::text, now())` | — | Auto-updated via `set_user_tracker_timestamp` trigger |
| 19 | `last_synced_at` | `timestamptz` | **No** | `timezone('utc'::text, now())` | — | Timestamp of last successful cloud write |

---

## Indexes (`public`, `2026-12-25`)

| Table | Index Name | Definition | Notes |
| :--- | :--- | :--- | :--- |
| `public.profiles` | `profiles_pkey` | `UNIQUE btree (id)` | Primary key |
| `public.user_progress` | `user_progress_pkey` | `UNIQUE btree (user_id)` | Primary key |
| `public.user_tracker` | `user_tracker_pkey` | `UNIQUE btree (user_id)` | Primary key |
| `public.sync_log` | `sync_log_pkey` | `UNIQUE btree (id)` | Primary key |
| `public.sync_log` | `sync_log_user_id_idx` | `btree (user_id)` | Prefix redundant with `sync_log_user_id_created_at_idx` |
| `public.sync_log` | `sync_log_user_id_created_at_idx` | `btree (user_id, created_at DESC NULLS LAST, id DESC)` | Supports `prune_user_sync_log()` trigger |
| `public.sync_log` | `sync_log_created_at_idx` | `btree (created_at DESC)` | Flagged `0005_unused_index` (INFO) by Performance Advisor |

---

## Installed Extensions & Views

Verified active extensions (`7`) and views (`5`) on `2026-12-25`:

### Extensions
- `hypopg` (`1.4.1`, `extensions`) — Hypothetical indexes for PostgreSQL
- `index_advisor` (`0.2.0`, `extensions`) — Query index advisor
- `pg_stat_statements` (`1.11`, `extensions`) — Planning and execution statistics tracking
- `pgcrypto` (`1.3`, `extensions`) — Cryptographic functions
- `plpgsql` (`1.0`, `pg_catalog`) — PL/pgSQL procedural language
- `supabase_vault` (`0.3.1`, `vault`) — Supabase Vault secrets management
- `uuid-ossp` (`1.1`, `extensions`) — Universally unique identifier generators

### Views
- `extensions.hypopg_hidden_indexes`, `extensions.hypopg_list_indexes`
- `extensions.pg_stat_statements`, `extensions.pg_stat_statements_info`
- `vault.decrypted_secrets`

---

## Relationships

```text
auth.users.id
    |
    +--> public.profiles.id (ON DELETE CASCADE)
              |
              +--> public.user_progress.user_id (ON DELETE CASCADE)
              |
              +--> public.user_tracker.user_id (ON DELETE CASCADE)
              |
              +--> public.sync_log.user_id (ON DELETE CASCADE)
```

All foreign keys enforce `ON DELETE CASCADE` so deleting an Auth user removes the associated profile, progress, tracker state, and audit rows.

---

## Row Level Security & Policies

RLS is enabled (`relrowsecurity = true`, `relforcerowsecurity = false`) on every public user-data table. Ownership is checked with the authenticated JWT subject:

```sql
(select auth.uid()) = user_id
```

### Verified Active Policies (`2026-12-25`)

| Table | Policy Name | Command | Role | Expression |
| :--- | :--- | :---: | :--- | :--- |
| `public.profiles` | Users can read their own profile | `SELECT` | `authenticated` | `USING ((SELECT auth.uid()) = id)` |
| `public.sync_log` | Users can insert their own sync logs | `INSERT` | `authenticated` | `WITH CHECK ((SELECT auth.uid()) = user_id)` |
| `public.user_progress` | Users can insert their own progress | `INSERT` | `authenticated` | `WITH CHECK ((SELECT auth.uid()) = user_id)` |
| `public.user_progress` | Users can read their own progress | `SELECT` | `authenticated` | `USING ((SELECT auth.uid()) = user_id)` |
| `public.user_progress` | Users can update their own progress | `UPDATE` | `authenticated` | `USING ((SELECT auth.uid()) = user_id)`<br>`WITH CHECK ((SELECT auth.uid()) = user_id)` |
| `public.user_tracker` | Users can read own tracker data | `SELECT` | `authenticated` | `USING ((SELECT auth.uid()) = user_id)` |
| `public.user_tracker` | Users can insert own tracker data | `INSERT` | `authenticated` | `WITH CHECK ((SELECT auth.uid()) = user_id)` |
| `public.user_tracker` | Users can update own tracker data | `UPDATE` | `authenticated` | `USING ((SELECT auth.uid()) = user_id)`<br>`WITH CHECK ((SELECT auth.uid()) = user_id)` |
| `public.user_tracker` | Users can delete own tracker data | `DELETE` | `authenticated` | `USING ((SELECT auth.uid()) = user_id)` |

### Live Role Grants (`information_schema.role_table_grants`, `2026-12-25`)
- `anon`: **Zero** grants on any public table (`profiles`, `user_progress`, `user_tracker`, `sync_log`).
- `authenticated`:
  - `public.profiles`: `SELECT`
  - `public.user_progress`: `INSERT, SELECT, UPDATE`
  - `public.sync_log`: `INSERT`
  - `public.user_tracker`: `DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE` *(broader than DML-only; candidate to revoke `REFERENCES, TRIGGER, TRUNCATE` for strict least privilege)*
- `postgres` & `service_role`: Full administrative privileges (`DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE`).

---

## Database Functions, Triggers & Security Hardening

### 1. `public.handle_new_auth_user()` — Hardened (Live Verified)
- **Migration**: `supabase/migrations/20261201000200_harden_handle_new_auth_user.sql` (alongside baseline `20260801000000_baseline_core_schema.sql`).
- **Trigger**: `on_auth_user_created` on `auth.users` (`AFTER INSERT OR UPDATE OF email, raw_user_meta_data`).
- **Security**: `SECURITY DEFINER`, `SET search_path = ''`, schema-qualified `public.profiles` and `pg_catalog.now()`.
- **ACL**: `{postgres=X/postgres,service_role=X/postgres}` (`PUBLIC`, `anon`, and `authenticated` revoked).

### 2. `public.prune_user_sync_log()` — Hardened (Live Verified)
- **Migration**: `supabase/migrations/20261201000000_bound_jsonb_and_prune_sync_log.sql`.
- **Trigger**: `trg_prune_user_sync_log` on `public.sync_log` (`AFTER INSERT`, `FOR EACH ROW`). Retains at most `10` rows per `user_id` via `sync_log_user_id_created_at_idx` (verified live: `sync_log_max_per_user = 10`).
- **Security**: `SECURITY DEFINER`, `SET search_path = ''`.
- **ACL**: `{postgres=X/postgres,service_role=X/postgres}` (`PUBLIC`, `anon`, and `authenticated` revoked).

### 3. `public.handle_user_tracker_updated_at()` — Live Drift Detected
- **Trigger**: `set_user_tracker_timestamp` on `public.user_tracker` (`BEFORE UPDATE`, `FOR EACH ROW`).
- **Security**: `SECURITY INVOKER` (`security_definer = false`).
- **Live State vs. Repo**: While local `supabase/migrations/20260901_user_tracker.sql` declares `SET search_path = ''` and `pg_catalog.timezone('utc'::text, pg_catalog.now())`, the **hosted DB function currently has `proconfig = null`** and unqualified `timezone('utc'::text, now())`, with default execute ACL `{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}`. Re-running the hardened `CREATE OR REPLACE FUNCTION` block will clear the Security Advisor warning.

### Live Advisors & Drift (`2026-12-25`)

| Advisor | Level | Lint | Live Finding | Recommended Action |
| :--- | :---: | :--- | :--- | :--- |
| Security | `WARN` | `0011_function_search_path_mutable` | `public.handle_user_tracker_updated_at()` has mutable `search_path` (`proconfig = null`) | Re-apply hardened `SET search_path = ''` + `pg_catalog.*` definition from `20260901_user_tracker.sql` |
| Security | `WARN` | `auth_leaked_password_protection` | Leaked password protection disabled in Supabase Auth | Low impact while Google OAuth is the sole sign-in provider; enable if password auth is ever turned on |
| Performance | `INFO` | `0005_unused_index` | `sync_log_created_at_idx` on `public.sync_log` has not been used | Optional cleanup (along with checking redundant `sync_log_user_id_idx` prefix) |
| Health | — | — | `0` findings | No action needed |

---

## Repository Migrations (`supabase/migrations/`)

All 12 local migration files (none recorded in `supabase_migrations.schema_migrations`, which does not exist on the hosted project):

1. `20260801000000_baseline_core_schema.sql` — Baseline `profiles`, `user_progress`, `sync_log` tables, RLS, and trigger.
2. `20260811000000_add_aptitude_progress_ids.sql` — `aptitude_solved`, `aptitude_bookmarks`.
3. `20260814000000_add_da_progress_ids.sql` — `da_solved`, `da_bookmarks`.
4. `20260814000100_fix_solved_questions_default.sql` — Default `'[]'::jsonb` on `solved_questions`.
5. `20260901_user_tracker.sql` — `public.user_tracker`, RLS, `set_user_tracker_timestamp` (live function body still lacks `SET search_path = ''`).
6. `20260915000000_add_bookmark_removals.sql` — `bookmark_removals`, `aptitude_bookmark_removals`, `da_bookmark_removals`.
7. `20260917000000_add_solved_removals.sql` — CSE, Aptitude, and DA `*_solved_removals` and `*_solved_timestamps`.
8. `20261123091644_add_isro_progress_sync.sql` — 5 native `isro_*` columns on `user_progress`.
9. `20261201000000_bound_jsonb_and_prune_sync_log.sql` — JSONB/text `CHECK` bounds, `sync_log` indexes, `prune_user_sync_log()`.
10. `20261201000200_harden_handle_new_auth_user.sql` — `SET search_path = ''` and `REVOKE` on `handle_new_auth_user()`.
11. `20261208000000_add_ugcnet_progress_sync.sql` — 5 native `ugcnet_*` columns with 512 KB bounds.
12. `20261225000000_add_mock_history_removals.sql` — `mock_history_removals` with 256 KB bound.

---

## Authentication and sync sequence

1. The user chooses **Sign in with Google**.
2. Supabase redirects to Google and Google returns to the Supabase callback:
   `https://mzulvslowjolwdqfldqo.supabase.co/auth/v1/callback`.
3. Supabase creates or restores the Auth session and redirects to the configured application origin.
4. `AuthContext` receives the session and user UUID.
5. On mount / sign-in, an initial sync is executed with `{ force: true }` participating in the full GET → merge → POST flow to guarantee cross-device alignment.
6. For routine sync cycles:
   - `cloudSyncManager` derives dirty flags per table (`isProgressDirty`, `isTrackerDirty`) from persistent timestamps in `gateqa_sync_meta`.
   - If a table is clean and sync is not forced, network requests for that table are skipped.
   - If dirty, a local backup snapshot is created before touching cloud data (`gate_qa_backup_<timestamp>`).
   - For `user_progress`: Reads cloud state, additively merges local and cloud data, and upserts merged state back to Supabase (Tier 1 full 32-column payload; Tier 2/3 fallback only on legacy missing-column errors, never on `23514` `check_violation`). On success, updates `lastSuccessfulProgressSync`.
   - For `user_tracker`: Invoked only if the syllabus checklist is dirty. Reads cloud tracker state, merges revision summaries and theory checkboxes, and upserts back to Supabase. On success, updates `lastSuccessfulTrackerSync`.
   - A `sync_log` record is inserted with a lightweight summary (`100%` on `sync_failed` / `first_login_merge`; sampled at `~1%` on routine `incremental_sync`).
   - Merged state is written back to `localStorage` so the UI is immediately consistent.

The sync is single-flight: a user must not generate overlapping sync requests while the previous request is still running. Sync requests are debounced by `750 ms` and routine syncs are throttled to one per `120 s` (2 minutes) per user (`MIN_SYNC_INTERVAL_MS`). Changes remain in the local offline queue and dirty timestamps remain persistent in `localStorage`, surviving browser restarts. Lifecycle events (`visibilitychange`) attempt a best-effort sync on tab hidden and catch up on tab visible. Multiple open tabs coordinate via `BroadcastChannel("gateqa_sync_channel")` to cancel redundant sync timers.

---

## Merge rules

| Data | Rule |
| --- | --- |
| Bookmarks | Additive union of local and cloud bookmarks **minus** the union of tombstone removals: `(local ∪ cloud) \ (localRemovals ∪ cloudRemovals)` (DEC-111) |
| Notes | Last-write-wins / longest-effort merge with `updatedAt`; deletion is a tombstone (`isDeleted: true`) |
| Theory completion | Per-node last-write-wins on `updatedAt` (fallback `completedAt`), ties favour local. Unchecks and manual resets are timestamped tombstones, never resurrected by an older cloud `true` (DEC-346) |
| Solved questions (CSE / Aptitude / DA) | LWW solve/unsolve merge using `*_solved`, `*_solved_removals`, and `*_solved_timestamps`; legacy object rows are recovered during sync |
| Aptitude / GATE DA bookmarks | Local/cloud union minus `aptitude_bookmark_removals` / `da_bookmark_removals` tombstones (DEC-111) |
| ISRO CS solved IDs | LWW solve/unsolve merge using `isro_solved`, `isro_solved_removals`, and `isro_solved_timestamps`; legacy schemas store these inside `progress_records` |
| ISRO CS bookmarks | Local/cloud union minus `isro_bookmark_removals`; legacy schemas store both IDs and removals inside `progress_records` |
| UGC NET CSE solved IDs | LWW solve/unsolve merge using `ugcnet_solved`, `ugcnet_solved_removals`, and `ugcnet_solved_timestamps`; legacy schemas store these inside `progress_records` (DEC-354) |
| UGC NET CSE bookmarks | Local/cloud union minus `ugcnet_bookmark_removals`; legacy schemas store both IDs and removals inside `progress_records` (DEC-354) |
| Mock history | Combine records, deduplicate by attempt identity, subtract `mock_history_removals` tombstone IDs across local and cloud, sort chronologically descending |
| Practice progress | Merge `standard`, `aptitude`, `da`, `isro`, and `ugcnet` attempt histories by timestamp, preserve `streak_freeze`, and keep the union of activity dates used by streaks |

Before a merge, the client stores a timestamped local snapshot using keys like `gate_qa_backup_<timestamp>`. A failed cloud operation must leave the original local data available.

---

## Local-First Multi-Stream Storage Registry

GateQA uses strict key namespacing in browser `localStorage` to guarantee complete isolation across exam tracks:

| Exam Stream | Solved Questions Key | Bookmarks Key | Tombstone Removal / Timestamp Keys | Attempt Progress Key | User Preference Key |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **GATE CSE** (3,682 Qs) | `gate_qa_solved_questions` | `gate_qa_bookmarked_questions` | `gate_qa_bookmark_removals`, `gate_qa_solved_removals`, `gate_qa_solved_timestamps` | `gateqa_progress_v1` | *(Core / Default)* |
| **GATE DA** (195 Qs) | `gate_qa_da_solved_questions` | `gate_qa_da_bookmarked_questions` | `gate_qa_da_bookmark_removals`, `gate_qa_da_solved_removals`, `gate_qa_da_solved_timestamps` | `gateqa_da_progress_v1` | `gateqa_include_da` |
| **Aptitude** (36,836 Qs) | `gateqa-apt-solved-questions` | `gateqa-apt-bookmarked-questions` | `gateqa-apt-bookmark-removals`, `gateqa-apt-solved-removals`, `gateqa-apt-solved-timestamps` | `gateqa_apt_progress_v1` | `gateqa-aptitude-enabled` |
| **ISRO CS** (1,070 Qs) | `gate_qa_isro_solved_questions` | `gate_qa_isro_bookmarked_questions` | `gate_qa_isro_bookmark_removals`, `gate_qa_isro_solved_removals`, `gate_qa_isro_solved_timestamps` | `gateqa_isro_progress_v1` | `gateqa_include_isro` |
| **UGC NET CSE** (4,103 Qs) | `gate_qa_ugcnet_solved_questions` | `gate_qa_ugcnet_bookmarked_questions` | `gate_qa_ugcnet_bookmark_removals`, `gate_qa_ugcnet_solved_removals`, `gate_qa_ugcnet_solved_timestamps` | `gateqa_ugcnet_progress_v1` | `gateqa_include_ugcnet`, `gateqa_include_ugcnet_paper1` |

Shared local keys synced to Supabase:
- Study notes: `gate_qa_user_notes`
- Mock history & deletions: `gateqa_mock_history_v1`, `gateqa_mock_history_removals_v1`
- Streak freeze state: `gateqa_streak_freeze_v1` (`progress_records.streak_freeze`)
- Tracker state & preferences: `gate_qa_tracker_cse_v1`, `gate_qa_tracker_da_v1`, `gate_qa_tracker_prefs_v1`
- Sync metadata & offline queue: `gateqa_sync_meta`, `gate_qa_sync_queue`

### Static Data Files Registry

Static datasets are organized cleanly under `public/data/`:
- **GATE CSE**: `public/questions-with-answers.json`, `public/question-search-index.json`, `public/question-detail-shards/*.json`, `public/data/answers/`.
- **GATE DA**: `public/data/da/questions-with-answers.json`, `public/data/da/manifest.json`, `public/data/da/search-index.json`, `public/data/da/shards/*.json`, `public/mock_catalog_da_v1.json`.
- **Unified All-Branch GATE GA (DEC-332)**: `public/data/ga/all-branches-search-index.json` (`993` deduplicated GATE GA questions across `cse`, `da`, `ec`, `ee`, `me`, `ce`; `402.15 KB` raw / `106.65 KB` gzip) and `public/data/ga/ga-answers-v1.json` (`1,266` GA UIDs; `53.87 KB` raw / `4.99 KB` gzip), generated deterministically from build-time manifest `data/ga/verified-equivalence.json`.
- **Aptitude**: `public/aptitude-search-index.json`, `public/data/aptitude/{english,quant,reasoning}/*.json` (62 subtopic shards).
- **ISRO CS**: `public/data/isro/isro-all.json` (1,070 questions, ~1.5 MB), `public/data/isro/answers-isro.json` (answer key registry), `public/data/isro/isro-<year>.json` (individual examination papers for 2007–2025).
- **UGC NET CSE (DEC-354/DEC-355)**: `public/data/ugcnet/manifest.json`, `public/data/ugcnet/search-index.json`, `public/data/ugcnet/answers-ugcnet.json` (`4,031` scorable answers), and `public/data/ugcnet/papers/*.json` (`72` lazy-loaded paper shards covering `4,103` published questions: CS `3,517` + Paper 1 `586`).

---

## Frontend locations

- Supabase client: [`src/services/supabase.js`](../src/services/supabase.js)
- Auth state and OAuth: [`src/contexts/AuthContext.jsx`](../src/contexts/AuthContext.jsx)
- Merge and database writes: [`src/utils/cloudSyncManager.js`](../src/utils/cloudSyncManager.js)
- Offline queue: [`src/utils/syncQueue.js`](../src/utils/syncQueue.js)
- Auth UI: [`src/components/Auth/`](../src/components/Auth/)

---

## Troubleshooting

### `42501` or `new row violates row-level security policy`

Usually means the insert policy is missing, the policy checks the wrong column, or the request has no valid authenticated session. Verify:

```sql
SELECT policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = 'user_progress';
```

The inserted `user_id` must equal the Google-authenticated user's UUID, not the email address or Google numeric project ID.

### `23514` (`check_violation`)

Indicates a JSONB/text column exceeded its `pg_column_size(...)` or `char_length(...)` `CHECK` constraint. `cloudSyncManager.js` intentionally skips Tier 2/3 fallback retries on `23514` so oversized payloads fail cleanly and log a bounded `sync_failed` entry.

### `Unable to exchange external code`

This occurs before database access. Check that the Google Client Secret in Supabase matches the same Web OAuth client whose callback is:

```text
https://mzulvslowjolwdqfldqo.supabase.co/auth/v1/callback
```

### Repeated sync requests

Check that the auth initialization effect is stable and that sync is guarded against duplicate in-flight requests. A changing callback dependency can repeatedly re-run session initialization.

### Guest mode

If `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` is absent, the Supabase client is `null`. The app intentionally remains usable in guest-only local mode.
