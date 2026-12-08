#!/usr/bin/env node

/**
 * UGC NET CSE pipeline — stage 5b: extract community-backed answer candidates
 * and detect disagreements from GateOverflow `live-scraped-questions.json`.
 *
 * Outputs:
 *   audit/ugcnet/community-answer-candidates.json
 *   audit/ugcnet/community-answer-conflicts.json
 *
 * Usage:
 *   node scripts/ugcnet-pipeline/05b-extract-community-answers.mjs
 */

import path from "node:path";
import { AUDIT_DIR, DATA_DIR, cleanText, extractOptions, liveQuestionBody, normalizeAnswer, normalizeLatex, parseArgs, readJson, writeJson } from "./lib.mjs";

const LIVE_PATH = path.join(AUDIT_DIR, "live-scraped-questions.json");
const BOOK_PATH = path.join(AUDIT_DIR, "tier1-book-html.json");
const DATASET_PATH = path.join(DATA_DIR, "ugcnet-all.json");
const OUT_CANDIDATES = path.join(AUDIT_DIR, "community-answer-candidates.json");
const OUT_CONFLICTS = path.join(AUDIT_DIR, "community-answer-conflicts.json");

function normalizeComparable(value = "") {
  return cleanText(value)
    .toLowerCase()
    .replace(/['"`]/g, "")
    .replace(/&/g, " and ")
    .replace(/\boption\b/g, " ")
    .replace(/[()[\]{}$]/g, " ")
    .replace(/[^a-z0-9.+-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function compactComparable(value = "") {
  return normalizeComparable(value).replace(/[^a-z0-9.+-]+/g, "");
}

function extractCandidateToken(answerText = "") {
  const cleaned = cleanText(answerText);
  if (!cleaned) return null;

  const patterns = [
    /\\boxed\{\s*\(?\s*([A-E](?:\s*[,;/]\s*[A-E])*)\s*\)?\s*\}/i,
    /\bcorrect\s*(?:answer|option)\s*(?:is|:|=)?\s*\$?\(?\s*([A-E](?:\s*[,;/]\s*[A-E])*)\s*\)?\$?/i,
    /\b(?:ans|answer)\s*(?:is|:|=)\s*\$?\(?\s*([A-E](?:\s*[,;/]\s*[A-E])*)\s*\)?\$?/i,
    /\b(?:option|choice)\s*\(?\s*([A-E])\s*\)?\s*(?:is\s+correct|is\s+right|is\s+the\s+correct|is\s+true)?\b/i,
    /\(([A-E])\)\s*is\s+(?:the\s+)?(?:correct|right|true)\b/i,
  ];

  for (const pattern of patterns) {
    const match = cleaned.match(pattern);
    if (!match) continue;
    const norm = normalizeAnswer(match[1]);
    if (norm.answer) {
      return {
        answer: norm.answer,
        type: norm.type,
        status: norm.status,
        method: "pattern",
        rawMatch: cleanText(match[0]),
      };
    }
  }
  return null;
}

function tryOptionTextMatch(answerText = "", options = []) {
  if (!options.length || !answerText) return null;
  const normalizedAnswer = normalizeComparable(answerText);
  const compactAnswer = compactComparable(answerText);
  const scored = [];

  for (const option of options) {
    const optText = option.text || "";
    const normalizedOption = normalizeComparable(optText);
    const compactOption = compactComparable(optText);
    if (!normalizedOption || !compactOption) continue;

    let score = 0;
    if (compactAnswer.includes(compactOption) && compactOption.length >= 4) {
      score = Math.max(score, compactOption.length + 30);
    }
    if (normalizedAnswer.includes(normalizedOption) && normalizedOption.length >= 6) {
      score = Math.max(score, normalizedOption.length + 20);
    }
    if (score > 0) scored.push({ label: option.label, score });
  }

  if (!scored.length) return null;
  scored.sort((a, b) => b.score - a.score);
  const [best, second] = scored;
  if (second && best.score === second.score) return null;
  if (best.score < 24) return null;

  return {
    answer: best.label,
    type: "MCQ",
    status: "resolved",
    method: "option_text_match",
    score: best.score,
  };
}

function sameAnswer(a, b) {
  const normA = Array.isArray(a) ? [...a].sort().join(";") : String(a || "").toUpperCase();
  const normB = Array.isArray(b) ? [...b].sort().join(";") : String(b || "").toUpperCase();
  return normA && normA === normB;
}

function main() {
  parseArgs(process.argv.slice(2), {});
  console.log("\nUGC NET CSE — stage 5b: extract community answer candidates\n");

  const live = readJson(LIVE_PATH, { records: {} });
  const dataset = readJson(DATASET_PATH, { questions: [] });
  const book = readJson(BOOK_PATH, { questions: [] });

  const existingByUid = new Map();
  for (const q of dataset.questions || []) existingByUid.set(q.question_uid, q);
  const bookById = new Map();
  for (const q of book.questions || []) bookById.set(String(q.go_id), q);

  const candidates = {};
  const conflicts = [];
  let analyzed = 0;
  let withAnswersArray = 0;

  for (const [goId, liveRec] of Object.entries(live.records || {})) {
    analyzed += 1;
    const answers = Array.isArray(liveRec.answers) ? liveRec.answers : [];
    if (!answers.length) continue;
    withAnswersArray += 1;

    const uid = `go:${goId}`;
    const existing = existingByUid.get(uid);
    const bookRec = bookById.get(String(goId));

    let options = existing?.options || [];
    if (!options.length) {
      const html = liveRec.question_html ? liveQuestionBody(liveRec.question_html) : bookRec?.question_html || "";
      if (html) options = extractOptions(normalizeLatex(html));
    }

    const sortedAnswers = [...answers].sort((a, b) => {
      if (Boolean(b.selected) !== Boolean(a.selected)) return b.selected ? 1 : -1;
      return (Number(b.votes) || 0) - (Number(a.votes) || 0);
    });

    const parsed = [];
    for (const entry of sortedAnswers) {
      const text = cleanText(entry.text || entry.html || "");
      if (!text) continue;
      const hit = extractCandidateToken(text) || tryOptionTextMatch(text, options);
      if (hit) parsed.push({ ...hit, selected: Boolean(entry.selected), votes: Number(entry.votes) || 0 });
    }
    if (!parsed.length) continue;

    const top = parsed[0];
    const widgetNorm = normalizeAnswer(liveRec.widget_answer);
    if (widgetNorm.answer && !sameAnswer(widgetNorm.answer, top.answer)) {
      conflicts.push({
        question_uid: uid,
        title: liveRec.title || existing?.title || "",
        widget_answer: widgetNorm.answer,
        community_answer: top.answer,
        method: top.method,
        votes: top.votes,
        selected: top.selected,
      });
    }

    const distinctCommunity = [...new Set(parsed.map((p) => (Array.isArray(p.answer) ? p.answer.join(";") : p.answer)))];
    const confident = top.selected || top.votes >= 1 || distinctCommunity.length === 1;
    if (!existing?.answer && confident && top.status === "resolved") {
      candidates[uid] = {
        question_uid: uid,
        answer: top.answer,
        type: top.type,
        status: "resolved",
        method: top.method,
        selected: top.selected,
        votes: top.votes,
      };
    }
  }

  writeJson(OUT_CANDIDATES, {
    version: 1,
    generatedAt: new Date().toISOString(),
    recordsAnalyzed: analyzed,
    withAnswersArray,
    candidateCount: Object.keys(candidates).length,
    candidates,
  });

  writeJson(OUT_CONFLICTS, {
    version: 1,
    generatedAt: new Date().toISOString(),
    conflictCount: conflicts.length,
    conflicts,
  });

  console.log(`  live records analyzed  ${analyzed}`);
  console.log(`  with answers[] posts   ${withAnswersArray}`);
  console.log(`  candidates extracted   ${Object.keys(candidates).length}  -> ${path.relative(process.cwd(), OUT_CANDIDATES).replace(/\\/g, "/")}`);
  console.log(`  widget conflicts       ${conflicts.length}  -> ${path.relative(process.cwd(), OUT_CONFLICTS).replace(/\\/g, "/")}\n`);
}

main();

