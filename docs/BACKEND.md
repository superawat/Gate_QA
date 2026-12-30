# GateQA Backend & Cloud Architecture Specification

> **Scope**: This document outlines the backend architecture, cloud synchronization engine, Supabase PostgreSQL schema, Row Level Security (RLS) policies, security triggers, and JSONB data contracts for `gateqa.in`.
> **Last Live DB Verification**: `2026-12-25` (project `gateqa` / `mzulvslowjolwdqfldqo`, region `ap-southeast-1`, PostgreSQL `17.6.1.155`, `ACTIVE_HEALTHY`).
> **Confidentiality & Privacy**: This specification contains structural metadata, schema contracts, and architectural diagrams only. It contains no API keys, private tokens, credentials, or personal user data.

---

## 1. System Overview & Invariants

GateQA is designed around a **Zero-Cost (\$0/mo), Local-First, Zero-Data-Loss** architecture.

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│                          GATEQA CLIENT (Vite SPA)                           │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │               Primary Fast Layer: Browser localStorage                │  │
│  │   • 0ms instant reads and writes                                      │  │
│  │   • 100% full offline problem solving and mock tests                  │  │
│  │   • Guest mode is the permanent default; no login required            │  │
│  └───────────────────────────────────┬───────────────────────────────────┘  │
│                                      │ (When user signs in)                 │
│                                      ▼                                      │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │            Additive Union-Merge Cloud Sync Engine                     │  │
│  │   • Local pre-merge backup snapshot (gate_qa_backup_<timestamp>)      │  │
│  │   • Tombstone-aware union/LWW merge (cloudSyncManager.js)             │  │
│  │   • Persistent dirty metadata + offline queue (syncQueue.js)          │  │
│  └───────────────────────────────────┬───────────────────────────────────┘  │
└──────────────────────────────────────┼──────────────────────────────────────┘
                                       │ HTTPS / Supabase SDK
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                         SUPABASE CLOUD BACKEND                              │
│                                                                             │
│  ┌───────────────────────┐   Triggers    ┌───────────────────────────────┐  │
│  │  auth.users (OAuth)   │ ────────────> │  public.profiles              │  │
│  └───────────────────────┘               └───────┬──────────┬──────────┬─┘  │
│                                                  │          │          │    │
│                                ON DELETE CASCADE │          │          │    │
│                                                  ▼          ▼          ▼    │
│                     ┌───────────────────────┐ ┌──────────┐ ┌───────────┐    │
│                     │ public.user_progress  │ │ user_    │ │ sync_log  │    │
│                     │ (32 cols, JSONB)      │ │ tracker  │ │ (pruned   │    │
│                     └───────────────────────┘ │ (19 cols)│ │  <=10/u)  │    │
│                                               └──────────┘ └───────────┘    │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Core Invariants
1. **Local-First Precedence**: `localStorage` is ALWAYS the primary read/write store. The UI never blocks on network requests or database queries for everyday practice.
2. **Zero Data Loss on Cloud Sync**: Cloud synchronization uses a tombstone-aware union/LWW merge (`src/utils/cloudSyncManager.js`). Local data is never overwritten by an older or empty cloud state.
3. **Pre-Merge Snapshots**: A local snapshot (`gate_qa_backup_<timestamp>`) is created immediately before any cloud merge.
4. **Permanent Guest Mode**: Signing out never clears local user data.

---

## 2. Database Schema (PostgreSQL `public`)

Live database footprint (`2026-12-25`): **`88 MB`** (`92,531,859 B`) total of `500 MB` Free Tier (`17.6%`).

### Table: `public.profiles` (`6` columns, `1,280` rows, `376 kB`)
Stores user profile information automatically synchronized from Supabase Auth (`auth.users`).

| Column | Type | Nullable | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `uuid` | **No** | — | Primary Key; Foreign Key referencing `auth.users(id) ON DELETE CASCADE` |
| `email` | `text` | **No** | — | User email address |
| `full_name` | `text` | Yes | — | Display name from OAuth provider metadata |
| `avatar_url` | `text` | Yes | — | Profile picture URL from OAuth provider |
| `created_at` | `timestamptz` | Yes | `now()` | Timestamp of profile creation |
| `updated_at` | `timestamptz` | Yes | `now()` | Timestamp of last profile update |

### Table: `public.user_progress` (`32` columns, `1,277` rows, `21 MB`)
Stores comprehensive question practice progress, solved question sets, bookmarks, tombstones, timestamps, notes, and mock test histories. See [`docs/DATABASE.md`](./DATABASE.md) for the complete 32-column table with exact ordinal positions and defaults.

| Group | Columns | `CHECK` Size Bound |
| :--- | :--- | :--- |
| **Core** | `user_id` (PK/FK), `bookmarks`, `notes`, `solved_questions`, `mock_history`, `mock_history_removals`, `data_version`, `last_synced_at`, `progress_records` | `bookmarks`/`notes`/`mock_history_removals`: `256 KB`; `solved_questions`/`mock_history`: `512 KB`; `progress_records`: `1 MB` |
| **GATE CSE LWW** | `bookmark_removals`, `solved_removals`, `solved_timestamps` | `bookmark_removals`: `256 KB`; `solved_*`: `512 KB` |
| **Aptitude** | `aptitude_solved`, `aptitude_bookmarks`, `aptitude_bookmark_removals`, `aptitude_solved_removals`, `aptitude_solved_timestamps` | `aptitude_solved*`: `1 MB`; `aptitude_bookmark*`: `512 KB` |
| **GATE DA** | `da_solved`, `da_bookmarks`, `da_bookmark_removals`, `da_solved_removals`, `da_solved_timestamps` | `256 KB` each |
| **ISRO CS** | `isro_solved`, `isro_solved_removals`, `isro_solved_timestamps`, `isro_bookmarks`, `isro_bookmark_removals` | `256 KB` each |
| **UGC NET CSE** | `ugcnet_solved`, `ugcnet_solved_removals`, `ugcnet_solved_timestamps`, `ugcnet_bookmarks`, `ugcnet_bookmark_removals` | `512 KB` each |

Live distinct top-level keys in `progress_records`: `standard`, `aptitude`, `da`, `isro`, `ugcnet`, `streak_freeze` (plus legacy/fallback `da_solved`, `da_bookmarks`, `da_bookmark_removals`, `da_solved_removals`, `da_solved_timestamps`).

### Table: `public.user_tracker` (`19` columns, `1,137` rows, `1,344 kB`)
Stores preparation tracker state partitioned by track (`cse_*`, `da_*`). Practice PYQ history is **never** stored here (read-only from `user_progress`).

| Column Group | Columns | `CHECK` Bound |
| :--- | :--- | :--- |
| **Identity & Prefs** | `user_id` (PK/FK), `active_track`, `exam_date_cse`, `exam_date_da`, `countdown_display_mode`, `show_countdown_widget`, `visible_columns` | `active_track IN ('cse','da')`; `countdown_display_mode IN ('hero','compact','hidden')`; `exam_date_* <= 32 chars`; `visible_columns <= 8 KB` |
| **CSE Partition** | `cse_theory`, `cse_revisions`, `cse_custom_fields`, `cse_notes` | `256 KB` each |
| **DA Partition** | `da_theory`, `da_revisions`, `da_custom_fields`, `da_notes` | `256 KB` each |
| **Meta** | `data_version`, `created_at`, `updated_at`, `last_synced_at` | — |

### Table: `public.sync_log` (`6` columns, `5,706` rows, `36 MB`)
Append-only synchronization audit trail (auto-pruned to ≤ 10 rows per user by `trg_prune_user_sync_log`).

| Column | Type | Nullable | Default | `CHECK` Bound | Description |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `bigint` | **No** | `nextval('sync_log_id_seq'::regclass)` | — | Auto-incrementing log ID |
| `user_id` | `uuid` | Yes | — | — | User ID performing the sync (`ON DELETE CASCADE`) |
| `action` | `text` | **No** | — | `char_length <= 64` | `first_login_merge`, `incremental_sync`, or `sync_failed` |
| `payload_snapshot` | `jsonb` | Yes | — | `NULL` or `<= 8,192 B` | Lightweight metadata summary counts or bounded failure error |
| `device_info` | `text` | Yes | — | `NULL` or `char_length <= 512` | Browser user-agent and device platform information |
| `created_at` | `timestamptz` | Yes | `now()` | — | Timestamp of audit entry |

Indexes on `public.sync_log`: `sync_log_pkey`, `sync_log_user_id_idx`, `sync_log_user_id_created_at_idx`, `sync_log_created_at_idx` (note: Performance Advisor flags `sync_log_created_at_idx` as unused; `sync_log_user_id_idx` is a prefix of `sync_log_user_id_created_at_idx`).

---

## 3. Row Level Security (RLS) & Table Grants

All four public user tables have **Row Level Security enabled (`relrowsecurity = true`, `relforcerowsecurity = false`)** to enforce strict multi-tenant data isolation:

```sql
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_tracker ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_log ENABLE ROW LEVEL SECURITY;
```

### Security Policies (`pg_policies`, 9 total)
1. **`public.profiles`**: `SELECT` (`(( SELECT auth.uid() AS uid) = id)`) for `authenticated`.
2. **`public.user_progress`**: `SELECT`, `INSERT`, `UPDATE` (`USING` + `WITH CHECK` `(( SELECT auth.uid() AS uid) = user_id)`) for `authenticated`.
3. **`public.user_tracker`**: `SELECT`, `INSERT`, `UPDATE`, `DELETE` (`(( SELECT auth.uid() AS uid) = user_id)`) for `authenticated`.
4. **`public.sync_log`**: `INSERT` (`WITH CHECK (( SELECT auth.uid() AS uid) = user_id)`) for `authenticated`.

### Live Role Privileges (`2026-12-25`)
- `anon`: **zero** table grants on all four public tables.
- `authenticated`:
  - `profiles`: `SELECT`
  - `user_progress`: `INSERT, SELECT, UPDATE`
  - `sync_log`: `INSERT`
  - `user_tracker`: `DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE` *(candidate to revoke `REFERENCES, TRIGGER, TRUNCATE` for strict least privilege)*
- `postgres` & `service_role`: full privileges.

---

## 4. Functions & Triggers (`2026-12-25`)

### 1. `public.handle_new_auth_user()` — Hardened
Automatically provisions or updates a `public.profiles` record whenever a user is created or updated in `auth.users` via OAuth (`SECURITY DEFINER`, `SET search_path = ''`, schema-qualified references, `EXECUTE` revoked from `PUBLIC`/`anon`/`authenticated`; migration `20261201000200_harden_handle_new_auth_user.sql`).

```sql
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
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
$function$;
```

Trigger: `on_auth_user_created` on `auth.users` (`AFTER INSERT OR UPDATE OF email, raw_user_meta_data`).

### 2. `public.prune_user_sync_log()` — Hardened
Fires `AFTER INSERT` on `public.sync_log` (`trg_prune_user_sync_log`) and deletes rows beyond the latest `10` per `user_id` using `sync_log_user_id_created_at_idx`. `SECURITY DEFINER`, `SET search_path = ''`, `EXECUTE` revoked from `PUBLIC`/`anon`/`authenticated` (migration `20261201000000_bound_jsonb_and_prune_sync_log.sql`).

### 3. `public.handle_user_tracker_updated_at()` — Live Drift Flagged
Trigger: `set_user_tracker_timestamp` on `public.user_tracker` (`BEFORE UPDATE`). `SECURITY INVOKER`.
- **Live state (`2026-12-25`)**: `proconfig = null` (mutable `search_path`, unqualified `timezone('utc'::text, now())`), flagged `WARN: 0011_function_search_path_mutable` by Supabase Security Advisor. Local `supabase/migrations/20260901_user_tracker.sql` already contains the hardened `SET search_path = ''` + `pg_catalog.*` definition, which should be re-applied to the hosted database.

---

## 5. JSONB Contracts & Data Shapes

### Progress Payload Shape (`public.user_progress`, Tier 1)
```json
{
  "user_id": "00000000-0000-0000-0000-000000000000",
  "solved_questions": ["go:123"],
  "solved_removals": {},
  "solved_timestamps": {},
  "bookmarks": ["go:123"],
  "bookmark_removals": [],
  "aptitude_solved": ["APT-001"],
  "aptitude_solved_removals": {},
  "aptitude_solved_timestamps": {},
  "aptitude_bookmarks": ["APT-002"],
  "aptitude_bookmark_removals": [],
  "da_solved": ["da:linear-algebra:q1"],
  "da_solved_removals": {},
  "da_solved_timestamps": {},
  "da_bookmarks": ["da:linear-algebra:q2"],
  "da_bookmark_removals": [],
  "isro_solved": [],
  "isro_solved_removals": {},
  "isro_solved_timestamps": {},
  "isro_bookmarks": [],
  "isro_bookmark_removals": [],
  "ugcnet_solved": [],
  "ugcnet_solved_removals": {},
  "ugcnet_solved_timestamps": {},
  "ugcnet_bookmarks": [],
  "ugcnet_bookmark_removals": [],
  "notes": {
    "go:123": { "text": "Review B+ tree split conditions.", "updatedAt": "2026-08-14T10:00:00.000Z" }
  },
  "progress_records": {
    "standard": {},
    "aptitude": {},
    "da": {},
    "isro": {},
    "ugcnet": {},
    "streak_freeze": {}
  },
  "mock_history": [],
  "mock_history_removals": [],
  "data_version": 1,
  "last_synced_at": "2026-12-25T00:00:00.000Z"
}
```

### Local Storage to Cloud Column Mapping

| Local Storage Key | Supabase Column | Type |
| :--- | :--- | :--- |
| `gate_qa_solved_questions` / `*_removals` / `*_timestamps` | `solved_questions` / `solved_removals` / `solved_timestamps` | `jsonb` |
| `gate_qa_bookmarked_questions` / `gate_qa_bookmark_removals` | `bookmarks` / `bookmark_removals` | `jsonb` |
| `gate_qa_user_notes` | `notes` | `jsonb` object |
| `gateqa-apt-solved-questions` / `*_removals` / `*_timestamps` | `aptitude_solved` / `aptitude_solved_removals` / `aptitude_solved_timestamps` | `jsonb` |
| `gateqa-apt-bookmarked-questions` / `gateqa-apt-bookmark-removals` | `aptitude_bookmarks` / `aptitude_bookmark_removals` | `jsonb` |
| `gate_qa_da_solved_questions` / `*_removals` / `*_timestamps` | `da_solved` / `da_solved_removals` / `da_solved_timestamps` | `jsonb` |
| `gate_qa_da_bookmarked_questions` / `gate_qa_da_bookmark_removals` | `da_bookmarks` / `da_bookmark_removals` | `jsonb` |
| `gate_qa_isro_*` | `isro_*` (5 columns) | `jsonb` |
| `gate_qa_ugcnet_*` | `ugcnet_*` (5 columns) | `jsonb` |
| `gateqa_progress_v1` / `gateqa_apt_progress_v1` / `gateqa_da_progress_v1` / `gateqa_isro_progress_v1` / `gateqa_ugcnet_progress_v1` | `progress_records.{standard,aptitude,da,isro,ugcnet}` | `jsonb` map |
| `gateqa_streak_freeze_v1` | `progress_records.streak_freeze` | `jsonb` map |
| `gateqa_mock_history_v1` / `gateqa_mock_history_removals_v1` | `mock_history` / `mock_history_removals` | `jsonb` array |
| `gate_qa_tracker_cse_v1` / `gate_qa_tracker_da_v1` / `gate_qa_tracker_prefs_v1` | `public.user_tracker` | table row |

---

## 6. Tiered Upsert Fallback Mechanism

To prevent sync failures during remote schema updates or legacy database setups, the cloud sync engine implements a **3-Tier Graceful Degradation Strategy** (while short-circuiting immediately on PostgreSQL `23514` `check_violation` errors so oversized payloads do not cascade into fallback retries):

1. **Tier 1 (Complete 32-Column Schema)**: Upserts all native CSE, Aptitude, DA, ISRO, UGC NET, and `mock_history_removals` columns directly.
2. **Tier 2 (Fallback on missing DA / ISRO / UGC NET / `mock_history_removals` columns)**: Retains CSE + Aptitude top-level columns and safely embeds DA, ISRO, UGC NET, and `mock_history_removals` fields inside `progress_records`.
3. **Tier 3 (Core Baseline Fallback)**: Drops back to baseline (`solved_questions`, `bookmarks`, `notes`, `mock_history`, `progress_records`) and embeds all stream/tombstone fields inside `progress_records` without dropping data.

---

## 7. Cloud Sync Workflow & Error Resilience

```text
Local Practice Event (Answer solved, Bookmark toggled, Mock submitted)
        │
        ▼
Write to localStorage immediately (0ms) + touch gateqa_sync_meta
        │
        ▼
Is User Signed In?
   ├── NO  ─> Complete.
   └── YES ─> Debounce 750ms (respecting MIN_SYNC_INTERVAL_MS = 120s cooldown;
              cross-tab dedup via BroadcastChannel("gateqa_sync_channel"))
                    │
                    ▼
              Network Available?
                 ├── NO  ─> Retain in gate_qa_sync_queue, flush on 'online'
                 └── YES ─> Conditional GET -> merge -> upsert (progress &/or tracker)
                                 │
                                 ├── SUCCESS ─> Sampled sync_log (~1%; 100% first login), auto-pruned <= 10/user
                                 └── FAILURE ─> Log sync_failed (100%); Tier 2/3 fallback (unless 23514) or retry
```

### Database Size & Retention Guardrails (DEC-323)
- Migration `supabase/migrations/20261201000000_bound_jsonb_and_prune_sync_log.sql` (live verified) adds `CHECK` constraints bounding `pg_column_size(...)` / `char_length(...)` across `user_progress`, `user_tracker`, and `sync_log` (`45` total validated `CHECK` constraints including `20261225000000`), adds `sync_log` indexes, and installs `public.prune_user_sync_log()`.
- Client inserts in `src/utils/cloudSyncManager.js` use `buildBoundedSyncLogEntry()` (`device_info <= 512` chars, `action <= 64` chars, `error <= 500` chars, `payload_snapshot <= 8,192 B`) and `normalizeTrackerScalarPrefs()`.
