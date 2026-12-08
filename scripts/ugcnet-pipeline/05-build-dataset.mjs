#!/usr/bin/env node

/**
 * UGC NET CSE pipeline — stage 5: normalize and package the dataset.
 *
 * Merges:
 *   - audit/ugcnet/tier1-book-html.json        (lossless question HTML, stages 2)
 *   - audit/ugcnet/pdf-index-and-keys.json     (go id index + official answer keys, stage 3)
 *   - audit/ugcnet/live-scraped-questions.json (optional delta scrape, stage 4)
 *
 * Emits (GateQA external-exam contract, see data/isro/isro-*.json):
 *   data/ugcnet/ugcnet-all.json
 *   data/ugcnet/papers/<session>-p<part>.json
 *   data/ugcnet/answers-ugcnet.json
 *   data/ugcnet/manifest.json
 *   audit/ugcnet/{missing-answers,excluded-posts,unparsed-sessions,cross-exam-overlaps}.json
 *
 * Usage:
 *   node scripts/ugcnet-pipeline/05-build-dataset.mjs
 */

import fs from "node:fs";
import path from "node:path";
import {
  AUDIT_DIR,
  DATA_DIR,
  ROOT,
  buildIdentifiers,
  canonicalizeOptionLists,
  cleanText,
  ensureDir,
  expectedPaperSize,
  extractOptions,
  inferPaperTrack,
  inferSubjectFromTags,
  liveQuestionBody,
  mapCategoryToSubject,
  normalizeAnswer,
  normalizeLatex,
  parseArgs,
  parseSession,
  readJson,
  slugify,
  writeJson,
} from "./lib.mjs";

const BOOK_PATH = path.join(AUDIT_DIR, "tier1-book-html.json");
const PDF_PATH = path.join(AUDIT_DIR, "pdf-index-and-keys.json");
const LIVE_PATH = path.join(AUDIT_DIR, "live-scraped-questions.json");
const PATCH_PATH = path.join(DATA_DIR, "official-answer-patches.json");
const COMMUNITY_PATH = path.join(AUDIT_DIR, "community-answer-candidates.json");

const MARKS = 2;
const NEGATIVE_MARKS = 0;

const NOISE_TAGS = new Set(["user-query", "meta", "announcement", "admissions"]);
const NOISE_TITLE_RE = /^(user query:|ugc net \d{4}$|ugc net cse \d{4}$)/i;
const OTHER_EXAM_TITLE_RE = /\bcsir\s+ugc\s*net\b|\bcsir[- ]net\b/i;

/**
 * Explicit, auditable session fallbacks for posts whose title/tag/slug carries
 * no month (or only a two-digit year). Each entry records why it was applied.
 */
const SESSION_FALLBACKS = [
  {
    rule: "ugcnet-2021-nov-cycle",
    test: ({ title }) => /UGC NET 2021/i.test(title),
    year: 2021,
    month: "nov",
    part: 2,
  },
  {
    rule: "ugcnet-paper1-dec-2014",
    test: ({ title }) => /UGC NET Paper-?1\s+DEC\s*14/i.test(title),
    year: 2014,
    month: "dec",
    part: 1,
  },
  {
    rule: "ugcnet-dec-2004-two-digit-year",
    test: ({ title }) => /UGC NET Dec 04/i.test(title),
    year: 2004,
    month: "dec",
    part: 2,
  },
];

function applySessionFallback({ title, year, month, part }) {
  if (year && month) return { year, month, part, rule: null };
  for (const fallback of SESSION_FALLBACKS) {
    if (!fallback.test({ title })) continue;
    return {
      year: year ?? fallback.year,
      month: month ?? fallback.month,
      part: part ?? fallback.part,
      rule: fallback.rule,
    };
  }
  return { year, month, part, rule: null };
}

function dedupe(values = []) {
  return [...new Set(values.filter(Boolean).map((value) => String(value).trim()))];
}

function slugFromLink(link = "") {
  const match = String(link || "").match(/gateoverflow\.in\/\d+\/([^/?#]+)/i);
  return match ? match[1] : "";
}

function stripNumbering(value = "") {
  return cleanText(value).replace(/^\d+(?:\.\d+)*\s+/, "");
}

function isNoisePost({ title, tags }) {
  if ((tags || []).some((tag) => NOISE_TAGS.has(String(tag).toLowerCase()))) return "non_question_post";
  if (OTHER_EXAM_TITLE_RE.test(cleanText(title))) return "other_exam_csir";
  if (NOISE_TITLE_RE.test(cleanText(title))) return "non_question_post";
  return null;
}

function loadSourceMap() {
  const book = readJson(BOOK_PATH, { questions: [] });
  const pdf = readJson(PDF_PATH, { records: {} });
  const live = readJson(LIVE_PATH, { records: {} });
  const patchFile = readJson(PATCH_PATH, { patches: {} });
  const communityFile = readJson(COMMUNITY_PATH, { candidates: {} });

  const byId = new Map();
  const touch = (goId) => {
    if (!byId.has(goId)) byId.set(goId, {});
    return byId.get(goId);
  };

  for (const question of book.questions || []) Object.assign(touch(String(question.go_id)), { book: question });
  for (const [goId, record] of Object.entries(pdf.records || {})) Object.assign(touch(String(goId)), { pdf: record });
  for (const [goId, record] of Object.entries(live.records || {})) Object.assign(touch(String(goId)), { live: record });
  for (const [uid, record] of Object.entries(patchFile.patches || {})) {
    const goId = String(uid).replace(/^(?:go|ugcnet):/i, "");
    Object.assign(touch(goId), { patch: record });
  }
  for (const [uid, record] of Object.entries(communityFile.candidates || {})) {
    const goId = String(uid).replace(/^(?:go|ugcnet):/i, "");
    Object.assign(touch(goId), { community: record });
  }

  return {
    byId,
    counts: {
      book: (book.questions || []).length,
      pdf: Object.keys(pdf.records || {}).length,
      live: Object.keys(live.records || {}).length,
      patch: Object.keys(patchFile.patches || {}).length,
      community: Object.keys(communityFile.candidates || {}).length,
    },
  };
}

/**
 * Answer precedence:
 *   1. Authoritative verified patch (`data/ugcnet/official-answer-patches.json`)
 *   2. Live GateOverflow widget (`live_widget`)
 *   3. Official GO-PDFs key (`pdf_answer_key`)
 *   4. HTML book key (`book_answer_key`)
 *   5. High-confidence community-extracted answer (`community_derived`)
 *
 * A placeholder (`TBA`, `Q-Q`, `N/A`) never wins over a real key from a lower tier.
 */
function resolveAnswer({ live, pdf, book, patch, community }) {
  const attempts = [
    { source: "live_widget", rawKey: live?.widget_answer },
    { source: "pdf_answer_key", rawKey: pdf?.raw_key },
    { source: "book_answer_key", rawKey: book?.raw_key },
  ];
  if (community?.status === "resolved" && community?.answer) {
    attempts.push({
      source: "community_derived",
      rawKey: Array.isArray(community.answer) ? community.answer.join(";") : community.answer,
    });
  }

  const seen = [];
  let pending = null;
  for (const attempt of attempts) {
    if (!attempt.rawKey) continue;
    const normalized = normalizeAnswer(attempt.rawKey);
    seen.push({ source: attempt.source, rawKey: normalized.rawKey, status: normalized.status });
    if (["resolved", "multi_accepted", "marks_to_all"].includes(normalized.status)) {
      if (!pending || !["resolved", "multi_accepted", "marks_to_all"].includes(pending.status)) {
        pending = { ...normalized, source: attempt.source };
      }
      continue;
    }
    if (!pending) pending = { ...normalized, source: attempt.source };
  }

  if (patch) {
    const rawPatchKey =
      patch.answer == null
        ? null
        : Array.isArray(patch.answer)
          ? patch.answer.join(";")
          : String(patch.answer);
    const patchSource = patch.answer_source || "official_answer_patch";

    if (rawPatchKey) {
      const normalized = normalizeAnswer(rawPatchKey);
      const resolvedStatus = patch.answer_status || normalized.status;
      const resolvedType = patch.type || normalized.type;
      const patchAttempt = { source: patchSource, rawKey: normalized.rawKey, status: resolvedStatus };
      return {
        ...normalized,
        type: resolvedType,
        status: resolvedStatus,
        source: patchSource,
        source_ref: patch.source_ref || null,
        note: patch.note || null,
        attempts: [patchAttempt, ...seen],
      };
    }

    if (patch.answer_status) {
      const flagAttempt = { source: patchSource, rawKey: null, status: patch.answer_status };
      return {
        type: null,
        answer: null,
        status: patch.answer_status,
        rawKey: null,
        source: patchSource,
        source_ref: patch.source_ref || null,
        note: patch.note || null,
        attempts: [flagAttempt, ...seen],
      };
    }
  }

  return { ...(pending || { type: null, answer: null, status: "missing", rawKey: null }), attempts: seen };
}

function buildRecord(goId, source) {
  const { book, pdf, live, patch, community } = source;
  const tags = dedupe([...(book?.tags || []), ...(live?.tags || [])]);
  const title = cleanText(live?.title || book?.title || pdf?.title || "");
  const slug = slugFromLink(book?.link) || pdf?.slug || live?.slug || "";

  const session = parseSession({ title, slug, tags });
  const resolvedSession = applySessionFallback({
    title,
    year: session.year ?? pdf?.year ?? null,
    month: session.month ?? pdf?.month ?? null,
    part: session.part ?? null,
  });
  const year = resolvedSession.year;
  const month = resolvedSession.month;
  const part = resolvedSession.part;

  const liveHtml = live?.question_html ? liveQuestionBody(live.question_html) : "";
  const rawHtml = liveHtml || book?.question_html || "";
  const questionHtml = rawHtml ? canonicalizeOptionLists(normalizeLatex(rawHtml)) : "";
  const options = questionHtml ? extractOptions(questionHtml) : [];

  const answer = resolveAnswer({ live, pdf, book, patch, community });
  // The book's own category tree is authoritative; when it lands in the generic
  // `36 Others` / `41 Unknown Category` buckets, a GO topic tag is a better answer.
  const categorySubject = book?.book_category ? mapCategoryToSubject(book.book_category) : "other";
  const subject = categorySubject !== "other" ? categorySubject : inferSubjectFromTags(tags);
  const subtopic = book?.book_subtopic ? slugify(stripNumbering(book.book_subtopic)) : null;
  const paperTrack = inferPaperTrack({ part, tags, title });
  const identifiers = buildIdentifiers({ goId, year, month, part, qNumber: session.qNumber });

  const imageCount = (questionHtml.match(/<img\b/gi) || []).length;

  let status = "ready";
  if (!questionHtml) status = "pending_live_html";
  else if (["needs_stem_repair", "non_question_post"].includes(answer.status)) status = answer.status;
  else if (!answer.answer) status = "pending_official_key";

  return {
    question_uid: `ugcnet:${goId}`,
    exam_uid: identifiers.examUid,
    title: title || `UGC NET CSE question ${goId}`,
    link: book?.link || live?.canonical_url || live?.url || (slug ? `https://gateoverflow.in/${goId}/${slug}` : `https://gateoverflow.in/${goId}`),
    gateoverflow_id: Number(goId),
    exam: "UGCNET",
    branch: "CSE",
    paper_scope: "external_exam",
    origin_year: year,
    origin_month: month,
    origin_session: identifiers.originSession,
    session_inferred: Boolean(resolvedSession.rule),
    session_inference_rule: resolvedSession.rule,
    paper_part: part,
    paper_track: paperTrack,
    question_number: session.qNumber ?? null,
    question: questionHtml || null,
    type: answer.answer ? answer.type : null,
    options,
    answer: answer.answer,
    answer_status: answer.status,
    answer_source: answer.source || null,
    answer_source_ref: answer.source_ref || null,
    answer_candidates: answer.attempts,
    marks: MARKS,
    negativeMarks: NEGATIVE_MARKS,
    subject,
    subjectSlug: subject,
    subtopic,
    book_category: book?.book_category || null,
    book_subtopic: book?.book_subtopic || null,
    tags,
    has_images: imageCount > 0,
    image_count: imageCount,
    detailShardKey: identifiers.detailShardKey,
    extraction_status: status,
    sources: [
      book && "book_html",
      live && "live_scrape",
      pdf && "pdf_index",
      patch && "official_patch",
      community && answer.source === "community_derived" && "community_scrape",
    ].filter(Boolean),
  };
}

function buildManifest(records) {
  const sessions = new Map();
  for (const record of records) {
    const key = record.detailShardKey;
    if (!sessions.has(key)) {
      sessions.set(key, {
        shardKey: key,
        session: record.origin_session,
        year: record.origin_year,
        month: record.origin_month,
        part: record.paper_part,
        expected: expectedPaperSize(record.origin_year, record.paper_part),
        total: 0,
        cs: 0,
        general: 0,
        other: 0,
        withAnswer: 0,
        marksToAll: 0,
        pendingAnswer: 0,
        pendingHtml: 0,
        images: 0,
        subjects: {},
      });
    }
    const bucket = sessions.get(key);
    bucket.total += 1;
    bucket[record.paper_track === "cs" ? "cs" : record.paper_track === "general" ? "general" : "other"] += 1;
    if (record.answer && record.type === "MTA") bucket.marksToAll += 1;
    else if (record.answer) bucket.withAnswer += 1;
    else bucket.pendingAnswer += 1;
    if (record.extraction_status === "pending_live_html") bucket.pendingHtml += 1;
    if (record.has_images) bucket.images += 1;
    bucket.subjects[record.subject] = (bucket.subjects[record.subject] || 0) + 1;
  }

  const rows = [...sessions.values()]
    .map((row) => ({
      ...row,
      delta: row.expected == null ? null : row.total - row.expected,
      status:
        row.expected == null
          ? "unknown_norm"
          : row.total === row.expected
            ? "complete"
            : row.total > row.expected
              ? "over"
              : "incomplete",
    }))
    .sort((a, b) => String(a.shardKey).localeCompare(String(b.shardKey)));
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    totals: {
      records: records.length,
      ready: records.filter((record) => record.extraction_status === "ready").length,
      pendingHtml: records.filter((record) => record.extraction_status === "pending_live_html").length,
      pendingAnswer: records.filter((record) => !record.answer).length,
      csOnly: records.filter((record) => record.paper_track === "cs").length,
    },
    papers: rows,
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2), {});
  console.log("\nUGC NET CSE — stage 5: build dataset\n");

  if (!fs.existsSync(BOOK_PATH)) {
    throw new Error("Missing audit/ugcnet/tier1-book-html.json — run 02-parse-book-html.mjs first.");
  }

  const { byId, counts } = loadSourceMap();
  console.log(`  sources: book=${counts.book}  pdf=${counts.pdf}  live=${counts.live}  patch=${counts.patch}  community=${counts.community}`);

  const built = [];
  const excluded = [];
  const unparsed = [];

  for (const [goId, source] of byId) {
    const tags = dedupe([...(source.book?.tags || []), ...(source.live?.tags || [])]);
    const title = cleanText(source.live?.title || source.book?.title || source.pdf?.title || "");

    const noiseReason = isNoisePost({ title, tags });
    if (noiseReason) {
      excluded.push({ go_id: goId, title, tags, reason: noiseReason });
      continue;
    }

    built.push(buildRecord(goId, source));
  }

  /* --- resolve duplicate exam_uids (reposts of the same paper slot) --- */
  const byExamUid = new Map();
  const examUidCollisions = [];
  const records = [];
  const rank = (record) => (record.question ? 0 : 4) + (record.answer ? 0 : 2) + (record.type === "MTA" ? 1 : 0);

  for (const record of built) {
    const existing = byExamUid.get(record.exam_uid);
    if (!existing) {
      byExamUid.set(record.exam_uid, record);
      continue;
    }
    const keep = rank(record) < rank(existing) ? record : existing;
    const drop = keep === record ? existing : record;
    byExamUid.set(record.exam_uid, keep);
    examUidCollisions.push({
      exam_uid: record.exam_uid,
      kept: keep.question_uid,
      dropped: drop.question_uid,
      droppedTitle: drop.title,
    });
    excluded.push({ go_id: String(drop.gateoverflow_id), title: drop.title, tags: drop.tags, reason: "duplicate_exam_uid" });
  }

  for (const record of byExamUid.values()) {
    records.push(record);
    if (!record.origin_year || !record.origin_month) {
      unparsed.push({
        question_uid: record.question_uid,
        title: record.title,
        tags: record.tags,
        reason: !record.origin_year ? "missing_year" : "missing_month",
      });
    }
  }

  records.sort((a, b) => (a.detailShardKey || "").localeCompare(b.detailShardKey || "") || (a.question_number ?? 0) - (b.question_number ?? 0));

  /* ---------------------------------------------------------- outputs */

  ensureDir(DATA_DIR);
  const readyRecords = records.filter((record) => record.question);

  writeJson(path.join(DATA_DIR, "ugcnet-all.json"), {
    version: 1,
    generatedAt: new Date().toISOString(),
    count: records.length,
    withQuestionHtml: readyRecords.length,
    questions: records,
  });

  /* Paper 1 is general aptitude; a CSE-only view filters on
     `paper_track === "cs"` instead of shipping a second 7 MB copy of the data. */
  const csOnly = records.filter((record) => record.paper_track === "cs" && record.paper_part !== 1 && record.question);

  const papersDir = path.join(DATA_DIR, "papers");
  const papers = new Map();
  for (const record of records) {
    if (!papers.has(record.detailShardKey)) papers.set(record.detailShardKey, []);
    papers.get(record.detailShardKey).push(record);
  }
  ensureDir(papersDir);
  for (const [key, questions] of papers) {
    writeJson(path.join(papersDir, `${key}.json`), {
      version: 1,
      generatedAt: new Date().toISOString(),
      shardKey: key,
      count: questions.length,
      questions,
    });
  }

  const resolvedCount = records.filter((record) => record.answer).length;
  writeJson(path.join(DATA_DIR, "answers-ugcnet.json"), {
    exam: "UGCNET",
    version: 1,
    generatedAt: new Date().toISOString(),
    totalQuestions: records.length,
    resolved: resolvedCount,
    pending: records.length - resolvedCount,
    records_by_question_uid: Object.fromEntries(
      records.map((record) => [
        record.question_uid,
        {
          question_uid: record.question_uid,
          exam_uid: record.exam_uid,
          type: record.type,
          answer: record.answer,
          status: record.answer_status,
          source: record.answer_source,
          marks: record.marks,
          negativeMarks: record.negativeMarks,
          link: record.link,
        },
      ])
    ),
  });

  const manifest = buildManifest(records);
  manifest.examUidCollisions = examUidCollisions.slice(0, 50);
  writeJson(path.join(DATA_DIR, "manifest.json"), manifest);

  writeJson(path.join(AUDIT_DIR, "missing-answers.json"), {
    version: 1,
    generatedAt: new Date().toISOString(),
    count: records.filter((record) => !record.answer).length,
    records: records
      .filter((record) => !record.answer)
      .map((record) => ({
        question_uid: record.question_uid,
        title: record.title,
        link: record.link,
        answer_status: record.answer_status,
        candidates: record.answer_candidates,
      })),
  });

  writeJson(path.join(AUDIT_DIR, "excluded-posts.json"), {
    version: 1,
    generatedAt: new Date().toISOString(),
    count: excluded.length,
    records: excluded,
  });

  writeJson(path.join(AUDIT_DIR, "unparsed-sessions.json"), {
    version: 1,
    generatedAt: new Date().toISOString(),
    count: unparsed.length,
    records: unparsed,
  });

  /* ------------------------------------------------- cross-exam overlap */

  const overlaps = [];
  const existingIds = new Map();
  const collect = (filePath, extractor) => {
    if (!fs.existsSync(filePath)) return;
    const payload = readJson(filePath, []);
    const list = Array.isArray(payload) ? payload : payload.questions || [];
    for (const item of list) {
      const goId = extractor(item);
      if (goId) existingIds.set(String(goId), path.relative(ROOT, filePath).replace(/\\/g, "/"));
    }
  };
  collect(path.join(ROOT, "public", "questions-with-answers.json"), (item) => {
    const uid = String(item.question_uid || "");
    if (uid.startsWith("go:")) return uid.slice(3);
    return item.gateoverflow_id ? String(item.gateoverflow_id) : null;
  });
  collect(path.join(ROOT, "data", "isro", "isro-all.json"), (item) => (item.gateoverflow_id ? String(item.gateoverflow_id) : null));

  for (const record of records) {
    const source = existingIds.get(String(record.gateoverflow_id));
    if (source) overlaps.push({ question_uid: record.question_uid, overlapsWith: source, title: record.title });
  }
  writeJson(path.join(AUDIT_DIR, "cross-exam-overlaps.json"), {
    version: 1,
    generatedAt: new Date().toISOString(),
    count: overlaps.length,
    records: overlaps,
  });

  /* ------------------------------------------------------------- report */

  const stats = {
    total: records.length,
    withHtml: readyRecords.length,
    pendingHtml: records.length - readyRecords.length,
    withAnswer: records.filter((record) => record.answer).length,
    marksToAll: records.filter((record) => record.type === "MTA").length,
    pendingAnswer: records.filter((record) => !record.answer).length,
    csOnly: csOnly.length,
    papers: papers.size,
    excluded: excluded.length,
    unparsedSessions: unparsed.length,
    examUidCollisions: examUidCollisions.length,
    crossExamOverlaps: overlaps.length,
  };

  console.log(`  records                ${stats.total}`);
  console.log(`  with question HTML     ${stats.withHtml}  (pending live scrape: ${stats.pendingHtml})`);
  console.log(`  resolvable answers     ${stats.withAnswer}  (MTA: ${stats.marksToAll}, pending: ${stats.pendingAnswer})`);
  console.log(`  CS-only questions      ${stats.csOnly}`);
  console.log(`  paper shards           ${stats.papers}`);
  console.log(`  excluded non-questions ${stats.excluded}`);
  console.log(`  unparsed sessions      ${stats.unparsedSessions}  -> audit/ugcnet/unparsed-sessions.json`);
  console.log(`  duplicate exam_uid slots ${stats.examUidCollisions} (resolved, losers -> excluded)`);
  console.log(`  cross-exam overlaps    ${stats.crossExamOverlaps}  -> audit/ugcnet/cross-exam-overlaps.json`);
  console.log(`\n  output: ${path.relative(ROOT, DATA_DIR).replace(/\\/g, "/")}/\n`);

  if (args.verbose) {
    console.table(
      manifest.papers
        .slice(0, 30)
        .map((row) => ({ shard: row.shardKey, total: row.total, cs: row.cs, answered: row.withAnswer, pending: row.pendingAnswer }))
    );
  }
}

try {
  main();
} catch (error) {
  console.error(`\nFatal: ${error.message}\n`);
  process.exit(1);
}
