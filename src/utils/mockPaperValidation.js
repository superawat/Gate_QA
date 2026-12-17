import { resolveQuestionType } from "./questionTypeResolution.js";
import { countStructuredEmbeddedOptions, extractEmbeddedOptions } from "./stripEmbeddedOptions.js";

export const MOCK_OBJECTIVE_TYPES = ["MCQ", "MSQ", "NAT", "MULTI_NAT", "MULTI_BLANK_NAT"];
export const MOCK_AUTO_AWARD_TYPES = ["AMBIGUOUS", "MARKS_TO_ALL", "MTA", "SUBJECTIVE"];

const OBJECTIVE_TYPE_SET = new Set(MOCK_OBJECTIVE_TYPES);
const AUTO_AWARD_TYPE_SET = new Set(MOCK_AUTO_AWARD_TYPES);
const OPTION_LABELS = ["A", "B", "C", "D", "E"];
export const REMOTE_GATEOVERFLOW_BLOB_RE = /https:\/\/(?:[a-z0-9-]+\.)?gateoverflow\.in\/\?qa=blob(?:&amp;|&)qa_blobid=\d+/i;
export const LOCAL_QUESTION_IMAGE_RE = /^\/?(?:Gate_QA\/)?question-images\/([^?#\s]+)/i;
const IMAGE_SRC_RE = /<img\b[^>]*\bsrc=(["'])(.*?)\1/gi;

export function stripMockHtmlToText(html = "") {
  return String(html || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeMockOptionLabel(value = "") {
  return String(value || "").trim().toUpperCase();
}

export function normalizeMockAutoAwardType(value = "") {
  const normalized = String(value || "").trim().toUpperCase();
  if (normalized === "MTA") {
    return "MARKS_TO_ALL";
  }
  return AUTO_AWARD_TYPE_SET.has(normalized) ? normalized : "";
}

export function isMockAutoAwardType(value = "") {
  return Boolean(normalizeMockAutoAwardType(value));
}

export function normalizeMockOptionsFromRaw(rawOptions = []) {
  const options = [];
  const seen = new Set();

  const pushOption = (rawLabel, rawValue, index) => {
    const label = normalizeMockOptionLabel(rawLabel || OPTION_LABELS[index]);
    if (!label || seen.has(label)) {
      return;
    }

    const html = String(rawValue ?? "").trim();
    const text = stripMockHtmlToText(html);
    if (!html && !text) {
      return;
    }

    seen.add(label);
    options.push({ label, html: html || text, text: text || html });
  };

  if (Array.isArray(rawOptions)) {
    rawOptions.forEach((entry, index) => {
      if (entry && typeof entry === "object" && !Array.isArray(entry)) {
        pushOption(
          entry.label || entry.option || entry.key,
          entry.html || entry.text || entry.value || entry.optionText,
          index
        );
        return;
      }
      pushOption(OPTION_LABELS[index], entry, index);
    });
    return options;
  }

  if (rawOptions && typeof rawOptions === "object") {
    OPTION_LABELS.forEach((label, index) => {
      pushOption(label, rawOptions[label], index);
    });
    if (options.length === 0) {
      Object.entries(rawOptions).forEach(([key, value], index) => {
        pushOption(key, value, index);
      });
    }
  }

  return options;
}

export function getMockQuestionOptionsList(question = {}) {
  if (Array.isArray(question?.normalizedOptions) && question.normalizedOptions.length > 0) {
    return normalizeMockOptionsFromRaw(question.normalizedOptions);
  }
  const rawOptions = normalizeMockOptionsFromRaw(question?.options);
  if (rawOptions.length > 0) {
    return rawOptions;
  }
  return extractEmbeddedOptions(question?.question || "");
}

export function extractMockQuestionImageSources(question = {}) {
  const fragments = [question?.question || ""];
  if (Array.isArray(question?.options)) {
    question.options.forEach((option) => {
      fragments.push(
        option && typeof option === "object"
          ? (option.html || option.text || option.value || "")
          : option
      );
    });
  }
  if (Array.isArray(question?.normalizedOptions)) {
    question.normalizedOptions.forEach((option) => {
      fragments.push(option?.html || option?.text || "");
    });
  }

  const sources = [];
  fragments.forEach((fragment) => {
    for (const match of String(fragment || "").matchAll(IMAGE_SRC_RE)) {
      const src = String(match[2] || "").trim();
      if (src) {
        sources.push(src);
      }
    }
  });
  return sources;
}

export function hasValidMockAnswerForType(answerRecord = null, type = "") {
  const normalizedType = String(type || "").trim().toUpperCase();
  if (!OBJECTIVE_TYPE_SET.has(normalizedType)) {
    return false;
  }
  if (!answerRecord || typeof answerRecord !== "object" || answerRecord.is_defective) {
    return false;
  }
  if (normalizedType === "MCQ") {
    if (Array.isArray(answerRecord.answer)) {
      return answerRecord.answer.map(normalizeMockOptionLabel).some(Boolean);
    }
    return Boolean(normalizeMockOptionLabel(answerRecord.answer));
  }
  if (normalizedType === "MSQ") {
    const rawAnswers = Array.isArray(answerRecord.answer)
      ? answerRecord.answer
      : (typeof answerRecord.answer === "string"
        ? answerRecord.answer.split(/[\s,;|]+/)
        : []);
    return rawAnswers.map(normalizeMockOptionLabel).some(Boolean);
  }
  if (normalizedType === "NAT") {
    const values = Array.isArray(answerRecord.answer)
      ? answerRecord.answer
      : [answerRecord.answer];
    return values.some((value) => {
      const trimmed = String(value ?? "").trim();
      return trimmed !== "" && Number.isFinite(Number(trimmed));
    });
  }
  if (normalizedType === "MULTI_NAT" || normalizedType === "MULTI_BLANK_NAT") {
    return Array.isArray(answerRecord.answer)
      && answerRecord.answer.length > 0
      && answerRecord.answer.every((value) => {
        const trimmed = String(value ?? "").trim();
        return trimmed !== "" && Number.isFinite(Number(trimmed));
      });
  }
  return false;
}

export function evaluateMockQuestionReadiness({
  question = null,
  answerRecord = null,
  meta = null,
  checkLocalImageExists = null,
} = {}) {
  const options = getMockQuestionOptionsList(question || {});
  const answer = answerRecord?.answer ?? question?.answer_meta?.answer ?? question?.answerMeta?.answer;
  const typeResolution = resolveQuestionType({
    candidates: [
      { source: "answer_record", type: answerRecord?.type },
      { source: "question_meta", type: meta?.type },
      { source: "answer_meta", type: question?.answer_meta?.type },
      { source: "answerMeta", type: question?.answerMeta?.type },
      { source: "question.type", type: question?.type },
    ],
    optionCount: options.length,
    conflictOptionCount: Math.max(
      normalizeMockOptionsFromRaw(question?.options).length,
      countStructuredEmbeddedOptions(question?.question || ""),
    ),
    answer,
  });

  const type = typeResolution.type;
  const isObjectiveType = Boolean(type && OBJECTIVE_TYPE_SET.has(type));
  const isAutoAwardType = Boolean(type && AUTO_AWARD_TYPE_SET.has(type));
  const isDefective = Boolean(answerRecord?.is_defective || question?.is_defective);
  const issues = [...typeResolution.issues];

  if (!question || typeof question !== "object") {
    issues.push("missing_question");
    return {
      type,
      isObjectiveType,
      isAutoAwardType,
      validationIssues: issues,
      scorable: false,
      autoAwarded: false,
      bonusReason: "unavailable",
    };
  }

  const imageSources = extractMockQuestionImageSources(question);
  const hasQuestionContent = stripMockHtmlToText(question?.question || "") !== "" || imageSources.length > 0;
  if (!hasQuestionContent) {
    issues.push("missing_question_content");
  }

  const hasBrokenImage = imageSources.some((src) => {
    if (REMOTE_GATEOVERFLOW_BLOB_RE.test(src)) {
      return true;
    }
    if (typeof checkLocalImageExists === "function") {
      const localMatch = src.match(LOCAL_QUESTION_IMAGE_RE);
      if (localMatch) {
        return !checkLocalImageExists(localMatch[1]);
      }
    }
    return false;
  });
  if (hasBrokenImage) {
    issues.push("missing_or_remote_image");
  }

  if (isDefective) {
    issues.push("defective_question");
  } else if (isObjectiveType) {
    if (!hasValidMockAnswerForType(answerRecord, type)) {
      issues.push("missing_answer");
    }
    if (type === "MCQ" || type === "MSQ") {
      if (options.length === 0) {
        issues.push("missing_options");
      } else if (answerRecord?.answer != null) {
        const optionLabels = new Set(options.map((opt) => normalizeMockOptionLabel(opt.label)).filter(Boolean));
        const answerLabels = type === "MCQ"
          ? (Array.isArray(answerRecord.answer) ? answerRecord.answer.map(normalizeMockOptionLabel) : [normalizeMockOptionLabel(answerRecord.answer)])
          : (Array.isArray(answerRecord.answer)
            ? answerRecord.answer.map(normalizeMockOptionLabel)
            : String(answerRecord.answer).split(/[\s,;|]+/).map(normalizeMockOptionLabel));
        if (optionLabels.size > 0 && answerLabels.some((label) => label && !optionLabels.has(label))) {
          issues.push("answer_option_mismatch");
        }
      }
    }
  }

  const scorable = Boolean(
    !isDefective
    && (isAutoAwardType ? hasQuestionContent && !hasBrokenImage : (isObjectiveType && issues.length === 0))
  );
  const bonusReason = isAutoAwardType && !isDefective
    ? "official_mta"
    : (!scorable ? "mock_data_issue" : null);

  return {
    type,
    isObjectiveType,
    isAutoAwardType,
    validationIssues: issues,
    scorable,
    autoAwarded: Boolean(isAutoAwardType && !isDefective),
    bonusReason,
  };
}

