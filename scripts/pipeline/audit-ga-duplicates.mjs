#!/usr/bin/env node

/**
 * scripts/pipeline/audit-ga-duplicates.mjs
 * ----------------------------------------
 * Phase 0 Read-Only Audit for Unified All-Branch GATE General Aptitude (GA).
 *
 * Reads all 6 GATE search indexes, detail shards, and answer stores (strictly
 * excluding Special Aptitude APT-* rows), extracts embedded options for CSE/DA
 * HTML records, discovers duplicate candidates keyed on year + normalized full
 * stem, validates structured options/images/type/marks/answers, and emits:
 *   - audit/ga-duplicate-audit.json
 *   - audit/ga-duplicate-conflicts.json
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  extractEmbeddedOptions,
  stripEmbeddedOptions,
} from "../../src/utils/stripEmbeddedOptions.js";
import {
  isAptitudeQuestion,
  isBranchGaQuestion,
} from "../../src/utils/examTrack.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");

export const GA_TRACKS = ["cse", "da", "ec", "ee", "me", "ce"];
export const SHORT_STEM_THRESHOLD = 40;

export const INDEX_PATHS = {
  cse: "public/question-search-index.json",
  da: "public/data/da/search-index.json",
  ec: "public/data/ec/search-index.json",
  ee: "public/data/ee/search-index.json",
  me: "public/data/me/search-index.json",
  ce: "public/data/ce/search-index.json",
};

export const ANSWERS_MAIN_PATH = "public/data/answers/answers_by_question_uid_v1.json";
export const ANSWERS_DA_PATH = "public/data/da/answers-by-question-uid-v1.json";

const DEFAULT_AUDIT_OUT = "audit/ga-duplicate-audit.json";
const DEFAULT_CONFLICTS_OUT = "audit/ga-duplicate-conflicts.json";
const DEFAULT_EQUIVALENCE_OUT = "data/ga/verified-equivalence.json";

export const QUARANTINED_GROUPS = [
  {
    id: "quarantine:2015:underlined-word",
    year: 2015,
    uids: ["go:8029", "me:2015:ga:q3-s3", "ce:2015:ga:q2-s2"],
    reason: "distinct_word_usage_questions_sharing_instruction_stem",
  },
  {
    id: "quarantine:2015:exports-imports-nat-vs-mcq",
    year: 2015,
    uids: ["go:8389", "ce:2015:ga:q8"],
    reason: "distinct_interaction_type_nat_vs_mcq_keep_separate",
  },
  {
    id: "quarantine:2021:transparent-sheet-diagrams",
    year: 2021,
    uids: ["go:357548", "ee:2021:ga:q2"],
    reason: "distinct_folding_diagrams_visually_verified",
  },
  {
    id: "quarantine:2021:analogy-surgery-vs-nostalgia",
    year: 2021,
    uids: ["go:357472", "ec:2021:ga:q4"],
    reason: "distinct_analogy_pairs_surgery_vs_nostalgia",
  },
  {
    id: "quarantine:2023:counting-rectangles-vs-triangles",
    year: 2023,
    uids: ["go:411855", "ee:2023:ga:q5", "ec:2023:ga:q5", "go:411835"],
    reason: "distinct_counting_targets_rectangles_vs_triangles",
  },
  {
    id: "quarantine:2023:shadow-cylinder-vs-pyramid",
    year: 2023,
    uids: ["go:411865", "me:2023:ga:q10"],
    reason: "distinct_solids_cylinder_vs_pyramid",
  },
  {
    id: "quarantine:2013:word-nadir-vs-primeval",
    year: 2013,
    uids: ["go:1559", "ce:2013:ga:q3"],
    reason: "distinct_words_nadir_vs_primeval",
  },
];

// Explicit splits for groups where shared generic text spans 2 distinct sub-groups
export const EXPLICIT_SPLIT_GROUPS = [
  {
    groupKey: "ga:eq:2023:f0965e48:even",
    year: 2023,
    uids: ["ec:2023:ga:q7", "go:411851"],
    canonicalUid: "ec:2023:ga:q7",
    verification: "visual_graph_even_function_verified",
  },
  {
    groupKey: "ga:eq:2023:f0965e48:odd",
    year: 2023,
    uids: ["ee:2023:ga:q7", "go:411832"],
    canonicalUid: "ee:2023:ga:q7",
    verification: "visual_graph_odd_function_verified",
  },
];

// Manually audited equivalent cross-track pairs that differ slightly in punctuation/LaTeX/OCR formatting
export const CURATED_EQUIVALENT_PAIRS = [
  ["go:2166", "me:2011:ga:q3", "ce:2011:ga:q1"],
  ["go:2170", "me:2011:ga:q1", "ce:2011:ga:q3"],
  ["go:2174", "me:2011:ga:q10", "ce:2011:ga:q9"],
  ["go:2175", "me:2011:ga:q6", "ce:2011:ga:q8"],
  ["go:2193", "me:2012:ga:q2", "ce:2012:ga:q2"],
  ["go:2200", "me:2012:ga:q1", "ce:2012:ga:q3"],
  ["go:2209", "me:2012:ga:q7", "ce:2012:ga:q7"],
  ["go:2211", "me:2012:ga:q9", "ce:2012:ga:q10"],
  ["go:2213", "me:2012:ga:q6", "ce:2012:ga:q8"],
  ["go:1567", "me:2013:ga:q10"],
  ["go:8300", "ce:2015:ga:q3"],
  ["go:8301", "ce:2015:ga:q1"],
  ["go:8302", "ce:2015:ga:q2"],
  ["go:8306", "ce:2015:ga:q6"],
  ["go:8308", "ce:2015:ga:q10"],
  ["go:8385", "ce:2015:ga:q9"],
  ["go:39616", "ce:2016:ga:q6"],
  ["go:359520", "me:2020:ga:q9"],
  ["go:359873", "ce:2021:ga:q9"],
  ["go:359909", "ce:2021:ga:q1-s2"],
  ["go:359797", "ec:2021:ga:q5"],
  ["go:359741", "ee:2021:ga:q8"],
  ["go:359488", "me:2021:ga:q1"],
  ["go:359486", "me:2021:ga:q2"],
  ["go:359509", "me:2021:ga:q2-s2"],
  ["go:359497", "me:2021:ga:q7-s2"],
  ["go:359494", "me:2021:ga:q8-s2"],
  ["go:411731", "ce:2022:ga:q7"],
  ["go:411761", "ce:2022:ga:q2-s2"],
  ["go:411759", "ce:2022:ga:q3-s2"],
  ["go:411745", "ce:2022:ga:q10-s2"],
  ["go:411700", "ec:2022:ga:q2"],
  ["go:411696", "ec:2022:ga:q4"],
  ["go:411667", "ee:2022:ga:q8"],
  ["go:411781", "me:2022:ga:q2"],
  ["go:411803", "me:2022:ga:q2-s2"],
  ["go:411789", "me:2022:ga:q8-s2"],
  ["go:411897", "ce:2023:ga:q8"],
  ["go:411918", "ce:2023:ga:q4-s2"],
  ["go:411915", "ce:2023:ga:q6-s2"],
  ["go:411857", "ec:2023:ga:q4"],
  ["go:411847", "ec:2023:ga:q9"],
  ["go:411846", "ec:2023:ga:q10"],
  ["go:411833", "ee:2023:ga:q6"],
  ["go:411830", "ee:2023:ga:q8"],
  ["go:411816", "me:2023:ga:q5"],
  ["go:426494", "ce:2024:ga:q1"],
  ["go:426487", "ce:2024:ga:q2"],
  ["go:426493", "ce:2024:ga:q6"],
  ["go:426500", "ce:2024:ga:q9"],
  ["go:426528", "ec:2024:ga:q2"],
  ["go:426512", "me:2024:ga:q4"],
  ["go:426507", "me:2024:ga:q6"],
  ["ee:2026:ga:q6", "ce:2026:ga:q6"],
  ["ee:2026:ga:q7", "ce:2026:ga:q7"],
  ["ee:2026:ga:q9", "ce:2026:ga:q9"],
  ["me:2026:ga:q8", "ce:2026:ga:q8-s2"],
];

// Audit-backed canonical overrides where one copy has a cleaner statement/solution/options than D3 default
export const AUDIT_CANONICAL_OVERRIDES = {
  "ce:2016:ga:q5": "go:39610",      // CE option A has OCR typo "54" vs clean "$56$" in CSE
  "me:2020:ga:q2-s2": "go:359555",  // ME option C has "Cspeed" vs clean "speed" in CSE
  "ce:2020:ga:q2": "go:359866",     // CE option A has "Aall-round" vs clean "all-round" in CSE
  "me:2020:ga:q3-s2": "go:359553",  // ME option C has "CLighting" vs clean "Lighting" in CSE
  "ce:2023:ga:q9": "go:411896",     // CE option B has "\log_b b" vs clean "\log_a b" in CSE
  "ee:2021:ga:q8": "go:359741",     // EE stem has raw "[latexf(x)=0.01[/latex]" BBCode tag
  "ec:2024:ga:q2": "go:426528",     // EC table has mangled row "|PQ|PQ|RT|"
  "me:2024:ga:q6": "go:426507",     // ME blank has "(iiii)" typo vs clean CSE
  "ce:2015:ga:q6": "go:8306",       // CE option C omits "not" vs clean CSE
  "ce:2026:ga:q6": "ee:2026:ga:q6", // CE has "Verbose" vs accurate "Verbatim" in EE
  "ce:2024:ga:q10-s2": "ce:2024:ga:q10-s2", // Keep CE copy canonical for option-reordered 120 deg cube rotation
};

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function readIndexArray(filePath) {
  const payload = readJson(filePath);
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.questions)) return payload.questions;
  return [];
}

export function decodeHtmlEntities(input = "") {
  return String(input || "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;|&#34;|&ldquo;|&rdquo;/gi, '"')
    .replace(/&#39;|&apos;|&lsquo;|&rsquo;/gi, "'")
    .replace(/&ndash;|&mdash;|&minus;/gi, "-")
    .replace(/&times;/gi, "x")
    .replace(/&rarr;|\\to\b|\\rightarrow\b/gi, "->")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    });
}

export function extractImageRefs(html = "") {
  const refs = [];
  const raw = String(html || "");
  for (const match of raw.matchAll(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    const src = String(match[1] || "").trim();
    if (src) refs.push(src);
  }
  return refs;
}

export function stripHtmlPreserveText(html = "") {
  const decoded = decodeHtmlEntities(String(html || ""));
  return decoded
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Loose stem normalization for candidate discovery only: strips HTML tags,
 * LaTeX control words (\dots, \times, \to, \frac, etc.), and punctuation so
 * GateOverflow HTML/LaTeX rows still match PracticePaper plain/Unicode rows.
 * Strict structural verification runs afterward via normalizeMathAwareText,
 * optionsMatch, imagesMatch, typeMatch, and marksMatch (CC-60).
 */
export function normalizeForCandidateFingerprint(textOrHtml = "") {
  const plain = stripHtmlPreserveText(textOrHtml);
  return plain
    .replace(/\\[a-zA-Z]+/g, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

export function hasNonEmptyDetailedSolution(detailedSolution) {
  if (!detailedSolution) return false;
  if (typeof detailedSolution === "string") {
    return detailedSolution.trim().length > 0;
  }
  if (typeof detailedSolution === "object") {
    return Boolean(
      (typeof detailedSolution.markdown === "string" && detailedSolution.markdown.trim().length > 0)
      || (typeof detailedSolution.summary === "string" && detailedSolution.summary.trim().length > 0)
      || (typeof detailedSolution.content === "string" && detailedSolution.content.trim().length > 0)
      || (Array.isArray(detailedSolution.blocks) && detailedSolution.blocks.length > 0)
    );
  }
  return false;
}

/**
 * Preserves LaTeX math symbols/operators/numbers as comparable tokens so
 * subtle math diffs like x^2 vs x^4 or <= vs >= are surfaced in review.
 */
export function normalizeMathAwareText(html = "") {
  return stripHtmlPreserveText(html)
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function extractNormalizedOptions(row = {}, detail = {}) {
  const rawOptions = Array.isArray(detail?.options) && detail.options.length > 0
    ? detail.options
    : Array.isArray(row?.options) && row.options.length > 0
      ? row.options
      : null;

  if (rawOptions) {
    const labels = ["A", "B", "C", "D", "E"];
    return rawOptions.map((opt, idx) => {
      if (opt && typeof opt === "object") {
        const html = String(opt.html || opt.text || "").trim();
        return {
          label: String(opt.label || labels[idx] || String(idx + 1)).trim().toUpperCase(),
          html,
          text: stripHtmlPreserveText(html || opt.text || ""),
          fingerprint: normalizeForCandidateFingerprint(html || opt.text || ""),
          images: extractImageRefs(html),
        };
      }
      const html = String(opt || "").trim();
      return {
        label: labels[idx] || String(idx + 1),
        html,
        text: stripHtmlPreserveText(html),
        fingerprint: normalizeForCandidateFingerprint(html),
        images: extractImageRefs(html),
      };
    });
  }

  const questionHtml = String(detail?.question || detail?.stem || detail?.questionHtml || "");
  const extracted = extractEmbeddedOptions(questionHtml);
  return extracted.map((opt) => ({
    label: String(opt.label || "").trim().toUpperCase(),
    html: String(opt.html || "").trim(),
    text: stripHtmlPreserveText(opt.html || opt.text || ""),
    fingerprint: normalizeForCandidateFingerprint(opt.html || opt.text || ""),
    images: extractImageRefs(opt.html || ""),
  }));
}

export function extractStemHtml(detail = {}) {
  const raw = String(detail?.question || detail?.stem || detail?.questionHtml || "");
  if (!raw.trim()) return "";
  // If structured options already live on detail.options, keep raw stem as-is;
  // otherwise strip trailing embedded options from CSE/DA HTML.
  if (Array.isArray(detail?.options) && detail.options.length > 0) {
    return raw;
  }
  return stripEmbeddedOptions(raw);
}

export function normalizeAnswerKey(answerRecord = null, fallbackType = "") {
  if (!answerRecord || typeof answerRecord !== "object") {
    return {
      type: String(fallbackType || "").trim().toUpperCase() || "UNKNOWN",
      answer: null,
      answerDisplay: "MISSING",
      tolerance: null,
      isDefective: false,
      signature: "MISSING",
    };
  }

  const type = String(answerRecord.type || fallbackType || "").trim().toUpperCase() || "UNKNOWN";
  const isDefective = Boolean(answerRecord.is_defective);
  const tolerance = answerRecord.tolerance ?? null;
  let answer = answerRecord.answer ?? null;

  if (isDefective || type === "MTA" || answer === "MTA") {
    const label = isDefective ? "DEFECTIVE" : "MTA";
    return {
      type: isDefective ? type : "MTA",
      answer: isDefective ? null : "MTA",
      answerDisplay: label,
      tolerance: null,
      isDefective,
      signature: label,
    };
  }

  if (Array.isArray(answer)) {
    const normalizedArr = answer
      .map((item) => String(item).trim().toUpperCase())
      .filter(Boolean)
      .sort();
    return {
      type,
      answer: normalizedArr,
      answerDisplay: normalizedArr.join(","),
      tolerance,
      isDefective: false,
      signature: `${type}|${normalizedArr.join(",")}|${tolerance ? JSON.stringify(tolerance) : ""}`,
    };
  }

  if (typeof answer === "number" || (type === "NAT" && answer !== null && answer !== "")) {
    const num = Number(answer);
    const normVal = Number.isFinite(num) ? String(num) : String(answer).trim();
    return {
      type,
      answer: Number.isFinite(num) ? num : normVal,
      answerDisplay: normVal,
      tolerance,
      isDefective: false,
      signature: `${type}|${normVal}|${tolerance ? JSON.stringify(tolerance) : ""}`,
    };
  }

  const normalizedStr = String(answer ?? "").trim().toUpperCase();
  return {
    type,
    answer: normalizedStr,
    answerDisplay: normalizedStr || "MISSING",
    tolerance,
    isDefective: false,
    signature: `${type}|${normalizedStr}|${tolerance ? JSON.stringify(tolerance) : ""}`,
  };
}

function getDetailRecord(rootDir, track, row, shardCache) {
  let shardRelPath = "";
  if (track === "da") {
    const daKey = String(row.detailShardKey || row.year || "").trim();
    shardRelPath = `public/data/da/shards/${daKey}.json`;
  } else {
    const shardKey = String(row.detailShardKey || "").trim();
    shardRelPath = `public/question-detail-shards/${shardKey}.json`;
  }

  const fullPath = path.join(rootDir, shardRelPath);
  if (!fs.existsSync(fullPath)) {
    return { shardRelPath, detail: null };
  }

  if (!shardCache.has(shardRelPath)) {
    shardCache.set(shardRelPath, readJson(fullPath));
  }
  const shard = shardCache.get(shardRelPath);
  const map = shard?.recordsByQuestionUid || shard?.records_by_question_uid || {};
  const uid = String(row.question_uid || "").trim();
  const legacyUid = String(row.legacy_uid || "").trim();
  const detail = map[uid] || (legacyUid ? map[legacyUid] : null) || null;
  return { shardRelPath, detail };
}

function getAnswerRecord(track, row, detail, mainAnswers, daAnswers) {
  const uid = String(row.question_uid || "").trim();
  const legacyUid = String(row.legacy_uid || "").trim();

  if (track === "da") {
    const daRec = daAnswers[uid] || detail?.answer_meta || mainAnswers[uid] || null;
    return {
      record: daRec,
      source: daAnswers[uid]
        ? "da-registry"
        : detail?.answer_meta
          ? "da-detail-meta"
          : mainAnswers[uid]
            ? "main-registry-fallback"
            : "missing",
    };
  }

  const shardMeta = detail?.answer_meta && detail.answer_meta.answer !== undefined
    ? detail.answer_meta
    : detail?.answer !== undefined
      ? { type: row.type || detail.type || "MCQ", answer: detail.answer, tolerance: detail.tolerance ?? null }
      : null;

  const regRec = mainAnswers[uid] || (legacyUid ? mainAnswers[legacyUid] : null) || null;
  const chosen = regRec || shardMeta;
  return {
    record: chosen,
    source: regRec ? "main-registry" : shardMeta ? "shard-meta" : "missing",
  };
}

function resolveCanonicalTrackOrder(entry) {
  // Official branch copy > Official CSE paper > DA > CSE additional
  const isCseAdditional = entry.track === "cse" && (entry.yearSetKey || "").includes("additional");
  if (["ec", "ee", "me", "ce"].includes(entry.track)) return 0;
  if (entry.track === "cse" && !isCseAdditional) return 1;
  if (entry.track === "da") return 2;
  return 3;
}

export function selectSuggestedCanonical(members = []) {
  const sorted = [...members].sort((a, b) => {
    const orderDiff = resolveCanonicalTrackOrder(a) - resolveCanonicalTrackOrder(b);
    if (orderDiff !== 0) return orderDiff;
    // Prefer rows with non-empty detailed_solution
    if (a.hasDetailedSolution !== b.hasDetailedSolution) {
      return a.hasDetailedSolution ? -1 : 1;
    }
    const trackDiff = a.track.localeCompare(b.track);
    if (trackDiff !== 0) return trackDiff;
    return a.uid.localeCompare(b.uid);
  });
  return sorted[0]?.uid || "";
}

export function stableGroupKey(year, normalizedFingerprint) {
  const hash = crypto
    .createHash("sha256")
    .update(`${year}|${normalizedFingerprint}`)
    .digest("hex")
    .slice(0, 8);
  return `ga:eq:${year}:${hash}`;
}

export function runGaDuplicateAudit({ rootDir = ROOT } = {}) {
  const mainAnswersPayload = readJson(path.join(rootDir, ANSWERS_MAIN_PATH));
  const mainAnswers = mainAnswersPayload?.records_by_question_uid || mainAnswersPayload || {};
  const daAnswersPayload = readJson(path.join(rootDir, ANSWERS_DA_PATH));
  const daAnswers = daAnswersPayload?.records_by_question_uid || daAnswersPayload || {};

  const shardCache = new Map();
  const rows = [];
  const countsByTrack = {};
  let excludedAptitudeCount = 0;

  for (const track of GA_TRACKS) {
    const idxPath = path.join(rootDir, INDEX_PATHS[track]);
    const allRows = readIndexArray(idxPath);
    const gaRows = allRows.filter((row) => {
      if (isAptitudeQuestion(row)) {
        excludedAptitudeCount += 1;
        return false;
      }
      return isBranchGaQuestion(row);
    });
    countsByTrack[track] = gaRows.length;

    for (const row of gaRows) {
      const uid = String(row.question_uid || "").trim();
      const { shardRelPath, detail } = getDetailRecord(rootDir, track, row, shardCache);
      const stemHtml = extractStemHtml(detail || { question: row.preview || "" });
      const stemPlain = stripHtmlPreserveText(stemHtml);
      const stemMathAware = normalizeMathAwareText(stemHtml);
      const stemFingerprint = normalizeForCandidateFingerprint(stemHtml);
      const options = extractNormalizedOptions(row, detail || {});
      const stemImages = extractImageRefs(stemHtml);
      const optionImages = options.flatMap((opt) => opt.images || []);
      const { record: rawAnswerRecord, source: answerSource } = getAnswerRecord(
        track,
        row,
        detail,
        mainAnswers,
        daAnswers,
      );
      const normalizedAnswer = normalizeAnswerKey(rawAnswerRecord, row.type || detail?.type);
      const year = Number.parseInt(String(row.year || detail?.year || "0"), 10) || 0;
      const marks = row.marks ?? detail?.marks ?? null;
      const hasDetailedSolution = hasNonEmptyDetailedSolution(detail?.detailed_solution);

      rows.push({
        uid,
        legacyUid: row.legacy_uid || null,
        track,
        year,
        set: row.set ?? null,
        yearSetKey: row.yearSetKey || null,
        yearSetIdentity: row.yearSetIdentity || null,
        title: row.title || "",
        subjectSlug: row.subjectSlug || "",
        subtopics: Array.isArray(row.subtopics)
          ? row.subtopics.map((s) => (typeof s === "string" ? s : s?.slug)).filter(Boolean)
          : [],
        type: normalizedAnswer.type,
        marks,
        detailSource: track === "da" ? "da-shard" : track === "cse" ? "cse-shard" : "branch-shard",
        detailShardKey: String(row.detailShardKey || row.year || "").trim(),
        shardRelPath,
        hasDetailRecord: Boolean(detail),
        hasDetailedSolution,
        answerSource,
        answerDisplay: normalizedAnswer.answerDisplay,
        answerSignature: normalizedAnswer.signature,
        tolerance: normalizedAnswer.tolerance,
        stemPlain,
        stemMathAware,
        stemFingerprint,
        stemLength: stemFingerprint.length,
        isShortStem: stemFingerprint.length <= SHORT_STEM_THRESHOLD,
        stemImages,
        optionCount: options.length,
        optionImagesCount: optionImages.length,
        optionsSignature: options.map((o) => `${o.label}:${o.fingerprint}`).join("|"),
        optionsPreview: options.map((o) => `${o.label}: ${o.text}`),
        preview: row.preview || "",
      });
    }
  }

  // Detect cross-index UID collisions (e.g., CSE + DA sharing go:422964..go:422971)
  const byUid = new Map();
  for (const r of rows) {
    if (!byUid.has(r.uid)) byUid.set(r.uid, []);
    byUid.get(r.uid).push(r);
  }
  const uidCollisions = [];
  for (const [uid, copies] of byUid.entries()) {
    if (copies.length > 1) {
      const uniqueAnswers = new Set(copies.map((c) => c.answerSignature));
      const uniqueStems = new Set(copies.map((c) => c.stemFingerprint));
      uidCollisions.push({
        uid,
        tracks: copies.map((c) => c.track),
        yearSetIdentities: copies.map((c) => c.yearSetIdentity),
        answerMatch: uniqueAnswers.size === 1,
        stemMatch: uniqueStems.size === 1,
        answers: copies.map((c) => ({ track: c.track, answer: c.answerDisplay, source: c.answerSource })),
      });
    }
  }

  // Group candidates by year|stemFingerprint (keeping cross-year strictly separate)
  const longCandidateMap = new Map();
  const shortCandidateMap = new Map();
  const intraTrackCandidates = [];

  for (const r of rows) {
    const key = `${r.year}|${r.stemFingerprint}`;
    const targetMap = r.isShortStem ? shortCandidateMap : longCandidateMap;
    if (!targetMap.has(key)) targetMap.set(key, []);
    targetMap.get(key).push(r);
  }

  const analyzeGroup = (key, members, { isShortStemGroup }) => {
    // Deduplicate exact same uid across CSE+DA collision when analyzing content groups
    const uniqueUids = new Set(members.map((m) => m.uid));
    const uniqueTracks = Array.from(new Set(members.map((m) => m.track))).sort();
    const year = members[0]?.year || 0;
    const fp = members[0]?.stemFingerprint || "";
    const groupKey = stableGroupKey(year, fp);

    // Structural equivalence checks (CC-60)
    const answerSignatures = new Set(members.map((m) => m.answerSignature));
    const answerDisplays = new Set(members.map((m) => m.answerDisplay));
    const types = new Set(members.map((m) => m.type));
    const marksSet = new Set(members.map((m) => String(m.marks ?? "unknown")));
    const mathStemSet = new Set(members.map((m) => m.stemMathAware));
    const imagePresenceSet = new Set(members.map((m) => `${m.stemImages.length}|${m.optionImagesCount}`));
    const nonEmptyOptionSigs = members
      .filter((m) => m.optionCount > 0)
      .map((m) => m.optionsSignature);
    const optionsMatch = nonEmptyOptionSigs.length <= 1
      ? true
      : new Set(nonEmptyOptionSigs).size === 1;

    const answerMatch = answerSignatures.size === 1;
    const typeMatch = types.size === 1;
    const marksMatch = marksSet.size <= 1 || !marksSet.has("unknown");
    const exactMarksMatch = marksSet.size === 1;
    const imagesMatch = imagePresenceSet.size === 1;
    const sameTrackDuplicates = uniqueTracks.length === 1 && uniqueUids.size > 1;

    if (sameTrackDuplicates) {
      intraTrackCandidates.push({
        groupKey,
        year,
        track: uniqueTracks[0],
        uids: Array.from(uniqueUids),
        answers: members.map((m) => ({ uid: m.uid, answer: m.answerDisplay })),
        stemPlain: members[0]?.stemPlain,
      });
    }

    return {
      groupKey,
      year,
      stemFingerprint: fp,
      stemLength: fp.length,
      isShortStemGroup,
      memberCount: members.length,
      uniqueUidCount: uniqueUids.size,
      tracks: uniqueTracks,
      suggestedCanonicalUid: selectSuggestedCanonical(members),
      checks: {
        answerMatch,
        answerDisplayMatch: answerDisplays.size === 1,
        typeMatch,
        exactMarksMatch,
        marksMatch,
        optionsMatch,
        imagesMatch,
        exactMathStemMatch: mathStemSet.size === 1,
        sameTrackDuplicates,
      },
      members: members.map((m) => ({
        uid: m.uid,
        legacyUid: m.legacyUid,
        track: m.track,
        year: m.year,
        set: m.set,
        yearSetKey: m.yearSetKey,
        yearSetIdentity: m.yearSetIdentity,
        title: m.title,
        type: m.type,
        marks: m.marks,
        answer: m.answerDisplay,
        tolerance: m.tolerance,
        answerSignature: m.answerSignature,
        answerSource: m.answerSource,
        hasDetailedSolution: m.hasDetailedSolution,
        detailSource: m.detailSource,
        detailShardKey: m.detailShardKey,
        stemPlain: m.stemPlain,
        stemImages: m.stemImages,
        optionsPreview: m.optionsPreview,
      })),
    };
  };

  const longDuplicateGroups = [];
  for (const [key, members] of longCandidateMap.entries()) {
    if (members.length > 1) {
      longDuplicateGroups.push(analyzeGroup(key, members, { isShortStemGroup: false }));
    }
  }

  const shortDuplicateGroups = [];
  for (const [key, members] of shortCandidateMap.entries()) {
    if (members.length > 1) {
      shortDuplicateGroups.push(analyzeGroup(key, members, { isShortStemGroup: true }));
    }
  }

  // Sort deterministically
  longDuplicateGroups.sort((a, b) => a.year - b.year || a.groupKey.localeCompare(b.groupKey));
  shortDuplicateGroups.sort((a, b) => a.year - b.year || a.groupKey.localeCompare(b.groupKey));

  const answerConflictGroups = longDuplicateGroups.filter((g) => !g.checks.answerMatch);
  const shortStemConflictGroups = shortDuplicateGroups.filter((g) => !g.checks.answerMatch);
  const optionMismatchGroups = longDuplicateGroups.filter((g) => !g.checks.optionsMatch);
  const typeMismatchGroups = longDuplicateGroups.filter((g) => !g.checks.typeMatch);
  const imageMismatchGroups = longDuplicateGroups.filter((g) => !g.checks.imagesMatch);
  const missingDetailedSolutionRows = rows
    .filter((r) => !r.hasDetailedSolution)
    .map((r) => ({
      uid: r.uid,
      track: r.track,
      year: r.year,
      yearSetKey: r.yearSetKey,
      title: r.title,
    }));

  const redundantLongRows = longDuplicateGroups.reduce((acc, g) => acc + (g.memberCount - 1), 0);

  const summary = {
    generatedAt: new Date().toISOString(),
    totalGaRows: rows.length,
    excludedAptitudeRows: excludedAptitudeCount,
    uniqueUidCount: byUid.size,
    countsByTrack,
    uidCollisionCount: uidCollisions.length,
    answersPresentCount: rows.filter((r) => r.answerDisplay !== "MISSING").length,
    detailedSolutionPresentCount: rows.filter((r) => r.hasDetailedSolution).length,
    detailedSolutionMissingCount: missingDetailedSolutionRows.length,
    longStemGroupCount: longDuplicateGroups.length,
    longStemGroupRowCount: longDuplicateGroups.reduce((acc, g) => acc + g.memberCount, 0),
    redundantLongRows,
    estimatedDistinctBeforeShortReview: rows.length - redundantLongRows,
    shortStemRowCount: rows.filter((r) => r.isShortStem).length,
    shortStemCandidateGroupCount: shortDuplicateGroups.length,
    shortStemCandidateRowCount: shortDuplicateGroups.reduce((acc, g) => acc + g.memberCount, 0),
    answerConflictCount: answerConflictGroups.length,
    shortStemConflictCount: shortStemConflictGroups.length,
    typeMismatchCount: typeMismatchGroups.length,
    optionMismatchCount: optionMismatchGroups.length,
    imageMismatchCount: imageMismatchGroups.length,
    intraTrackDuplicateCount: intraTrackCandidates.length,
  };

  const auditReport = {
    summary,
    uidCollisions,
    intraTrackCandidates,
    longDuplicateGroups,
    shortDuplicateGroups,
    missingDetailedSolutionRows,
    _allRows: rows,
  };

  const conflictsReport = {
    summary: {
      generatedAt: summary.generatedAt,
      answerConflictCount: answerConflictGroups.length,
      shortStemConflictCount: shortStemConflictGroups.length,
      typeMismatchCount: typeMismatchGroups.length,
      optionMismatchCount: optionMismatchGroups.length,
      imageMismatchCount: imageMismatchGroups.length,
    },
    answerConflictGroups,
    shortStemConflictGroups,
    typeMismatchGroups,
    optionMismatchGroups,
    imageMismatchGroups,
  };

  return { auditReport, conflictsReport };
}

export function buildVerifiedEquivalenceManifest({ rootDir = ROOT } = {}) {
  const { auditReport } = runGaDuplicateAudit({ rootDir });
  const rows = auditReport._allRows || [];

  const rowsByUid = new Map();
  for (const r of rows) {
    if (!rowsByUid.has(r.uid)) rowsByUid.set(r.uid, []);
    rowsByUid.get(r.uid).push(r);
  }

  const quarantinedUidPairs = new Set();
  for (const q of QUARANTINED_GROUPS) {
    for (let i = 0; i < q.uids.length; i++) {
      for (let j = i + 1; j < q.uids.length; j++) {
        quarantinedUidPairs.add([q.uids[i], q.uids[j]].sort().join("||"));
      }
    }
  }

  // Union-find over UIDs belonging to clean equivalence groups
  const parent = new Map();
  const find = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    if (parent.get(x) !== x) parent.set(x, find(parent.get(x)));
    return parent.get(x);
  };
  const union = (a, b) => {
    const pairKey = [a, b].sort().join("||");
    if (quarantinedUidPairs.has(pairKey)) return false;
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
    return true;
  };

  const explicitSplitUids = new Set(EXPLICIT_SPLIT_GROUPS.flatMap((g) => g.uids));
  const quarantinedAllUids = new Set(QUARANTINED_GROUPS.flatMap((q) => q.uids));
  const groupVerificationReason = new Map();

  // 1. Add all non-quarantined, non-split long duplicate groups
  for (const g of auditReport.longDuplicateGroups) {
    const uids = Array.from(new Set(g.members.map((m) => m.uid)));
    if (uids.some((u) => explicitSplitUids.has(u))) continue;
    // Skip pure quarantined multi-question buckets (e.g. go:8029/me:2015:ga:q3-s3/ce:2015:ga:q2-s2)
    if (uids.length > 1 && uids.every((u) => quarantinedAllUids.has(u))) continue;

    if (uids.length > 1) {
      for (let i = 1; i < uids.length; i++) {
        union(uids[0], uids[i]);
      }
      const isOptReordered = uids.includes("ce:2024:ga:q10-s2") && uids.includes("go:426501");
      const reason = isOptReordered ? "option_reordered_equivalent" : "exact_stem_and_answer";
      uids.forEach((u) => groupVerificationReason.set(u, reason));
    } else if (auditReport.uidCollisions.some((c) => c.uid === uids[0])) {
      find(uids[0]);
      groupVerificationReason.set(uids[0], "uid_collision_da_primary");
    }
  }

  // 2. Add explicit curated near-match equivalence chains
  for (const tuple of CURATED_EQUIVALENT_PAIRS) {
    for (let i = 1; i < tuple.length; i++) {
      if (union(tuple[0], tuple[i])) {
        tuple.forEach((u) => {
          if (!groupVerificationReason.has(u)) {
            groupVerificationReason.set(u, "curated_near_match");
          }
        });
      }
    }
  }

  // 3. Ensure all CSE+DA UID collisions appear as pinned DA-canonical groups even if singleton content
  for (const col of auditReport.uidCollisions) {
    find(col.uid);
    if (!groupVerificationReason.has(col.uid)) {
      groupVerificationReason.set(col.uid, "uid_collision_da_primary");
    }
  }

  // Build connected components
  const components = new Map();
  for (const uid of parent.keys()) {
    const root = find(uid);
    if (!components.has(root)) components.set(root, []);
    components.get(root).push(uid);
  }

  const pickRowMeta = (uidList) => {
    const memberRows = [];
    for (const uid of uidList) {
      for (const r of (rowsByUid.get(uid) || [])) {
        memberRows.push(r);
      }
    }
    return memberRows;
  };

  const verifiedGroups = [];
  for (const [, uids] of components.entries()) {
    const sortedUids = [...new Set(uids)].sort();
    const memberRows = pickRowMeta(sortedUids);
    if (memberRows.length < 2) continue;

    // Cross-year safety invariant (CC-08)
    const years = new Set(memberRows.map((m) => m.year));
    if (years.size !== 1) {
      throw new Error(`Cross-year merge detected for UIDs ${sortedUids.join(", ")}`);
    }

    const verification = sortedUids
      .map((u) => groupVerificationReason.get(u))
      .find((v) => v === "option_reordered_equivalent")
      || sortedUids.map((u) => groupVerificationReason.get(u)).find(Boolean)
      || "exact_stem_and_answer";

    // Validate zero unintended answer conflicts (CC-06/16)
    const answerSigs = new Set(memberRows.map((m) => m.answerSignature));
    if (answerSigs.size > 1 && verification !== "option_reordered_equivalent") {
      throw new Error(
        `Unresolved answer conflict in equivalence group (${sortedUids.join(", ")}): ${Array.from(answerSigs).join(" vs ")}`,
      );
    }

    // Determine canonical UID (with DA primary for same-UID CSE+DA collisions, D3 default, and curated audit overrides)
    const daCollision = sortedUids.length === 1 && memberRows.some((m) => m.track === "da") && memberRows.some((m) => m.track === "cse");
    let canonicalUid = sortedUids.map((u) => AUDIT_CANONICAL_OVERRIDES[u]).find(Boolean)
      || selectSuggestedCanonical(memberRows);
    if (!sortedUids.includes(canonicalUid)) {
      canonicalUid = selectSuggestedCanonical(memberRows);
    }

    const canonicalCandidates = memberRows.filter((m) => m.uid === canonicalUid);
    const preferredRow = daCollision
      ? canonicalCandidates.find((m) => m.track === "da") || canonicalCandidates[0]
      : canonicalCandidates.sort((a, b) => resolveCanonicalTrackOrder(a) - resolveCanonicalTrackOrder(b))[0];

    const year = preferredRow.year;
    const groupKey = stableGroupKey(year, sortedUids.join("|"));

    verifiedGroups.push({
      group_key: groupKey,
      year,
      canonical_uid: canonicalUid,
      canonical_track: preferredRow.track,
      verification,
      equivalent_answer_note: verification === "option_reordered_equivalent"
        ? "Option order differs between CSE (A: 120°) and CE (C: 120°); canonical CE card options & key match mathematically."
        : undefined,
      source_tracks: Array.from(new Set(memberRows.map((m) => m.track))).sort(),
      members: memberRows
        .map((m) => ({
          uid: m.uid,
          legacy_uid: m.legacyUid || null,
          track: m.track,
          yearSetIdentity: m.yearSetIdentity,
          detailSource: m.detailSource,
          detailShardKey: m.detailShardKey,
        }))
        .sort((a, b) => a.track.localeCompare(b.track) || a.uid.localeCompare(b.uid)),
    });
  }

  // Add explicit split visual groups (e.g., ec vs ee 2023 graph)
  for (const split of EXPLICIT_SPLIT_GROUPS) {
    const memberRows = pickRowMeta(split.uids);
    const answerSigs = new Set(memberRows.map((m) => m.answerSignature));
    if (answerSigs.size > 1) {
      throw new Error(`Answer mismatch inside split group ${split.groupKey}`);
    }
    const preferredRow = memberRows.find((m) => m.uid === split.canonicalUid) || memberRows[0];
    verifiedGroups.push({
      group_key: split.groupKey,
      year: split.year,
      canonical_uid: split.canonicalUid,
      canonical_track: preferredRow.track,
      verification: split.verification,
      source_tracks: Array.from(new Set(memberRows.map((m) => m.track))).sort(),
      members: memberRows
        .map((m) => ({
          uid: m.uid,
          legacy_uid: m.legacyUid || null,
          track: m.track,
          yearSetIdentity: m.yearSetIdentity,
          detailSource: m.detailSource,
          detailShardKey: m.detailShardKey,
        }))
        .sort((a, b) => a.track.localeCompare(b.track) || a.uid.localeCompare(b.uid)),
    });
  }

  verifiedGroups.sort((a, b) => a.year - b.year || a.group_key.localeCompare(b.group_key));

  // Calculate exact deduplicated distinct count
  const coveredMemberRowCount = verifiedGroups.reduce((sum, g) => sum + g.members.length, 0);
  const redundantRowCount = coveredMemberRowCount - verifiedGroups.length;
  const distinctGaCount = rows.length - redundantRowCount;

  return {
    version: "1.0.0",
    auditedAt: "2026-12-02",
    sourceTotals: {
      totalGaRows: rows.length,
      countsByTrack: auditReport.summary.countsByTrack,
      verifiedGroupCount: verifiedGroups.length,
      groupedRowCount: coveredMemberRowCount,
      redundantRowCount,
      distinctGaCount,
      shortStemUnmergedGroupCount: auditReport.shortDuplicateGroups.length,
      quarantinedGroupCount: QUARANTINED_GROUPS.length,
    },
    verifiedGroups,
    quarantinedUnmerged: QUARANTINED_GROUPS,
    shortStemReviewed: auditReport.shortDuplicateGroups.map((g) => ({
      group_key: g.groupKey,
      year: g.year,
      stemPlain: g.members[0]?.stemPlain || "",
      uids: g.members.map((m) => m.uid),
      answerMatch: g.checks.answerMatch,
      decision: "unmerged_short_stem_v1",
    })),
  };
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function main() {
  const freezeEquivalence = process.argv.includes("--freeze-equivalence");
  const { auditReport, conflictsReport } = runGaDuplicateAudit({ rootDir: ROOT });
  const { _allRows, ...publicAudit } = auditReport;
  writeJson(path.join(ROOT, DEFAULT_AUDIT_OUT), publicAudit);
  writeJson(path.join(ROOT, DEFAULT_CONFLICTS_OUT), conflictsReport);

  const s = auditReport.summary;
  console.log("[audit-ga-duplicates] Complete:");
  console.log(`  Total GA rows: ${s.totalGaRows} (excluded Aptitude: ${s.excludedAptitudeRows})`);
  console.log(`  Unique UIDs: ${s.uniqueUidCount} (CSE+DA collisions: ${s.uidCollisionCount})`);
  console.log(`  Answers present: ${s.answersPresentCount}/${s.totalGaRows}`);
  console.log(`  Detailed solutions present: ${s.detailedSolutionPresentCount}/${s.totalGaRows} (missing: ${s.detailedSolutionMissingCount})`);
  console.log(`  Long-stem candidate groups: ${s.longStemGroupCount} (${s.longStemGroupRowCount} rows, ${s.redundantLongRows} redundant)`);
  console.log(`  Short-stem candidate groups: ${s.shortStemCandidateGroupCount} (${s.shortStemCandidateRowCount} rows)`);
  console.log(`  Answer conflicts (long): ${s.answerConflictCount}, (short): ${s.shortStemConflictCount}`);
  console.log(`  Type mismatches: ${s.typeMismatchCount}, Option mismatches: ${s.optionMismatchCount}, Image mismatches: ${s.imageMismatchCount}`);
  console.log(`  Wrote ${DEFAULT_AUDIT_OUT} and ${DEFAULT_CONFLICTS_OUT}`);

  if (freezeEquivalence) {
    const manifest = buildVerifiedEquivalenceManifest({ rootDir: ROOT });
    writeJson(path.join(ROOT, DEFAULT_EQUIVALENCE_OUT), manifest);
    console.log(
      `[audit-ga-duplicates] Froze ${DEFAULT_EQUIVALENCE_OUT}: `
      + `${manifest.sourceTotals.verifiedGroupCount} verified groups `
      + `(${manifest.sourceTotals.redundantRowCount} redundant removed -> `
      + `${manifest.sourceTotals.distinctGaCount} distinct GA questions; `
      + `${manifest.sourceTotals.shortStemUnmergedGroupCount} short-stem groups unmerged).`,
    );
  }
}

const isEntrypoint = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  main();
}
