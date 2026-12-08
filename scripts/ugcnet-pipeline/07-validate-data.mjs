#!/usr/bin/env node

/**
 * UGC NET CSE pipeline — stage 7: validate the packaged dataset.
 *
 * Gates (all must report 0):
 *   - duplicate question_uid / exam_uid
 *   - records missing required fields
 *   - MCQ records whose answer letter is not one of their options
 *   - leftover `[latex]`, `\(`, `\[` markers or remote blob <img> hotlinks
 *   - missing local image files under public/question-images/external/ugcnet
 *
 * Also writes a completeness audit (extracted vs. official paper sizes) to
 * artifacts/review/ugcnet-completeness-audit.json.
 *
 * Usage:
 *   node scripts/ugcnet-pipeline/07-validate-data.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { AUDIT_DIR, DATA_DIR, ROOT, expectedPaperSize, parseArgs, readJson, writeJson } from "./lib.mjs";

const DATASET_PATH = path.join(DATA_DIR, "ugcnet-all.json");
const IMAGE_DIR = path.join(ROOT, "public", "question-images", "external", "ugcnet");
const REPORT_PATH = path.join(ROOT, "artifacts", "review", "ugcnet-completeness-audit.json");

function main() {
  parseArgs(process.argv.slice(2), {});
  console.log("\nUGC NET CSE — stage 7: validate dataset\n");

  if (!fs.existsSync(DATASET_PATH)) {
    throw new Error("Missing data/ugcnet/ugcnet-all.json — run 05-build-dataset.mjs first.");
  }

  const dataset = readJson(DATASET_PATH, { questions: [] });
  const questions = dataset.questions || [];
  const errors = [];
  const warnings = [];

  const uidSeen = new Map();
  const examUidSeen = new Map();

  const remoteBlobRe = /https?:\/\/(?:[a-z0-9-]+\.)?gateoverflow\.in\/\?qa=blob/i;
  const localImageRe = /\/question-images\/external\/ugcnet\/([^"'\s>]+)/gi;

  for (const question of questions) {
    const uid = question.question_uid;
    if (!uid) {
      errors.push({ question_uid: uid, gate: "missing_question_uid" });
      continue;
    }
    if (!/^ugcnet:\d+$/.test(uid)) {
      errors.push({ question_uid: uid, gate: "invalid_ugcnet_uid_format" });
    }
    if (uidSeen.has(uid)) errors.push({ question_uid: uid, gate: "duplicate_question_uid", other: uidSeen.get(uid) });
    uidSeen.set(uid, question.title);

    if (question.exam_uid) {
      if (examUidSeen.has(question.exam_uid)) {
        errors.push({ question_uid: uid, gate: "duplicate_exam_uid", exam_uid: question.exam_uid, other: examUidSeen.get(question.exam_uid) });
      }
      examUidSeen.set(question.exam_uid, uid);
    }

    if (!question.question) continue; // pending live scrape — reported separately

    if (!question.title) errors.push({ question_uid: uid, gate: "missing_title" });
    if (!question.link) errors.push({ question_uid: uid, gate: "missing_link" });
    if (!question.detailShardKey) errors.push({ question_uid: uid, gate: "missing_shard" });
    if (!question.subject) errors.push({ question_uid: uid, gate: "missing_subject" });

    if (question.answer && question.type === "MCQ") {
      const labels = (question.options || []).map((option) => option.label);
      const accepted = Array.isArray(question.answer) ? question.answer : [question.answer];
      for (const letter of accepted) {
        if (labels.length && !labels.includes(letter)) {
          errors.push({ question_uid: uid, gate: "answer_outside_options", answer: letter, labels });
        }
      }
    }

    if (question.type === "MCQ" && question.answer && (question.options || []).length < 2) {
      warnings.push({ question_uid: uid, gate: "mcq_without_options" });
    }

    if (/\[latex\]|(?<!\\)\\\(|(?<!\\)\\\[/.test(question.question)) {
      errors.push({ question_uid: uid, gate: "latex_marker_leftover" });
    }
    if (remoteBlobRe.test(question.question)) {
      errors.push({ question_uid: uid, gate: "remote_blob_hotlink" });
    }

    for (const match of String(question.question).matchAll(localImageRe)) {
      const filePath = path.join(IMAGE_DIR, match[1]);
      if (!fs.existsSync(filePath)) {
        errors.push({ question_uid: uid, gate: "missing_local_image", file: match[1] });
      }
    }
  }

  /* ------------------------------------------------- completeness audit */

  const byPaper = new Map();
  for (const question of questions) {
    const key = question.detailShardKey || "unknown";
    if (!byPaper.has(key)) {
      byPaper.set(key, {
        shardKey: key,
        year: question.origin_year,
        month: question.origin_month,
        part: question.paper_part,
        extracted: 0,
        withHtml: 0,
        withAnswer: 0,
      });
    }
    const bucket = byPaper.get(key);
    bucket.extracted += 1;
    if (question.question) bucket.withHtml += 1;
    if (question.answer) bucket.withAnswer += 1;
  }

  const papers = [...byPaper.values()]
    .map((paper) => {
      const expected = expectedPaperSize(paper.year, paper.part);
      return {
        ...paper,
        expected,
        delta: expected == null ? null : paper.extracted - expected,
        status: expected == null ? "unknown_norm" : paper.extracted === expected ? "complete" : paper.extracted > expected ? "over" : "incomplete",
      };
    })
    .sort((a, b) => String(a.shardKey).localeCompare(String(b.shardKey)));

  writeJson(REPORT_PATH, {
    version: 1,
    generatedAt: new Date().toISOString(),
    totals: {
      records: questions.length,
      withHtml: questions.filter((question) => question.question).length,
      withAnswer: questions.filter((question) => question.answer).length,
      pendingLiveHtml: questions.filter((question) => !question.question).length,
    },
    completePapers: papers.filter((paper) => paper.status === "complete").length,
    incompletePapers: papers.filter((paper) => paper.status === "incomplete").length,
    overPapers: papers.filter((paper) => paper.status === "over").length,
    papers,
  });

  const fatal = errors.length;
  console.log(`  records                ${questions.length}`);
  console.log(`  schema/answer errors   ${fatal}`);
  console.log(`  warnings               ${warnings.length}`);
  console.log(`  papers complete        ${papers.filter((paper) => paper.status === "complete").length}/${papers.length}`);
  console.log(`  audit                  ${path.relative(ROOT, REPORT_PATH).replace(/\\/g, "/")}`);

  if (errors.length) {
    const byGate = {};
    for (const error of errors) byGate[error.gate] = (byGate[error.gate] || 0) + 1;
    console.log(`  error breakdown        ${Object.entries(byGate).map(([gate, count]) => `${gate}:${count}`).join("  ")}`);
    writeJson(path.join(AUDIT_DIR, "validation-errors.json"), {
      version: 1,
      generatedAt: new Date().toISOString(),
      count: errors.length,
      errors: errors.slice(0, 500),
      warnings: warnings.slice(0, 500),
    });
    console.log(`  details                ${path.relative(ROOT, path.join(AUDIT_DIR, "validation-errors.json")).replace(/\\/g, "/")}\n`);
    process.exitCode = 1;
  } else {
    fs.rmSync(path.join(AUDIT_DIR, "validation-errors.json"), { force: true });
    console.log("  ✔ 0 validation errors\n");
  }
}

try {
  main();
} catch (error) {
  console.error(`\nFatal: ${error.message}\n`);
  process.exit(1);
}
