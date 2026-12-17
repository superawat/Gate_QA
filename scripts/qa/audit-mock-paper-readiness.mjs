#!/usr/bin/env node

/**
 * Read-only UID-level audit of official-paper mock readiness across CSE/IT, DA, EC, EE, ME, CE.
 * Compares catalog entries, search-index records, detail shards, and answer registries.
 *
 * Usage:
 *   node scripts/qa/audit-mock-paper-readiness.mjs [--branch=cse|da|ec|ee|me|ce] [--paper=2023-s0] [--json]
 */

import fs from "node:fs";
import path from "node:path";
import { resolveQuestionType } from "../../src/utils/questionTypeResolution.js";
import { countStructuredEmbeddedOptions, extractEmbeddedOptions } from "../../src/utils/stripEmbeddedOptions.js";

const ROOT = process.cwd();
const PUBLIC_DIR = path.join(ROOT, "public");
const DETAIL_SHARDS_DIR = path.join(PUBLIC_DIR, "question-detail-shards");
const QUESTION_IMAGE_DIR = path.join(PUBLIC_DIR, "question-images");

const args = process.argv.slice(2);
const branchFilter = (args.find((a) => a.startsWith("--branch="))?.split("=")[1] || "").trim().toLowerCase();
const paperFilter = (args.find((a) => a.startsWith("--paper="))?.split("=")[1] || "").trim().toLowerCase();
const jsonOut = args.includes("--json");

const OBJECTIVE_TYPES = new Set(["MCQ", "MSQ", "NAT", "MULTI_NAT", "MULTI_BLANK_NAT"]);
const AUTO_AWARD_TYPES = new Set(["AMBIGUOUS", "MARKS_TO_ALL", "MTA", "SUBJECTIVE"]);
const REMOTE_BLOB_RE = /https:\/\/(?:[a-z0-9-]+\.)?gateoverflow\.in\/\?qa=blob(?:&amp;|&)qa_blobid=\d+/i;
const LOCAL_IMAGE_RE = /^\/?(?:Gate_QA\/)?question-images\/([^?#\s]+)/i;
const IMAGE_SRC_RE = /<img\b[^>]*\bsrc=(["'])(.*?)\1/gi;

function readJson(filePath, fallback = null) {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function stripHtml(value = "") {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
}

function normalizeLabel(value = "") {
  const m = String(value || "").trim().toUpperCase().match(/^([A-E])(?:[.)\]:\s]|$)/);
  return m ? m[1] : "";
}

function getOptions(question = {}) {
  const raw = Array.isArray(question?.normalizedOptions) && question.normalizedOptions.length > 0
    ? question.normalizedOptions
    : (Array.isArray(question?.options) ? question.options : []);
  if (raw.length > 0) {
    return raw.map((opt, idx) => {
      if (opt && typeof opt === "object") {
        return { label: normalizeLabel(opt.label) || String.fromCharCode(65 + idx), text: opt.html || opt.text || "" };
      }
      return { label: String.fromCharCode(65 + idx), text: String(opt || "") };
    });
  }
  return extractEmbeddedOptions(question?.question || "").map((opt, idx) => ({
    label: normalizeLabel(opt?.label) || String.fromCharCode(65 + idx),
    text: opt?.html || opt?.text || "",
  }));
}

function extractImages(question = {}) {
  const sources = [];
  const collect = (html = "") => {
    IMAGE_SRC_RE.lastIndex = 0;
    let m;
    while ((m = IMAGE_SRC_RE.exec(String(html || ""))) !== null) {
      if (m[2]) sources.push(m[2]);
    }
  };
  collect(question?.question || "");
  for (const opt of getOptions(question)) collect(opt.text);
  return sources;
}

function hasValidAnswer(answerRecord = null, type = "") {
  const t = String(type || "").trim().toUpperCase();
  if (!answerRecord || answerRecord.is_defective) return false;
  if (AUTO_AWARD_TYPES.has(t)) return true;
  if (t === "MCQ") {
    if (Array.isArray(answerRecord.answer)) return answerRecord.answer.some((v) => /^[A-E]$/i.test(String(v || "").trim()));
    return /^[A-E]$/i.test(String(answerRecord.answer || "").trim());
  }
  if (t === "MSQ") {
    const vals = Array.isArray(answerRecord.answer)
      ? answerRecord.answer
      : (typeof answerRecord.answer === "string" ? answerRecord.answer.split(/[\s,;|]+/) : []);
    return vals.length > 0 && vals.every((v) => /^[A-E]$/i.test(String(v || "").trim()));
  }
  if (t === "NAT") {
    if (Array.isArray(answerRecord.answer)) {
      return answerRecord.answer.length > 0 && answerRecord.answer.every((v) => {
        const s = String(v ?? "").trim();
        return s !== "" && Number.isFinite(Number(s));
      });
    }
    const s = String(answerRecord.answer ?? "").trim();
    return s !== "" && Number.isFinite(Number(s));
  }
  if (t === "MULTI_NAT" || t === "MULTI_BLANK_NAT") {
    return Array.isArray(answerRecord.answer)
      && answerRecord.answer.length > 0
      && answerRecord.answer.every((v) => String(v ?? "").trim() !== "" && Number.isFinite(Number(v)));
  }
  return false;
}

function validateRecord({ question = null, meta = null, answerRecord = null, checkLocalImageFiles = true }) {
  const issues = [];
  if (!question || typeof question !== "object") {
    return { valid: false, type: "", issues: ["missing_detail_record"] };
  }
  const options = getOptions(question);
  const answer = answerRecord?.answer ?? question?.answer_meta?.answer ?? question?.answerMeta?.answer;
  const typeRes = resolveQuestionType({
    candidates: [
      { source: "answer_record", type: answerRecord?.type },
      { source: "question_meta", type: meta?.type },
      { source: "answer_meta", type: question?.answer_meta?.type },
      { source: "answerMeta", type: question?.answerMeta?.type },
      { source: "question.type", type: question?.type },
    ],
    optionCount: options.length,
    conflictOptionCount: Math.max(
      Array.isArray(question?.options) ? question.options.length : 0,
      countStructuredEmbeddedOptions(question?.question || ""),
    ),
    answer,
  });
  const type = typeRes.type;
  issues.push(...typeRes.issues);

  const images = extractImages(question);
  const hasContent = stripHtml(question?.question || "") !== "" || images.length > 0;
  if (!hasContent) issues.push("missing_question_content");

  for (const src of images) {
    if (REMOTE_BLOB_RE.test(src)) {
      issues.push("remote_gateoverflow_image");
      break;
    }
    if (checkLocalImageFiles) {
      const m = src.match(LOCAL_IMAGE_RE);
      if (m && !fs.existsSync(path.join(QUESTION_IMAGE_DIR, m[1]))) {
        issues.push(`missing_local_image:${m[1]}`);
      }
    }
  }

  if (AUTO_AWARD_TYPES.has(type)) {
    return { valid: issues.length === 0, type, issues, autoAwarded: true };
  }

  if (OBJECTIVE_TYPES.has(type)) {
    if (!hasValidAnswer(answerRecord, type)) {
      issues.push("missing_or_invalid_answer");
    }
    if ((type === "MCQ" || type === "MSQ") && options.length === 0) {
      issues.push("missing_options");
    }
    if ((type === "MCQ" || type === "MSQ") && options.length > 0 && answerRecord?.answer != null) {
      const optionLabels = new Set(options.map((o) => o.label).filter(Boolean));
      const ansLabels = Array.isArray(answerRecord.answer)
        ? answerRecord.answer.map(normalizeLabel)
        : (type === "MSQ" ? String(answerRecord.answer).split(/[\s,;|]+/).map(normalizeLabel) : [normalizeLabel(answerRecord.answer)]);
      if (optionLabels.size > 0 && ansLabels.some((l) => l && !optionLabels.has(l))) {
        issues.push("answer_option_mismatch");
      }
    }
  }

  return { valid: issues.length === 0, type, issues, autoAwarded: false };
}

function loadShardMap(dir) {
  const map = new Map();
  if (!fs.existsSync(dir)) return map;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith(".json")) continue;
    const key = f.replace(/\.json$/, "");
    map.set(key, readJson(path.join(dir, f), {}));
  }
  return map;
}

const report = [];

// 1. CSE & IT
if (!branchFilter || branchFilter === "cse" || branchFilter === "it") {
  const cseCatalog = readJson(path.join(PUBLIC_DIR, "mock_catalog_v1.json"), { papers: [], byQuestionUid: {} });
  const cseIndex = readJson(path.join(PUBLIC_DIR, "question-search-index.json"), []);
  const cseAnswers = readJson(path.join(PUBLIC_DIR, "data/answers/answers_by_question_uid_v1.json"), {})?.records_by_question_uid || {};
  const indexByUid = new Map((Array.isArray(cseIndex) ? cseIndex : cseIndex.questions || []).map((q) => [q.question_uid, q]));
  const shardCache = new Map();

  for (const paper of cseCatalog.papers || []) {
    if (branchFilter && paper.track !== branchFilter && !(branchFilter === "cse" && paper.track === "cse")) continue;
    if (paperFilter && String(paper.yearSetKey || "").toLowerCase() !== paperFilter) continue;

    const paperMetas = Array.isArray(paper.orderedUids) && paper.orderedUids.length > 0
      ? paper.orderedUids.map((uid) => cseCatalog.byQuestionUid?.[uid]).filter(Boolean)
      : Object.values(cseCatalog.byQuestionUid || {}).filter(
          (m) => (m.yearSetKey === paper.yearSetKey || m.yearSetIdentity === paper.yearSetIdentity)
            && m.source !== "bank_pool"
        );
    const shardKey = paper.yearSetKey;
    if (!shardCache.has(shardKey)) {
      shardCache.set(shardKey, readJson(path.join(DETAIL_SHARDS_DIR, `${shardKey}.json`), null));
    }
    const shard = shardCache.get(shardKey);
    const shardRecords = shard?.recordsByQuestionUid || {};
    const uidIssues = [];
    let missingFromSearchIndex = 0;
    let missingFromShard = 0;
    let totalMarks = 0;

    for (const meta of paperMetas) {
      totalMarks += Number(meta.marks || 0);
      const uid = meta.questionUid;
      if (!indexByUid.has(uid)) missingFromSearchIndex += 1;
      const detail = shardRecords[uid] || null;
      if (!detail) missingFromShard += 1;
      const ans = cseAnswers[uid] || detail?.answer_meta || null;
      const check = validateRecord({ question: detail, meta, answerRecord: ans });
      if (!check.valid) {
        uidIssues.push({ uid, section: meta.section, orderIndex: meta.orderIndex, issues: check.issues });
      }
    }

    report.push({
      track: paper.track,
      yearSetKey: paper.yearSetKey,
      paperReady: Boolean(paper.paperReady),
      expectedCount: paper.requiredQuestionCount,
      loadedCount: paperMetas.length,
      gaCount: paper.gaCount,
      csCount: paper.csCount,
      totalMarks,
      missingFromSearchIndex,
      missingFromShard,
      issueCount: uidIssues.length,
      uidIssues,
    });
  }
}

// 2. DA
if (!branchFilter || branchFilter === "da") {
  const daCatalog = readJson(path.join(PUBLIC_DIR, "mock_catalog_da_v1.json"), { papers: [], byQuestionUid: {} });
  const daIndex = readJson(path.join(PUBLIC_DIR, "data/da/search-index.json"), { questions: [] });
  const daAnswers = readJson(path.join(PUBLIC_DIR, "data/da/answers-by-question-uid-v1.json"), {})?.records_by_question_uid || {};
  const daShards = loadShardMap(path.join(PUBLIC_DIR, "data/da/shards"));
  const indexByUid = new Map((daIndex.questions || []).map((q) => [q.question_uid, q]));

  for (const paper of daCatalog.papers || []) {
    if (paperFilter && String(paper.yearSetKey || "").toLowerCase() !== paperFilter) continue;
    const paperMetas = Object.values(daCatalog.byQuestionUid || {}).filter(
      (m) => m.yearSetKey === paper.yearSetKey || m.yearSetIdentity === paper.yearSetIdentity
    );
    const shard = daShards.get(String(paper.year))?.recordsByQuestionUid || {};
    const uidIssues = [];
    let missingFromSearchIndex = 0;
    let missingFromShard = 0;
    let totalMarks = 0;

    for (const meta of paperMetas) {
      totalMarks += Number(meta.marks || 0);
      const uid = meta.questionUid;
      if (!indexByUid.has(uid)) missingFromSearchIndex += 1;
      const detail = shard[uid] || null;
      if (!detail) missingFromShard += 1;
      const ans = daAnswers[uid] || detail?.answer_meta || null;
      const check = validateRecord({ question: detail, meta, answerRecord: ans });
      if (!check.valid) {
        uidIssues.push({ uid, section: meta.section, orderIndex: meta.orderIndex, issues: check.issues });
      }
    }

    report.push({
      track: "da",
      yearSetKey: paper.yearSetKey,
      paperReady: Boolean(paper.paperReady),
      expectedCount: paper.requiredQuestionCount,
      loadedCount: paperMetas.length,
      gaCount: paper.gaCount,
      csCount: paper.csCount,
      totalMarks,
      missingFromSearchIndex,
      missingFromShard,
      issueCount: uidIssues.length,
      uidIssues,
    });
  }
}

// 3. EC / EE / ME / CE
for (const branch of ["ec", "ee", "me", "ce"]) {
  if (branchFilter && branchFilter !== branch) continue;
  const idx = readJson(path.join(PUBLIC_DIR, `data/${branch}/search-index.json`), { questions: [], yearSets: [] });
  const byYs = new Map();
  for (const q of idx.questions || []) {
    const key = q.yearSetKey || `${branch}-${q.year}-s${q.set || 1}`;
    if (!byYs.has(key)) byYs.set(key, []);
    byYs.get(key).push(q);
  }

  for (const ys of idx.yearSets || []) {
    const ysKey = ys.key;
    if (paperFilter && String(ysKey || "").toLowerCase() !== paperFilter) continue;
    const qs = byYs.get(ysKey) || [];
    const shard = readJson(path.join(DETAIL_SHARDS_DIR, `${ysKey}.json`), null);
    const shardRecords = shard?.recordsByQuestionUid || {};
    const uidIssues = [];
    let missingFromShard = 0;
    let gaCount = 0;
    let csCount = 0;
    let totalMarks = 0;

    for (const q of qs) {
      if (q.subjectSlug === "ga" || q.subject === "General Aptitude") gaCount += 1;
      else csCount += 1;
      totalMarks += Number(q.marks || 0);
      const detail = shardRecords[q.question_uid] || null;
      if (!detail) missingFromShard += 1;
      const ans = detail?.answer_meta || detail?.answerMeta || null;
      const check = validateRecord({
        question: detail,
        meta: { type: q.type, marks: q.marks },
        answerRecord: ans,
      });
      if (!check.valid) {
        uidIssues.push({ uid: q.question_uid, section: q.subjectSlug === "ga" ? "GA" : "CS", orderIndex: q.question_number || null, issues: check.issues });
      }
    }

    report.push({
      track: branch,
      yearSetKey: ysKey,
      paperReady: qs.length > 0,
      expectedCount: qs.length,
      loadedCount: qs.length,
      gaCount,
      csCount,
      totalMarks,
      missingFromSearchIndex: 0,
      missingFromShard,
      issueCount: uidIssues.length,
      uidIssues,
    });
  }
}

if (jsonOut) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

const withIssues = report.filter((r) => r.issueCount > 0 || r.missingFromSearchIndex > 0 || r.missingFromShard > 0 || !r.paperReady);
console.log(`Audited ${report.length} papers across ${new Set(report.map((r) => r.track)).size} track(s).`);
console.log(`Clean papers: ${report.length - withIssues.length}, Papers with findings: ${withIssues.length}`);
for (const r of withIssues) {
  console.log(
    `- [${r.track.toUpperCase()}] ${r.yearSetKey} | ready=${r.paperReady} | ${r.gaCount}GA+${r.csCount}CS=${r.loadedCount} (marks=${r.totalMarks}) | missingIndex=${r.missingFromSearchIndex} missingShard=${r.missingFromShard} issues=${r.issueCount}`
  );
  for (const u of r.uidIssues.slice(0, 10)) {
    console.log(`    • ${u.section} Q${u.orderIndex ?? "?"} (${u.uid}): ${u.issues.join(", ")}`);
  }
  if (r.uidIssues.length > 10) {
    console.log(`    • ...and ${r.uidIssues.length - 10} more`);
  }
}
