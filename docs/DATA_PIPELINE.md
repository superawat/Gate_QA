# Data Pipeline

GateQA runtime is static-file only.
All scraping, enrichment, parsing, and validation happen offline through scripts.

## Historical Data (1987–2025)

The initial question bank was built using a one-time Python pipeline that has since been
archived. The pipeline scraped GateOverflow, enriched questions with stable IDs, parsed
printed answer keys via OCR, backfilled answers from GateOverflow widgets, and merged
everything into the canonical JSON payloads.

The resulting data files are the permanent outputs of that work:

- `public/questions-with-answers.json` — the primary published practice bank (see `docs/generated/DATA_STATUS.md` for the current generated count snapshot)
- `public/data/answers/answers_by_question_uid_v1.json` — answer lookup by question UID
- `data/answers/manual-answers-patch-v1.json` — manual answer patch queue

The original Python scripts were removed in CLEANUP-001 and are preserved on the
`archive/pre-cleanup-2026-02-26` branch.

## GATE DA paper intake (AUG-004)

GATE Data Science & Artificial Intelligence papers are maintained as a separate DA
intake so the existing GATE CSE bank and its CSE-only paper grouping remain unchanged.
The published DA question rows use the same compact
record contract as CSE; only the DA bank and DA artifact namespace are separate.
The 2024/2025 source is 26 paginated PracticePaper pages (13 per year), and the local
`da_2026/` folder supplies the 2026 LaTeX paper and, when retained, the answer-key PDF.
The published 2026 data and optimized figures do not depend on that source folder;
`da_2026/` may be removed after the one-time import.

1. `npm run qa:scrape-da` snapshots all source pages under ignored `audit/da/`.
2. `npm run qa:normalise-da` converts `[latex]...[/latex]`, preserves option HTML,
   normalizes subjects, and assigns stable DA question/exam IDs.
3. `npm run qa:extract-da-answer-keys` writes the editable answer-key source of truth.
4. `npm run qa:merge-da` writes CSE-shaped DA rows to
   `public/data/da/questions-with-answers.json` and writes question-UID answers to
   `public/data/da/answers-by-question-uid-v1.json`, matching the CSE
   registry shape. The canonical DA `link` is the GateOverflow reference; a
   missing reference becomes an empty link.
5. `npm run qa:validate-da-data` requires exactly 65 complete questions per year,
   contiguous numbering, unique IDs, valid MCQ/MSQ/NAT types, no missing answers,
   and only local DA image references with existing WebP files.
6. `npm run qa:mirror-da-images` downloads PracticePaper question images,
   converts them to optimized WebP files under `public/question-images/da/`, and
   rewrites the published DA HTML to local paths. This step is also run automatically
   by `npm run qa:build-da-artifacts` and the public artifact build.
7. `npm run qa:build-da-artifacts` (also invoked by the public artifact build) emits
   the DA manifest, search index, separate year detail shards, and
   `public/mock_catalog_da_v1.json`. Section partitioning (`GA` vs `CS` Core) in the mock catalog
   inspects `tags` and subject slugs rather than question index order because GATE DA 2024 & 2025
   placed GA questions at Q56–Q65 (with Q1–Q55 Core), whereas GATE DA 2026 placed GA at Q1–Q10.

The DA normalizer maps all source labels into eight canonical runtime subjects. The
validator rejects any unmapped subject label, so source taxonomy drift cannot silently
reach the practice filter.

### GATE DA 2026 local LaTeX import

1. While `da_2026/` is available, `npm run qa:import-da-2026` uses the updated
   `da_2026/questions.json` structure when it contains the question array,
   `question_latex`, and option-level `latex`. `da_2026/main.tex` remains the
   authoritative fallback for exact boundaries, figures, and source-only layout;
   a generated `recordsByQuestionUid` shard-shaped JSON file is accepted for
   metadata only and never replaces the structured LaTeX content. The importer
   preserves all 65 question boundaries, Q1-Q10 General Aptitude and Q11-Q65
   technical sections, marks, paragraph breaks, option boundaries, MathJax-ready
   expressions (including the Q9 digit equation), and structured tables. The 2026
   HTML follows the 2024/2025 contract: `<br>` spacing, `$`/`$$` MathJax
   delimiters, and `<ol style="list-style-type: upper-alpha;">` option lists
   without extra paragraph wrappers. Figures retain their source layout and are
   converted to WebP under the shared `public/question-images/da/` directory. If `DA_Keys.pdf`
   has already been removed, the importer reuses the extracted official
   answer-key audit under `audit/da/`.
2. The rich merged output is written to `audit/da/normalised-da-2026.json`; compact
   CSE-shaped rows are merged into `public/data/da/questions-with-answers.json`.
3. The 65 answer records are merged into
   `public/data/da/answers-by-question-uid-v1.json` using stable IDs such as
   `da:2026:set1:main:q29`. NAT ranges are retained as tolerance objects.
4. The 2026 rows are enriched with the current GateOverflow question links from
   `scripts/da-pipeline/da-2026-links.mjs`. The DA 2026 runtime UIDs remain
   synthetic (`da:2026:set1:main:qN`) even though a GateOverflow link is present,
   so answer lookup and DA/CSE separation do not depend on the external post ID.
5. Run `npm run qa:validate-da-data` and `npm run qa:build-da-artifacts` after import.
   Validation additionally requires every 2026 MCQ/MSQ to contain four distinct
   structured A-D list items, NAT questions to remain optionless, all 2026 records
   to contain canonical HTML structure, and no mojibake Unicode corruption.

### Published DA directory layout and cleanup

All published DA JSON now lives under `public/data/da/`:

- `questions-with-answers.json` - compact 195-question bank
- `answers-by-question-uid-v1.json` - MCQ/MSQ/NAT answer registry
- `manifest.json` and `search-index.json` - generated navigation artifacts
- `shards/2024.json`, `shards/2025.json`, and `shards/2026.json` - year detail shards

Keep `public/question-images/da/`, `scripts/da-pipeline/`, and the
2024/2025 audit inputs. The `da_2026/` source folder is optional after import and may
be deleted. The 2026 audit JSON files can be regenerated with
`npm run qa:import-da-2026`; `dist/` and `artifacts/review/` are build/report output
and can be removed when not needed for deployment or review. No old root-level DA
JSON copies remain.

The ignored audit files retain intake metadata such as source page, subject labels,
marks, and raw answer extraction. Published rows store only
`title`, `link`, `question`, `tags`, `year`, and `answer`, exactly like CSE.
Detailed explanations are intentionally not imported.

At runtime, `src/services/DaQuestionService.ts` lazily consumes these artifacts. The
practice UI enables them with the persisted `gateqa_include_da` toggle, while `/mock`
loads the DA catalog alongside CSE. DA progress remains local-first and syncs through
the additive `user_progress` merge under `da_solved`, `da_bookmarks`, and
`progress_records.da`.

### Historical paper-count maintenance

Historical data is mostly static, but paper-count drift can still happen when:

- historical GateOverflow rows were never imported
- duplicate "modified/version" variants inflate a paper
- non-paper discussion posts leak into a year tag
- malformed historical `exam_uid` values prevent canonical slot matching

The current maintenance flow for these cases is:

1. `npm run qa:audit-historical-papers`
2. `npm run qa:repair-historical-exam-uids`
3. `npm run qa:repair-historical-paper-counts`
4. If one post-2010 paper is missing entirely, run `npm run qa:import-missing-paper -- --year <YYYY> --set <N> --tag gatecse-YYYY-setN`
5. `npm run qa:audit-historical-papers` again to confirm the repaired bank is clean
6. `npm run qa:audit-pre-2010-gateoverflow` to compare pre-2010 year totals against live GateOverflow year tags using deduped question labels
7. `npm run qa:repair-pre-2010-questions` to reconcile pre-2010 rows with the live GateOverflow year-tag question set and backfill missing legacy questions
8. `npm run qa:audit-pre-2010-gateoverflow` again to confirm the repaired legacy bank is clean

Scripts:

- `scripts/qa/historical-paper-audit.js` — audits papers from 2010 onward against the 65-question expectation
- `scripts/qa/import-missing-paper-from-tag.js` — imports a single missing post-2010 paper directly from a live GateOverflow year/set tag and syncs question/answer payloads
- `scripts/qa/pre-2010-gateoverflow-audit.js` — audits 1987–2009 papers against live GateOverflow year-tag totals, deduping duplicate/closed posts by question label
- `scripts/qa/repair-pre-2010-questions.js` — removes pre-2010 off-tag/non-question rows, deduplicates per question label, and backfills missing legacy questions from live GateOverflow pages
- `scripts/qa/repair-historical-exam-uids.js` — canonicalizes malformed historical `exam_uid` values
- `scripts/qa/repair-historical-paper-counts.js` — removes non-paper rows, drops duplicate historical variants, backfills missing GateOverflow questions, and sanitizes polluted titles

Artifacts:

- `artifacts/review/historical-paper-audit.json` — latest audit summary for historical papers
- `artifacts/review/historical-paper-count-repair-report.json` — latest repair report for historical paper-count recovery
- `artifacts/review/missing-paper-import-report.json` — latest single-paper import report for targeted post-2010 backfills
- `artifacts/review/pre-2010-gateoverflow-audit.json` — latest 1987–2009 GateOverflow-vs-bank comparison report

Current status:

- targeted mock-readiness backfills on 2026-05-08 added the missing 2017 Set 1 Q23 row as `AMBIGUOUS`, added 2021 Set 1 Q23 accepted NAT answers `205` / `820`, added 2014 Set 2 Q51 with NAT answer `5`, and restored 2012 Q15/Q26
- mock catalog generation treats `AMBIGUOUS` and `MARKS_TO_ALL` answer records as auto-awarded mock-only questions; normal practice answer evaluation remains MCQ/MSQ/NAT
- historical repair completed on 2026-04-04
- targeted import of missing `2014 Set 1` completed on 2026-04-04
- audited papers from 2010 onward now show:
  - `paper_count = 27`
  - `papers_with_missing_slots = 0`
  - `papers_with_duplicate_slots = 0`
  - `papers_with_malformed_exam_uids = 0`
  - `questions_without_paper_meta = 0`
- the restored `2014 Set 1` paper now contributes `65` canonical slots and `65` imported answers
- pre-2010 repair completed on 2026-04-04
- audited pre-2010 papers now show:
  - `matching_question_counts = 23`
  - `mismatching_question_counts = 0`
  - `matching_question_labels = 23`

## Forward Pipeline (GATE 2026 onward)

Starting with GATE 2026, all new data ingestion is handled by the Node.js pipeline in
`scripts/pipeline/`. This pipeline never touches historical data — it only appends new
questions discovered for the `nextTargetYear` tracked in `pipeline-state.json`.

The first live use of this pipeline was the GATE 2026 catch-up import completed on
2026-04-04. That run captured all 130 questions across both sets (65 in Set 1, 65 in
Set 2). The current public bank has 100% direct answer coverage for the 2026 rows.

### Workflow

`.github/workflows/gate-question-pipeline.yml`

Trigger: cron (Apr 1-5, Oct 1-5) + `workflow_dispatch` with optional `force_year`.

Operational note:

- the scheduled workflow now retries daily during the first five days of April and October
- the GitHub Actions job timeout is `330` minutes to cover the full robots-compliant scrape and answer-backfill path
- the workflow uses the Node 24 action/runtime baseline (`actions/checkout@v6`, `actions/setup-node@v6`, `actions/github-script@v8`, `FORCE_JAVASCRIPT_ACTIONS_TO_NODE24=true`)
- scheduled retries automatically no-op when `nextTargetYear` has already advanced into a future year
- scheduled no-new-question runs do not commit off-cycle audit logs to `main`
- use `workflow_dispatch` or the local manual runbook below for manual catch-up imports
- a manual `force_year=2026` run should dedupe against the existing bank and stop after finding zero new questions; it will not rescrape all 130 question pages unless new links are found

### Stages

1. **Scrape** (`scripts/pipeline/scrape.mjs`) — Discover active tags for the target year, paginate through all questions, deduplicate against existing bank UIDs, save raw audit file.
2. **Normalise** (`scripts/pipeline/normalise.mjs`) — Map each scraped question to canonical structure (uid, subject, type, year/set). Route unknown-subject questions to audit quarantine. General Aptitude matching includes spatial/pattern tags used by the 2026 GA questions.
3. **Answer Backfill** (`scripts/pipeline/answer-backfill.mjs`) — Fetch answers from GateOverflow using widget pattern and selected-answer fallback. Unresolved answers go to `manual-answers-patch-v1.json`.
4. **Merge** (`scripts/pipeline/merge.mjs`) — Append new questions to `public/questions-filtered.json` and `public/questions-with-answers.json`. Deduplicate by UID (`go:<id>`).
5. **Validate** (`scripts/pipeline/validate.mjs`) — Hard gate with three checks: volume (65/130/195 per GATE standard), full-bank dedup (1987–now), completeness (year/subject/type on new questions).
6. **Build & Deploy** — `npm run build` regenerates the manifest, search index, detail shards, and generated docs snapshot before deploy to `gh-pages` via `JamesIves/github-pages-deploy-action@v4`.

### State file

`pipeline-state.json` — tracks `nextTargetYear`, `questionsTotal`, `publishedQuestionsTotal`, `lastRunAt`.
Read at the start of each run, overwritten on success. `nextTargetYear` advances by 1
only after a successful deploy.

If the stages are run locally instead of through GitHub Actions, update `pipeline-state.json`
manually after a successful merge/validate/build pass. The local stage scripts do not
advance `nextTargetYear` on their own.

As of 2026-05-08, the parity drift has been reconciled. `pipeline-state.json`,
`audit/validation-report-YYYY.json`, the generated docs snapshot, and the published public
bank now agree on the same public-bank count, and `npm run qa:validate-public-parity`
is part of CI.

When `public/questions-with-answers.json` changes materially, bump
`INIT_CACHE_VERSION` in `src/services/question-service/QuestionLoader.ts` so browsers do not keep serving a
stale localStorage snapshot of the old question bank.
The current init cache version after the May 2026 mock-readiness backfills is `v11`.

### Audit files (committed, never read by frontend)

- `audit/raw-scrape-{year}-{timestamp}.json` — full scrape session log
- `audit/scraped-{year}.json` — stage 1 output
- `audit/normalised-{year}.json` — stage 2 output
- `audit/backfilled-{year}.json` — stage 3 output
- `audit/count-by-subject-{year}.json` — subject distribution
- `audit/count-by-year-set-{year}.json` — year/set distribution
- `audit/unknown-subjects-{year}.json` — quarantined questions (written only when unresolved rows remain)
- `audit/new-questions-added-{year}.json` — merge additions
- `audit/validation-report-{year}.json` — validation results
- `audit/backfill-report-{year}.json` — answer backfill results

### Failure behavior

All abort scenarios leave the live site on the last successful deploy. A GitHub Issue is
auto-created with error details from `audit/scrape-error.json` or
`audit/validation-failure.json`.

### Timing note

GateOverflow declares `Crawl-delay: 30`, so scrape and answer-backfill scripts wait
31 seconds between requests. A full 130-question year can take more than two hours
when scrape and answer backfill both need to visit every question. The old Apr 1,
2026 cancellation happened because that older workflow revision still had
`timeout-minutes: 30`; current workflow revisions use `330`.

## Aptitude Pipeline

The Aptitude dataset is an offline, standalone collection curated from structured
AptitudeBank web payloads, decoupled entirely from the GATE pipeline. The retired
PDF/OCR intake and local `aptitude-ssc/` source corpus are no longer supported
inside the project.

Scripts are located in `scripts/aptitude-pipeline/`:

- `scrape-aptitude.mjs`: Discovers catalog papers, extracts structured rows, and writes `artifacts/aptitude-pipeline/parsed-questions.json`.
- `aptitude-intake-classifier.mjs`: Shared attempt/ignore policy for AptitudeBank catalog, paper, and row intake decisions.
- `filter-aptitude-catalog.mjs`: Creates focused catalog slices for targeted imports.
- `build_aptitude_db.py`: Deduplicates parsed rows, applies taxonomy/remap rules, shards them into `public/data/aptitude/{subject}/{subtopic}.json`, and generates `public/aptitude-search-index.json`.
- `mirror-aptitude-images.mjs`: Mirrors aptitude images used by public aptitude rows.

Current state:

- Public aptitude count is 36,836 questions across 62 subject/subtopic shards.
- Public aptitude output is limited to English, Quant, and Reasoning.
- AptitudeBank source metadata is retained in `_source` while public display text remains sanitized.
- Attempted and ignored intake counts are reported before public artifacts are written.
- Ignored reasons include broad low-signal packs, duplicates, excluded GS/GK/General Awareness/Hindi/current-affairs sources, invalid options/answers, unsupported taxonomy, brittle remote images, inline base64 images, forbidden display tokens, and synthetic markers.
- Public aptitude images are mirrored into `public/images/aptitude/`; current public data references 3,718 local aptitude image files and no remote image URLs.
- The local PDF/OCR path was retired to avoid duplicate parsing work, large private PDFs, and low-signal generated artifacts.
- Intake, mirror, quality, and audit reports are written under `artifacts/review/`, which is local-only and git-ignored.

## ISRO CS External Exam Pipeline (DEC-141, DEC-142)

The ISRO Scientist/Engineer 'SC' Computer Science dataset is an external examination intake of **1,070 questions** across 13 examination papers, fully isolated from canonical GATE CSE (3,682 questions), GATE DA (195 questions), and Aptitude (36,836 questions).

### Corpus Composition:
1. **11 Historical Legacy Papers (2007–2020)**:
   - Examination years: 2007, 2008, 2009, 2011, 2013, 2014, 2015, 2016, 2017, 2018, 2020.
   - 80 questions per paper (880 total questions).
   - Scoring standard: `marks: 3`, `negativeMarks: 1`.
2. **2 Revised Set A Papers (2023 & 2025)**:
   - Examination years: 2023 (Set A, 95 questions) and 2025 (Set A, 95 questions).
   - 95 questions per paper (190 total questions).
   - Scoring standard: `marks: 1`, `negativeMarks: 0.33`.
   - 100% enriched with direct GateOverflow community discussion links (`https://gateoverflow.in/<id>`) and numeric `gateoverflow_id`.

### Pipeline Tooling (`scripts/external-pipeline/`):

- **Diagram Extraction & WebP Optimization**:
  - `extract_pdf_images.py`: PyMuPDF (`fitz`) rasterization extracting raw diagrams from bilingual official PDFs into `public/question-images/external/isro/`.
  - `optimize-all-external-images.mjs`: Sharp-based batch processor converting all 69 figures to optimized `.webp` format (quality 85, near-lossless) and updating image paths in question stems from `.png` to `.webp`.
- **Intake & Normalization**:
  - `ingest-isro-papers.mjs` & `ingest-parsed-json.mjs`: Normalizes questions into standard `QuestionRecord` shapes, classifies stems into 12 canonical subjects (`algorithms`, `coa`, `cn`, `compiler`, `dbms`, `digital-logic`, `discrete-math`, `engg-math`, `general-aptitude`, `os`, `toc`, `other`), assigns namespaced tags (`isro:<subject-slug>`), and generates `data/isro/isro-all.json`, `data/isro/answers-isro.json`, and `public/data/isro/` runtime mirrors.
- **GateOverflow Discussion Link Attachment & Bipartite Matching (DEC-141)**:
  - `attach-gateoverflow-links.py`: Live scraping of GateOverflow tag pages (`isro-cse-2023`, `isro-cse-2025`) using Chrome DevTools Protocol (CDP) on `localhost:9222` to bypass Cloudflare Turnstile anti-bot checks.
  - Due to set-shuffling (GateOverflow questions are ordered by community post creation or different paper sets, e.g., GO 2023 Q1 = Set A Q8; GO 2025 Q1 = Set A Q7), the pipeline computes a pairwise TF-IDF cosine similarity matrix over question stems and option choices.
  - Applies the Hungarian maximum-weight bipartite matching algorithm (`scipy.optimize.linear_sum_assignment`) to find the optimal 1-to-1 bijection.
  - Achieved 100% bijective match across all 190 questions with 0 false pairings (average similarity score ~0.78, minimum match score > 0.40).
- **Validation Gate**:
  - `validate-isro-data.py`: Verifies all 1,070 questions have valid IDs, complete stems, 4 options (A–D), authoritative answers, 100% GateOverflow link coverage on 2023/2025 papers, and zero broken or missing local WebP diagram references.

### Published Datasets:
- `public/data/isro/isro-all.json`: Monolithic 1,070-question JSON bundle (~1.5 MB uncompressed, ~300 KB gzip) used for zero-latency in-memory practice filtering.
- `public/data/isro/answers-isro.json`: Authoritative answer key registry keyed by `question_uid`.
- `public/data/isro/isro-<year>.json`: Standalone year papers for 2007 through 2025.
- `public/question-images/external/isro/*.webp`: 69 optimized WebP diagram assets.

## Manual catch-up runbook

Use this when a scheduled run misses the intake window or when you intentionally want to
import a year locally before re-enabling automation.

### Question-only import

This path is the fastest safe catch-up flow. It imports the questions first and leaves
answers as `null` until answer backfill is run later.

```bash
npm ci
node scripts/pipeline/scrape.mjs --year 2026
node scripts/pipeline/normalise.mjs --year 2026
node scripts/pipeline/merge.mjs --year 2026
node scripts/pipeline/validate.mjs --year 2026
npm run build
```

Notes:

- `merge.mjs` will consume `audit/backfilled-{year}.json` when present, otherwise it falls
  back to `audit/normalised-{year}.json`
- after a successful local import, manually update `pipeline-state.json` so
  `nextTargetYear` moves forward
- for GATE 2026, the expected volume is `130` questions total: `65` in Set 1 and `65` in Set 2

### Full import including answer backfill

```bash
node scripts/pipeline/answer-backfill.mjs --year 2026
node scripts/pipeline/merge.mjs --year 2026
node scripts/pipeline/validate.mjs --year 2026
npm run build
```

Use this second pass after the question-only import if you want the 2026 answer keys pulled
from GateOverflow before publishing.

## Crawl Policy

Phase 0 research findings, recorded as permanent reference:

**robots.txt:** `/tag/...` paths are not disallowed by `gateoverflow.in/robots.txt`.
`Crawl-delay: 30` is specified for `User-agent: *`. All pipeline scripts enforce a
31-second delay between requests.

**Terms of Service:** No anti-scraping prohibition was found as of the FEAT-003
implementation date (February 2026). Review again if GateOverflow updates their ToS.

**Tag patterns confirmed:** Tags follow set-specific patterns, never bare `gateYYYY`:
- `gatecse-YYYY-setN` (hyphenated, used for 2024 and 2026)
- `gatecseYYYY-setN` (no hyphen, used for 2025)
- `gateYYYY` (probed as fallback but historically returns empty)

The scraper probes all 7 candidate patterns per year to handle convention drift.

## Integrity gate

Script:

- `scripts/qa/validate-data.js`

Run:

```bash
npm run qa:validate-data
```

Strict-mode current behavior:

- fails on missing question UIDs
- fails on idstrmissing-style orphan answer rows
- actionable missing-answer coverage gaps are reported as warnings

## Frontend precompute artifacts

Script:

- `scripts/precompute-subtopics.mjs`

Output:

- `src/generated/subtopicLookup.json`

Purpose:

- pre-normalize subject aliases and subtopic lookup maps
- reduce runtime normalization cost in `QuestionService`

Note:

- output is generated and ignored by git (`/src/generated/` in `.gitignore`)
- script is automatically run by `npm start` and `npm run build`

## Generated public/runtime artifacts

Script:

- `scripts/build-public-artifacts.mjs`

Outputs:

- `public/question-bank-manifest.json`
- `public/question-search-index.json`
- `public/question-detail-shards/*.json`
- `public/data/ga/all-branches-search-index.json` (via `scripts/pipeline/build-ga-overlay-index.mjs` / `npm run qa:build-ga-overlay`)
- `public/data/ga/ga-answers-v1.json`
- `docs/generated/data-status.json`
- `docs/generated/DATA_STATUS.md`
- `artifacts/review/remote-image-report.json`
- `audit/ga-overlay-report.json`

Purpose:

- publish a lightweight landing/search contract alongside on-demand question detail shards
- generate docs count/status text from artifacts instead of hardcoding it
- keep the remote GateOverflow blob-image backlog visible

This script is automatically run by `npm start` and `npm run build`.

## Public parity check

Script:

- `scripts/qa/validate-public-parity.js`

Run:

```bash
npm run qa:validate-public-parity
```

Scope:

- `public/questions-with-answers.json`
- `public/questions-filtered.json`
- `public/question-bank-manifest.json`
- `docs/generated/data-status.json`
- `pipeline-state.json`
- latest `audit/validation-report-YYYY.json`
- `artifacts/review/data-integrity-report.json`

Use this to guard against count drift between the published bank, pipeline state,
validation totals, and generated docs.

## Runtime artifacts consumed by app

From `public/`:

- `question-bank-manifest.json`
- `question-search-index.json`
- `questions-with-answers.json` (preferred)
- `questions-filtered-with-ids.json` (fallback)
- `questions-filtered.json` (fallback)
- `data/answers/answers_master_v1.json`
- `data/answers/answers_by_question_uid_v1.json`
- `data/answers/answers_by_exam_uid_v1.json`
- `data/answers/unsupported_question_uids_v1.json`
- `data/ga/all-branches-search-index.json` (deduplicated GATE GA index across 6 tracks; Special Aptitude `APT-*` excluded)
- `data/ga/ga-answers-v1.json` (compact GATE GA answer sidecar)

## CI touchpoints

- `node.js.yml`: split `test_and_build` (`contents: read`, fork-PR safe, includes `qa:validate-public-parity`) and `deploy` (`main` push only, write-scoped to `gh-pages` deploy) with SHA-pinned actions
- `gate-question-pipeline.yml`: retired in DEC-242; run `scripts/pipeline/*.mjs` manually when importing a new year

## Tech Debt (TECH-DEBT-001)

`MAX_SUBTOPICS_PER_QUESTION = 1` cap is applied in both `src/services/QuestionService.ts`
(line-level constant) and `scripts/pipeline/normalise.mjs` (subject resolution uses single
best-match). Do not remove from either location until the GateOverflow scraper is confirmed
to emit per-question tags instead of section-wide tags. Section-wide tags cause subtopic
contamination — a question about "binary trees" may inherit a "graph-algorithms" tag from
an adjacent question in the same GateOverflow tag page. The cap mitigates this by keeping
only the highest-confidence subtopic.
