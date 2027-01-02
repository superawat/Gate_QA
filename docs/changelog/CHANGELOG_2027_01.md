# Changelog — January 2027

> Monthly changelog for **January 2027**. Index: [`docs/CHANGELOG.md`](file:///docs/CHANGELOG.md) | Previous archive: [`CHANGELOG_2026_ARCHIVE.md`](file:///docs/changelog/CHANGELOG_2026_ARCHIVE.md).
> **Format rule**: Include full date and time (`YYYY-MM-DD HH:MM IST`) on every entry.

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

