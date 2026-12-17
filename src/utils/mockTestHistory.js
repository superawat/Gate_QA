import {
  MOCK_SLOW_QUESTION_THRESHOLD_SECONDS,
  normalizeMockTimeSpentSeconds,
  resolveCoreSectionTrack,
} from "./mockTest";
import { reconstructMockAttemptReviewData } from "./mockHistoryReview";

export { reconstructMockAttemptReviewData };

export const MOCK_TEST_HISTORY_STORAGE_KEY = "gateqa_mock_history_v1";
const MAX_MOCK_TEST_HISTORY_ENTRIES = 50;
export const MAX_MOCK_HISTORY_BYTES = 480 * 1024;
const ALLOWED_TRACKS = new Set(["cse", "da", "ec", "ee", "me", "ce"]);

const getDefaultStorage = () => {
  if (typeof window === "undefined") {
    return null;
  }
  return window.localStorage;
};

const measureJsonBytes = (value) => {
  try {
    const serialized = JSON.stringify(value ?? null);
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(serialized).length;
    }
    return serialized.length;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
};

const normalizeShortText = (value, maxLength = 80) => {
  if (value == null) return "";
  const trimmed = String(value).trim();
  if (!trimmed) return "";
  return trimmed.length > maxLength ? trimmed.slice(0, maxLength) : trimmed;
};

const normalizeCompactUserResponse = (response) => {
  if (response === undefined || response === null || response === "") {
    return undefined;
  }
  if (Array.isArray(response)) {
    const cleaned = response
      .map((item) => normalizeShortText(item, 64))
      .filter(Boolean);
    return cleaned.length > 0 ? cleaned : undefined;
  }
  if (typeof response === "boolean") {
    return response ? "1" : "0";
  }
  if (typeof response === "number") {
    return Number.isFinite(response) ? String(response) : undefined;
  }
  const text = normalizeShortText(response, 200);
  return text || undefined;
};

const normalizeTrackValue = (value = "") => {
  const token = String(value || "").trim().toLowerCase();
  if (ALLOWED_TRACKS.has(token)) {
    return token;
  }
  return "";
};

const normalizeUidArray = (uids = []) => {
  if (!Array.isArray(uids)) return [];
  const seen = new Set();
  const ordered = [];
  uids.forEach((uid) => {
    const clean = String(uid || "").trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    ordered.push(clean);
  });
  return ordered;
};

const normalizeSectionStats = (section = null) => {
  if (!section || typeof section !== "object") {
    return null;
  }
  const toCount = (value) => (Number.isFinite(Number(value)) ? Math.max(0, Math.round(Number(value))) : 0);
  const toScore = (value) => (Number.isFinite(Number(value)) ? Number(Number(value).toFixed(4)) : 0);
  return {
    total: toCount(section.total),
    attempted: toCount(section.attempted),
    correct: toCount(section.correct),
    incorrect: toCount(section.incorrect),
    unanswered: toCount(section.unanswered),
    bonus: toCount(section.bonus),
    excluded: toCount(section.excluded),
    score: toScore(section.score),
    maxScore: toScore(section.maxScore),
  };
};

const normalizeSectionSummary = (summary = null) => {
  if (!summary || typeof summary !== "object") {
    return null;
  }
  const ga = normalizeSectionStats(summary.GA);
  const cs = normalizeSectionStats(summary.CS);
  if (!ga && !cs) {
    return null;
  }
  return {
    GA: ga || normalizeSectionStats({}),
    CS: cs || normalizeSectionStats({}),
  };
};

const normalizeQuestionLabel = (question = {}) => {
  const section = String(question.section || "").trim().toUpperCase();
  const orderIndex = Number.parseInt(String(question.orderIndex ?? ""), 10);
  if ((section === "GA" || section === "CS") && Number.isFinite(orderIndex) && orderIndex > 0) {
    return `${section}-${orderIndex}`;
  }
  const fallbackOrder = Number.parseInt(String(question.fallbackOrder ?? ""), 10);
  if ((section === "GA" || section === "CS") && Number.isFinite(fallbackOrder) && fallbackOrder > 0) {
    return `${section}-${fallbackOrder}`;
  }
  return String(question.questionUid || "").trim();
};

const normalizeQuestionRecord = (question = {}) => {
  const questionUid = String(question.questionUid || "").trim();
  if (!questionUid) {
    return null;
  }

  const section = String(question.section || "").trim().toUpperCase();
  const orderIndex = Number.parseInt(String(question.orderIndex ?? ""), 10);
  const timeSpentSeconds = normalizeMockTimeSpentSeconds(question.timeSpentSeconds);
  const userResponse = normalizeCompactUserResponse(question.userResponse ?? question.response);
  const subjectLabel = normalizeShortText(question.subjectLabel, 80);
  const subtopicLabel = normalizeShortText(question.subtopicLabel, 80);
  const bonusReason = normalizeShortText(question.bonusReason, 40);
  const numericMarks = Number(question.marks);
  const numericNegMarks = Number(question.negativeMarks);

  const normalized = {
    questionUid,
    label: String(question.label || normalizeQuestionLabel(question)).trim() || questionUid,
    section: section === "GA" || section === "CS" ? section : null,
    orderIndex: Number.isFinite(orderIndex) && orderIndex > 0 ? orderIndex : null,
    type: String(question.type || "").trim().toUpperCase(),
    scoreDelta: Number.isFinite(Number(question.scoreDelta)) ? Number(question.scoreDelta) : 0,
    timeSpentSeconds,
    timeExceededThreshold: timeSpentSeconds > MOCK_SLOW_QUESTION_THRESHOLD_SECONDS,
  };

  if (userResponse !== undefined) {
    normalized.userResponse = userResponse;
  }
  if (Number.isFinite(numericMarks) && numericMarks > 0) {
    normalized.marks = numericMarks;
  }
  if (Number.isFinite(numericNegMarks) && numericNegMarks >= 0) {
    normalized.negativeMarks = numericNegMarks;
  }
  if (subjectLabel) {
    normalized.subjectLabel = subjectLabel;
  }
  if (subtopicLabel) {
    normalized.subtopicLabel = subtopicLabel;
  }
  if (bonusReason) {
    normalized.bonusReason = bonusReason;
  }

  return normalized;
};

const normalizeQuestionRecordList = (questions = []) => (
  (Array.isArray(questions) ? questions : [])
    .map((question) => normalizeQuestionRecord(question))
    .filter(Boolean)
);

const normalizeTimeAnalysis = (entry = {}, questionRecords = []) => {
  const thresholdSeconds = normalizeMockTimeSpentSeconds(entry?.slowThresholdSeconds)
    || MOCK_SLOW_QUESTION_THRESHOLD_SECONDS;
  const fallbackTotalSeconds = questionRecords.reduce(
    (sum, question) => sum + normalizeMockTimeSpentSeconds(question.timeSpentSeconds),
    0
  );
  const totalSeconds = normalizeMockTimeSpentSeconds(entry?.totalSeconds || fallbackTotalSeconds);
  const slowQuestionCount = Number.isFinite(Number(entry?.slowQuestionCount))
    ? Math.max(0, Math.round(Number(entry.slowQuestionCount)))
    : questionRecords.filter((question) => (
      normalizeMockTimeSpentSeconds(question.timeSpentSeconds) > thresholdSeconds
    )).length;

  return {
    totalSeconds,
    averageSeconds: Number.isFinite(Number(entry?.averageSeconds))
      ? Math.max(0, Math.round(Number(entry.averageSeconds)))
      : (questionRecords.length > 0 ? Math.round(totalSeconds / questionRecords.length) : 0),
    slowQuestionCount,
    slowThresholdSeconds: thresholdSeconds,
  };
};

const normalizeAttemptEntry = (entry = {}) => {
  const submittedAt = String(entry.submittedAt || entry.startedAt || entry.createdAt || "").trim();
  const id = String(entry.id || entry.testId || submittedAt || "").trim();
  if (!id || !submittedAt) {
    return null;
  }

  const correctQuestions = normalizeQuestionRecordList(entry.correctQuestions);
  const incorrectQuestions = normalizeQuestionRecordList(entry.incorrectQuestions);
  const unansweredQuestions = normalizeQuestionRecordList(entry.unansweredQuestions);
  const bonusQuestions = normalizeQuestionRecordList(entry.bonusQuestions);
  const excludedQuestions = normalizeQuestionRecordList(entry.excludedQuestions);
  const questionRecords = [
    ...correctQuestions,
    ...incorrectQuestions,
    ...unansweredQuestions,
    ...bonusQuestions,
    ...excludedQuestions,
  ];
  const track = normalizeTrackValue(entry.track);
  const sectionSummary = normalizeSectionSummary(entry.sectionSummary);
  const gaUids = normalizeUidArray(entry.gaUids);
  const csUids = normalizeUidArray(entry.csUids);

  const normalized = {
    id,
    submittedAt,
    kindId: String(entry.kindId || "").trim(),
    kindTitle: String(entry.kindTitle || "Mock Test").trim(),
    selectedPaperLabel: String(entry.selectedPaperLabel || "").trim(),
    questionCount: Number.isFinite(Number(entry.questionCount)) ? Number(entry.questionCount) : 0,
    durationMinutes: Number.isFinite(Number(entry.durationMinutes)) ? Number(entry.durationMinutes) : 0,
    score: Number.isFinite(Number(entry.score)) ? Number(entry.score) : 0,
    maxScore: Number.isFinite(Number(entry.maxScore)) ? Number(entry.maxScore) : 0,
    attempted: Number.isFinite(Number(entry.attempted)) ? Number(entry.attempted) : 0,
    correct: Number.isFinite(Number(entry.correct)) ? Number(entry.correct) : 0,
    incorrect: Number.isFinite(Number(entry.incorrect)) ? Number(entry.incorrect) : 0,
    unanswered: Number.isFinite(Number(entry.unanswered)) ? Number(entry.unanswered) : 0,
    bonus: Number.isFinite(Number(entry.bonus)) ? Number(entry.bonus) : 0,
    timeAnalysis: normalizeTimeAnalysis(entry.timeAnalysis, questionRecords),
    correctQuestions,
    incorrectQuestions,
    unansweredQuestions,
    bonusQuestions,
  };

  if (track) {
    normalized.track = track;
  }
  if (sectionSummary) {
    normalized.sectionSummary = sectionSummary;
  }
  if (gaUids.length > 0) {
    normalized.gaUids = gaUids;
  }
  if (csUids.length > 0) {
    normalized.csUids = csUids;
  }
  if (excludedQuestions.length > 0 || Number(entry.excluded || 0) > 0) {
    normalized.excluded = Number.isFinite(Number(entry.excluded))
      ? Math.max(excludedQuestions.length, Math.round(Number(entry.excluded)))
      : excludedQuestions.length;
    if (excludedQuestions.length > 0) {
      normalized.excludedQuestions = excludedQuestions;
    }
  }

  return normalized;
};

export const recoverMockHistoryFromBackups = (storage = getDefaultStorage()) => {
  if (!storage || typeof storage.getItem !== "function") {
    return [];
  }

  try {
    const recovered = [];
    const keys = [];
    if (typeof storage.length === "number" && typeof storage.key === "function") {
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key && key.startsWith("gate_qa_backup_")) {
          keys.push(key);
        }
      }
    } else if (typeof Object.keys === "function") {
      keys.push(...Object.keys(storage).filter((k) => k.startsWith("gate_qa_backup_")));
    }

    keys.sort((a, b) => b.localeCompare(a));

    for (const key of keys) {
      try {
        const raw = storage.getItem(key);
        if (!raw) continue;
        const snapshot = JSON.parse(raw);
        const rawMock = snapshot?.mockHistory;
        if (!rawMock) continue;
        const parsedMock = typeof rawMock === "string" ? JSON.parse(rawMock) : rawMock;
        if (Array.isArray(parsedMock)) {
          for (const entry of parsedMock) {
            if (entry && typeof entry === "object") {
              recovered.push(entry);
            }
          }
        }
      } catch {
        // Continue scanning other backup snapshots
      }
    }
    return recovered;
  } catch {
    return [];
  }
};

export const readMockTestHistory = (storage = getDefaultStorage()) => {
  if (!storage) {
    return [];
  }

  try {
    let currentEntries = [];
    const raw = storage.getItem(MOCK_TEST_HISTORY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        currentEntries = parsed;
      }
    }

    // Recover any attempts from local pre-merge snapshots that were dropped or wiped
    const backupEntries = recoverMockHistoryFromBackups(storage);
    const existingKeys = new Set(
      currentEntries
        .map((entry) => String(entry?.id || entry?.testId || entry?.submittedAt || "").trim())
        .filter(Boolean)
    );

    let hadRecovered = false;
    for (const backupEntry of backupEntries) {
      const entryKey = String(backupEntry?.id || backupEntry?.testId || backupEntry?.submittedAt || "").trim();
      if (entryKey && !existingKeys.has(entryKey)) {
        currentEntries.push(backupEntry);
        existingKeys.add(entryKey);
        hadRecovered = true;
      }
    }

    const normalized = currentEntries
      .map((entry) => normalizeAttemptEntry(entry))
      .filter(Boolean)
      .sort((left, right) => String(right.submittedAt).localeCompare(String(left.submittedAt)))
      .slice(0, MAX_MOCK_TEST_HISTORY_ENTRIES);

    if (hadRecovered && storage && typeof storage.setItem === "function") {
      writeMockTestHistory(normalized, storage);
    }

    return normalized;
  } catch {
    return [];
  }
};

export const trimMockHistoryToByteBudget = (entries = [], maxBytes = MAX_MOCK_HISTORY_BYTES) => {
  const next = Array.isArray(entries) ? [...entries] : [];
  while (next.length > 1 && measureJsonBytes(next) > maxBytes) {
    next.pop();
  }
  return next;
};

const writeMockTestHistory = (entries, storage = getDefaultStorage()) => {
  if (!storage) {
    return entries;
  }
  let candidate = trimMockHistoryToByteBudget(entries, MAX_MOCK_HISTORY_BYTES);
  while (candidate.length > 0) {
    try {
      storage.setItem(MOCK_TEST_HISTORY_STORAGE_KEY, JSON.stringify(candidate));
      return candidate;
    } catch (err) {
      if (candidate.length <= 1) {
        throw err;
      }
      candidate = candidate.slice(0, candidate.length - 1);
    }
  }
  return [];
};

export const appendMockTestHistoryEntry = (entry, storage = getDefaultStorage()) => {
  const normalizedEntry = normalizeAttemptEntry(entry);
  if (!normalizedEntry) {
    return [];
  }

  const current = readMockTestHistory(storage);
  const next = trimMockHistoryToByteBudget(
    [
      normalizedEntry,
      ...current.filter((existingEntry) => existingEntry.id !== normalizedEntry.id),
    ].slice(0, MAX_MOCK_TEST_HISTORY_ENTRIES),
    MAX_MOCK_HISTORY_BYTES
  );

  return writeMockTestHistory(next, storage);
};

export const clearMockTestHistory = (storage = getDefaultStorage()) => {
  if (!storage) {
    return;
  }
  storage.removeItem(MOCK_TEST_HISTORY_STORAGE_KEY);
};

export const buildMockAttemptHistoryEntry = ({
  attemptMeta = null,
  resultSummary = null,
  questionMetaByUid = {},
  questions = [],
  responses = {},
  submittedAt = new Date().toISOString(),
} = {}) => {
  if (!resultSummary || !resultSummary.perQuestionResult) {
    return null;
  }

  const correctQuestions = [];
  const incorrectQuestions = [];
  const unansweredQuestions = [];
  const bonusQuestions = [];
  const excludedQuestions = [];
  const gaUids = [];
  const csUids = [];
  const sectionCounters = { GA: 0, CS: 0 };

  (Array.isArray(questions) ? questions : []).forEach((question) => {
    const questionUid = String(question?.question_uid || "").trim();
    if (!questionUid) {
      return;
    }

    const result = resultSummary.perQuestionResult[questionUid];
    if (!result) {
      return;
    }

    const meta = questionMetaByUid[questionUid] || {};
    const rawSection = String(meta.section || result.section || "").trim().toUpperCase();
    const fallbackSection = rawSection === "GA" || rawSection === "CS"
      ? rawSection
      : (questionUid.startsWith("APT-") || question?.subjectSlug === "ga" ? "GA" : "CS");
    sectionCounters[fallbackSection] += 1;

    if (fallbackSection === "GA") {
      gaUids.push(questionUid);
    } else {
      csUids.push(questionUid);
    }

    const subjectLabel = question?.subjectLabel || question?.subject || (fallbackSection === "GA" ? "General Aptitude" : "");
    const subtopicLabel = question?.subtopics?.[0]?.label || "";
    const resolvedOrderIndex = meta.orderIndex || result.orderIndex;
    const rawResponse = result.response !== undefined ? result.response : responses?.[questionUid];

    const record = normalizeQuestionRecord({
      questionUid,
      label: normalizeQuestionLabel({
        questionUid,
        section: fallbackSection,
        orderIndex: resolvedOrderIndex,
        fallbackOrder: sectionCounters[fallbackSection],
      }),
      section: rawSection === "GA" || rawSection === "CS" ? rawSection : fallbackSection,
      orderIndex: resolvedOrderIndex,
      type: meta.type || result.type,
      scoreDelta: result.scoreDelta,
      timeSpentSeconds: result.timeSpentSeconds,
      userResponse: result.answered ? rawResponse : undefined,
      marks: meta.marks ?? result.marks,
      negativeMarks: meta.negativeMarks ?? result.negativeMarks,
      bonusReason: result.bonusReason || meta.bonusReason || question?.bonusReason || undefined,
      subjectLabel,
      subtopicLabel,
    });

    if (!record) {
      return;
    }

    if (result.status === "excluded" || result.excluded) {
      excludedQuestions.push(record);
      return;
    }

    if (result.status === "bonus") {
      bonusQuestions.push(record);
      return;
    }

    if (result.correct) {
      correctQuestions.push(record);
      return;
    }

    if (!result.answered) {
      unansweredQuestions.push(record);
      return;
    }

    incorrectQuestions.push(record);
  });

  const resolvedTrack = normalizeTrackValue(
    attemptMeta?.track || resolveCoreSectionTrack({ questions, attemptMeta })
  );

  return normalizeAttemptEntry({
    id: `${submittedAt}:${String(attemptMeta?.kindId || "mock").trim()}:${questions.length}`,
    submittedAt,
    kindId: String(attemptMeta?.kindId || "mock").trim(),
    kindTitle: String(attemptMeta?.kindTitle || "Mock Test").trim(),
    selectedPaperLabel: String(attemptMeta?.selectedPaperLabel || "").trim(),
    questionCount: Number(attemptMeta?.questionCount || questions.length || 0),
    durationMinutes: Number(attemptMeta?.durationMinutes || 0),
    track: resolvedTrack,
    sectionSummary: resultSummary.sectionSummary,
    gaUids,
    csUids,
    score: resultSummary.score,
    maxScore: resultSummary.maxScore,
    attempted: resultSummary.attempted,
    correct: resultSummary.correct,
    incorrect: resultSummary.incorrect,
    unanswered: resultSummary.unanswered,
    bonus: resultSummary.bonus || 0,
    excluded: resultSummary.excluded || excludedQuestions.length,
    timeAnalysis: resultSummary.timeAnalysis,
    correctQuestions,
    incorrectQuestions,
    unansweredQuestions,
    bonusQuestions,
    excludedQuestions,
  });
};
