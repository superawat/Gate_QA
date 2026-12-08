#!/usr/bin/env node
/**
 * Stage 8 — Publish slim, validated runtime artifacts to `public/data/ugcnet/`.
 *
 * Outputs:
 *   - public/data/ugcnet/manifest.json
 *   - public/data/ugcnet/search-index.json   (slim metadata only; no full HTML/options)
 *   - public/data/ugcnet/answers-ugcnet.json (resolved/MTA keys only; null answers omitted)
 *   - public/data/ugcnet/papers/<shard>.json (lazy detail shards with consolidated subject)
 *
 * Excludes any `pending_live_html` (empty stem) and `non_question_post` records.
 */

import fs from "node:fs";
import path from "node:path";
import { ROOT, ensureDir, readJson, writeJson } from "./lib.mjs";

const DATA_DIR = path.join(ROOT, "data", "ugcnet");
const PUBLIC_UGCNET_DIR = path.join(ROOT, "public", "data", "ugcnet");
const PUBLIC_PAPERS_DIR = path.join(PUBLIC_UGCNET_DIR, "papers");

const SUBJECT_CONSOLIDATION = new Map([
  ["algorithms", "algorithms"],
  ["prog-ds", "prog-ds"],
  ["prog-c", "prog-c"],
  ["oop-programming", "oop-programming"],
  ["java", "oop-programming"],
  ["toc", "toc"],
  ["compiler", "compiler"],
  ["coa", "coa"],
  ["computer-peripherals", "coa"],
  ["digital-logic", "digital-logic"],
  ["discrete-math", "discrete-math"],
  ["optimization", "discrete-math"],
  ["geometry", "discrete-math"],
  ["engg-math", "engg-math"],
  ["numerical-methods", "engg-math"],
  ["dbms", "dbms"],
  ["data-mining", "dbms"],
  ["big-data", "dbms"],
  ["os", "os"],
  ["distributed-computing", "os"],
  ["cn", "cn"],
  ["software-engineering", "software-engineering"],
  ["artificial-intelligence", "artificial-intelligence"],
  ["computer-graphics", "computer-graphics"],
  ["digital-image-processing", "computer-graphics"],
  ["digital-signal-processing", "computer-graphics"],
  ["web-technologies", "web-technologies"],
  ["cloud-computing", "web-technologies"],
  ["other", "other"],
]);

function consolidateSubject(record) {
  if (String(record.paper_track || "").toLowerCase() === "general") {
    return "paper-1";
  }
  const raw = String(record.subject || "other").trim().toLowerCase();
  return SUBJECT_CONSOLIDATION.get(raw) || "other";
}

function stripHtmlToPreview(html = "", maxLen = 220) {
  const text = String(html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1).trimEnd()}…`;
}

function buildSearchText(record, preview, subject) {
  const parts = [
    record.title,
    record.question_uid,
    record.exam_uid,
    subject,
    record.subtopic,
    ...(Array.isArray(record.tags) ? record.tags : []),
    preview,
  ];
  return parts
    .filter(Boolean)
    .map((p) => String(p).toLowerCase())
    .join(" ");
}

function main() {
  const allData = readJson(path.join(DATA_DIR, "ugcnet-all.json"));
  if (!allData || !Array.isArray(allData.questions)) {
    throw new Error("data/ugcnet/ugcnet-all.json not found. Run npm run ugcnet:build first.");
  }

  ensureDir(PUBLIC_UGCNET_DIR);
  if (fs.existsSync(PUBLIC_PAPERS_DIR)) {
    fs.rmSync(PUBLIC_PAPERS_DIR, { recursive: true, force: true });
  }
  ensureDir(PUBLIC_PAPERS_DIR);

  const rawQuestions = allData.questions;
  const readyQuestions = rawQuestions.filter((record) => {
    if (!record || !record.question || !String(record.question).trim()) return false;
    if (record.status === "non_question_post" || record.answer_status === "non_question_post") return false;
    return true;
  });

  const excludedEmptyHtml = rawQuestions.length - readyQuestions.length;
  const searchIndex = [];
  const answersByUid = {};
  const shardGroups = new Map();
  const subjectCounts = {};

  for (const record of readyQuestions) {
    const subject = consolidateSubject(record);
    subjectCounts[subject] = (subjectCounts[subject] || 0) + 1;

    const preview = stripHtmlToPreview(record.question, 220);
    const scorable = Boolean(record.answer) && record.answer_status !== "needs_stem_repair";
    const shardKey = record.detailShardKey || `${record.origin_session || "unknown"}-p${record.paper_part ?? 0}`;
    const hasImages = Boolean(record.has_images || /<img\b/i.test(record.question || ""));

    searchIndex.push({
      question_uid: record.question_uid,
      exam_uid: record.exam_uid,
      title: record.title,
      link: record.link,
      gateoverflow_id: record.gateoverflow_id,
      exam: "UGCNET",
      branch: "CSE",
      paper_scope: "external_exam",
      origin_year: record.origin_year ?? null,
      origin_month: record.origin_month || null,
      origin_session: record.origin_session || null,
      paper_part: record.paper_part ?? null,
      paper_track: record.paper_track || "cs",
      question_number: record.question_number ?? null,
      type: scorable ? record.type : null,
      answer_status: record.answer_status || "pending_official_key",
      scorable,
      marks: record.marks ?? 2,
      negativeMarks: record.negativeMarks ?? 0,
      subject,
      subtopic: record.subtopic || null,
      tags: Array.isArray(record.tags) ? record.tags : [],
      preview,
      searchText: buildSearchText(record, preview, subject),
      detailShardKey: shardKey,
      has_images: hasImages,
    });

    if (scorable) {
      answersByUid[record.question_uid] = {
        question_uid: record.question_uid,
        exam_uid: record.exam_uid,
        type: record.type,
        answer: record.answer,
        status: record.answer_status || "resolved",
        source: record.answer_source || "official_answer_patch",
        marks: record.marks ?? 2,
        negativeMarks: record.negativeMarks ?? 0,
        link: record.link,
      };
    }

    if (!shardGroups.has(shardKey)) shardGroups.set(shardKey, []);
    shardGroups.get(shardKey).push({
      question_uid: record.question_uid,
      exam_uid: record.exam_uid,
      title: record.title,
      link: record.link,
      gateoverflow_id: record.gateoverflow_id,
      exam: "UGCNET",
      branch: "CSE",
      paper_scope: "external_exam",
      origin_year: record.origin_year ?? null,
      origin_month: record.origin_month || null,
      origin_session: record.origin_session || null,
      paper_part: record.paper_part ?? null,
      paper_track: record.paper_track || "cs",
      question_number: record.question_number ?? null,
      question: record.question,
      type: scorable ? record.type : null,
      options: Array.isArray(record.options) ? record.options : [],
      answer_status: record.answer_status || "pending_official_key",
      scorable,
      marks: record.marks ?? 2,
      negativeMarks: record.negativeMarks ?? 0,
      subject,
      subtopic: record.subtopic || null,
      tags: Array.isArray(record.tags) ? record.tags : [],
      detailShardKey: shardKey,
      has_images: hasImages,
    });
  }

  const generatedAt = new Date().toISOString();
  const paperManifest = [];
  for (const [shardKey, questions] of Array.from(shardGroups.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
    const first = questions[0] || {};
    writeJson(path.join(PUBLIC_PAPERS_DIR, `${shardKey}.json`), {
      version: 1,
      generatedAt,
      shardKey,
      count: questions.length,
      questions,
    });
    paperManifest.push({
      shardKey,
      origin_year: first.origin_year ?? null,
      origin_month: first.origin_month || null,
      origin_session: first.origin_session || null,
      paper_part: first.paper_part ?? null,
      paper_track: first.paper_track || "cs",
      count: questions.length,
      scorableCount: questions.filter((q) => q.scorable).length,
      csCount: questions.filter((q) => q.paper_track !== "general").length,
      generalCount: questions.filter((q) => q.paper_track === "general").length,
    });
  }

  const csQuestionsCount = searchIndex.filter((q) => q.paper_track !== "general").length;
  const generalQuestionsCount = searchIndex.filter((q) => q.paper_track === "general").length;

  writeJson(path.join(PUBLIC_UGCNET_DIR, "search-index.json"), {
    version: 1,
    exam: "UGCNET",
    generatedAt,
    count: searchIndex.length,
    questions: searchIndex,
  });

  writeJson(path.join(PUBLIC_UGCNET_DIR, "answers-ugcnet.json"), {
    exam: "UGCNET",
    version: 1,
    generatedAt,
    totalPublishedQuestions: searchIndex.length,
    resolved: Object.keys(answersByUid).length,
    records_by_question_uid: answersByUid,
  });

  writeJson(path.join(PUBLIC_UGCNET_DIR, "manifest.json"), {
    version: 1,
    exam: "UGCNET",
    generatedAt,
    totalQuestions: searchIndex.length,
    csQuestions: csQuestionsCount,
    generalQuestions: generalQuestionsCount,
    scorableQuestions: Object.keys(answersByUid).length,
    excludedEmptyOrNonQuestion: excludedEmptyHtml,
    paperCount: paperManifest.length,
    subjectCounts,
    papers: paperManifest,
  });

  console.log(`\nUGC NET CSE — stage 8: publish public artifacts\n`);
  console.log(`  published questions    ${searchIndex.length} (CS: ${csQuestionsCount}, Paper 1: ${generalQuestionsCount})`);
  console.log(`  excluded empty/post    ${excludedEmptyHtml}`);
  console.log(`  scorable answers       ${Object.keys(answersByUid).length}`);
  console.log(`  paper shards           ${paperManifest.length}`);
  console.log(`  output: public/data/ugcnet/\n`);
}

main();

