#!/usr/bin/env python
"""
UGC NET CSE pipeline - stage 3: parse the GateOverflow PDF index.

Input : audit/ugcnet/sources/ugcnet-2027.pdf  (GO-PDFs `ugcnetcse-2027` release)
Input : audit/ugcnet/tier1-book-html.json    (stage 2 output, used for validation)

The PDF is compiled with wkhtmltopdf, so MathJax is rendered as vector glyphs and
question stems are not reliably recoverable. It *is* lossless for structured data:

  * every question block prints its `X.Y.Z` section number and links its title to
    https://gateoverflow.in/<go_id>/<slug>
  * every chapter ends with an `Answer Keys` table of `X.Y.Z -> A|B|C|D|X|TBA|...`

Joining those two facts yields:

  go_id -> { section_ref, slug, title, raw_key }

Outputs:
  audit/ugcnet/pdf-index-and-keys.json   (4,000+ go ids mapped to official keys)
  audit/ugcnet/pdf-validation.json       (agreement report vs. the HTML book)
  audit/ugcnet/delta-scrape-queue.json   (go ids that still need live HTML)

Usage:
  python scripts/ugcnet-pipeline/03-parse-pdf-index.py
"""

import io
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

try:
    import fitz  # PyMuPDF
except ImportError:  # pragma: no cover
    sys.exit("PyMuPDF is required: python -m pip install pymupdf")

if hasattr(sys.stdout, "buffer"):
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")

ROOT = Path.cwd()
AUDIT_DIR = ROOT / "audit" / "ugcnet"
PDF_PATH = AUDIT_DIR / "sources" / "ugcnet-2027.pdf"
BOOK_JSON = AUDIT_DIR / "tier1-book-html.json"

INDEX_PATH = AUDIT_DIR / "pdf-index-and-keys.json"
VALIDATION_PATH = AUDIT_DIR / "pdf-validation.json"
DELTA_PATH = AUDIT_DIR / "delta-scrape-queue.json"

# Pages 0-59 are cover / TOC / contributor statistics; question chapters follow.
START_PAGE = 60

REF_RE = re.compile(r"^\d+\.\d+\.\d+$")
QURL_RE = re.compile(r"^https?://(?:www\.)?gateoverflow\.in/(\d+)(?:/([^#\s]*))?$")
TITLE_HINT_RE = re.compile(r"UGC NET|Question\s*:?\s*\d+|NTA", re.IGNORECASE)
LETTER_RE = re.compile(r"^[A-E]$")
PLACEHOLDER_RE = re.compile(r"^(TBA|Q-Q|N/?A)$")
MULTI_RE = re.compile(r"^[A-E](?:[;,\s]*(?:OR|[;,])\s*[A-E])+$")
NUMERIC_RE = re.compile(r"^\d{1,3}$")
MONTH_ORDER = ["jan", "feb", "mar", "apr", "may", "june", "july", "aug", "sep", "oct", "nov", "dec"]
MONTH_ALIASES = {
    "january": "jan", "jan": "jan", "february": "feb", "feb": "feb", "march": "mar", "mar": "mar",
    "april": "apr", "apr": "apr", "may": "may", "june": "june", "jun": "june", "junet": "june",
    "july": "july", "jul": "july", "august": "aug", "aug": "aug", "september": "sep", "sept": "sep",
    "sep": "sep", "october": "oct", "oct": "oct", "november": "nov", "nov": "nov", "december": "dec",
    "dec": "dec",
}


def read_json(path, fallback=None):
    if not path.exists():
        return fallback
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def page_words_by_rect(words, rect):
    """Join the words whose centre falls inside `rect` (cheap alternative to get_textbox)."""
    inside = [
        word[4]
        for word in words
        if rect.x0 - 1 <= (word[0] + word[2]) / 2 <= rect.x1 + 1
        and rect.y0 - 1 <= (word[1] + word[3]) / 2 <= rect.y1 + 1
    ]
    return " ".join(inside)


def extract_question_index(doc):
    """Map `X.Y.Z` section ref -> {go_id, slug, title, page} using link geometry."""
    ref_to_question = {}
    unmatched = []

    for page_number in range(START_PAGE, doc.page_count):
        page = doc[page_number]
        ref_blocks = [
            block for block in page.get_text("blocks")
            if REF_RE.match(block[4].strip())
        ]
        if not ref_blocks:
            continue
        words = page.get_text("words")

        for link in page.get_links():
            uri = link.get("uri") or ""
            match = QURL_RE.match(uri)
            if not match:
                continue
            rect = link["from"]
            covered = page_words_by_rect(words, rect)
            if not TITLE_HINT_RE.search(covered):
                continue

            # The section number is printed on the same text line, immediately
            # left of the linked title.
            best = None
            for block in ref_blocks:
                x0, y0, x1, y1 = block[0], block[1], block[2], block[3]
                same_line = y0 - 2 <= rect.y0 <= y1 + 2
                if same_line and x1 <= rect.x0 + 4:
                    if best is None or x1 > best[2]:
                        best = (x0, y0, x1, y1, block[4].strip())

            if best is None:
                unmatched.append({"page": page_number, "go_id": int(match.group(1)), "slug": match.group(2), "title": covered})
                continue

            ref = best[4]
            ref_to_question.setdefault(ref, {
                "go_id": str(int(match.group(1))),
                "slug": match.group(2),
                "title": covered,
                "section_ref": ref,
                "page": page_number,
            })

    return ref_to_question, unmatched


def extract_answer_keys(doc):
    """Read every `X.Y.Z -> key` pair out of the `Answer Keys` tables."""
    keys = {}
    for page in doc:
        words = page.get_text("words")  # x0, y0, x1, y1, word, block_no, line_no, word_no
        ref_words = [word for word in words if REF_RE.match(word[4])]
        if not ref_words:
            continue

        for ref_word in ref_words:
            center_y = (ref_word[1] + ref_word[3]) / 2
            row = sorted(
                [word for word in words if abs((word[1] + word[3]) / 2 - center_y) < 4.5 and word[0] >= ref_word[2] - 2],
                key=lambda word: word[0],
            )
            if not row:
                continue

            token = row[0][4]
            if not (LETTER_RE.match(token) or token == "X" or PLACEHOLDER_RE.match(token) or MULTI_RE.match(token) or NUMERIC_RE.match(token)):
                continue

            # Re-join keys that wkhtmltopdf split across words: "A OR C".
            if LETTER_RE.match(token) and len(row) > 2 and row[1][4] in ("OR", ";", ","):
                candidate = row[2][4]
                if LETTER_RE.match(candidate) and row[2][0] - row[1][2] < 25:
                    token = f"{token} OR {candidate}"

            keys[ref_word[4]] = token

    return keys


def parse_year_month(title, slug):
    text = f"{title} {slug}"
    match = re.search(
        r"\b(January|February|March|April|May|June|Junet|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b"
        r"\s*[/,]?\s*(\d{4})",
        text,
        re.IGNORECASE,
    )
    if match:
        return int(match.group(2)), MONTH_ALIASES.get(match.group(1).lower())
    year_match = re.search(r"\b(19|20)\d{2}\b", text)
    return (int(year_match.group(0)) if year_match else None), None


def main():
    print("\nUGC NET CSE - stage 3: parse PDF index + answer keys\n")
    if not PDF_PATH.exists():
        sys.exit(f"Missing {PDF_PATH} - run 01-fetch-sources.mjs first.")

    doc = fitz.open(PDF_PATH)
    print(f"  pages                       {doc.page_count}")

    ref_to_question, unmatched = extract_question_index(doc)
    keys = extract_answer_keys(doc)
    print(f"  section refs with go id     {len(ref_to_question)}")
    print(f"  key tokens parsed           {len(keys)}")

    records = {}
    missing_key = 0
    for ref, question in ref_to_question.items():
        raw_key = keys.get(ref)
        if raw_key is None:
            missing_key += 1
        year, month = parse_year_month(question["title"], question["slug"] or "")
        records[question["go_id"]] = {
            "go_id": question["go_id"],
            "slug": question["slug"],
            "title": question["title"],
            "section_ref": ref,
            "page": question["page"],
            "year": year,
            "month": month,
            "raw_key": raw_key,
        }

    key_distribution = {}
    for record in records.values():
        token = record["raw_key"] or "<none>"
        key_distribution[token] = key_distribution.get(token, 0) + 1

    write_json(INDEX_PATH, {
        "version": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "source": "audit/ugcnet/sources/ugcnet-2027.pdf",
        "count": len(records),
        "refsWithoutKey": missing_key,
        "unmatchedTitleLinks": unmatched,
        "keyDistribution": dict(sorted(key_distribution.items(), key=lambda item: -item[1])),
        "records": records,
    })

    # ---- validate against the lossless HTML book -------------------------
    book = read_json(BOOK_JSON, {})
    book_questions = book.get("questions", [])
    html_keys = {str(question["go_id"]): question.get("raw_key") for question in book_questions}
    html_ids = set(html_keys)

    agree = filled = disagree = 0
    agree_missing = 0
    conflicts = []
    for go_id, record in records.items():
        pdf_key = record["raw_key"]
        html_key = html_keys.get(go_id)
        if html_key is None or pdf_key is None:
            continue
        pdf_usable = pdf_key not in ("TBA", "Q-Q", "N/A")
        html_usable = html_key not in ("TBA", "Q-Q", "N/A")
        if html_usable and pdf_usable:
            if html_key == pdf_key or html_key.replace(";", " OR ") == pdf_key:
                agree += 1
            else:
                disagree += 1
                conflicts.append({"go_id": go_id, "html_key": html_key, "pdf_key": pdf_key, "title": record["title"]})
        elif not html_usable and pdf_usable:
            filled += 1  # PDF supplied a key the HTML book was missing
        elif html_usable and not pdf_usable:
            disagree += 1
            conflicts.append({"go_id": go_id, "html_key": html_key, "pdf_key": pdf_key, "title": record["title"]})
        else:
            agree_missing += 1

    pdf_ids = set(records)
    delta_ids = pdf_ids - html_ids
    html_only_ids = sorted(html_ids - pdf_ids, key=lambda value: int(value))

    pending_by_year = {}
    for go_id, record in records.items():
        if record["raw_key"] in (None, "TBA", "Q-Q", "N/A"):
            year_key = str(record["year"] or "unknown")
            pending_by_year[year_key] = pending_by_year.get(year_key, 0) + 1
    pending_by_year = dict(sorted(pending_by_year.items(), reverse=True))

    delta_records = []
    for go_id in delta_ids:
        record = records[go_id]
        year = record["year"] or 0
        month_rank = MONTH_ORDER.index(record["month"]) if record["month"] in MONTH_ORDER else -1
        delta_records.append((year, month_rank, int(go_id), record))

    delta_records.sort(reverse=True)  # newest session first, then newest post id

    delta_payload = {
        "version": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "description": "PDF-only GO ids. Question HTML + live answer widget must be scraped via 05-scrape-delta.mjs.",
        "count": len(delta_records),
        "queue": [
            {
                "go_id": record["go_id"],
                "slug": record["slug"],
                "url": f"https://gateoverflow.in/{record['go_id']}" + (f"/{record['slug']}" if record["slug"] else ""),
                "title": record["title"],
                "section_ref": record["section_ref"],
                "page": record["page"],
                "raw_key": record["raw_key"],
                "year": record["year"],
                "month": record["month"],
            }
            for (_, _, _, record) in delta_records
        ],
    }
    write_json(DELTA_PATH, delta_payload)

    validation_payload = {
        "version": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "pdfRecords": len(records),
        "htmlRecords": len(book_questions),
        "keysAgreeWithHtmlBook": agree,
        "keysFilledByPdf": filled,
        "keysConflict": disagree,
        "keysMissingInBoth": agree_missing,
        "refsWithoutPdfKey": missing_key,
        "unmatchedTitleLinks": len(unmatched),
        "pdfOnlyIds": len(delta_ids),
        "htmlOnlyIds": len(html_only_ids),
        "htmlOnlyIdSample": html_only_ids[:25],
        "pendingKeyByYear": pending_by_year,
        "conflicts": conflicts[:50],
    }
    write_json(VALIDATION_PATH, validation_payload)

    html_key_count = sum(1 for key in html_keys.values() if key and key not in ("Q-Q", "N/A", "TBA"))
    pdf_usable = {
        go_id for go_id, record in records.items()
        if record["raw_key"] and record["raw_key"] not in ("TBA", "Q-Q", "N/A")
    }
    usable_union = pdf_usable | {go_id for go_id, key in html_keys.items() if key and key not in ("Q-Q", "N/A", "TBA")}

    print(f"  unique go ids               {len(records)}")
    print(f"  key agreement with book     {agree} agree / {filled} filled / {disagree} conflict / {agree_missing} missing-both")
    print(f"  resolvable answers (union)  {len(usable_union)} of {len(pdf_ids | html_ids)}")
    print(f"  still pending official key  {len(pdf_ids | html_ids) - len(usable_union)}")
    print(f"  pdf-only ids (scrape)       {len(delta_ids)}")
    print(f"  html-only ids               {len(html_only_ids)}")
    print(f"  output                      {INDEX_PATH.relative_to(ROOT)}")
    print(f"  output                      {DELTA_PATH.relative_to(ROOT)}")
    print(f"  output                      {VALIDATION_PATH.relative_to(ROOT)}\n")

    print("\n  pending official key by year:", ", ".join(f"{year}:{count}" for year, count in pending_by_year.items()))
    print()


if __name__ == "__main__":
    main()
