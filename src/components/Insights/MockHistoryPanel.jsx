import React from "react";
import {
  FaCheckCircle,
  FaChevronDown,
  FaExclamationTriangle,
  FaExternalLinkAlt,
  FaPlay,
  FaQuestionCircle,
  FaRegClock,
  FaTimesCircle,
  FaTrashAlt,
} from "react-icons/fa";
import { FiEdit2 } from "react-icons/fi";
import { useInRouterContext, useNavigate } from "react-router-dom";

import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine
} from "recharts";

import { AnswerService } from "../../services/AnswerService";
import { AptitudeQuestionService } from "../../services/AptitudeQuestionService";
import { BranchQuestionService } from "../../services/BranchQuestionService";
import { DaQuestionService } from "../../services/DaQuestionService";
import { IsroQuestionService } from "../../services/IsroQuestionService";
import { UgcnetQuestionService } from "../../services/UgcnetQuestionService";
import { QuestionService } from "../../services/QuestionService";
import { isDaQuestion, isIsroQuestion, isUgcnetQuestion } from "../../utils/examTrack";
import { writeMockMissedReviewQueue } from "../../utils/mockMissedReview";
import { reconstructMockAttemptReviewData } from "../../utils/mockHistoryReview";
import {
  computeMockMetricsFromAttempt,
  formatMockAttemptTitle,
  formatMockMarks,
  formatMockNegativeMarks,
  formatMockPercent,
  formatMockTimeSpent,
  getBranchSectionInfo,
  resolveCoreSectionTrack,
} from "../../utils/mockTest";
import {
  deleteMockTestHistoryEntry,
  readMockTestHistory,
  renameMockTestHistoryEntry,
} from "../../utils/mockTestHistory";
import { enqueueChange } from "../../utils/syncQueue";
import { buildSolvePath, MOCK_ROUTE } from "../../utils/routes";
import MockOutcomeBreakdown from "../MockTest/MockOutcomeBreakdown";
import TopicPerformanceMap from "../MockTest/TopicPerformanceMap";
import { QuestionTypeBreakdownCard, SectionSummaryCard, TimeDistributionSummary } from "../MockTest/MockTestResults";

const formatNumber = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "0";
  return new Intl.NumberFormat("en-IN").format(numeric);
};

const formatAttemptDate = (value) => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(parsed);
};

const formatScoreDelta = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "0";
  return numeric > 0 ? `+${numeric}` : String(numeric);
};

const resolveHistoryQuestionSync = (uid = "") => {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid) return null;
  if (cleanUid.startsWith("APT-") && typeof AptitudeQuestionService?.getQuestionByUid === "function") {
    return AptitudeQuestionService.getQuestionByUid(cleanUid);
  }
  if (isDaQuestion({ question_uid: cleanUid }) && typeof DaQuestionService?.questionsByUid?.get === "function") {
    return DaQuestionService.questionsByUid.get(cleanUid) || null;
  }
  if (isIsroQuestion({ question_uid: cleanUid }) && typeof IsroQuestionService?.questionsByUid?.get === "function") {
    return IsroQuestionService.questionsByUid.get(cleanUid) || null;
  }
  if (isUgcnetQuestion({ question_uid: cleanUid }) && typeof UgcnetQuestionService?.questionsByUid?.get === "function") {
    return UgcnetQuestionService.questionsByUid.get(cleanUid) || null;
  }
  if (typeof BranchQuestionService?.getQuestionByUid === "function") {
    const branchMatch = BranchQuestionService.getQuestionByUid(cleanUid);
    if (branchMatch) return branchMatch;
  }
  if (typeof QuestionService?.getQuestionByUid === "function") {
    return QuestionService.getQuestionByUid(cleanUid);
  }
  return null;
};

const RouterHistoryActionButtons = ({
  attemptId,
  missedUids = [],
}) => {
  const navigate = useNavigate();
  const examReviewPath = `${MOCK_ROUTE}?stage=review&historyId=${encodeURIComponent(attemptId)}`;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        data-testid={`history-review-exam-${attemptId}`}
        onClick={() => navigate(examReviewPath)}
        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#0f4f87] bg-[#125B9A] px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#0e497d]"
      >
        <FaExternalLinkAlt className="text-[10px]" aria-hidden="true" />
        <span>Review in Exam View</span>
      </button>

      {missedUids.length > 0 ? (
        <button
          type="button"
          data-testid={`history-practice-missed-${attemptId}`}
          onClick={() => {
            const firstUid = writeMockMissedReviewQueue(missedUids);
            if (!firstUid) return;
            navigate(buildSolvePath(firstUid));
          }}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 shadow-sm transition hover:bg-amber-100 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300 dark:hover:bg-amber-950/50 tabular-nums"
        >
          <FaPlay className="text-[9px]" aria-hidden="true" />
          <span>Practice Missed ({missedUids.length})</span>
        </button>
      ) : null}
    </div>
  );
};

const RouterHistoryPracticeLauncher = ({ children }) => {
  const navigate = useNavigate();
  const launch = React.useCallback((uids = []) => {
    const firstUid = writeMockMissedReviewQueue(uids);
    if (!firstUid) return;
    navigate(buildSolvePath(firstUid));
  }, [navigate]);
  return children(launch);
};

const ExpandedAttemptAnalysisBody = ({ attempt, reviewData, onPracticeMissed }) => {
  const inRouter = useInRouterContext();
  const [focusedOutcomeTarget, setFocusedOutcomeTarget] = React.useState(null);
  const focusSeqRef = React.useRef(0);
  const handleSelectQuestion = React.useCallback((target) => {
    if (!target?.questionUid) return;
    focusSeqRef.current += 1;
    setFocusedOutcomeTarget({
      questionUid: target.questionUid,
      status: target.status || "all",
      seq: focusSeqRef.current,
    });
  }, []);

  const resolvedTrack = resolveCoreSectionTrack({
    questions: reviewData.questions,
    attemptMeta: reviewData.attemptMeta,
  });
  const activeBranchInfo = getBranchSectionInfo(resolvedTrack);
  const coreSectionTitle = activeBranchInfo.paletteTitle || activeBranchInfo.full || "Core Subject";
  const gaSection = reviewData.resultSummary.sectionSummary?.GA;
  const csSection = reviewData.resultSummary.sectionSummary?.CS;
  const examReviewPath = `${MOCK_ROUTE}?stage=review&historyId=${encodeURIComponent(attempt.id)}`;
  const positiveMarks = Number(reviewData.resultSummary.positiveMarks || 0);
  const typeBreakdown = reviewData.resultSummary.typeBreakdown || [];
  const hasGaSection = (gaSection?.total || 0) > 0;
  const hasCsSection = (csSection?.total || 0) > 0;
  const hasAnySection = hasGaSection || hasCsSection;
  const hasTwoSections = hasGaSection && hasCsSection;

  return (
    <div className="mt-2.5 space-y-3 border-t border-slate-100 dark:border-slate-800 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">{attempt.correct} correct</span>
          <span className="text-rose-700 dark:text-rose-400 font-semibold">{attempt.incorrect} incorrect</span>
          <span className="text-amber-700 dark:text-amber-400 font-semibold">{attempt.unanswered} skipped</span>
          {Number(attempt.bonus || 0) > 0 ? (
            <span className="text-sky-700 dark:text-sky-400 font-semibold">{attempt.bonus} bonus</span>
          ) : null}
          {positiveMarks > 0 ? (
            <span className="text-slate-500 dark:text-slate-400">+{formatMockMarks(positiveMarks)} earned</span>
          ) : null}
        </div>

        {inRouter ? (
          <RouterHistoryActionButtons
            attemptId={attempt.id}
            missedUids={reviewData.missedUids}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={examReviewPath}
              data-testid={`history-review-exam-${attempt.id}`}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#0f4f87] bg-[#125B9A] px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#0e497d]"
            >
              <span>Review in Exam View</span>
            </a>
            {reviewData.missedUids.length > 0 ? (
              <a
                href={buildSolvePath(reviewData.missedUids[0])}
                data-testid={`history-practice-missed-${attempt.id}`}
                onClick={() => writeMockMissedReviewQueue(reviewData.missedUids)}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 shadow-sm transition hover:bg-amber-100 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300 dark:hover:bg-amber-950/50 tabular-nums"
              >
                <span>Practice Missed ({reviewData.missedUids.length})</span>
              </a>
            ) : null}
          </div>
        )}
      </div>

      {hasAnySection ? (
        <div className={`grid gap-3 ${hasTwoSections ? "lg:grid-cols-2" : ""}`}>
          {hasGaSection ? <SectionSummaryCard title="General Aptitude" summary={gaSection} /> : null}
          {hasCsSection ? <SectionSummaryCard title={coreSectionTitle} summary={csSection} /> : null}
        </div>
      ) : null}

      <QuestionTypeBreakdownCard breakdown={typeBreakdown} />

      <TopicPerformanceMap
        questions={reviewData.questions}
        perQuestionResult={reviewData.resultSummary.perQuestionResult}
        onSelectQuestion={handleSelectQuestion}
        onPracticeMissed={onPracticeMissed}
      />

      <TimeDistributionSummary
        questions={reviewData.questions}
        summary={reviewData.resultSummary}
        onSelectQuestion={handleSelectQuestion}
      />

      <MockOutcomeBreakdown
        items={reviewData.outcomeItems}
        title="Question-by-Question Review"
        focusedTarget={focusedOutcomeTarget}
      />
    </div>
  );
};

const collectAttemptUids = (attempt = {}) => {
  const buckets = [
    attempt.gaUids,
    attempt.csUids,
    attempt.correctQuestions,
    attempt.incorrectQuestions,
    attempt.unansweredQuestions,
    attempt.bonusQuestions,
    attempt.excludedQuestions,
  ];
  const uids = new Set();
  buckets.forEach((list) => {
    (Array.isArray(list) ? list : []).forEach((item) => {
      const uid = typeof item === "string" ? item.trim() : String(item?.questionUid || "").trim();
      if (uid) uids.add(uid);
    });
  });
  return Array.from(uids);
};

const ensureHistoryIndicesLoaded = async (attempt = {}) => {
  const uids = collectAttemptUids(attempt);
  const loaders = [];
  const branchTracks = new Set();

  let needsCse = false;
  let needsApt = false;
  let needsDa = false;
  let needsIsro = false;
  let needsUgcnet = false;

  uids.forEach((uid) => {
    if (uid.startsWith("APT-")) {
      needsApt = true;
    } else if (uid.startsWith("da:")) {
      needsDa = true;
    } else if (uid.startsWith("isro:")) {
      needsIsro = true;
    } else if (uid.startsWith("ugcnet:")) {
      needsUgcnet = true;
    } else {
      const branchMatch = uid.match(/^(?:pp:)?(ec|ee|me|ce):/i);
      if (branchMatch) {
        branchTracks.add(branchMatch[1].toLowerCase());
      } else {
        needsCse = true;
      }
    }
  });

  if (!AnswerService.loaded && typeof AnswerService.init === "function") {
    loaders.push(Promise.resolve(AnswerService.init()).catch(() => {}));
  }
  if (needsCse && !QuestionService.loaded && typeof QuestionService.init === "function") {
    loaders.push(Promise.resolve(QuestionService.init()).catch(() => {}));
  }
  if (needsApt && !AptitudeQuestionService.loaded && typeof AptitudeQuestionService.init === "function") {
    loaders.push(Promise.resolve(AptitudeQuestionService.init()).catch(() => {}));
  }
  if (needsDa && !DaQuestionService.loaded && typeof DaQuestionService.init === "function") {
    loaders.push(Promise.resolve(DaQuestionService.init()).catch(() => {}));
  }
  if (needsIsro && !IsroQuestionService.loaded && typeof IsroQuestionService.init === "function") {
    loaders.push(Promise.resolve(IsroQuestionService.init()).catch(() => {}));
  }
  if (needsUgcnet && !UgcnetQuestionService.loaded && typeof UgcnetQuestionService.init === "function") {
    loaders.push(Promise.resolve(UgcnetQuestionService.init()).catch(() => {}));
  }
  branchTracks.forEach((track) => {
    if (!BranchQuestionService.isLoaded?.(track) && typeof BranchQuestionService.init === "function") {
      loaders.push(Promise.resolve(BranchQuestionService.init(track)).catch(() => {}));
    }
  });

  if (!loaders.length) return false;
  await Promise.allSettled(loaders);
  return true;
};

const ExpandedAttemptAnalysis = ({ attempt }) => {
  const inRouter = useInRouterContext();
  const [indexVersion, setIndexVersion] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    ensureHistoryIndicesLoaded(attempt).then((didLoad) => {
      if (!cancelled && didLoad) {
        setIndexVersion((v) => v + 1);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const reviewData = React.useMemo(
    () => reconstructMockAttemptReviewData(attempt, {
      resolveQuestionByUid: resolveHistoryQuestionSync,
      resolveAnswerForQuestion: (q) => AnswerService.getAnswerForQuestion(q),
    }),
    // indexVersion triggers re-resolution after lazy index loads complete.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [attempt, indexVersion]
  );

  const fallbackPracticeMissed = React.useCallback((uids = []) => {
    const firstUid = writeMockMissedReviewQueue(uids);
    if (!firstUid || typeof window === "undefined") return;
    window.location.assign(buildSolvePath(firstUid));
  }, []);

  if (inRouter) {
    return (
      <RouterHistoryPracticeLauncher>
        {(launch) => (
          <ExpandedAttemptAnalysisBody
            attempt={attempt}
            reviewData={reviewData}
            onPracticeMissed={launch}
          />
        )}
      </RouterHistoryPracticeLauncher>
    );
  }

  return (
    <ExpandedAttemptAnalysisBody
      attempt={attempt}
      reviewData={reviewData}
      onPracticeMissed={fallbackPracticeMissed}
    />
  );
};

const getAttemptQuestionTimeRows = (attempt = {}) => {
  const groups = [
    ["correct", attempt.correctQuestions || []],
    ["incorrect", attempt.incorrectQuestions || []],
    ["unanswered", attempt.unansweredQuestions || []],
    ["bonus", attempt.bonusQuestions || []],
    ["excluded", attempt.excludedQuestions || []],
  ];
  const sectionRank = { GA: 0, CS: 1, DA: 1 };

  return groups
    .flatMap(([outcome, questions]) => questions.map((question) => ({ ...question, outcome })))
    .sort((left, right) => {
      const leftSection = sectionRank[left.section] ?? 2;
      const rightSection = sectionRank[right.section] ?? 2;
      if (leftSection !== rightSection) return leftSection - rightSection;

      const leftOrder = Number.isFinite(Number(left.orderIndex)) ? Number(left.orderIndex) : Number.MAX_SAFE_INTEGER;
      const rightOrder = Number.isFinite(Number(right.orderIndex)) ? Number(right.orderIndex) : Number.MAX_SAFE_INTEGER;
      if (leftOrder !== rightOrder) return leftOrder - rightOrder;

      return String(left.label || left.questionUid || "").localeCompare(String(right.label || right.questionUid || ""));
    });
};

const TimeDistributionPanel = ({ attempt }) => {
  const rows = getAttemptQuestionTimeRows(attempt);
  if (!rows.length) return null;
  const hasTimingData = rows.some((question) => Number(question.timeSpentSeconds || 0) > 0)
    || Number(attempt?.timeAnalysis?.totalSeconds || 0) > 0;
  if (!hasTimingData) return null;

  const maxSeconds = rows.reduce((max, q) => Math.max(max, Number(q.timeSpentSeconds || 0)), 1);
  const slowCount = Number(attempt?.timeAnalysis?.slowQuestionCount || 0);
  const averageSeconds = Number(attempt?.timeAnalysis?.averageSeconds || 0);

  return (
    <section className="rounded-[var(--radius-card)] border border-slate-200 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-[0.14em] text-slate-900 dark:text-slate-100">Per-question time</h4>
          <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Avg {formatMockTimeSpent(averageSeconds)} | {slowCount} over 3 min
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
          <FaRegClock className="text-[10px]" />
          {formatMockTimeSpent(attempt?.timeAnalysis?.totalSeconds)}
        </div>
      </div>

      <div className="mt-2.5 grid max-h-32 gap-1.5 overflow-y-auto pr-1">
        {rows.map((question) => {
          const timeSpentSeconds = Number(question.timeSpentSeconds || 0);
          const width = `${Math.max(4, Math.round((timeSpentSeconds / maxSeconds) * 100))}%`;
          const timeExceeded = Boolean(question.timeExceededThreshold);

          return (
            <div
              key={`${question.outcome}-${question.questionUid || question.label}`}
              className={`grid grid-cols-[4rem_minmax(0,1fr)_4.25rem] items-center gap-2 rounded-lg border px-2 py-1.5 text-xs ${
                timeExceeded
                  ? "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/25 dark:text-amber-200"
                  : "border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
              }`}
            >
              <span className="truncate font-bold">{question.label}</span>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full ${timeExceeded ? "bg-amber-500" : "bg-sky-500"}`}
                  style={{ width }}
                />
              </div>
              <span className={`text-right font-bold tabular-nums ${timeExceeded ? "text-amber-800 dark:text-amber-300" : "text-slate-600 dark:text-slate-300"}`}>
                {formatMockTimeSpent(timeSpentSeconds)}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
};

const MockAnalyticsCharts = ({ history = [] }) => {
  if (history.length === 1) {
    return (
      <div className="mb-4 rounded-[var(--radius-card)] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-4 py-3 text-xs text-[color:var(--color-text-muted)] shadow-[var(--shadow-soft)]">
        1 submitted mock saved below. Complete one more mock test to unlock multi-attempt score and section trend charts.
      </div>
    );
  }
  if (history.length < 2) return null;

  const chartData = [...history].reverse().map((attempt, index) => {
    let gaScore = 0;
    let coreScore = 0;

    const allQuestions = [
      ...(attempt.correctQuestions || []),
      ...(attempt.incorrectQuestions || []),
    ];

    allQuestions.forEach((q) => {
      const delta = Number(q.scoreDelta || 0);
      if (q.section === "GA") {
        gaScore += delta;
      } else {
        coreScore += delta;
      }
    });

    const metrics = computeMockMetricsFromAttempt(attempt);

    return {
      name: `Mock ${index + 1}`,
      date: new Date(attempt.submittedAt).toLocaleDateString("en-IN", { month: "short", day: "numeric" }),
      score: Number(Number(attempt.score || 0).toFixed(2)),
      accuracy: metrics.accuracy,
      negativeMarks: metrics.negativeMarks,
      gaScore: Number(gaScore.toFixed(2)),
      coreScore: Number(coreScore.toFixed(2)),
      fullLabel: formatMockAttemptTitle(attempt),
    };
  });

  const latest = chartData[chartData.length - 1];
  const previous = chartData[chartData.length - 2];
  const scoreDelta = (latest && previous) ? Number((latest.score - previous.score).toFixed(2)) : null;
  const accuracyPoints = chartData.filter((d) => d.accuracy !== null && Number.isFinite(d.accuracy));
  const latestAccuracy = accuracyPoints.length > 0 ? accuracyPoints[accuracyPoints.length - 1].accuracy : null;
  const tooltipStyle = {
    borderRadius: "8px",
    border: "1px solid var(--color-border)",
    background: "var(--color-surface)",
    color: "var(--color-text)",
    boxShadow: "0 4px 12px -2px rgb(0 0 0 / 0.12)",
    fontSize: "12px",
    padding: "8px 10px",
  };
  const labelStyle = { fontWeight: 700, color: "var(--color-text)", marginBottom: "2px", fontSize: "12px" };
  const formatChartTooltipLabel = (label, payload) => {
    const item = payload?.[0]?.payload;
    const date = item?.date;
    const title = item?.fullLabel || label;
    return date ? `${title} · ${date}` : title;
  };

  return (
    <div className="mb-4 grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-3">
      {/* Score Trend Chart */}
      <div className="rounded-[var(--radius-card)] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-3.5 sm:p-4 shadow-[var(--shadow-soft)]">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-[0.06em] text-[color:var(--color-text-muted)]">Score Trend</h3>
          <div className="flex items-baseline gap-1.5 tabular-nums">
            <span className="text-sm font-bold text-[color:var(--color-text)]">{formatMockMarks(latest?.score)}</span>
            {scoreDelta !== null && scoreDelta !== 0 ? (
              <span className={`text-[11px] font-semibold ${scoreDelta > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                {scoreDelta > 0 ? `+${formatMockMarks(scoreDelta)}` : formatMockMarks(scoreDelta)}
              </span>
            ) : null}
          </div>
        </div>
        <div className="h-44 sm:h-48">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "var(--color-text-muted)" }} dy={6} />
              <YAxis width={36} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "var(--color-text-muted)" }} tickFormatter={(v) => formatMockMarks(v)} />
              <Tooltip
                contentStyle={tooltipStyle}
                labelStyle={labelStyle}
                wrapperStyle={{ zIndex: 20 }}
                labelFormatter={formatChartTooltipLabel}
                formatter={(value) => [`${formatMockMarks(value)} marks`, "Score"]}
              />
              <Line
                type="monotone"
                dataKey="score"
                stroke="#0ea5e9"
                strokeWidth={2.5}
                dot={{ r: 3.5, strokeWidth: 2, fill: "var(--color-surface)" }}
                activeDot={{ r: 5, stroke: "#0ea5e9", strokeWidth: 0 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Accuracy Trend Chart */}
      <div
        data-testid="mock-accuracy-trend-chart"
        className="rounded-[var(--radius-card)] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-3.5 sm:p-4 shadow-[var(--shadow-soft)]"
      >
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-[0.06em] text-[color:var(--color-text-muted)]">Accuracy Trend</h3>
          <span className="text-sm font-bold text-[color:var(--color-text)] tabular-nums">
            {formatMockPercent(latestAccuracy)}
          </span>
        </div>
        <div className="h-44 sm:h-48">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "var(--color-text-muted)" }} dy={6} />
              <YAxis width={36} domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "var(--color-text-muted)" }} tickFormatter={(v) => `${v}%`} />
              <Tooltip
                contentStyle={tooltipStyle}
                labelStyle={labelStyle}
                wrapperStyle={{ zIndex: 20 }}
                labelFormatter={formatChartTooltipLabel}
                formatter={(value) => [formatMockPercent(value), "Accuracy"]}
              />
              <Line
                type="monotone"
                dataKey="accuracy"
                stroke="#10b981"
                strokeWidth={2.5}
                connectNulls
                dot={{ r: 3.5, strokeWidth: 2, fill: "var(--color-surface)" }}
                activeDot={{ r: 5, stroke: "#10b981", strokeWidth: 0 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
        {accuracyPoints.length < 2 ? (
          <p className="mt-1.5 text-center text-[11px] text-[color:var(--color-text-muted)]">
            Attempt 2+ mocks to see your accuracy trend line.
          </p>
        ) : null}
      </div>

      {/* Section-wise Breakdown Chart */}
      <div className="rounded-[var(--radius-card)] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-3.5 sm:p-4 shadow-[var(--shadow-soft)] md:col-span-2 xl:col-span-1">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-[0.06em] text-[color:var(--color-text-muted)]">Section-wise Breakdown</h3>
          <span className="text-[11px] font-medium text-[color:var(--color-text-muted)] tabular-nums">
            Latest: GA {formatMockMarks(latest?.gaScore)} · Core {formatMockMarks(latest?.coreScore)}
          </span>
        </div>
        <div className="h-44 sm:h-48">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "var(--color-text-muted)" }} dy={6} />
              <YAxis width={36} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "var(--color-text-muted)" }} tickFormatter={(v) => formatMockMarks(v)} />
              <Tooltip
                contentStyle={tooltipStyle}
                labelStyle={labelStyle}
                wrapperStyle={{ zIndex: 20 }}
                cursor={{ fill: "var(--color-primary-soft)" }}
                labelFormatter={formatChartTooltipLabel}
                formatter={(value, name) => [`${formatMockMarks(value)} marks`, name]}
              />
              <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "6px" }} iconType="circle" iconSize={8} />
              <ReferenceLine y={0} stroke="var(--color-border)" />
              <Bar dataKey="coreScore" name="Core" stackId="a" fill="#8b5cf6" radius={[3, 3, 0, 0]} maxBarSize={36} />
              <Bar dataKey="gaScore" name="GA" stackId="a" fill="#f59e0b" radius={[3, 3, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};

const DeleteMockConfirmDialog = ({ attempt, onCancel, onConfirm, errorMessage = "" }) => {
  const cancelButtonRef = React.useRef(null);

  React.useEffect(() => {
    if (!attempt) return undefined;
    cancelButtonRef.current?.focus();

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancel();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [attempt, onCancel]);

  if (!attempt) return null;

  const attemptTitle = formatMockAttemptTitle(attempt);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
      role="presentation"
      onClick={onCancel}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-mock-dialog-title"
        aria-describedby="delete-mock-dialog-desc"
        data-testid="delete-mock-confirm-dialog"
        className="w-full max-w-md rounded-[var(--radius-card)] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-400">
            <FaExclamationTriangle className="text-sm" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h3
              id="delete-mock-dialog-title"
              className="text-base font-bold leading-snug text-[color:var(--color-text)] text-balance"
            >
              Delete mock test attempt?
            </h3>
            <p className="mt-1 text-xs font-medium text-[color:var(--color-text-muted)] break-words">
              {attemptTitle}
              {formatAttemptDate(attempt.submittedAt) ? ` · ${formatAttemptDate(attempt.submittedAt)}` : ""}
            </p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300 tabular-nums">
          <span>
            Score: <strong className="text-slate-900 dark:text-slate-100">{formatMockMarks(attempt.score)} / {formatMockMarks(attempt.maxScore)}</strong>
          </span>
          <span>
            Attempted: <strong className="text-slate-900 dark:text-slate-100">{attempt.attempted ?? 0}</strong>
          </span>
        </div>

        <div
          id="delete-mock-dialog-desc"
          className="mt-3 rounded-lg border border-rose-200 bg-rose-50/80 px-3 py-2.5 text-xs leading-relaxed text-rose-900 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200 text-pretty"
        >
          <p className="font-semibold">This action cannot be undone.</p>
          <p className="mt-1">
            This attempt will be permanently deleted from your browser storage, local backup snapshots, and synced cloud account so it will not return on future syncs.
          </p>
        </div>

        <p className="mt-2.5 text-xs leading-relaxed text-[color:var(--color-text-muted)] text-pretty">
          Your individual practice progress and solved questions are not affected.
        </p>

        {errorMessage ? (
          <p
            role="alert"
            className="mt-2.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {errorMessage}
          </p>
        ) : null}

        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={cancelButtonRef}
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="confirm-delete-mock-btn"
            onClick={onConfirm}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-rose-700 bg-rose-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950"
          >
            <FaTrashAlt className="text-[11px]" aria-hidden="true" />
            <span>Delete permanently</span>
          </button>
        </div>
      </div>
    </div>
  );
};

const MockHistoryPanel = ({ onStartMockTest, initialOpenAttemptId = "" }) => {
  const [mockAttemptHistory, setMockAttemptHistory] = React.useState(() => readMockTestHistory());
  const [pendingDeleteAttempt, setPendingDeleteAttempt] = React.useState(null);
  const [deleteError, setDeleteError] = React.useState("");
  const [editingAttemptId, setEditingAttemptId] = React.useState(null);
  const [renameDraft, setRenameDraft] = React.useState("");
  const [renameError, setRenameError] = React.useState("");
  const [openAttemptId, setOpenAttemptId] = React.useState(() => {
    const cleanId = String(initialOpenAttemptId || "").trim();
    if (!cleanId) return null;
    const initial = readMockTestHistory();
    return initial.some((entry) => entry.id === cleanId) ? cleanId : null;
  });

  React.useEffect(() => {
    const cleanId = String(initialOpenAttemptId || "").trim();
    if (cleanId && mockAttemptHistory.some((entry) => entry.id === cleanId)) {
      setOpenAttemptId(cleanId);
    }
  }, [initialOpenAttemptId, mockAttemptHistory]);

  React.useEffect(() => {
    const handleReload = () => {
      setMockAttemptHistory(readMockTestHistory());
    };

    window.addEventListener("gateqa:mock-history-updated", handleReload);
    window.addEventListener("gateqa:sync-complete", handleReload);
    window.addEventListener("gateqa:progress-updated", handleReload);
    window.addEventListener("gateqa:workspace-imported", handleReload);
    window.addEventListener("storage", handleReload);

    return () => {
      window.removeEventListener("gateqa:mock-history-updated", handleReload);
      window.removeEventListener("gateqa:sync-complete", handleReload);
      window.removeEventListener("gateqa:progress-updated", handleReload);
      window.removeEventListener("gateqa:workspace-imported", handleReload);
      window.removeEventListener("storage", handleReload);
    };
  }, []);

  const toggleAttempt = React.useCallback((attemptId) => {
    setOpenAttemptId((current) => (current === attemptId ? null : attemptId));
  }, []);

  const handleRequestDelete = React.useCallback((event, attempt) => {
    event.preventDefault();
    event.stopPropagation();
    setDeleteError("");
    setPendingDeleteAttempt(attempt);
  }, []);

  const handleCancelDelete = React.useCallback(() => {
    setDeleteError("");
    setPendingDeleteAttempt(null);
  }, []);

  const handleStartRename = React.useCallback((event, attempt) => {
    event.preventDefault();
    event.stopPropagation();
    setEditingAttemptId(attempt.id);
    setRenameDraft(String(attempt.customTitle || "").trim());
    setRenameError("");
  }, []);

  const handleCancelRename = React.useCallback((event) => {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    setEditingAttemptId(null);
    setRenameDraft("");
    setRenameError("");
  }, []);

  const handleSaveRename = React.useCallback((event, attemptId) => {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    try {
      const result = renameMockTestHistoryEntry(attemptId, renameDraft);
      if (!result?.updated) {
        setRenameError("Could not rename this attempt. Please try again.");
        return;
      }
      setMockAttemptHistory(Array.isArray(result.history) ? result.history : readMockTestHistory());
      if (result.entry) {
        enqueueChange("MOCK", result.entry);
      }
      if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
        window.dispatchEvent(new CustomEvent("gateqa:mock-history-updated", {
          detail: { renamedId: attemptId, history: result.history || [] },
        }));
      }
      setEditingAttemptId(null);
      setRenameDraft("");
      setRenameError("");
    } catch {
      setRenameError("Could not save the test name locally. Please try again.");
    }
  }, [renameDraft]);

  const handleConfirmDelete = React.useCallback(() => {
    if (!pendingDeleteAttempt?.id) return;
    const targetId = pendingDeleteAttempt.id;
    try {
      const result = deleteMockTestHistoryEntry(targetId);
      setMockAttemptHistory(Array.isArray(result?.history) ? result.history : readMockTestHistory());
      setOpenAttemptId((current) => (current === targetId ? null : current));
      enqueueChange("MOCK_DELETE", { id: targetId });
      if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
        window.dispatchEvent(new CustomEvent("gateqa:mock-history-updated", {
          detail: { deletedId: targetId, history: result?.history || [] },
        }));
      }
      setDeleteError("");
      setPendingDeleteAttempt(null);
    } catch {
      setDeleteError("Could not delete this attempt from local storage. Please try again.");
    }
  }, [pendingDeleteAttempt]);

  if (!mockAttemptHistory.length) {
    return (
      <div className="rounded-[var(--radius-card)] border border-dashed border-slate-300 bg-[color:var(--color-surface)] p-12 text-center shadow-[var(--shadow-soft)] dark:border-slate-700">
        <div className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 mb-4 dark:bg-slate-900 dark:text-slate-300">
          <FaRegClock className="text-xl" />
        </div>
        <h2 className="text-xl font-semibold text-[color:var(--color-text)]">No submitted mock tests yet</h2>
        <p className="mt-2 text-sm leading-6 text-[color:var(--color-text-muted)] max-w-sm mx-auto">
          Submit a mock exam once and the full question-wise record, diagnostics, and review mode will be saved here automatically.
        </p>
        <button
          type="button"
          onClick={onStartMockTest}
          className="mt-6 inline-flex min-h-[44px] items-center rounded-xl bg-emerald-600 px-6 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 active:scale-95"
        >
          Open Mock Test Pool
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <h2 className="text-lg font-bold text-[color:var(--color-text)] sm:text-xl">Recent Mock Attempts</h2>
        <button
          type="button"
          onClick={onStartMockTest}
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-[color:var(--color-success-border)] bg-[color:var(--color-success-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--color-success-text)] transition-colors duration-150 hover:opacity-90 sm:text-sm"
        >
          New Mock
        </button>
      </div>

      <MockAnalyticsCharts history={mockAttemptHistory} />

      <div className="space-y-2.5 sm:space-y-3">
        {mockAttemptHistory.map((attempt) => {
          const attemptTitle = formatMockAttemptTitle(attempt);
          const isOpen = openAttemptId === attempt.id;
          const isEditing = editingAttemptId === attempt.id;
          const isCustomAttempt = attempt.kindId === "custom";
          const attemptMetrics = computeMockMetricsFromAttempt(attempt);

          return (
            <details
              key={attempt.id}
              open={isOpen}
              className="rounded-[var(--radius-card)] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-3 sm:p-3.5 sm:shadow-[var(--shadow-soft)] overflow-hidden transition-colors duration-150 hover:border-[color:var(--color-primary-border)]"
            >
              <summary
                className="cursor-pointer list-none [&::-webkit-details-marker]:hidden"
                onClick={(event) => {
                  if (isEditing) {
                    event.preventDefault();
                    return;
                  }
                  event.preventDefault();
                  toggleAttempt(attempt.id);
                }}
              >
                <div className="flex flex-wrap items-start justify-between gap-2.5 sm:flex-nowrap sm:items-center sm:gap-3">
                  <div className="order-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex rounded-md bg-[color:var(--color-primary-soft)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] text-[color:var(--color-primary-text)] border border-[color:var(--color-primary-border)]">
                        {attempt.kindTitle}
                      </span>
                      {attempt.selectedPaperLabel ? (
                        <span className="inline-flex rounded-md bg-[color:var(--color-surface-muted)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] text-[color:var(--color-text-muted)] border border-[color:var(--color-border)]">
                          {attempt.selectedPaperLabel}
                        </span>
                      ) : null}
                    </div>
                    {isEditing ? (
                      <form
                        className="mt-1.5 flex flex-wrap items-center gap-1.5"
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                        }}
                        onSubmit={(event) => handleSaveRename(event, attempt.id)}
                      >
                        <input
                          type="text"
                          autoFocus
                          maxLength={60}
                          value={renameDraft}
                          data-testid={`history-rename-input-${attempt.id}`}
                          aria-label="Custom test name"
                          placeholder={attempt.kindTitle || "Custom Builder"}
                          onChange={(event) => {
                            setRenameDraft(event.target.value);
                            if (renameError) setRenameError("");
                          }}
                          onKeyDown={(event) => {
                            if (event.key === " ") {
                              event.stopPropagation();
                            } else if (event.key === "Escape") {
                              handleCancelRename(event);
                            } else if (event.key === "Enter") {
                              handleSaveRename(event, attempt.id);
                            }
                          }}
                          className="min-w-[10rem] flex-1 max-w-xs rounded-lg border border-[color:var(--color-primary-border)] bg-[color:var(--color-surface)] px-2.5 py-1 text-base sm:text-sm font-semibold text-[color:var(--color-text)] focus:border-[color:var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                        />
                        <button
                          type="submit"
                          data-testid={`history-rename-save-${attempt.id}`}
                          onClick={(event) => handleSaveRename(event, attempt.id)}
                          className="inline-flex min-h-[34px] items-center rounded-lg bg-[color:var(--color-primary)] px-3 py-1 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[color:var(--color-primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          data-testid={`history-rename-cancel-${attempt.id}`}
                          onClick={handleCancelRename}
                          className="inline-flex min-h-[34px] items-center rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-3 py-1 text-xs font-semibold text-[color:var(--color-text)] transition-colors duration-150 hover:bg-[color:var(--color-surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                        >
                          Cancel
                        </button>
                        {renameError ? (
                          <p role="alert" className="w-full text-xs font-medium text-[color:var(--color-danger-text)]">
                            {renameError}
                          </p>
                        ) : null}
                      </form>
                    ) : (
                      <h3 className="mt-1.5 text-base font-bold leading-snug text-[color:var(--color-text)] break-words">{attemptTitle}</h3>
                    )}
                    <p className="mt-0.5 text-xs text-[color:var(--color-text-muted)] font-medium tabular-nums">{formatAttemptDate(attempt.submittedAt)}</p>
                  </div>

                  {/* Action buttons (top-right on mobile, far-right on desktop) */}
                  <div className="order-2 sm:order-3 flex shrink-0 items-center gap-1.5">
                    {isCustomAttempt ? (
                      <button
                        type="button"
                        data-testid={`history-rename-${attempt.id}`}
                        aria-label={`Rename ${attemptTitle}`}
                        title="Rename test"
                        onClick={(event) => handleStartRename(event, attempt)}
                        className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] sm:bg-[color:var(--color-surface)] text-[color:var(--color-text-muted)] transition-colors duration-150 hover:border-[color:var(--color-primary-border)] hover:bg-[color:var(--color-primary-soft)] hover:text-[color:var(--color-primary-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                      >
                        <FiEdit2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      data-testid={`history-delete-${attempt.id}`}
                      aria-label={`Delete ${attemptTitle}`}
                      title="Delete mock test"
                      onClick={(event) => handleRequestDelete(event, attempt)}
                      className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] sm:bg-[color:var(--color-surface)] text-[color:var(--color-text-muted)] transition-colors duration-150 hover:border-[color:var(--color-danger-border)] hover:bg-[color:var(--color-danger-soft)] hover:text-[color:var(--color-danger-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                    >
                      <FaTrashAlt className="text-xs" aria-hidden="true" />
                    </button>
                    <span className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-lg bg-[color:var(--color-primary)] text-white">
                      <FaChevronDown className={`text-xs transition-transform duration-150 ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
                    </span>
                  </div>

                  {/* Unified flat 4-column metric strip on mobile; compact pills on desktop */}
                  <div className="order-3 sm:order-2 grid w-full grid-cols-4 divide-x divide-[color:var(--color-border)] rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] py-1.5 tabular-nums sm:flex sm:w-auto sm:divide-x-0 sm:border-0 sm:bg-transparent sm:py-0 sm:gap-2">
                    <div className="px-1.5 text-center sm:rounded-lg sm:border sm:border-[color:var(--color-border)] sm:bg-[color:var(--color-surface-muted)] sm:px-2.5 sm:py-1.5 sm:text-right">
                      <p className="text-[10px] font-bold uppercase tracking-[0.06em] sm:tracking-[0.12em] text-[color:var(--color-text-muted)]">Score</p>
                      <p className="mt-0.5 text-sm sm:text-base font-bold text-[color:var(--color-text)] leading-none whitespace-nowrap">
                        {formatMockMarks(attempt.score)}<span className="text-[11px] sm:text-xs text-[color:var(--color-text-muted)] font-normal">/{formatMockMarks(attempt.maxScore)}</span>
                      </p>
                    </div>
                    <div className="px-1.5 text-center sm:rounded-lg sm:border sm:border-[color:var(--color-primary-border)] sm:bg-[color:var(--color-primary-soft)] sm:px-2.5 sm:py-1.5 sm:text-right">
                      <p className="text-[10px] font-bold uppercase tracking-[0.06em] sm:tracking-[0.12em] text-[color:var(--color-primary-text)]">Accuracy</p>
                      <p className="mt-0.5 text-sm sm:text-base font-bold text-[color:var(--color-primary-text)] leading-none whitespace-nowrap">
                        {formatMockPercent(attemptMetrics.accuracy)}
                      </p>
                    </div>
                    <div className="px-1.5 text-center sm:rounded-lg sm:border sm:border-[color:var(--color-border)] sm:bg-[color:var(--color-surface-muted)] sm:px-2.5 sm:py-1.5 sm:text-right">
                      <p className={`text-[10px] font-bold uppercase tracking-[0.06em] sm:tracking-[0.12em] ${attemptMetrics.negativeMarks > 0 ? "text-[color:var(--color-danger-text)]" : "text-[color:var(--color-text-muted)]"}`}>Negative</p>
                      <p className={`mt-0.5 text-sm sm:text-base font-bold leading-none whitespace-nowrap ${attemptMetrics.negativeMarks > 0 ? "text-[color:var(--color-danger-text)]" : "text-[color:var(--color-text)]"}`}>
                        {formatMockNegativeMarks(attemptMetrics.negativeMarks)}
                      </p>
                    </div>
                    <div className="px-1.5 text-center sm:rounded-lg sm:border sm:border-[color:var(--color-border)] sm:bg-[color:var(--color-surface-muted)] sm:px-2.5 sm:py-1.5 sm:text-right">
                      <p className="text-[10px] font-bold uppercase tracking-[0.06em] sm:tracking-[0.12em] text-[color:var(--color-text-muted)]">Limit</p>
                      <p className="mt-0.5 text-sm sm:text-base font-bold text-[color:var(--color-text)] leading-none whitespace-nowrap">
                        {attempt.durationMinutes}<span className="text-[11px] sm:text-xs text-[color:var(--color-text-muted)] font-normal">m</span>
                      </p>
                    </div>
                  </div>
                </div>
              </summary>

              {isOpen && <ExpandedAttemptAnalysis attempt={attempt} />}
            </details>
          );
        })}
      </div>

      <DeleteMockConfirmDialog
        attempt={pendingDeleteAttempt}
        onCancel={handleCancelDelete}
        onConfirm={handleConfirmDelete}
        errorMessage={deleteError}
      />
    </div>
  );
};

export default MockHistoryPanel;
