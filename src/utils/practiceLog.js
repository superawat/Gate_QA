import { toDateKey, parseDateKey, addDaysToDateKey } from "./practiceProgress";
import { MOCK_ROUTE } from "./routes";

const NON_TESTABLE_SUBJECT_SLUGS = new Set([
  "",
  "unknown",
  "general",
  "legacy-other",
  "other",
]);

const VALID_SOLVED_FILTERS = new Set([
  "unsolved",
  "all",
  "solved_only",
  "incorrect_only",
  "bookmarked_only",
]);

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const formatMonthDay = (dateKey) => {
  const date = parseDateKey(dateKey);
  if (!date) return String(dateKey || "");
  return `${SHORT_MONTHS[date.getMonth()]} ${date.getDate()}`;
};

export const formatDateKeyLabel = (dateKey, todayKey = toDateKey(new Date())) => {
  const clean = String(dateKey || "").trim();
  if (!clean) return "";
  const date = parseDateKey(clean);
  if (!date) return clean;
  if (clean === todayKey) {
    return `Today, ${SHORT_MONTHS[date.getMonth()]} ${date.getDate()}`;
  }
  const yesterdayKey = addDaysToDateKey(todayKey, -1);
  if (clean === yesterdayKey) {
    return `Yesterday, ${SHORT_MONTHS[date.getMonth()]} ${date.getDate()}`;
  }
  const todayDate = parseDateKey(todayKey);
  const sameYear = todayDate && todayDate.getFullYear() === date.getFullYear();
  return sameYear
    ? `${SHORT_MONTHS[date.getMonth()]} ${date.getDate()}`
    : `${SHORT_MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
};

export const getWeekRangeForDateKey = (dateKey) => {
  const fallback = toDateKey(new Date());
  const date = parseDateKey(dateKey) || parseDateKey(fallback);
  if (!date) {
    return { startDateKey: "", endDateKey: "", label: "" };
  }
  // Monday = 0 ... Sunday = 6
  const dayOffset = (date.getDay() + 6) % 7;
  const anchorKey = toDateKey(date);
  const startDateKey = addDaysToDateKey(anchorKey, -dayOffset);
  const endDateKey = addDaysToDateKey(startDateKey, 6);
  const startDate = parseDateKey(startDateKey);
  const endDate = parseDateKey(endDateKey);

  let label = `${startDateKey} – ${endDateKey}`;
  if (startDate && endDate) {
    if (startDate.getMonth() === endDate.getMonth() && startDate.getFullYear() === endDate.getFullYear()) {
      label = `${SHORT_MONTHS[startDate.getMonth()]} ${startDate.getDate()}–${endDate.getDate()}`;
    } else if (startDate.getFullYear() === endDate.getFullYear()) {
      label = `${formatMonthDay(startDateKey)} – ${formatMonthDay(endDateKey)}`;
    } else {
      label = `${formatMonthDay(startDateKey)}, ${startDate.getFullYear()} – ${formatMonthDay(endDateKey)}, ${endDate.getFullYear()}`;
    }
  }

  return { startDateKey, endDateKey, label };
};

export const getLatestActiveDateKey = (events = []) => {
  let latest = "";
  (Array.isArray(events) ? events : []).forEach((event) => {
    const dk = String(event?.dateKey || "").trim();
    if (dk && dk > latest) {
      latest = dk;
    }
  });
  return latest;
};

export const filterPracticeEvents = (
  events = [],
  {
    period = "day",
    dateKey = "",
    weekStartKey = "",
    source = "all",
    subjectSlug = "all",
    todayKey = toDateKey(new Date()),
  } = {}
) => {
  const safeEvents = Array.isArray(events) ? events : [];
  const normalizedPeriod = String(period || "day").toLowerCase();
  const normalizedSource = String(source || "all").toLowerCase();
  const normalizedSubject = String(subjectSlug || "all").trim();

  const resolvedDayKey = /^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || "").trim())
    ? String(dateKey).trim()
    : todayKey;

  const weekRange = normalizedPeriod === "week"
    ? getWeekRangeForDateKey(weekStartKey || resolvedDayKey)
    : null;

  const thirtyDayStart = normalizedPeriod === "30d"
    ? addDaysToDateKey(todayKey, -29)
    : "";

  return safeEvents.filter((event) => {
    if (!event || !event.storageKey) return false;
    const dk = String(event.dateKey || "").trim();
    if (!dk) return false;

    if (normalizedPeriod === "day" && dk !== resolvedDayKey) {
      return false;
    }
    if (normalizedPeriod === "week" && weekRange && (dk < weekRange.startDateKey || dk > weekRange.endDateKey)) {
      return false;
    }
    if (normalizedPeriod === "30d" && (dk < thirtyDayStart || dk > todayKey)) {
      return false;
    }

    if (normalizedSource === "mock" && event.source !== "mock") {
      return false;
    }
    if (normalizedSource === "practice" && event.source === "mock") {
      return false;
    }

    if (normalizedSubject && normalizedSubject !== "all") {
      const evSubj = String(event.subjectSlug || "general").trim();
      if (evSubj !== normalizedSubject) {
        return false;
      }
    }

    return true;
  });
};

const compareEventsChronologically = (a, b) => {
  const tA = String(a?.submittedAt || "");
  const tB = String(b?.submittedAt || "");
  if (tA !== tB) return tA.localeCompare(tB);
  return String(a?.dateKey || "").localeCompare(String(b?.dateKey || ""));
};

export const aggregatePracticePeriod = (filteredEvents = []) => {
  const safeEvents = (Array.isArray(filteredEvents) ? filteredEvents : []).filter(
    (e) => e && e.storageKey
  );

  // Group events per unique question in chronological order
  const byQuestion = new Map();
  let totalDurationMs = 0;
  let timedEventCount = 0;

  safeEvents.forEach((event) => {
    const key = String(event.storageKey).trim();
    if (!key) return;
    if (!byQuestion.has(key)) {
      byQuestion.set(key, []);
    }
    byQuestion.get(key).push(event);
    const dur = Math.max(0, Number(event.durationMs) || 0);
    if (dur > 0) {
      totalDurationMs += dur;
      timedEventCount += 1;
    }
  });

  const questions = [];
  const subjectMap = new Map();

  let rightCount = 0;
  let wrongCount = 0;
  let recoveredCount = 0;
  let firstTryRightCount = 0;
  let hasRetries = false;

  byQuestion.forEach((eventsList, storageKey) => {
    const sorted = [...eventsList].sort(compareEventsChronologically);
    const firstEvent = sorted[0];
    const lastEvent = sorted[sorted.length - 1];
    const attemptCount = sorted.length;
    if (attemptCount > 1) {
      hasRetries = true;
    }

    const firstCorrect = firstEvent.correct === true;
    const finalCorrect = lastEvent.correct === true;
    const hadWrong = sorted.some((e) => e.correct !== true);
    const hasMockAttempt = sorted.some((e) => e.source === "mock");
    const questionDurationMs = sorted.reduce(
      (sum, e) => sum + Math.max(0, Number(e.durationMs) || 0),
      0
    );

    let outcome = "wrong";
    if (finalCorrect && hadWrong) {
      outcome = "recovered";
      recoveredCount += 1;
    } else if (finalCorrect) {
      outcome = "right";
      rightCount += 1;
    } else {
      outcome = "wrong";
      wrongCount += 1;
    }

    if (firstCorrect) {
      firstTryRightCount += 1;
    }

    const subjectSlug = String(lastEvent.subjectSlug || firstEvent.subjectSlug || "general").trim() || "general";
    const subjectLabel = String(lastEvent.subjectLabel || firstEvent.subjectLabel || "General").trim() || "General";

    const questionItem = {
      storageKey,
      title: lastEvent.title || firstEvent.title || null,
      subjectSlug,
      subjectLabel,
      subtopics: Array.isArray(lastEvent.subtopics) && lastEvent.subtopics.length > 0
        ? lastEvent.subtopics
        : (Array.isArray(firstEvent.subtopics) ? firstEvent.subtopics : []),
      type: lastEvent.type || firstEvent.type || null,
      outcome, // "right" | "recovered" | "wrong"
      firstCorrect,
      finalCorrect,
      attemptCount,
      wrongAttemptCount: sorted.filter((e) => e.correct !== true).length,
      totalDurationMs: questionDurationMs,
      lastSubmittedAt: lastEvent.submittedAt || "",
      dateKey: lastEvent.dateKey || "",
      source: hasMockAttempt && sorted.every((e) => e.source === "mock")
        ? "mock"
        : (hasMockAttempt ? "mixed" : "practice"),
      lastSource: lastEvent.source === "mock" ? "mock" : "practice",
    };

    questions.push(questionItem);

    let subj = subjectMap.get(subjectSlug);
    if (!subj) {
      subj = {
        subjectSlug,
        subjectLabel,
        uniqueQuestions: 0,
        rightCount: 0,
        recoveredCount: 0,
        wrongCount: 0,
        firstTryRightCount: 0,
        totalSubmissions: 0,
        totalDurationMs: 0,
        timedQuestions: 0,
      };
      subjectMap.set(subjectSlug, subj);
    }

    subj.uniqueQuestions += 1;
    if (outcome === "right") subj.rightCount += 1;
    else if (outcome === "recovered") subj.recoveredCount += 1;
    else subj.wrongCount += 1;
    if (firstCorrect) subj.firstTryRightCount += 1;
    subj.totalSubmissions += attemptCount;
    if (questionDurationMs > 0) {
      subj.totalDurationMs += questionDurationMs;
      subj.timedQuestions += 1;
    }
  });

  // Sort questions latest-first
  questions.sort((a, b) => {
    const tCmp = String(b.lastSubmittedAt || "").localeCompare(String(a.lastSubmittedAt || ""));
    if (tCmp !== 0) return tCmp;
    return String(a.storageKey || "").localeCompare(String(b.storageKey || ""));
  });

  const subjects = Array.from(subjectMap.values())
    .map((subj) => {
      const solvedCount = subj.rightCount + subj.recoveredCount;
      const accuracyRate = subj.uniqueQuestions > 0 ? solvedCount / subj.uniqueQuestions : 0;
      const firstTryAccuracyRate = subj.uniqueQuestions > 0 ? subj.firstTryRightCount / subj.uniqueQuestions : 0;
      const averageDurationMs = subj.timedQuestions > 0
        ? Math.round(subj.totalDurationMs / subj.timedQuestions)
        : 0;
      return {
        ...subj,
        solvedCount,
        accuracyRate,
        firstTryAccuracyRate,
        averageDurationMs,
      };
    })
    .sort((a, b) => {
      if (b.uniqueQuestions !== a.uniqueQuestions) {
        return b.uniqueQuestions - a.uniqueQuestions;
      }
      if (a.accuracyRate !== b.accuracyRate) {
        return a.accuracyRate - b.accuracyRate;
      }
      return a.subjectLabel.localeCompare(b.subjectLabel);
    });

  const uniqueQuestionCount = questions.length;
  const totalSolvedInPeriod = rightCount + recoveredCount;
  const accuracyRate = uniqueQuestionCount > 0 ? totalSolvedInPeriod / uniqueQuestionCount : 0;
  const firstTryAccuracyRate = uniqueQuestionCount > 0 ? firstTryRightCount / uniqueQuestionCount : 0;
  const averageDurationMs = timedEventCount > 0 ? Math.round(totalDurationMs / timedEventCount) : 0;

  return {
    totals: {
      uniqueQuestionCount,
      totalSubmissions: safeEvents.length,
      rightCount,
      recoveredCount,
      wrongCount,
      solvedCount: totalSolvedInPeriod,
      firstTryRightCount,
      accuracyRate,
      firstTryAccuracyRate,
      totalDurationMs,
      averageDurationMs,
      hasRetries,
    },
    subjects,
    questions,
  };
};

export const buildDailySeries = (events = [], { endDateKey = toDateKey(new Date()), days = 14 } = {}) => {
  const safeDays = Math.max(1, Math.min(90, Math.round(Number(days) || 14)));
  const safeEnd = /^\d{4}-\d{2}-\d{2}$/.test(String(endDateKey || "").trim())
    ? String(endDateKey).trim()
    : toDateKey(new Date());
  const startKey = addDaysToDateKey(safeEnd, -(safeDays - 1));

  // Bucket events per dateKey
  const byDay = new Map();
  (Array.isArray(events) ? events : []).forEach((event) => {
    const dk = String(event?.dateKey || "").trim();
    if (!dk || dk < startKey || dk > safeEnd) return;
    if (!byDay.has(dk)) byDay.set(dk, []);
    byDay.get(dk).push(event);
  });

  const series = [];
  for (let i = 0; i < safeDays; i += 1) {
    const dk = addDaysToDateKey(startKey, i);
    const dayEvents = byDay.get(dk) || [];
    const agg = dayEvents.length > 0 ? aggregatePracticePeriod(dayEvents) : null;
    const right = agg ? agg.totals.rightCount + agg.totals.recoveredCount : 0;
    const wrong = agg ? agg.totals.wrongCount : 0;
    const total = right + wrong;
    const date = parseDateKey(dk);
    const label = date ? `${SHORT_MONTHS[date.getMonth()]} ${date.getDate()}` : dk.slice(5);
    series.push({
      key: dk,
      dateKey: dk,
      label,
      right,
      wrong,
      total,
      accuracyRate: total > 0 ? right / total : 0,
      accuracyPercent: total > 0 ? Math.round((right / total) * 100) : 0,
      totalDurationMs: agg ? agg.totals.totalDurationMs : 0,
      averageDurationMs: agg ? agg.totals.averageDurationMs : 0,
    });
  }
  return series;
};

export const buildWeeklySeries = (events = [], { endDateKey = toDateKey(new Date()), weeks = 12 } = {}) => {
  const safeWeeks = Math.max(1, Math.min(52, Math.round(Number(weeks) || 12)));
  const currentWeek = getWeekRangeForDateKey(endDateKey);
  const firstWeekStart = addDaysToDateKey(currentWeek.startDateKey, -(safeWeeks - 1) * 7);

  const byWeekStart = new Map();
  (Array.isArray(events) ? events : []).forEach((event) => {
    const dk = String(event?.dateKey || "").trim();
    if (!dk || dk < firstWeekStart || dk > currentWeek.endDateKey) return;
    const wk = getWeekRangeForDateKey(dk).startDateKey;
    if (!byWeekStart.has(wk)) byWeekStart.set(wk, []);
    byWeekStart.get(wk).push(event);
  });

  const series = [];
  for (let i = 0; i < safeWeeks; i += 1) {
    const weekStartKey = addDaysToDateKey(firstWeekStart, i * 7);
    const weekRange = getWeekRangeForDateKey(weekStartKey);
    const weekEvents = byWeekStart.get(weekStartKey) || [];
    const agg = weekEvents.length > 0 ? aggregatePracticePeriod(weekEvents) : null;
    const right = agg ? agg.totals.rightCount + agg.totals.recoveredCount : 0;
    const wrong = agg ? agg.totals.wrongCount : 0;
    const total = right + wrong;
    series.push({
      key: weekStartKey,
      dateKey: weekStartKey,
      endDateKey: weekRange.endDateKey,
      label: formatMonthDay(weekStartKey),
      rangeLabel: weekRange.label,
      right,
      wrong,
      total,
      accuracyRate: total > 0 ? right / total : 0,
      accuracyPercent: total > 0 ? Math.round((right / total) * 100) : 0,
      totalDurationMs: agg ? agg.totals.totalDurationMs : 0,
      averageDurationMs: agg ? agg.totals.averageDurationMs : 0,
    });
  }
  return series;
};

export const isTestableSubjectSlug = (slug = "") => {
  const clean = String(slug || "").trim().toLowerCase();
  return !NON_TESTABLE_SUBJECT_SLUGS.has(clean);
};

const TITLE_BRANCH_MAP = {
  cse: { key: "cse", label: "GATE CSE" },
  cs: { key: "cse", label: "GATE CSE" },
  it: { key: "it", label: "GATE IT" },
  da: { key: "da", label: "GATE DA" },
  ds: { key: "da", label: "GATE DA" },
  dsai: { key: "da", label: "GATE DA" },
  ce: { key: "ce", label: "GATE CE" },
  civil: { key: "ce", label: "GATE CE" },
  ec: { key: "ec", label: "GATE EC" },
  ece: { key: "ec", label: "GATE EC" },
  ee: { key: "ee", label: "GATE EE" },
  eee: { key: "ee", label: "GATE EE" },
  me: { key: "me", label: "GATE ME" },
  mech: { key: "me", label: "GATE ME" },
  ch: { key: "ch", label: "GATE CH" },
  in: { key: "in", label: "GATE IN" },
  xe: { key: "xe", label: "GATE XE" },
  xl: { key: "xl", label: "GATE XL" },
  bt: { key: "bt", label: "GATE BT" },
  ag: { key: "ag", label: "GATE AG" },
  mt: { key: "mt", label: "GATE MT" },
  mn: { key: "mn", label: "GATE MN" },
  pi: { key: "pi", label: "GATE PI" },
  ph: { key: "ph", label: "GATE PH" },
  ma: { key: "ma", label: "GATE MA" },
  ar: { key: "ar", label: "GATE AR" },
  ae: { key: "ae", label: "GATE AE" },
  cy: { key: "cy", label: "GATE CY" },
  es: { key: "es", label: "GATE ES" },
  ey: { key: "ey", label: "GATE EY" },
  ge: { key: "ge", label: "GATE GE" },
  gg: { key: "gg", label: "GATE GG" },
  nm: { key: "nm", label: "GATE NM" },
  pe: { key: "pe", label: "GATE PE" },
  st: { key: "st", label: "GATE ST" },
  tf: { key: "tf", label: "GATE TF" },
};

const resolveBranchToken = (token = "") => {
  const clean = String(token || "").trim().toLowerCase();
  if (!clean || clean === "go") return null;
  return TITLE_BRANCH_MAP[clean] || null;
};

export const resolveQuestionBranch = (item = {}, displayTitle = "") => {
  const storageKey = String(item?.storageKey || item?.question_uid || item?.uid || "").trim();
  const title = String(displayTitle || item?.title || "").trim();

  // 1. Explicit exam/branch in display title (handles cross-branch GA accurately)
  if (/^ugc\s*net/i.test(title)) {
    return { key: "ugcnet", label: "UGC NET" };
  }
  if (/^isro\b/i.test(title)) {
    return { key: "isro", label: "ISRO" };
  }
  if (/^gate\s+(?:ds\s*&\s*ai|data\s+science)/i.test(title)) {
    return { key: "da", label: "GATE DA" };
  }
  const titleGateMatch = title.match(/^gate\s+([a-z]{2,5})\b/i);
  if (titleGateMatch) {
    const resolved = resolveBranchToken(titleGateMatch[1]);
    if (resolved) return resolved;
  }

  // 2. Fallback to immutable storageKey prefix (check `go:` BEFORE generic 2-letter branch prefix!)
  const lowerKey = storageKey.toLowerCase();
  if (lowerKey.startsWith("go:")) {
    return { key: "cse", label: "GATE CSE" };
  }
  if (lowerKey.startsWith("ugcnet:")) {
    return { key: "ugcnet", label: "UGC NET" };
  }
  if (lowerKey.startsWith("isro:")) {
    return { key: "isro", label: "ISRO" };
  }
  if (lowerKey.startsWith("apt-")) {
    return { key: "aptitude", label: "Special Aptitude" };
  }
  if (lowerKey.startsWith("da:") || lowerKey.startsWith("go_da:") || lowerKey.startsWith("gateda-")) {
    return { key: "da", label: "GATE DA" };
  }
  const ppMatch = lowerKey.match(/^pp:([a-z]+):/);
  if (ppMatch) {
    const resolved = resolveBranchToken(ppMatch[1]);
    if (resolved) return resolved;
  }
  const directBranchMatch = lowerKey.match(/^([a-z]{2}):/);
  if (directBranchMatch) {
    const resolved = resolveBranchToken(directBranchMatch[1]);
    if (resolved) return resolved;
  }

  return { key: "other", label: "Other" };
};

export const buildCustomSubjectTestUrl = ({
  subjects = [],
  subtopics = [],
  solvedFilter = "",
  count = null,
  ga = null,
} = {}) => {
  const cleanSubjects = (Array.isArray(subjects) ? subjects : [subjects])
    .map((s) => String(s || "").trim())
    .filter(isTestableSubjectSlug);

  if (cleanSubjects.length === 0) {
    return null;
  }

  const params = new URLSearchParams();
  params.set("stage", "setup");
  params.set("mode", "custom");
  params.set("subjects", Array.from(new Set(cleanSubjects)).join(","));

  const cleanSubtopics = (Array.isArray(subtopics) ? subtopics : [])
    .map((s) => String(s || "").trim())
    .filter(Boolean);
  if (cleanSubtopics.length > 0) {
    params.set("subtopics", Array.from(new Set(cleanSubtopics)).join(","));
  }

  const cleanFilter = String(solvedFilter || "").trim().toLowerCase();
  if (cleanFilter && VALID_SOLVED_FILTERS.has(cleanFilter)) {
    params.set("solvedFilter", cleanFilter);
  }

  const parsedCount = Number.parseInt(String(count ?? ""), 10);
  if (Number.isFinite(parsedCount) && parsedCount >= 1 && parsedCount <= 65) {
    params.set("count", String(parsedCount));
  }

  if (ga === true || ga === 1 || ga === "1") {
    params.set("ga", "1");
  } else if (ga === false || ga === 0 || ga === "0") {
    params.set("ga", "0");
  }

  return `${MOCK_ROUTE}?${params.toString()}`;
};

