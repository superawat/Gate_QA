import {
  MOCK_SLOW_QUESTION_THRESHOLD_SECONDS,
  normalizeMockTimeSpentSeconds,
  resolveCoreSectionTrack,
} from "./mockTest";

const toCleanString = (value) => String(value ?? "").trim();

const normalizeReviewAttempt = (attempt = {}) => {
  const safe = attempt && typeof attempt === "object" ? attempt : {};
  const toList = (val) => (Array.isArray(val) ? val.filter((item) => item && item.questionUid) : []);
  return {
    id: toCleanString(safe.id || safe.testId || safe.submittedAt),
    submittedAt: toCleanString(safe.submittedAt || safe.startedAt || safe.createdAt),
    kindId: toCleanString(safe.kindId) || "custom",
    kindTitle: toCleanString(safe.kindTitle) || "Mock Test",
    selectedPaperLabel: toCleanString(safe.selectedPaperLabel),
    track: toCleanString(safe.track).toLowerCase(),
    questionCount: Number.isFinite(Number(safe.questionCount)) ? Number(safe.questionCount) : 0,
    durationMinutes: Number.isFinite(Number(safe.durationMinutes)) ? Number(safe.durationMinutes) : 0,
    score: Number.isFinite(Number(safe.score)) ? Number(safe.score) : 0,
    maxScore: Number.isFinite(Number(safe.maxScore)) ? Number(safe.maxScore) : 0,
    attempted: Number.isFinite(Number(safe.attempted)) ? Number(safe.attempted) : 0,
    correct: Number.isFinite(Number(safe.correct)) ? Number(safe.correct) : 0,
    incorrect: Number.isFinite(Number(safe.incorrect)) ? Number(safe.incorrect) : 0,
    unanswered: Number.isFinite(Number(safe.unanswered)) ? Number(safe.unanswered) : 0,
    bonus: Number.isFinite(Number(safe.bonus)) ? Number(safe.bonus) : 0,
    excluded: Number.isFinite(Number(safe.excluded)) ? Number(safe.excluded) : 0,
    gaUids: Array.isArray(safe.gaUids) ? safe.gaUids.map(toCleanString).filter(Boolean) : [],
    csUids: Array.isArray(safe.csUids) ? safe.csUids.map(toCleanString).filter(Boolean) : [],
    sectionSummary: safe.sectionSummary && typeof safe.sectionSummary === "object" ? safe.sectionSummary : null,
    timeAnalysis: safe.timeAnalysis && typeof safe.timeAnalysis === "object" ? safe.timeAnalysis : null,
    correctQuestions: toList(safe.correctQuestions),
    incorrectQuestions: toList(safe.incorrectQuestions),
    unansweredQuestions: toList(safe.unansweredQuestions),
    bonusQuestions: toList(safe.bonusQuestions),
    excludedQuestions: toList(safe.excludedQuestions),
  };
};

export const reconstructMockAttemptReviewData = (
  attempt = {},
  {
    resolveQuestionByUid = null,
    resolveAnswerForQuestion = null,
  } = {}
) => {
  const safeAttempt = normalizeReviewAttempt(attempt);
  const statusBuckets = [
    ["correct", safeAttempt.correctQuestions],
    ["incorrect", safeAttempt.incorrectQuestions],
    ["unanswered", safeAttempt.unansweredQuestions],
    ["bonus", safeAttempt.bonusQuestions],
    ["excluded", safeAttempt.excludedQuestions],
  ];

  const recordsByUid = new Map();
  statusBuckets.forEach(([status, records]) => {
    records.forEach((record) => {
      const uid = toCleanString(record?.questionUid);
      if (!uid || recordsByUid.has(uid)) return;
      recordsByUid.set(uid, { ...record, questionUid: uid, status });
    });
  });

  const explicitOrder = [...safeAttempt.gaUids, ...safeAttempt.csUids];
  const orderedRecords = [];
  const seenUids = new Set();

  explicitOrder.forEach((uid) => {
    if (seenUids.has(uid)) return;
    const match = recordsByUid.get(uid);
    if (!match) return;
    seenUids.add(uid);
    orderedRecords.push(match);
  });

  const remaining = Array.from(recordsByUid.values())
    .filter((rec) => !seenUids.has(rec.questionUid))
    .sort((left, right) => {
      const sectionRank = (value) => (value === "GA" ? 0 : value === "CS" ? 1 : 2);
      const rankDiff = sectionRank(left.section) - sectionRank(right.section);
      if (rankDiff !== 0) return rankDiff;
      const leftOrder = Number.isFinite(Number(left.orderIndex)) ? Number(left.orderIndex) : Number.MAX_SAFE_INTEGER;
      const rightOrder = Number.isFinite(Number(right.orderIndex)) ? Number(right.orderIndex) : Number.MAX_SAFE_INTEGER;
      if (leftOrder !== rightOrder) return leftOrder - rightOrder;
      return String(left.label || left.questionUid).localeCompare(String(right.label || right.questionUid));
    });

  orderedRecords.push(...remaining);

  const questions = [];
  const gaUids = [];
  const csUids = [];
  const responses = {};
  const questionTimeSpent = {};
  const perQuestionResult = {};
  const outcomeItems = [];
  const missedUids = [];
  const questionMetaByUid = {};
  const computedSections = {
    GA: { total: 0, attempted: 0, correct: 0, incorrect: 0, unanswered: 0, bonus: 0, excluded: 0, score: 0, maxScore: 0 },
    CS: { total: 0, attempted: 0, correct: 0, incorrect: 0, unanswered: 0, bonus: 0, excluded: 0, score: 0, maxScore: 0 },
  };

  orderedRecords.forEach((record, index) => {
    const uid = record.questionUid;
    const resolvedBase = typeof resolveQuestionByUid === "function" ? resolveQuestionByUid(uid) : null;
    const section = record.section === "GA" || uid.startsWith("APT-") || resolvedBase?.subjectSlug === "ga"
      ? "GA"
      : "CS";
    if (section === "GA") {
      gaUids.push(uid);
    } else {
      csUids.push(uid);
    }

    const questionObject = resolvedBase
      ? {
          ...resolvedBase,
          question_uid: resolvedBase.question_uid || uid,
          subjectLabel: resolvedBase.subjectLabel || resolvedBase.subject || record.subjectLabel || (section === "GA" ? "General Aptitude" : ""),
          subtopics: Array.isArray(resolvedBase.subtopics) && resolvedBase.subtopics.length > 0
            ? resolvedBase.subtopics
            : (record.subtopicLabel ? [{ label: record.subtopicLabel }] : []),
          track: resolvedBase.track || safeAttempt.track || undefined,
        }
      : {
          question_uid: uid,
          uid,
          title: record.label || uid,
          subject: record.subjectLabel || (section === "GA" ? "General Aptitude" : ""),
          subjectLabel: record.subjectLabel || (section === "GA" ? "General Aptitude" : ""),
          subjectSlug: section === "GA" ? "ga" : "",
          subtopics: record.subtopicLabel ? [{ label: record.subtopicLabel }] : [],
          type: record.type || "MCQ",
          track: safeAttempt.track || undefined,
          ...(record.marks ? { marks: record.marks } : {}),
          ...(record.negativeMarks != null ? { negativeMarks: record.negativeMarks } : {}),
        };

    questions.push(questionObject);

    const answerRecord = typeof resolveAnswerForQuestion === "function"
      ? resolveAnswerForQuestion(questionObject)
      : null;

    const isAnswered = record.status === "correct" || record.status === "incorrect";
    const isCorrect = record.status === "correct";
    const scoreDelta = Number.isFinite(Number(record.scoreDelta)) ? Number(record.scoreDelta) : 0;
    const inferredMarks = record.marks
      || (isCorrect && scoreDelta > 0 ? scoreDelta : (record.status === "bonus" && scoreDelta > 0 ? scoreDelta : 1));
    const displayLabel = record.label || `${section}-${index + 1}`;
    const timeSpentSeconds = normalizeMockTimeSpentSeconds(record.timeSpentSeconds);

    if (record.userResponse !== undefined) {
      responses[uid] = record.userResponse;
    }
    if (timeSpentSeconds > 0) {
      questionTimeSpent[uid] = timeSpentSeconds;
    }

    questionMetaByUid[uid] = {
      questionUid: uid,
      section,
      orderIndex: record.orderIndex || null,
      type: record.type || answerRecord?.type || questionObject.type || "MCQ",
      marks: inferredMarks,
      negativeMarks: record.negativeMarks ?? 0,
      scorable: record.status !== "excluded",
      autoAwarded: record.status === "bonus",
      ...(record.bonusReason ? { bonusReason: record.bonusReason } : {}),
      paperReady: false,
    };

    perQuestionResult[uid] = {
      questionUid: uid,
      label: displayLabel,
      section,
      orderIndex: record.orderIndex || null,
      type: record.type || answerRecord?.type || questionObject.type || "MCQ",
      marks: inferredMarks,
      negativeMarks: record.negativeMarks ?? 0,
      answered: isAnswered,
      correct: isCorrect,
      autoAwarded: record.status === "bonus",
      ...(record.bonusReason ? { bonusReason: record.bonusReason } : {}),
      excluded: record.status === "excluded",
      status: record.status,
      response: record.userResponse,
      answerRecord,
      scoreDelta,
      timeSpentSeconds,
      timeExceededThreshold: Boolean(record.timeExceededThreshold),
    };

    const bucketStats = computedSections[section];
    if (record.status === "excluded") {
      bucketStats.excluded += 1;
    } else {
      bucketStats.total += 1;
      bucketStats.maxScore += inferredMarks;
      bucketStats.score += scoreDelta;
      if (record.status === "bonus") {
        bucketStats.bonus += 1;
      } else if (isAnswered) {
        bucketStats.attempted += 1;
        if (isCorrect) bucketStats.correct += 1;
        else bucketStats.incorrect += 1;
      } else {
        bucketStats.unanswered += 1;
      }
    }

    if (record.status === "incorrect" || record.status === "unanswered") {
      missedUids.push(uid);
    }

    outcomeItems.push({
      questionUid: uid,
      label: displayLabel,
      type: record.type || answerRecord?.type || questionObject.type || "MCQ",
      status: record.status,
      ...(record.bonusReason ? { bonusReason: record.bonusReason } : {}),
      scoreDelta,
      timeSpentSeconds,
      userResponse: record.userResponse,
      answerRecord,
      question: questionObject,
      title: questionObject.title || "",
      subjectLabel: questionObject.subjectLabel || "",
      subtopicLabel: questionObject.subtopics?.[0]?.label || "",
    });
  });

  const roundSectionStats = (section) => ({
    ...section,
    score: Number(section.score.toFixed(2)),
    maxScore: Number(section.maxScore.toFixed(2)),
  });

  const savedSections = safeAttempt.sectionSummary;
  const hasSavedSections = Boolean(
    savedSections
    && ((savedSections.GA?.total || 0) + (savedSections.CS?.total || 0) > 0)
  );
  const sectionSummary = hasSavedSections
    ? savedSections
    : {
        GA: roundSectionStats(computedSections.GA),
        CS: roundSectionStats(computedSections.CS),
      };

  const resultSummary = {
    attempted: safeAttempt.attempted,
    correct: safeAttempt.correct,
    incorrect: safeAttempt.incorrect,
    unanswered: safeAttempt.unanswered,
    bonus: safeAttempt.bonus,
    excluded: safeAttempt.excluded,
    score: safeAttempt.score,
    maxScore: safeAttempt.maxScore,
    sectionSummary,
    timeAnalysis: safeAttempt.timeAnalysis || {
      totalSeconds: 0,
      averageSeconds: 0,
      slowQuestionCount: 0,
      slowThresholdSeconds: MOCK_SLOW_QUESTION_THRESHOLD_SECONDS,
    },
    perQuestionResult,
  };

  const attemptMeta = {
    kindId: safeAttempt.kindId,
    kindTitle: safeAttempt.kindTitle,
    selectedPaperLabel: safeAttempt.selectedPaperLabel,
    track: safeAttempt.track || resolveCoreSectionTrack({ questions, attemptMeta: { track: safeAttempt.track } }),
    questionCount: safeAttempt.questionCount || questions.length,
    durationMinutes: safeAttempt.durationMinutes,
    historyId: safeAttempt.id,
    submittedAt: safeAttempt.submittedAt,
    isHistoryReview: true,
  };

  return {
    orderedRecords,
    questions,
    gaUids,
    csUids,
    responses,
    questionTimeSpent,
    questionMetaByUid,
    resultSummary,
    attemptMeta,
    outcomeItems,
    missedUids,
  };
};
