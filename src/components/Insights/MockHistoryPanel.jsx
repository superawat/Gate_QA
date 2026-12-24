import React from "react";
import {
  FaCheckCircle,
  FaChevronDown,
  FaExternalLinkAlt,
  FaPlay,
  FaQuestionCircle,
  FaRegClock,
  FaTimesCircle,
} from "react-icons/fa";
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
  formatMockMarks,
  formatMockNegativeMarks,
  formatMockPercent,
  formatMockTimeSpent,
  getBranchSectionInfo,
  resolveCoreSectionTrack,
} from "../../utils/mockTest";
import { readMockTestHistory } from "../../utils/mockTestHistory";
import { buildSolvePath, MOCK_ROUTE } from "../../utils/routes";
import MockOutcomeBreakdown from "../MockTest/MockOutcomeBreakdown";
import { QuestionTypeBreakdownCard, SectionSummaryCard, StructuredReviewSection } from "../MockTest/MockTestResults";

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

const ExpandedAttemptAnalysis = ({ attempt }) => {
  const inRouter = useInRouterContext();
  const reviewData = React.useMemo(
    () => reconstructMockAttemptReviewData(attempt, {
      resolveQuestionByUid: resolveHistoryQuestionSync,
      resolveAnswerForQuestion: (q) => AnswerService.getAnswerForQuestion(q),
    }),
    [attempt]
  );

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
  const negativeMarks = Number(reviewData.resultSummary.negativeMarks || 0);
  const accuracy = reviewData.resultSummary.accuracy;

  return (
    <div className="mt-2.5 space-y-3 border-t border-slate-100 dark:border-slate-800 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-2 py-1 dark:border-sky-900/40 dark:bg-sky-950/30">
            <span className="text-[10px] font-bold uppercase tracking-wide text-sky-800 dark:text-sky-300">Accuracy</span>
            <span className="text-sm font-bold tabular-nums text-sky-950 dark:text-sky-100">{formatMockPercent(accuracy)}</span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 dark:border-emerald-900/40 dark:bg-emerald-950/20">
            <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-400">Earned</span>
            <span className="text-sm font-bold tabular-nums text-emerald-950 dark:text-emerald-100">+{formatMockMarks(positiveMarks)}</span>
          </div>
          <div className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 ${negativeMarks > 0 ? "border-rose-300 bg-rose-50 dark:border-rose-900/40 dark:bg-rose-950/25" : "border-slate-300 bg-slate-100 dark:border-slate-800 dark:bg-slate-900/50"}`}>
            <span className={`text-[10px] font-bold uppercase tracking-wide ${negativeMarks > 0 ? "text-rose-800 dark:text-rose-300" : "text-slate-700 dark:text-slate-400"}`}>Negative</span>
            <span className={`text-sm font-bold tabular-nums ${negativeMarks > 0 ? "text-rose-950 dark:text-rose-100" : "text-slate-900 dark:text-slate-100"}`}>{formatMockNegativeMarks(negativeMarks)}</span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/50">
            <span className="text-[10px] font-bold uppercase tracking-wide text-slate-700 dark:text-slate-400">Attempted</span>
            <span className="text-sm font-bold tabular-nums text-slate-950 dark:text-slate-100">{attempt.attempted}</span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400 bg-emerald-100/90 px-2 py-1 dark:border-emerald-900/40 dark:bg-emerald-950/20">
            <FaCheckCircle className="text-[8px] text-emerald-800 dark:text-emerald-400" />
            <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-400">Correct</span>
            <span className="text-sm font-bold tabular-nums text-emerald-950 dark:text-emerald-100">{attempt.correct}</span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400 bg-rose-100/90 px-2 py-1 dark:border-rose-900/40 dark:bg-rose-950/20">
            <FaTimesCircle className="text-[8px] text-rose-800 dark:text-rose-400" />
            <span className="text-[10px] font-bold uppercase tracking-wide text-rose-800 dark:text-rose-400">Incorrect</span>
            <span className="text-sm font-bold tabular-nums text-rose-950 dark:text-rose-100">{attempt.incorrect}</span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-100/90 px-2 py-1 dark:border-amber-900/40 dark:bg-amber-950/20">
            <FaQuestionCircle className="text-[8px] text-amber-800 dark:text-amber-400" />
            <span className="text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-400">Unanswered</span>
            <span className="text-sm font-bold tabular-nums text-amber-950 dark:text-amber-100">{attempt.unanswered}</span>
          </div>
          {Number(attempt.bonus || 0) > 0 ? (
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400 bg-sky-100/90 px-2 py-1 dark:border-sky-900/40 dark:bg-sky-950/20">
              <span className="text-[10px] font-bold uppercase tracking-wide text-sky-800 dark:text-sky-400">Bonus</span>
              <span className="text-sm font-bold tabular-nums text-sky-950 dark:text-sky-100">{attempt.bonus}</span>
            </div>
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
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 shadow-sm transition hover:bg-amber-100 tabular-nums"
              >
                <span>Practice Missed ({reviewData.missedUids.length})</span>
              </a>
            ) : null}
          </div>
        )}
      </div>

      {((gaSection?.total || 0) > 0 || (csSection?.total || 0) > 0) ? (
        <div className="grid gap-3 md:grid-cols-2">
          <SectionSummaryCard title="General Aptitude" summary={gaSection} />
          <SectionSummaryCard title={coreSectionTitle} summary={csSection} />
        </div>
      ) : null}

      <QuestionTypeBreakdownCard breakdown={reviewData.resultSummary.typeBreakdown} />

      <TimeDistributionPanel attempt={attempt} />

      <MockOutcomeBreakdown
        items={reviewData.outcomeItems}
        showQuestionUid={true}
        title="Question-by-Question Review"
      />

      <StructuredReviewSection
        questions={reviewData.questions}
        summary={reviewData.resultSummary}
        attemptMeta={reviewData.attemptMeta}
      />
    </div>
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
      score: attempt.score,
      accuracy: metrics.accuracy,
      negativeMarks: metrics.negativeMarks,
      gaScore: Number(gaScore.toFixed(2)),
      coreScore: Number(coreScore.toFixed(2)),
      fullLabel: attempt.selectedPaperLabel || attempt.kindTitle,
    };
  });

  return (
    <div className="mb-8 grid gap-6 md:grid-cols-2 xl:grid-cols-3">
      {/* Score Trend Chart */}
      <div className="rounded-[var(--radius-card)] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-5 shadow-[var(--shadow-soft)]">
        <h3 className="mb-4 text-sm font-bold uppercase tracking-[0.1em] text-[color:var(--color-text-muted)]">Score Trend</h3>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "var(--color-text-muted)" }} dy={10} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "var(--color-text-muted)" }} />
              <Tooltip
                contentStyle={{ borderRadius: "8px", border: "1px solid var(--color-border)", background: "var(--color-surface)", color: "var(--color-text)", boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)" }}
                labelStyle={{ fontWeight: "bold", color: "var(--color-text)", marginBottom: "4px" }}
                formatter={(value) => [`${formatMockMarks(value)} Marks`, "Total Score"]}
              />
              <Line
                type="monotone"
                dataKey="score"
                stroke="#0ea5e9"
                strokeWidth={3}
                dot={{ r: 4, strokeWidth: 2 }}
                activeDot={{ r: 6, stroke: "#0ea5e9", strokeWidth: 0 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Accuracy Trend Chart */}
      <div
        data-testid="mock-accuracy-trend-chart"
        className="rounded-[var(--radius-card)] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-5 shadow-[var(--shadow-soft)]"
      >
        <h3 className="mb-4 text-sm font-bold uppercase tracking-[0.1em] text-[color:var(--color-text-muted)]">Accuracy Trend</h3>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "var(--color-text-muted)" }} dy={10} />
              <YAxis domain={[0, 100]} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "var(--color-text-muted)" }} tickFormatter={(v) => `${v}%`} />
              <Tooltip
                contentStyle={{ borderRadius: "8px", border: "1px solid var(--color-border)", background: "var(--color-surface)", color: "var(--color-text)", boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)" }}
                labelStyle={{ fontWeight: "bold", color: "var(--color-text)", marginBottom: "4px" }}
                formatter={(value) => [formatMockPercent(value), "Accuracy"]}
              />
              <Line
                type="monotone"
                dataKey="accuracy"
                stroke="#10b981"
                strokeWidth={3}
                connectNulls
                dot={{ r: 4, strokeWidth: 2 }}
                activeDot={{ r: 6, stroke: "#10b981", strokeWidth: 0 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Section-wise Breakdown Chart */}
      <div className="rounded-[var(--radius-card)] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-5 shadow-[var(--shadow-soft)] md:col-span-2 xl:col-span-1">
        <h3 className="mb-4 text-sm font-bold uppercase tracking-[0.1em] text-[color:var(--color-text-muted)]">Section-wise Breakdown</h3>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "var(--color-text-muted)" }} dy={10} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "var(--color-text-muted)" }} />
              <Tooltip
                contentStyle={{ borderRadius: "8px", border: "1px solid var(--color-border)", background: "var(--color-surface)", color: "var(--color-text)", boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)" }}
                cursor={{ fill: "var(--color-primary-soft)" }}
              />
              <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "10px" }} iconType="circle" />
              <ReferenceLine y={0} stroke="var(--color-border)" />
              <Bar dataKey="coreScore" name="Core Subject Marks" stackId="a" fill="#8b5cf6" radius={[4, 4, 0, 0]} maxBarSize={40} />
              <Bar dataKey="gaScore" name="General Aptitude (GA)" stackId="a" fill="#f59e0b" radius={[4, 4, 0, 0]} maxBarSize={40} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};

const MockHistoryPanel = ({ onStartMockTest, initialOpenAttemptId = "" }) => {
  const [mockAttemptHistory, setMockAttemptHistory] = React.useState(() => readMockTestHistory());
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
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4 mb-2">
        <div>
          <h2 className="text-xl font-semibold text-[color:var(--color-text)]">Recent Mock Attempts</h2>
          <p className="text-sm text-[color:var(--color-text-muted)]">Review your performance across full-length and paper-wise mocks.</p>
        </div>
        <button
          onClick={onStartMockTest}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-100 transition-colors dark:bg-emerald-950/30 dark:text-emerald-300 dark:hover:bg-emerald-950/50"
        >
          New Mock
        </button>
      </div>

      <MockAnalyticsCharts history={mockAttemptHistory} />

      <div className="space-y-2 sm:space-y-3">
        {mockAttemptHistory.map((attempt) => {
          const attemptTitle = attempt.selectedPaperLabel
            ? `${attempt.kindTitle} - ${attempt.selectedPaperLabel}`
            : attempt.kindTitle;
          const isOpen = openAttemptId === attempt.id;
          const attemptMetrics = computeMockMetricsFromAttempt(attempt);

          return (
            <details
              key={attempt.id}
              open={isOpen}
              className="rounded-[var(--radius-card)] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-2.5 sm:p-3 shadow-[var(--shadow-soft)] overflow-hidden transition-all hover:border-slate-300 dark:hover:border-slate-600 [&[open]]:shadow-lg"
            >
              <summary
                className="cursor-pointer list-none [&::-webkit-details-marker]:hidden"
                onClick={(event) => {
                  event.preventDefault();
                  toggleAttempt(attempt.id);
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">
                        {attempt.kindTitle}
                      </span>
                      {attempt.selectedPaperLabel ? (
                        <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                          {attempt.selectedPaperLabel}
                        </span>
                      ) : null}
                    </div>
                    <h3 className="mt-1.5 text-base font-bold text-[color:var(--color-text)]">{attemptTitle}</h3>
                    <p className="mt-0.5 text-xs text-[color:var(--color-text-muted)] font-medium">{formatAttemptDate(attempt.submittedAt)}</p>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 tabular-nums">
                    <div className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-right border border-slate-100 dark:border-slate-800 dark:bg-slate-900/70">
                      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-500">Score</p>
                      <p className="mt-0.5 text-base font-bold text-slate-900 leading-none dark:text-slate-100">
                        {formatMockMarks(attempt.score)} <span className="text-xs text-slate-400 font-normal">/ {formatMockMarks(attempt.maxScore)}</span>
                      </p>
                    </div>
                    <div className="rounded-lg bg-sky-50/70 px-2.5 py-1.5 text-right border border-sky-100 dark:border-sky-900/40 dark:bg-sky-950/30">
                      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-sky-600 dark:text-sky-400">Accuracy</p>
                      <p className="mt-0.5 text-base font-bold text-sky-900 leading-none dark:text-sky-100">
                        {formatMockPercent(attemptMetrics.accuracy)}
                      </p>
                    </div>
                    <div className={`rounded-lg px-2.5 py-1.5 text-right border ${attemptMetrics.negativeMarks > 0 ? "bg-rose-50/80 border-rose-100 dark:border-rose-900/40 dark:bg-rose-950/30" : "bg-slate-50 border-slate-100 dark:border-slate-800 dark:bg-slate-900/70"}`}>
                      <p className={`text-[10px] font-bold uppercase tracking-[0.14em] ${attemptMetrics.negativeMarks > 0 ? "text-rose-600 dark:text-rose-400" : "text-slate-400 dark:text-slate-500"}`}>Negative</p>
                      <p className={`mt-0.5 text-base font-bold leading-none ${attemptMetrics.negativeMarks > 0 ? "text-rose-800 dark:text-rose-200" : "text-slate-700 dark:text-slate-300"}`}>
                        {formatMockNegativeMarks(attemptMetrics.negativeMarks)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-right border border-slate-100 dark:border-slate-800 dark:bg-slate-900/70">
                      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-500">Time</p>
                      <p className="mt-0.5 text-base font-bold text-slate-900 leading-none dark:text-slate-100">
                        {attempt.durationMinutes} <span className="text-xs text-slate-400 font-normal">min</span>
                      </p>
                    </div>
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white transition-transform duration-300">
                      <FaChevronDown className={`text-xs transition-transform ${isOpen ? "rotate-180" : ""}`} />
                    </span>
                  </div>
                </div>
              </summary>

              {isOpen && <ExpandedAttemptAnalysis attempt={attempt} />}
            </details>
          );
        })}
      </div>
    </div>
  );
};

export default MockHistoryPanel;
