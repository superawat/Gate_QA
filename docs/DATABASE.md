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
public.profiles + public.user_progress + public.sync_log
```

Cloud synchronization is a backup and cross-device layer. A network or Supabase failure must not prevent normal local practice.

## Live schema verification

The live Supabase project was inspected using comprehensive schema metadata queries on **2026-08-17**. The captured metadata is retained locally under the [`supabase/db-schema/`](../supabase/db-schema/) directory:

- [**`applied-migrations.md`**](../supabase/db-schema/applied-migrations.md) — Relation check for migration history.
- [**`schema.md`**](../supabase/db-schema/schema.md) — Table columns, ordinal positions, defaults, constraints (`ON DELETE CASCADE`), indexes, and RLS flags.
- [**`policies-and-grants.md`**](../supabase/db-schema/policies-and-grants.md) — Active RLS policies (`USING` and `WITH CHECK`) and role-level table grants.
- [**`jsonb-contracts.md`**](../supabase/db-schema/jsonb-contracts.md) — JSONB column definitions and data structures.
- [**`extensions-and-views.md`**](../supabase/db-schema/extensions-and-views.md) — Installed PostgreSQL extensions and database views.
- [**`functions-and-triggers.md`**](../supabase/db-schema/functions-and-triggers.md) — Database functions, security definitions (`SECURITY DEFINER`), and active triggers.

Verified public tables:

- `public.profiles`
- `public.user_progress`
- `public.sync_log`

Verified relationships use `ON DELETE CASCADE`, and RLS is enabled on all three tables (`relrowsecurity = true`, `relforcerowsecurity = false`). The live project has strict owner policies for `authenticated` users and zero public/anonymous table grants.

The hosted project does not contain `supabase_migrations.schema_migrations`; therefore its historical migration status cannot be verified from that table. The database should not be modified to create it retroactively.

---

## Free-Tier Resource Usage & Quota Audit

> **Last Inspected**: `2026-09-26` (Log Ingestion Telemetry & Optimization Audit — DEC-139)  
> **Plan**: Supabase Free Tier ($0/mo)  
> **Status**: 🟢 **Healthy & Well Within Limits**

| Resource Metric | Current Usage | Free Tier Limit | Utilization | Headroom / Remaining | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Log Ingestion** | `0.63 GB (630 MB)` | `1.00 GB` | **63.0%** | `370 MB` remaining (grace period through early 2027) | 🟢 Optimized (DEC-139) |
| **Egress (Network)** | `0.56 GB (560 MB)` | `5.00 GB` | **11.2%** | `4.44 GB` remaining | 🟢 Safe |
| **Database Size** | `41 MB` | `500 MB` | **8.2%** | `459 MB` remaining | 🟢 Safe |
| **Monthly Active Users (MAU)** | `270–332` | `50,000` | **~0.6%** | `49,600+` MAUs remaining | 🟢 Safe |
| **File Storage** | `0 GB` | `1.00 GB` | **0.0%** | `1.00 GB` remaining | 🟢 Safe |

### Architectural Guardrails Maintaining Free-Tier Health:
1. **Local-First Architecture**: App reads/writes to `localStorage` (0ms); Supabase is only contacted for optional cross-device backup.
2. **Debounced & Throttled Sync (DEC-139)**: Writes are debounced by 750ms and throttled to maximum 1 sync per 120s (2 minutes) per user.
3. **Persistent Sync Metadata & Conditional Table Syncing (DEC-139)**: Timestamps in `localStorage` (`gateqa_sync_meta`) track local updates and sync success per table. Sync requests only fetch and upsert `user_progress` when progress is dirty, and only contact `user_tracker` when the syllabus checklist is dirty.
4. **Cross-Tab Sync Deduplication (DEC-139)**: `BroadcastChannel("gateqa_sync_channel")` and `storage` event fallback cancel redundant concurrent sync timers across multiple open tabs.
5. **Sampled Audit Logging (DEC-139)**: `sync_log` writes are reduced to 100% on failure/first-login-merge and ~1% on routine successes, preventing logging loops and reducing API Gateway load by ~80%.
6. **Bounded Payloads (< 10 KB per user)**: Only user annotations and bounded summary maps are uploaded; raw question shards remain static assets on GitHub Pages / CDN.
7. **Zero Live Database Queries on Normal Navigation**: Navigating questions, filter tables, and tracker pages consumes 0 database queries and 0 live database bandwidth.

---

## Supabase tables

### `auth.users`

Managed by Supabase Auth. Google OAuth creates the authenticated user and supplies the UUID used as the owner key in the public tables.

### `public.profiles`

One profile row per authenticated user.

| Column | Type | Nullable | Default | Purpose |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `uuid` | **No** | null | UUID matching `auth.users.id` (Primary Key, Foreign Key) |
| `email` | `text` | **No** | null | Account email address |
| `full_name` | `text` | Yes | null | Google display name or edited name |
| `avatar_url` | `text` | Yes | null | Google profile image URL |
| `created_at` | `timestamptz` | Yes | `now()` | Audit creation timestamp |
| `updated_at` | `timestamptz` | Yes | `now()` | Audit update timestamp |

Every Auth user must have a matching profile row because `user_progress.user_id` references `profiles.id`. The database trigger `on_auth_user_created` (executing `public.handle_new_auth_user()`) creates or updates that profile from Auth metadata.

### `public.user_progress`

One row per user containing the cloud backup. `user_id` is both the primary key and the owner reference.

| Column | Type | Nullable | Default | Purpose |
| :--- | :--- | :---: | :--- | :--- |
| `user_id` | `uuid` | **No** | null | Primary Key; references `public.profiles(id)` |
| `bookmarks` | `jsonb` | Yes | `'[]'::jsonb` | Saved GATE CSE question IDs array |
| `notes` | `jsonb` | Yes | `'{}'::jsonb` | User study notes keyed by question ID |
| `solved_questions` | `jsonb` | Yes | `'[]'::jsonb` | Canonical GATE CSE solved question IDs array |
| `mock_history` | `jsonb` | Yes | `'[]'::jsonb` | Completed mock test attempts history |
| `data_version` | `integer` | Yes | `1` | Payload format version for schema migrations |
| `last_synced_at` | `timestamptz` | Yes | `now()` | Timestamp of last successful cloud write |
| `progress_records` | `jsonb` | **No** | `'{"aptitude": {}, "standard": {}}'::jsonb` | Namespaced practice-attempt timelines used for streaks and activity heatmaps (`standard`, `aptitude`, `da`) |
| `aptitude_solved` | `jsonb` | **No** | `'[]'::jsonb` | Canonical Aptitude solved question IDs array |
| `aptitude_bookmarks` | `jsonb` | **No** | `'[]'::jsonb` | Canonical Aptitude bookmarked question IDs array |
| `da_solved` | `jsonb` | **No** | `'[]'::jsonb` | Canonical GATE DA question IDs solved by the user |
| `da_bookmarks` | `jsonb` | **No** | `'[]'::jsonb` | Canonical GATE DA question IDs bookmarked by the user |
| `isro_solved` | `jsonb` | **No** | `'[]'::jsonb` | Canonical ISRO CS question IDs solved by the user |
| `isro_bookmarks` | `jsonb` | **No** | `'[]'::jsonb` | Canonical ISRO CS question IDs bookmarked by the user |
| `bookmark_removals` | `jsonb` | Yes | `null` | Tombstone set of explicitly unbookmarked GATE CSE question IDs (DEC-111; migration `20260915000000_add_bookmark_removals.sql`) |
| `aptitude_bookmark_removals` | `jsonb` | Yes | `null` | Tombstone set of explicitly unbookmarked Aptitude question IDs (DEC-111; migration `20260915000000_add_bookmark_removals.sql`) |
| `da_bookmark_removals` | `jsonb` | Yes | `null` | Tombstone set of explicitly unbookmarked GATE DA question IDs (DEC-111; migration `20260915000000_add_bookmark_removals.sql`) |
| `isro_bookmark_removals` | `jsonb` | Yes | `null` | Tombstone set of explicitly unbookmarked ISRO CS question IDs |
| `isro_solved_removals` | `jsonb` | Yes | `null` | ISRO CS unsolve tombstones mapping question UID to removal epoch timestamp |
| `isro_solved_timestamps` | `jsonb` | Yes | `null` | ISRO CS solve timestamps mapping question UID to solve epoch timestamp |
| `ugcnet_solved` | `jsonb` | **No** | `'[]'::jsonb` | Canonical UGC NET CSE question IDs solved by the user (`DEC-354`) |
| `ugcnet_bookmarks` | `jsonb` | **No** | `'[]'::jsonb` | Canonical UGC NET CSE question IDs bookmarked by the user (`DEC-354`) |
| `ugcnet_bookmark_removals` | `jsonb` | Yes | `null` | Tombstone set of explicitly unbookmarked UGC NET CSE question IDs (`DEC-354`) |
| `ugcnet_solved_removals` | `jsonb` | Yes | `null` | UGC NET CSE unsolve tombstones mapping question UID to removal epoch timestamp (`DEC-354`) |
| `ugcnet_solved_timestamps` | `jsonb` | Yes | `null` | UGC NET CSE solve timestamps mapping question UID to solve epoch timestamp (`DEC-354`) |

ISRO attempt histories live under `progress_records.isro`. Migration `20261123091644_add_isro_progress_sync.sql` adds the five native ISRO ID/removal columns (applied to the hosted database on 2026-12-01; verified `5` `isro_*` columns on `public.user_progress`), while the client retains fallback compatibility inside `progress_records` alongside the existing DA fallback. UGC NET CSE attempt histories live under `progress_records.ugcnet`, and migration `20261208000000_add_ugcnet_progress_sync.sql` adds the five native `ugcnet_*` columns with 512 KB `pg_column_size` bounds (applied to the hosted database on 2026-12-08; client retains Tier 2/3 fallback inside `progress_records`). The application calls `upsert()` for this table, so the authenticated role needs `SELECT`, `INSERT`, and `UPDATE` access for rows it owns, and treats null or missing removal columns as empty sets.

### `public.sync_log`

Append-only audit records for synchronization events.

| Column | Type | Nullable | Default | Purpose |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `bigint` | **No** | `nextval('sync_log_id_seq')` | Log identity (Primary Key) |
| `user_id` | `uuid` | Yes | null | Owning user (`ON DELETE CASCADE`) |
| `action` | `text` | **No** | null | For example `first_login_merge`, `incremental_sync`, or `sync_failure` |
| `payload_snapshot` | `jsonb` | Yes | null | Lightweight count summary of the merged state: `{ summaryVersion, solvedCount, bookmarkCount, notesCount, mockCount, standardProgressCount, aptitudeProgressCount, daProgressCount }` |
| `device_info` | `text` | Yes | null | Browser user-agent and platform metadata |
| `created_at` | `timestamptz` | Yes | `now()` | Timestamp of audit entry |

> **Sampled Logging (DEC-139) & Bounded Retention (DEC-323)**: To conserve API Gateway requests and Supabase Log Ingestion quotas, `sync_log` writes are sampled. 100% of failed syncs and initial `first_login_merge` actions are logged for diagnostic auditing. Routine successful syncs are sampled at ~1%. Inserts are wrapped in defensive `try / catch` so server logging errors never block client operations. Client inserts clamp `device_info` ($\le 512$ chars), `action` ($\le 64$ chars), and `payload_snapshot` ($\le 8\text{ KB}$). Migration `20261201000000_bound_jsonb_and_prune_sync_log.sql` (local; pending hosted apply) enforces matching `CHECK` constraints, adds secondary indexes `(user_id, created_at DESC, id DESC)` and `(created_at DESC)`, and installs an `AFTER INSERT` trigger retaining at most 10 rows per user. The client application never reads from this table.

### `public.user_tracker`

One row per user containing preparation tracker state (theory checkboxes, bounded revision summaries, custom columns like Mock/Priority/Marks, topic notes, and timer preferences).

> **Important**: Practice PYQ history, attempt timelines, and solved question IDs are **NOT** stored here (they live in `user_progress`). The Tracker derives all PYQ attempt counts, coverage percentages, and accuracy metrics in-memory at runtime.

| Column | Type | Nullable | Default | Purpose |
| :--- | :--- | :---: | :--- | :--- |
| `user_id` | `uuid` | **No** | null | Primary Key; references `public.profiles(id)` (`ON DELETE CASCADE`) |
| `active_track` | `text` | **No** | `'cse'` | Active syllabus track (`'cse'` or `'da'`) |
| `exam_date_cse` | `text` | **No** | `'2027-02-06'` | Configured target GATE CSE date string |
| `exam_date_da` | `text` | **No** | `'2027-02-07'` | Configured target GATE DA date string |
| `countdown_display_mode` | `text` | **No** | `'hero'` | Display mode (`'hero'`, `'compact'`, `'hidden'`) |
| `show_countdown_widget` | `boolean` | **No** | `true` | Whether the countdown widget is enabled |
| `visible_columns` | `jsonb` | **No** | `'[]'::jsonb` | Enabled custom columns in hierarchical table |
| `cse_theory` | `jsonb` | **No** | `'{}'::jsonb` | CSE Theory completion map `{ [nodeId]: { isCompleted, completedAt, updatedAt } }` (LWW per node, DEC-346) |
| `cse_revisions` | `jsonb` | **No** | `'{}'::jsonb` | Bounded CSE revision summary map `{ [nodeId]: { lastRevisedAt, lastSessionAccuracy, totalRevisionCount } }` |
| `cse_custom_fields` | `jsonb` | **No** | `'{}'::jsonb` | Custom column values per node `{ [nodeId]: { mock, mockCount, priority, marks, target, remarks } }` |
| `cse_notes` | `jsonb` | **No** | `'{}'::jsonb` | Topic notes with LWW timestamp & `isDeleted` tombstone |
| `da_theory` | `jsonb` | **No** | `'{}'::jsonb` | DA Theory completion map `{ [nodeId]: { isCompleted, completedAt, updatedAt } }` (LWW per node, DEC-346) |
| `da_revisions` | `jsonb` | **No** | `'{}'::jsonb` | Bounded DA revision summary map `{ [nodeId]: { lastRevisedAt, lastSessionAccuracy, totalRevisionCount } }` |
| `da_custom_fields` | `jsonb` | **No** | `'{}'::jsonb` | Custom column values per node `{ [nodeId]: { mock, mockCount, priority, marks, target, remarks } }` |
| `da_notes` | `jsonb` | **No** | `'{}'::jsonb` | Topic notes with LWW timestamp & `isDeleted` tombstone |
| `data_version` | `integer` | **No** | `1` | Schema payload format version |
| `created_at` | `timestamptz` | **No** | `now()` | Creation timestamp |
| `updated_at` | `timestamptz` | **No** | `now()` | Auto-updated via `set_user_tracker_timestamp` trigger |
| `last_synced_at` | `timestamptz` | **No** | `now()` | Timestamp of last successful cloud write |

---

## Installed Extensions & Views

### Extensions
Verified active extensions in the hosted Supabase PostgreSQL cluster:
- `hypopg` (1.4.1) — Hypothetical indexes for PostgreSQL
- `index_advisor` (0.2.0) — Query index advisor
- `pg_stat_statements` (1.11) — Planning and execution statistics tracking
- `pgcrypto` (1.3) — Cryptographic functions
- `plpgsql` (1.0) — PL/pgSQL procedural language
- `supabase_vault` (0.3.1) — Supabase Vault secrets management
- `uuid-ossp` (1.1) — Universally unique identifier generators

### Views
- `extensions.hypopg_hidden_indexes`, `extensions.hypopg_list_indexes`
- `extensions.pg_stat_statements`, `extensions.pg_stat_statements_info`
- `vault.decrypted_secrets`

---

## Relationships

```text
auth.users.id
    |
    +--> profiles.id
    |
    +--> user_progress.user_id
    |
    +--> sync_log.user_id
```

Foreign keys enforce `ON DELETE CASCADE` so deleting an Auth user removes the associated profile, progress, and audit rows.

---

## Row Level Security & Policies

RLS is enabled on every public user-data table. Ownership is checked with the authenticated JWT subject:

```sql
(select auth.uid()) = user_id
```

### Verified Active Policies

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

### Role Grants
- `anon`: **Zero** grants on any user table (`public.profiles`, `public.user_progress`, `public.sync_log`, `public.user_tracker`).
- `authenticated`: Granted `SELECT` on `profiles`; `SELECT, INSERT, UPDATE` on `user_progress`; `INSERT` on `sync_log`; `SELECT, INSERT, UPDATE, DELETE` on `user_tracker`.
- `postgres` & `service_role`: Full administrative table privileges.

---

## Database Functions, Triggers & Security Hardening

All database functions in the cluster adhere to the Supabase Database Advisor & Security Linter guidelines:

### 1. `public.handle_new_auth_user()`
- **Migration**: Tracked in `supabase/migrations/20261201000200_harden_handle_new_auth_user.sql` (applied to hosted DB on 2026-12-01; `proconfig = ["search_path=\"\""]`) alongside baseline schema migration `supabase/migrations/20260801000000_baseline_core_schema.sql`.
- **Trigger**: `on_auth_user_created` on `auth.users` (`AFTER INSERT OR UPDATE`).
- **Security**: `SECURITY DEFINER` (executes with creator privileges to sync profile rows).
- **Search Path (DEC-328)**: Explicitly pinned via `SET search_path = ''` with schema-qualified `public.profiles` and `pg_catalog.now()` calls to eliminate `function_search_path_mutable`.
- **Grants**: Executable privileges revoked from `public`, `anon`, and `authenticated`.

### 2. `public.handle_user_tracker_updated_at()`
- **Trigger**: `set_user_tracker_timestamp` on `public.user_tracker` (`BEFORE UPDATE`).
- **Security**: `SECURITY INVOKER` (default).
- **Search Path Hardening (DEC-057)**: Explicitly pinned via `SET search_path = ''` with fully qualified `pg_catalog.timezone()` and `pg_catalog.now()` calls. This completely eliminates the `function_search_path_mutable` warning (Supabase Linter rule `0011_function_search_path_mutable`) and defends against malicious search path hijacking.

### 3. `public.prune_user_sync_log()` & JSONB Size Constraints (DEC-323)
- **Migration**: `supabase/migrations/20261201000000_bound_jsonb_and_prune_sync_log.sql` (applied to the hosted database on 2026-12-01 alongside `20261123091644_add_isro_progress_sync.sql`; verified `39` `*_check` constraints and `prune_user_sync_log -> search_path=""`).
- **Trigger**: `trg_prune_user_sync_log` on `public.sync_log` (`AFTER INSERT`, `FOR EACH ROW`), pruning rows beyond the latest 10 entries per `user_id` via composite index `sync_log_user_id_created_at_idx`.
- **Security**: `SECURITY DEFINER` with `SET search_path = ''` and `REVOKE ALL ... FROM PUBLIC, anon, authenticated` so `authenticated` users (who hold `INSERT`-only privileges on `sync_log`) cannot invoke it directly via RPC.
- **Database `CHECK` Bounds**: Caps `pg_column_size(...)` across all `user_progress` JSONB columns (`262144`–`1048576` bytes), `user_tracker` JSONB columns (`8192` bytes on `visible_columns`, `262144` bytes on track maps, `char_length <= 32` on exam dates), and `sync_log` (`payload_snapshot <= 8192` bytes, `device_info <= 512` chars, `action <= 64` chars).

---

## Authentication and sync sequence

1. The user chooses **Sign in with Google**.
2. Supabase redirects to Google and Google returns to the Supabase callback:
   `https://<project-ref>.supabase.co/auth/v1/callback`.
3. Supabase creates or restores the Auth session and redirects to the configured application origin.
4. `AuthContext` receives the session and user UUID.
5. On mount / sign-in, an initial sync is executed with `{ force: true }` participating in the full GET → merge → POST flow to guarantee cross-device alignment.
6. For routine sync cycles:
   - `cloudSyncManager` derives dirty flags per table (`isProgressDirty`, `isTrackerDirty`) from persistent timestamps in `gateqa_sync_meta`.
   - If a table is clean and sync is not forced, network requests for that table are skipped.
   - If dirty, a local backup snapshot is created before touching cloud data (`gate_qa_backup_<timestamp>`).
   - For `user_progress`: Reads cloud state, additively merges local and cloud data, and upserts merged state back to Supabase. On success, updates `lastSuccessfulProgressSync`.
   - For `user_tracker`: Invoked only if the syllabus checklist is dirty. Reads cloud tracker state, merges revision summaries and theory checkboxes, and upserts back to Supabase. On success, updates `lastSuccessfulTrackerSync`.
   - A `sync_log` record is inserted with a lightweight summary (100% on failure/first-login-merge; sampled at ~1% on routine successes).
   - Merged state is written back to `localStorage` so the UI is immediately consistent.

The sync is single-flight: a user must not generate overlapping sync requests while the previous request is still running. Sync requests are debounced by 750 ms and routine syncs are throttled to one per 120 seconds (2 minutes) per user (`MIN_SYNC_INTERVAL_MS`). Changes remain in the local offline queue and dirty timestamps remain persistent in `localStorage`, surviving browser restarts. Lifecycle events (`visibilitychange`) attempt a best-effort sync on tab hidden and catch up on tab visible. Multiple open tabs coordinate via `BroadcastChannel("gateqa_sync_channel")` to cancel redundant sync timers.

`sync_log.payload_snapshot` stores a lightweight summary rather than student content. New rows contain `summaryVersion`, solved/bookmark/note/mock counts, and separate standard/aptitude/da/isro progress counts. Older rows may contain full snapshots and should be retained only according to the documented cleanup policy.

---

## Merge rules

| Data | Rule |
| --- | --- |
| Bookmarks | Additive union of local and cloud bookmarks **minus** the union of tombstone removals: `(local ∪ cloud) \ (localRemovals ∪ cloudRemovals)` (DEC-111) |
| Notes | Last-write-wins on `updatedAt`; deletion is a tombstone (`isDeleted: true`) |
| Theory completion | Per-node last-write-wins on `updatedAt` (fallback `completedAt`), ties favour local. Unchecks and manual resets are timestamped tombstones, never resurrected by an older cloud `true` (DEC-346) |
| Solved questions | Additive union of canonical string IDs; legacy object rows are recovered during sync |
| Aptitude solved/bookmarked IDs | Additive union of solved IDs; bookmarks merged minus `aptitude_bookmark_removals` tombstones (DEC-111) |
| GATE DA solved/bookmarked IDs | Additive union of solved IDs; bookmarks merged minus `da_bookmark_removals` tombstones (DEC-111) |
| ISRO CS solved IDs | LWW solve/unsolve merge using `isro_solved`, `isro_solved_removals`, and `isro_solved_timestamps`; legacy schemas store these fields inside `progress_records` |
| ISRO CS bookmarks | Local/cloud union minus `isro_bookmark_removals`; legacy schemas store both IDs and removals inside `progress_records` |
| UGC NET CSE solved IDs | LWW solve/unsolve merge using `ugcnet_solved`, `ugcnet_solved_removals`, and `ugcnet_solved_timestamps`; legacy schemas store these fields inside `progress_records` (`DEC-354`) |
| UGC NET CSE bookmarks | Local/cloud union minus `ugcnet_bookmark_removals`; legacy schemas store both IDs and removals inside `progress_records` (`DEC-354`) |
| Mock history | Combine records, deduplicate by test identity, and sort chronologically |
| Practice progress | Merge standard, aptitude, DA, ISRO, and UGC NET attempt histories by timestamp and preserve the union of activity dates used by streaks |

Before a merge, the client stores a timestamped local snapshot using keys like `gate_qa_backup_<timestamp>`. A failed cloud operation must leave the original local data available.

---

## Local-First Multi-Stream Storage Registry

GateQA uses strict key namespacing in browser `localStorage` to guarantee complete isolation across exam tracks:

| Exam Stream | Solved Questions Key | Bookmarks Key | Tombstone Removal Key(s) | Attempt Progress Key | User Preference Key |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **GATE CSE** (3,682 Qs) | `gate_qa_solved_questions` | `gate_qa_bookmarked_questions` | `gate_qa_bookmark_removals` | `gateqa_progress_v1` | *(Core / Default)* |
| **GATE DA** (195 Qs) | `gate_qa_da_solved_questions` | `gate_qa_da_bookmarked_questions` | `gate_qa_da_bookmark_removals` | `gateqa_da_progress_v1` | `gateqa_include_da` |
| **Aptitude** (36,836 Qs) | `gateqa-apt-solved-questions` | `gateqa-apt-bookmarked-questions` | `gateqa-apt-bookmark-removals` | `gateqa_apt_progress_v1` | `gateqa-aptitude-enabled` |
| **ISRO CS** (1,070 Qs) | `gate_qa_isro_solved_questions` | `gate_qa_isro_bookmarked_questions` | `gate_qa_isro_solved_removals`, `gate_qa_isro_solved_timestamps`, `gate_qa_isro_bookmark_removals` | `gateqa_isro_progress_v1` | `gateqa_include_isro` |
| **UGC NET CSE** (3,879 Qs) | `gate_qa_ugcnet_solved_questions` | `gate_qa_ugcnet_bookmarked_questions` | `gate_qa_ugcnet_solved_removals`, `gate_qa_ugcnet_solved_timestamps`, `gate_qa_ugcnet_bookmark_removals` | `gateqa_ugcnet_progress_v1` | `gateqa_include_ugcnet`, `gateqa_include_ugcnet_paper1` |

### Static Data Files Registry

Static datasets are organized cleanly under `public/data/`:
- **GATE CSE**: `public/questions-with-answers.json`, `public/question-search-index.json`, `public/question-detail-shards/*.json`, `public/data/answers/`.
- **GATE DA**: `public/data/da/questions-with-answers.json`, `public/data/da/manifest.json`, `public/data/da/search-index.json`, `public/data/da/shards/*.json`, `public/mock_catalog_da_v1.json`.
- **Unified All-Branch GATE GA (`DEC-332`)**: `public/data/ga/all-branches-search-index.json` (`993` deduplicated GATE GA questions across `cse`, `da`, `ec`, `ee`, `me`, `ce`; `402.15 KB` raw / `106.65 KB` gzip) and `public/data/ga/ga-answers-v1.json` (`1,266` GA UIDs; `53.87 KB` raw / `4.99 KB` gzip), generated deterministically from build-time manifest `data/ga/verified-equivalence.json`.
- **Aptitude**: `public/aptitude-search-index.json`, `public/data/aptitude/{english,quant,reasoning}/*.json` (62 subtopic shards).
- **ISRO CS**: `public/data/isro/isro-all.json` (1,070 questions, ~1.5 MB), `public/data/isro/answers-isro.json` (answer key registry), `public/data/isro/isro-<year>.json` (individual examination papers for 2007–2025).
- **UGC NET CSE (`DEC-354`)**: `public/data/ugcnet/manifest.json`, `public/data/ugcnet/search-index.json`, `public/data/ugcnet/answers-ugcnet.json` (3,851 scorable answers), and `public/data/ugcnet/papers/*.json` (70 lazy-loaded paper shards covering 3,879 published questions: CS 3,420 + Paper 1 459).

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

### `Unable to exchange external code`

This occurs before database access. Check that the Google Client Secret in Supabase matches the same Web OAuth client whose callback is:

```text
https://<project-ref>.supabase.co/auth/v1/callback
```

### Repeated sync requests

Check that the auth initialization effect is stable and that sync is guarded against duplicate in-flight requests. A changing callback dependency can repeatedly re-run session initialization.

### Guest mode

If `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` is absent, the Supabase client is `null`. The app intentionally remains usable in guest-only local mode.
