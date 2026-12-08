# UGC NET CSE extraction pipeline

End-to-end extraction of **UGC NET Computer Science & Applications** questions *with answers*
from GateOverflow, without needing to solve a Cloudflare challenge for the bulk of the corpus.

Companion to [`plan/dec_26/7th_dec_addugcnet.md`](../../plan/dec_26/7th_dec_addugcnet.md) — this
directory is the implemented, runnable version of that plan.

Runtime wiring lives in `src/services/UgcnetQuestionService.ts` (`DEC-354`); stage 8 publishes slim
artifacts to `public/data/ugcnet/`, so this pipeline feeds the shipped SPA.

---

## The problem

`https://gateoverflow.in/<id>` HTML pages are behind a Cloudflare managed challenge:

```
GET https://gateoverflow.in/544429  ->  HTTP 403  "Just a moment..."
GET https://gateoverflow.in/?qa=blob&qa_blobid=...  ->  HTTP 200  (images are open)
```

So a naive `fetch`/`curl` crawler cannot read question pages, and a browser crawl of the whole
corpus (~4,100 posts × 31 s crawl-delay ≈ 35 hours) is not practical.

## The solution — 3 tiers, 2 of them fully offline

GateOverflow publishes open "book" builds at
[`GATEOverflow/GO-PDFs`](https://github.com/GATEOverflow/GO-PDFs/releases). Two of them contain
the entire UGC NET CSE archive and download over plain HTTPS:

| Tier | Asset | What it gives | Coverage |
| --- | --- | --- | --- |
| **1** | `ugcnet` release → `book_filter6.html` | Lossless question HTML (MathJax `$…$`, `<ol>` options, `<img>` diagrams), GO tags, book category/subtopic, answer-key cells (`A/B/C/D/X/Q-Q/A;C`) | **3,219** posts, Dec 2004 – Jun 2023 |
| **2** | `ugcnetcse-2027` release → `ugcnet.pdf` | Complete `go_id → slug → section` index **and** the `Answer Keys` tables (`X.Y.Z → key`) | **4,089** posts, through Jun 2026 |
| **3** | Live `gateoverflow.in` via headed Playwright (persistent profile) | Question HTML + `Answer:` widget + community answers for PDF-only posts | **894** posts (2023-Dec → 2026-Jun) and any `TBA` answer |

Tier 1 + 2 are joined on the GateOverflow post id, so **3,210 of 4,104** questions start with
complete question HTML and **2,797** with a resolvable answer key — no browser involved. Tier 3 then
lifts both: **4,104** posts have HTML and **4,031** have a resolvable key once
`data/ugcnet/official-answer-patches.json` is applied.

### Why the PDF is used only as an index

`ugcnet.pdf` is compiled with `wkhtmltopdf`: MathJax is rasterised into positioned glyphs, so
`PyMuPDF` text extraction drops formulas (`"A. "` with the expression missing). It is, however,
**lossless for structure** — every question block prints its `X.Y.Z` number next to a hyperlink to
`https://gateoverflow.in/<id>/<slug>`, and every chapter ends with an `Answer Keys` table.

### Answer-key validation (the important bit)

The PDF keys were cross-checked against the HTML book's own `#akt-<id>` cells for the 3,195
post-ids present in both:

```
1,842  agree          (identical letter, incl. A;C multi-key normalisation)
  102  filled         (book said Q-Q / N/A, PDF has a real key)
    1  conflict       (go:60751 - SQL Dec 2013 P3 Q58: book B vs PDF D)
1,250  missing in both (genuinely no key published on GO)
```

A 99.95% agreement rate on 1,843 overlapping keys proves the `X.Y.Z ↔ go_id` geometry mapping in
`03-parse-pdf-index.py` is correct. `TBA` in the PDF is **not** an answer — the earlier estimate of
"4,043 valid keys" did not account for the 1,288 `TBA` cells.

---

## Run order

Requirements: Node 20+ (with Playwright + `msedge`/Chrome for stage 4) and, for stage 3,
Python 3 with `pymupdf` (`pip install pymupdf`). Stage 3 walks all 1,569 PDF pages (~10 min) and is
deterministic apart from `generatedAt`.

```bash
npm run ugcnet:fetch          # 01 - download book_filter6.html + ugcnet.pdf into audit/ugcnet/sources
npm run ugcnet:parse-book     # 02 - 3,219 questions with lossless HTML + tags + key cells
npm run ugcnet:index-pdf      # 03 - 4,089 go ids + keys, delta queue, validation report
npm run ugcnet:scrape-delta   # 04 - OPTIONAL/resumable: headed browser for the 894 PDF-only posts
npm run ugcnet:build          # 05 - merge + normalize into data/ugcnet/
npm run ugcnet:community-answers  # 05b - OPTIONAL: community-thread fallback for still-unkeyed rows
npm run ugcnet:mirror-images  # 06 - mirror qa_blobid diagrams -> WebP
npm run ugcnet:validate       # 07 - schema/answer/image gates + completeness audit
npm run ugcnet:publish        # 08 - slim runtime artifacts -> public/data/ugcnet/
```

`04` needs one manual Cloudflare check in the opened browser window; cookies persist in
`audit/ugcnet/.browser-profile`. Defaults comply with `robots.txt` (`Crawl-delay: 30` → 31 s):

```bash
node scripts/ugcnet-pipeline/04-scrape-delta.mjs --limit 40 --resume
node scripts/ugcnet-pipeline/04-scrape-delta.mjs --answers-only --limit 60 --resume
```

If the Playwright-launched window cannot settle the Turnstile widget (it spins forever), launch Edge
by hand and attach over CDP instead — no automation switches, and the profile keeps the clearance:

```powershell
& "$env:ProgramFiles(x86)\Microsoft\Edge\Application\msedge.exe" `
    --remote-debugging-port=9222 --remote-allow-origins=* `
    --user-data-dir="$PWD\audit\ugcnet\.browser-profile" https://gateoverflow.in/tags?search=ugcnet
node scripts/ugcnet-pipeline/04-scrape-delta.mjs --connect http://127.0.0.1:9222 --limit 120 --resume
```

Runs are resumable: a checkpoint is written every 10 records, ids already captured are skipped, and
errored ids are retried on the next run. If the browser window is closed mid-run the loop stops
cleanly instead of filling the file with errors.

Live HTML is sanitised in `05` (`liveQuestionBody`): the question body is taken from
`[itemprop="text"]`, KaTeX markup is turned back into `$…$` via its `annotation[encoding="application/x-tex"]`
(the now-empty `.katex-display` wrapper is unwrapped too), Dark-Reader `--darkreader-*` styles are
stripped, and mis-nested option lists (`<li>C <ol><li>D</li></ol></li>`) are flattened back to A–D.

After any `04` run, re-run `05` → `06` → `07` to fold the scraped HTML/answers into the dataset.

## Outputs

| File | Contents |
| --- | --- |
| `data/ugcnet/ugcnet-all.json` | 4,104 normalized records (all papers, Paper 1 + 2 + 3) |
| `data/ugcnet/papers/<session>-p<part>.json` | 72 per-paper shards (the lazy-load unit for a future `UgcnetQuestionService`) |
| `data/ugcnet/answers-ugcnet.json` | answer registry keyed by `question_uid` (`ugcnet:<id>`) |
| `data/ugcnet/manifest.json` | per-session inventory: counts, track split, answer coverage, subjects |
| `artifacts/review/ugcnet-completeness-audit.json` | extracted vs. official paper size (`50 / 75 / 100`) per paper |
| `audit/ugcnet/*.json` | PDF index, delta queue, validation, missing answers, excluded posts, overlaps |

A CSE-only view filters `paper_track === "cs" && paper_part !== 1`; no second bulk file is written.
`subject` comes from the book's own category tree (`h1.cat-name` / `h2.top-title`), falling back to
the GO topic tag when the chapter lands in `36 Others` or `41 Unknown Category`.

### Record contract

Mirrors `data/isro/isro-*.json` (GateQA `ExternalQuestionRecord`):

```jsonc
{
  "question_uid": "go:544429",                  // immutable GO post identity
  "exam_uid": "ugcnet:2026-june:p2:q52",
  "title": "UGC NET CSE | June 2026 | Part 2 | Question: 52",
  "link": "https://gateoverflow.in/544429/ugc-net-cse-june-2026-part-2-question-52",
  "origin_year": 2026, "origin_month": "june", "origin_session": "2026-june",
  "paper_part": 2, "paper_track": "cs", "question_number": 52,
  "question": "<p>…</p><ol start=\"1\" style=\"list-style-type: upper-alpha;\">…</ol>",
  "type": "MCQ", "options": [{ "label": "A", "text": "…", "html": "…" }],
  "answer": "B",                                // string, ["A","C"] for NTA dual keys, "MTA"
  "answer_status": "resolved",                  // marks_to_all | multi_accepted | pending_official_key | needs_stem_repair | non_question_post
  "answer_source": "pdf_answer_key",            // verified_derivation | official_nta_pdf | official_answer_patch | live_widget | pdf_answer_key | book_answer_key | community_derived
  "marks": 2, "negativeMarks": 0,
  "subject": "toc", "subtopic": "closure-property",
  "detailShardKey": "ugcnet-2026-june-p2",
  "extraction_status": "ready"                  // or pending_live_html / pending_official_key / needs_stem_repair
}
```

`question` keeps the full GO body **including** the canonical `<ol>` option list (same as
`public/questions-with-answers.json`); `options[]` is the structured mirror used for grading, not an
extra block to render on top of it.

Answer/type semantics follow `src/utils/evaluateAnswer.js`:

| Raw key | Record |
| --- | --- |
| `A`…`E` | `type: "MCQ", answer: "A"` |
| `A;C`, `A OR C`, `B,D` | `type: "MCQ", answer: ["A","C"]` — any accepted letter is correct (NTA dual-key) |
| `X` | `type: "MTA", answer: "MTA"` |
| `TBA` / `Q-Q` / `N/A` | `answer: null`, `answer_status: "pending_official_key"` |
| numeric token | `answer: null`, `answer_status: "needs_review_numeric"` (UGC NET has no NAT questions) |

#### Answer precedence and the patch registry

`resolveAnswer()` in `05-build-dataset.mjs` takes the first hit from:

1. `data/ugcnet/official-answer-patches.json` — hand-verified entries (`verified_derivation`,
   `official_nta_pdf`, `official_answer_patch`), each carrying a `note`/`source_ref`; also the place
   where a stem-repair or non-question marker is recorded.
2. the live `Answer:` widget (stage 4)
3. the PDF key table (stage 3)
4. the book key cell (stage 2)
5. `audit/ugcnet/community-answer-candidates.json` from `05b` (lowest, community threads)

Every rejected candidate stays on the record in `answer_candidates[]`, so a patch never erases the
provenance of the key it replaced.

### Option extraction

`extractOptions()` in `lib.mjs` tries, in order: the last sensible `<ol>/<ul>` (upper-alpha is
preferred; decimal/plain lists only when they are the last block or introduced by *"Choose the
correct answer …"*), option tables (`A|B|C|D` label cell), option rows inside a matching grid
(`A | 2 | 1 | 4 | 3`), and finally `(A) … (B) …` / `A. …` / `1. …` text runs in the flattened
stem (LaTeX `\begin{array}` columns are unwrapped). Result:

```
3,822 of 3,830 questions with HTML have exactly 4 options
    2 questions have 5 options (go:403470 genuine A-E, go:529366 a 4-option post whose
      stem adds a fifth labelled row)
    6 questions have no recoverable options (non-question posts, lost images, unlabelled lines)
```

Seven posts keep option labels with no text because the GO book lost the option images
(e.g. `go:335669`); their answer letter is still valid.

## Known gaps (by design, not bugs)

1. **Live HTML is complete** — stage 4 captured all 894 PDF-only posts (resumable, 31 s delay), so
   every publishable record now carries `question_html` (`4,104 / 4,104`). Earlier batches were
   concentrated in `2023-dec-p1`, `2023-dec-p2`, `2023-june-p1`, `2024-aug-p1` and `2024-aug-p2`;
   re-run `ugcnet:scrape-delta` only if GO adds new posts.
2. **73 questions still have no key**: 44 `pending_official_key` (all `2023-june-p1`; GO's PDF key
   cell is literally `TBA` and their threads have zero answer posts, so no key exists at the
   source), 28 `needs_stem_repair` (the book stem/options are corrupted, so the key cannot be
   derived safely — each is documented with a reason in the patch registry) and 1
   `non_question_post` (`go:278474`). There is **no answer
   widget to harvest**: probing `go:143045` shows the "key" is free prose that the poster typed into
   the body (`<em>Answer: A</em>`) or into an answer post (`Answer: 80 years`), and only one of the
   3,219 book records carries such a key inline. The other 1,234 were recovered as
   `verified_derivation` entries in `data/ugcnet/official-answer-patches.json`.
3. **October 2022 Part 1 is conflated** — GO tagged 104 CS + general questions as
   `ugcnetcse-oct2022-paper1` with a `non-gatecse` tag and no subject signal, so `paper_track`
   falls back to `general`. Needs a subject classifier before any Paper-1/Paper-2 split.
4. **November 2021 cycle is 15 untagged posts** (`Computer Science - UGC NET 2021 [Question ID = …]`)
   — session inferred as `2021-nov` via an explicit `session_inference_rule` (recorded per row).
5. `go:60243` (Dec 2013 P2 Q40) has an empty stem in the GO book itself.
6. 8 stray posts carry no `paper_part` (untagged "UGC NET CSE" / "Doubt UGC NET" / Dec-2023
   leftovers); 3 of them also lack year/month and are listed in `audit/ugcnet/unparsed-sessions.json`.
   They are kept as `paper_part: null` rather than dropped, so no GO identity is lost.
7. **GO simply has no series for some papers** — `2014-dec-p1`, `2016-dec-p3` and `2021-nov-p2`
   exist in the paper grid (`expected: 50/75/100`) but GO carries only 1, 1 and 15 posts, and most
   other pre-2019 papers are 1–3 posts short. Those shards stay `incomplete` by source, not by
   pipeline loss.

## Files

| File | Role |
| --- | --- |
| `lib.mjs` | shared text/LaTeX/option/session/answer/subject helpers |
| `01-fetch-sources.mjs` | download both GO-PDFs assets + sha256 manifest |
| `02-parse-book-html.mjs` | jsdom parse of `book_filter6.html` |
| `03-parse-pdf-index.py` | PyMuPDF: `X.Y.Z → go_id` geometry mapping + key tables + delta queue |
| `04-scrape-delta.mjs` | headed Playwright delta/answers scraper (resumable, Cloudflare-aware) |
| `05-build-dataset.mjs` | normalize, dedupe, resolve answers, emit `data/ugcnet/` |
| `06-mirror-images.mjs` | mirror `qa_blobid` diagrams and convert to WebP |
| `07-validate-data.mjs` | dataset gates + completeness audit |
