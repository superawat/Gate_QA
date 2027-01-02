---
name: question-data-pipeline
description: Mandatory end-to-end workflow for resolving any question data discrepancy (wrong answer key, MCQ/MSQ/NAT/MTA type conversion, broken stem/LaTeX/options/diagrams, mismatched detailed solution, or subject/subtopic taxonomy fixes) across CSE, DA, ISRO, EC/EE/ME/CE, and Special Aptitude. Always load this skill before editing question JSONs or running rebuild scripts.
---

# GateQA Question Data Correction Pipeline

Use this skill whenever the user reports a question issue, passes an issue file (e.g. `plan/.../*.md`), or asks to fix an answer key, question type, stem, option, diagram, detailed solution, or taxonomy tag.

---

## 1. Golden Rules (Non-Negotiable)

1. **Never mutate `question_uid`**: User progress, bookmarks, notes, and Supabase sync are keyed by `question_uid`.
2. **Fix the Upstream Source of Truth first**: Never patch only a built shard in `public/question-detail-shards/`—future rebuilds will overwrite it.
   - Multi-branch (`ec`/`ee`/`me`/`ce`): always fix `audit/{branch}/raw-{branch}-{year}*.json` (`stem`, `options`, `rawAnswer: 0..3`).
   - CSE (`go:...`): fix `public/questions-with-answers.json` + `data/answers/` + `data/solutions/cse-v1.json` / `AUTHENTIC_PATCHES`.
   - ISRO (`isro:...`): fix both `data/isro/` and `public/data/isro/` + `data/answers/` + `public/data/answers/`.
3. **Always Run Scoped Rebuilds for Targeted Fixes**:
   - NEVER run an unscoped `node scripts/pipeline/build-branch-shards.mjs` or `node scripts/pipeline/enrich-shards-with-solutions.mjs` when fixing specific questions—that touches unrelated shards and can overwrite historical shard-only patches.
   - Always pass `--shard=<shardKey>` and/or `--branch=<branch>`.
4. **Verify Diff Hygiene Immediately**: Run `git status --short` and `git diff --stat` right after rebuilding. If any unrelated shard changed, stop and investigate or revert the unintended churn before proceeding.
5. **No Unrequested Commits**: Never run `git commit` or `git push` unless the user explicitly asks.

---

## 2. Step-by-Step Pipeline

### Phase A: Identify Track & Inspect Authoritative State

Determine the track from `question_uid`:

| UID Prefix | Track | Primary Authoritative Files | Target Shard / Bundle |
| :--- | :--- | :--- | :--- |
| `go:<id>` (CSE / GA) | GATE CSE / Additional GA | `data/answers/manual-answers-patch-v1.json`, `data/answers/answers_by_question_uid_v1.json`, `public/data/answers/*`, `public/questions-with-answers.json`, `data/solutions/cse-v1.json`, `scripts/pipeline/patch-authentic-solutions.mjs` (`AUTHENTIC_PATCHES`) | `public/question-detail-shards/<year>-s<set>.json` or `<year>-additional.json`, `public/mock_catalog_v1.json` |
| `isro:...` | ISRO CS | `data/isro/{answers-isro,isro-<year>,isro-all}.json`, `public/data/isro/{answers-isro,isro-<year>,isro-all}.json`, `data/answers/*`, `public/data/answers/*` | Loaded directly from `public/data/isro/` |
| `ec:...` / `ee:...` / `me:...` / `ce:...` (or `pp:...`) | Multi-Branch Engineering | `audit/{branch}/raw-{branch}-{year}(-s{set}).json`, `data/solutions/{branch}-v1.json`, `scripts/pipeline/patch-authentic-solutions.mjs`, dual-key (`{branch}:...` + `pp:{branch}:...`) in `manual-answers-patch-v1.json` & `answers_by_question_uid_v1.json` | `public/question-detail-shards/{branch}-{year}-s{set}.json`, `public/data/{branch}/search-index.json` |
| `da:...` (or DA `go:...`) | GATE DA | `audit/da/`, `scripts/da-pipeline/da-answer-keys.json`, `public/data/da/answers-by-question-uid-v1.json`, `data/solutions/da-v1.json`, `data/answers/*`, `public/data/answers/*` | `public/data/da/shards/*.json`, `public/mock_catalog_da_v1.json` |
| `APT-...` | Special Aptitude | `public/data/aptitude/{category}/{topic}.json`, `public/questions-with-answers.json`, `data/solutions/chunks/aptitude/*.json` | Validated via `npm run qa:validate-aptitude` |

Read the question stem, options, `answer_meta`, and `detailed_solution` in both the upstream source and the rendered shard before making edits. If a diagram image is involved, inspect it with `read_file`.

---

### Phase B: Mathematical & Official Verification

1. Independently solve/verify the question mathematically or check the official organizing institute key / GateOverflow discussion.
2. Confirm question type:
   - `MCQ`: single uppercase string (`"B"`).
   - `MSQ`: JSON array of uppercase strings (`["A", "C"]`) — **never** a comma-separated string.
   - `NAT`: numeric value/string with optional `"tolerance": { "abs": 0.01 }` or `{ "lower": min, "upper": max }` (never `"range": [...]`).
   - `MTA`: `"type": "MTA"`, `"answer": "MTA"` — **must retain full step-by-step derivation** explaining the ambiguity.
   - Defective: `"answer": null`, `"is_defective": true`, `"defective_reason": "..."`.

---

### Phase C: Apply Patch (Use Existing Automation First)

#### 1. Answer / Type / Tolerance Fixes (CSE, ISRO, Multi-Branch)
Run the automated patcher first (supports `--dry-run` to preview):

```powershell
# CSE or ISRO example
node scripts/pipeline/patch-question-answer.mjs --uid <question_uid> --type <MCQ|MSQ|NAT|MTA> --answer '<value>' --note "<reason>"

# Multi-branch example (syncs audit rawAnswer, dual-key answer maps, and optional solution)
node scripts/pipeline/patch-question-answer.mjs --uid ec:2014:q21-s3 --type NAT --answer 0 --tolerance '{"lower": -0.01, "upper": 0.01}' --note "official_key"
```

#### 2. Stem / Options / Formula Repairs
- **CSE (`go:...`)**: Edit `question` HTML in `public/questions-with-answers.json` (and `audit/normalised-2026.json` for 2026). Always double-escape LaTeX backslashes in JSON (`\\frac`, `\\overline{...}`).
- **Multi-Branch (`ec`/`ee`/`me`/`ce`)**: Edit `stem` or `options` in `audit/{branch}/raw-{branch}-{year}(-s{set}).json`.
- **ISRO (`isro:...`)**: Edit the question in all four paper files: `data/isro/isro-<year>.json`, `public/data/isro/isro-<year>.json`, `data/isro/isro-all.json`, `public/data/isro/isro-all.json`.

#### 3. Detailed Solution Repairs (Mismatched / Wrong / OCR Typos)
Remember the solution priority in `scripts/pipeline/enrich-shards-with-solutions.mjs`:
`AUTHENTIC_PATCHES` (`patch-authentic-solutions.mjs`) > `data/solutions/practicepaper/all-solutions.json` > existing non-boilerplate `shard.detailed_solution` > `data/solutions/{branch}-v1.json`.

- **CSE (`go:...`)**:
  - Update `data/solutions/cse-v1.json` (and if `all-solutions.json` has a conflicting entry, also add to `AUTHENTIC_PATCHES` in `scripts/pipeline/patch-authentic-solutions.mjs`).
  - Run scoped enrichment with `--force-v1` if replacing an existing mismatched non-boilerplate solution:
    ```powershell
    node scripts/pipeline/enrich-shards-with-solutions.mjs --shard=<year>-s<set> --force-v1
    ```
- **Multi-Branch (`ec`/`ee`/`me`/`ce`)**:
  - Update `data/solutions/{branch}-v1.json` (and/or `AUTHENTIC_PATCHES` in `scripts/pipeline/patch-authentic-solutions.mjs`, plus `rawSolution` in `audit/{branch}/...` if applicable).

#### 4. Taxonomy / Subtopic Fixes
- Update `data/taxonomy/curated-question-taxonomy-v1.json` (ensuring slugs exist in `data/taxonomy/gate-syllabus-taxonomy-v1.json`) or `public/questions-with-answers.json`, then run `node scripts/precompute-subtopics.mjs`.

---

### Phase D: Scoped Artifact Rebuild

Run **only** the rebuild commands matching the track(s) you modified:

- **CSE (`go:...`)**:
  - If answer/stem/options/taxonomy/catalog changed:
    ```powershell
    node scripts/precompute-subtopics.mjs
    node scripts/build-public-artifacts.mjs
    ```
  - If only `cse-v1.json` or `AUTHENTIC_PATCHES` solution changed:
    ```powershell
    node scripts/pipeline/enrich-shards-with-solutions.mjs --shard=<shardKey> --force-v1
    ```
- **Multi-Branch (`ec`, `ee`, `me`, `ce`)**:
  ```powershell
  node scripts/pipeline/build-branch-shards.mjs --shard=<branch>-<year>-s<set>
  node scripts/pipeline/enrich-shards-with-solutions.mjs --shard=<branch>-<year>-s<set> --force-v1
  node scripts/pipeline/build-branch-search-indices.mjs --branch=<branch>
  ```
- **ISRO (`isro:...`)**:
  - No shard rebuild needed (`IsroQuestionService` reads `public/data/isro/isro-all.json` directly). Ensure `data/isro/` and `public/data/isro/` stay identical.
- **GATE DA (`da:...`)**:
  ```powershell
  npm run qa:build-da-artifacts
  npm run qa:validate-da-data
  ```
- **Special Aptitude (`APT-...`)**:
  ```powershell
  npm run qa:validate-aptitude
  ```

---

### Phase E: Regression Tests, Verification & Documentation Sync

1. **Check Diff Scope**:
   ```powershell
   git status --short
   git diff --stat
   ```
   Confirm ONLY intended files and target shards changed.
2. **Add Regression Tests**:
   - Add test cases in `src/utils/evaluateAnswer.test.js` (for MCQ/MSQ/NAT/MTA/defective answer validation) and `src/services/AnswerService.test.js` (if answer resolution changed).
3. **Run Verification**:
   ```powershell
   npm run test:unit
   npm run typecheck
   ```
   (Also run `npm run qa:validate-data` whenever CSE answer registries or `public/questions-with-answers.json` were modified.)
4. **Update Docs & Memory (Monthly Files, Monthly IDs + Date/Time)**:
   - Log a new **`<MON>-<YY>-<N>`** entry (e.g., `JAN-27-3`, resetting to `1` each month) in the current month's changelog (`docs/changelog/CHANGELOG_YYYY_MM.md`) with full IST timestamp (`YYYY-MM-DD HH:MM IST`).
   - Update `.llm-memory/decisions/decisions_YYYY_MM.md`, `.llm-memory/progress/progress_YYYY_MM.md`, `.llm-memory/bugs/bugs_YYYY_MM.md` (with `YYYY-MM-DD HH:MM IST`), and bump the timestamp in `.llm-memory/INDEX.md` (keep rows concise).
   - Update the source issue report file (e.g. `plan/nov_26/...`) with root causes, fixes, and verification results.

---

## Reference Docs
- Full checklists & JSON schemas: [`docs/QUESTION_DATA_CORRECTION_RUNBOOK.md`](file:///docs/QUESTION_DATA_CORRECTION_RUNBOOK.md)
- JSON corruption archetypes: [`docs/QUESTION_JSON_RESOLUTION_PLAN.md`](file:///docs/QUESTION_JSON_RESOLUTION_PLAN.md)

