/**
 * Shared helpers for the UGC NET CSE extraction pipeline.
 *
 * Sources (all Cloudflare-free):
 *   - audit/ugcnet/sources/book_filter6.html  (GO-PDFs `ugcnet` release, lossless HTML book)
 *   - audit/ugcnet/sources/ugcnet-2027.pdf    (GO-PDFs `ugcnetcse-2027` release, index + answer keys)
 *   - audit/ugcnet/live-scraped-questions.json (optional, build by 05-scrape-delta.mjs)
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { JSDOM } from "jsdom";

export const ROOT = process.cwd();
export const AUDIT_DIR = path.join(ROOT, "audit", "ugcnet");
export const SOURCES_DIR = path.join(AUDIT_DIR, "sources");
export const DATA_DIR = path.join(ROOT, "data", "ugcnet");

export const OPTION_LABELS = ["A", "B", "C", "D", "E"];

/* ------------------------------------------------------------------ io */

export function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

export function readJson(filePath, fallback = null) {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

export function writeJson(filePath, value) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

export function formatBytes(bytes) {
  return `${(Number(bytes) / 1024 / 1024).toFixed(2)} MB`;
}

/**
 * Tiny argv parser: `--flag`, `--key value`, `--key=value`.
 */
export function parseArgs(argv = [], defaults = {}) {
  const out = { ...defaults };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    const eq = token.indexOf("=");
    const key = (eq === -1 ? token.slice(2) : token.slice(2, eq)).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    if (eq !== -1) {
      out[key] = token.slice(eq + 1);
      continue;
    }
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      out[key] = next;
      i += 1;
    } else {
      out[key] = true;
    }
  }
  return out;
}

/* --------------------------------------------------------------- text */

export function cleanText(value = "") {
  return String(value || "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function slugify(value = "") {
  return cleanText(value)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Normalize LaTeX markers found in scraped GateOverflow HTML into the
 * `$...$` / `$$...$$` pairs the GateQA renderer expects.
 */
export function normalizeLatex(html = "") {
  return String(html || "")
    .replace(/\[latex\]([\s\S]*?)\[\/latex\]/gi, (_, body) => `$${body.trim()}$`)
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, body) => `$$${body}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, body) => `$${body}$`)
    .replace(/&nbsp;/g, " ");
}

/**
 * Canonicalize every upper-alpha `<ol>` (the GO convention for MCQ options)
 * and drop the layout-only classes (`shrink-inline-options*`).
 */
export function canonicalizeOptionLists(html = "") {
  return String(html || "").replace(/<ol\b([^>]*)>/gi, (match, attrs) => {
    const isUpperAlpha = /list-style-type\s*:\s*upper-alpha/i.test(attrs);
    if (!isUpperAlpha) {
      return match.replace(/\sclass="[^"]*"/i, (cls) => (/shrink-inline/i.test(cls) ? "" : cls));
    }
    return '<ol start="1" style="list-style-type: upper-alpha;">';
  });
}

export function decodeEntities(text = "") {
  return String(text || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&amp;/gi, "&");
}

function stripTags(html = "") {
  return cleanText(decodeEntities(String(html || "").replace(/<[^>]+>/g, " ")));
}

/* ----------------------------------------------------------- options */

const OPTIONS_PHRASE_RE =
  /(?:choose|select)\s+the\s+correct|correct\s+(?:answer|option)|options?\s+given\s+below|following\s+options|codes?\s*:/i;

function listItems(list) {
  // Keep empty `<li>` placeholders: older GO book renders some options as
  // images that failed to embed, but the A..D labels must survive.
  const direct = Array.from(list.children).filter((node) => node.tagName === "LI");

  // A few live posts mis-nest the last option: the final `<li>` wraps the
  // remainder as its own `<ol><li>D</li></ol>`, or the list continues as a
  // sibling `<ol>`. Flatten both shapes back into A..D.
  const flat = [];
  for (const node of list.children) {
    if (node.tagName === "LI") {
      const nested = Array.from(node.children).find((child) => /^(OL|UL)$/.test(child.tagName));
      if (!nested) {
        flat.push(node.innerHTML.trim());
        continue;
      }
      const clone = node.cloneNode(true);
      clone.querySelector(":scope > ol, :scope > ul")?.remove();
      const own = clone.innerHTML.trim();
      if (own) flat.push(own);
      for (const child of nested.children) if (child.tagName === "LI") flat.push(child.innerHTML.trim());
    } else if (/^(OL|UL)$/.test(node.tagName)) {
      for (const child of node.children) if (child.tagName === "LI") flat.push(child.innerHTML.trim());
    }
  }
  if (direct.length < 4 && flat.length > direct.length) return flat;

  return direct.map((node) => node.innerHTML.trim());
}

function splitInlineParenMarkers(line) {
  // Only lines that begin with `(A)` can carry column-laid-out options, and the
  // later markers must be separated by layout whitespace so that prose like
  // "(C) both (A) and (B)" is never split.
  const markerRe = /(^|\s{2,})\(([A-E])\)/g;
  const markers = [];
  let match;
  while ((match = markerRe.exec(line))) {
    markers.push({ index: match.index + match[1].length, label: match[2] });
  }
  if (!markers.length || markers[0].index !== 0) return [line];

  let expected = markers[0].label;
  const ordered = [];
  for (const marker of markers) {
    if (marker.label !== expected) continue;
    ordered.push(marker);
    expected = String.fromCharCode(expected.charCodeAt(0) + 1);
  }
  if (ordered.length < 2) return [line];

  return ordered.map((marker, index) => {
    const end = index + 1 < ordered.length ? ordered[index + 1].index : line.length;
    return line.slice(marker.index, end).trim();
  });
}

function precedingText(node, limit = 400) {
  let text = "";
  let current = node;
  while (current && text.length < limit) {
    let sibling = current.previousSibling;
    while (sibling && text.length < limit) {
      text = `${sibling.textContent || ""} ${text}`;
      sibling = sibling.previousSibling;
    }
    current = current.parentElement;
  }
  return text.slice(-limit);
}

/**
 * Render the question as newline-delimited plain text.
 *
 * Old UGC NET papers (and a few GO posts) encode options as `(A) …<br>(B) …`
 * prose or as `\begin{array}{...} & a & b \\ A. … \\ B. …` LaTeX tables, so an
 * `<ol>`-only parser leaves ~3% of the corpus without options.
 */
function questionLines(html) {
  const broken = String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|pre|li|tr|h[1-6]|blockquote|table)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n");

  const dom = new JSDOM(`<body>${broken}</body>`);
  const text = dom.window.document.body.textContent || "";

  return text
    .replace(/\\text\s*\{\s*/g, "")
    .replace(/\\begin\{array\}\{[^}]*\}/g, "\n")
    .replace(/\\end\{array\}/g, "\n")
    .replace(/\\\\/g, "\n")
    .replace(/&/g, " ")
    .replace(/[{}]/g, " ")
    .replace(/\u00a0/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap(splitInlineParenMarkers)
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean);
}

const OPTION_MARKERS = [
  { name: "alpha", start: "A", re: /^\(?([A-E])[.)\]:]\s*(.*)$/ },
  { name: "numeric", start: "1", re: /^\(?([1-5])[.)\]:]\s*(.*)$/ },
  { name: "alpha-bare", start: "A", re: /^([A-E])\s+(.+)$/ },
];

const nextMarker = (label) =>
  /^[A-E]$/.test(label) ? String.fromCharCode(label.charCodeAt(0) + 1) : String(Number(label) + 1);

/**
 * Find the last run of consecutive `A..D` / `1..4` markers in the stem.
 * Continuation lines (wrapped option text) are folded into the current option.
 */
function extractOptionsFromText(html) {
  const lines = questionLines(html);
  let best = null;

  for (const marker of OPTION_MARKERS) {
    for (let i = 0; i < lines.length; i += 1) {
      const first = lines[i].match(marker.re);
      if (!first || first[1] !== marker.start) continue;

      const items = [first[2] || ""];
      let expected = nextMarker(first[1]);
      let j = i + 1;

      while (j < lines.length) {
        const match = lines[j].match(marker.re);
        if (match && match[1] === expected) {
          items.push(match[2] || "");
          expected = nextMarker(expected);
          j += 1;
          continue;
        }
        if (match) break; // a different marker ends this block
        if (items.length < 4) {
          items[items.length - 1] = `${items[items.length - 1]} ${lines[j]}`.trim();
          j += 1;
          continue;
        }
        break;
      }

      if (items.length >= 3 && items.length <= OPTION_LABELS.length) {
        const before = lines.slice(Math.max(0, i - 3), i).join(" ");
        const score = i + (OPTIONS_PHRASE_RE.test(before) ? 1000 : 0);
        if (!best || score > best.score) best = { items, start: i, score };
      }
      i = j - 1;
    }
  }

  if (!best) return null;

  return best.items.map((text, index) => ({
    label: OPTION_LABELS[index],
    text: cleanText(text),
    html: cleanText(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
  }));
}

function hasContentAfter(node, stopAt) {
  let current = node;
  while (current && current !== stopAt) {
    let sibling = current.nextSibling;
    while (sibling) {
      if ((sibling.textContent || "").trim()) return true;
      sibling = sibling.nextSibling;
    }
    current = current.parentElement;
  }
  return false;
}

/**
 * Prefer the last sensible `<ol>/<ul>` in the stem, but only trust lower-alpha /
 * decimal / untyped lists when they clearly are the options (last block or
 * introduced by "Choose the correct answer …").
 */
function extractOptionsFromLists(body, html) {
  const lists = Array.from(body.querySelectorAll("ol, ul"));

  const candidates = [];
  for (const list of lists) {
    const items = listItems(list);
    if (items.length < 3 || items.length > OPTION_LABELS.length) continue;

    const style = `${list.getAttribute("style") || ""} ${list.getAttribute("type") || ""}`;
    const upperAlpha = /upper-alpha/i.test(style);
    const afterPhrase = OPTIONS_PHRASE_RE.test(precedingText(list));
    const isLast = !hasContentAfter(list, body);
    if (!upperAlpha && !afterPhrase && !isLast) continue;

    const position = html.indexOf(list.outerHTML);
    candidates.push({
      items,
      score:
        (items.length === 4 ? 100 : 0) +
        (upperAlpha ? 20 : 0) +
        (afterPhrase ? 200 : 0) +
        (position < 0 ? 0 : position),
      position: position < 0 ? 0 : position,
    });
  }

  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0];
}

function toOptionRecords(items) {
  return items.map((itemHtml, index) => ({
    label: OPTION_LABELS[index],
    text: stripTags(itemHtml).replace(/\s+/g, " ").trim(),
    html: itemHtml,
  }));
}

/**
 * A handful of posts (state-space puzzles, matching grids) render each option
 * as its own `<table>` whose first cell is the `A|B|C|D` label.
 */
function extractOptionsFromTables(body) {
  const byLabel = new Map();
  for (const table of body.querySelectorAll("table")) {
    const firstCell = table.querySelector("tr > td, tr > th");
    const label = cleanText(firstCell?.textContent || "");
    if (!/^[A-E]\.?$/.test(label) || byLabel.has(label[0])) continue;
    const optionLabel = label[0];
    const clone = table.cloneNode(true);
    clone.querySelector("tr > td, tr > th")?.remove();
    byLabel.set(optionLabel, clone.outerHTML);
  }

  const run = [];
  let expected = "A";
  for (const label of [...byLabel.keys()].sort()) {
    if (label !== expected) break;
    run.push(label);
    expected = String.fromCharCode(expected.charCodeAt(0) + 1);
  }
  if (run.length < 3) return null;

  return run.map((label, index) => ({
    label: OPTION_LABELS[index],
    text: stripTags(byLabel.get(label)).replace(/\s+/g, " ").trim(),
    html: byLabel.get(label),
  }));
}

/**
 * Same idea, but for "match the following" grids where every option is a
 * `<tr>` whose first cell is just `A`/`B`/`C`/`D` and the rest of the row is the
 * option content (e.g. `A | 2 | 1 | 4 | 3`).
 */
function extractOptionsFromTableRows(body) {
  const byLabel = new Map();
  for (const row of body.querySelectorAll("tr")) {
    const cells = Array.from(row.children).filter((cell) => /^(TD|TH)$/.test(cell.tagName));
    if (cells.length < 2) continue;
    const label = cleanText(cells[0].textContent || "");
    if (!/^[A-E]\.?$/.test(label) || byLabel.has(label[0])) continue;
    const content = cells.slice(1);
    byLabel.set(label[0], {
      html: content.map((cell) => cell.outerHTML).join(" "),
      text: cleanText(content.map((cell) => cell.textContent || "").join(" ")),
    });
  }

  const run = [];
  let expected = "A";
  for (const label of [...byLabel.keys()].sort()) {
    if (label !== expected) break;
    run.push(label);
    expected = String.fromCharCode(expected.charCodeAt(0) + 1);
  }
  if (run.length < 3) return null;

  return run.map((label, index) => ({
    label: OPTION_LABELS[index],
    text: byLabel.get(label).text,
    html: byLabel.get(label).html,
  }));
}

/**
 * Live GateOverflow posts wrap the body in voting widgets, forms and tag/history
 * chrome; older captures stored the whole `.qa-q-view`. Reduce to the question body
 * and turn KaTeX-rendered math back into the `$...$` LaTeX the renderer expects.
 */
export function liveQuestionBody(html = "") {
  const source = String(html || "").trim();
  if (!source) return "";
  const dom = new JSDOM(`<body>${source}</body>`);
  const body = dom.window.document.body;
  const target = body.querySelector('[itemprop="text"]') || body;

  if (target === body) {
    body
      .querySelectorAll(
        "form, .qa-voting-container, .qa-voting, .qa-q-view-stats, .qa-q-view-tags, .qa-q-view-extra, .qa-q-view-c-list, .qa-q-view-buttons, .confetti-button, script, style"
      )
      .forEach((node) => node.remove());
  }

  // GateOverflow renders math with KaTeX; the original TeX survives in the
  // `annotation[encoding="application/x-tex"]` node, so no formula is lost.
  for (const node of [...target.querySelectorAll(".katex")]) {
    if (!node.isConnected) continue;
    const tex = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
    if (!tex) {
      node.replaceWith(dom.window.document.createTextNode(cleanText(node.textContent || "")));
      continue;
    }
    const display = Boolean(node.closest(".katex-display"));
    node.replaceWith(dom.window.document.createTextNode(display ? `$$${tex}$$` : `$${tex}$`));
  }

  // The block wrapper that held the replaced node is now an empty shell with a
  // KaTeX class; unwrap it so no renderer-specific markup reaches the dataset.
  for (const wrapper of [...target.querySelectorAll(".katex-display")]) {
    wrapper.replaceWith(...wrapper.childNodes);
  }

  return target.innerHTML
    .replace(/\s*data-darkreader-[a-z-]+(?:="[^"]*")?/gi, "")
    .replace(/--darkreader-[a-z-]+:\s*[^;"]*;?/gi, "")
    .replace(/\s*style="\s*"/gi, "")
    .trim();
}

/**
 * Pick the option list out of a question fragment.
 *
 * GateOverflow books and live pages mostly mark MCQ options as an
 * `<ol style="list-style-type:upper-alpha">`, but pre-2012 papers also use
 * plain/decimal lists, `(A)` prose and LaTeX tables. The text-shaped options
 * win when they appear later in the stem than the last list (options almost
 * always come last).
 */
export function extractOptions(questionHtml = "") {
  const html = String(questionHtml || "");
  if (!html.trim()) return [];

  const dom = new JSDOM(`<body>${html}</body>`);
  const body = dom.window.document.body;

  const fromList = extractOptionsFromLists(body, body.innerHTML);

  // Some posts put the statements in an upper-roman list and the real options as
  // `A. … B. … C. … D. …` inside the last item (e.g. go:529366). Splitting that
  // item keeps the MathJax markup intact, which a flattened text run would lose.
  if (fromList && fromList.items.length !== 4) {
    const inline = splitInlineOptions(fromList.items[fromList.items.length - 1]);
    if (inline) return inline;
  }

  if (fromList) return toOptionRecords(fromList.items);

  const fromTables = extractOptionsFromTables(body);
  if (fromTables) return fromTables;

  const fromRows = extractOptionsFromTableRows(body);
  if (fromRows) return fromRows;

  return extractOptionsFromText(body.innerHTML) || [];
}

/**
 * Split a single list item that carries the options inline:
 * `<span>…V…</span><br><br>Choose the correct answer…<br>A. <span>$…$</span> Only<br>B. …`
 * Returns `null` unless exactly four markers A–D are present.
 */
function splitInlineOptions(itemHtml = "") {
  const lines = String(itemHtml || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .split("\n");

  const firstIndex = lines.findIndex((line) => /^\s*A[.)]\s/.test(line));
  if (firstIndex < 0) return null;

  const buckets = { A: [], B: [], C: [], D: [] };
  let current = null;
  for (let index = firstIndex; index < lines.length; index += 1) {
    const line = lines[index];
    const marker = line.match(/^\s*([A-D])[.)]\s*(.*)$/);
    if (marker) {
      current = marker[1];
      buckets[current].push(marker[2]);
      continue;
    }
    if (current) buckets[current].push(line);
  }

  const records = ["A", "B", "C", "D"].map((label) => {
    const raw = buckets[label].join("<br>").replace(/^(?:<br>)+|(?:<br>)+$/g, "").trim();
    if (!raw) return null;
    return { label, html: raw, text: stripTags(raw) };
  });
  if (records.some((record) => !record)) return null;
  return records;
}

/**
 * Remove the option list from the stem (kept for shard builders that want an
 * option-free stem).
 */
export function stripOptionList(questionHtml = "") {
  const html = String(questionHtml || "");
  if (!html.trim()) return html.trim();
  const dom = new JSDOM(`<body>${html}</body>`);
  const body = dom.window.document.body;
  const fromList = extractOptionsFromLists(body, body.innerHTML);
  if (!fromList) return html.trim();
  const list = Array.from(body.querySelectorAll("ol, ul")).find(
    (node) => listItems(node).join("|") === fromList.items.join("|")
  );
  if (!list) return html.trim();
  list.remove();
  return body.innerHTML.trim();
}

/* ----------------------------------------------------------- session */

const MONTH_ALIASES = {
  jan: "jan",
  january: "jan",
  feb: "feb",
  february: "feb",
  mar: "mar",
  march: "mar",
  apr: "apr",
  april: "apr",
  may: "may",
  jun: "june",
  june: "june",
  junet: "june",
  jul: "july",
  july: "july",
  aug: "aug",
  august: "aug",
  sep: "sep",
  sept: "sep",
  september: "sep",
  oct: "oct",
  october: "oct",
  nov: "nov",
  november: "nov",
  dec: "dec",
  december: "dec",
};

export const MONTH_ORDER = ["jan", "feb", "mar", "apr", "may", "june", "july", "aug", "sep", "oct", "nov", "dec"];

export function normalizeMonth(value = "") {
  return MONTH_ALIASES[String(value || "").trim().toLowerCase()] || null;
}

const MONTH_ALT = Object.keys(MONTH_ALIASES).sort((a, b) => b.length - a.length).join("|");

/**
 * Parse exam metadata from a GateOverflow title / slug / tag trio.
 *
 * Priority (per docs/QUESTION_JSON_RESOLUTION_PLAN.md): title -> slug -> tag.
 */
export function parseSession({ title = "", slug = "", tags = [] } = {}) {
  const titleText = cleanText(title);
  const slugText = String(slug || "").toLowerCase();
  const tagList = Array.isArray(tags) ? tags : [];

  let year = null;
  let month = null;
  let part = null;
  let qNumber = null;
  let source = null;

  /* --- title --- */
  const titleMatch = titleText.match(
    new RegExp(`(?:UGC\\s*NET(?:\\s*CSE)?)?[^A-Za-z0-9]{0,6}(${MONTH_ALT})(?:\\s*\\/\\s*(?:${MONTH_ALT}))?\\s*[,|]?\\s*(\\d{4})`, "i")
  );
  if (titleMatch) {
    month = normalizeMonth(titleMatch[1]);
    year = Number(titleMatch[2]);
    source = "title";
  } else {
    const yearOnly = titleText.match(/\b(19|20)\d{2}\b/);
    if (yearOnly && /UGC\s*NET/i.test(titleText)) {
      year = Number(yearOnly[0]);
      source = "title-year";
    }
  }

  const titlePart = titleText.match(/\bPart\s*([123])\b/i);
  if (titlePart) part = Number(titlePart[1]);

  const titleQuestion = titleText.match(/\bQuestion\s*[:#]?\s*(\d{1,3})\b/i) || titleText.match(/\bQuestion\s*ID\s*=\s*(\d+)/i);
  if (titleQuestion) qNumber = Number(titleQuestion[1]);

  /* --- slug --- */
  if (!year || !month) {
    const slugMatch = slugText.match(new RegExp(`ugc-?net(?:-cse)?-(${MONTH_ALT})-(\\d{4})`));
    if (slugMatch) {
      month = month || normalizeMonth(slugMatch[1]);
      year = year || Number(slugMatch[2]);
      source = source || "slug";
    } else {
      const slugYear = slugText.match(/ugc-?net[^0-9]*((?:19|20)\d{2})/);
      if (!year && slugYear) {
        year = Number(slugYear[1]);
        source = source || "slug-year";
      }
    }
  }
  if (!part) {
    const slugPart = slugText.match(/-part-([123])-/);
    if (slugPart) part = Number(slugPart[1]);
  }
  if (!qNumber) {
    const slugQuestion = slugText.match(/-question-(\d{1,3})$/);
    if (slugQuestion) qNumber = Number(slugQuestion[1]);
  }

  /* --- exam tag --- */
  if (!year || !month || !part) {
    for (const tag of tagList) {
      const tagText = String(tag || "").toLowerCase();
      if (!tagText.startsWith("ugcnet")) continue;
      const tagMatch = tagText.match(new RegExp(`^ugcnet(?:cse)?-?(${MONTH_ALT})?(\\d{4})?(?:-?paper([123]))?(iii|ii|i)?$`));
      if (!tagMatch) continue;
      month = month || normalizeMonth(tagMatch[1] || "");
      year = year || (tagMatch[2] ? Number(tagMatch[2]) : null);
      if (!part) {
        if (tagMatch[3]) part = Number(tagMatch[3]);
        else if (tagMatch[4]) part = String(tagMatch[4]).length; // i -> 1, ii -> 2, iii -> 3
      }
      source = source || "tag";
      if (year && month && part) break;
    }
  }

  return { year, month, part, qNumber, source };
}

/**
 * GateQA-compatible exam/shard identities for a UGC NET question.
 */
export function buildIdentifiers({ goId, year, month, part, qNumber }) {
  const session = year && month ? `${year}-${month}` : "unknown";
  const partLabel = part ? `p${part}` : "p0";
  const examUid = qNumber && year && month && part
    ? `ugcnet:${session}:${partLabel}:q${qNumber}`
    : `ugcnet:${session}:${partLabel}:go${goId}`;
  return {
    examUid,
    detailShardKey: `ugcnet-${session}-${partLabel}`,
    originSession: year && month ? session : null,
  };
}

/* ------------------------------------------------------------ answers */

/**
 * Map a raw GateOverflow / GO-PDFs answer-key token to GateQA semantics.
 *
 *  - `A`..`E`              -> MCQ single
 *  - `A OR C` / `A;C`      -> MCQ with an accepted-answers array (NTA awarded both)
 *  - `X`                   -> MTA (question dropped / marks to all)
 *  - `TBA`, `Q-Q`, `N/A`   -> unresolved (no official key published yet)
 *  - numeric token         -> needs review (UGC NET has no NAT questions)
 */
export function normalizeAnswer(rawKey) {
  const raw = cleanText(rawKey).toUpperCase();
  if (!raw) {
    return { type: null, answer: null, status: "missing", rawKey: null };
  }

  if (raw === "X" || raw === "MTA" || raw === "DROPPED") {
    return { type: "MTA", answer: "MTA", status: "marks_to_all", rawKey: raw };
  }

  if (["TBA", "Q-Q", "Q-Q-", "N/A", "NA", "-"].includes(raw)) {
    return { type: null, answer: null, status: "pending_official_key", rawKey: raw };
  }

  const letters = raw
    .split(/\s*(?:;|,|\bOR\b|\/|&)\s*/i)
    .map((token) => token.trim())
    .filter(Boolean);

  if (letters.length > 1 && letters.every((token) => /^[A-E]$/.test(token))) {
    const unique = [...new Set(letters)].sort();
    return { type: "MCQ", answer: unique, status: "multi_accepted", rawKey: raw };
  }

  if (/^[A-E]$/.test(raw)) {
    return { type: "MCQ", answer: raw, status: "resolved", rawKey: raw };
  }

  if (/^[-+]?\d+(?:\.\d+)?$/.test(raw)) {
    return { type: null, answer: null, status: "needs_review_numeric", rawKey: raw, numericKey: Number(raw) };
  }

  return { type: null, answer: null, status: "unparsed_key", rawKey: raw };
}

/* ------------------------------------------------------------ subject */

/**
 * Book category (h1.cat-name) -> canonical GateQA subject slug.
 * Raw GO topic tags stay available in `tags`, so no signal is lost.
 */
const CATEGORY_SUBJECT_MAP = [
  [/^1\b/, "algorithms"],
  [/^2\b/, "artificial-intelligence"],
  [/^3\b/, "coa"],
  [/^4\b/, "compiler"],
  [/^5\b/, "cn"],
  [/^6\b/, "data-mining"],
  [/^7\b/, "dbms"],
  [/^8\b/, "digital-logic"],
  [/^(9|10|11|12)\b/, "discrete-math"],
  [/^13\b/, "engg-math"],
  [/^14\b/, "engg-math"],
  [/^15\b/, "engg-math"],
  [/^1[678]\b/, "general-aptitude"],
  [/^19\b/, "big-data"],
  [/^20\b/, "cloud-computing"],
  [/^21\b/, "computer-graphics"],
  [/^22\b/, "computer-peripherals"],
  [/^23\b/, "digital-image-processing"],
  [/^24\b/, "digital-signal-processing"],
  [/^25\b/, "distributed-computing"],
  [/^26\b/, "geometry"],
  [/^27\b/, "digital-logic"],
  [/^28\b/, "software-engineering"],
  [/^29\b/, "java"],
  [/^30\b/, "numerical-methods"],
  [/^31\b/, "oop-programming"],
  [/^32\b/, "optimization"],
  [/^33\b/, "other"],
  [/^34\b/, "web-technologies"],
  [/^35\b/, "os"],
  [/^36\b/, "other"],
  [/^37\b/, "prog-ds"],
  [/^38\b/, "prog-ds"],
  [/^39\b/, "prog-c"],
  [/^40\b/, "toc"],
  [/^41\b/, "other"],
];

export function mapCategoryToSubject(category = "") {
  const text = cleanText(category);
  for (const [pattern, subject] of CATEGORY_SUBJECT_MAP) {
    if (pattern.test(text)) return subject;
  }
  return "other";
}

/**
 * Subject fallback for records that only exist in the PDF index (no book
 * category yet) — inferred from the GO topic tags.
 */
const TAG_SUBJECT_MAP = {
  algorithms: "algorithms",
  "artificial-intelligence": "artificial-intelligence",
  "co-and-architecture": "coa",
  "compiler-design": "compiler",
  "computer-networks": "cn",
  "data-mining": "data-mining",
  databases: "dbms",
  rdbms: "dbms",
  sql: "dbms",
  "digital-logic": "digital-logic",
  "discrete-mathematics": "discrete-math",
  "graph-theory": "discrete-math",
  "mathematical-logic": "discrete-math",
  "set-theory": "discrete-math",
  "engineering-mathematics": "engg-math",
  "computer-graphics": "computer-graphics",
  "digital-image-processing": "digital-image-processing",
  "digital-signal-processing": "digital-signal-processing",
  "distributed-computing": "distributed-computing",
  "distributed-system": "distributed-computing",
  "software-engineering": "software-engineering",
  "is&software-engineering": "software-engineering",
  "object-oriented-programming": "oop-programming",
  oops: "oop-programming",
  java: "java",
  optimization: "optimization",
  "operating-system": "os",
  unix: "os",
  linux: "os",
  "programming-in-c": "prog-c",
  "programming": "prog-ds",
  "data-structures": "prog-ds",
  "theory-of-computation": "toc",
  "web-technologies": "web-technologies",
  "computer-peripherals": "computer-peripherals",
  "big-data-systems": "big-data",
  "cloud-computing": "cloud-computing",
  "general-aptitude": "general-aptitude",
  "quantitative-aptitude": "general-aptitude",
  "verbal-aptitude": "general-aptitude",
  "analytical-aptitude": "general-aptitude",
  "logical-reasoning": "general-aptitude",
  "data-interpretation": "general-aptitude",
  "general-awareness": "general-aptitude",
  "communication": "general-aptitude",
  "passage-reading": "general-aptitude",
};

export function inferSubjectFromTags(tags = []) {
  for (const tag of tags) {
    const subject = TAG_SUBJECT_MAP[String(tag || "").toLowerCase()];
    if (subject) return subject;
  }
  return "other";
}

/**
 * Paper 1 (general teaching/research aptitude) vs Paper 2/3 (CS core).
 */
const PAPER1_TAGS = new Set([
  "teaching-aptitude",
  "research-aptitude",
  "passage-reading",
  "data-interpretation",
  "quantitative-aptitude",
  "verbal-aptitude",
  "analytical-aptitude",
  "logical-reasoning",
  "general-awareness",
  "communication",
  "people-and-environment",
  "higher-education",
  "ict",
  "general-aptitude",
]);

export function inferPaperTrack({ part = null, tags = [], title = "" } = {}) {
  if (part === 3) return "cs";
  const lowerTags = (Array.isArray(tags) ? tags : []).map((tag) => String(tag || "").toLowerCase());
  const hasCsTag = lowerTags.some((tag) =>
    ["algorithms", "databases", "computer-networks", "operating-system", "theory-of-computation", "data-structures", "digital-logic", "co-and-architecture", "compiler-design", "programming-in-c", "is&software-engineering", "software-engineering", "discrete-mathematics"].includes(tag)
  );
  const hasPaper1Tag = lowerTags.some((tag) => PAPER1_TAGS.has(tag));
  if (hasCsTag && !hasPaper1Tag) return "cs";
  if (hasPaper1Tag && !hasCsTag) return "general";
  if (part === 2) return "cs";
  if (part === 1) return hasCsTag ? "cs" : "general";
  if (/teaching|research|comprehension|communication|environment/i.test(title)) return "general";
  return hasCsTag ? "cs" : "other";
}

/**
 * Official UGC NET paper sizes, used by the completeness audit and manifest:
 * Paper 1 = 50, Paper 2 = 50 (pre-NTA, <=2017) / 100 (NTA, >=2018), Paper 3 = 75.
 */
export function expectedPaperSize(year, part) {
  if (!year || !part) return null;
  if (part === 3) return 75;
  if (part === 1) return 50;
  if (part === 2) return year >= 2018 ? 100 : 50;
  return null;
}
