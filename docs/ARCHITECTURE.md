# Architecture

GateQA is a static, local-first React SPA hosted on GitHub Pages with an optional, decentralized Supabase backend for user authentication and cross-device cloud sync.

## Runtime Topology

1. Static host serves `dist/`.
2. `src/index.jsx` repairs legacy progress ID storage before mounting `App`, then registers the production service worker.
3. `AuthProvider` initializes the Supabase client (`src/services/supabase.js`) and listens for OAuth state changes (`onAuthStateChange`).
   - If Supabase environment variables are missing, the app operates seamlessly in permanent Guest Mode.
4. `App` initializes the lightweight landing manifest on mount:
   - `QuestionBankManifestService.init()`
5. `FilterProvider` seeds summary state from the manifest and owns filter/progress state.
6. `App` resolves `appView` (`landing | practice | mockSetup | mockExam`) directly from URL params.
7. `QuestionService.init()` and `AnswerService.init()` run only when practice or mock entry needs question data:
   - practice loads the lightweight search index plus answer lookups
   - mock still loads the full question bank
8. UI renders one of:
   - Landing mode selector dashboard (with dynamic sync-refreshed streak, activity heatmap, and 4 core action cards: Practice Questions, Filter Questions, Mock Tests, Performance Insights, and Preparation Tracker)
   - Practice view (filter modal, chips, question card, answer panel)
   - Preparation Tracker view (`/tracker` hierarchical syllabus & progress table)
   - Performance Insights view (`/insights` analytics & review queue)
   - Candidate Profile Hub (`/profile` multi-branch management & data backup)
   - Mock setup shell
   - Mock exam shell
9. Header, subHeader (`PageShell` slot for header-adjacent banners like `HomeMarquee`), calculator, and footer remain shared shell components.

## User Authentication & Cloud Sync Architecture (FEAT-032)

The auth announcement manager provides a non-blocking first-visit sign-in
experiment. Guests see the optional backup message once per browser, while the
post-sign-in confirmation appears only after the authenticated cloud sync
completes successfully and is shown only once per browser. Guest mode remains
fully available when Supabase is unconfigured.
The same manager also presents the GATE DA question-bank announcement once per
browser, using a localStorage dismissal key and an optimized static banner.

GateQA follows a **Local-First Hybrid Architecture**:

```text
[ Browser LocalStorage ] (Primary, zero-latency source of truth)
        │ ▲
        │ │ Pre-Merge Snapshot (gate_qa_backup_<timestamp>)
        ▼ │
[ CloudSyncManager (Union-Merge) ] ◄──► [ Offline Sync Queue (syncQueue.js) ]
        │ ▲
        │ │ HTTPS (Additive Upsert)
        ▼ │
[ Supabase PostgreSQL + RLS ] (Secondary backup & cross-device sync)
```

1. **Zero Data Loss Invariant:**
   - Local device data is never deleted or overwritten during sync.
   - An automatic pre-merge JSON snapshot is stored in `localStorage` before any cloud sync starts.
2. **Additive-Only Union-Merge Algorithm & Bookmark Tombstone Sets (DEC-111):**
   - **Bookmarks with Tombstone Removal Sets:** To prevent cloud sync from resurrecting deliberately unbookmarked questions, GateQA uses an LWW-tombstone set model. Unbookmark actions write question IDs to local tombstone removal sets (`gate_qa_bookmark_removals`, `gateqa-apt-bookmark-removals`, `gate_qa_da_bookmark_removals`, `gate_qa_isro_bookmark_removals`, `gate_qa_ugcnet_bookmark_removals`) and sync them to Supabase (`bookmark_removals`, `aptitude_bookmark_removals`, `da_bookmark_removals`, `isro_bookmark_removals`, `ugcnet_bookmark_removals`). The union-merge algorithm additively merges the tombstone sets across local and cloud, then subtracts the combined tombstones from the unified bookmarks:
     $$\text{Merged Bookmarks} = (\text{Local} \cup \text{Cloud}) \setminus (\text{Local Removals} \cup \text{Cloud Removals})$$
     If a user deliberately re-bookmarks a question, the ID is immediately removed from the tombstone set before the next sync write.
   - **Personal Notes:** Longest Note Wins policy (preserves student effort; falls back to newer timestamp).
   - **Solved Questions:** Deduplicated union of canonical string IDs; legacy attempt maps and numeric-index corruption are recovered.
   - **Aptitude Progress IDs:** Solved and bookmarked IDs sync through dedicated JSONB array columns (`aptitude_solved`, `aptitude_bookmarks`), with `aptitude_bookmark_removals` tombstone protection.
   - **ISRO CS & UGC NET CSE Progress (DEC-314, DEC-354):** Solved IDs use LWW solve/unsolve timestamps; bookmarks use union-minus-removals. Native `isro_*` and `ugcnet_*` ID/tombstone columns (migrations `20261123091644_add_isro_progress_sync.sql` and `20261208000000_add_ugcnet_progress_sync.sql`) are verified live on `public.user_progress` (`32` columns total, including `mock_history_removals` from `20261225000000_add_mock_history_removals.sql`); attempt histories live in `progress_records.isro` and `progress_records.ugcnet`. Tier 2/3 fallback remains for legacy schemas.
   - **Mock Test History & Automatic Snapshot Recovery (DEC-121):** Production mock attempts store `id`, `testType`, `title`, and `submittedAt`. Merging uses `getMockAttemptIdentityKey(item)` to uniquely identify attempts across `id`, `testId`, and fallback timestamps, preventing key collisions (such as legacy `"undefined_undefined"`). Deleted attempt IDs are tracked in `gateqa_mock_history_removals_v1` / `mock_history_removals` and subtracted during union-merge. The merge algorithm filters out empty objects, preserves richer question arrays across local/cloud duplicates, sorts chronologically descending by submission date, and caps history at 50 items. In addition, `recoverMockHistoryFromBackups(storage)` scans `localStorage` pre-merge snapshots (`gate_qa_backup_*`) to automatically resurrect and sync any mock attempts previously lost to cloud sync collisions.
3. **Offline Resilience:**
   - All mutations while offline are queued in `localStorage` (`gate_qa_sync_queue`) with exponential backoff retry and automatic reconnect flushing.
4. **Database Security (Least Privilege):**
   - RLS enabled (not forced) on all four public tables: `profiles`, `user_progress`, `user_tracker`, and `sync_log`.
   - All access restricted to authenticated owners (`(select auth.uid()) = user_id` / `id`). Zero `anon` grants.
   - Automated PostgreSQL trigger `handle_new_auth_user()` provisions `public.profiles` automatically upon Google OAuth sign-up (`search_path = ''`, hardened); `prune_user_sync_log()` retains at most `10` rows/user in `public.sync_log` (`search_path = ''`, hardened). Note: live `handle_user_tracker_updated_at()` drift (`proconfig = null`) is tracked in [`docs/DATABASE.md`](./DATABASE.md).
5. **Persistent Sync Metadata & Conditional Cadence Optimization (DEC-139):**
   - **Persistent Sync Metadata (`gateqa_sync_meta`):** Tracks ISO timestamps in `localStorage` for `lastLocalProgressUpdate`, `lastLocalTrackerUpdate`, `lastSuccessfulProgressSync`, and `lastSuccessfulTrackerSync`.
   - **Derived Dirty States:** `isProgressDirty` and `isTrackerDirty` are derived dynamically by comparing local update timestamps against the last successful sync timestamps, surviving tab closures, page reloads, and mobile browser evictions.
   - **Conditional Table Syncing:** `syncUserData` skips `user_progress` when progress is clean and skips `user_tracker` (`syncTrackerData`) when tracker is clean, reducing routine practice burst traffic from 5 requests to 2.
   - **Relaxed Sync Cadence (2-Minute Cooldown):** `MIN_SYNC_INTERVAL_MS = 120_000` (2 minutes). Routine student actions are debounced (750ms) while respecting the 2-minute cooldown window.
   - **Lifecycle & Visibility Sync:** `visibilitychange` listener attempts best-effort sync on tab hide if dirty and catches up on tab reveal if dirty (bypassing the routine cooldown with `{ ignoreCooldown: true }`).
   - **Cross-Tab Deduplication:** Uses `BroadcastChannel("gateqa_sync_channel")` with `storage` event fallback on `gateqa_sync_meta` so concurrent tabs coordinate sync completions and cancel redundant pending timers.
   - **Sampled Audit Logging (`sync_log`):** Writes audit rows 100% on failure or first-login-merge, and samples ~1% on routine successes (using an injectable `shouldSampleSuccess` sampler for deterministic testing), wrapped in defensive `try / catch` to avoid backend failure cascades.
   - **Startup Invariant:** Initial session mount triggers a sync with `{ force: true }` participating in the full GET → merge → POST flow, preserving multi-device merge safety while pushing pending local changes.
   - **UI Sync Telemetry:** `UserProfileMenu.jsx` displays relative sync time (`Synced just now`, `Synced 2m ago`) and provides an unobtrusive manual "Sync now" button (`#user-manual-sync-btn`).

## Error Boundaries

- `src/components/ErrorBoundary/ErrorBoundary.jsx` wraps route content that is expensive or async-heavy.
- `App.jsx` places boundaries around:
  - `HomePage`
  - `ExplorePage`
  - `SolvePage`
  - `InsightsPage`
  - `TrackerPage`
  - `ProfilePage`
  - `MockShell`
- Failures inside those trees now render a local retryable fallback instead of collapsing the entire SPA.
- Question stem fallbacks inside `MockTestShell.jsx` and `ErrorBoundary.jsx` render explicit `(Error code: ${code})` when errors with numeric codes or storage quota errors occur.

## Mock Test Engine & CBT Runtime (DEC-122)

- **Dynamic Getters & OOM Prevention**: `MockTestContext` provider value exposes `timeLeft` and `questionTimeSpent` as dynamic object getters referencing `liveAttemptRef.current`. They are excluded from `useMemo` dependencies so that 1-second countdown ticks run at 60 FPS without re-rendering `MockTestShell`, `MockTestQuestion`, or `<MathContent>`. This eliminates Chromium renderer memory exhaustion crashes (Error code 11) caused by hundreds of continuous MathJax SVG typesetting cycles.
- **Synchronous Live Time Spent Tracking**: Per-second elapsed time on active questions updates synchronously in `liveAttemptRef.current.questionTimeSpent` without dispatching React state updates every 1,000ms. React state is committed only on question navigation (`goToQuestion`), submission (`finalizeSubmission`), and attempt restoration.
- **Exited Test Lifecycle Invariant**: Exiting an active test via `handleFastExitToLanding` explicitly calls `endMockTest()`, clearing active attempt keys (`gate_qa_mock_active_attempt_v1`, `gate_qa_mock_attempt_v1`) from both `localStorage` and `sessionStorage`. Component unmount does not invoke `handleFlush()`, preventing resuscitation of exited tests on subsequent visits to `/mock`.
- **Attempt Staleness & Active Invariant**: Stored attempts require `status: "active"` and enforce staleness validation (`Date.now() - savedAt <= 2 * configuredDuration`).
- **Deferred Hydration Validation in Custom Builder**: `validateMockQuestionForPool` recognizes deferred hydration questions (`APT-` and `_detailShard`), bypassing premature `missing_answer` checks for aptitude questions whose detail shards are fetched on-demand at test start.

## Dark Mode

- Theme selection is stored under `gate_qa_theme`.
- `AppHeader.jsx` applies the active theme by setting `document.documentElement[data-theme]`.
- The app defaults to `prefers-color-scheme` when there is no stored preference.
- `/mock` is intentionally forced to light mode and hides the dark-mode toggle to preserve exam parity.
- `src/index.css` carries the shared `[data-theme="dark"]` token palette plus utility-class overrides for older Tailwind-heavy surfaces.

## PWA / Offline

- `index.html` ships a web manifest and mobile install metadata.
- `src/index.jsx` registers `public/sw.js` only in production builds.
- `public/sw.js` precaches the shell and runtime-caches the manifest, search index, detail shards, answer payloads, and static assets.
- `public/offline.html` is used as the navigation fallback when shell content is unavailable offline.

The landing route now stays on a lightweight startup path:

- `index.html` no longer includes Google Fonts or MathJax tags (Google Analytics gtag.js is included but loaded asynchronously)
- `App.jsx` lazy-loads practice and mock shells only when the user enters them
- `src/components/Math/MathRuntime.jsx` imports MathJax only inside practice/mock runtime
- `src/utils/analytics.js` defers the single remaining analytics provider until first interaction or idle

## Pre-rendering and SEO Alias Routes

- Script: `scripts/prerender-seo-pages.mjs`
- Outputs: 3,605 pre-rendered static HTML files in `dist/` (covering all 14 subjects, exam years, 3,500+ question pages with solutions, blog, static info pages, and short-form editorial alias routes).
- Pre-rendering generates SEO-optimized HTML copies with Schema.org JSON-LD markups (`QAPage`, `Quiz`, `BreadcrumbList`, `WebPage`, `FAQPage`) and crawler-readable contents while seamlessly preserving client-side React SPA routing on hydration.
- **String Replacement Pattern Resilience (DEC-161)**: Head and tag substitutions in `prerender-seo-pages.mjs` strictly use function replacers (`() => replacement`) rather than plain replacement strings. This guarantees that mathematical notation and LaTeX containing `$` tokens (such as `$'` in `$'1'$` or `$2$'s complement`) are never evaluated by JavaScript's `String.prototype.replace()` as substitution tokens (which would duplicate the entire document tail into `<meta>` or `<script>` tags).
- **JSON-LD Script Tag Escaping**: `<` is safely escaped as `\u003c` in all JSON-LD strings across `prerender-seo-pages.mjs` and `src/components/SEO/SEOHead.jsx` to ensure HTML parsers never prematurely terminate `<script>` blocks if question contents contain HTML tags.
- Post-build step outputs `dist/sitemap-questions.xml` containing only verified static question pages.
- Automated regression suite: `src/tests/prerenderSeo.test.js` audits generated dist files and validates JSON-LD syntax integrity across all question pages.

### Editorial blog namespace (DEC-244)

- The 11 editorial articles use canonical `/blog/:slug` paths. Five practice landing pages retain their existing root paths.
- `src/data/editorialPages.js` normalizes article paths, metadata, breadcrumbs, and internal editorial links. `src/data/editorialRoutes.js` remains a compact route manifest so the eager app shell and global drawer do not import the full rich-copy corpus.
- `src/utils/blog.ts` and `src/types/blog.ts` provide typed lookup, ordering, category, date, and reading-time helpers. `BlogArticlePage.tsx` resolves slugs and reuses `EditorialPage.jsx` for the established rich-copy renderer and table of contents.
- The client app redirects each old article root path with `Navigate`. `scripts/prerender-seo-pages.mjs` emits a static HTML compatibility redirect for each old path and article/list JSON-LD. Unknown direct `/blog/:slug` requests receive a blog-specific not-found response from `public/404.html`.
- The sitemap remains driven by canonical editorial `page.path` and actual `dateModified` values; legacy paths are excluded. Unknown `datePublished` values remain omitted rather than being copied from modification dates.

## LLM-Assisted Question Explanation Subsystem (AUG-014)

GateQA provides an external assistance layer allowing students in Practice mode (`/practice/question/:id`) to send questions to their preferred external LLM (ChatGPT, Gemini, Claude, DeepSeek, Perplexity) for conceptual, step-by-step deconstruction with zero backend/API cost.

```text
[ Current Question ]
        │
        ▼
[ Prompt Builder (llmPromptBuilder.ts) ] ──► Pedagogical Template + Clean LaTeX/HTML + Options
        │
        ▼
[ LLM Redirect Service (llmRedirectService.ts) ]
   ├── Prefill URL (ChatGPT ?q=..., Perplexity ?q=...)
   └── Clipboard Fallback (Gemini, Claude, DeepSeek) + Web App Launch
        │
        ▼
[ User's Preferred External LLM ]
```

1. **Strict Privacy Invariant**: Only sanitized question text, options, and structured instructions are sent. No user IDs, emails, progress, bookmarks, notes, or auth tokens are ever transmitted.
2. **Local-First & Multi-Provider Preference**: Preferred provider is stored in `localStorage` (`gateqa_llm_preference`, defaults to `chatgpt`). Managed via `useLLMPreference()` hook with reactive custom event dispatching (`gateqa:llm-preference-changed`).
3. **Universal Clipboard Fallback**: Automatically copies the prompt to the clipboard before opening external providers, preventing data loss on long URLs or web apps without query injection.
4. **Practice Mode Exclusivity**: Available in `AnswerPanel.jsx` (desktop toolbar and mobile 2x2 touch grid); excluded from Mock Test mode to preserve CBT exam integrity.


## Four-layer initialization model (2026-02-25)

### Layer 1: Build-time precompute

- Script: `scripts/precompute-subtopics.mjs`
- Output: `src/generated/subtopicLookup.json`
- Precompute runs before dev/build via npm scripts.
- Purpose: remove runtime regex/normalization cost for subtopic and alias lookup.

### Layer 2: Chunked normalization

- `QuestionService._processChunked(rows, chunkSize=500)` processes question rows in chunks.
- Uses yielding (`setTimeout(..., 0)`) to avoid long main-thread blocking.

### Layer 3: Memoized filter engine + split contexts

- `FilterContext` is split into:
  - `FilterStateContext` (data)
  - `FilterActionsContext` (callbacks)
- Hooks:
  - `useFilterState()`
  - `useFilterActions()`
- `useFilters()` has been removed permanently.
- `filteredQuestions` is computed via `useMemo` in `FilterContext`.

### Layer 4: localStorage init cache

- `INIT_CACHE_VERSION = 'v11'`
- runtime keys `gateqa_index_cache_v11` and `gateqa_full_bank_cache_v11`
- `_readCache()` migrates by removing legacy `gateqa_init_cache_v1`, `gateqa_init_cache_v2`, `gateqa_init_cache_v3`, and `gateqa_init_cache_v7`.
- `_writeCache()` handles quota/storage errors via `isQuotaExceededError()`.
- Filter defaults treat the current year as the fallback max year until structured question data is loaded, so newly imported years such as 2026 can appear in the filter UI as soon as the cache is refreshed.
- Cache version should be bumped whenever the live question bank is replaced with a materially repaired snapshot, such as the 2026-04-04 historical paper repairs.

## Generated public artifacts

Script:

- `scripts/build-public-artifacts.mjs`

Outputs:

- `public/question-bank-manifest.json`
- `public/question-search-index.json`
- `public/question-detail-shards/*.json`
- `public/question-images/*`
- `public/images/aptitude/*`
- `docs/generated/data-status.json`
- `docs/generated/DATA_STATUS.md`
- `artifacts/review/*` local QA reports, ignored by Git

Purpose:

- give the landing page a lightweight manifest contract
- provide a lightweight search/filter index separate from full question HTML
- serve full question HTML in year/set detail shards that are fetched only for active practice questions
- localize GateOverflow blob images into first-party static assets before publish
- localize public aptitude images into first-party static assets before publish
- publish one generated count/status snapshot for docs
- keep remote-image debt visible and enforce the zero-remote-image target

*(Note: Aptitude data shards and index are generated by the `scripts/aptitude-pipeline/build_aptitude_db.py` script. Review reports remain local under `artifacts/review/` and are intentionally not committed.)*

For a comprehensive guide on the hybrid HTML + LaTeX JSON question schema, MathJax rendering engine, and authoring guidelines, see [`QUESTION_FORMAT_AND_LATEX_RENDERING.md`](file:///c:/Users/himanshu/Desktop/GATE_QA/docs/QUESTION_FORMAT_AND_LATEX_RENDERING.md).

These artifacts are generated before dev/build via the npm scripts in `package.json`.

## Services

## `QuestionService`

`QuestionService.ts` is now a thin static facade over three focused modules:

- `src/services/question-service/SubjectTaxonomy.ts`
- `src/services/question-service/QuestionNormalizer.ts`
- `src/services/question-service/QuestionLoader.ts`

Responsibilities:

- Candidate JSON selection with join-coverage scoring.
- Practice-mode index hydration and detail-shard lookup.
- Question normalization (`question_uid`, `exam_uid`, canonical subject/subtopic/type).
- Practice-bank exclusion of non-objective rows, including subjective/descriptive prompts that should not appear in the practice queue.
- Structured tag generation for filter UI.
- Init cache read/write and migration.

Performance constants:

- `MAX_SUBTOPICS_PER_QUESTION = 1`
- `INIT_CACHE_VERSION = 'v11'`

BUG-007 guardrail:

- Subtopic extraction is capped to first matched subtopic per question to prevent section-tag contamination.

## `AnswerService`

Answer resolution order:

1. Special Aptitude (`APT-*` embedded answer), GATE DA (`DaQuestionService`), or ISRO CS (`IsroQuestionService`)
2. by `question_uid` (`answersByQuestionUid`)
3. by `answer_uid` (`v<volume>:<id_str>`)
4. by `exam_uid`
5. by lightweight GA overlay fallback (`overlayAnswersByQuestionUid` via `GaOverlayService.ensureAnswersLoaded()`, `DEC-333`) or shard `answer_meta`
6. unsupported registry sentinel (`type: "UNSUPPORTED"`)

## `AptitudeQuestionService`

`AptitudeQuestionService.ts` manages the standalone Aptitude bank (currently 16,873 questions across English, Quant, and Reasoning).

Responsibilities:
- Handles loading of `public/aptitude-search-index.json`.
- Lazily fetches question detail shards via `ensureQuestionDetail()` from `public/data/aptitude/{subject}/{subtopic}.json`.
- Ensures zero interference with GATE progress by utilizing separate localStorage keys (`gateqa-apt-solved-questions`, `gateqa-apt-bookmarked-questions`).

Performance:
- 60 subject/subtopic shards prevent sending a massive monolithic aptitude payload to the client.
- The search index drives the Explore page filter and search.

## `IsroQuestionService` (DEC-142)

`IsroQuestionService.ts` manages the external ISRO Scientist/Engineer 'SC' Computer Science examination bank (1,070 questions across 13 examination years: 2007–2020 legacy papers + 2023 & 2025 Set A papers).

Responsibilities:
- Lazily fetches the master question set `public/data/isro/isro-all.json` and answer key registry `public/data/isro/answers-isro.json`.
- Normalizes questions into standard `QuestionRecord` shapes with `question_uid` formatted as `isro:cs:<year>:q<num>` and `exam_uid` as `isro-<year>-q<num>`.
- Normalizes subject taxonomy across 12 canonical subjects (`algorithms`, `coa`, `cn`, `compiler`, `dbms`, `digital-logic`, `discrete-math`, `engg-math`, `general-aptitude`, `os`, `toc`, `other`) with namespaced `isro:<subject-slug>` tags to prevent topic cross-contamination with GATE CSE.
- Dynamically assigns marks metadata:
  - **Legacy papers (2007–2020)**: `marks: 3`, `negativeMarks: 1`
  - **Revised papers (2023 & 2025)**: `marks: 1`, `negativeMarks: 0.33`
- Supports single question lookup by UID (`getQuestionByUid`) and direct answer resolution via `AnswerService.ts`.
- Preserves absolute isolation from the GATE CSE (3,682 questions), GATE DA (195 questions), and Aptitude (36,836 questions) question banks during practice exploration. In Performance Insights (`/insights`), all valid ISRO CSE questions and user attempts seamlessly contribute to the **CS Insights** section and canonical CS subject/topic taxonomy (DEC-160).

## `GaOverlayService` & Non-Enrolled Detail Loaders (DEC-333)

`src/services/GaOverlayService.ts` (backed by pure `src/utils/gaOverlayHydrator.js`) provides lazy, deduplicated access to Unified All-Branch GATE GA (`public/data/ga/all-branches-search-index.json`, 993 distinct GA questions, 402.15 KB raw / 106.65 KB gzip; Special Aptitude `APT-*` excluded):
- **Deferred Answers (`ensureAnswersLoaded`)**: Lazily fetches `public/data/ga/ga-answers-v1.json` (53.87 KB raw / 4.99 KB gzip, 1,266 UIDs), registers lightweight fallback answers in `AnswerService.registerOverlayAnswers()`, and seeds `DaQuestionService.seedAnswers()` so non-CSE/non-DA browsers never download the 6.14 MB `answers_by_question_uid_v1.json` or 68 KB DA registry just to grade GA.
- **Three-Path Detail Resolution (`ensureQuestionDetail`)**: Dispatches across `branch-shard` (`BranchQuestionService.loadDetailShard` with `uid -> legacy_uid` fallback), `da-shard` (`DaQuestionService.ensureQuestionDetail` via `ensureAnswersLoaded()` + `loadDetailShard(year)` without invoking `DaQuestionService.init()` for `da:YYYY:*` or overlay rows), and `cse-shard` (`QuestionService.loadDetailShard` + `buildDetailedQuestion`), preserving `track`, `source_papers`, `alias_uids`, `alias_streams`, `group_key`, `subjectSlug: "ga"`, and `_isGaOverlay: true`.
- **Standalone DA Deep-Links**: `DaQuestionService.ensureAnswersLoaded()` and `ensureQuestionDetail("da:YYYY:...")` load the year shard directly without downloading the full DA technical `manifest.json` or `search-index.json` when DA is not enrolled.

## `FilterContext` Pool Split, Route Gating & Mock Isolation (DEC-334)

- **Preference Hook (`src/utils/allGateGaPreference.ts`)**: Stores `gateqa_all_gate_ga_enabled` (`false` default) and never auto-persists from transient URLs or standalone Solve links.
- **Route-Gated Lazy Overlay (`src/contexts/FilterContext.tsx`)**: Dynamically imports `GaOverlayService` only when `shouldMergeGaOverlay` is active on `/practice*`, `/tracker*`, `/insights*`, or explicit `?gaBranches=` URLs, guaranteeing **0** overlay network fetches on Landing (`/`), Editorial, Blog, Profile, and `/mock` (`<MockBranch>` passes `disableGaOverlay`).
- **Dual-Pool Isolation (`practice*` vs paper-scoped)**:
  - Practice views (`ExplorePage`, `SolvePage`, `SessionContext`, `ProgressManager`, `QuestionPickerList`) read `practiceQuestions`, `practiceFilteredQuestions`, `practiceStructuredTags`, `practiceTotalQuestions`, `practiceValidQuestionIdSet`, and `questionByUidMap` (with overlay dominance on colliding UIDs and `legacy_uid` / `alias_uids` lookup).
  - Strictly paper-scoped consumers (`MockTestContext` / `MockTestShell`, Tracker denominators, paper progress counters) continue reading `mockEligibleQuestions ?? allQuestions`, `filteredQuestions`, `structuredTags`, and `totalQuestions`.
- **Special Aptitude & Non-GA Preservation (`CC-72`)**: `?track=aptitude` disables overlay merging, `GATE_GA_SUBJECT_TOKENS` prevents `quantitative-aptitude` / `verbal-aptitude` from colliding with Special Aptitude `quant`, and toggling `includeCse` / `includeDa` / branch filters off preserves unified GA selections when `allGateGaEnabled` is ON.

## Filter and progress state model

### Filter state (`FilterStateContext`)

- `selectedYearSets`
- `yearRange`
- `selectedSubjects`
- `selectedSubtopics`
- `selectedTypes`
- `hideSolved`
- `showOnlySolved`
- `showOnlyBookmarked`
- `searchQuery`

### Multi-Track Filtering (GATE CSE, GATE DA, ISRO CS)

When optional tracks are toggled:
- **GATE CSE**: Always available by default (3,682 questions spanning 1987–2026). Handled via `TopicFilter.tsx`, which strictly isolates genuine GATE CSE subjects by filtering out `isro:` and `da:` prefixes (DEC-147).
- **GATE DA (`includeDa`)**: Merges 195 DA questions with track key `da:<year>:set-<n>` and purple badges. Displayed in dedicated `DaToggle.jsx` card.
- **ISRO CS (`includeIsro`)**: Merges 1,070 ISRO CS questions with track key `isro:<year>:set-1` and amber badges.
  - Enabled via the `useIsroEnabled()` hook (`src/utils/isroPreference.ts`) and stored under `gateqa_include_isro`.
  - When enabled, `structuredTags.yearSets` dynamically includes ISRO examination years (2007–2025) and `structuredTags.subjects` presents the 12 ISRO subjects.
  - ISRO subjects (`isro:<slug>`) are strictly isolated to the dedicated `IsroToggle.jsx` card and never leak into `TopicFilter.tsx` or GATE CSE auto-expansion states (DEC-147).
  - When disabled, ISRO filter tokens are automatically pruned from active filter state (`selectedYearSets`, `selectedSubjects`, `selectedSubtopics`) so student views are never corrupted.
  - Progress tracking operates independently via dedicated local storage keys (`gate_qa_isro_solved_questions`, `gate_qa_isro_bookmarked_questions`, `gateqa_isro_progress_v1`); optional cloud sync mirrors this state without changing the local-first source of truth (DEC-314).

### Actions (`FilterActionsContext`)

- `updateFilters`, `clearFilters`
- `toggleSolved`, `toggleBookmark`
- `setHideSolved`, `setShowOnlySolved`, `setShowOnlyBookmarked`
- `refreshProgressState`
- question lookup/progress helpers

### Scoped subtopic filtering

- A reverse map `subtopicToSubjectSlug` is built from structured tags.
- Subtopic predicates are applied within their parent subject scope.
- Selecting subtopics can auto-add parent subjects.
- URL-hydrated subtopics are normalized through the same parent-subject auto-add path before filtering.
- Deselecting subjects removes orphaned subtopics.

### Search filtering

- `searchQuery` is normalized as trimmed, lowercase, whitespace-collapsed text.
- `filteredQuestions` applies tokenized AND matching against index-row `question.searchText`.
- Search uses `useDeferredValue` so live typing does not block the rest of the filter work.
- Search stays index-only in practice mode and does not require `ensureQuestionDetail()` or shard fetches.

## Session Queue & Practice Modes (FEAT-012, Updated 2026-08-20)

Practice sessions operate in one of two distinct modes:

1. **Ordered Filtered Queue (`mode: "ordered"`)**:
   - Initiated when navigating from Explore Questions with active filters (`handleStartFilteredPractice`, `handleOpenQuestion`) or opening a question with explore search parameters (`hasExploreContext`).
   - The queue contains exactly the filtered subset of questions in fixed order.
   - Header badge displays `CURRENT FILTERED QUEUE` and `Question X of Y` (e.g. `Question 1 of 58`).
   - Previous and Next buttons navigate strictly within the filtered queue without falling back to the global question bank.
   - Preserves explore query parameters (`?subjects=...`) across all question transitions.

2. **Random / Standalone Session (`mode: "random"`)**:
   - Initiated when starting random practice from the Home page CTA (`handleStartRandomPractice`) or opening a standalone direct question URL without search parameters.
   - Header badge displays `RANDOM SESSION` and `Question details`.
   - Uses stratified multi-bucket shuffle with topic memory to guarantee subject and subtopic diversity.

### State (`SessionContext`)

- `sessionMode: "ordered" | "random" | null` — active session mode.
- `sessionQueue: uid[]` — active question walk array.
- `sourceQuestionUids: uid[]` — canonical pool of UIDs backing the current session.
- `currentIndex: number` — zero-indexed pointer into `sessionQueue`.
- `seenThisSession: Set<uid>` — ephemeral in-memory set (React ref), cleared on page reload and filter change. Never persisted to localStorage.
- `showExhaustionBanner: boolean` — true when the user exhausts the random shuffle queue.

### Navigation State Contract (`getNavigationState`)

```typescript
interface NavigationState {
  mode: "ordered" | "random" | null;
  index: number;
  total: number;
  currentIndex?: number;
  totalInQueue?: number;
  previousUid: string | null;
  nextUid: string | null;
  canGoPrevious: boolean;
  canGoNext: boolean;
}
```

### Bucket Priority Order (Random Sessions)

In random sessions, the queue is built using stratified topic memory and priority-weighted buckets:

1. **Bucket 1 (front):** UIDs not in `seenThisSession` AND not in `solvedQuestionIds` — never seen, unsolved.
2. **Bucket 2 (middle):** UIDs not in `seenThisSession` AND in `solvedQuestionIds` — never seen this session, already solved.
3. **Bucket 3 (back):** UIDs in `seenThisSession` — already seen this session.

Each bucket is stratified and diversified across subjects and subtopics. Final random queue = Bucket 1 + Bucket 2 + Bucket 3.

### Queue Lifecycle

- **Filter Change in Explore:** resets filtered question pool; starting practice passes `filteredQuestions` to `startOrderedSession`.
- **Explore to Solve Navigation:** `SolvePage.jsx` inspects `hasExploreContext` (`location.search`). If search parameters exist, it synchronizes with the filtered question set in ordered mode.
- **Direct Link (No Search Params):** `SolvePage.jsx` boots a standalone random session displaying `RANDOM SESSION → Question details`.
- **Next / Previous Navigation:** increments/decrements `currentIndex`, preserves search parameters in the URL, and updates queue position badges.
- **End of Filtered Queue:** `canGoNext` is false on the last question; queue boundaries are strictly respected.
- **End of Random Queue:** triggers exhaustion banner and reshuffles fresh randomized pool with topic rotation.

## Landing / Mode Selection (FEAT-017, 2026-02-28)

`App.jsx` owns transient UI state:

- `appView`: `landing | practice | mockSetup | mockExam` (never persisted)
- `shouldOpenFilterOnEnter`: one-shot `ref` used to auto-open `FilterModal` when entering targeted practice

Mount-time URL-to-view resolver (one-shot on mount):

1. If `?question=<uid>` exists -> force `practice` (deep-link wins)
2. Else check `?mode=`:
   - `random` -> `clearFilters()` then `practice`
   - `targeted` -> set one-shot filter-open flag then `practice`
   - `resume` -> `practice` without clearing filters
   - `mock` -> `mockSetup` or `mockExam` when the feature flag is enabled
   - any other non-mock mode value -> `practice` for backward compatibility
3. Else if any shareable filter params exist (`years`, `subjects`, `subtopics`, `range`, `types`, `search`) -> `practice`
4. Else -> `landing`

Landing actions:

- Random start always calls `clearFilters()` before entering practice.
- Targeted start sets the one-shot auto-open modal flag and keeps any existing filter state intact.
- "Continue where you left off" resumes the current practice/question/filter state instead of routing through random mode.
- Mock card is visible and provides access to the Mock Test portal.
- "Continue where you left off" is shown only when solved or bookmarked local progress exists.

`?mode=` writes use `window.history.replaceState(...)` only.

## Mock Test Architecture Refactor (2026-04-06)

### 1. Top-Level Layout Split (`App.jsx`)

`AppRuntime` now checks if the current route is `/mock` at the top level:

- **If on mock** → renders `MockBranch` with its own isolated `FilterProvider`, completely separate from practice mode.
- **If not on mock** → renders the existing `FilterProvider` → `SessionProvider` → `PracticeRoutes` tree.

This guarantees zero shared effects between mock and practice, eliminating navigation race conditions. The legacy `MockRoute` component handling mock-specific overrides was eliminated, keeping navigation straightforward.

### 2. Exam Tab Close Protection (`MockTestShell.jsx`)

- Added a `beforeunload` event listener that activates when `testActive` is `true`.
- The browser will natively show a confirmation dialog if the user attempts to close or reload the tab during an active exam.

### 3. Effect Guards (`MockTestShell.jsx`)

- All step-modifying effects in `MockTestShell` now actively check `exitInProgressRef` before making any state changes.

### 4. Mock Auto-Award Policy

- `MCQ`, `MSQ`, and `NAT` remain the only normally evaluated answer types.
- `AMBIGUOUS` and `MARKS_TO_ALL` records are mock-only auto-awarded questions: they count toward paper completeness, add their marks automatically, and do not require a response.
- Auto-awarded mock questions are not converted into normal answers and are not written back as solved practice progress.

### Key Benefits

- **No race conditions**: Mock and practice environments cannot interfere with each other.
- **Better performance**: Components like `SessionProvider`, `ScrollToTop`, `LegacyNavigationHandler`, and practice pageview tracking do not mount or run during exams.
- **Tab close protection**: Prevents accidental exam loss during active tests.
- **Cleaner codebase**: Eradicated mock conditional logic intertwined with practice setups.

### 5. Custom Builder Customization (2026-07-16)

The Custom Mock Test Builder has been enhanced to support granular configuration parameters stored in `setupState`:
- **Solved Questions Policy (`solvedFilter`)**: Enforces how solved questions are selected for a custom mock test pool:
  - `"unsolved"` (default): Excludes questions the user has already solved.
  - `"all"`: Includes both solved and unsolved questions.
  - `"solved_only"`: Excludes unsolved questions, focusing the mock test pool entirely on revision of previously solved questions.
- **Custom practice duration (`customDurationMode` & `customDurationMinutes`)**: Allows manual override of the default adaptive duration calculation:
  - `"adaptive"` (default): The exam duration dynamically scales based on the available questions in the filtered pool.
  - `"manual"`: Enforces a manual duration specified by `customDurationMinutes` (integer clamped between 5 and 180).

### 6. Subject-Stratified Uniform Question Sampling (DEC-148)

To eliminate the 50x frequency skew and rare subtopic starvation caused by legacy round-robin subtopic queues:
- **Dedicated Custom Sampler (`src/utils/mockSampling.ts`)**: Custom Builder decouples from Full Mock's `balancedSample` and invokes `sampleSubjectStratifiedQuestions` via `buildCustomMockSelection`.
- **Mathematical Guarantees**:
  - **Single Subject**: 100% pure uniform random sampling across the pool ($P(q_i) = \text{targetCount} / |Pool|$).
  - **Multi-Subject**: Equal/balanced quota allocation across selected subjects, followed by 100% uniform random selection within each subject stratum ($P(q_i \mid q_i \in S) = \text{quota}(S) / |Pool_S|$).
  - **Small/Exhausted Pools**: Bounded by pool size; unfulfilled slots are redistributed across remaining active subjects.
- **Empty Pool Guard**: When filtered pool count is 0, the attempt is blocked with clear resolution guidance.

### 7. Multi-Branch Mock Exam Loading & Dynamic Section Title Resolution (DEC-182)

- **Multi-Branch Context Loading**: `MockTestContext.tsx` integrates `BranchQuestionService` alongside `DaQuestionService` and `AptitudeQuestionService` to lazily hydrate `mockQuestionPool` for enrolled disciplines (`ec`, `ee`, `me`, `ce`). A dedicated `branchMockLoading` flag guards state transitions.
- **Section 2 Dynamic Track Resolution**: Instead of hardcoding "Computer Science and Information Technology", Section 2 is dynamically derived via `resolveCoreSectionTrack({ currentQuestion, questions, attemptMeta })` and `getBranchSectionInfo(track)` (`src/utils/mockTest.js`).
  - Maps `ec` -> "Electronics and Communication Engineering", `ee` -> "Electrical Engineering", `me` -> "Mechanical Engineering", `ce` -> "Civil Engineering", `da` -> "Data Science and Artificial Intelligence", and `cs`/`cse` -> "Computer Science and Information Technology".
  - If the active question is General Aptitude (Section 1), the track falls back to the exam's overall paper track or technical questions pool; if the active question is technical (Section 2), it dynamically matches the question's authentic discipline.
  - Rendered across `MockTestHeader.jsx` (desktop full name, mobile short badge), `QuestionPalette.jsx` (palette section header), and `MockTestResults.jsx`.
- **Authentic Question Ordering & GA Distribution**:
  - `build-branch-shards.mjs` categorizes questions strictly via tag-based GA detection (`/general\s*aptitude|aptitude/i`), ensuring all modern 65-Q papers feature exactly 10 GA (Q56–Q65) and 55 Technical (Q1–Q55) questions, with 0 GA for pre-2010 papers.
  - `MockCatalogService.js` invalidates cache across branch switches (`lastBranchKey`) and respects authentic `orderIndex` parsed from UIDs.


## URL contract

Synchronized params:

- `mode`
- `question`
- `years`
- `subjects`
- `subtopics`
- `range`
- `types`
- `search`
- `hideSolved`
- `showOnlySolved`
- `showOnlyBookmarked`

`question` is preserved during filter URL writes.
`mode` is written on landing mode start with `replaceState` (never `pushState`).

## UI component map

- `Header` (filter/calculator controls)
- `ErrorBoundary`
- `Landing/ModeSelectionPage`
- `Landing/ModeCard`
- `FilterModal`
- `FilterSidebar`
  - `ProgressBar`
  - `ProgressManager` (JSON/CSV export, import)
  - `ProgressFilterToggles`
  - `TopicFilter`, `YearFilter`, `YearRangeFilter`
- `ActiveFilterChips`
- `Filters/IsroToggle.jsx` (amber toggle with collapsible subject taxonomy)
- `Question`
- `AnswerPanel`
- `CalculatorWidget`
- `MobileBottomNav`
- `InsightsPage`
- `Footer` + policy/support modals

## Data persistence keys

- `gate_qa_solved_questions`
- `gate_qa_bookmarked_questions`
- `gateqa-apt-solved-questions`
- `gateqa-apt-bookmarked-questions`
- `gateqa_include_isro` (toggle state for ISRO CS stream)
- `gate_qa_isro_solved_questions`
- `gate_qa_isro_solved_timestamps`
- `gate_qa_isro_bookmarked_questions`
- `gate_qa_isro_solved_removals`
- `gate_qa_isro_bookmark_removals`
- `gateqa_isro_progress_v1` (ISRO attempt metadata)
- `gate_qa_progress_metadata`
- `gateqa_progress_v1` (attempt metadata, used by AnswerPanel)

## Invariants

- `hideSolved` and `showOnlySolved` are mutually exclusive.
- `question` query param must not be dropped during filter sync.
- `clearFilters()` resets all filter dimensions, including `searchQuery`.
- `?question=<uid>` must always bypass landing and open practice.
- Shared filter URLs (`years`, `subjects`, `subtopics`, `range`, `types`, `search`) must bypass landing.
- Random mode must clear filters before entering practice.
- Targeted mode must open the filter modal once after entering practice.
- `appView` is not persisted to localStorage.
- `?mode=` writes must use `replaceState`.
- Build must include `.nojekyll` and synced calculator assets.
- Build should also include generated manifest, search index, and detail-shard artifacts.
- `base` in `vite.config.js` is `/` for custom domain hosting at `gateqa.in`.

## CSS Deferral Analysis

`src/index.css` is **~5 KB** total (202 lines). Breakdown:

- `:root` light-mode vars (L5–19) — needed for first paint
- `[data-theme="dark"]` overrides (L21–131) — not needed for first paint, but tiny
- Resets and typography (L132–194)
- `.logo-icon` (L196–201)

**Decision: no-split — too small to justify.** At 5 KB uncompressed (~1.6 KB gzip), the overhead of an async loader, FOUC risk, and extra HTTP request outweigh any LCP gain from deferring dark-mode overrides. The entire file is inlined into the landing CSS chunk by Vite's `cssCodeSplit`, which is already efficient.

## Bundle Composition

Verified via `npm run build` (2026-05-08). Chunks sorted by size:

| Chunk | Raw | Gzip | Notes |
|-------|-----|------|-------|
| `vendor-misc` | 458.25 kB | 136.41 kB | shared third-party runtime |
| `index` (app shell + landing) | 150.58 kB | 40.87 kB | routing, Home/Landing, PageShell |
| `vendor-react` | 142.34 kB | 45.83 kB | React 18 + ReactDOM + Scheduler |
| `MockShell` | 81.04 kB | 22.02 kB | **Lazy chunk** - mock test context + UI |
| `ExplorePage` | 45.38 kB | 12.03 kB | **Lazy chunk** - explore/browse |
| `InsightsPage` | 45.26 kB | 10.65 kB | **Lazy chunk** - practice analytics + mock history tab |
| `vendor-ui` | 41.04 kB | 15.40 kB | react-icons, rc-slider |
| `vendor-animation` | - | - | isolated chunk for `framer-motion` |
| `SolvePage` | 22.71 kB | 7.01 kB | **Lazy chunk** - solve/practice question |
| `CalculatorWidget` | 8.05 kB | 3.14 kB | **Lazy chunk** - scientific calculator |
| `vendor-mathjax` | 5.88 kB | 2.26 kB | MathJax loader shim (deferred) |
| `Toast` | 0.37 kB | 0.30 kB | **Lazy chunk** - toast notification |

Key observations:

- **MathJax is NOT in the landing chunk.** `vendor-mathjax` is a separate lazy chunk loaded only inside practice/mock shells.
- **Practice pages and MockShell are lazy chunks**, loaded on-demand when the user enters practice, solve, insights, or mock mode.
- **Mock history now lives inside `InsightsPage`**; `/history/mock-tests` redirects to `/insights?tab=mock-history`.
- CSS is split into `index`, `MockShell`, and `vendor-ui`. MockShell CSS loads only with its JS chunk.

## Startup Split Status (Phase 1 / 1b)

The startup split is now live end to end:

- Landing boots from `public/question-bank-manifest.json`.
- Practice boot loads `public/question-search-index.json` instead of the full bank.
- `QuestionService` and `AnswerService` initialize only when practice, deep-link, or filter URLs require question data.
- `FilterProvider` can seed totals/year ranges/subject lists from the manifest before the full bank is loaded.
- Practice route pages and the mock shell are lazy-loaded from `App.jsx` instead of being parsed on cold landing load.
- Practice question HTML is fetched lazily from `public/question-detail-shards/*.json` for the active question only.
- Mock mode still requests the full bank, which keeps the existing setup/exam flows intact.
- MathJax runtime loads only inside practice/mock shell code.
- The app uses one deferred GoatCounter loader instead of eager third-party tags in `index.html`.
- Bundle budget CI gate (`qa:validate-bundle-budget`) enforces chunk limits on every build.
- Landing network CI gate (`qa:validate-landing-network`) ensures the landing path stays lean.

## Performance Insights & Multi-Branch Analytics Engine (FEAT-033)

The Performance Insights engine (`/insights`) analyzes practice attempts, mock exam sessions, review queues (spaced repetition), weak subtopics, and exam history.

```text
[ Global Progress Store (gateqa_progress_v1, gateqa_da_progress_v1, gateqa_apt_progress_v1, gateqa_isro_progress_v1) ]
                                              │
                                              ▼
                            [ weakTopicAnalyzer.js (0ms Memoized Cache) ]
                                              │
                      ┌───────────────────────┴───────────────────────┐
                      ▼                                               ▼
      [ Track Scoping Engine (DEC-160) ]                  [ Unified Study Momentum ]
  • CS: 10 Core CSE + GA + ISRO CSE (1,070 Qs)              • Daily Streak & Heatmap
  • DA: 7 Core DA + GA (195 Qs)                             • Earned XP & Level
  • APTITUDE: Dedicated Special Aptitude (36k+ Qs)          • Active Practice Days
  • COMBINED: Full Deduplicated Pool
```

1. **Standardized 4-Category Multi-Branch Architecture (DEC-160, DEC-159):**
   - **Unified Momentum:** Daily learning streak, XP, active days, and streak freezes remain global and uninterrupted across all question solving.
   - **Standardized Top-Level Categories:** Exactly 4 top-level categories are available throughout the Insights UI: `CS`, `DA`, `APTITUDE`, `COMBINED`.
   - **ISRO CSE Integration in CS:** All valid ISRO CSE questions (`isro:...`) and their attempt records contribute to **CS Insights** analytics (attempted count, correct/incorrect count, accuracy, coverage, weak topics, and review queues) using the canonical CS subject/topic taxonomy (`os`, `cn`, `coa`, `dbms`, `algorithms`, etc.). ISRO questions are strictly isolated from `DA` and `APTITUDE`.
   - **Track-Scoped Metrics:** Subject completion %, skill radar axes, focus areas (weak subtopics), mistakes, and review queues dynamically partition based on the active branch selector (`cs`, `da`, `aptitude`, `all`).
   - **Combined Natural Aggregation & Deduplication:** The `COMBINED` category aggregates CS (including ISRO), DA, and Aptitude without double-counting (enforced via in-memory `seenUids` deduplication).
   - **Subject Progress Sorting (DEC-157):** Supports Coverage (High to Low [default], Low to High) and Accuracy (High to Low, Low to High) persisted under `gateqa_subject_progress_sort`.
   - **Spaced Repetition Review Mode (DEC-158):** Review cards in `SmartPracticeBanner` and `ReviewQueueTab` initialize first-class `'review'` sessions via `startReviewSession` in `SessionContext`, protected from `hideSolved` skipping and persisted in `sessionStorage` (`gateqa_active_session_v1`).
2. **0ms In-Memory Memoization:**
   - `weakTopicAnalyzer.js` reuses in-memory questions passed from `FilterContext.allQuestions`, eliminating redundant network requests for search indexes.
   - Insights results are memoized in memory keyed by progress state and solved counts.
3. **Mathematical Precision:**
   - **Semantic Disambiguation:** Top overview cards cleanly separate unique questions attempted (`questions tried`) from total submission attempts (`of N submissions`).
   - **Weighted Overall Accuracy:** Computed as `totalCorrectAttempts / totalAttemptedCount` rather than unweighted arithmetic means across subjects.
4. **Mock History Integration:**
   - Section-wise score charts dynamically support both CSE (`CS` + `GA`) and DA (`DA` + `GA`) section scoring under generalized `coreScore` tracking.

## Mock Test Subsystem & Exam Runtime Engine (FEAT-034)

The Mock Test subsystem (`/mock`) provides authentic simulation of the GATE computer-based test portal while maintaining local-first data integrity.

```text
[ MockTestProvider (Global Exam State) ]
            │
            ├─► [ MockTimerContext ] ──► [ MockTimerDisplay (1s isolated ticks) ]
            │
            ├─► [ MockTestQuestion ] ──► [ useMemo sanitized HTML & LaTeX ]
            │
            ├─► [ QuestionPalette ] ──► [ 5-State Status Indicators ]
            │
            └─► [ MockTestResults ] ──► [ Diagnostic + "Practice Missed" Action ]
```

1. **1:1 TCS iON GATE Portal Replica Invariant:**
   - The visual layout, color palette, 5-state question tiles (Not Visited, Not Answered, Answered, Marked, Answered & Marked), candidate panel, action buttons, and **minimum 1024px desktop resolution requirement** are strictly preserved and frozen.
2. **Timer Context Decoupling:**
   - `MockTimerContext` isolates 1-second interval countdown ticks to the `MockTimerDisplay` component, preventing 60 FPS re-render cascades across MathJax equations, question stems, and the palette during active exams.
3. **Local-First Attempt State & Zero Data Loss:**
   - In-progress active exam attempts are backed up in `sessionStorage` and exported/imported via `workspaceFile.js` JSON backups.
   - Upon exam submission, all attempted questions automatically log practice records into `gateqa_progress_v1` and `gateqa_aptitude_progress_v1`.
4. **History Retention & Post-Exam Drills:**
   - Retains up to 50 attempts in `gateqa_mock_history_v1` (FIFO).
   - Direct `"Practice Missed Questions"` integration links incorrect/unanswered questions straight to Practice Mode.
5. **Custom Builder Subject-Stratified Uniform Sampling Architecture (DEC-148):**
   - Decoupled from Full Mock's `balancedSample`: Custom Builder uses `sampleSubjectStratifiedQuestions` (`src/utils/mockSampling.ts`) via `buildCustomMockSelection`.
   - Divides target question quotas equally across selected subjects (bounded by subject pool capacity), redistributes unfulfilled quotas from exhausted subjects iteratively across remaining active subjects, and selects questions 100% uniformly at random within each subject stratum ($P(q_i \mid q_i \in S) = \text{quota}(S) / |Pool_S|$), eliminating subtopic skew and repeated-question clusters.
   - Enforces pre-sampling `question_uid` deduplication, handles $count = 1$ allocations to the larger pool, and normalizes canonical subject slugs via `getQuestionSubjectKey`.
6. **Structural Option Invariant & Delivery Type Resolution Engine (DEC-149):**
   - **Type source rule:** The shared `src/utils/questionTypeResolution.js` resolver trusts explicit answer-record, answer metadata, and documented top-level types. Semantic tags such as `numerical-answers` and numeric answer values never imply NAT. Unknown or conflicting explicit types remain unresolved.
   - **Choice evidence rule:** Direct option arrays and validated alpha-marked answer lists can conflict with NAT metadata. Lettered multipart prompts are excluded from that conflict check; extracting A/B/C fragments for display is not by itself proof of MCQ options.
   - **Generated types:** `scripts/build-public-artifacts.mjs` writes normalized `type` values to the search index, mock catalog, and detail shards (0 blank search types among 3,682 CSE rows). It does not inject full `answer_meta` answer values into unrelated index/shard records.
   - **Context & Normalizer reactivity:** `AnswerService` pub/sub notification triggers `MockTestContext` fallback metadata recomputation when answers load. `QuestionNormalizer` preserves source answer metadata and resolves effective type using the shared resolver.
   - **Scoring and rendering safeguards:** Mock pool validation and scoring fail closed on type conflicts; NAT answers must be numeric. `MockTestQuestion.jsx` only strips extracted choice HTML when matching MCQ/MSQ controls render and exposes an unscored state for unresolved types.
   - **Cache invalidation:** `INIT_CACHE_VERSION = "v13"` in `QuestionLoader.ts` and `SW_VERSION = "gateqa-sw-v2"` in `public/sw.js`.
   - **Local verification (2026-10-05):** Full Vitest run passed (1,179 passed, 6 skipped), typecheck/build and artifact validators passed. Audit checked 3,677 scorable CSE rows and 195 DA rows with no type mismatches or scorable contract violations. The general data validator still reports 1,172 actionable missing answer records, 3 subjective, and 11 unsupported; this is outside the type-resolution checks. Production cache/browser smoke and broad wrong-option/calculation audit remain open.

## Multi-Level Question Tagging & Hierarchical Topic Discovery Subsystem (FEAT-035 / DEC-162)

The Multi-Level Question Tagging & Hierarchical Topic Discovery subsystem equips questions with granular, 3-tier canonical taxonomy (`Subject → Topic → Subtopic`) alongside curated secondary learning paths for cross-disciplinary GATE questions (e.g., pilot reference `go:333214`, GATE CSE 2020 Q17 bridging *Engineering Mathematics / Probability* and *Discrete Mathematics / Relations*).

```text
┌────────────────────────────────────────────────────────┐
│               Authoritative Source Data                │
│  - data/taxonomy/gate-syllabus-taxonomy-v1.json        │
│  - data/taxonomy/curated-question-taxonomy-v1.json     │
│  - public/questions-with-answers.json                  │
└───────────────────────────┬────────────────────────────┘
                            │
              Multi-Taxonomy Build Pipeline
      (precompute-subtopics.mjs + build-public-artifacts.mjs)
                            │
        ┌───────────────────┴───────────────────┐
        ▼                                       ▼
┌──────────────────────────────┐ ┌──────────────────────────────┐
│  Static Shards & Indexes     │ │  Runtime Discovery Engine    │
│  - question.taxonomy         │ │  - FilterContext multi-path  │
│  - question-search-index     │ │  - Same-path matching rule   │
│  - homepage-search-catalog   │ │  - Track-isolated facets     │
└──────────────┬───────────────┘ └──────────────┬───────────────┘
               │                                │
               ▼                                ▼
┌──────────────────────────────┐ ┌──────────────────────────────┐
│  UI Presentation Layer       │ │  Preparation & Mock Engines  │
│  - SolvePage Hierarchical    │ │  - Primary subject preserved │
│    Hero & Secondary Chips    │ │  - Uniform Builder intact    │
│  - Result Card Topic Badges  │ │  - Tracker metrics canonical │
│  - Review Phase Badges       │ │  - 0 Supabase schema changes │
└──────────────────────────────┘ └──────────────────────────────┘
```

1. **3-Tier Canonical Taxonomy Contract (`Subject → Topic → Subtopic`):**
   - Defined centrally in `data/taxonomy/gate-syllabus-taxonomy-v1.json`, mapping all 14 syllabus subjects to distinct topics and 405 canonical subtopics.
   - Question taxonomy structure:
     ```ts
     interface TaxonomyPath {
       subjectSlug: string;
       subjectLabel?: string;
       topicSlug?: string;
       topicLabel?: string;
       subtopicSlug?: string;
       subtopicLabel?: string;
     }
     interface QuestionTaxonomy {
       primary: TaxonomyPath;
       secondary: TaxonomyPath[];
       conceptTags?: string[];
     }
     ```
2. **Explicit Curated Secondary Paths (`data/taxonomy/curated-question-taxonomy-v1.json`):**
   - Secondary paths are explicitly curated with versioned exam syllabus rationales (e.g. GATE 2025 Section 1 syllabus).
   - Raw tags are strictly preserved for free-text search; uncurated community tags are never blindly converted into secondary subjects.
   - For legacy questions without explicit entries, `SubjectTaxonomy.ts` derives the canonical primary path and defaults `secondary: []`.
3. **Same-Path Matching Rule in `FilterContext`:**
   - A question matches a subject filter if *any* approved taxonomy path (primary or secondary) contains that subject.
   - A question matches a subtopic filter if *any* approved path contains that subtopic.
   - **Critical Invariant**: When both a subject and a subtopic filter are selected, they MUST be satisfied within the *same* taxonomy path on the question. This prevents false positive matches where a question matches Subject A via path 1 and Subtopic B via disjoint path 2.
4. **Primary Compatibility & Rollup Invariants:**
   - Primary `subjectSlug` / `subjectLabel` remain canonical compatibility mirrors of `taxonomy.primary`.
   - Preparation Tracker rollups, Mock Test section scoring, and Custom Builder uniform subject-stratified sampling continue to operate strictly on the canonical primary subject to avoid double-counting.
   - Facet counts count each unique `question_uid` at most once per facet.
5. **UI & Accessibility:**
   - **SolvePage (`/practice/question/:id`):** Displays interactive hierarchical hero chips (`[Engineering Mathematics] › [Probability]`) and secondary paths (`[Also: Discrete Mathematics: Relations]`) with direct filtering navigation links (`/practice?subjects=...&subtopics=...`).
   - **Practice Cards & Mock Test Review:** Display secondary path tags with distinct subtle styling and accessible text.
6. **SEO & Structured Data:**
   - `scripts/prerender-seo-pages.mjs` maps both primary and secondary topics to schema `about` entities, enriching search discovery without altering the canonical `QAPage` or `BreadcrumbList` hierarchy.

## Multi-Branch Expansion, Candidate Profile Hub & 5-Block Solution Engine (DEC-164, DEC-165)

GateQA supports major engineering disciplines beyond Computer Science & IT (CSE): Data Science & AI (DA), Electronics & Communication (EC), Electrical Engineering (EE), Mechanical Engineering (ME), and Civil Engineering (CE).

```text
┌────────────────────────────────────────────────────────┐
│            Official GATE Invariant (Max 2 Papers)       │
│  - branchPreference.ts enforces selectedBranches <= 2   │
│  - BranchSelectionWall: pre-home 6-card discipline modal│
│  - BranchHeaderSwitcher: zero-reload active paper swap  │
└──────────────────────────┬─────────────────────────────┘
                           │
        ┌──────────────────┴──────────────────┐
        ▼                                     ▼
┌──────────────────────────────┐ ┌──────────────────────────────┐
│  Static Sharding & Assets    │ │  Candidate Profile Hub       │
│  - 250 KB shard budget       │ │  - /profile route            │
│  - Local WebP diagrams       │ │  - Milestone configuration   │
│  - Zero external hotlinks    │ │  - Additive cloud sync       │
│  - Math isolation per branch │ │  - Full JSON backup download │
└──────────────────────────────┘ └──────────────────────────────┘
```

1. **Intake & Local WebP Asset Pipeline (`scripts/intake/`, `scripts/pipeline/`):**
   - Ingests verified examination papers from practicepaper.in with KaTeX delimiter normalization and option array extraction.
   - Converts and mirrors all diagram images locally into `public/question-images/{branch}/2024/` in WebP format, enforcing zero third-party hotlink dependency.
2. **Direct Simplified Solution Engine (`scripts/pipeline/`):**
   - Synthesizes clean, direct solutions with authentic mathematical steps, equations, derivations, and official answers without artificial boilerplate sections.
   - Enriched directly into static question detail shards (`public/question-detail-shards/`).
   - Integrated into `DetailedSolutionView.jsx` with an in-card header housing the concept badge on the left and the **Discussion** link button on the right (opposite concept title, below Next, visible only when opened), routing to authentic branch-specific GateOverflow portals (`me.gateoverflow.in`, `ee.gateoverflow.in`, etc.). The main action bar is streamlined with no external Solution button (`[Submit Answer] [Tray] | [Detailed Solution] [Ask AI] [Previous] [Next]`).
3. **Discipline Preference Engine & Onboarding Wall (`src/utils/branchPreference.ts`, `src/components/Branch/`):**
   - Follows official IIT GATE candidate rules: a student may enroll in at most 2 examination papers (`MAX_ALLOWED_BRANCHES = 2`).
   - `readBranchPreferences` and `writeBranchPreferences` persist state under `gateqa_branch_preferences_v1`.
   - `BranchSelectionWall` guides first-time visitors with an interactive modal, with automatic bypass for incoming deep links.
   - `BranchHeaderSwitcher` provides a compact segmented toggle `[CS | DA]` in the top application bar for seamless switching between enrolled disciplines.
4. **Deep Filter Scoping & ISRO CSE Coupling:**
   - Topic and subtopic trees in `FilterContext.tsx` dynamically scope to the active branch.
   - ISRO CSE is strictly coupled to CSE enrollment; ISRO options are defensively hidden from candidates pursuing non-CSE tracks.
5. **Candidate Profile Hub (`src/pages/ProfilePage.jsx`, `src/components/Profile/UserProfileHub.jsx`):**
   - Accessible at `/profile` and linked in `UserProfileMenu.jsx`.
   - Allows enrolled paper adjustments, active track selection, target exam year/rank milestone setting, manual cloud sync via `manualSyncWithCloud(userId)`, and instant full offline JSON backup download.
6. **Multi-Branch Topic Filtering & Enrolled Disciplines Switcher (DEC-170):**
   - Lightweight branch search indices: `public/data/{ec,ee,me,ce}/search-index.json` indexing 8,785 questions.
   - Lazy-load service `BranchQuestionService.ts` handles index loading, tag extraction, and on-demand solution/stem hydration from static detail shards (`public/question-detail-shards/`).
   - `FilterContext.tsx` dynamically derives `isCseEnrolled`, `isEcEnrolled`, `isEeEnrolled`, `isMeEnrolled`, `isCeEnrolled` and merges active branch questions into `allQuestions`, `gateValidQuestionIdSet`, and `structuredTags`.
   - `FilterSidebar.jsx` displays a top segmented switcher (`[ ECE | CSE ]`) when $\ge 2$ disciplines are enrolled, and renders dedicated `<BranchTopicFilter branch="ec" />` cards with discipline-specific colors, subject checklists, and subtopic accordions. Non-enrolled disciplines remain strictly hidden.

## Known limitation reference

See `docs/KNOWN-LIMITATIONS.md` for historical subtopic cap tradeoffs and the DEC-162 multi-level taxonomy resolution.

