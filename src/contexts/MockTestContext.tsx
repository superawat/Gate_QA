// @ts-nocheck
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useFilterActions, useFilterState } from "./FilterContext";
import { AnswerService } from "../services/AnswerService";
import { AptitudeQuestionService } from "../services/AptitudeQuestionService";
import { BranchQuestionService } from "../services/BranchQuestionService";
import { DaQuestionService } from "../services/DaQuestionService";
import { MockCatalogService } from "../services/MockCatalogService";
import { QuestionService } from "../services/QuestionService";
import { IsroQuestionService } from "../services/IsroQuestionService";
import { UgcnetQuestionService } from "../services/UgcnetQuestionService";
import {
  MOCK_AUTO_AWARD_TYPES,
  MOCK_OBJECTIVE_TYPES,
  buildMockResultSummary,
  getNegativeMarksForQuestion,
  hasMeaningfulResponse,
  isTechnicalMockQuestion,
  normalizeMockAutoAwardType,
  normalizeMockTimeSpentSeconds,
  normalizeMockType,
  validateMockQuestionForPool,
} from "../utils/mockTest";
import { getQuestionTrack, isDaQuestion, isIsroQuestion, isUgcnetQuestion } from "../utils/examTrack";
import { resolveQuestionType } from "../utils/questionTypeResolution.js";
import { countStructuredEmbeddedOptions } from "../utils/stripEmbeddedOptions";
import { appendMockTestHistoryEntry, buildMockAttemptHistoryEntry } from "../utils/mockTestHistory";
import { reconstructMockAttemptReviewData } from "../utils/mockHistoryReview";
import {
  APTITUDE_PROGRESS_STORAGE_KEY,
  DA_PROGRESS_STORAGE_KEY,
  ISRO_PROGRESS_STORAGE_KEY,
  PRACTICE_PROGRESS_STORAGE_KEY,
  UGCNET_PROGRESS_STORAGE_KEY,
  recordPracticeAttempt,
} from "../utils/practiceProgress";
import { enqueueChange } from "../utils/syncQueue";
import { readBranchPreferences, BRANCH_PREFERENCE_EVENT } from "../utils/branchPreference";
import { readAptitudeEnabled, APTITUDE_ENABLED_CHANGE_EVENT } from "../utils/aptitudePreference";

export const MockTestContext = createContext();
export const MockTimerContext = createContext({ timeLeft: 0 });

export const TOTAL_MOCK_TIME_SECONDS = 3 * 60 * 60;
export const ATTEMPT_STORAGE_KEY = "gateqa_mock_attempt_v1";
export const ATTEMPT_BACKUP_KEY = "gateqa_mock_attempt_backup_v1";
const APTITUDE_UID_PREFIX = "APT-";
const APTITUDE_MOCK_ORDER_OFFSET = 100000;
const VALID_MOCK_TYPES = new Set([
  ...MOCK_OBJECTIVE_TYPES.map((t) => String(t || "").toUpperCase()),
  ...MOCK_AUTO_AWARD_TYPES.map((t) => String(t || "").toUpperCase()),
  "MCQ", "MSQ", "NAT", "MULTI_NAT", "MULTI_BLANK_NAT", "MARKS_TO_ALL", "MTA", "AMBIGUOUS", "SUBJECTIVE"
]);

export const isValidStoredAttempt = (payload) => {
  if (!payload || typeof payload !== "object") {
    return false;
  }
  if (payload.status && payload.status !== "active") {
    return false;
  }
  const savedAt = Number(payload.savedAt) || 0;
  const configuredDuration = Number(payload.meta?.durationSeconds) || TOTAL_MOCK_TIME_SECONDS;
  const maxStaleAge = configuredDuration * 2 * 1000;
  const isRealTimestamp = savedAt > 1_000_000_000_000;
  if (isRealTimestamp && Date.now() - savedAt > maxStaleAge) {
    return false;
  }
  const hasGa = Array.isArray(payload.gaUids) && payload.gaUids.length > 0;
  const hasCs = Array.isArray(payload.csUids) && payload.csUids.length > 0;
  const hasLegacy = Array.isArray(payload.questionUids) && payload.questionUids.length > 0;
  return hasGa || hasCs || hasLegacy;
};

export const isValidEmbeddedQuestion = (q) => {
  if (!q || typeof q !== "object") {
    return false;
  }
  const uid = String(q.question_uid || "").trim();
  if (!uid) {
    return false;
  }
  const rawType = String(q.type || q?.answerMeta?.type || "").toUpperCase().trim();
  if (rawType && !VALID_MOCK_TYPES.has(rawType)) {
    return false;
  }
  if (q.autoAwarded || q.unavailable || q.paperBonus) {
    return true;
  }
  const questionContent = String(q.question || q.preview || q.searchText || "").trim();
  const hasContent = questionContent.length > 0;
  const hasOptions = Array.isArray(q.options) && q.options.length > 0;
  const hasNormalizedOptions = Array.isArray(q.normalizedOptions) && q.normalizedOptions.length > 0;
  return hasContent || hasOptions || hasNormalizedOptions;
};

export const readAttemptStorage = () => {
  if (typeof window === "undefined") {
    return null;
  }

  const parseCandidate = (raw) => {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      return isValidStoredAttempt(parsed) ? parsed : null;
    } catch {
      return null;
    }
  };

  let localAttempt = null;
  let sessionAttempt = null;
  let backupAttempt = null;

  try {
    localAttempt = parseCandidate(window.localStorage?.getItem(ATTEMPT_STORAGE_KEY));
  } catch (error) {
    console.warn(`[MockTest] readAttemptStorage localStorage error: code=${error?.code || error?.name || ""}`);
  }
  try {
    sessionAttempt = parseCandidate(window.sessionStorage?.getItem(ATTEMPT_STORAGE_KEY));
  } catch (error) {
    console.warn(`[MockTest] readAttemptStorage sessionStorage error: code=${error?.code || error?.name || ""}`);
  }
  try {
    backupAttempt = parseCandidate(window.localStorage?.getItem(ATTEMPT_BACKUP_KEY));
  } catch (error) {
    console.warn(`[MockTest] readAttemptStorage backup error: code=${error?.code || error?.name || ""}`);
  }

  const candidates = [sessionAttempt, localAttempt, backupAttempt].filter(Boolean);
  if (candidates.length === 0) {
    return null;
  }

  // Sort candidates: highest savedAt timestamp first, then richest response count
  candidates.sort((a, b) => {
    const timeA = Number(a?.savedAt) || 0;
    const timeB = Number(b?.savedAt) || 0;
    if (timeA !== timeB) {
      return timeB - timeA;
    }
    const respCountA = Object.keys(a?.responses || {}).length;
    const respCountB = Object.keys(b?.responses || {}).length;
    return respCountB - respCountA;
  });

  return candidates[0] || null;
};

export const writeAttemptStorage = (payload) => {
  if (typeof window === "undefined" || !payload || typeof payload !== "object") {
    return;
  }

  const safePayload = {
    ...payload,
    savedAt: payload.savedAt || Date.now(),
  };

  const serialize = (data) => {
    try {
      return JSON.stringify(data);
    } catch {
      return null;
    }
  };

  const serialized = serialize(safePayload);
  if (!serialized) {
    return;
  }

  // Strip oversized attributes if storage quota errors occur without corrupting content
  const createLightweightPayload = () => ({
    ...safePayload,
    questions: Array.isArray(safePayload.questions)
      ? safePayload.questions.map((q) => {
          let cleanQuestion = String(q?.question || "");
          if (cleanQuestion.length > 20000) {
            cleanQuestion = cleanQuestion.slice(0, 10000);
          }
          return {
            question_uid: q.question_uid,
            title: q.title,
            subject: q.subject,
            subjectSlug: q.subjectSlug,
            question: cleanQuestion,
            normalizedOptions: q.normalizedOptions,
            options: q.options,
            type: q.type,
            exam: q.exam,
            marks: q.marks,
            negativeMarks: q.negativeMarks,
          };
        })
      : [],
  });

  // Attempt backup rotation to localStorage before overwriting a different attempt
  try {
    const existingRaw = window.localStorage?.getItem(ATTEMPT_STORAGE_KEY);
    if (existingRaw) {
      const existingParsed = JSON.parse(existingRaw);
      if (existingParsed && typeof existingParsed === "object" && existingParsed.savedAt !== safePayload.savedAt) {
        const getAttemptUidsKey = (attempt) => {
          const ga = Array.isArray(attempt?.gaUids) ? attempt.gaUids.join(",") : "";
          const cs = Array.isArray(attempt?.csUids) ? attempt.csUids.join(",") : "";
          const legacy = Array.isArray(attempt?.questionUids) ? attempt.questionUids.join(",") : "";
          return `${ga}::${cs}::${legacy}`;
        };
        const isSameSession = getAttemptUidsKey(existingParsed) === getAttemptUidsKey(safePayload);
        if (!isSameSession) {
          window.localStorage?.setItem(ATTEMPT_BACKUP_KEY, existingRaw);
        }
      }
    }
  } catch {}

  // Write to localStorage with fallback
  try {
    window.localStorage?.setItem(ATTEMPT_STORAGE_KEY, serialized);
  } catch (error) {
    console.warn(`[MockTest] LocalStorage write failed: code=${error?.code || error?.name || ""}, msg=${error?.message || error}`);
    try {
      const lightweight = createLightweightPayload();
      const lightSerialized = serialize(lightweight);
      if (lightSerialized) {
        window.localStorage?.setItem(ATTEMPT_STORAGE_KEY, lightSerialized);
      }
    } catch (fallbackError) {
      console.warn(`[MockTest] LocalStorage fallback write failed: code=${fallbackError?.code || fallbackError?.name || ""}`);
    }
  }

  // Write to sessionStorage with fallback
  try {
    window.sessionStorage?.setItem(ATTEMPT_STORAGE_KEY, serialized);
  } catch (error) {
    console.warn(`[MockTest] SessionStorage write failed: code=${error?.code || error?.name || ""}, msg=${error?.message || error}`);
    try {
      const lightweight = createLightweightPayload();
      const lightSerialized = serialize(lightweight);
      if (lightSerialized) {
        window.sessionStorage?.setItem(ATTEMPT_STORAGE_KEY, lightSerialized);
      }
    } catch (fallbackError) {
      console.warn(`[MockTest] SessionStorage fallback write failed: code=${fallbackError?.code || fallbackError?.name || ""}`);
    }
  }
};

export const clearAttemptStorage = () => {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage?.removeItem(ATTEMPT_STORAGE_KEY);
    window.localStorage?.removeItem(ATTEMPT_BACKUP_KEY);
  } catch {}
  try {
    window.sessionStorage?.removeItem(ATTEMPT_STORAGE_KEY);
  } catch {}
};

export const clearMockAttemptStorage = clearAttemptStorage;
export const readMockAttemptStorage = readAttemptStorage;
export const writeMockAttemptStorage = writeAttemptStorage;

export const hasActiveAttemptInStorage = () => {
  const attempt = readAttemptStorage();
  if (!attempt || typeof attempt !== "object") {
    return false;
  }
  const hasGa = Array.isArray(attempt.gaUids) && attempt.gaUids.length > 0;
  const hasCs = Array.isArray(attempt.csUids) && attempt.csUids.length > 0;
  const hasLegacy = Array.isArray(attempt.questionUids) && attempt.questionUids.length > 0;
  return hasGa || hasCs || hasLegacy;
};

const STATUS = {
  NOT_VISITED: "not_visited",
  NOT_ANSWERED: "not_answered",
  ANSWERED: "answered",
  MARKED_FOR_REVIEW: "review",
  ANSWERED_AND_MARKED_FOR_REVIEW: "review_answered",
};

const VALID_STATUSES = new Set(Object.values(STATUS));

const isAptitudeQuestionUid = (uid = "") => String(uid || "").startsWith(APTITUDE_UID_PREFIX);

const isGaQuestion = (question = {}) => {
  if (isAptitudeQuestionUid(question?.question_uid)) {
    return true;
  }
  if (isTechnicalMockQuestion(question)) {
    return false;
  }
  const tags = Array.isArray(question?.tags) ? question.tags.map((t) => String(t || "").toLowerCase()) : [];
  return question.section === "GA" || question.subject === "General Aptitude" || tags.includes("general-aptitude");
};

const clampToRange = (value, min, max) => Math.max(min, Math.min(max, value));

const parseInteger = (value, fallback = 0) => {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const parseStrictCount = (value) => {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }
  return parsed;
};

const parsePositiveTimeSeconds = (value, fallback = TOTAL_MOCK_TIME_SECONDS) => {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
};

const normalizeUid = (value) => String(value || "").trim();

const resolveAptitudeMarks = (question = {}) => {
  const directMarks = Number(question?.marks);
  const metaMarks = Number(question?.answerMeta?.marks);
  if (Number.isFinite(directMarks) && directMarks > 0) {
    return directMarks;
  }
  if (Number.isFinite(metaMarks) && metaMarks > 0) {
    return metaMarks;
  }
  return 1;
};

const resolveAptitudeNegativeMarks = (question = {}, type = "MCQ", marks = 1) => {
  const directNegative = Number(question?.negativeMarks);
  const metaNegative = Number(question?.answerMeta?.negativeMarks);
  if (Number.isFinite(directNegative) && directNegative >= 0) {
    return directNegative;
  }
  if (Number.isFinite(metaNegative) && metaNegative >= 0) {
    return metaNegative;
  }
  return type === "MCQ" ? (Number(marks) >= 2 ? 0.6666666667 : 0.3333333333) : 0;
};

const uniqueUidList = (uids = []) => {
  const seen = new Set();
  const ordered = [];
  uids.forEach((rawUid) => {
    const uid = normalizeUid(rawUid);
    if (!uid || seen.has(uid)) {
      return;
    }
    seen.add(uid);
    ordered.push(uid);
  });
  return ordered;
};

const normalizeQuestionList = (questions = []) => {
  const seen = new Set();
  const ordered = [];
  (Array.isArray(questions) ? questions : []).forEach((question) => {
    const uid = normalizeUid(question?.question_uid);
    if (!uid || seen.has(uid)) {
      return;
    }
    seen.add(uid);
    ordered.push(question);
  });
  return ordered;
};

const buildAptitudeMockMetaByUid = (questions = []) => (
  Object.fromEntries(
    normalizeQuestionList(questions).map((question, index) => {
      const uid = normalizeUid(question?.question_uid);
      const type = normalizeMockType(question?.answerMeta?.type || question?.type || "MCQ");
      const marks = resolveAptitudeMarks(question);
      return [uid, {
        questionUid: uid,
        section: "GA",
        type,
        marks,
        negativeMarks: resolveAptitudeNegativeMarks(question, type, marks),
        yearSetKey: null,
        orderIndex: APTITUDE_MOCK_ORDER_OFFSET + index + 1,
        scorable: true,
        paperReady: true,
        source: "aptitude",
      }];
    })
  )
);

const buildFallbackMockMetaByUid = (questions = []) => {
  const metaMap = {};
  normalizeQuestionList(questions).forEach((question) => {
    const uid = normalizeUid(question?.question_uid);
    if (!uid) return;

    const answerRecord = AnswerService.getAnswerForQuestion(question);
    const tags = Array.isArray(question?.tags) ? question.tags.map((t) => String(t || "").toLowerCase()) : [];
    const options = QuestionService.getNormalizedOptions(question);
    const typeResolution = resolveQuestionType({
      candidates: [
        { source: "answer_record", type: answerRecord?.type },
        { source: "answer_meta", type: question?.answer_meta?.type },
        { source: "answerMeta", type: question?.answerMeta?.type },
        { source: "question.type", type: question?.type },
      ],
      optionCount: options.length,
      conflictOptionCount: Math.max(
        QuestionService.normalizeQuestionOptionsFromRaw(question?.options || []).length,
        countStructuredEmbeddedOptions(question?.question || ""),
      ),
      answer: answerRecord?.answer ?? question?.answer_meta?.answer ?? question?.answerMeta?.answer,
    });
    const type = typeResolution.type;
    const isTechnical = isTechnicalMockQuestion(question);
    const isGa = !isTechnical && (
      question?.subjectSlug === "ga"
      || question?.subject === "General Aptitude"
      || tags.includes("general-aptitude")
      || uid.startsWith("APT-")
    );
    const section = isGa ? "GA" : "CS";
    const directMarks = Number(question?.marks);
    const metaMarks = Number(question?.answerMeta?.marks);
    const marks = (Number.isFinite(directMarks) && directMarks > 0)
      ? directMarks
      : ((Number.isFinite(metaMarks) && metaMarks > 0)
        ? metaMarks
        : (tags.includes("two-marks") || tags.includes("2-marks") ? 2 : 1));
    const directNeg = Number(question?.negativeMarks);
    const metaNeg = Number(question?.answerMeta?.negativeMarks);
    const negativeMarks = (Number.isFinite(directNeg) && directNeg >= 0)
      ? directNeg
      : ((Number.isFinite(metaNeg) && metaNeg >= 0)
        ? metaNeg
        : getNegativeMarksForQuestion(type, marks));
    const isAuto = Boolean(normalizeMockAutoAwardType(type));
    const scorable = Boolean(
      question?.scorable === true
      || isAuto
      || (normalizeMockType(type) && (answerRecord || question?.answerMeta || (Array.isArray(question?.options) && question.options.length > 0) || (Array.isArray(question?.normalizedOptions) && question.normalizedOptions.length > 0)))
    );

    metaMap[uid] = {
      questionUid: uid,
      yearSetKey: question?.yearSetKey || null,
      yearSetIdentity: question?.yearSetIdentity || null,
      orderIndex: null,
      section,
      title: String(question?.title || "").trim(),
      type,
      typeResolutionIssues: typeResolution.issues,
      marks,
      negativeMarks,
      paperReady: false,
      scorable,
      autoAwarded: isAuto,
      source: "runtime_fallback",
    };
  });
  return metaMap;
};

const normalizeSectionQuestions = (gaQuestions = [], csQuestions = []) => {
  const seen = new Set();

  const ga = normalizeQuestionList(gaQuestions).filter((question) => {
    const uid = normalizeUid(question?.question_uid);
    if (seen.has(uid)) {
      return false;
    }
    seen.add(uid);
    return true;
  });

  const cs = normalizeQuestionList(csQuestions).filter((question) => {
    const uid = normalizeUid(question?.question_uid);
    if (seen.has(uid)) {
      return false;
    }
    seen.add(uid);
    return true;
  });

  return { ga, cs };
};

const splitBySection = (questions = []) => {
  const ga = [];
  const cs = [];
  normalizeQuestionList(questions).forEach((question) => {
    if (isGaQuestion(question)) {
      ga.push(question);
    } else {
      cs.push(question);
    }
  });
  return { ga, cs };
};

const buildInitialQuestionStates = (orderedUids = [], activeUid = "") => {
  const states = {};
  orderedUids.forEach((uid) => {
    states[uid] = uid === activeUid ? STATUS.NOT_ANSWERED : STATUS.NOT_VISITED;
  });
  return states;
};

const sanitizeResponses = (rawResponses = {}, uidSet = new Set()) => {
  const next = {};
  if (!rawResponses || typeof rawResponses !== "object") {
    return next;
  }
  Object.entries(rawResponses).forEach(([uid, value]) => {
    if (uidSet.has(uid)) {
      next[uid] = value;
    }
  });
  return next;
};

const sanitizeQuestionTimeSpent = (rawTimeSpent = {}, uidSet = new Set()) => {
  const next = {};
  if (!rawTimeSpent || typeof rawTimeSpent !== "object") {
    return next;
  }

  Object.entries(rawTimeSpent).forEach(([uid, value]) => {
    if (!uidSet.has(uid)) {
      return;
    }
    const seconds = normalizeMockTimeSpentSeconds(value);
    if (seconds > 0) {
      next[uid] = seconds;
    }
  });
  return next;
};

const sanitizeQuestionStates = (rawStates = {}, orderedUids = [], activeUid = "") => {
  const fallback = buildInitialQuestionStates(orderedUids, activeUid);
  if (!rawStates || typeof rawStates !== "object") {
    return fallback;
  }

  orderedUids.forEach((uid) => {
    const candidate = rawStates[uid];
    fallback[uid] = VALID_STATUSES.has(candidate) ? candidate : fallback[uid];
  });
  return fallback;
};

const getValidStartSection = (candidateSection, sectionUids) => {
  if (candidateSection === "CS" && sectionUids.CS.length > 0) {
    return "CS";
  }
  if (sectionUids.GA.length > 0) {
    return "GA";
  }
  if (sectionUids.CS.length > 0) {
    return "CS";
  }
  return "GA";
};

const getCurrentUidFromSectionState = (sectionUids, sectionIndexes, activeSection) => {
  const currentSection = activeSection === "CS" ? "CS" : "GA";
  const uids = sectionUids[currentSection] || [];
  if (uids.length === 0) {
    return null;
  }
  const index = clampToRange(sectionIndexes[currentSection] || 0, 0, uids.length - 1);
  return uids[index] || null;
};

const getSectionUidList = (sectionUids, section) => (
  section === "CS" ? sectionUids.CS : sectionUids.GA
);

const getClampedSectionIndex = (sectionUids, sectionIndexes, section) => {
  const uids = getSectionUidList(sectionUids, section);
  if (uids.length === 0) {
    return 0;
  }
  return clampToRange(sectionIndexes[section] || 0, 0, uids.length - 1);
};

const hasValidMockQuestionForPool = (question = null, questionMetaByUid = {}) => {
  const uid = normalizeUid(question?.question_uid);
  if (!uid) {
    return false;
  }

  return validateMockQuestionForPool({
    question,
    questionMeta: questionMetaByUid[uid] || null,
    answerRecord: AnswerService.getAnswerForQuestion(question),
  }).valid;
};

const serializeEmbeddedAttemptQuestion = (q = {}) => ({
  question_uid: q.question_uid,
  title: q.title,
  subject: q.subject,
  subjectLabel: q.subjectLabel,
  subjectSlug: q.subjectSlug,
  track: q.track,
  detailShardKey: q.detailShardKey,
  subtopics: Array.isArray(q.subtopics) ? q.subtopics.slice(0, 2) : undefined,
  question: q.question,
  normalizedOptions: q.normalizedOptions,
  options: q.options,
  type: q.type,
  exam: q.exam,
  marks: q.marks,
  negativeMarks: q.negativeMarks,
  ...(q.autoAwarded ? { autoAwarded: true } : {}),
  ...(q.bonusReason ? { bonusReason: q.bonusReason } : {}),
  ...(q.unavailable ? { unavailable: true } : {}),
  ...(q.paperBonus ? { paperBonus: true } : {}),
  ...(q.answerMeta ? { answerMeta: q.answerMeta } : (q.answer_meta ? { answerMeta: q.answer_meta } : {})),
});

const restoreEmbeddedQuestionWithCatalogType = (question, catalogQuestionMetaByUid = {}) => {
  if (!question || typeof question !== "object") return question;
  const catalogMeta = catalogQuestionMetaByUid[normalizeUid(question.question_uid)];
  if (!catalogMeta?.scorable || !catalogMeta?.type) return question;
  const embeddedAnswer = question.answerMeta || question.answer_meta || null;
  const catalogType = String(catalogMeta.type || "").trim().toUpperCase();
  const questionType = String(question.type || "").trim().toUpperCase();
  const answerType = String(embeddedAnswer?.type || "").trim().toUpperCase();
  const hasTypeConflict = Boolean(
    (questionType && questionType !== catalogType)
    || (answerType && answerType !== catalogType)
  );
  return {
    ...question,
    type: catalogMeta.type,
    ...(hasTypeConflict ? { answer_meta: undefined, answerMeta: undefined } : {}),
    typeResolutionIssues: [],
  };
};

const reconcileQuestionStatesWithResponses = (
  questionStates,
  responses,
  orderedUids,
  questionMetaByUid
) => {
  const nextStates = { ...questionStates };

  orderedUids.forEach((uid) => {
    const type = questionMetaByUid[uid]?.type || "";
    const answered = hasMeaningfulResponse(responses[uid], type);
    if (!answered && nextStates[uid] === STATUS.ANSWERED) {
      nextStates[uid] = STATUS.NOT_ANSWERED;
    }
    if (!answered && nextStates[uid] === STATUS.ANSWERED_AND_MARKED_FOR_REVIEW) {
      nextStates[uid] = STATUS.MARKED_FOR_REVIEW;
    }
  });

  return nextStates;
};

const updateQuestionStateForResponse = (prevStates, uid, response, questionMetaByUid) => {
  const currentStatus = prevStates[uid];
  const type = questionMetaByUid[uid]?.type || "";
  const answered = hasMeaningfulResponse(response, type);

  if (currentStatus === STATUS.ANSWERED && !answered) {
    return { ...prevStates, [uid]: STATUS.NOT_ANSWERED };
  }

  if (currentStatus === STATUS.ANSWERED_AND_MARKED_FOR_REVIEW && !answered) {
    return { ...prevStates, [uid]: STATUS.MARKED_FOR_REVIEW };
  }

  if (currentStatus === STATUS.MARKED_FOR_REVIEW && answered) {
    return { ...prevStates, [uid]: STATUS.ANSWERED_AND_MARKED_FOR_REVIEW };
  }

  return prevStates;
};

export const MockTestProvider = ({ children }) => {
  const { allQuestions, mockEligibleQuestions } = useFilterState();
  const baseMockQuestions = mockEligibleQuestions ?? allQuestions;
  const { markQuestionsSolved } = useFilterActions();
  const [catalog, setCatalog] = useState(() => MockCatalogService.catalog);
  const [catalogLoading, setCatalogLoading] = useState(() => !MockCatalogService.loaded);
  const [catalogError, setCatalogError] = useState(() => MockCatalogService.loadError || "");
  const [aptitudeQuestions, setAptitudeQuestions] = useState(() => (
    AptitudeQuestionService.loaded ? normalizeQuestionList(AptitudeQuestionService.questions) : []
  ));
  const [aptitudeMockLoading, setAptitudeMockLoading] = useState(() => (
    !AptitudeQuestionService.loaded && readAptitudeEnabled()
  ));
  const [aptitudeMockError, setAptitudeMockError] = useState(() => AptitudeQuestionService.loadError || "");
  const [daQuestions, setDaQuestions] = useState(() => (
    DaQuestionService.loaded ? normalizeQuestionList(DaQuestionService.questions) : []
  ));
  const [daMockLoading, setDaMockLoading] = useState(() => (
    !DaQuestionService.loaded && readBranchPreferences().selectedBranches.includes("da")
  ));
  const [daMockError, setDaMockError] = useState(() => DaQuestionService.loadError || "");
  const [branchQuestions, setBranchQuestions] = useState(() => {
    const prefs = readBranchPreferences();
    const active = ["ec", "ee", "me", "ce"].filter((b) => prefs.selectedBranches.includes(b));
    return normalizeQuestionList(active.flatMap((b) => BranchQuestionService.getQuestions(b)));
  });
  const [branchMockLoading, setBranchMockLoading] = useState(() => {
    const prefs = readBranchPreferences();
    const active = ["ec", "ee", "me", "ce"].filter((b) => prefs.selectedBranches.includes(b));
    return active.some((b) => !BranchQuestionService.isLoaded(b));
  });
  const [branchMockError, setBranchMockError] = useState("");

  const [testActive, setTestActive] = useState(false);
  const [testSubmitted, setTestSubmitted] = useState(false);

  const [questions, setQuestions] = useState([]);
  const [sectionQuestionUids, setSectionQuestionUids] = useState({ GA: [], CS: [] });
  const [sectionIndexes, setSectionIndexes] = useState({ GA: 0, CS: 0 });
  const [currentSection, setCurrentSectionState] = useState("GA");

  const [responses, setResponses] = useState({});
  const [questionStates, setQuestionStates] = useState({});
  const [questionTimeSpent, setQuestionTimeSpent] = useState({});
  const [timeLeft, setTimeLeft] = useState(TOTAL_MOCK_TIME_SECONDS);
  const [attemptMeta, setAttemptMeta] = useState(null);
  const [attemptError, setAttemptError] = useState("");
  const [resultSummary, setResultSummary] = useState(null);

  const timerRef = useRef(null);
  const timeLeftRef = useRef(timeLeft);
  timeLeftRef.current = timeLeft;
  const lastTickRef = useRef(Date.now());
  const activeTimingUidRef = useRef(null);
  const hasAttemptRestoreRun = useRef(false);
  const finalizedRef = useRef(false);
  const liveAttemptRef = useRef({
    questions: [],
    responses: {},
    questionTimeSpent: {},
    questionMetaByUid: {},
    attemptMeta: null,
  });
  const lastStateFingerprintRef = useRef("");
  const lastStorageWriteRef = useRef(0);

  const [answersLoaded, setAnswersLoaded] = useState(() => AnswerService.loaded);

  useEffect(() => {
    if (AnswerService.loaded) {
      setAnswersLoaded(true);
      return;
    }
    const unsubscribe = AnswerService.subscribe(() => {
      setAnswersLoaded(AnswerService.loaded);
    });
    return unsubscribe;
  }, []);

  const catalogQuestionMetaByUid = useMemo(
    () => (catalog?.byQuestionUid && typeof catalog.byQuestionUid === "object" ? catalog.byQuestionUid : {}),
    [catalog]
  );
  const aptitudeQuestionMetaByUid = useMemo(
    () => buildAptitudeMockMetaByUid(aptitudeQuestions),
    [aptitudeQuestions]
  );
  const mockQuestionPool = useMemo(
    () => normalizeQuestionList([...baseMockQuestions, ...aptitudeQuestions, ...daQuestions, ...branchQuestions]),
    [baseMockQuestions, aptitudeQuestions, daQuestions, branchQuestions]
  );
  const fallbackQuestionMetaByUid = useMemo(
    () => buildFallbackMockMetaByUid(mockQuestionPool),
    [mockQuestionPool, answersLoaded]
  );
  const paperModeMetaByUid = useMemo(() => {
    const base = {
      ...catalogQuestionMetaByUid,
      ...aptitudeQuestionMetaByUid,
    };
    const runtimeBonusByUid = attemptMeta?.runtimeBonusByUid && typeof attemptMeta.runtimeBonusByUid === "object"
      ? attemptMeta.runtimeBonusByUid
      : {};
    const promoted = {};
    Object.entries(base).forEach(([uid, meta]) => {
      if (meta?.paperBonus || meta?.autoAwarded || runtimeBonusByUid[uid]) {
        const override = runtimeBonusByUid[uid] || {};
        promoted[uid] = {
          ...meta,
          ...override,
          autoAwarded: true,
          negativeMarks: 0,
          bonusReason: override.bonusReason || meta?.bonusReason || "mock_data_issue",
        };
      } else {
        promoted[uid] = meta;
      }
    });
    Object.entries(runtimeBonusByUid).forEach(([uid, override]) => {
      if (!promoted[uid]) {
        promoted[uid] = {
          questionUid: uid,
          ...override,
          autoAwarded: true,
          negativeMarks: 0,
        };
      }
    });
    return promoted;
  }, [aptitudeQuestionMetaByUid, attemptMeta?.runtimeBonusByUid, catalogQuestionMetaByUid]);

  const questionMetaByUid = useMemo(() => {
    if (attemptMeta?.kindId === "paper_mode") {
      return paperModeMetaByUid;
    }
    return {
      ...fallbackQuestionMetaByUid,
      ...catalogQuestionMetaByUid,
      ...aptitudeQuestionMetaByUid,
    };
  }, [aptitudeQuestionMetaByUid, attemptMeta?.kindId, catalogQuestionMetaByUid, fallbackQuestionMetaByUid, paperModeMetaByUid]);
  const paperCatalog = useMemo(
    () => (Array.isArray(catalog?.papers) ? catalog.papers : []),
    [catalog]
  );
  const readyPapers = useMemo(
    () => paperCatalog.filter((paper) => paper?.paperReady),
    [paperCatalog]
  );

  const questionsByUid = useMemo(
    () => new Map(questions.map((question) => [question.question_uid, question])),
    [questions]
  );

  const sectionQuestions = useMemo(
    () => ({
      GA: sectionQuestionUids.GA.map((uid) => questionsByUid.get(uid)).filter(Boolean),
      CS: sectionQuestionUids.CS.map((uid) => questionsByUid.get(uid)).filter(Boolean),
    }),
    [questionsByUid, sectionQuestionUids.CS, sectionQuestionUids.GA]
  );

  const currentSectionUids = getSectionUidList(sectionQuestionUids, currentSection);
  const currentSectionIndex = getClampedSectionIndex(sectionQuestionUids, sectionIndexes, currentSection);
  const currentQuestionUid = currentSectionUids[currentSectionIndex] || null;
  const currentQuestion = currentQuestionUid ? questionsByUid.get(currentQuestionUid) || null : null;
  const currentQuestionMeta = currentQuestionUid ? questionMetaByUid[currentQuestionUid] || null : null;
  const currentQuestionResult = currentQuestionUid
    ? resultSummary?.perQuestionResult?.[currentQuestionUid] || null
    : null;

  const currentQuestionIndex = useMemo(() => {
    if (!currentQuestionUid) {
      return -1;
    }
    return questions.findIndex((question) => question.question_uid === currentQuestionUid);
  }, [currentQuestionUid, questions]);

  useEffect(() => {
    liveAttemptRef.current = {
      ...liveAttemptRef.current,
      questions,
      responses,
      questionMetaByUid,
      attemptMeta,
    };
  }, [attemptMeta, questions, questionMetaByUid, responses]);

  useEffect(() => {
    activeTimingUidRef.current = testActive && currentQuestionUid ? currentQuestionUid : null;
  }, [currentQuestionUid, testActive]);

  useEffect(() => {
    let cancelled = false;

    const loadCatalog = async () => {
      if (MockCatalogService.loaded && MockCatalogService.catalog) {
        setCatalog(MockCatalogService.catalog);
        setCatalogError("");
        setCatalogLoading(false);
        return;
      }

      setCatalogLoading(true);
      try {
        const loadedCatalog = await MockCatalogService.init();
        if (cancelled) {
          return;
        }
        setCatalog(loadedCatalog);
        setCatalogError("");
      } catch (error) {
        if (cancelled) {
          return;
        }
        setCatalogError(error.message || "Unable to load mock catalog.");
      } finally {
        if (!cancelled) {
          setCatalogLoading(false);
        }
      }
    };

    void loadCatalog();

    const handleBranchChange = async () => {
      if (cancelled) return;
      setCatalogLoading(true);
      try {
        const loadedCatalog = await MockCatalogService.init({ force: true });
        if (cancelled) return;
        setCatalog(loadedCatalog);
        setCatalogError("");
      } catch (error) {
        if (cancelled) return;
        setCatalogError(error.message || "Unable to reload mock catalog.");
      } finally {
        if (!cancelled) setCatalogLoading(false);
      }
    };

    window.addEventListener(BRANCH_PREFERENCE_EVENT, handleBranchChange);

    return () => {
      cancelled = true;
      window.removeEventListener(BRANCH_PREFERENCE_EVENT, handleBranchChange);
    };
  }, []);

  const aptitudeLoadPromiseRef = useRef(null);

  const loadAptitudeQuestions = useCallback(async ({ force = false } = {}) => {
    if (AptitudeQuestionService.loaded && !force) {
      const normalized = normalizeQuestionList(AptitudeQuestionService.questions);
      setAptitudeQuestions(normalized);
      setAptitudeMockError("");
      setAptitudeMockLoading(false);
      return normalized;
    }

    if (aptitudeLoadPromiseRef.current) {
      return aptitudeLoadPromiseRef.current;
    }

    setAptitudeMockLoading(true);
    setAptitudeMockError("");
    const promise = (async () => {
      try {
        await AptitudeQuestionService.init();
        const normalized = normalizeQuestionList(AptitudeQuestionService.questions);
        setAptitudeQuestions(normalized);
        setAptitudeMockError("");
        return normalized;
      } catch (error) {
        setAptitudeMockError(error?.message || "Unable to load aptitude questions.");
        return [];
      } finally {
        setAptitudeMockLoading(false);
        aptitudeLoadPromiseRef.current = null;
      }
    })();

    aptitudeLoadPromiseRef.current = promise;
    return promise;
  }, []);

  // Load Aptitude questions when pre-enabled or already loaded; otherwise Special Aptitude triggers loadAptitudeQuestions() on demand.
  useEffect(() => {
    let cancelled = false;

    const loadAptitudeIfEnabled = async () => {
      if (!AptitudeQuestionService.loaded && !readAptitudeEnabled()) {
        setAptitudeMockLoading(false);
        return;
      }
      const list = await loadAptitudeQuestions();
      if (cancelled) return;
      if (Array.isArray(list) && list.length > 0) {
        setAptitudeQuestions(list);
      }
    };

    void loadAptitudeIfEnabled();

    const handleAptitudeChange = () => {
      void loadAptitudeIfEnabled();
    };
    window.addEventListener(APTITUDE_ENABLED_CHANGE_EVENT, handleAptitudeChange);

    return () => {
      cancelled = true;
      window.removeEventListener(APTITUDE_ENABLED_CHANGE_EVENT, handleAptitudeChange);
    };
  }, [loadAptitudeQuestions]);

  useEffect(() => {
    let cancelled = false;

    const loadDa = async () => {
      const prefs = readBranchPreferences();
      const isDaSelected = prefs.selectedBranches.includes("da");
      if (!isDaSelected) {
        setDaQuestions([]);
        setDaMockLoading(false);
        setDaMockError("");
        return;
      }

      if (DaQuestionService.loaded) {
        setDaQuestions(normalizeQuestionList(DaQuestionService.questions));
        setDaMockError("");
        setDaMockLoading(false);
        return;
      }

      setDaMockLoading(true);
      setDaMockError("");
      try {
        await DaQuestionService.init();
        if (cancelled) {
          return;
        }
        setDaQuestions(normalizeQuestionList(DaQuestionService.questions));
        setDaMockError("");
      } catch (error) {
        if (cancelled) {
          return;
        }
        setDaMockError(error.message || "Unable to load DA questions.");
      } finally {
        if (!cancelled) {
          setDaMockLoading(false);
        }
      }
    };

    void loadDa();

    const handleBranchChange = () => {
      void loadDa();
    };
    window.addEventListener(BRANCH_PREFERENCE_EVENT, handleBranchChange);

    return () => {
      cancelled = true;
      window.removeEventListener(BRANCH_PREFERENCE_EVENT, handleBranchChange);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadBranches = async () => {
      const prefs = readBranchPreferences();
      const activeBranches = ["ec", "ee", "me", "ce"].filter((b) => prefs.selectedBranches.includes(b));
      if (activeBranches.length === 0) {
        setBranchQuestions([]);
        setBranchMockLoading(false);
        setBranchMockError("");
        return;
      }

      const allLoaded = activeBranches.every((b) => BranchQuestionService.isLoaded(b));
      if (allLoaded) {
        const questions = activeBranches.flatMap((b) => BranchQuestionService.getQuestions(b));
        setBranchQuestions(normalizeQuestionList(questions));
        setBranchMockLoading(false);
        setBranchMockError("");
        return;
      }

      setBranchMockLoading(true);
      setBranchMockError("");
      try {
        const branchLists = await Promise.all(
          activeBranches.map((branch) => BranchQuestionService.init(branch))
        );
        if (cancelled) return;
        const allBranchQuestions = branchLists.flat();
        setBranchQuestions(normalizeQuestionList(allBranchQuestions));
        setBranchMockError("");
      } catch (error) {
        if (cancelled) return;
        setBranchMockError(error?.message || "Unable to load branch questions.");
      } finally {
        if (!cancelled) {
          setBranchMockLoading(false);
        }
      }
    };

    void loadBranches();

    const handleBranchChange = () => {
      void loadBranches();
    };
    window.addEventListener(BRANCH_PREFERENCE_EVENT, handleBranchChange);

    return () => {
      cancelled = true;
      window.removeEventListener(BRANCH_PREFERENCE_EVENT, handleBranchChange);
    };
  }, []);

  const clearAttemptStorage = useCallback(() => {
    clearMockAttemptStorage();
  }, []);

  const resetAttemptState = useCallback(() => {
    finalizedRef.current = false;
    setTestActive(false);
    setTestSubmitted(false);
    setQuestions([]);
    setSectionQuestionUids({ GA: [], CS: [] });
    setSectionIndexes({ GA: 0, CS: 0 });
    setCurrentSectionState("GA");
    setResponses({});
    setQuestionStates({});
    setQuestionTimeSpent({});
    setTimeLeft(TOTAL_MOCK_TIME_SECONDS);
    setAttemptMeta(null);
    setAttemptError("");
    setResultSummary(null);
    activeTimingUidRef.current = null;
    liveAttemptRef.current = {
      questions: [],
      responses: {},
      questionTimeSpent: {},
      questionMetaByUid,
      attemptMeta: null,
    };
    lastStateFingerprintRef.current = "";
    lastStorageWriteRef.current = 0;
  }, [questionMetaByUid]);

  const markUidVisited = useCallback((uid) => {
    if (!uid) {
      return;
    }
    setQuestionStates((prev) => {
      if (prev[uid] === STATUS.NOT_VISITED) {
        return { ...prev, [uid]: STATUS.NOT_ANSWERED };
      }
      return prev;
    });
  }, []);

  const getSectionUids = useCallback(
    (section) => getSectionUidList(sectionQuestionUids, section),
    [sectionQuestionUids.CS, sectionQuestionUids.GA]
  );

  const getSectionIndex = useCallback(
    (section) => getClampedSectionIndex(sectionQuestionUids, sectionIndexes, section),
    [sectionIndexes, sectionQuestionUids.CS, sectionQuestionUids.GA]
  );

  const restoreFromSectionedPayload = useCallback((parsedAttempt, byUid) => {
    const gaUids = uniqueUidList(parsedAttempt?.gaUids);
    const csUids = uniqueUidList(parsedAttempt?.csUids);
    const strictCounts = parsedAttempt?.meta?.strictSectionCounts;
    const requiredGa = parseStrictCount(strictCounts?.GA);
    const requiredCs = parseStrictCount(strictCounts?.CS);

    if (requiredGa !== null && gaUids.length !== requiredGa) {
      return { ok: false, reason: "ga_count_mismatch" };
    }
    if (requiredCs !== null && csUids.length !== requiredCs) {
      return { ok: false, reason: "cs_count_mismatch" };
    }
    if (gaUids.length + csUids.length === 0) {
      return { ok: false, reason: "empty_attempt" };
    }

    const isPaperMode = parsedAttempt?.meta?.kindId === "paper_mode";
    const embeddedQuestions = Array.isArray(parsedAttempt?.questions) ? parsedAttempt.questions : [];
    const embeddedMetaByUid = buildFallbackMockMetaByUid(embeddedQuestions);
    const baseEffectiveMetaByUid = isPaperMode
      ? { ...catalogQuestionMetaByUid, ...aptitudeQuestionMetaByUid }
      : { ...embeddedMetaByUid, ...fallbackQuestionMetaByUid, ...catalogQuestionMetaByUid, ...aptitudeQuestionMetaByUid };
    const runtimeBonusByUid = isPaperMode && parsedAttempt?.meta?.runtimeBonusByUid && typeof parsedAttempt.meta.runtimeBonusByUid === "object"
      ? parsedAttempt.meta.runtimeBonusByUid
      : {};
    const effectiveMetaByUid = isPaperMode
      ? Object.fromEntries(
          Object.entries({ ...baseEffectiveMetaByUid, ...runtimeBonusByUid }).map(([uid, meta]) => {
            const override = runtimeBonusByUid[uid];
            if (meta?.paperBonus || meta?.autoAwarded || override) {
              return [uid, {
                ...meta,
                ...(override || {}),
                autoAwarded: true,
                negativeMarks: 0,
              }];
            }
            return [uid, meta];
          })
        )
      : baseEffectiveMetaByUid;
    const embeddedMap = new Map(
      embeddedQuestions
        .filter((q) => isValidEmbeddedQuestion(q))
        .map((q) => [q.question_uid, q])
    );

    const seen = new Set();
    const restoredQuestions = [];
    for (const uid of [...gaUids, ...csUids]) {
      if (seen.has(uid)) {
        return { ok: false, reason: "duplicate_uid" };
      }
      seen.add(uid);
      const currentQuestion = byUid.get(uid);
      const embeddedQuestion = embeddedMap.get(uid);
      let question = null;
      if (currentQuestion && embeddedQuestion) {
        const merged = {
          ...embeddedQuestion,
          ...currentQuestion,
          question: currentQuestion.question || embeddedQuestion.question,
          options: (Array.isArray(currentQuestion.options) && currentQuestion.options.length > 0)
            ? currentQuestion.options
            : embeddedQuestion.options,
          normalizedOptions: (Array.isArray(currentQuestion.normalizedOptions) && currentQuestion.normalizedOptions.length > 0)
            ? currentQuestion.normalizedOptions
            : embeddedQuestion.normalizedOptions,
          answerMeta: currentQuestion.answerMeta || currentQuestion.answer_meta || embeddedQuestion.answerMeta || embeddedQuestion.answer_meta,
          detailed_solution: currentQuestion.detailed_solution || embeddedQuestion.detailed_solution,
          ...(embeddedQuestion.unavailable ? { unavailable: true } : {}),
          ...(embeddedQuestion.autoAwarded ? { autoAwarded: true } : {}),
          ...(embeddedQuestion.bonusReason ? { bonusReason: embeddedQuestion.bonusReason } : {}),
        };
        question = restoreEmbeddedQuestionWithCatalogType(merged, catalogQuestionMetaByUid);
      } else {
        question = currentQuestion || restoreEmbeddedQuestionWithCatalogType(embeddedQuestion, catalogQuestionMetaByUid);
      }
      if (!question) {
        return { ok: false, reason: "invalid_uid", retry: true };
      }
      const meta = effectiveMetaByUid[uid];
      const isAllowedBonus = Boolean(
        isPaperMode && (question?.autoAwarded || question?.unavailable || meta?.autoAwarded || meta?.paperBonus)
      );
      if (!isAllowedBonus && !hasValidMockQuestionForPool(question, effectiveMetaByUid) && !embeddedMap.has(uid)) {
        return { ok: false, reason: "invalid_uid" };
      }
      restoredQuestions.push(question);
    }

    const activeSection = getValidStartSection(parsedAttempt?.activeSection, { GA: gaUids, CS: csUids });
    const gaIndex = clampToRange(parseInteger(parsedAttempt?.gaIndex, 0), 0, Math.max(gaUids.length - 1, 0));
    const csIndex = clampToRange(parseInteger(parsedAttempt?.csIndex, 0), 0, Math.max(csUids.length - 1, 0));

    const currentUid = getCurrentUidFromSectionState(
      { GA: gaUids, CS: csUids },
      { GA: gaIndex, CS: csIndex },
      activeSection
    ) || gaUids[0] || csUids[0] || "";

    const orderedUids = [...gaUids, ...csUids];
    const uidSet = new Set(orderedUids);
    const restoredResponses = sanitizeResponses(parsedAttempt?.responses, uidSet);
    const restoredTimeSpent = sanitizeQuestionTimeSpent(parsedAttempt?.questionTimeSpent, uidSet);
    const restoredStates = reconcileQuestionStatesWithResponses(
      sanitizeQuestionStates(parsedAttempt?.questionStates, orderedUids, currentUid),
      restoredResponses,
      orderedUids,
      effectiveMetaByUid
    );

    return {
      ok: true,
      questions: restoredQuestions,
      sectionQuestionUids: { GA: gaUids, CS: csUids },
      sectionIndexes: { GA: gaIndex, CS: csIndex },
      activeSection,
      responses: restoredResponses,
      questionStates: restoredStates,
      questionTimeSpent: restoredTimeSpent,
      timeLeft: parsePositiveTimeSeconds(parsedAttempt?.timeLeft, TOTAL_MOCK_TIME_SECONDS),
      meta: parsedAttempt?.meta || null,
    };
  }, [questionMetaByUid]);

  const restoreFromLegacyPayload = useCallback((parsedAttempt, byUid) => {
    const questionUids = uniqueUidList(parsedAttempt?.questionUids);
    if (questionUids.length === 0) {
      return { ok: false, reason: "empty_attempt" };
    }

    const isPaperMode = parsedAttempt?.meta?.kindId === "paper_mode";
    const embeddedQuestions = Array.isArray(parsedAttempt?.questions) ? parsedAttempt.questions : [];
    const embeddedMetaByUid = buildFallbackMockMetaByUid(embeddedQuestions);
    const effectiveMetaByUid = isPaperMode
      ? { ...catalogQuestionMetaByUid, ...aptitudeQuestionMetaByUid }
      : { ...embeddedMetaByUid, ...fallbackQuestionMetaByUid, ...catalogQuestionMetaByUid, ...aptitudeQuestionMetaByUid };
    const embeddedMap = new Map(
      embeddedQuestions
        .filter((q) => isValidEmbeddedQuestion(q))
        .map((q) => [q.question_uid, q])
    );

    const restoredQuestions = questionUids
      .map((uid) => {
        const currentQuestion = byUid.get(uid);
        const embeddedQuestion = embeddedMap.get(uid);
        const question = currentQuestion || restoreEmbeddedQuestionWithCatalogType(embeddedQuestion, catalogQuestionMetaByUid);
        if (!question) return null;
        if (!hasValidMockQuestionForPool(question, effectiveMetaByUid) && !embeddedMap.has(uid)) {
          return null;
        }
        return question;
      })
      .filter(Boolean);
    if (restoredQuestions.length !== questionUids.length) {
      return { ok: false, reason: "invalid_uid" };
    }

    const split = splitBySection(restoredQuestions);
    const gaUids = split.ga.map((question) => question.question_uid);
    const csUids = split.cs.map((question) => question.question_uid);
    const activeSection = getValidStartSection(parsedAttempt?.currentSection, { GA: gaUids, CS: csUids });
    const globalIndex = parseInteger(parsedAttempt?.currentQuestionIndex, 0);
    const activeQuestion = restoredQuestions[clampToRange(globalIndex, 0, restoredQuestions.length - 1)];

    let gaIndex = 0;
    let csIndex = 0;
    if (activeQuestion?.question_uid) {
      const activeUid = activeQuestion.question_uid;
      const foundGa = gaUids.indexOf(activeUid);
      const foundCs = csUids.indexOf(activeUid);
      if (foundGa >= 0) {
        gaIndex = foundGa;
      }
      if (foundCs >= 0) {
        csIndex = foundCs;
      }
    }

    const currentUid = getCurrentUidFromSectionState(
      { GA: gaUids, CS: csUids },
      { GA: gaIndex, CS: csIndex },
      activeSection
    ) || gaUids[0] || csUids[0] || "";

    const orderedUids = [...gaUids, ...csUids];
    const uidSet = new Set(orderedUids);
    const restoredResponses = sanitizeResponses(parsedAttempt?.responses, uidSet);
    const restoredTimeSpent = sanitizeQuestionTimeSpent(parsedAttempt?.questionTimeSpent, uidSet);
    const restoredStates = reconcileQuestionStatesWithResponses(
      sanitizeQuestionStates(parsedAttempt?.questionStates, orderedUids, currentUid),
      restoredResponses,
      orderedUids,
      questionMetaByUid
    );

    return {
      ok: true,
      questions: restoredQuestions,
      sectionQuestionUids: { GA: gaUids, CS: csUids },
      sectionIndexes: { GA: gaIndex, CS: csIndex },
      activeSection,
      responses: restoredResponses,
      questionStates: restoredStates,
      questionTimeSpent: restoredTimeSpent,
      timeLeft: parsePositiveTimeSeconds(parsedAttempt?.timeLeft, TOTAL_MOCK_TIME_SECONDS),
      meta: parsedAttempt?.meta || null,
    };
  }, [questionMetaByUid]);

  useEffect(() => {
    if (typeof window === "undefined" || testActive || hasAttemptRestoreRun.current) {
      return;
    }

    const rawAttempt = readAttemptStorage();
    if (!rawAttempt) {
      clearAttemptStorage();
      hasAttemptRestoreRun.current = true;
      return;
    }

    const savedAt = Number(rawAttempt?.savedAt) || 0;
    const configuredDuration = Number(rawAttempt?.meta?.durationSeconds) || TOTAL_MOCK_TIME_SECONDS;
    const maxStaleAge = configuredDuration * 2 * 1000;
    const isRealTimestamp = savedAt > 1_000_000_000_000;
    if (isRealTimestamp && Date.now() - savedAt > maxStaleAge) {
      clearAttemptStorage();
      hasAttemptRestoreRun.current = true;
      return;
    }

    if (rawAttempt?.status && rawAttempt.status !== "active") {
      clearAttemptStorage();
      hasAttemptRestoreRun.current = true;
      return;
    }

    const allEmbeddedValid = Array.isArray(rawAttempt?.questions)
      && rawAttempt.questions.length > 0
      && rawAttempt.questions.every((q) => isValidEmbeddedQuestion(q));

    const isCatalogPending = catalogLoading || aptitudeMockLoading || daMockLoading || branchMockLoading;

    if (!allEmbeddedValid && isCatalogPending) {
      return;
    }

    try {
      const byUid = new Map(mockQuestionPool.map((question) => [question.question_uid, question]));

      const restored = Array.isArray(rawAttempt?.gaUids) || Array.isArray(rawAttempt?.csUids)
        ? restoreFromSectionedPayload(rawAttempt, byUid)
        : restoreFromLegacyPayload(rawAttempt, byUid);

      if (!restored.ok) {
        const canRetryLoading = restored.retry && (isCatalogPending || baseMockQuestions.length === 0);
        if (canRetryLoading) {
          hasAttemptRestoreRun.current = false;
          return;
        }
        hasAttemptRestoreRun.current = true;
        setAttemptError("Attempt invalid, restart mock.");
        return;
      }

      hasAttemptRestoreRun.current = true;
      finalizedRef.current = false;
      setQuestions(restored.questions);
      setSectionQuestionUids(restored.sectionQuestionUids);
      setSectionIndexes(restored.sectionIndexes);
      setCurrentSectionState(restored.activeSection);
      setResponses(restored.responses);
      setQuestionStates(restored.questionStates);
      setQuestionTimeSpent(restored.questionTimeSpent);
      setTimeLeft(restored.timeLeft);
      setAttemptMeta(restored.meta);
      setResultSummary(null);
      setTestSubmitted(false);
      setTestActive(true);
      liveAttemptRef.current = {
        ...liveAttemptRef.current,
        questions: restored.questions,
        responses: restored.responses,
        questionTimeSpent: { ...restored.questionTimeSpent },
        attemptMeta: restored.meta,
      };
      activeTimingUidRef.current = getCurrentUidFromSectionState(
        restored.sectionQuestionUids,
        restored.sectionIndexes,
        restored.activeSection
      );
      lastStateFingerprintRef.current = JSON.stringify([
        restored.activeSection,
        restored.sectionIndexes.GA,
        restored.sectionIndexes.CS,
        restored.responses,
        restored.questionStates,
        restored.meta,
      ]);
      lastStorageWriteRef.current = Date.now();
      setAttemptError("");

      // Background-rehydrate any restored Aptitude / DA / branch questions missing stem or embedded answerMeta
      const needsRestoreHydration = restored.questions.some((q) => {
        const qUid = String(q?.question_uid || "").trim();
        if (!qUid) return false;
        const missingStem = !String(q?.question || "").trim();
        const missingAnswer = !AnswerService.getAnswerForQuestion(q);
        return (qUid.startsWith(APTITUDE_UID_PREFIX) || isDaQuestion(q) || qUid.startsWith("da:") || qUid.startsWith("pp:") || ["ec", "ee", "me", "ce"].includes(String(q?.track || "").toLowerCase()))
          && (missingStem || missingAnswer);
      });
      if (needsRestoreHydration) {
        void (async () => {
          const updatedQuestions = await Promise.all(restored.questions.map(async (q) => {
            const qUid = String(q?.question_uid || "").trim();
            if (!qUid) return q;
            const missingStem = !String(q?.question || "").trim();
            const missingAnswer = !AnswerService.getAnswerForQuestion(q);
            if (!missingStem && !missingAnswer) return q;
            try {
              if (qUid.startsWith(APTITUDE_UID_PREFIX) && typeof AptitudeQuestionService.ensureQuestionDetail === "function") {
                if (!AptitudeQuestionService.loaded) await loadAptitudeQuestions();
                const idx = AptitudeQuestionService.getQuestionByUid?.(qUid) || q;
                return await AptitudeQuestionService.ensureQuestionDetail(idx) || q;
              }
              if ((isDaQuestion(q) || qUid.startsWith("da:")) && typeof DaQuestionService.ensureQuestionDetail === "function") {
                if (!DaQuestionService.loaded && typeof DaQuestionService.init === "function") await DaQuestionService.init();
                return await DaQuestionService.ensureQuestionDetail(q) || q;
              }
              const explicitTrack = String(q?.track || "").toLowerCase();
              const uidMatch = qUid.match(/^(?:pp:)?(ec|ee|me|ce):/i);
              const branchTrack = ["ec", "ee", "me", "ce"].includes(explicitTrack) ? explicitTrack : (uidMatch ? uidMatch[1].toLowerCase() : "");
              if (branchTrack && typeof BranchQuestionService.ensureQuestionDetail === "function") {
                if (!BranchQuestionService.isLoaded?.(branchTrack) && typeof BranchQuestionService.init === "function") {
                  await BranchQuestionService.init(branchTrack);
                }
                const idx = BranchQuestionService.getQuestionByUid?.(qUid) || q;
                return await BranchQuestionService.ensureQuestionDetail(idx) || q;
              }
            } catch {
              // Non-fatal fallback
            }
            return q;
          }));
          setQuestions(updatedQuestions);
        })();
      }
    } catch (error) {
      const errorCode = error?.code || error?.status || "";
      const errorMessage = error?.message || String(error) || "Unknown error";
      console.error(`[MockTest] Attempt restore failed: code=${errorCode}, msg=${errorMessage}`, error);
      hasAttemptRestoreRun.current = true;
      setAttemptError("Attempt could not be restored. Please restart the test.");
    }
  }, [
    baseMockQuestions.length,
    aptitudeMockLoading,
    catalogError,
    catalogLoading,
    daMockLoading,
    mockQuestionPool,
    restoreFromLegacyPayload,
    restoreFromSectionedPayload,
    testActive,
  ]);

  const startTest = useCallback((config = {}) => {
    if (catalogLoading || aptitudeMockLoading || daMockLoading || branchMockLoading || !catalog) {
      return false;
    }

    const hasExplicitSectioned = Object.prototype.hasOwnProperty.call(config, "gaQuestions")
      || Object.prototype.hasOwnProperty.call(config, "csQuestions");
    const hasExplicitQuestions = Object.prototype.hasOwnProperty.call(config, "questions");

    let gaQuestions = [];
    let csQuestions = [];

    if (hasExplicitSectioned) {
      const normalized = normalizeSectionQuestions(
        Array.isArray(config.gaQuestions) ? config.gaQuestions : [],
        Array.isArray(config.csQuestions) ? config.csQuestions : []
      );
      gaQuestions = normalized.ga;
      csQuestions = normalized.cs;
    } else if (hasExplicitQuestions) {
      const split = splitBySection(Array.isArray(config.questions) ? config.questions : []);
      gaQuestions = split.ga;
      csQuestions = split.cs;
    } else {
      const scorableQuestions = mockQuestionPool.filter((question) => hasValidMockQuestionForPool(question, questionMetaByUid));
      const split = splitBySection(scorableQuestions);
      gaQuestions = split.ga.slice(0, 10);
      csQuestions = split.cs.slice(0, 55);
    }

    const strictCounts = config?.meta?.strictSectionCounts || null;
    const requiredGa = parseStrictCount(strictCounts?.GA);
    const requiredCs = parseStrictCount(strictCounts?.CS);
    if (requiredGa !== null && gaQuestions.length !== requiredGa) {
      return false;
    }
    if (requiredCs !== null && csQuestions.length !== requiredCs) {
      return false;
    }

    const normalizedSections = normalizeSectionQuestions(gaQuestions, csQuestions);
    gaQuestions = normalizedSections.ga;
    csQuestions = normalizedSections.cs;

    const isPaperStart = config?.meta?.kindId === "paper_mode";
    const startRuntimeBonus = isPaperStart && config?.meta?.runtimeBonusByUid && typeof config.meta.runtimeBonusByUid === "object"
      ? config.meta.runtimeBonusByUid
      : {};
    const effectiveMetaForStart = isPaperStart
      ? Object.fromEntries(
          Object.entries({ ...catalogQuestionMetaByUid, ...aptitudeQuestionMetaByUid, ...startRuntimeBonus }).map(([uid, meta]) => {
            const override = startRuntimeBonus[uid];
            if (meta?.paperBonus || meta?.autoAwarded || override) {
              return [uid, {
                ...meta,
                ...(override || {}),
                autoAwarded: true,
                negativeMarks: 0,
              }];
            }
            return [uid, meta];
          })
        )
      : questionMetaByUid;

    const orderedQuestions = [...gaQuestions, ...csQuestions];
    if (
      orderedQuestions.length === 0
      || !orderedQuestions.every((question) => {
        const uid = normalizeUid(question?.question_uid);
        const meta = effectiveMetaForStart[uid];
        if (isPaperStart && (question?.autoAwarded || question?.unavailable || question?.paperBonus || meta?.autoAwarded || meta?.paperBonus)) {
          return Boolean(uid);
        }
        return hasValidMockQuestionForPool(question, effectiveMetaForStart);
      })
    ) {
      return false;
    }

    const safeTime = parsePositiveTimeSeconds(config?.timeSeconds, TOTAL_MOCK_TIME_SECONDS);
    const gaUids = gaQuestions.map((question) => question.question_uid);
    const csUids = csQuestions.map((question) => question.question_uid);
    const sectionUids = { GA: gaUids, CS: csUids };
    const startSection = getValidStartSection(config?.startSection, sectionUids);
    const startIndexes = { GA: 0, CS: 0 };
    const currentUid = getCurrentUidFromSectionState(sectionUids, startIndexes, startSection);
    const initialQuestionStates = buildInitialQuestionStates([...gaUids, ...csUids], currentUid || "");

    setQuestions(orderedQuestions);
    setSectionQuestionUids(sectionUids);
    setSectionIndexes(startIndexes);
    setCurrentSectionState(startSection);
    setQuestionStates(initialQuestionStates);
    setResponses({});
    setQuestionTimeSpent({});
    setTimeLeft(safeTime);
    setTestSubmitted(false);
    finalizedRef.current = false;
    setAttemptMeta(config?.meta || null);
    setAttemptError("");
    setResultSummary(null);
    setTestActive(true);
    activeTimingUidRef.current = currentUid || null;
    liveAttemptRef.current = {
      questions: orderedQuestions,
      responses: {},
      questionTimeSpent: {},
      questionMetaByUid: effectiveMetaForStart,
      attemptMeta: config?.meta || null,
    };

    // Archive prior attempt to backup key before starting new exam
    try {
      const existingRaw = window.localStorage?.getItem(ATTEMPT_STORAGE_KEY);
      if (existingRaw) {
        window.localStorage?.setItem(ATTEMPT_BACKUP_KEY, existingRaw);
      }
    } catch {}

    // Immediate initial write to storage
    const initialSavedAt = Date.now();
    writeAttemptStorage({
      v: 5,
      gaUids: sectionUids.GA,
      csUids: sectionUids.CS,
      questions: orderedQuestions.map(serializeEmbeddedAttemptQuestion),
      activeSection: startSection,
      gaIndex: 0,
      csIndex: 0,
      responses: {},
      questionStates: initialQuestionStates,
      questionTimeSpent: {},
      timeLeft: safeTime,
      meta: config?.meta || null,
      savedAt: initialSavedAt,
    });

    lastStateFingerprintRef.current = JSON.stringify([
      startSection,
      0,
      0,
      {},
      initialQuestionStates,
      config?.meta || null,
    ]);
    lastStorageWriteRef.current = initialSavedAt;

    return true;
  }, [
    aptitudeMockLoading,
    catalog,
    catalogLoading,
    mockQuestionPool,
    questionMetaByUid,
  ]);

  const persistAttempt = useCallback((force = false) => {
    if (!testActive || testSubmitted || questions.length === 0 || typeof window === "undefined") {
      return;
    }

    const stateFingerprint = JSON.stringify([
      currentSection,
      sectionIndexes.GA,
      sectionIndexes.CS,
      responses,
      questionStates,
      attemptMeta,
    ]);

    const isStateChanged = stateFingerprint !== lastStateFingerprintRef.current;
    const now = Date.now();
    const isThrottleElapsed = now - lastStorageWriteRef.current >= 5000;

    if (!force && !isStateChanged && !isThrottleElapsed) {
      return;
    }

    lastStateFingerprintRef.current = stateFingerprint;
    lastStorageWriteRef.current = now;

    const payload = {
      v: 5,
      status: "active",
      gaUids: sectionQuestionUids.GA,
      csUids: sectionQuestionUids.CS,
      questions: questions.map(serializeEmbeddedAttemptQuestion),
      activeSection: currentSection,
      gaIndex: sectionIndexes.GA,
      csIndex: sectionIndexes.CS,
      responses,
      questionStates,
      questionTimeSpent: liveAttemptRef.current?.questionTimeSpent || questionTimeSpent,
      timeLeft: timeLeftRef.current,
      meta: attemptMeta || null,
      savedAt: now,
    };

    writeAttemptStorage(payload);
  }, [
    attemptMeta,
    currentSection,
    questionStates,
    questions,
    responses,
    sectionIndexes.CS,
    sectionIndexes.GA,
    sectionQuestionUids.CS,
    sectionQuestionUids.GA,
    testActive,
    testSubmitted,
  ]);

  const persistAttemptRef = useRef(persistAttempt);
  useEffect(() => {
    persistAttemptRef.current = persistAttempt;
  }, [persistAttempt]);

  useEffect(() => {
    persistAttempt();
  }, [persistAttempt]);

  useEffect(() => {
    if (!testActive || testSubmitted) {
      return undefined;
    }

    const handleFlush = () => {
      persistAttemptRef.current?.(true);
    };

    window.addEventListener("beforeunload", handleFlush);
    window.addEventListener("pagehide", handleFlush);
    return () => {
      window.removeEventListener("beforeunload", handleFlush);
      window.removeEventListener("pagehide", handleFlush);
    };
  }, [testActive, testSubmitted]);

  useEffect(() => {
    if (!testActive || questions.length === 0) {
      return;
    }

    const hasGa = sectionQuestionUids.GA.length > 0;
    const hasCs = sectionQuestionUids.CS.length > 0;

    if (!hasGa && !hasCs) {
      return;
    }

    if (currentSection === "GA" && !hasGa && hasCs) {
      setCurrentSectionState("CS");
      return;
    }

    if (currentSection === "CS" && !hasCs && hasGa) {
      setCurrentSectionState("GA");
      return;
    }

    const currentUids = getSectionUids(currentSection);
    const maxForSection = Math.max(currentUids.length - 1, 0);
    const indexForSection = sectionIndexes[currentSection] || 0;
    if (indexForSection > maxForSection) {
      setSectionIndexes((prev) => ({
        ...prev,
        [currentSection]: maxForSection,
      }));
    }
  }, [
    currentSection,
    getSectionUids,
    questions.length,
    sectionIndexes.CS,
    sectionIndexes.GA,
    sectionQuestionUids.CS,
    sectionQuestionUids.GA,
    testActive,
  ]);

  const recordQuestionTimeSpent = useCallback((uid, seconds = 1) => {
    const safeUid = normalizeUid(uid);
    const safeSeconds = normalizeMockTimeSpentSeconds(seconds);
    if (!safeUid || safeSeconds <= 0) {
      return;
    }

    const currentLiveTimes = liveAttemptRef.current.questionTimeSpent || {};
    const nextSeconds = normalizeMockTimeSpentSeconds(currentLiveTimes[safeUid]) + safeSeconds;
    const nextLiveTimes = {
      ...currentLiveTimes,
      [safeUid]: nextSeconds,
    };

    liveAttemptRef.current = {
      ...liveAttemptRef.current,
      questionTimeSpent: nextLiveTimes,
    };
  }, []);

  const finalizeSubmission = useCallback(() => {
    if (finalizedRef.current) {
      return;
    }
    finalizedRef.current = true;

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    activeTimingUidRef.current = null;

    const {
      questions: activeQuestions,
      responses: liveResponses,
      questionTimeSpent: liveQuestionTimeSpent,
      questionMetaByUid: liveMeta,
      attemptMeta: liveAttemptMeta,
    } = liveAttemptRef.current;
    const nextSummary = buildMockResultSummary({
      questions: activeQuestions,
      responses: liveResponses,
      questionMetaByUid: liveMeta,
      questionTimeSpentByUid: liveQuestionTimeSpent,
      getAnswerRecord: (question) => AnswerService.getAnswerForQuestion(question),
    });
    const submittedAtIso = new Date().toISOString();
    const historyEntry = buildMockAttemptHistoryEntry({
      attemptMeta: liveAttemptMeta,
      resultSummary: nextSummary,
      questionMetaByUid: liveMeta,
      questions: activeQuestions,
      responses: liveResponses,
      submittedAt: submittedAtIso,
    });
    try {
      const solvedQuestions = activeQuestions.filter((question) => {
        const questionUid = String(question?.question_uid || "").trim();
        return !!nextSummary.perQuestionResult?.[questionUid]?.correct;
      });

      if (solvedQuestions.length > 0) {
        markQuestionsSolved(solvedQuestions);
      }
    } catch (solvedErr) {
      console.warn("[MockTest] markQuestionsSolved warning:", solvedErr);
    }

    activeQuestions.forEach((question) => {
      try {
        const questionUid = String(question?.question_uid || "").trim();
        if (!questionUid) {
          return;
        }

        const questionResult = nextSummary.perQuestionResult?.[questionUid];
        if (
          (!questionResult?.answered && questionResult?.correct !== true)
          || questionResult?.status === "bonus"
          || questionResult?.status === "excluded"
        ) {
          return;
        }

        const isApt = isAptitudeQuestionUid(questionUid);
        const isDa = isDaQuestion(question) || String(questionUid).startsWith("da:");
        const isIsro = isIsroQuestion(question) || String(questionUid).startsWith("isro:");
        const isUgcnet = isUgcnetQuestion(question) || String(questionUid).startsWith("ugcnet:");
        const storageKey = isApt
          ? questionUid
          : (AnswerService.getStorageKeyForQuestion(question) || questionUid);

        if (!storageKey) {
          return;
        }

        const targetProgressKey = isApt
          ? APTITUDE_PROGRESS_STORAGE_KEY
          : isDa
            ? DA_PROGRESS_STORAGE_KEY
            : isIsro
              ? ISRO_PROGRESS_STORAGE_KEY
              : isUgcnet
                ? UGCNET_PROGRESS_STORAGE_KEY
                : PRACTICE_PROGRESS_STORAGE_KEY;
        const timeSpentSeconds = normalizeMockTimeSpentSeconds(liveQuestionTimeSpent?.[questionUid]);

        recordPracticeAttempt({
          storageKey,
          correct: questionResult.correct === true,
          type: liveMeta[questionUid]?.type || question?.answerMeta?.type || question?.type || "",
          input: liveResponses[questionUid] ?? null,
          submittedAt: submittedAtIso,
          durationMs: timeSpentSeconds * 1000,
          source: "mock",
          progressStorageKey: targetProgressKey,
        });
      } catch (practiceAttemptErr) {
        console.warn("[MockTest] recordPracticeAttempt warning:", practiceAttemptErr);
      }
    });

    let historySaved = false;
    try {
      appendMockTestHistoryEntry(historyEntry);
      historySaved = true;
      enqueueChange("MOCK", historyEntry);
      if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
        window.dispatchEvent(new CustomEvent("gateqa:mock-history-updated", { detail: historyEntry }));
      }
    } catch (historyErr) {
      console.error("[MockTest] Failed to append mock test history entry:", historyErr);
    }

    if (liveAttemptRef.current?.questionTimeSpent) {
      setQuestionTimeSpent({ ...liveAttemptRef.current.questionTimeSpent });
    }

    if (historyEntry?.id) {
      setAttemptMeta((prev) => (prev ? { ...prev, historyId: historyEntry.id, submittedAt: historyEntry.submittedAt } : { historyId: historyEntry.id, submittedAt: historyEntry.submittedAt }));
    }
    setResultSummary(nextSummary);
    setTestSubmitted(true);
    setTestActive(false);
    if (historySaved || !historyEntry) {
      clearAttemptStorage();
    } else {
      setAttemptError("Could not persist mock history locally; draft preserved.");
    }
  }, [clearAttemptStorage, markQuestionsSolved]);

  const mockQuestionPoolRef = useRef([]);
  mockQuestionPoolRef.current = mockQuestionPool;
  const questionMetaByUidRef = useRef({});
  questionMetaByUidRef.current = questionMetaByUid;

  const openHistoryReview = useCallback(async (historyEntry) => {
    if (!historyEntry || typeof historyEntry !== "object") {
      return false;
    }

    const poolMap = new Map(mockQuestionPoolRef.current.map((q) => [q.question_uid, q]));
    const resolveSyncQuestion = (uid) => (
      poolMap.get(uid)
      || (uid.startsWith("APT-") ? AptitudeQuestionService.getQuestionByUid?.(uid) : null)
      || (uid.startsWith("da:") ? DaQuestionService.questionsByUid?.get(uid) : null)
      || (uid.startsWith("isro:") ? IsroQuestionService.questionsByUid?.get(uid) : null)
      || (uid.startsWith("ugcnet:") ? UgcnetQuestionService.questionsByUid?.get(uid) : null)
      || BranchQuestionService.getQuestionByUid?.(uid)
      || QuestionService.getQuestionByUid?.(uid)
      || null
    );

    const initialReview = reconstructMockAttemptReviewData(historyEntry, {
      resolveQuestionByUid: resolveSyncQuestion,
    });
    if (!initialReview.questions.length) {
      return false;
    }

    const allResolvedSynced = initialReview.questions.every((q) => {
      const resolved = resolveSyncQuestion(q?.question_uid);
      return Boolean(resolved && (resolved.question || resolved.preview) && AnswerService.getAnswerForQuestion(resolved));
    });

    if (!allResolvedSynced && !AnswerService.loaded && typeof AnswerService.init === "function") {
      try {
        await AnswerService.init();
      } catch {
        // Non-fatal; embedded/service answer records may still resolve.
      }
    }

    const branchTracksToInit = new Set();
    let needsAptitude = false;
    let needsDa = false;
    let needsIsro = false;
    let needsUgcnet = false;
    let needsCse = false;

    initialReview.questions.forEach((question) => {
      const uid = String(question?.question_uid || "").trim();
      if (!uid) return;
      const synced = resolveSyncQuestion(uid);
      if (synced && (synced.question || synced.preview) && synced.detailed_solution) {
        return;
      }
      if (uid.startsWith("APT-")) {
        needsAptitude = true;
        return;
      }
      if (isDaQuestion(question) || uid.startsWith("da:")) {
        needsDa = true;
        return;
      }
      if (isIsroQuestion(question) || uid.startsWith("isro:")) {
        needsIsro = true;
        return;
      }
      if (isUgcnetQuestion(question) || uid.startsWith("ugcnet:")) {
        needsUgcnet = true;
        return;
      }
      const explicitTrack = getQuestionTrack(question);
      const uidBranchMatch = uid.match(/^(?:pp:)?(ec|ee|me|ce):/i);
      const resolvedTrack = ["ec", "ee", "me", "ce"].includes(explicitTrack)
        ? explicitTrack
        : (uidBranchMatch ? uidBranchMatch[1].toLowerCase() : "");
      if (resolvedTrack) {
        branchTracksToInit.add(resolvedTrack);
      } else if (!synced) {
        needsCse = true;
      }
    });

    await Promise.allSettled([
      needsAptitude && !AptitudeQuestionService.loaded && typeof AptitudeQuestionService.init === "function"
        ? AptitudeQuestionService.init()
        : Promise.resolve(),
      needsDa && !DaQuestionService.loaded && typeof DaQuestionService.init === "function"
        ? DaQuestionService.init()
        : Promise.resolve(),
      needsIsro && !IsroQuestionService.loaded && typeof IsroQuestionService.init === "function"
        ? IsroQuestionService.init()
        : Promise.resolve(),
      needsUgcnet && !UgcnetQuestionService.loaded && typeof UgcnetQuestionService.init === "function"
        ? UgcnetQuestionService.init()
        : Promise.resolve(),
      ...(Array.from(branchTracksToInit).map((track) => (
        !BranchQuestionService.isLoaded?.(track) && typeof BranchQuestionService.init === "function"
          ? BranchQuestionService.init(track)
          : Promise.resolve()
      ))),
      needsCse && (!QuestionService.loaded || QuestionService.loadMode !== "full") && typeof QuestionService.init === "function"
        ? QuestionService.init({ fullBank: true })
        : Promise.resolve(),
    ]);

    const hydratedByUid = new Map();
    await Promise.allSettled(
      initialReview.questions.map(async (q) => {
        const uid = String(q?.question_uid || "").trim();
        if (!uid) return;
        const indexed = resolveSyncQuestion(uid) || q;
        if (indexed?.question && indexed?.detailed_solution) {
          hydratedByUid.set(uid, indexed);
          return;
        }
        let hydrated = indexed;
        if (uid.startsWith("APT-") && typeof AptitudeQuestionService.ensureQuestionDetail === "function") {
          hydrated = await AptitudeQuestionService.ensureQuestionDetail(indexed) || indexed;
        } else if ((isDaQuestion(indexed) || uid.startsWith("da:")) && typeof DaQuestionService.ensureQuestionDetail === "function") {
          hydrated = await DaQuestionService.ensureQuestionDetail(indexed) || indexed;
        } else if ((isIsroQuestion(indexed) || uid.startsWith("isro:")) && typeof IsroQuestionService.ensureQuestionDetail === "function") {
          hydrated = await IsroQuestionService.ensureQuestionDetail(indexed) || indexed;
        } else if ((isUgcnetQuestion(indexed) || uid.startsWith("ugcnet:")) && typeof UgcnetQuestionService.ensureQuestionDetail === "function") {
          hydrated = await UgcnetQuestionService.ensureQuestionDetail(indexed) || indexed;
        } else {
          const explicitTrack = getQuestionTrack(indexed);
          const uidBranchMatch = uid.match(/^(?:pp:)?(ec|ee|me|ce):/i);
          if ((["ec", "ee", "me", "ce"].includes(explicitTrack) || uidBranchMatch) && typeof BranchQuestionService.ensureQuestionDetail === "function") {
            hydrated = await BranchQuestionService.ensureQuestionDetail(indexed) || indexed;
          } else if (typeof QuestionService.ensureQuestionDetail === "function") {
            hydrated = await QuestionService.ensureQuestionDetail(indexed) || indexed;
          }
        }
        if (hydrated) {
          hydratedByUid.set(uid, hydrated);
        }
      })
    );

    const reviewBundle = reconstructMockAttemptReviewData(historyEntry, {
      resolveQuestionByUid: (uid) => hydratedByUid.get(uid) || resolveSyncQuestion(uid),
      resolveAnswerForQuestion: (question) => AnswerService.getAnswerForQuestion(question),
    });

    if (!reviewBundle.questions.length) {
      return false;
    }

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    activeTimingUidRef.current = null;
    hasAttemptRestoreRun.current = true;
    finalizedRef.current = true;

    const sectionUids = { GA: reviewBundle.gaUids, CS: reviewBundle.csUids };
    const startSection = reviewBundle.gaUids.length > 0 ? "GA" : "CS";
    const reviewStates = {};
    reviewBundle.questions.forEach((question) => {
      const uid = String(question?.question_uid || "").trim();
      if (!uid) return;
      const qResult = reviewBundle.resultSummary.perQuestionResult[uid];
      reviewStates[uid] = qResult?.answered ? STATUS.ANSWERED : STATUS.NOT_ANSWERED;
    });

    liveAttemptRef.current = {
      questions: reviewBundle.questions,
      responses: reviewBundle.responses,
      questionTimeSpent: reviewBundle.questionTimeSpent,
      questionMetaByUid: {
        ...questionMetaByUidRef.current,
        ...reviewBundle.questionMetaByUid,
      },
      attemptMeta: reviewBundle.attemptMeta,
    };

    setQuestions(reviewBundle.questions);
    setSectionQuestionUids(sectionUids);
    setSectionIndexes({ GA: 0, CS: 0 });
    setCurrentSectionState(startSection);
    setResponses(reviewBundle.responses);
    setQuestionStates(reviewStates);
    setQuestionTimeSpent(reviewBundle.questionTimeSpent);
    setAttemptMeta(reviewBundle.attemptMeta);
    setResultSummary(reviewBundle.resultSummary);
    setAttemptError("");
    setTestActive(false);
    setTestSubmitted(true);
    return true;
  }, []);

  const advanceTimer = useCallback(() => {
    if (finalizedRef.current) {
      return -1;
    }

    const elapsedMs = Date.now() - lastTickRef.current;
    const elapsedSeconds = Math.floor(elapsedMs / 1000);
    if (elapsedSeconds < 1) {
      return -1;
    }

    lastTickRef.current += elapsedSeconds * 1000;

    const previousTimeLeft = timeLeftRef.current;
    const nextTimeLeft = Math.max(0, previousTimeLeft - elapsedSeconds);
    const consumedSeconds = Math.max(0, previousTimeLeft - nextTimeLeft);
    timeLeftRef.current = nextTimeLeft;
    setTimeLeft(nextTimeLeft);

    const activeUid = activeTimingUidRef.current;
    if (activeUid && consumedSeconds > 0) {
      recordQuestionTimeSpent(activeUid, consumedSeconds);
    }

    return nextTimeLeft;
  }, [recordQuestionTimeSpent]);

  const syncTimer = useCallback(() => {
    const nextTimeLeft = advanceTimer();
    if (nextTimeLeft < 0) {
      return;
    }

    if (nextTimeLeft === 0) {
      finalizeSubmission();
    } else if (Date.now() - lastStorageWriteRef.current >= 5000) {
      persistAttemptRef.current?.(false);
    }
  }, [advanceTimer, finalizeSubmission]);

  useEffect(() => {
    if (!testActive || testSubmitted) {
      return undefined;
    }

    lastTickRef.current = Date.now();

    timerRef.current = window.setInterval(() => {
      syncTimer();
    }, 1000);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [syncTimer, testActive, testSubmitted]);

  useEffect(() => {
    if (!testActive || testSubmitted) {
      return undefined;
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        syncTimer();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [syncTimer, testActive, testSubmitted]);

  const goToQuestion = useCallback((index, section = currentSection) => {
    const targetSection = section === "CS" ? "CS" : "GA";
    const targetUids = getSectionUids(targetSection);
    if (targetUids.length === 0 || index < 0 || index >= targetUids.length) {
      return;
    }

    if (advanceTimer() === 0) {
      finalizeSubmission();
      return;
    }

    if (liveAttemptRef.current?.questionTimeSpent) {
      setQuestionTimeSpent({ ...liveAttemptRef.current.questionTimeSpent });
    }

    setCurrentSectionState(targetSection);
    setSectionIndexes((prev) => ({
      ...prev,
      [targetSection]: index,
    }));

    activeTimingUidRef.current = targetUids[index] || null;
    markUidVisited(targetUids[index]);
  }, [advanceTimer, currentSection, finalizeSubmission, getSectionUids, markUidVisited]);

  const setCurrentSection = useCallback((section) => {
    const targetSection = section === "CS" ? "CS" : "GA";
    const targetUids = getSectionUids(targetSection);
    if (targetUids.length === 0) {
      return;
    }

    if (advanceTimer() === 0) {
      finalizeSubmission();
      return;
    }

    if (liveAttemptRef.current?.questionTimeSpent) {
      setQuestionTimeSpent({ ...liveAttemptRef.current.questionTimeSpent });
    }

    setCurrentSectionState(targetSection);
    const index = getSectionIndex(targetSection);
    activeTimingUidRef.current = targetUids[index] || null;
    markUidVisited(targetUids[index]);
  }, [advanceTimer, finalizeSubmission, getSectionIndex, getSectionUids, markUidVisited]);

  const goToPrevious = useCallback(() => {
    const targetUids = getSectionUids(currentSection);
    if (targetUids.length === 0) {
      return;
    }
    const index = getSectionIndex(currentSection);
    if (index > 0) {
      goToQuestion(index - 1, currentSection);
    }
  }, [currentSection, getSectionIndex, getSectionUids, goToQuestion]);

  const goToNext = useCallback(() => {
    const targetUids = getSectionUids(currentSection);
    if (targetUids.length === 0) {
      return;
    }
    const index = getSectionIndex(currentSection);
    if (index < targetUids.length - 1) {
      goToQuestion(index + 1, currentSection);
    } else if (currentSection === "GA") {
      const csUids = getSectionUids("CS");
      if (csUids.length > 0) {
        goToQuestion(0, "CS");
      }
    }
  }, [currentSection, getSectionIndex, getSectionUids, goToQuestion]);

  const saveResponse = useCallback((uid, response) => {
    if (!uid) {
      return;
    }

    setResponses((prev) => ({ ...prev, [uid]: response }));
    liveAttemptRef.current = {
      ...liveAttemptRef.current,
      responses: {
        ...liveAttemptRef.current.responses,
        [uid]: response,
      },
    };
    setQuestionStates((prev) => updateQuestionStateForResponse(prev, uid, response, questionMetaByUid));
  }, [questionMetaByUid]);

  const clearResponse = useCallback(() => {
    const uid = currentQuestionUid;
    if (!uid) {
      return;
    }

    setResponses((prev) => {
      const next = { ...prev };
      delete next[uid];
      liveAttemptRef.current = {
        ...liveAttemptRef.current,
        responses: next,
      };
      return next;
    });

    setQuestionStates((prev) => ({
      ...prev,
      [uid]:
        prev[uid] === STATUS.ANSWERED_AND_MARKED_FOR_REVIEW || prev[uid] === STATUS.MARKED_FOR_REVIEW
          ? STATUS.MARKED_FOR_REVIEW
          : STATUS.NOT_ANSWERED,
    }));
  }, [currentQuestionUid]);

  const saveAndNext = useCallback(() => {
    const uid = currentQuestionUid;
    if (!uid) {
      return;
    }

    const answered = hasMeaningfulResponse(responses[uid], questionMetaByUid[uid]?.type || "");
    setQuestionStates((prev) => ({
      ...prev,
      [uid]: answered ? STATUS.ANSWERED : STATUS.NOT_ANSWERED,
    }));
    goToNext();
  }, [currentQuestionUid, goToNext, questionMetaByUid, responses]);

  const markForReviewAndNext = useCallback(() => {
    const uid = currentQuestionUid;
    if (!uid) {
      return;
    }

    const answered = hasMeaningfulResponse(responses[uid], questionMetaByUid[uid]?.type || "");
    setQuestionStates((prev) => ({
      ...prev,
      [uid]: answered ? STATUS.ANSWERED_AND_MARKED_FOR_REVIEW : STATUS.MARKED_FOR_REVIEW,
    }));
    goToNext();
  }, [currentQuestionUid, goToNext, questionMetaByUid, responses]);

  const submitTest = useCallback(() => {
    if (!finalizedRef.current) {
      advanceTimer();
    }
    finalizeSubmission();
  }, [advanceTimer, finalizeSubmission]);

  const endMockTest = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (!attemptMeta?.isHistoryReview) {
      clearAttemptStorage();
    }
    resetAttemptState();
  }, [attemptMeta?.isHistoryReview, clearAttemptStorage, resetAttemptState]);

  const clearAttemptError = useCallback(() => {
    setAttemptError("");
  }, []);

  const getQuestionMeta = useCallback((questionOrUid) => {
    const questionUid = typeof questionOrUid === "string"
      ? String(questionOrUid || "").trim()
      : String(questionOrUid?.question_uid || "").trim();
    if (!questionUid) {
      return null;
    }
    return questionMetaByUid[questionUid] || null;
  }, [questionMetaByUid]);

  const value = useMemo(() => {
    const ctx = {
      STATUS,
      attemptError,
      attemptMeta,
      catalog,
      catalogError,
      catalogLoading,
      aptitudeMockError,
      aptitudeMockLoading,
      daMockError,
      daMockLoading,
      branchMockError,
      branchMockLoading,
      clearAttemptError,
      currentQuestion,
      currentQuestionIndex,
      currentQuestionMeta,
      currentQuestionResult,
      currentQuestionUid,
      currentSection,
      currentSectionIndex,
      endMockTest,
      openHistoryReview,
      loadAptitudeQuestions,
      getQuestionMeta,
      mockQuestionPool,
      paperCatalog,
      goToNext,
      goToPrevious,
      goToQuestion,
      questionMetaByUid,
      questionStates,
      questions,
      readyPapers,
      responses,
      resultSummary,
      saveAndNext,
      saveResponse,
      sectionIndexes,
      sectionQuestionUids,
      sectionQuestions,
      setCurrentSection,
      startTest,
      submitTest,
      testActive,
      testSubmitted,
      clearResponse,
      markForReviewAndNext,
    };
    Object.defineProperty(ctx, "timeLeft", {
      get: () => timeLeftRef.current,
      enumerable: true,
      configurable: true,
    });
    Object.defineProperty(ctx, "questionTimeSpent", {
      get: () => liveAttemptRef.current?.questionTimeSpent || questionTimeSpent,
      enumerable: true,
      configurable: true,
    });
    return ctx;
  }, [
    attemptError, attemptMeta, catalog, catalogError, catalogLoading,
    aptitudeMockError, aptitudeMockLoading, daMockError, daMockLoading, branchMockError, branchMockLoading, clearAttemptError,
    currentQuestion, currentQuestionIndex, currentQuestionMeta,
    currentQuestionResult, currentQuestionUid, currentSection, currentSectionIndex,
    endMockTest, openHistoryReview, loadAptitudeQuestions, getQuestionMeta, mockQuestionPool, paperCatalog,
    goToNext, goToPrevious, goToQuestion, questionMetaByUid, questionStates,
    questions, readyPapers, responses, resultSummary,
    saveAndNext, saveResponse, sectionIndexes, sectionQuestionUids, sectionQuestions,
    setCurrentSection, startTest, submitTest, testActive, testSubmitted,
    clearResponse, markForReviewAndNext,
  ]);

  const timerValue = useMemo(() => ({ timeLeft }), [timeLeft]);

  return (
    <MockTestContext.Provider value={value}>
      <MockTimerContext.Provider value={timerValue}>
        {children}
      </MockTimerContext.Provider>
    </MockTestContext.Provider>
  );
};

export const useMockTest = () => {
  const context = useContext(MockTestContext);
  if (!context) {
    throw new Error("useMockTest must be used within a MockTestProvider");
  }
  return context;
};

export const useMockTimer = () => {
  const context = useContext(MockTimerContext);
  return context || { timeLeft: 0 };
};
