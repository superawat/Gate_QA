# Changelog — January 2027

> Monthly changelog for **January 2027**. Index: [`docs/CHANGELOG.md`](file:///docs/CHANGELOG.md) | Previous archive: [`CHANGELOG_2026_ARCHIVE.md`](file:///docs/changelog/CHANGELOG_2026_ARCHIVE.md).
> **Format rule**: Include full date and time (`YYYY-MM-DD HH:MM IST`) on every entry.

- **Explore Page Mobile De-Slop & Compact Density (`JAN-27-5`, `2027-01-02 17:48 IST`)**:
  - *Context*: User reported excessive space wastage and mobile UI slop on `/practice` (screenshots showed ~315px header panel with wrapped title, duplicate `40922 · 40922 total questions`, tall double-line Filters button, separate `PRACTICE MODE` row, clipped placeholder, and ~175px floating shadowed question cards with redundant `Ready` + `Open →` row).
  - *Changes*:
    - **`src/pages/ExplorePage.jsx`**: Flattened mobile header panel (no nested panel/button shadows on mobile); collapsed `Home` to an icon button on `<640px` (`hidden sm:inline` for `Home / Filter` breadcrumb) and placed the single DOM `role="switch"` theme toggle on Row 1 via flex `order-*`; kept `Explore questions` on one line with concise comma-formatted mobile count (`1–25 of 40,922`, preserving exact `resultSummary` text on `sm+`); flattened `Filters` into a single-line button without the inner blue icon square; merged Search + `Shuffled`/`In Order` onto one row (no wasted `PRACTICE MODE` row on mobile); shortened search placeholder to `"Search questions, topics..."`; kept `Filters applied (N)` compact below only when filters are active.
    - **`src/components/Practice/QuestionPickerList.jsx`**: Replaced 5-row floating mobile cards (`rounded-[20px]` + `gap: 0.75rem` + `☆ Ready` pill + `Open →` button) with a unified flat `divide-y` list of compact 2-line rows (`#index` + title + type pill + status icon only when solved/saved + subtle right chevron); hid duplicate `yearSetLabel` on mobile when the title already contains the year; kept desktop `md:` 5-column table and all `data-testid`s / prefetch handlers intact.
    - **`src/components/Filters/QuestionSearchInput.tsx`**: Flattened compact input (`rounded-lg`, `min-h-[38px] sm:min-h-[36px]`, removed `shadow-sm`, `transition-colors duration-150`, kept `text-base sm:text-sm` for iOS no-zoom).
    - **`src/components/Practice/PaginationControls.jsx` & `src/index.css`**: Tightened mobile `.practice-explore-shell` padding with `safe-area-inset-top`/`bottom` clearance for `MobileBottomNav`, removed mobile `.practice-filter-trigger` bloat overrides and detached `.practice-question-row` card styling, compacted `.practice-active-chips`, removed the broken `.practice-pagination > div { display: grid; grid-template-columns: 1fr 1fr; }` override, and dropped `!important` from `.practice-explore-shell`.
  - *Verification*: Vitest **3/3 files (31/31 tests passed)** (`PaginationControls` 4/4, `QuestionPickerList` 8/8, `ExplorePage` 19/19); `npm run typecheck` **exit 0**; `npm run qa:audit-ui-slop` run on the 4 TSX/JSX files (0 hits in `QuestionSearchInput.tsx`; remaining findings are pre-existing desktop-only `jump-page-input` `text-xs`, branch-pill `dark:*` colors, `text-[10px]`/`text-[11px]` badges/icons, and 2 desktop breadcrumb `select-none` spans). Live mobile screenshot check: Not verified (no browser run).

- **Anti-Slop UI Skill Hardening & Cross-Platform Audit Script (`JAN-27-4`, `2027-01-02 17:47 IST`)**:
  - *Context*: Follow-up audit after creating the `anti-slop-ui` skill identified missing component/data-viz/form/modal rules, incorrect bare CSS-variable class examples (`bg-[var(--color-*)]` vs GateQA's `bg-[color:var(--color-*)]` idiom), stale legacy visual guidance in `.llm-memory/domain/ui.md`, and fragile inline PowerShell scanner checks (false positives on recommended `text-base sm:text-sm` inputs; missing browser dialogs, `transition-all`, emoji chrome, and protected-shell handling).
  - *Changes*:
    - Added `scripts/qa/audit-ui-slop.mjs` and `npm run qa:audit-ui-slop` (`package.json`): cross-platform Node scanner with severity levels (`high`/`medium`/`low`), 18 rules (`viewport-vh`, `browser-dialog`, multiline-aware `small-input`, `gradients`, `glass-blur`, `idle-motion`, `loading-pulse`, `glow-shadow`, `hover-lift`, `slow-motion`, `puffy-radius`, `raw-hex`, `dark-override`, `tiny-text`, `low-weight`, `select-none`, `emoji-chrome`, `framer-motion`), `--json`, `--limit`, `--fail-on`, and protected exam-shell skipping with explicit-target warnings.
    - Hardened [`.agents/skills/anti-slop-ui/SKILL.md`](file:///.agents/skills/anti-slop-ui/SKILL.md): added precedence rules over legacy visual notes/companion-skill conflicts while preserving functional/test/exam contracts, corrected token class idiom, expanded AI Slop Catalog (dense tables, data-viz, overlays/keyboard), added Canonical Component Recipes (surfaces/buttons/forms/modals/tables/charts/states using `useFocusTrap` and `LoadingState`), and replaced the inline PowerShell scanner with the Node script.
    - Linked `npm run qa:audit-ui-slop` and precedence note in [`AGENTS.md`](file:///AGENTS.md) (§5) and [`.agents/AGENTS.md`](file:///.agents/AGENTS.md) (§6); added superseded-legacy-visual note to `.llm-memory/domain/ui.md`; refreshed `.llm-memory/INDEX.md`.
  - *Verification*: Ran `node scripts/qa/audit-ui-slop.mjs` against `src/components/MockTest/MockTestPortal.jsx`, `src/components/Insights/MockHistoryPanel.jsx`, `src/components/Home`, `src/components/MockTest`, and clean JS target `src/utils/mockTest.js` (`--json`, 0 findings); confirmed protected exam-shell files are skipped during directory scans and explicit targeting shows `[PROTECTED EXAM SHELL]`; no runtime UI files modified.

- **Anti-Slop UI Skill & AGENTS.md Integration (`JAN-27-3`, `2027-01-02 17:41 IST`)**:
  - *Context*: User requested a reusable UI skill to prevent AI slop during new UI authoring and guide existing UI de-slop refactors, linked from `AGENTS.md`.
  - *Changes*:
    - Added [`.agents/skills/anti-slop-ui/SKILL.md`](file:///.agents/skills/anti-slop-ui/SKILL.md) defining GateQA's workstation visual philosophy, hard stack rules (explicitly overriding `baseline-ui`'s `cn()` rule because `clsx`/`tailwind-merge` are not installed), authoritative CSS tokens from `src/index.css`, protected exceptions (1:1 TCS iON active mock exam shell, calculator, `AnswerPanel`/`DetailedSolutionView` action bar, meaningful heatmap/tracker/branch color scales), a 12-row AI Slop Catalog (ban → replacement), Authoring + De-Slop Audit workflows, a verified PowerShell slop scanner, a dated hotspot snapshot, and a verification checklist.
    - Linked `anti-slop-ui/` in both [`AGENTS.md`](file:///AGENTS.md) (§1 skill list + §5 UI Authoring & Anti-Slop Protocol, renumbering Q&A protocol to §6) and [`.agents/AGENTS.md`](file:///.agents/AGENTS.md) (§1 skill list + §6 UI Authoring & Anti-Slop Protocol, renumbering Q&A protocol to §7).
  - *Verification*: Confirmed PowerShell slop scanner runs cleanly against `src/components/Home`; no runtime code or UI components modified in this step.

- **Mock Test Time Spent Fix & Inline Custom Builder Rename (`JAN-27-2`, `2027-01-02 17:00 IST`)**:
  - *Context*: Resolved both issues reported in `plan/Jan_27/2nd_jan_mocktest.issue.md` — (1) `TIME SPENT` showed `46m 11s` for a ~2.5-hour Databases Custom Builder mock, and (2) users asked for an option to name Custom Builder attempts in the Mock History list (zero DB migration required).
  - *Changes*:
    - **Issue 1 — Mock Time Tracking (`src/contexts/MockTestContext.tsx`, `src/utils/mockTest.js`)**:
      - Fixed critical stale-overwrite bug in `MockTestContext.tsx:878-886` where `useEffect([..., questionTimeSpent, responses, ...])` replaced `liveAttemptRef.current.questionTimeSpent` with stale React state on every option click, NAT keystroke, `clearResponse`, `questions` rehydration, or metadata change (and persisted the wiped value immediately via `persistAttempt`). Now spreads `...liveAttemptRef.current` and drops `questionTimeSpent` from that effect's deps.
      - Explicitly initialized `liveAttemptRef.current.questionTimeSpent` inside the restore `useEffect` (`MockTestContext.tsx:1456`) so restored seconds survive an immediate `saveResponse`.
      - Aligned `syncTimer()` attribution with the exam countdown: credits full `consumedSeconds` (matching `timeLeft` delta) without the silent `5s` / hidden-tab drop cap, credits the final tick before calling `finalizeSubmission()` on timer expiry, and syncs `setQuestionTimeSpent` inside `setCurrentSection()`.
      - Updated `formatMockTimeSpent()` (`src/utils/mockTest.js`) to format durations `>= 3600s` as `Xh Ym` / `Xh Ym Zs` (e.g., `2h 30m`).
      - Renamed the header pill label **`Time`** → **`Limit`** in `MockHistoryPanel.jsx` so allotted `180 min` is not confused with elapsed time spent.
    - **Issue 2 — Custom Builder Naming (Setup + Inline Rename, zero Supabase migration)**:
      - Added optional **Test name** input (`mock-setup-custom-title`, `maxLength={60}`, placeholder `"e.g., DBMS Revision #1"`, `text-base sm:text-sm`) at the top of the right sidebar above `Duration mode` in `src/components/MockTest/MockTestSetup.jsx`, wired through `setupState.customTitle` in `src/components/MockTest/MockTestShell.jsx` (trimmed, capped at 60, omitted when blank, cleared on Reset, stamped with `customTitleUpdatedAt` when non-empty).
      - Added optional `customTitle` (max 80 chars, input `maxLength={60}`) and `customTitleUpdatedAt` fields inside schemaless `mock_history` JSONB (omitted when blank).
      - Added `formatMockAttemptTitle()` (`src/utils/mockTest.js`) and `renameMockTestHistoryEntry()` (`src/utils/mockTestHistory.js`), preserving both fields in `normalizeAttemptEntry()`, `buildMockAttemptHistoryEntry()`, and `mockHistoryReview.js` (`normalizeReviewAttempt()` / `reconstructMockAttemptReviewData()`).
      - Updated `mergeMockHistory()` (`src/utils/cloudSyncManager.js`) to resolve `customTitle` / `customTitleUpdatedAt` via last-write-wins (including clearing a title with a newer timestamp) independently of question-detail richness.
      - Added inline rename pencil button (`FiEdit2`) beside the Delete button **only on Custom Builder cards** in `src/components/Insights/MockHistoryPanel.jsx`, with `Enter`/`Save`, `Esc`/`Cancel`, `Space` stopPropagation, `text-base sm:text-sm` mobile zoom safety, `enqueueChange("MOCK", ...)`, and `gateqa:mock-history-updated` dispatch.
      - Wired `formatMockAttemptTitle` / `customTitle` across `MockHistoryPanel.jsx` (card heading, delete dialog, chart tooltip), `MockTestHeader.jsx`, `HomePage.jsx`, and `workspaceFile.js` CSV export.
      - Documented optional `customTitle` / `customTitleUpdatedAt` fields inside `supabase/db-schema/jsonb-contracts.md`.
    - **Tests**: Added regression tests in `src/contexts/MockTestContext.test.jsx`, `src/utils/mockTest.test.js`, `src/utils/mockTestHistory.test.jsx`, `src/components/Insights/MockHistoryPanel.test.jsx`, `src/utils/cloudSyncManager.test.js`, and `src/utils/workspaceFile.test.js`.
    - **Setup Footer Pinning (`src/components/MockTest/MockTestShell.jsx`, `src/components/MockTest/MockTestSetup.jsx`, `src/components/MockTest/MockTest.css`)**: Changed `renderPreExamShell` from `min-h-screen` to `h-[100dvh] overflow-hidden`, fixed `.mocktest-root .mocktest-setup-card` specificity override (`min-height: auto; overflow: visible;` → `min-height: 0; overflow: hidden;` which had overridden Tailwind `.min-h-0`), and made header and footer full-width `shrink-0` siblings with inner `max-w-6xl` containers so only the middle options pane (`data-testid="mock-setup-scroll-body"`) scrolls between them.
  - *Audit Follow-up (`2027-01-02 17:10 IST`)*:
    - Extracted `advanceTimer()` in `src/contexts/MockTestContext.tsx` so `syncTimer()`, `submitTest()`, `goToQuestion()`, and `setCurrentSection()` flush pending full seconds before switching `activeTimingUidRef` or submitting (aborting navigation and finalizing cleanly if flush hits `timeLeft === 0`).
    - Wired `formatChartTooltipLabel()` into all 3 Recharts `<Tooltip>` instances in `src/components/Insights/MockHistoryPanel.jsx` so renamed `customTitle` (`fullLabel`) renders in trend chart tooltips.
    - Hardened `renameMockTestHistoryEntry()` (`src/utils/mockTestHistory.js`) to reject non-`custom` attempts and verify the renamed entry survives `MAX_MOCK_HISTORY_BYTES` trimming before writing.
    - Added regression tests covering between-tick flushing, expiry-during-navigation abort, non-custom rejection, byte-budget non-eviction, all 3 chart tooltip formatters, and renamed delete dialog title.
  - *Verification*: Targeted Vitest **6/6 files (180/180 tests passed)** (`MockTestContext` 38/38, `mockTestHistory` 12/12, `MockHistoryPanel` 3/3, `mockTest` 35/35, `cloudSyncManager` 77/77, `workspaceFile` 15/15); `npm run typecheck` **exit 0**. No DB migrations, no git commits.

- **Monthly Log Rotation & Timestamp Standard (`JAN-27-1`, `2027-01-02 16:30 IST`)**:
  - *Context*: Monolithic log files (`docs/CHANGELOG.md` 1.3 MB, `.llm-memory/decisions.md` 695 KB, `.llm-memory/progress.md` 538 KB, `.llm-memory/bugs.md` 222 KB, and `.llm-memory/INDEX.md` 66 KB) had grown too large to read and maintain efficiently.
  - *Changes*:
    - Archived 2025–2026 history intact with zero data loss:
      - `docs/CHANGELOG.md` → `docs/changelog/CHANGELOG_2026_ARCHIVE.md`
      - `.llm-memory/decisions.md` → `.llm-memory/decisions/decisions_2026_archive.md`
      - `.llm-memory/progress.md` → `.llm-memory/progress/progress_2026_archive.md`
      - `.llm-memory/bugs.md` → `.llm-memory/bugs/bugs_2026_archive.md`
    - Converted the top-level files into lightweight index files pointing to the active monthly file and archives.
    - Created January 2027 monthly log files:
      - `docs/changelog/CHANGELOG_2027_01.md`
      - `.llm-memory/decisions/decisions_2027_01.md`
      - `.llm-memory/progress/progress_2027_01.md`
      - `.llm-memory/bugs/bugs_2027_01.md`
    - Standardized **date + time (`YYYY-MM-DD HH:MM IST`)** across all new changelog and `.llm-memory` log entries.
    - Trimmed bloated single-line summaries in `.llm-memory/INDEX.md` back to concise pointers.
    - Updated documentation & agent instructions (`AGENTS.md`, `.agents/AGENTS.md`, `.agents/skills/question-data-pipeline/SKILL.md`, `docs/README.md`, `docs/QUESTION_DATA_CORRECTION_RUNBOOK.md`, `docs/QUESTION_JSON_RESOLUTION_PLAN.md`).
  - *Verification*: Confirmed all 4 archives moved intact (exact byte sizes preserved), zero source/script/CI references broken, and new index + monthly files in place.

