import { evaluateAnswer } from "./evaluateAnswer.js";
import { countStructuredEmbeddedOptions, extractEmbeddedOptions, hasEmbeddedOptions } from "./stripEmbeddedOptions.js";
import { getQuestionTrack, getQuestionYearSetIdentity, isDaQuestion, isAptitudeQuestion } from "./examTrack.js";
import { resolveQuestionType } from "./questionTypeResolution.js";
import { normalizeBranchId } from "./branchEligibility";

export const MOCK_SECTION_COUNTS = {
  GA: 10,
  CS: 55,
};

export const MOCK_SLOW_QUESTION_THRESHOLD_SECONDS = 3 * 60;
export const MOCK_OBJECTIVE_TYPES = ["MCQ", "MSQ", "NAT", "MULTI_NAT", "MULTI_BLANK_NAT"];
export const MOCK_AUTO_AWARD_TYPES = ["AMBIGUOUS", "MARKS_TO_ALL", "MTA", "SUBJECTIVE"];

const slugifyMockFilterToken = (value = "") => (
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
);

const isDaMockQuestion = (question = {}) => isDaQuestion(question);

const CANONICAL_CSE_SUBJECT_SLUG_MAP = {
  "algorithms": "algorithms",
  "co-and-architecture": "coa",
  "computer-organization-and-architecture": "coa",
  "computer-architecture": "coa",
  "coa": "coa",
  "compiler-design": "compiler",
  "compiler": "compiler",
  "computer-networks": "cn",
  "cn": "cn",
  "databases": "dbms",
  "database-management-systems": "dbms",
  "dbms": "dbms",
  "digital-logic": "digital-logic",
  "integrated-circuits": "digital-logic",
  "discrete-mathematics": "discrete-math",
  "discrete-math": "discrete-math",
  "engineering-mathematics": "engg-math",
  "engg-math": "engg-math",
  "general-aptitude": "ga",
  "ga": "ga",
  "english": "english",
  "quant": "quant",
  "quantitative-aptitude": "quant",
  "reasoning": "reasoning",
  "operating-system": "os",
  "os": "os",
  "programming-and-ds": "prog-ds",
  "programming-ds": "prog-ds",
  "prog-ds": "prog-ds",
  "programming-in-c": "prog-c",
  "c-programming": "prog-c",
  "prog-c": "prog-c",
  "theory-of-computation": "toc",
  "toc": "toc",
  "legacy-other": "legacy-other",
  "other-optional": "legacy-other",
  "legacy-out-of-syllabus": "legacy-other",
};

export const normalizeMockSubjectKey = (value = "") => {
  const rawValue = String(value || "").trim();
  if (rawValue.toLowerCase().startsWith("da:")) {
    const daSlug = slugifyMockFilterToken(rawValue.slice(3));
    return daSlug ? `da:${daSlug}` : "";
  }
  const slug = slugifyMockFilterToken(rawValue);
  return CANONICAL_CSE_SUBJECT_SLUG_MAP[slug] || slug;
};

export const TECHNICAL_SUBJECT_NAMES = new Set([
  "algorithms", "co & architecture", "compiler design", "computer networks",
  "databases", "digital logic", "discrete mathematics", "engineering mathematics",
  "operating system", "programming and ds", "programming in c", "theory of computation",
  "artificial intelligence", "calculus & optimization", "dbms & warehousing",
  "linear algebra", "machine learning", "probability & statistics",
  "programming & dsa",
  // EC Subjects
  "network theory", "signals and systems", "analog circuits", "electronic devices",
  "digital circuits", "microprocessors", "control systems", "communication systems",
  "electromagnetics", "engineering mathematics (ec)",
  // EE Subjects
  "electric circuits", "electrical machines", "power systems", "power electronics",
  "electromagnetic fields", "electrical and electronic measurements", "analog electronics",
  "digital electronics", "electromagnetic theory", "engineering mathematics (ee)",
  // ME Subjects
  "fluid mechanics", "thermodynamics", "strength of materials", "theory of machine",
  "theory of machines", "heat transfer", "manufacturing engineering", "industrial engineering",
  "machine design", "refrigeration and air-conditioning", "engineering mechanics",
  "engineering mathematics (me)",
  // CE Subjects
  "structural analysis", "solid mechanics", "design of steel structures",
  "geotechnical engineering", "fluid mechanics and hydraulics", "engineering hydrology",
  "environmental engineering", "transportation engineering", "rcc structures",
  "irrigation engineering", "geomatics engineering", "construction materials and management",
  "engineering mathematics (ce)",
]);

export const TECHNICAL_SUBJECT_SLUGS = new Set([
  "algorithms", "co-and-architecture", "coa", "computer-organization-and-architecture", "computer-architecture",
  "compiler-design", "compiler",
  "computer-networks", "cn",
  "databases", "dbms", "database-management-systems",
  "digital-logic", "integrated-circuits",
  "discrete-mathematics", "discrete-math",
  "engineering-mathematics", "engg-math",
  "operating-system", "os",
  "programming-and-ds", "programming-ds", "prog-ds",
  "programming-in-c", "c-programming", "prog-c",
  "theory-of-computation", "toc",
  "artificial-intelligence", "data-science-and-artificial-intelligence",
  "calculus-and-optimization",
  "dbms-and-warehousing", "database-management-and-warehousing",
  "linear-algebra",
  "machine-learning",
  "probability-and-statistics",
  "programming-data-structures-and-algorithms", "programming-in-python", "data-structures",
  // EC Slugs
  "network-theory", "ec-network-theory", "signals-and-systems", "ec-signals-and-systems",
  "analog-circuits", "ec-analog-circuits", "electronic-devices", "ec-electronic-devices",
  "digital-circuits", "ec-digital-circuits", "microprocessors", "ec-microprocessors",
  "control-systems", "ec-control-systems", "communication-systems", "ec-communication-systems",
  "electromagnetics", "ec-electromagnetics", "ec-math",
  // EE Slugs
  "electric-circuits", "ee-electric-circuits", "electrical-machines", "ee-electrical-machines",
  "power-systems", "ee-power-systems", "ee-control-systems",
  "electrical-and-electronic-measurements", "ee-electrical-and-electronic-measurements",
  "analog-electronics", "ee-analog-electronics", "digital-electronics", "ee-digital-electronics",
  "power-electronics", "ee-power-electronics", "electromagnetic-fields", "ee-electromagnetic-fields",
  "electromagnetic-theory", "ee-electromagnetic-theory", "ee-signals-and-systems", "ee-math",
  // ME Slugs
  "fluid-mechanics", "me-fluid-mechanics", "thermodynamics", "me-thermodynamics",
  "strength-of-materials", "me-strength-of-materials", "theory-of-machine", "theory-of-machines",
  "me-theory-of-machine", "me-theory-of-machines", "heat-transfer", "me-heat-transfer",
  "manufacturing-engineering", "me-manufacturing-engineering", "industrial-engineering",
  "me-industrial-engineering", "machine-design", "me-machine-design",
  "refrigeration-and-air-conditioning", "me-refrigeration-and-air-conditioning",
  "engineering-mechanics", "me-engineering-mechanics", "me-math",
  // CE Slugs
  "structural-analysis", "ce-structural-analysis", "solid-mechanics", "ce-solid-mechanics",
  "design-of-steel-structures", "ce-design-of-steel-structures", "steel-structures",
  "geotechnical-engineering", "ce-geotechnical-engineering",
  "fluid-mechanics-and-hydraulics", "ce-fluid-mechanics-and-hydraulics",
  "engineering-hydrology", "ce-engineering-hydrology", "hydrology",
  "environmental-engineering", "ce-environmental-engineering",
  "transportation-engineering", "ce-transportation-engineering",
  "rcc-structures", "ce-rcc-structures", "irrigation-engineering", "ce-irrigation-engineering",
  "geomatics-engineering", "ce-geomatics-engineering", "geometics-engineering",
  "construction-materials-and-management", "ce-construction-materials-and-management", "ce-math",
]);

export const isTechnicalMockQuestion = (question = {}, questionMeta = null) => {
  const paperTrack = String(question?.paper_track || questionMeta?.paper_track || "").trim().toLowerCase();
  const subject = String(question?.subject || questionMeta?.subject || "").trim().toLowerCase();
  const rawSlug = String(question?.subjectSlug || questionMeta?.subjectSlug || "").trim().toLowerCase();
  if (paperTrack === "general" || rawSlug === "paper-1" || rawSlug === "ugcnet:paper-1") {
    return false;
  }
  const subjectSlug = rawSlug.replace(/^(?:da|ugcnet|isro):/i, "");
  const tags = (Array.isArray(question?.tags) ? question.tags : []).map((t) => String(t || "").toLowerCase());

  if (
    /^(ec|ee|me|ce)-(?!ga\b|general-aptitude\b)/i.test(rawSlug)
    || /^(ec|ee|me|ce)-(?!ga\b|general-aptitude\b)/i.test(subjectSlug)
    || /\((?:ec|ee|me|ce)\)$/i.test(subject)
  ) {
    return true;
  }

  if (TECHNICAL_SUBJECT_NAMES.has(subject) || TECHNICAL_SUBJECT_SLUGS.has(subjectSlug) || TECHNICAL_SUBJECT_SLUGS.has(rawSlug)) {
    return true;
  }

  return tags.some((t) => TECHNICAL_SUBJECT_SLUGS.has(t));
};

export const getMockQuestionSubjectKey = (question = {}) => {
  if (isDaMockQuestion(question)) {
    let raw = question?.subjectSlug || question?.subject;
    if (!raw && Array.isArray(question?.tags)) {
      raw = question.tags.find((t) => {
        const tag = String(t || "").toLowerCase();
        return tag && !/^gateda-\d{4}$/.test(tag) && !["one-mark", "two-marks", "mcq", "msq", "nat"].includes(tag) && !/^question-\d+$/.test(tag);
      });
    }
    const daSlug = slugifyMockFilterToken(String(raw || "unknown").replace(/^da:/i, ""));
    return `da:${daSlug || "unknown"}`;
  }
  const rawSubject = question?.subjectSlug || question?.subject || "unknown";
  return normalizeMockSubjectKey(rawSubject) || "unknown";
};

export const getMockQuestionYearSetIdentity = (question = {}) => (
  getQuestionYearSetIdentity(question, getQuestionTrack(question))
);

const getMockQuestionSubtopicSlugs = (question = {}) => {
  const values = [];
  const subtopics = Array.isArray(question?.subtopics) ? question.subtopics : [];
  subtopics.forEach((subtopic) => {
    values.push(subtopic?.slug, subtopic?.label);
  });
  values.push(question?.subtopic, question?.topic);
  return new Set(values.map(slugifyMockFilterToken).filter(Boolean));
};

export const filterMockQuestionsByScope = (
  questions = [],
  { selectedSubjects = [], selectedSubtopics = [] } = {}
) => {
  const subjectSet = new Set(
    (Array.isArray(selectedSubjects) ? selectedSubjects : [])
      .map(normalizeMockSubjectKey)
      .filter(Boolean)
  );
  const subtopicSet = new Set(
    (Array.isArray(selectedSubtopics) ? selectedSubtopics : [])
      .map(slugifyMockFilterToken)
      .filter(Boolean)
  );

  return (Array.isArray(questions) ? questions : []).filter((question) => {
    if (subjectSet.size > 0 && !subjectSet.has(getMockQuestionSubjectKey(question))) {
      return false;
    }
    if (subtopicSet.size > 0) {
      const questionSubtopics = getMockQuestionSubtopicSlugs(question);
      if (![...subtopicSet].some((slug) => questionSubtopics.has(slug))) {
        return false;
      }
    }
    return true;
  });
};

const OPTION_LABELS = ["A", "B", "C", "D", "E"];
const REMOTE_GATEOVERFLOW_BLOB_RE = /https:\/\/(?:[a-z0-9-]+\.)?gateoverflow\.in\/\?qa=blob(?:&amp;|&)qa_blobid=\d+/i;
const IMAGE_SRC_RE = /<img\b[^>]*\bsrc=(["'])(.*?)\1/gi;

const stripHtmlToText = (html = "") => (
  String(html || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
);

const normalizeOptionLabel = (value = "") => String(value || "").trim().toUpperCase();

const normalizeRawOptions = (rawOptions = []) => {
  const options = [];
  const seen = new Set();

  const pushOption = (rawLabel, rawValue, index) => {
    const label = normalizeOptionLabel(rawLabel || OPTION_LABELS[index]);
    if (!label || seen.has(label)) {
      return;
    }

    const html = String(rawValue ?? "").trim();
    const text = stripHtmlToText(html);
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
};

const extractOptionsFromQuestionHtml = (questionHtml = "") => extractEmbeddedOptions(questionHtml);

export const getMockQuestionOptions = (question = {}) => {
  if (Array.isArray(question?.normalizedOptions) && question.normalizedOptions.length > 0) {
    return normalizeRawOptions(question.normalizedOptions);
  }

  const rawOptions = normalizeRawOptions(question?.options);
  if (rawOptions.length > 0) {
    return rawOptions;
  }

  return extractOptionsFromQuestionHtml(question?.question || "");
};

export const extractMockImageSources = (question = {}) => {
  const htmlFragments = [question?.question || ""];
  if (Array.isArray(question?.options)) {
    question.options.forEach((option) => {
      htmlFragments.push(
        typeof option === "object" && option
          ? (option.html || option.text || option.value || "")
          : option
      );
    });
  }
  if (Array.isArray(question?.normalizedOptions)) {
    question.normalizedOptions.forEach((option) => {
      htmlFragments.push(option?.html || option?.text || "");
    });
  }

  const sources = [];
  htmlFragments.forEach((fragment) => {
    for (const match of String(fragment || "").matchAll(IMAGE_SRC_RE)) {
      const src = String(match[2] || "").trim();
      if (src) {
        sources.push(src);
      }
    }
  });
  return sources;
};

const hasValidAnswerForType = (answerRecord = null, type = "") => {
  const normalizedType = normalizeMockType(type);
  if (!normalizedType) {
    return false;
  }

  if (!answerRecord || typeof answerRecord !== "object") {
    return false;
  }

  if (normalizedType === "MCQ") {
    if (Array.isArray(answerRecord.answer)) {
      return answerRecord.answer.map(normalizeOptionLabel).some(Boolean);
    }
    return Boolean(normalizeOptionLabel(answerRecord.answer));
  }

  if (normalizedType === "MSQ") {
    if (Array.isArray(answerRecord.answer)) {
      return answerRecord.answer.map(normalizeOptionLabel).some(Boolean);
    }
    if (typeof answerRecord.answer === "string") {
      const parts = answerRecord.answer.split(/[\s,;|]+/).map(normalizeOptionLabel).filter(Boolean);
      return parts.length > 0;
    }
    return false;
  }

  if (normalizedType === "NAT") {
    const values = Array.isArray(answerRecord.answer)
      ? answerRecord.answer
      : [answerRecord.answer];
    return values.some((value) => {
      const trimmed = String(value ?? "").trim();
      return trimmed !== "" && !Number.isNaN(Number(trimmed));
    });
  }

  if (normalizedType === "MULTI_NAT" || normalizedType === "MULTI_BLANK_NAT") {
    return Array.isArray(answerRecord.answer)
      && answerRecord.answer.length > 0
      && answerRecord.answer.every((value) => {
        const trimmed = String(value ?? "").trim();
        return trimmed !== "" && !Number.isNaN(Number(trimmed));
      });
  }

  return false;
};

export const validateMockQuestionForPool = ({
  question = null,
  questionMeta = null,
  answerRecord = null,
} = {}) => {
  const issues = [];
  const questionUid = String(question?.question_uid || questionMeta?.questionUid || "").trim();

  const options = getMockQuestionOptions(question || {});
  const structuredOptionCount = Math.max(
    normalizeRawOptions(question?.options).length,
    Array.isArray(question?.normalizedOptions) ? normalizeRawOptions(question.normalizedOptions).length : 0
  );
  const embeddedOptionCount = extractOptionsFromQuestionHtml(question?.question || "").length;
  const conflictOptionCount = Math.max(
    structuredOptionCount,
    countStructuredEmbeddedOptions(question?.question || ""),
  );
  const hasOptions = options.length >= 2 || structuredOptionCount >= 2 || embeddedOptionCount >= 2;

  const typeResolution = resolveQuestionType({
    candidates: [
      { source: "answer_record", type: answerRecord?.type },
      { source: "question_meta", type: questionMeta?.type },
      { source: "answer_meta", type: question?.answer_meta?.type },
      { source: "answerMeta", type: question?.answerMeta?.type },
      { source: "question.type", type: question?.type },
    ],
    optionCount: Math.max(options.length, structuredOptionCount, embeddedOptionCount),
    conflictOptionCount,
    answer: answerRecord?.answer ?? question?.answer_meta?.answer ?? question?.answerMeta?.answer,
  });
  const type = typeResolution.type;
  issues.push(...typeResolution.issues);

  if (!question || typeof question !== "object") {
    issues.push("missing_question");
  }
  if (!questionUid) {
    issues.push("missing_question_uid");
  }
  if (!questionMeta || questionMeta.scorable !== true) {
    issues.push("unscorable_meta");
  }
  const isDeferredHydration = Boolean(
    question?.detailShardKey
    || question?.track === "da"
    || questionUid.startsWith("da:")
    || questionUid.startsWith("APT-")
    || Boolean(question?._detailShard)
    || (question?.preview && !question?.question)
  ) && !Boolean(
    String(question?.question || "").trim()
    && Array.isArray(question?.options)
    && question.options.length > 0
  );

  const imageSources = extractMockImageSources(question || {});
  const hasQuestionText = stripHtmlToText(question?.question || question?.preview || question?.searchText || "") !== "";
  const hasQuestionImage = imageSources.length > 0;
  if (!hasQuestionText && !hasQuestionImage) {
    issues.push("missing_question_content");
  }

  const remoteBlobSources = imageSources.filter((src) => REMOTE_GATEOVERFLOW_BLOB_RE.test(src));
  if (remoteBlobSources.length > 0) {
    issues.push("remote_gateoverflow_image");
  }

  const hasMixedOptionSources = structuredOptionCount > 0 && hasEmbeddedOptions(question?.question || "");
  const optionLabels = new Set(options.map((option) => normalizeOptionLabel(option?.label)).filter(Boolean));
  const objectiveType = normalizeMockType(type);

  if (objectiveType && !hasValidAnswerForType(answerRecord, objectiveType) && !isDeferredHydration) {
    issues.push("missing_answer");
  }

  if ((objectiveType === "MCQ" || objectiveType === "MSQ") && options.length === 0 && !isDeferredHydration) {
    issues.push("missing_options");
  }

  if (objectiveType === "MCQ") {
    if (Array.isArray(answerRecord?.answer)) {
      const missingAnswerLabels = answerRecord.answer
        .map(normalizeOptionLabel)
        .filter((label) => label && optionLabels.size > 0 && !optionLabels.has(label));
      if (missingAnswerLabels.length > 0 && optionLabels.size > 0) {
        issues.push("answer_option_mismatch");
      }
    } else {
      const answerLabel = normalizeOptionLabel(answerRecord?.answer);
      if (answerLabel && optionLabels.size > 0 && !optionLabels.has(answerLabel)) {
        issues.push("answer_option_mismatch");
      }
    }
  }

  if (objectiveType === "MSQ") {
    const rawAnswers = Array.isArray(answerRecord?.answer)
      ? answerRecord.answer
      : (typeof answerRecord?.answer === "string" ? answerRecord.answer.split(/[\s,;|]+/) : []);
    const missingAnswerLabels = rawAnswers
      .map(normalizeOptionLabel)
      .filter((label) => label && optionLabels.size > 0 && !optionLabels.has(label));
    if (missingAnswerLabels.length > 0 && optionLabels.size > 0) {
      issues.push("answer_option_mismatch");
    }
  }

  return {
    valid: issues.length === 0,
    issues,
    questionUid,
    type,
    optionCount: options.length,
    structuredOptionCount,
    embeddedOptionCount,
    hasMixedOptionSources,
    imageCount: imageSources.length,
  };
};

export const normalizeMockType = (value = "") => {
  const normalized = String(value || "").trim().toUpperCase();
  return MOCK_OBJECTIVE_TYPES.includes(normalized) ? normalized : "";
};

export const normalizeMockAutoAwardType = (value = "") => {
  const normalized = String(value || "").trim().toUpperCase();
  if (normalized === "MTA") {
    return "MARKS_TO_ALL";
  }
  return MOCK_AUTO_AWARD_TYPES.includes(normalized) ? normalized : "";
};

export const normalizeMockTimeSpentSeconds = (value = 0) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 0;
  }
  return Math.max(0, Math.round(parsed));
};

export const formatMockAttemptTitle = (attempt = {}, { fallback = "Mock Test", separator = " - " } = {}) => {
  const customTitle = String(attempt?.customTitle || "").trim();
  if (customTitle) {
    return customTitle;
  }
  const kindTitle = String(attempt?.kindTitle || "").trim();
  const paperLabel = String(attempt?.selectedPaperLabel || "").trim();
  if (paperLabel) {
    return `${kindTitle || fallback}${separator}${paperLabel}`;
  }
  return kindTitle || fallback;
};

export const formatMockTimeSpent = (value = 0) => {
  const totalSeconds = normalizeMockTimeSpentSeconds(value);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    if (minutes === 0 && seconds === 0) {
      return `${hours}h`;
    }
    if (seconds === 0) {
      return `${hours}h ${minutes}m`;
    }
    return `${hours}h ${minutes}m ${String(seconds).padStart(2, "0")}s`;
  }

  if (minutes <= 0) {
    return `${seconds}s`;
  }

  if (seconds === 0) {
    return `${minutes}m`;
  }

  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
};

export const isMockAutoAwardType = (value = "") => (
  Boolean(normalizeMockAutoAwardType(value))
);

export const getNegativeMarksForQuestion = (type = "", marks = 0) => {
  const normalizedType = normalizeMockType(type);
  const numericMarks = Number(marks);
  if (normalizedType !== "MCQ" || !Number.isFinite(numericMarks) || numericMarks <= 0) {
    return 0;
  }
  return numericMarks === 1 ? 0.3333333333 : 0.6666666667;
};

export const hasMeaningfulResponse = (response, type = "") => {
  const normalizedType = normalizeMockType(type);

  if (normalizedType === "MSQ") {
    return Array.isArray(response)
      && response.some((value) => String(value || "").trim() !== "");
  }

  if (normalizedType === "NAT") {
    if (typeof response === "number") {
      return Number.isFinite(response);
    }

    const raw = String(response ?? "").trim();
    return raw !== "" && Number.isFinite(Number(raw));
  }

  if (normalizedType === "MULTI_NAT" || normalizedType === "MULTI_BLANK_NAT") {
    return Array.isArray(response)
      && response.length > 0
      && response.every((value) => {
        const raw = String(value ?? "").trim();
        return raw !== "" && Number.isFinite(Number(raw));
      });
  }

  if (normalizedType === "MCQ") {
    return String(response ?? "").trim() !== "";
  }

  return false;
};

export const formatMockResponse = (response, type = "") => {
  const normalizedType = normalizeMockType(type);

  if (!hasMeaningfulResponse(response, normalizedType)) {
    return "Not answered";
  }

  if (normalizedType === "MSQ") {
    return Array.isArray(response)
      ? response.join(", ")
      : String(response);
  }

  if (normalizedType === "MULTI_NAT" || normalizedType === "MULTI_BLANK_NAT") {
    return Array.isArray(response)
      ? response.join(", ")
      : String(response);
  }

  return String(response ?? "").trim();
};

export const formatExpectedAnswer = (answerRecord = null) => {
  if (!answerRecord || !answerRecord.type) {
    return "Unavailable";
  }

  if (answerRecord.is_defective || (answerRecord.type === "MCQ" && answerRecord.answer == null)) {
    return "None (Defective Question - Excluded from scoring)";
  }

  if (isMockAutoAwardType(answerRecord.type)) {
    return "Awarded to all";
  }

  const type = normalizeMockType(answerRecord.type);
  if (type === "MCQ") {
    if (Array.isArray(answerRecord.answer)) {
      return answerRecord.answer.map((v) => String(v || "").trim().toUpperCase()).filter(Boolean).join(" or ") || "Unavailable";
    }
    return String(answerRecord.answer || "").trim().toUpperCase() || "Unavailable";
  }

  if (type === "MSQ") {
    return Array.isArray(answerRecord.answer)
      ? answerRecord.answer.map((value) => String(value || "").trim().toUpperCase()).filter(Boolean).join(", ")
      : "Unavailable";
  }

  if (type === "NAT") {
    if (Array.isArray(answerRecord.tolerance?.ranges) && answerRecord.tolerance.ranges.length > 0) {
      return answerRecord.tolerance.ranges
        .map((r) => {
          const min = r.min ?? r.lower;
          const max = r.max ?? r.upper;
          return min === max ? `${min}` : `${min} to ${max}`;
        })
        .join(" or ");
    }

    const values = Array.isArray(answerRecord.answer)
      ? answerRecord.answer
      : [answerRecord.answer];
    const formattedValues = values
      .map((value) => String(value ?? "").trim())
      .filter(Boolean);
    if (!formattedValues.length) {
      return "Unavailable";
    }

    const tolerance = Number(answerRecord.tolerance?.abs ?? 0);
    if (tolerance > 0) {
      return `${formattedValues.join(" / ")} (+/- ${tolerance})`;
    }

    return formattedValues.join(" / ");
  }

  if (type === "MULTI_NAT" || type === "MULTI_BLANK_NAT") {
    return Array.isArray(answerRecord.answer)
      ? answerRecord.answer.join(", ")
      : String(answerRecord.answer ?? "Unavailable");
  }

  return "Unavailable";
};

export const buildMockQuestionResult = ({
  question = null,
  questionMeta = null,
  response,
  answerRecord = null,
  timeSpentSeconds = 0,
} = {}) => {
  const questionUid = String(question?.question_uid || questionMeta?.questionUid || "").trim();
  const options = getMockQuestionOptions(question || {});
  const typeResolution = resolveQuestionType({
    candidates: [
      { source: "answer_record", type: answerRecord?.type },
      { source: "question_meta", type: questionMeta?.type },
      { source: "answer_meta", type: question?.answer_meta?.type },
      { source: "answerMeta", type: question?.answerMeta?.type },
      { source: "question.type", type: question?.type },
    ],
    optionCount: options.length,
    conflictOptionCount: Math.max(
      normalizeRawOptions(question?.options).length,
      countStructuredEmbeddedOptions(question?.question || ""),
    ),
    answer: answerRecord?.answer ?? question?.answer_meta?.answer ?? question?.answerMeta?.answer,
  });
  const type = typeResolution.type;
  const explicitAutoAwarded = Boolean(
    questionMeta?.autoAwarded
    || question?.autoAwarded
    || question?.unavailable
  );
  const autoAwarded = Boolean(
    explicitAutoAwarded || (type && isMockAutoAwardType(type))
  );
  const bonusReason = autoAwarded
    ? (
      questionMeta?.bonusReason
      || question?.bonusReason
      || (question?.unavailable
        ? "unavailable"
        : (type && isMockAutoAwardType(type) ? "official_mta" : "mock_data_issue"))
    )
    : undefined;
  const rawMarks = questionMeta?.marks ?? question?.marks ?? 0;
  const marks = Number(rawMarks || 0);
  const negativeMarks = autoAwarded
    ? 0
    : (Number.isFinite(Number(questionMeta?.negativeMarks))
      ? Number(questionMeta.negativeMarks)
      : getNegativeMarksForQuestion(type, marks));
  const answered = autoAwarded ? false : hasMeaningfulResponse(response, type);
  const normalizedTimeSpentSeconds = normalizeMockTimeSpentSeconds(timeSpentSeconds);

  const baseResult = {
    questionUid,
    section: questionMeta?.section || null,
    orderIndex: Number(questionMeta?.orderIndex || 0),
    type,
    marks: Number.isFinite(marks) ? marks : 0,
    negativeMarks,
    answered,
    response,
    answerRecord,
    scoreDelta: 0,
    status: answered ? "incorrect" : "unanswered",
    correct: false,
    autoAwarded,
    ...(bonusReason ? { bonusReason } : {}),
    timeSpentSeconds: normalizedTimeSpentSeconds,
    slowThresholdSeconds: MOCK_SLOW_QUESTION_THRESHOLD_SECONDS,
    timeExceededThreshold: normalizedTimeSpentSeconds > MOCK_SLOW_QUESTION_THRESHOLD_SECONDS,
  };

  if (autoAwarded) {
    return {
      ...baseResult,
      status: "bonus",
      scoreDelta: Number.isFinite(marks) ? marks : 0,
    };
  }

  if (!type || typeResolution.issues.length > 0) {
    return {
      ...baseResult,
      status: "excluded",
      correct: false,
      scoreDelta: 0,
      marks: 0,
      negativeMarks: 0,
      excluded: true,
      exclusionReason: typeResolution.issues[0] || "missing_type",
      typeResolutionIssues: typeResolution.issues.length > 0 ? typeResolution.issues : ["missing_type"],
    };
  }

  if (!answered) {
    return baseResult;
  }

  if (!answerRecord) {
    return {
      ...baseResult,
      status: "missing_answer",
    };
  }

  const hasValidOptionResponse = type === "MCQ"
    ? /^[A-E]$/i.test(String(response ?? "").trim())
    : (type === "MSQ"
      ? Array.isArray(response) && response.length > 0 && response.every((value) => /^[A-E]$/i.test(String(value ?? "").trim()))
      : true);
  if (!hasValidOptionResponse) {
    return {
      ...baseResult,
      status: "excluded",
      correct: false,
      scoreDelta: 0,
      marks: 0,
      negativeMarks: 0,
      excluded: true,
      exclusionReason: "invalid_response_for_type",
      typeResolutionIssues: ["invalid_response_for_type"],
    };
  }

  const evaluation = evaluateAnswer(answerRecord, response);
  if (evaluation.status === "excluded" || answerRecord?.is_defective) {
    return {
      ...baseResult,
      status: "excluded",
      correct: false,
      scoreDelta: 0,
      marks: 0,
      negativeMarks: 0,
      excluded: true,
    };
  }

  if (evaluation.status === "evaluated" && evaluation.correct) {
    return {
      ...baseResult,
      status: "correct",
      correct: true,
      scoreDelta: marks,
    };
  }

  if (evaluation.status === "evaluated" || evaluation.status === "invalid_input") {
    return {
      ...baseResult,
      status: "incorrect",
      scoreDelta: negativeMarks > 0 ? -negativeMarks : 0,
    };
  }

  return {
    ...baseResult,
    status: evaluation.status || "missing_answer",
  };
};

const roundMockMarks4 = (value = 0) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric === 0) return 0;
  const rounded = Number(numeric.toFixed(4));
  return Object.is(rounded, -0) ? 0 : rounded;
};

const roundMockPercent1 = (numerator = 0, denominator = 0) => {
  const num = Number(numerator);
  const den = Number(denominator);
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) {
    return null;
  }
  const rounded = Number(((num / den) * 100).toFixed(1));
  return Object.is(rounded, -0) ? 0 : rounded;
};

export const formatMockMarks = (value = 0) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric === 0) return "0";
  const rounded = Number(numeric.toFixed(2));
  return Object.is(rounded, -0) ? "0" : String(rounded);
};

export const formatMockNegativeMarks = (value = 0) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric === 0) return "0";
  const rounded = Number(Math.abs(numeric).toFixed(2));
  return rounded === 0 ? "0" : `-${rounded}`;
};

export const formatMockPercent = (value) => {
  if (value === null || value === undefined || value === "") {
    return "—";
  }
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return "—";
  }
  const rounded = Number(numeric.toFixed(1));
  return `${Object.is(rounded, -0) ? 0 : rounded}%`;
};

const createEmptyMockMetricsBucket = () => ({
  total: 0,
  attempted: 0,
  correct: 0,
  incorrect: 0,
  unanswered: 0,
  bonus: 0,
  excluded: 0,
  score: 0,
  maxScore: 0,
  positiveMarks: 0,
  bonusMarks: 0,
  negativeMarks: 0,
  negativeQuestionCount: 0,
});

const applyResultToMockMetricsBucket = (bucket, result = {}) => {
  const scoreDelta = Number.isFinite(Number(result.scoreDelta)) ? Number(result.scoreDelta) : 0;
  const marks = Number(result.marks);
  const isExcluded = result.status === "excluded" || Boolean(result.excluded);

  bucket.total += 1;
  bucket.score += scoreDelta;

  if (Number.isFinite(marks) && marks > 0 && !isExcluded) {
    bucket.maxScore += marks;
  }

  if (isExcluded) {
    bucket.excluded += 1;
    return;
  }

  if (result.status === "bonus") {
    bucket.bonus += 1;
    if (scoreDelta > 0) {
      bucket.bonusMarks += scoreDelta;
    }
    return;
  }

  const isAnswered = result.answered !== undefined
    ? Boolean(result.answered)
    : (result.status === "correct" || result.status === "incorrect" || result.status === "missing_answer");

  if (!isAnswered) {
    bucket.unanswered += 1;
    return;
  }

  bucket.attempted += 1;
  const isCorrect = result.status === "correct" || Boolean(result.correct);
  if (isCorrect) {
    bucket.correct += 1;
    if (scoreDelta > 0) {
      bucket.positiveMarks += scoreDelta;
    }
    return;
  }

  bucket.incorrect += 1;
  if (scoreDelta < 0) {
    bucket.negativeMarks += Math.abs(scoreDelta);
    bucket.negativeQuestionCount += 1;
  }
};

export const finalizeMockMetricsBucket = (bucket = {}) => {
  const total = Math.max(0, Math.round(Number(bucket.total || 0)));
  const attempted = Math.max(0, Math.round(Number(bucket.attempted || 0)));
  const correct = Math.max(0, Math.round(Number(bucket.correct || 0)));
  const incorrect = Math.max(0, Math.round(Number(bucket.incorrect || 0)));
  const unanswered = Math.max(0, Math.round(Number(bucket.unanswered || 0)));
  const bonus = Math.max(0, Math.round(Number(bucket.bonus || 0)));
  const excluded = Math.max(0, Math.round(Number(bucket.excluded || 0)));
  const score = roundMockMarks4(bucket.score);
  const maxScore = roundMockMarks4(bucket.maxScore);
  const positiveMarks = roundMockMarks4(bucket.positiveMarks);
  const bonusMarks = roundMockMarks4(bucket.bonusMarks);
  const negativeMarks = roundMockMarks4(bucket.negativeMarks);
  const negativeQuestionCount = Math.max(0, Math.round(Number(bucket.negativeQuestionCount || 0)));

  return {
    total,
    attempted,
    correct,
    incorrect,
    unanswered,
    bonus,
    excluded,
    score,
    maxScore,
    positiveMarks,
    bonusMarks,
    negativeMarks,
    negativeQuestionCount,
    accuracy: roundMockPercent1(correct, attempted),
    attemptRate: roundMockPercent1(attempted, attempted + unanswered),
    scorePercentage: roundMockPercent1(score, maxScore),
  };
};

export const computeMockMetricsFromResults = (results = []) => {
  const bucket = createEmptyMockMetricsBucket();
  (Array.isArray(results) ? results : []).forEach((result) => {
    if (!result || typeof result !== "object") return;
    applyResultToMockMetricsBucket(bucket, result);
  });
  return finalizeMockMetricsBucket(bucket);
};

const normalizeMockTypeBucket = (rawType = "") => {
  const upper = String(rawType || "").trim().toUpperCase();
  if (upper === "MCQ") return "MCQ";
  if (upper === "MSQ") return "MSQ";
  if (upper === "NAT" || upper === "MULTI_NAT" || upper === "MULTI_BLANK_NAT") return "NAT";
  return "";
};

export const buildMockTypeBreakdown = (results = []) => {
  const buckets = new Map();
  const order = ["MCQ", "MSQ", "NAT"];

  (Array.isArray(results) ? results : []).forEach((result) => {
    if (!result || typeof result !== "object") return;
    const isExcluded = result.status === "excluded" || Boolean(result.excluded);
    if (isExcluded || result.status === "bonus") return;
    const bucketKey = normalizeMockTypeBucket(result.type);
    if (!bucketKey) return;
    if (!buckets.has(bucketKey)) {
      buckets.set(bucketKey, createEmptyMockMetricsBucket());
    }
    applyResultToMockMetricsBucket(buckets.get(bucketKey), result);
  });

  return order
    .filter((type) => buckets.has(type))
    .map((type) => ({
      type,
      ...finalizeMockMetricsBucket(buckets.get(type)),
    }));
};

const extractAttemptQuestionResults = (attempt = {}) => {
  const safe = attempt && typeof attempt === "object" ? attempt : {};
  const toResultList = (items, status) => (
    (Array.isArray(items) ? items : [])
      .filter((item) => item && typeof item === "object")
      .map((item) => ({
        ...item,
        status,
        answered: status === "correct" || status === "incorrect",
        correct: status === "correct",
        excluded: status === "excluded",
      }))
  );

  return [
    ...toResultList(safe.correctQuestions, "correct"),
    ...toResultList(safe.incorrectQuestions, "incorrect"),
    ...toResultList(safe.unansweredQuestions, "unanswered"),
    ...toResultList(safe.bonusQuestions, "bonus"),
    ...toResultList(safe.excludedQuestions, "excluded"),
  ];
};

export const computeMockMetricsFromAttempt = (attempt = {}) => {
  const safe = attempt && typeof attempt === "object" ? attempt : {};
  const records = extractAttemptQuestionResults(safe);
  const derived = records.length > 0 ? computeMockMetricsFromResults(records) : null;

  const hasTopCounts = [safe.correct, safe.incorrect, safe.unanswered, safe.attempted]
    .some((value) => Number.isFinite(Number(value)));
  const hasTopScore = Number.isFinite(Number(safe.score));
  const hasTopMax = Number.isFinite(Number(safe.maxScore)) && Number(safe.maxScore) > 0;

  if (derived && !hasTopCounts) {
    const score = hasTopScore ? roundMockMarks4(safe.score) : derived.score;
    const maxScore = hasTopMax ? roundMockMarks4(safe.maxScore) : derived.maxScore;
    return {
      ...derived,
      score,
      maxScore,
      scorePercentage: roundMockPercent1(score, maxScore),
    };
  }

  const correct = hasTopCounts ? Math.max(0, Math.round(Number(safe.correct || 0))) : (derived?.correct ?? 0);
  const incorrect = hasTopCounts ? Math.max(0, Math.round(Number(safe.incorrect || 0))) : (derived?.incorrect ?? 0);
  const unanswered = hasTopCounts ? Math.max(0, Math.round(Number(safe.unanswered || 0))) : (derived?.unanswered ?? 0);
  const bonus = Number.isFinite(Number(safe.bonus))
    ? Math.max(0, Math.round(Number(safe.bonus)))
    : (derived?.bonus ?? 0);
  const excluded = Number.isFinite(Number(safe.excluded))
    ? Math.max(0, Math.round(Number(safe.excluded)))
    : (derived?.excluded ?? 0);
  const attempted = Number.isFinite(Number(safe.attempted))
    ? Math.max(0, Math.round(Number(safe.attempted)))
    : correct + incorrect;
  const score = hasTopScore ? roundMockMarks4(safe.score) : (derived?.score ?? 0);
  const maxScore = hasTopMax ? roundMockMarks4(safe.maxScore) : (derived?.maxScore ?? 0);
  const negativeMarks = derived?.negativeMarks ?? 0;
  const negativeQuestionCount = derived?.negativeQuestionCount ?? 0;
  const bonusMarks = derived?.bonusMarks ?? 0;
  const hasCompleteCorrectRecords = derived
    && Array.isArray(safe.correctQuestions)
    && safe.correctQuestions.length >= correct;
  const positiveMarks = hasCompleteCorrectRecords
    ? derived.positiveMarks
    : roundMockMarks4(Math.max(0, score + negativeMarks - bonusMarks));

  return finalizeMockMetricsBucket({
    total: attempted + unanswered + bonus + excluded,
    attempted,
    correct,
    incorrect,
    unanswered,
    bonus,
    excluded,
    score,
    maxScore,
    positiveMarks,
    bonusMarks,
    negativeMarks,
    negativeQuestionCount,
  });
};

export const buildMockResultSummary = ({
  questions = [],
  responses = {},
  questionMetaByUid = {},
  questionTimeSpentByUid = {},
  getAnswerRecord = () => null,
} = {}) => {
  const overallBucket = createEmptyMockMetricsBucket();
  const gaBucket = createEmptyMockMetricsBucket();
  const csBucket = createEmptyMockMetricsBucket();
  const timeAnalysis = {
    totalSeconds: 0,
    averageSeconds: 0,
    slowQuestionCount: 0,
    slowThresholdSeconds: MOCK_SLOW_QUESTION_THRESHOLD_SECONDS,
  };
  const perQuestionResult = {};

  questions.forEach((question) => {
    const questionUid = String(question?.question_uid || "").trim();
    if (!questionUid) {
      return;
    }

    const questionMeta = questionMetaByUid[questionUid] || null;
    const answerRecord = getAnswerRecord(question);
    const result = buildMockQuestionResult({
      question,
      questionMeta,
      response: responses[questionUid],
      answerRecord,
      timeSpentSeconds: questionTimeSpentByUid[questionUid],
    });

    perQuestionResult[questionUid] = result;
    timeAnalysis.totalSeconds += result.timeSpentSeconds;
    if (result.timeExceededThreshold) {
      timeAnalysis.slowQuestionCount += 1;
    }

    applyResultToMockMetricsBucket(overallBucket, result);
    const sectionBucket = result.section === "GA" ? gaBucket : csBucket;
    applyResultToMockMetricsBucket(sectionBucket, result);
  });

  const finalizedOverall = finalizeMockMetricsBucket(overallBucket);
  const finalizedGa = finalizeMockMetricsBucket(gaBucket);
  const finalizedCs = finalizeMockMetricsBucket(csBucket);
  const typeBreakdown = buildMockTypeBreakdown(Object.values(perQuestionResult));

  timeAnalysis.totalSeconds = normalizeMockTimeSpentSeconds(timeAnalysis.totalSeconds);
  timeAnalysis.averageSeconds = questions.length > 0
    ? Math.round(timeAnalysis.totalSeconds / questions.length)
    : 0;

  return {
    attempted: finalizedOverall.attempted,
    correct: finalizedOverall.correct,
    incorrect: finalizedOverall.incorrect,
    unanswered: finalizedOverall.unanswered,
    bonus: finalizedOverall.bonus,
    excluded: finalizedOverall.excluded,
    score: finalizedOverall.score,
    maxScore: finalizedOverall.maxScore,
    positiveMarks: finalizedOverall.positiveMarks,
    bonusMarks: finalizedOverall.bonusMarks,
    negativeMarks: finalizedOverall.negativeMarks,
    negativeQuestionCount: finalizedOverall.negativeQuestionCount,
    accuracy: finalizedOverall.accuracy,
    attemptRate: finalizedOverall.attemptRate,
    scorePercentage: finalizedOverall.scorePercentage,
    typeBreakdown,
    sectionSummary: {
      GA: finalizedGa,
      CS: finalizedCs,
    },
    timeAnalysis,
    perQuestionResult,
  };
};

const TOPIC_STATUS_PRIORITY = Object.freeze({
  needs_review: 0,
  unattempted: 1,
  low_attempt: 2,
  on_track: 3,
  strong: 4,
  bonus_only: 5,
  excluded: 6,
});

const resolveTopicStatus = (metrics = {}) => {
  const attempted = Number(metrics.attempted || 0);
  const unanswered = Number(metrics.unanswered || 0);
  const bonus = Number(metrics.bonus || 0);
  const accuracy = metrics.accuracy === null || metrics.accuracy === undefined ? null : Number(metrics.accuracy);
  const attemptRate = metrics.attemptRate === null || metrics.attemptRate === undefined ? 0 : Number(metrics.attemptRate);

  if (attempted > 0) {
    if (accuracy !== null && accuracy < 60) return "needs_review";
    if (attemptRate < 50) return "low_attempt";
    if (accuracy !== null && accuracy >= 80) return "strong";
    return "on_track";
  }
  if (unanswered > 0) return "unattempted";
  if (bonus > 0) return "bonus_only";
  return "excluded";
};

const resolveQuestionPillStatus = (result = {}) => {
  if (result.status === "excluded" || Boolean(result.excluded)) return "excluded";
  if (result.status === "bonus") return "bonus";
  if (result.status === "correct" || Boolean(result.correct)) return "correct";
  if (result.status === "incorrect" || result.status === "missing_answer" || Boolean(result.answered)) {
    return "incorrect";
  }
  return "unanswered";
};

const computeQuestionOrderKey = (result = {}, fallbackIndex = 0) => {
  const section = String(result.section || "").trim().toUpperCase();
  const sectionBase = section === "GA" ? 0 : 100000;
  const orderIndex = Number.parseInt(String(result.orderIndex || ""), 10);
  if (Number.isFinite(orderIndex) && orderIndex > 0) {
    return sectionBase + orderIndex;
  }
  return sectionBase + 50000 + fallbackIndex;
};

const formatTopicPillLabel = (result = {}, fallbackIndex = 0) => {
  if (result.label) {
    return String(result.label).trim();
  }
  const section = String(result.section || "").trim().toUpperCase();
  const orderIndex = Number.parseInt(String(result.orderIndex || ""), 10);
  if ((section === "GA" || section === "CS") && Number.isFinite(orderIndex) && orderIndex > 0) {
    return `${section}-${orderIndex}`;
  }
  return `Q${fallbackIndex + 1}`;
};

const compareTopicItems = (left, right, sortBy = "priority") => {
  if (sortBy === "paper") {
    return (left.firstOrderKey - right.firstOrderKey)
      || String(left.title || "").localeCompare(String(right.title || ""));
  }
  const leftPriority = TOPIC_STATUS_PRIORITY[left.status] ?? 99;
  const rightPriority = TOPIC_STATUS_PRIORITY[right.status] ?? 99;
  if (leftPriority !== rightPriority) return leftPriority - rightPriority;
  if (right.negativeMarks !== left.negativeMarks) return right.negativeMarks - left.negativeMarks;
  if (right.incorrect !== left.incorrect) return right.incorrect - left.incorrect;
  if (right.unanswered !== left.unanswered) return right.unanswered - left.unanswered;
  const leftAcc = left.accuracy === null ? 101 : left.accuracy;
  const rightAcc = right.accuracy === null ? 101 : right.accuracy;
  if (leftAcc !== rightAcc) return leftAcc - rightAcc;
  return (left.firstOrderKey - right.firstOrderKey)
    || String(left.title || "").localeCompare(String(right.title || ""));
};

export const buildMockTopicBreakdown = ({
  questions = [],
  perQuestionResult = {},
  sortBy = "priority",
} = {}) => {
  const subjectMap = new Map();
  const normalizedSort = sortBy === "paper" ? "paper" : "priority";

  (Array.isArray(questions) ? questions : []).forEach((question, index) => {
    const questionUid = String(question?.question_uid || "").trim();
    if (!questionUid) return;

    const result = perQuestionResult?.[questionUid];
    if (!result || typeof result !== "object") return;

    const isGaSection = String(result.section || "").trim().toUpperCase() === "GA";
    const rawSubject = String(question?.subjectLabel || question?.subject || "").trim();
    const subjectName = isGaSection ? "General Aptitude" : (rawSubject || "Other");
    const subjectKey = isGaSection ? "general-aptitude" : (slugifyMockFilterToken(subjectName) || "other");

    const rawSubtopic = String(question?.subtopics?.[0]?.label || question?.subtopic || "").trim();
    const subtopicName = rawSubtopic || "General Concept";
    const subtopicKey = `${subjectKey}::${slugifyMockFilterToken(subtopicName) || "general-concept"}`;

    if (!subjectMap.has(subjectKey)) {
      subjectMap.set(subjectKey, {
        key: subjectKey,
        subject: subjectName,
        bucket: createEmptyMockMetricsBucket(),
        subtopicMap: new Map(),
        firstOrderKey: Number.POSITIVE_INFINITY,
        missedUids: [],
      });
    }

    const subjectEntry = subjectMap.get(subjectKey);
    if (!subjectEntry.subtopicMap.has(subtopicKey)) {
      subjectEntry.subtopicMap.set(subtopicKey, {
        key: subtopicKey,
        subtopic: subtopicName,
        subject: subjectName,
        bucket: createEmptyMockMetricsBucket(),
        questions: [],
        firstOrderKey: Number.POSITIVE_INFINITY,
        missedUids: [],
      });
    }

    const subtopicEntry = subjectEntry.subtopicMap.get(subtopicKey);
    const pillStatus = resolveQuestionPillStatus(result);
    const orderKey = computeQuestionOrderKey(result, index);
    const label = formatTopicPillLabel(result, index);

    applyResultToMockMetricsBucket(subjectEntry.bucket, result);
    applyResultToMockMetricsBucket(subtopicEntry.bucket, result);

    subjectEntry.firstOrderKey = Math.min(subjectEntry.firstOrderKey, orderKey);
    subtopicEntry.firstOrderKey = Math.min(subtopicEntry.firstOrderKey, orderKey);

    if (pillStatus === "incorrect" || pillStatus === "unanswered") {
      subjectEntry.missedUids.push(questionUid);
      subtopicEntry.missedUids.push(questionUid);
    }

    subtopicEntry.questions.push({
      questionUid,
      label,
      status: pillStatus,
      scoreDelta: Number.isFinite(Number(result.scoreDelta)) ? Number(result.scoreDelta) : 0,
      marks: Number.isFinite(Number(result.marks)) ? Number(result.marks) : 0,
      type: String(result.type || question?.type || "MCQ").trim().toUpperCase(),
      timeSpentSeconds: normalizeMockTimeSpentSeconds(result.timeSpentSeconds),
      orderKey,
    });
  });

  const allSubtopicsFlat = [];
  const subjects = Array.from(subjectMap.values()).map((subjectEntry) => {
    const subjectMetrics = finalizeMockMetricsBucket(subjectEntry.bucket);
    const subjectStatus = resolveTopicStatus(subjectMetrics);

    const subtopics = Array.from(subjectEntry.subtopicMap.values()).map((subtopicEntry) => {
      const subtopicMetrics = finalizeMockMetricsBucket(subtopicEntry.bucket);
      const subtopicStatus = resolveTopicStatus(subtopicMetrics);
      const sortedQuestions = [...subtopicEntry.questions].sort((a, b) => (
        (a.orderKey - b.orderKey) || a.label.localeCompare(b.label)
      ));
      const row = {
        key: subtopicEntry.key,
        title: subtopicEntry.subtopic,
        subtopic: subtopicEntry.subtopic,
        subject: subtopicEntry.subject,
        ...subtopicMetrics,
        status: subtopicStatus,
        isTopFocus: false,
        firstOrderKey: Number.isFinite(subtopicEntry.firstOrderKey) ? subtopicEntry.firstOrderKey : Number.MAX_SAFE_INTEGER,
        missedUids: subtopicEntry.missedUids,
        questions: sortedQuestions,
      };
      allSubtopicsFlat.push(row);
      return row;
    });

    subtopics.sort((left, right) => compareTopicItems(left, right, normalizedSort));

    return {
      key: subjectEntry.key,
      title: subjectEntry.subject,
      subject: subjectEntry.subject,
      ...subjectMetrics,
      status: subjectStatus,
      firstOrderKey: Number.isFinite(subjectEntry.firstOrderKey) ? subjectEntry.firstOrderKey : Number.MAX_SAFE_INTEGER,
      missedUids: subjectEntry.missedUids,
      subtopics,
    };
  });

  // Flag the single highest-priority subtopic that has incorrect or skipped items.
  const weakCandidates = allSubtopicsFlat.filter((row) => row.incorrect > 0 || row.unanswered > 0);
  if (weakCandidates.length > 0) {
    weakCandidates.sort((left, right) => compareTopicItems(left, right, "priority"));
    weakCandidates[0].isTopFocus = true;
  }

  subjects.sort((left, right) => compareTopicItems(left, right, normalizedSort));

  return {
    totalSubjects: subjects.length,
    totalSubtopics: allSubtopicsFlat.length,
    subjects,
  };
};

export const BRANCH_SECTION_INFO = Object.freeze({
  ec: {
    name: "GATE EC",
    full: "Electronics and Communication Engineering",
    short: "ECE",
    status: "Electronics & Communication",
    paletteTitle: "Electronics and Communication",
  },
  ee: {
    name: "GATE EE",
    full: "Electrical Engineering",
    short: "EE",
    status: "Electrical Engineering",
    paletteTitle: "Electrical Engineering",
  },
  me: {
    name: "GATE ME",
    full: "Mechanical Engineering",
    short: "ME",
    status: "Mechanical Engineering",
    paletteTitle: "Mechanical Engineering",
  },
  ce: {
    name: "GATE CE",
    full: "Civil Engineering",
    short: "CE",
    status: "Civil Engineering",
    paletteTitle: "Civil Engineering",
  },
  da: {
    name: "GATE DA",
    full: "Data Science and AI",
    short: "DA & AI",
    status: "Data Science & AI",
    paletteTitle: "Data Science and AI",
  },
  cse: {
    name: "GATE CSE",
    full: "Computer Science and Information Technology",
    short: "CS & IT",
    status: "Computer Science",
    paletteTitle: "Computer Science and IT",
  },
  it: {
    name: "GATE IT",
    full: "Information Technology",
    short: "IT",
    status: "Information Technology",
    paletteTitle: "Information Technology",
  },
});

export function resolveCoreSectionTrack({ currentQuestion = null, questions = [], attemptMeta = null } = {}) {
  // 1. If currentQuestion is technical (not GA), its track is primary
  if (
    currentQuestion &&
    !isAptitudeQuestion(currentQuestion) &&
    currentQuestion.subjectSlug !== "ga" &&
    currentQuestion.subject !== "General Aptitude"
  ) {
    const qTrack = normalizeBranchId(getQuestionTrack(currentQuestion));
    if (qTrack && qTrack !== "aptitude") {
      return qTrack;
    }
  }

  // 2. Inspect technical questions in the exam pool (Section 2)
  if (Array.isArray(questions) && questions.length > 0) {
    const coreQuestions = questions.filter(
      (q) => !isAptitudeQuestion(q) && q?.subjectSlug !== "ga" && q?.subject !== "General Aptitude"
    );
    if (coreQuestions.length > 0) {
      const trackCounts = {};
      for (const q of coreQuestions) {
        const tr = normalizeBranchId(getQuestionTrack(q));
        if (tr && tr !== "aptitude") {
          trackCounts[tr] = (trackCounts[tr] || 0) + 1;
        }
      }
      const sorted = Object.entries(trackCounts).sort((a, b) => b[1] - a[1]);
      if (sorted.length > 0 && sorted[0][0]) {
        return sorted[0][0];
      }
    }
  }

  // 3. Fall back to attemptMeta
  const metaTrack = normalizeBranchId(attemptMeta?.track);
  if (metaTrack && metaTrack !== "aptitude") {
    return metaTrack;
  }

  const paperKey = String(attemptMeta?.selectedPaperYearSetKey || "");
  if (paperKey) {
    const keyTrack = normalizeBranchId(paperKey.split(/[-:]/)[0]);
    if (keyTrack && keyTrack !== "aptitude") {
      return keyTrack;
    }
  }

  if (attemptMeta?.isDa) {
    return "da";
  }

  return "cse";
}

export function getBranchSectionInfo(trackOrBranch) {
  const norm = normalizeBranchId(trackOrBranch) || "cse";
  return BRANCH_SECTION_INFO[norm] || BRANCH_SECTION_INFO.cse;
}

