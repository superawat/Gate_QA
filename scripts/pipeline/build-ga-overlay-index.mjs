#!/usr/bin/env node

/**
 * scripts/pipeline/build-ga-overlay-index.mjs
 * -------------------------------------------
 * Phase 1 Artifact Generator for Unified All-Branch GATE General Aptitude (GA).
 *
 * Reads the 6 GATE search indexes, detail shards, answer registries, and the
 * frozen manifest `data/ga/verified-equivalence.json`, emitting:
 *   1. public/data/ga/all-branches-search-index.json (< 450 KB raw / < 120 KB gzip)
 *   2. public/data/ga/ga-answers-v1.json               (< 60 KB raw  / < 18 KB gzip)
 *   3. audit/ga-overlay-report.json                    (git-ignored verification report)
 *
 * Guarantees:
 *   - Strict separation: Special Aptitude (APT-*) rows and slugs never enter output.
 *   - Zero source mutation: never writes to CSE/DA/branch indexes or shards.
 *   - Deterministic & idempotent: sorted keys/arrays + LF writeJsonIfChanged.
 *   - Fail-closed checks: asserts zero unresolved answer conflicts inside verified
 *     groups, zero stale manifest members, 100% answer/detail reachability, and
 *     strict raw/gzip byte-size budgets.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

import {
  ANSWERS_DA_PATH,
  ANSWERS_MAIN_PATH,
  GA_TRACKS,
  INDEX_PATHS,
  runGaDuplicateAudit,
} from "./audit-ga-duplicates.mjs";
import { isAptitudeQuestion } from "../../src/utils/examTrack.js";
import {
  CANONICAL_GA_SUBTOPIC_LABELS,
  CANONICAL_GA_SUBTOPIC_SLUGS,
  SPECIAL_APTITUDE_ONLY_SLUGS,
  buildYearSetMeta,
  canonicalizeGaSubtopicSlug,
  defaultDetailShardKey,
  defaultDetailSource,
  deriveStandardLegacyPpUid,
  formatSourcePaperLabel,
  hydrateGaOverlayRecord,
} from "../../src/utils/gaOverlayHydrator.js";

export { formatSourcePaperLabel, hydrateGaOverlayRecord };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");

export const DEFAULT_MANIFEST_REL = "data/ga/verified-equivalence.json";
export const DEFAULT_OVERLAY_OUT_REL = "public/data/ga/all-branches-search-index.json";
export const DEFAULT_ANSWERS_OUT_REL = "public/data/ga/ga-answers-v1.json";
export const DEFAULT_REPORT_OUT_REL = "audit/ga-overlay-report.json";
export const DEFAULT_SUBTOPIC_LOOKUP_REL = "src/generated/subtopicLookup.json";

export const OVERLAY_MAX_RAW_BYTES = 450 * 1024;
export const OVERLAY_MAX_GZIP_BYTES = 120 * 1024;
export const ANSWERS_MAX_RAW_BYTES = 60 * 1024;
export const ANSWERS_MAX_GZIP_BYTES = 18 * 1024;

// Special Aptitude (APT-*) subject slugs must never be treated as GATE GA subtopics.
const DA_TAG_TO_GA_SUBTOPIC = Object.freeze({
  "verbal-ability": "verbal-aptitude",
  "numerical-ability": "quantitative-aptitude",
  "reasoning-and-spatial-ability": "spatial-aptitude",
});

const TRACK_INDEX_ORDER = Object.freeze({
  cse: 0,
  da: 1,
  ec: 2,
  ee: 3,
  me: 4,
  ce: 5,
});

function readJson(filePath, fallback = null) {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function sha256File(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const buf = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function sha256String(value) {
  return crypto.createHash("sha256").update(String(value || ""), "utf8").digest("hex");
}

function writeTextIfChanged(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const next = `${String(text || "").replace(/\r\n/g, "\n").replace(/\n+$/, "")}\n`;
  if (fs.existsSync(filePath)) {
    const current = fs.readFileSync(filePath, "utf8").replace(/\r\n/g, "\n");
    if (current === next) return false;
  }
  fs.writeFileSync(filePath, next, "utf8");
  return true;
}

function loadGaTaxonomyHelpers(rootDir) {
  const labelMap = new Map(Object.entries(CANONICAL_GA_SUBTOPIC_LABELS));
  const gaSubtopicToTopicMap = new Map();
  const lookup = readJson(path.join(rootDir, DEFAULT_SUBTOPIC_LOOKUP_REL), {});
  const subtopicToTopic = lookup?.subtopicToTopic || {};
  for (const [slug, info] of Object.entries(subtopicToTopic)) {
    if (info?.subjectSlug === "ga" && CANONICAL_GA_SUBTOPIC_SLUGS.has(info?.topicSlug)) {
      gaSubtopicToTopicMap.set(slug, info.topicSlug);
    }
  }
  return { labelMap, gaSubtopicToTopicMap };
}

function inferCanonicalGaTopicFromStem(stemPlain, candidateSlugs = []) {
  const text = String(stemPlain || "");
  if (/\b(rotat(?:ed|ion)|mirror|folded|folding|missing portion|complete.*oval|patterns? labelled|body diagonals|cube|pyramid)\b/i.test(text)) {
    return "spatial-aptitude";
  }
  if (/\b(siblings|truth|lies|lying|statements?|conclusions? drawn|seating|arranged|facing|husband|sister)\b/i.test(text)) {
    return "analytical-aptitude";
  }
  if (/\b(antonym|synonym|grammatical|paragraph above|fill the blank|analogous to|meaning of the words|sentence|lemons)\b/i.test(text)) {
    return "verbal-aptitude";
  }
  if (/\b(polygon.*number inside|value of \$?X\$?)\b/i.test(text)) {
    return "quantitative-aptitude";
  }
  return candidateSlugs[0] || "quantitative-aptitude";
}

function extractRowGaSubtopicCandidates(auditRow, rawIndexRow = {}, gaSubtopicToTopicMap) {
  const scores = new Map();
  const addCandidate = (rawSlug, score) => {
    const canonical = canonicalizeGaSubtopicSlug(rawSlug, gaSubtopicToTopicMap);
    if (!canonical) return;
    scores.set(canonical, Math.max(scores.get(canonical) || 0, score));
  };

  for (const s of rawIndexRow?.subtopics || []) {
    const slug = typeof s === "string" ? s : s?.slug;
    const canon = canonicalizeGaSubtopicSlug(slug, gaSubtopicToTopicMap);
    if (!canon) continue;
    const score = auditRow.track === "cse"
      ? (canon === "spatial-aptitude" || canon === "analytical-aptitude" ? 4 : 3)
      : 1;
    addCandidate(canon, score);
  }

  const primSlug = rawIndexRow?.taxonomy?.primary?.subtopicSlug;
  if (primSlug) {
    const canon = canonicalizeGaSubtopicSlug(primSlug, gaSubtopicToTopicMap);
    if (canon) {
      const score = auditRow.track === "cse"
        ? (canon === "spatial-aptitude" || canon === "analytical-aptitude" ? 4 : 3)
        : 1;
      addCandidate(canon, score);
    }
  }

  if (auditRow.track === "da") {
    for (const tag of rawIndexRow?.tags || []) {
      const mapped = DA_TAG_TO_GA_SUBTOPIC[String(tag || "").trim().toLowerCase()];
      if (mapped) {
        addCandidate(mapped, mapped === "spatial-aptitude" ? 2 : 1);
      }
    }
  }

  return scores;
}

function resolveCanonicalGaSubtopics(membersAudit, rawIdxByTrackUid, gaSubtopicToTopicMap, stemPlain) {
  const aggregate = new Map();
  for (const member of membersAudit) {
    const rowScores = extractRowGaSubtopicCandidates(
      member,
      rawIdxByTrackUid.get(`${member.track}|${member.uid}`),
      gaSubtopicToTopicMap,
    );
    for (const [slug, score] of rowScores.entries()) {
      aggregate.set(slug, Math.max(aggregate.get(slug) || 0, score));
    }
  }

  if (aggregate.size === 0) {
    return ["quantitative-aptitude"];
  }

  const maxScore = Math.max(...aggregate.values());
  const topCandidates = Array.from(aggregate.entries())
    .filter(([, score]) => score === maxScore)
    .map(([slug]) => slug)
    .sort((a, b) => a.localeCompare(b));

  const winner = topCandidates.length > 1
    ? inferCanonicalGaTopicFromStem(stemPlain, topCandidates)
    : topCandidates[0];
  return [winner];
}

export function extractGaQuestionNumber(auditRow = {}) {
  const title = String(auditRow.title || "");
  const uid = String(auditRow.uid || "");

  const gaMatch =
    title.match(/\b(?:Question\s*:\s*GA[-:\s]*|GA\s*\|\s*Question\s*:\s*|General\s+Aptitude\s+(?:Question\s*:\s*)?)(\d+)/i)
    || title.match(/\bGA\s+Question\s*:?\s*(\d+)/i);
  if (gaMatch) {
    return Number(gaMatch[1]);
  }

  const uidMatch = uid.match(/:ga:q(\d+)/i);
  if (uidMatch) {
    return Number(uidMatch[1]);
  }

  const numMatch = title.match(/Question\s*:\s*(\d+)/i);
  if (numMatch) {
    const n = Number(numMatch[1]);
    return n >= 56 && n <= 65 ? n - 55 : n;
  }

  return 1;
}

function buildCompactOverlayEntry({
  canonicalAudit,
  group,
  rawIdxByTrackUid,
  auditByTrackUid,
  shardLegacyByTrackUid,
  getSubtopicIds,
  gaSubtopicToTopicMap,
}) {
  const uid = group ? group.canonical_uid : canonicalAudit.uid;
  const membersAudit = group
    ? group.members.map((m) => {
      const found = auditByTrackUid.get(`${m.track}|${m.uid}`);
      if (!found) {
        throw new Error(`Equivalence manifest member missing from live index: ${m.track}|${m.uid}`);
      }
      return found;
    })
    : [canonicalAudit];

  const stemPlain = String(canonicalAudit.stemPlain || canonicalAudit.preview || "").trim();
  const unionSubSlugs = resolveCanonicalGaSubtopics(
    membersAudit,
    rawIdxByTrackUid,
    gaSubtopicToTopicMap,
    stemPlain,
  );

  const aliasUids = Array.from(new Set(membersAudit.map((m) => m.uid))).sort((a, b) => a.localeCompare(b));

  // Cross-stream map when a UID exists in both standard and da, or differs from its UID prefix
  const streamsByUid = new Map();
  for (const m of membersAudit) {
    const stream = m.track === "da" ? "da" : "standard";
    const cur = streamsByUid.get(m.uid);
    streamsByUid.set(m.uid, !cur ? stream : (cur === stream ? stream : "both"));
  }
  const aliasStreamsCompact = {};
  for (const [aliasUid, stream] of streamsByUid.entries()) {
    const isDaUid = aliasUid.startsWith("da:");
    if (stream === "both" || (stream === "da" && !isDaUid)) {
      aliasStreamsCompact[aliasUid] = stream;
    }
  }

  const rawCanonical = rawIdxByTrackUid.get(`${canonicalAudit.track}|${canonicalAudit.uid}`) || {};
  const isAdd = String(canonicalAudit.yearSetKey || "").includes("additional");
  const setVal = isAdd ? null : (canonicalAudit.track === "da" ? 1 : (canonicalAudit.set ?? null));
  const num = extractGaQuestionNumber(canonicalAudit);
  const { yearSetKey: defYsk, yearSetIdentity: defYsi } = buildYearSetMeta(
    canonicalAudit.track,
    canonicalAudit.year,
    setVal,
    isAdd,
  );
  const defShard = defaultDetailShardKey(canonicalAudit.track, canonicalAudit.year, setVal, isAdd);
  const defSource = defaultDetailSource(canonicalAudit.track);

  const shardLegacy = shardLegacyByTrackUid.get(`${canonicalAudit.track}|${canonicalAudit.uid}`)
    || canonicalAudit.legacyUid
    || null;
  const derivedPp = deriveStandardLegacyPpUid(canonicalAudit.track, canonicalAudit.year, setVal, num);
  const customLegacyUid = shardLegacy && shardLegacy !== derivedPp ? shardLegacy : null;

  let sortedPapers = null;
  if (group) {
    sortedPapers = [...membersAudit]
      .sort(
        (a, b) => {
          const aIsCanonical = a.uid === uid && a.track === canonicalAudit.track ? 0 : 1;
          const bIsCanonical = b.uid === uid && b.track === canonicalAudit.track ? 0 : 1;
          return aIsCanonical - bIsCanonical
            || (TRACK_INDEX_ORDER[a.track] ?? 99) - (TRACK_INDEX_ORDER[b.track] ?? 99)
            || Number(a.set ?? 0) - Number(b.set ?? 0)
            || extractGaQuestionNumber(a) - extractGaQuestionNumber(b)
            || a.uid.localeCompare(b.uid);
        },
      )
      .map((ma) => {
        const mIsAdd = String(ma.yearSetKey || "").includes("additional");
        const mSetOrAdd = mIsAdd ? "add" : (ma.track === "da" ? 1 : (ma.set ?? 0));
        const mNum = extractGaQuestionNumber(ma);
        const tuple = [ma.track, ma.year, mSetOrAdd, mNum];
        // Include uid if different from canonical; include title prefix if CSE additional paper
        const needsTitle = ma.track === "cse" && mIsAdd;
        if (ma.uid !== uid || needsTitle) {
          tuple.push(ma.uid === uid ? "" : ma.uid);
        }
        if (needsTitle) {
          tuple.push(ma.title);
        }
        return tuple;
      });
  }

  const sourceTracks = Array.from(new Set(membersAudit.map((m) => m.track))).sort((a, b) => a.localeCompare(b));

  return {
    uid,
    ...(customLegacyUid ? { lu: customLegacyUid } : {}),
    ...(group ? { gk: group.group_key } : {}),
    tr: canonicalAudit.track,
    ...(sourceTracks.length > 1 || sourceTracks[0] !== canonicalAudit.track ? { trs: sourceTracks } : {}),
    ...(aliasUids.length > 1 || aliasUids[0] !== uid ? { au: aliasUids } : {}),
    ...(Object.keys(aliasStreamsCompact).length > 0 ? { as: aliasStreamsCompact } : {}),
    ...(sortedPapers ? { sp: sortedPapers } : {}),
    sub: getSubtopicIds(unionSubSlugs),
    ...(rawCanonical.subjectSlug && rawCanonical.subjectSlug !== "ga" ? { ss: rawCanonical.subjectSlug } : {}),
    ...(canonicalAudit.type && canonicalAudit.type !== "MCQ" ? { tp: canonicalAudit.type } : {}),
    ...(canonicalAudit.marks && canonicalAudit.marks !== 1 ? { mk: canonicalAudit.marks } : {}),
    y: canonicalAudit.year,
    ...(isAdd ? { add: 1 } : setVal !== 1 ? { s: setVal ?? 0 } : {}),
    ...(canonicalAudit.yearSetIdentity && canonicalAudit.yearSetIdentity !== defYsi
      ? { ys: canonicalAudit.yearSetIdentity }
      : {}),
    ...(canonicalAudit.yearSetKey && canonicalAudit.yearSetKey !== defYsk
      ? { ysk: canonicalAudit.yearSetKey }
      : {}),
    n: num,
    t: canonicalAudit.title,
    q: stemPlain,
    ...(canonicalAudit.detailSource !== defSource ? { ds: canonicalAudit.detailSource } : {}),
    ...(canonicalAudit.detailShardKey !== defShard ? { dk: canonicalAudit.detailShardKey } : {}),
  };
}

function buildCompactGaAnswers({ allAuditRows, mainAnswers, daAnswers }) {
  const byUid = new Map();

  for (const r of allAuditRows) {
    const raw = r.track === "da"
      ? (daAnswers[r.uid] || mainAnswers[r.uid])
      : mainAnswers[r.uid];
    if (!raw || typeof raw !== "object") {
      continue;
    }
    const compact = {
      type: String(raw.type || r.type || "MCQ").trim().toUpperCase(),
      answer: raw.answer ?? null,
    };
    if (raw.tolerance != null) {
      compact.tolerance = raw.tolerance;
    }
    if (raw.is_defective) {
      compact.is_defective = true;
    }
    if (raw.defective_reason) {
      compact.defective_reason = raw.defective_reason;
    }
    if (raw.status) {
      compact.status = raw.status;
    }
    byUid.set(r.uid, compact);
  }

  const sortedEntries = Array.from(byUid.entries()).sort(([a], [b]) => a.localeCompare(b));
  return Object.fromEntries(sortedEntries);
}

export function buildGaOverlayArtifacts({ rootDir = ROOT, write = true } = {}) {
  const manifestPath = path.join(rootDir, DEFAULT_MANIFEST_REL);
  const manifest = readJson(manifestPath);
  if (!manifest || !Array.isArray(manifest.verifiedGroups)) {
    throw new Error(`Missing or invalid equivalence manifest at ${DEFAULT_MANIFEST_REL}`);
  }

  const { auditReport } = runGaDuplicateAudit({ rootDir });
  const allAuditRows = auditReport._allRows || [];

  if (auditReport.summary.excludedAptitudeRows !== 0) {
    throw new Error(
      `Expected 0 excluded Special Aptitude rows cleanly filtered before output, saw ${auditReport.summary.excludedAptitudeRows}`,
    );
  }

  const mainAnswersPayload = readJson(path.join(rootDir, ANSWERS_MAIN_PATH), {});
  const mainAnswers = mainAnswersPayload?.records_by_question_uid || mainAnswersPayload || {};
  const daAnswersPayload = readJson(path.join(rootDir, ANSWERS_DA_PATH), {});
  const daAnswers = daAnswersPayload?.records_by_question_uid || daAnswersPayload || {};

  const rawIdxByTrackUid = new Map();
  for (const track of GA_TRACKS) {
    const idxPayload = readJson(path.join(rootDir, INDEX_PATHS[track]), []);
    const arr = Array.isArray(idxPayload) ? idxPayload : idxPayload?.questions || [];
    for (const r of arr) {
      rawIdxByTrackUid.set(`${track}|${r.question_uid}`, r);
    }
  }

  const auditByTrackUid = new Map();
  const shardCache = new Map();
  const shardLegacyByTrackUid = new Map();
  let missingDetailCount = 0;
  let missingAnswerCount = 0;

  for (const r of allAuditRows) {
    auditByTrackUid.set(`${r.track}|${r.uid}`, r);
    if (!r.hasDetailRecord) missingDetailCount += 1;
    if (r.answerDisplay === "MISSING") missingAnswerCount += 1;

    if (r.shardRelPath && !shardCache.has(r.shardRelPath)) {
      shardCache.set(r.shardRelPath, readJson(path.join(rootDir, r.shardRelPath), {}));
    }
    const shardData = r.shardRelPath ? shardCache.get(r.shardRelPath) : null;
    const shardMap = shardData?.recordsByQuestionUid || shardData?.records_by_question_uid || {};
    const detailRec = shardMap[r.uid];
    if (detailRec?.legacy_uid) {
      shardLegacyByTrackUid.set(`${r.track}|${r.uid}`, String(detailRec.legacy_uid));
    }
  }

  if (missingDetailCount > 0) {
    throw new Error(`Stale or broken detail shard mapping: ${missingDetailCount} GA rows lack detail records`);
  }
  if (missingAnswerCount > 0) {
    throw new Error(`Missing answer keys on ${missingAnswerCount} GA rows`);
  }

  // Validate manifest equivalence integrity against live GA index rows (CC-08, CC-16, CC-60)
  const groupedTrackUids = new Set();
  for (const group of manifest.verifiedGroups) {
    const years = new Set();
    const memberAnswers = [];
    for (const member of group.members) {
      const key = `${member.track}|${member.uid}`;
      groupedTrackUids.add(key);
      const liveRow = auditByTrackUid.get(key);
      if (!liveRow) {
        throw new Error(`Stale manifest member not found in live GA index: ${key}`);
      }
      years.add(liveRow.year);
      memberAnswers.push(liveRow.answerSignature);
    }
    if (years.size !== 1 || !years.has(group.year)) {
      throw new Error(`Cross-year or mismatched year in group ${group.group_key}`);
    }
    if (new Set(memberAnswers).size > 1 && group.verification !== "option_reordered_equivalent") {
      throw new Error(`Answer conflict detected inside verified group ${group.group_key}: ${memberAnswers.join(" vs ")}`);
    }
  }

  const { labelMap: gaSubtopicMap, gaSubtopicToTopicMap } = loadGaTaxonomyHelpers(rootDir);
  const subtopicCatalog = [];
  const subtopicIndexMap = new Map();
  const getSubtopicIds = (slugs) =>
    slugs.map((slug) => {
      if (!subtopicIndexMap.has(slug)) {
        subtopicIndexMap.set(slug, subtopicCatalog.length);
        subtopicCatalog.push([slug, gaSubtopicMap.get(slug) || slug]);
      }
      return subtopicIndexMap.get(slug);
    });

  const compactEntries = [];

  for (const group of manifest.verifiedGroups) {
    const canonicalAudit =
      auditByTrackUid.get(`${group.canonical_track}|${group.canonical_uid}`)
      || auditByTrackUid.get(`${group.members[0].track}|${group.members[0].uid}`);
    compactEntries.push(
      buildCompactOverlayEntry({
        canonicalAudit,
        group,
        rawIdxByTrackUid,
        auditByTrackUid,
        shardLegacyByTrackUid,
        getSubtopicIds,
        gaSubtopicToTopicMap,
      }),
    );
  }

  for (const r of allAuditRows) {
    if (groupedTrackUids.has(`${r.track}|${r.uid}`)) continue;
    compactEntries.push(
      buildCompactOverlayEntry({
        canonicalAudit: r,
        group: null,
        rawIdxByTrackUid,
        auditByTrackUid,
        shardLegacyByTrackUid,
        getSubtopicIds,
        gaSubtopicToTopicMap,
      }),
    );
  }

  compactEntries.sort(
    (a, b) =>
      Number(b.y) - Number(a.y)
      || (TRACK_INDEX_ORDER[a.tr] ?? 99) - (TRACK_INDEX_ORDER[b.tr] ?? 99)
      || Number(a.s ?? 0) - Number(b.s ?? 0)
      || Number(a.n ?? 0) - Number(b.n ?? 0)
      || a.uid.localeCompare(b.uid),
  );

  // Hydrate & validate every output entry against Special Aptitude isolation + QuestionRow invariants
  for (const entry of compactEntries) {
    const hydrated = hydrateGaOverlayRecord(entry, subtopicCatalog);
    if (isAptitudeQuestion(hydrated)) {
      throw new Error(`Special Aptitude leak detected in GA overlay: ${hydrated.question_uid}`);
    }
    if (!hydrated.question_uid || !hydrated.detailSource || !hydrated.detailShardKey) {
      throw new Error(`Incomplete hydrated GA overlay row: ${hydrated.question_uid}`);
    }
  }

  const overlayPayload = {
    version: "1.0.0",
    auditedAt: manifest.auditedAt || "2026-12-02",
    schema: {
      uid: "canonical question_uid (pinned)",
      lu: "optional legacy_uid when non-derivable",
      gk: "deterministic group_key (omitted on singletons)",
      tr: "canonical source_track (cse|da|ec|ee|me|ce)",
      trs: "source_tracks array when multi-track",
      au: "alias_uids array when differs from [uid]",
      as: "alias_streams map for cross-stream UIDs",
      sp: "source_papers tuples [track, year, setOrAdd, gaNumber, aliasUid?, customTitle?]",
      sub: "indices into subtopicCatalog",
      ss: "sourceSubjectSlug override when not 'ga'",
      tp: "type override when not 'MCQ'",
      mk: "marks override when not 1",
      y: "numeric year",
      s: "set number when not 1",
      add: "1 when cse additional paper",
      n: "GA question number (1..10)",
      t: "title",
      q: "clean plain stem text",
      dk: "detailShardKey override when non-standard",
    },
    subtopicCatalog,
    sourceTotals: {
      inputGaRows: allAuditRows.length,
      distinctQuestions: compactEntries.length,
      verifiedGroups: manifest.verifiedGroups.length,
      redundantRowsRemoved: allAuditRows.length - compactEntries.length,
      shortStemUnmergedGroups: manifest.shortStemReviewed?.length || 0,
      quarantinedGroups: manifest.quarantinedUnmerged?.length || 0,
    },
    questionCount: compactEntries.length,
    questions: compactEntries,
  };

  const compactAnswersByUid = buildCompactGaAnswers({ allAuditRows, mainAnswers, daAnswers });
  for (const entry of compactEntries) {
    for (const aliasUid of entry.au || [entry.uid]) {
      if (!compactAnswersByUid[aliasUid]) {
        throw new Error(`Overlay alias UID missing from ga-answers-v1.json: ${aliasUid}`);
      }
    }
  }

  const answersPayload = {
    version: "1.0.0",
    auditedAt: manifest.auditedAt || "2026-12-02",
    recordCount: Object.keys(compactAnswersByUid).length,
    records_by_question_uid: compactAnswersByUid,
  };

  const overlayJson = `${JSON.stringify(overlayPayload)}\n`;
  const answersJson = `${JSON.stringify(answersPayload)}\n`;

  const overlayRawBytes = Buffer.byteLength(overlayJson, "utf8");
  const overlayGzipBytes = zlib.gzipSync(overlayJson).length;
  const answersRawBytes = Buffer.byteLength(answersJson, "utf8");
  const answersGzipBytes = zlib.gzipSync(answersJson).length;

  if (overlayRawBytes > OVERLAY_MAX_RAW_BYTES) {
    throw new Error(
      `Overlay index raw size (${overlayRawBytes} B) exceeds budget (${OVERLAY_MAX_RAW_BYTES} B)`,
    );
  }
  if (overlayGzipBytes > OVERLAY_MAX_GZIP_BYTES) {
    throw new Error(
      `Overlay index gzip size (${overlayGzipBytes} B) exceeds budget (${OVERLAY_MAX_GZIP_BYTES} B)`,
    );
  }
  if (answersRawBytes > ANSWERS_MAX_RAW_BYTES) {
    throw new Error(
      `GA answers sidecar raw size (${answersRawBytes} B) exceeds budget (${ANSWERS_MAX_RAW_BYTES} B)`,
    );
  }
  if (answersGzipBytes > ANSWERS_MAX_GZIP_BYTES) {
    throw new Error(
      `GA answers sidecar gzip size (${answersGzipBytes} B) exceeds budget (${ANSWERS_MAX_GZIP_BYTES} B)`,
    );
  }

  const sourceHashes = {
    [DEFAULT_MANIFEST_REL]: sha256File(manifestPath),
    [ANSWERS_MAIN_PATH]: sha256File(path.join(rootDir, ANSWERS_MAIN_PATH)),
    [ANSWERS_DA_PATH]: sha256File(path.join(rootDir, ANSWERS_DA_PATH)),
  };
  for (const track of GA_TRACKS) {
    sourceHashes[INDEX_PATHS[track]] = sha256File(path.join(rootDir, INDEX_PATHS[track]));
  }

  const report = {
    version: "1.0.0",
    auditedAt: manifest.auditedAt || "2026-12-02",
    counts: {
      inputCountsByTrack: auditReport.summary.countsByTrack,
      totalInputGaRows: allAuditRows.length,
      excludedAptitudeRows: auditReport.summary.excludedAptitudeRows,
      distinctQuestions: compactEntries.length,
      verifiedGroups: manifest.verifiedGroups.length,
      redundantRowsRemoved: allAuditRows.length - compactEntries.length,
      shortStemUnmergedGroups: manifest.shortStemReviewed?.length || 0,
      quarantinedGroups: manifest.quarantinedUnmerged?.length || 0,
      gaAnswerRecordsCount: answersPayload.recordCount,
      answerConflictCount: 0,
      missingDetailCount,
      missingAnswerCount,
    },
    budgets: {
      overlayIndex: {
        path: DEFAULT_OVERLAY_OUT_REL,
        rawBytes: overlayRawBytes,
        rawKB: Number((overlayRawBytes / 1024).toFixed(2)),
        maxRawBytes: OVERLAY_MAX_RAW_BYTES,
        gzipBytes: overlayGzipBytes,
        gzipKB: Number((overlayGzipBytes / 1024).toFixed(2)),
        maxGzipBytes: OVERLAY_MAX_GZIP_BYTES,
        withinBudget: true,
      },
      gaAnswers: {
        path: DEFAULT_ANSWERS_OUT_REL,
        rawBytes: answersRawBytes,
        rawKB: Number((answersRawBytes / 1024).toFixed(2)),
        maxRawBytes: ANSWERS_MAX_RAW_BYTES,
        gzipBytes: answersGzipBytes,
        gzipKB: Number((answersGzipBytes / 1024).toFixed(2)),
        maxGzipBytes: ANSWERS_MAX_GZIP_BYTES,
        withinBudget: true,
      },
    },
    hashes: {
      overlayContentSha256: sha256String(overlayJson),
      answersContentSha256: sha256String(answersJson),
      sources: sourceHashes,
    },
  };

  let written = {
    overlayIndex: false,
    gaAnswers: false,
    report: false,
  };

  if (write) {
    written.overlayIndex = writeTextIfChanged(path.join(rootDir, DEFAULT_OVERLAY_OUT_REL), overlayJson);
    written.gaAnswers = writeTextIfChanged(path.join(rootDir, DEFAULT_ANSWERS_OUT_REL), answersJson);
    written.report = writeTextIfChanged(
      path.join(rootDir, DEFAULT_REPORT_OUT_REL),
      `${JSON.stringify(report, null, 2)}\n`,
    );
  }

  return {
    overlayPayload,
    answersPayload,
    report,
    written,
  };
}

function main() {
  const dryRun = process.argv.includes("--dry-run");
  const { report, written } = buildGaOverlayArtifacts({ rootDir: ROOT, write: !dryRun });
  const c = report.counts;
  const b = report.budgets;

  console.log(
    `[build-ga-overlay-index] ${c.totalInputGaRows} input GA rows -> `
    + `${c.distinctQuestions} distinct questions (${c.verifiedGroups} verified groups, `
    + `${c.redundantRowsRemoved} redundant removed; ${c.shortStemUnmergedGroups} short unmerged; `
    + `${c.quarantinedGroups} quarantined)`,
  );
  console.log(
    `[build-ga-overlay-index] ${DEFAULT_OVERLAY_OUT_REL}: ${b.overlayIndex.rawKB} KB raw `
    + `(${b.overlayIndex.gzipKB} KB gzip) [limit: 450 KB / 120 KB] `
    + `(${written.overlayIndex ? "written" : dryRun ? "dry-run" : "unchanged"})`,
  );
  console.log(
    `[build-ga-overlay-index] ${DEFAULT_ANSWERS_OUT_REL}: ${b.gaAnswers.rawKB} KB raw `
    + `(${b.gaAnswers.gzipKB} KB gzip, ${c.gaAnswerRecordsCount} UIDs) [limit: 60 KB / 18 KB] `
    + `(${written.gaAnswers ? "written" : dryRun ? "dry-run" : "unchanged"})`,
  );
}

const isEntrypoint = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  main();
}
