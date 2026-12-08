#!/usr/bin/env node

/**
 * UGC NET CSE pipeline — stage 2: parse the lossless HTML book
 * (`book_filter6.html` from the GO-PDFs `ugcnet` release).
 *
 * The book contains, for every question:
 *   - the canonical GateOverflow link (`https://gateoverflow.in/<id>/<slug>`)
 *   - full MathJax question HTML (`$...$`, `$$...$$`, `<ol>` options, `<img>` diagrams)
 *   - the GO topic tags and the book category / subtopic headings
 *   - the answer-key cell (`#akt-<id>` -> `A|B|C|D|X|Q-Q|A;C|...`)
 *
 * Output: audit/ugcnet/tier1-book-html.json
 *
 * Usage:
 *   node scripts/ugcnet-pipeline/02-parse-book-html.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { JSDOM } from "jsdom";
import {
  AUDIT_DIR,
  SOURCES_DIR,
  canonicalizeOptionLists,
  cleanText,
  ensureDir,
  normalizeLatex,
  parseArgs,
  readJson,
  writeJson,
} from "./lib.mjs";

const INPUT_PATH = path.join(SOURCES_DIR, "book_filter6.html");
const OUTPUT_PATH = path.join(AUDIT_DIR, "tier1-book-html.json");

function readAnswerKeys(document) {
  const keys = new Map();
  for (const cell of document.querySelectorAll("td.akt-id")) {
    const goId = (cell.getAttribute("id") || "").replace("akt-", "").trim();
    if (!goId) continue;
    const keyCell = cell.nextElementSibling;
    const anchor = keyCell?.querySelector("a");
    const key = cleanText(keyCell?.textContent || "");
    if (!key) continue;
    keys.set(goId, {
      rawKey: key,
      keySourceLink: anchor?.getAttribute("href") || null,
    });
  }
  return keys;
}

function parseQuestionElement(element, context, answerKeys) {
  const titleAnchor = element.querySelector(".question-title a[id^='question']") || element.querySelector(".question-title a");
  if (!titleAnchor) return null;

  const goId = (titleAnchor.getAttribute("id") || "").replace("question", "").trim();
  if (!goId) return null;

  const numberSpan = element.querySelector(".question-title .number");
  const sectionRef = cleanText(numberSpan?.textContent || "") || null;

  const title = cleanText(
    (titleAnchor.textContent || "").replace(numberSpan?.textContent || "", "")
  );

  const questionTextNode = element.querySelector(".question-text");
  const rawQuestionHtml = questionTextNode ? questionTextNode.innerHTML : "";
  const questionHtml = canonicalizeOptionLists(normalizeLatex(rawQuestionHtml))
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .trim();

  const tags = [...element.querySelectorAll("a.qa-tag-link")]
    .map((node) => cleanText(node.textContent || ""))
    .filter(Boolean);

  const keyRecord = answerKeys.get(goId) || null;

  return {
    go_id: goId,
    link: titleAnchor.getAttribute("href") || `https://gateoverflow.in/${goId}`,
    title,
    section_ref: sectionRef,
    book_category: context.category,
    book_subtopic: context.subtopic,
    tags,
    question_html: questionHtml,
    raw_key: keyRecord?.rawKey ?? null,
    raw_key_link: keyRecord?.keySourceLink ?? null,
    source: "book_html",
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2), {});
  console.log("\nUGC NET CSE — stage 2: parse book_filter6.html\n");

  if (!fs.existsSync(INPUT_PATH)) {
    throw new Error(`Missing ${path.relative(process.cwd(), INPUT_PATH)} — run 01-fetch-sources.mjs first.`);
  }

  const html = fs.readFileSync(INPUT_PATH, "utf8");
  const dom = new JSDOM(html);
  const document = dom.window.document;

  const answerKeys = readAnswerKeys(document);
  const nodes = document.querySelectorAll("h1.cat-name, h2.top-title, div.question");

  const context = { category: null, subtopic: null };
  const records = [];
  const seen = new Set();
  let duplicates = 0;
  let emptyStems = 0;

  for (const node of nodes) {
    if (node.matches?.("h1.cat-name")) {
      context.category = cleanText(node.textContent || "").replace(/\s*\(\d+\)\s*$/, "");
      context.subtopic = null;
      continue;
    }
    if (node.matches?.("h2.top-title")) {
      context.subtopic = cleanText(node.textContent || "").replace(/\s*\(\d+\)\s*$/, "");
      continue;
    }

    const record = parseQuestionElement(node, context, answerKeys);
    if (!record) continue;

    if (seen.has(record.go_id)) {
      duplicates += 1;
      continue;
    }
    seen.add(record.go_id);
    if (!record.question_html) emptyStems += 1;
    records.push(record);
  }

  const keyDistribution = {};
  for (const record of records) {
    const key = record.raw_key ?? "<none>";
    keyDistribution[key] = (keyDistribution[key] || 0) + 1;
  }

  const orderedKeys = Object.entries(keyDistribution).sort((a, b) => b[1] - a[1]);

  ensureDir(AUDIT_DIR);
  writeJson(OUTPUT_PATH, {
    version: 1,
    generatedAt: new Date().toISOString(),
    source: path.relative(process.cwd(), INPUT_PATH).replace(/\\/g, "/"),
    sourceBytes: Buffer.byteLength(html, "utf8"),
    count: records.length,
    duplicatesSkipped: duplicates,
    emptyStems,
    answerKeyCells: answerKeys.size,
    keyDistribution: Object.fromEntries(orderedKeys),
    questions: records,
  });

  console.log(`  questions parsed   ${records.length}`);
  console.log(`  answer-key cells   ${answerKeys.size}`);
  console.log(`  duplicate go ids   ${duplicates}`);
  console.log(`  empty stems        ${emptyStems}`);
  console.log("  key distribution   " + orderedKeys.slice(0, 8).map(([k, n]) => `${k}:${n}`).join("  "));
  console.log(`  output             ${path.relative(process.cwd(), OUTPUT_PATH)}\n`);

  if (args.stats) {
    const byCategory = {};
    for (const record of records) {
      byCategory[record.book_category || "unknown"] = (byCategory[record.book_category || "unknown"] || 0) + 1;
    }
    console.log(byCategory);
  }
}

try {
  main();
} catch (error) {
  console.error(`\nFatal: ${error.message}\n`);
  process.exit(1);
}
