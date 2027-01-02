# GateQA Agent Instructions & Coding Standards

Welcome to the **GateQA** workspace (`gateqa.in`).
This document outlines core principles, architecture standards, and the LLM memory protocol for all AI coding agents.

---

## 1. Fast Context Loading & Memory Protocol

Before doing research or writing code:
1. **Read `.llm-memory/INDEX.md`**: Snapshots of project topology, recent decisions, progress, and UI/pipeline patterns.
2. **Check `.agents/skills/`**:
   - `question-data-pipeline/`: **Mandatory workflow for ANY question discrepancy** (wrong answer key, MCQ/MSQ/NAT/MTA type conversion, broken stem/LaTeX/options/diagrams, mismatched detailed solution, or taxonomy fix across CSE, DA, ISRO, EC/EE/ME/CE, and Special Aptitude).
   - `supabase/`: Guidelines and rules for Supabase SDK, Auth, and Cloud Sync.
   - `supabase-postgres-best-practices/`: SQL performance, indexing, and Row Level Security (RLS) standards.
   - `anti-slop-ui/`: **Mandatory GateQA UI design restraint & de-slop skill** — always read before creating, modifying, or polishing any JSX/TSX/CSS UI to eliminate AI slop (gradients, glows, border beams, glassmorphism, bouncy hover-lifts, card clutter, raw hex drift, emoji chrome, mobile bugs) while protecting TCS iON mock exam parity.
   - `baseline-ui/`: Anti-slop UI standards, high information density, tabular numbers, and fast interactions (note: `anti-slop-ui/` overrides its `cn()` rule since `clsx`/`tailwind-merge` are not installed).
   - `better-typography/`: Line-length measure caps, tabular numerals, semantic scale, and typography hierarchy.
   - `find-skills/`: Community skill discovery helper.
3. **Keep Docs & Memory in Sync**: Whenever modifying core data contracts, UI shells, or auth flows, update the corresponding `docs/` file and `.llm-memory/` note.

---

## 2. Architecture Invariants (Non-Negotiable)

* **Local-First & Zero Friction:**
  - `localStorage` is ALWAYS the primary read/write store.
  - The app works 100% offline. Guest mode is the permanent default; no login is ever forced.
* **Zero Data Loss:**
  - When syncing with the cloud, the sync engine uses an **additive-only union-merge algorithm** (`src/utils/cloudSyncManager.js`).
  - Pre-merge snapshots (`gate_qa_backup_<timestamp>`) are taken locally before any merge.
  - Signing out NEVER deletes local user data.
* **Immutable Question Identity (`question_uid`):**
  - Internal primary keys (e.g. `pp:me:2018:q57` or `go:333214`) must **NEVER** change. User progress, notes, bookmarks, answer keys, and Supabase cloud records are keyed by `question_uid`.
  - Canonical question display identity and official paper renumbering (e.g., GA Q1–10 vs Technical Q1–55) are strictly handled in the view layer via `src/utils/branchQuestionIdentity.js`.
* **Selected-Branch Data Isolation & Standalone Resolution:**
  - Users select $\le 2$ examination branches (DEC-177). Memory and storage strictly isolate loaded banks to enrolled branches.
  - Standalone direct question navigation (`/practice/question/:questionUid`) dynamically resolves detail shards on-demand via `BranchQuestionService.loadDetailShard` or `DaQuestionService.ensureQuestionDetail` without polluting or modifying enrolled branch preferences.
* **Static Fast-Delivery Model:**
  - Question detail shards, search indices, and SEO pages are pre-rendered at build time (`scripts/build-public-artifacts.mjs` and `scripts/prerender-seo-pages.mjs`).
  - The frontend is served as a static SPA on GitHub Pages / root domain `gateqa.in`.

---

## 3. Technology Stack & Rules

* **Frontend:** React 18 (Vite SPA), React Router v6, Tailwind CSS & Vanilla CSS design tokens.
* **Backend / Cloud Backup:** Supabase PostgreSQL ($0/mo Free Tier via `@supabase/supabase-js`).
* **Icons:** `react-icons` (Fi, Fa). Never use raw emojis for core UI actions.
* **Typography:** `DM Serif Display` (`--font-display`) for editorial titles and brand headers; sans-serif for stems and math.
* **Testing:** Vitest for unit tests (`npm run test:unit`), Playwright for E2E (`npm run test:e2e`), TypeScript for type checking (`npm run typecheck`).
* **No Commits / No Merges:** Only commit or merge git branches when explicitly requested by the user.

---

## 4. Discussion Linking & Detailed Solution Standards

* **Authentic GateOverflow Subdomain Routing:**
  - Discussion links must route strictly to verified branch subdomains (`src/utils/solutionLink.js`):
    - Mechanical Engineering (`me`) $\to$ `https://me.gateoverflow.in`
    - Electrical Engineering (`ee`) $\to$ `https://ee.gateoverflow.in`
    - Electronics & Communication (`ec`) $\to$ `https://ec.gateoverflow.in`
    - Civil Engineering (`ce`) $\to$ `https://civil.gateoverflow.in`
    - Computer Science (`cse`) & Data Science (`da`) $\to$ `https://gateoverflow.in`
* **In-Card Discussion Button:**
  - The discussion link lives strictly inside the `DetailedSolutionView.jsx` card header on the right side.
  - The main bottom action bar remains clean: `[Submit Answer] [Tray] | [Detailed Solution] [Ask AI] [Previous] [Next]`, with zero external solution button clutter.
* **Universal Detailed Solution Access & MTA Clarity:**
  - The `Detailed Solution` button is active for all questions (unlocked upon attempt). If a question does not yet have a parsed step-by-step mathematical derivation, it renders a polite placeholder with a direct discussion link and report issue flag.
  - **MTA (Marks to All) Questions Must Retain Full Derivations:** The primary purpose of detailed solutions is pedagogical clarity—explaining how the problem operates, breaking down each option/step, and demonstrating why an ambiguity or error led to the MTA status. NEVER replace authentic derivations with lazy generic stubs like *"marks were given to all for this question / Option MTA"* without showing the mathematical or conceptual reasoning.

---

## 5. Key Directory Map

* `src/contexts/`: Global state (`AuthContext`, `FilterContext`, `MockTestContext`, `SessionContext`).
* `src/utils/`: Core utilities (`cloudSyncManager.js`, `syncQueue.js`, `practiceProgress.js`, `mockTest.js`, `branchQuestionIdentity.js`, `solutionLink.js`).
* `src/components/QuestionDetail/`: Question presentation & derivation (`DetailedSolutionView.jsx`, `Question.jsx`).
* `src/components/AnswerPanel/`: Solution action bar & keypad (`AnswerPanel.jsx`).
* `docs/`: Master architectural documents (`ARCHITECTURE.md`, `DATABASE.md`, `TRACKER.md`, `QUESTION_DATA_CORRECTION_RUNBOOK.md`, `QUESTION_JSON_RESOLUTION_PLAN.md`, `CHANGELOG.md`).
* `.llm-memory/`: Distilled summaries for fast LLM retrieval.

---

## 6. UI Authoring & Anti-Slop Protocol

Whenever writing new UI, editing existing components/styles, or polishing screens to remove AI slop:
1. **Load the UI Skills First**: Read [`.agents/skills/anti-slop-ui/SKILL.md`](file:///.agents/skills/anti-slop-ui/SKILL.md) alongside [`.agents/skills/baseline-ui/SKILL.md`](file:///.agents/skills/baseline-ui/SKILL.md) and [`.agents/skills/better-typography/SKILL.md`](file:///.agents/skills/better-typography/SKILL.md) before editing any JSX, TSX, or CSS. For legacy visual notes in `.llm-memory/domain/ui.md` or old changelog entries, treat `anti-slop-ui` as the current visual source of truth while keeping functional contracts intact.
2. **Design Restraint & Tokens**: Use flat `var(--color-*)` tokens from `src/index.css`, `DM Serif Display` (`--font-display`) strictly for editorial titles/brand headers, `Inter` for body/math/tables, `react-icons` (no emojis), `tabular-nums` for dynamic values, `100dvh` + `safe-area-inset`, `text-base sm:text-sm` inputs, and ≤ `200ms` compositor-only motion respecting `prefers-reduced-motion`. Do **not** import `cn()`/`clsx`/`tailwind-merge` (not installed).
3. **Protect Exam & Layout Invariants**: Never "de-slop" the frozen 1:1 TCS iON active exam shell (`MockTestShell.jsx` exam stage, `MockTest.css`), `calculator/calculator.html`, or the `AnswerPanel.jsx` / `DetailedSolutionView.jsx` action bar contract.
4. **Audit & Verify**: Run `npm run qa:audit-ui-slop -- <changed files/dirs>` (documented in `anti-slop-ui/SKILL.md`), make minimal scoped edits preserving `data-testid`/props/aria contracts, verify light + dark + mobile (`360px`) + desktop + reduced-motion, and run affected Vitest tests and `npm run typecheck`.

---

## 7. Question & Answer Maintenance Protocol

Whenever fixing question answers, converting question types (MCQ/MSQ/NAT/MTA), repairing formulas/options, resolving mismatched detailed solutions, or fixing taxonomy/diagram issues (including user reports in `plan/.../*.md`):
1. **Load the Pipeline Skill First**: Read [`.agents/skills/question-data-pipeline/SKILL.md`](file:///.agents/skills/question-data-pipeline/SKILL.md), [`docs/QUESTION_DATA_CORRECTION_RUNBOOK.md`](file:///docs/QUESTION_DATA_CORRECTION_RUNBOOK.md), and [`docs/QUESTION_JSON_RESOLUTION_PLAN.md`](file:///docs/QUESTION_JSON_RESOLUTION_PLAN.md) before editing any question data.
2. **Use Automation & Fix Upstream Sources**: Prefer `node scripts/pipeline/patch-question-answer.mjs` for answer/type/solution patches. Always fix the authoritative upstream source (`audit/{branch}/...` for EC/EE/ME/CE, `public/questions-with-answers.json` + `data/answers/` + `data/solutions/cse-v1.json` for CSE, `data/isro/` + `public/data/isro/` for ISRO), never only downstream shards.
3. **Scoped Rebuilds Only (No Global Churn)**:
   - CSE/GA: `node scripts/precompute-subtopics.mjs && node scripts/build-public-artifacts.mjs` (or `node scripts/pipeline/enrich-shards-with-solutions.mjs --shard=<shardKey> --force-v1` when updating only a solution).
   - EC/EE/ME/CE: `node scripts/pipeline/build-branch-shards.mjs --shard=<branch>-<year>-s<set>` + `enrich-shards-with-solutions.mjs --shard=<branch>-<year>-s<set> --force-v1` + `build-branch-search-indices.mjs --branch=<branch>`. Never run unscoped `build-branch-shards.mjs` for single-question fixes.
4. **Verify Scope & Regression Tests**: Check `git status --short` / `git diff --stat` for unintended shard changes, add regression tests in `src/utils/evaluateAnswer.test.js`, and run `npm run test:unit` and `npm run typecheck`.
5. **Sync Monthly Logs & Memory (Monthly IDs + Date/Time)**: Starting January 2027, use **`<MON>-<YY>-<N>`** IDs that reset to `1` each month (e.g., `JAN-27-1`, `JAN-27-2`, `FEB-27-1`; legacy pre-2027 stays `DEC-001`–`DEC-486`), append entries to the active monthly file (`docs/changelog/CHANGELOG_YYYY_MM.md`, `.llm-memory/decisions/decisions_YYYY_MM.md`, `.llm-memory/progress/progress_YYYY_MM.md`, `.llm-memory/bugs/bugs_YYYY_MM.md`) with full local date and time in IST (`YYYY-MM-DD HH:MM IST`), keep top-level `docs/CHANGELOG.md`, `.llm-memory/decisions.md`, `.llm-memory/progress.md`, `.llm-memory/bugs.md`, and `.llm-memory/INDEX.md` concise, and update the source issue file.
