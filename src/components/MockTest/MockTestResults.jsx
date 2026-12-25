import React from "react";
import { useMockTest } from "../../contexts/MockTestContext";
import { AnswerService } from "../../services/AnswerService";
import {
    buildMockTypeBreakdown,
    computeMockMetricsFromResults,
    formatMockMarks,
    formatMockNegativeMarks,
    formatMockPercent,
    formatMockTimeSpent,
    getBranchSectionInfo,
    resolveCoreSectionTrack,
} from "../../utils/mockTest";
import { FaExclamationTriangle, FaCheckCircle, FaBook } from "react-icons/fa";
import { FiChevronDown } from "react-icons/fi";
import MockOutcomeBreakdown from "./MockOutcomeBreakdown";
import TopicPerformanceMap from "./TopicPerformanceMap";

const ResultCard = ({ label, value, sublabel, accentClass, compact = false }) => (
    <div className={`rounded-lg border px-3 text-center ${compact ? "py-2" : "py-2.5"} ${accentClass}`}>
        <div className={`${compact ? "text-xl" : "text-2xl"} font-bold leading-none tabular-nums`}>{value}</div>
        <div className="mt-1 text-[10px] font-semibold uppercase tracking-[0.05em]">{label}</div>
        {sublabel ? (
            <div className="mt-0.5 text-[11px] font-medium leading-tight opacity-85 tabular-nums">{sublabel}</div>
        ) : null}
    </div>
);

const SectionSummaryCard = ({ title, summary = {} }) => {
    const accuracy = summary.accuracy !== undefined
        ? summary.accuracy
        : (Number(summary.attempted || 0) > 0
            ? Number(((Number(summary.correct || 0) / Number(summary.attempted || 0)) * 100).toFixed(1))
            : null);
    const positiveMarks = Number(summary.positiveMarks || 0);
    const bonusMarks = Number(summary.bonusMarks || 0);
    const negativeMarks = Number(summary.negativeMarks || 0);
    const hasBonusMarks = bonusMarks > 0;
    const scorePct = summary.scorePercentage !== undefined
        ? summary.scorePercentage
        : (Number(summary.maxScore || 0) > 0
            ? Number(((Number(summary.score || 0) / Number(summary.maxScore || 0)) * 100).toFixed(1))
            : null);

    return (
        <div className="rounded-lg border border-[#d6e0ea] bg-white px-3.5 py-3 dark:border-slate-700/80 dark:bg-slate-900/60">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="text-xs font-bold uppercase tracking-[0.06em] text-[#1f2f40] dark:text-slate-100">{title}</div>
                <div className="text-xs font-bold text-[#125B9A] dark:text-sky-400 tabular-nums">
                    {formatMockMarks(summary.score)} / {formatMockMarks(summary.maxScore)}
                    {scorePct !== null ? (
                        <span className="ml-1.5 text-[11px] font-semibold text-[#61758a] dark:text-slate-400">
                            ({formatMockPercent(scorePct)})
                        </span>
                    ) : null}
                </div>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs text-[#41576c] dark:text-slate-300 tabular-nums min-[400px]:grid-cols-3">
                <div>Total: <span className="font-semibold text-[#1f2f40] dark:text-slate-100">{summary.total || 0}</span></div>
                <div>Attempted: <span className="font-semibold text-[#1f2f40] dark:text-slate-100">{summary.attempted || 0}</span></div>
                <div>Correct: <span className="font-semibold text-emerald-700 dark:text-emerald-400">{summary.correct || 0}</span></div>
                <div>Incorrect: <span className="font-semibold text-rose-700 dark:text-rose-400">{summary.incorrect || 0}</span></div>
                <div>Unanswered: <span className="font-semibold text-amber-700 dark:text-amber-300">{summary.unanswered || 0}</span></div>
                <div>Bonus: <span className="font-semibold text-[#1f2f40] dark:text-slate-100">{summary.bonus || 0}</span></div>
                <div>Accuracy: <span className="font-semibold text-[#1f2f40] dark:text-slate-100">{formatMockPercent(accuracy)}</span></div>
                <div>
                    Earned: <span className="font-semibold text-emerald-700 dark:text-emerald-400">+{formatMockMarks(positiveMarks)}</span>
                    {hasBonusMarks ? (
                        <span className="ml-1 text-[11px] font-medium text-sky-700 dark:text-sky-400">(+{formatMockMarks(bonusMarks)} bonus)</span>
                    ) : null}
                </div>
                <div>
                    Negative: <span className={`font-semibold ${negativeMarks > 0 ? "text-rose-700 dark:text-rose-400" : "text-[#41576c] dark:text-slate-300"}`}>{formatMockNegativeMarks(negativeMarks)}</span>
                </div>
            </div>
        </div>
    );
};

const QuestionTypeBreakdownCard = ({ breakdown = [] }) => {
    const [isExpanded, setIsExpanded] = React.useState(false);

    if (!Array.isArray(breakdown) || breakdown.length === 0) {
        return null;
    }

    const totalAttempted = breakdown.reduce((sum, row) => sum + Number(row.attempted || 0), 0);
    const totalQuestions = breakdown.reduce((sum, row) => sum + Number(row.total || 0), 0);
    const totalNegative = breakdown.reduce((sum, row) => sum + Number(row.negativeMarks || 0), 0);

    return (
        <div
            data-testid="mock-type-breakdown"
            className="mt-3 rounded-lg border border-[#d6e0ea] bg-white px-3.5 py-3 dark:border-slate-700/80 dark:bg-slate-900/60"
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
                    <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-label={`${isExpanded ? "Collapse" : "Expand"} Performance by Question Type`}
                        title={`${isExpanded ? "Collapse" : "Expand"} Performance by Question Type`}
                        onClick={() => setIsExpanded((prev) => !prev)}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#61758a] transition-colors duration-150 hover:bg-[#f0f5f9] hover:text-[#1f2f40] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#125B9A] dark:focus-visible:ring-sky-500"
                    >
                        <FiChevronDown
                            aria-hidden="true"
                            className={`h-4 w-4 transition-transform duration-150 motion-reduce:transition-none ${isExpanded ? "" : "-rotate-90"}`}
                        />
                    </button>
                    <h3 className="text-xs font-bold uppercase tracking-[0.06em] text-[#1f2f40] dark:text-slate-100">
                        Performance by Question Type
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#61758a] dark:text-slate-400 tabular-nums">
                        <span>{breakdown.map((r) => r.type).join(", ")}</span>
                        <span>·</span>
                        <span>{totalAttempted}/{totalQuestions} attempted</span>
                        {totalNegative > 0 ? (
                            <>
                                <span>·</span>
                                <span className="font-semibold text-rose-700 dark:text-rose-400">
                                    {formatMockNegativeMarks(totalNegative)}
                                </span>
                            </>
                        ) : null}
                    </div>
                </div>
                {isExpanded ? (
                    <div className="text-[11px] font-medium text-[#61758a] dark:text-slate-400">
                        Only MCQ carries negative marking in GATE
                    </div>
                ) : null}
            </div>
            {isExpanded ? (
                <>
                    {/* Stacked cards on phones (<640px) to avoid horizontal table scroll */}
                    <div className="mt-2.5 space-y-2 border-t border-[#dbe5ef] pt-2.5 dark:border-slate-800 sm:hidden">
                        {breakdown.map((row) => (
                            <div
                                key={row.type}
                                className="rounded-md border border-[#dbe5ef] bg-white p-2.5 text-xs tabular-nums dark:border-slate-800 dark:bg-slate-900"
                            >
                                <div className="flex items-center justify-between gap-2 border-b border-[#e6edf5] pb-1.5 dark:border-slate-800">
                                    <span className="font-bold text-[#1f2f40] dark:text-slate-100">{row.type}</span>
                                    <span className="font-bold text-[#125B9A] dark:text-sky-400">
                                        {formatMockPercent(row.accuracy)} accuracy
                                    </span>
                                </div>
                                <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[#41576c] dark:text-slate-300">
                                    <div>Attempted: <span className="font-semibold text-[#1f2f40] dark:text-slate-100">{row.attempted} / {row.total}</span></div>
                                    <div>Correct: <span className="font-semibold text-emerald-700 dark:text-emerald-400">{row.correct}</span></div>
                                    <div>Incorrect: <span className="font-semibold text-rose-700 dark:text-rose-400">{row.incorrect}</span></div>
                                    <div>Negative: <span className={`font-semibold ${row.negativeMarks > 0 ? "text-rose-700 dark:text-rose-400" : "text-[#61758a] dark:text-slate-400"}`}>{formatMockNegativeMarks(row.negativeMarks)}</span></div>
                                </div>
                            </div>
                        ))}
                    </div>
                    <div className="mt-2.5 hidden overflow-x-auto border-t border-[#dbe5ef] pt-2 dark:border-slate-800 sm:block">
                        <table className="w-full min-w-0 border-collapse text-left text-xs tabular-nums">
                            <thead>
                                <tr className="border-b border-[#dbe5ef] text-[10px] font-bold uppercase tracking-[0.05em] text-[#61758a] dark:border-slate-800 dark:text-slate-400">
                                    <th className="py-1.5 pr-3">Type</th>
                                    <th className="px-2 py-1.5 text-right">Attempted</th>
                                    <th className="px-2 py-1.5 text-right">Correct</th>
                                    <th className="px-2 py-1.5 text-right">Incorrect</th>
                                    <th className="px-2 py-1.5 text-right">Negative</th>
                                    <th className="pl-2 py-1.5 text-right">Accuracy</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#e6edf5] bg-white dark:divide-slate-800 dark:bg-slate-900">
                                {breakdown.map((row) => (
                                    <tr key={row.type} data-testid={`type-breakdown-row-${row.type}`}>
                                        <td className="py-1.5 pl-2 pr-3 font-bold text-[#1f2f40] dark:text-slate-100">{row.type}</td>
                                        <td className="px-2 py-1.5 text-right font-semibold text-[#41576c] dark:text-slate-300">
                                            {row.attempted}
                                            <span className="ml-1 text-[11px] font-normal text-[#61758a] dark:text-slate-400">/ {row.total}</span>
                                        </td>
                                        <td className="px-2 py-1.5 text-right font-semibold text-emerald-700 dark:text-emerald-400">{row.correct}</td>
                                        <td className="px-2 py-1.5 text-right font-semibold text-rose-700 dark:text-rose-400">{row.incorrect}</td>
                                        <td className={`px-2 py-1.5 text-right font-semibold ${row.negativeMarks > 0 ? "text-rose-700 dark:text-rose-400" : "text-[#61758a] dark:text-slate-400"}`}>
                                            {formatMockNegativeMarks(row.negativeMarks)}
                                        </td>
                                        <td className="pl-2 pr-2 py-1.5 text-right font-bold text-[#1f2f40] dark:text-slate-100">
                                            {formatMockPercent(row.accuracy)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </>
            ) : null}
        </div>
    );
};

const formatQuestionLabel = (result = {}, fallbackIndex = 0) => {
    const section = String(result.section || "").trim().toUpperCase();
    const orderIndex = Number.parseInt(String(result.orderIndex || ""), 10);
    if ((section === "GA" || section === "CS") && Number.isFinite(orderIndex) && orderIndex > 0) {
        return `${section}-${orderIndex}`;
    }
    return `Q${fallbackIndex + 1}`;
};

const formatCompactTimeLabel = (label = "", fallbackIndex = 0) => {
    const match = String(label || "").match(/^([A-Z]+)-(\d+)$/);
    if (match && Number(match[2]) >= 100000) {
        return `Q${fallbackIndex + 1}`;
    }
    return label || `Q${fallbackIndex + 1}`;
};

const TIME_OUTCOME_DOT = {
    correct: "bg-emerald-500",
    incorrect: "bg-rose-500",
    unanswered: "bg-amber-400",
    bonus: "bg-sky-500",
    excluded: "bg-slate-400",
};

const TimeDistributionSummary = ({ questions = [], summary, onSelectQuestion = null }) => {
    const [isExpanded, setIsExpanded] = React.useState(false);
    const [showUntimed, setShowUntimed] = React.useState(false);

    const allRows = React.useMemo(() => (
        questions
            .map((question, index) => {
                const uid = question?.question_uid;
                const result = summary?.perQuestionResult?.[uid];
                if (!result) return null;
                const rawLabel = formatQuestionLabel(result, index);
                return {
                    key: uid || `${index}`,
                    questionUid: uid,
                    rawLabel,
                    displayLabel: formatCompactTimeLabel(rawLabel, index),
                    status: result.status || (result.correct ? "correct" : result.answered ? "incorrect" : "unanswered"),
                    timeSpentSeconds: Number(result.timeSpentSeconds || 0),
                    timeExceededThreshold: Boolean(result.timeExceededThreshold),
                };
            })
            .filter(Boolean)
    ), [questions, summary]);

    const totalSeconds = Number(summary?.timeAnalysis?.totalSeconds || 0)
        || allRows.reduce((sum, r) => sum + r.timeSpentSeconds, 0);
    const hasTimingData = allRows.some((row) => row.timeSpentSeconds > 0) || totalSeconds > 0;
    if (!allRows.length || !hasTimingData) {
        return null;
    }

    const timedRows = allRows.filter((row) => row.timeSpentSeconds > 0);
    const hasUntimed = timedRows.length > 0 && timedRows.length < allRows.length;
    const baseRows = (hasUntimed && !showUntimed) ? timedRows : allRows;
    const visibleRows = [...baseRows].sort((a, b) => (
        (b.timeSpentSeconds - a.timeSpentSeconds) || a.displayLabel.localeCompare(b.displayLabel, undefined, { numeric: true })
    ));

    const maxSeconds = Math.max(1, ...visibleRows.map((row) => row.timeSpentSeconds));
    const slowCount = Number(summary?.timeAnalysis?.slowQuestionCount || 0);
    const avgTimedSeconds = timedRows.length > 0
        ? Math.round(timedRows.reduce((sum, r) => sum + r.timeSpentSeconds, 0) / timedRows.length)
        : Number(summary?.timeAnalysis?.averageSeconds || 0);

    return (
        <section
            data-testid="mock-time-distribution"
            className="mt-3 rounded-lg border border-[#d6e0ea] bg-white px-3.5 py-3 dark:border-slate-700/80 dark:bg-slate-900/60"
        >
            <div className={`flex flex-wrap items-center justify-between gap-2 ${isExpanded ? "border-b border-[#e6edf5] pb-2.5 dark:border-slate-800" : ""}`}>
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
                    <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-label={`${isExpanded ? "Collapse" : "Expand"} Time Spent`}
                        title={`${isExpanded ? "Collapse" : "Expand"} Time Spent`}
                        onClick={() => setIsExpanded((prev) => !prev)}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#61758a] transition-colors duration-150 hover:bg-[#f0f5f9] hover:text-[#1f2f40] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#125B9A] dark:focus-visible:ring-sky-500"
                    >
                        <FiChevronDown
                            aria-hidden="true"
                            className={`h-4 w-4 transition-transform duration-150 motion-reduce:transition-none ${isExpanded ? "" : "-rotate-90"}`}
                        />
                    </button>
                    <h3 className="text-xs font-bold uppercase tracking-[0.06em] text-[#1f2f40] dark:text-slate-100">
                        Time Spent
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#61758a] dark:text-slate-400 tabular-nums">
                        <span className="font-semibold text-[#1f2f40] dark:text-slate-100">{formatMockTimeSpent(totalSeconds)} total</span>
                        <span>·</span>
                        <span>avg {formatMockTimeSpent(avgTimedSeconds)}{hasUntimed ? ` (${timedRows.length} timed)` : ""}</span>
                        {slowCount > 0 ? (
                            <>
                                <span>·</span>
                                <span className="font-semibold text-amber-800 dark:text-amber-300">{slowCount} over 3m</span>
                            </>
                        ) : null}
                    </div>
                </div>

                {isExpanded && hasUntimed ? (
                    <div role="group" aria-label="Filter timed questions" className="inline-flex shrink-0 items-center gap-1 text-xs">
                        <button
                            type="button"
                            aria-pressed={!showUntimed}
                            onClick={() => setShowUntimed(false)}
                            className={`min-h-[30px] rounded-md px-2 font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#125B9A] dark:focus-visible:ring-sky-500 tabular-nums ${
                                !showUntimed
                                    ? "bg-[#125B9A] text-white dark:bg-sky-600"
                                    : "text-[#61758a] hover:bg-[#f0f5f9] hover:text-[#1f2f40] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                            }`}
                        >
                            Timed ({timedRows.length})
                        </button>
                        <button
                            type="button"
                            aria-pressed={showUntimed}
                            onClick={() => setShowUntimed(true)}
                            className={`min-h-[30px] rounded-md px-2 font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#125B9A] dark:focus-visible:ring-sky-500 tabular-nums ${
                                showUntimed
                                    ? "bg-[#125B9A] text-white dark:bg-sky-600"
                                    : "text-[#61758a] hover:bg-[#f0f5f9] hover:text-[#1f2f40] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                            }`}
                        >
                            All ({allRows.length})
                        </button>
                    </div>
                ) : null}
            </div>

            {isExpanded ? (
            <div className="mt-2 max-h-56 space-y-1 overflow-y-auto pr-1">
                {visibleRows.map((row) => {
                    const width = row.timeSpentSeconds > 0
                        ? `${Math.max(2, Math.round((row.timeSpentSeconds / maxSeconds) * 100))}%`
                        : "0%";
                    const dotClass = TIME_OUTCOME_DOT[row.status] || TIME_OUTCOME_DOT.unanswered;
                    const barClass = row.timeExceededThreshold ? "bg-amber-500" : "bg-sky-500";
                    const ariaLabel = `${row.rawLabel} · ${formatMockTimeSpent(row.timeSpentSeconds)} · ${row.status}`;
                    const content = (
                        <>
                            <span className="inline-flex min-w-[3.25rem] shrink-0 items-center gap-1.5 font-semibold text-[#1f2f40] dark:text-slate-100 tabular-nums">
                                <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
                                <span>{row.displayLabel}</span>
                            </span>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                                {row.timeSpentSeconds > 0 ? (
                                    <div className={`h-full rounded-full ${barClass}`} style={{ width }} />
                                ) : null}
                            </div>
                            <span className={`min-w-[3.75rem] text-right font-semibold tabular-nums ${row.timeExceededThreshold ? "text-amber-800 dark:text-amber-300" : row.timeSpentSeconds > 0 ? "text-[#1f2f40] dark:text-slate-200" : "text-[#94a3b8] dark:text-slate-500"}`}>
                                {formatMockTimeSpent(row.timeSpentSeconds)}
                            </span>
                        </>
                    );

                    if (typeof onSelectQuestion === "function" && row.questionUid) {
                        return (
                            <button
                                key={row.key}
                                type="button"
                                title={ariaLabel}
                                aria-label={ariaLabel}
                                onClick={() => onSelectQuestion({
                                    questionUid: row.questionUid,
                                    status: row.status,
                                    label: row.rawLabel,
                                })}
                                className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-2 py-1.5 text-left text-xs transition-colors duration-150 hover:bg-[#f0f5f9] dark:hover:bg-slate-800/70 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#125B9A] dark:focus-visible:ring-sky-500"
                            >
                                {content}
                            </button>
                        );
                    }

                    return (
                        <div
                            key={row.key}
                            title={ariaLabel}
                            className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-2 py-1.5 text-xs"
                        >
                            {content}
                        </div>
                    );
                })}
            </div>
            ) : null}
        </section>
    );
};

/* ── Performance Analysis Generator ────────────────────────────────────────── */

const generatePerformanceAnalysis = (questions = [], summary = {}, attemptMeta = null) => {
    const incorrectList = [];
    const slowList = [];
    const weakTopicsMap = new Map();
    const skippedTopicsMap = new Map();
    const subjectSet = new Set();
    let skippedMarks = 0;

    questions.forEach((q, idx) => {
        const uid = q.question_uid;
        const result = summary?.perQuestionResult?.[uid];
        if (!result) return;

        const label = formatQuestionLabel(result, idx);
        const subjectLabel = String(q.subjectLabel || q.subject || "").trim();
        const subtopicLabel = String(q.subtopics?.[0]?.label || q.subtopic || "").trim() || "General Concept";
        if (subjectLabel) {
            subjectSet.add(subjectLabel);
        }

        if (result.timeExceededThreshold || result.timeSpentSeconds > 180) {
            slowList.push({ label, timeSpentSeconds: result.timeSpentSeconds });
        }

        if (!result.correct && result.answered && result.status !== "excluded" && !result.excluded) {
            const scoreDelta = Number.isFinite(Number(result.scoreDelta)) ? Number(result.scoreDelta) : 0;
            const marksLost = scoreDelta < 0 ? Math.abs(scoreDelta) : 0;
            incorrectList.push({
                label,
                uid,
                subtopic: subtopicLabel,
                subject: subjectLabel,
                scoreDelta,
                status: result.status || "incorrect",
            });
            const topicKey = subjectLabel ? `${subjectLabel} - ${subtopicLabel}` : subtopicLabel;
            const existing = weakTopicsMap.get(topicKey) || {
                topic: topicKey,
                subject: subjectLabel || "General",
                subtopic: subtopicLabel,
                count: 0,
                marksLost: 0,
                labels: [],
                questionUids: [],
            };
            existing.count += 1;
            existing.marksLost += marksLost;
            existing.labels.push(label);
            existing.questionUids.push(uid);
            weakTopicsMap.set(topicKey, existing);
        } else if (!result.answered && result.status !== "bonus" && result.status !== "excluded" && !result.excluded) {
            const qMarks = Number.isFinite(Number(result.marks)) ? Number(result.marks) : 0;
            skippedMarks += qMarks;
            const topicKey = subjectLabel ? `${subjectLabel} - ${subtopicLabel}` : subtopicLabel;
            const existing = skippedTopicsMap.get(topicKey) || {
                topic: topicKey,
                subject: subjectLabel || "General",
                subtopic: subtopicLabel,
                count: 0,
                marksAvailable: 0,
                labels: [],
                questionUids: [],
            };
            existing.count += 1;
            existing.marksAvailable += qMarks;
            existing.labels.push(label);
            existing.questionUids.push(uid);
            skippedTopicsMap.set(topicKey, existing);
        }
    });

    const isSingleSubject = subjectSet.size <= 1;
    const weakTopics = Array.from(weakTopicsMap.values())
        .map((entry) => ({
            ...entry,
            marksLost: Number(entry.marksLost.toFixed(4)),
        }))
        .sort((a, b) => (b.marksLost - a.marksLost) || (b.count - a.count) || a.subtopic.localeCompare(b.subtopic));

    const skippedTopics = Array.from(skippedTopicsMap.values())
        .map((entry) => ({
            ...entry,
            marksAvailable: Number(entry.marksAvailable.toFixed(4)),
        }))
        .sort((a, b) => (b.count - a.count) || (b.marksAvailable - a.marksAvailable) || a.subtopic.localeCompare(b.subtopic));

    const observations = [];
    const attempted = Number(summary.attempted || 0);
    const correct = Number(summary.correct || 0);
    const unanswered = Number(summary.unanswered || 0);
    const scorableTotal = attempted + unanswered;
    const accuracy = attempted > 0 ? (correct / attempted) * 100 : 0;
    const attemptRate = scorableTotal > 0 ? (attempted / scorableTotal) * 100 : 100;
    const improvementAreas = [];
    const negativeMarks = Number.isFinite(Number(summary.negativeMarks))
        ? Number(summary.negativeMarks)
        : Object.values(summary?.perQuestionResult || {}).reduce(
            (sum, item) => sum + ((item && item.status !== "bonus" && item.status !== "excluded" && Number(item.scoreDelta) < 0) ? Math.abs(Number(item.scoreDelta)) : 0),
            0
        );
    const negativeQuestionCount = Number.isFinite(Number(summary.negativeQuestionCount))
        ? Number(summary.negativeQuestionCount)
        : Object.values(summary?.perQuestionResult || {}).filter(
            (item) => item && item.status !== "bonus" && item.status !== "excluded" && Number(item.scoreDelta) < 0
        ).length;

    if (negativeMarks > 0 && Number.isFinite(Number(summary.score))) {
        const scoreWithoutPenalty = Number(summary.score) + negativeMarks;
        const topPenaltyTopic = weakTopics[0];
        const topicSuffix = topPenaltyTopic && topPenaltyTopic.marksLost > 0
            ? ` Most penalty came from ${isSingleSubject ? topPenaltyTopic.subtopic : topPenaltyTopic.topic}.`
            : "";
        observations.push({
            type: "caution",
            text: `Negative marking deducted ${formatMockMarks(negativeMarks)} ${Math.abs(negativeMarks) === 1 ? "mark" : "marks"} across ${negativeQuestionCount} incorrect ${negativeQuestionCount === 1 ? "MCQ" : "MCQs"} (score without penalty: ${formatMockMarks(scoreWithoutPenalty)}).${topicSuffix}`,
        });
    }

    if (unanswered > 0 && attemptRate < 60 && scorableTotal >= 3) {
        const topSkipped = skippedTopics.slice(0, 3).map((item) => `${isSingleSubject ? item.subtopic : item.topic} (${item.count})`).join(", ");
        const marksText = skippedMarks > 0 ? ` worth ${formatMockMarks(skippedMarks)} marks` : "";
        observations.push({
            type: "warning",
            text: `You skipped ${unanswered} of ${scorableTotal} questions (${Math.round(100 - attemptRate)}% unattempted)${marksText}.${topSkipped ? ` Biggest gaps: ${topSkipped}.` : ""}`,
        });
    }

    if (summary.incorrect > 4) {
        const topMistakes = weakTopics.slice(0, 2).map((item) => isSingleSubject ? item.subtopic : item.topic).join(" and ");
        observations.push({
            type: "caution",
            text: `High error count (${summary.incorrect} incorrect). Tighten accuracy${topMistakes ? ` in ${topMistakes}` : ""} before guessing (GATE deducts 1/3 for 1-mark and 2/3 for 2-mark MCQs).`,
        });
    } else if (attempted > 0 && accuracy < 60 && summary.incorrect > 0) {
        const topMistake = weakTopics[0];
        observations.push({
            type: "caution",
            text: `Low accuracy (${accuracy.toFixed(1)}%) on ${attempted} attempted questions.${topMistake ? ` Focus first on ${isSingleSubject ? topMistake.subtopic : topMistake.topic} (${topMistake.count} wrong).` : ""}`,
        });
    } else if (attempted >= 3 && accuracy >= 85) {
        observations.push({
            type: "success",
            text: attemptRate < 60
                ? `Strong accuracy (${accuracy.toFixed(1)}%) on the ${attempted} questions you attempted — your main lever now is attempting more of the paper.`
                : `Strong accuracy (${accuracy.toFixed(1)}% of ${attempted} attempted questions correct).`,
        });
    }

    if (slowList.length > 1) {
        observations.push({
            type: "warning",
            text: `Pacing: over 3 minutes spent on ${slowList.length} questions (${slowList.slice(0, 3).map(s => s.label).join(", ")}). Skip stuck questions earlier to save time.`,
        });
    }

    if (weakTopics.length > 0) {
        improvementAreas.push({
            label: "Concept review",
            detail: weakTopics.slice(0, 3).map((item) => (isSingleSubject ? item.subtopic : item.topic)).join(", "),
        });
    }

    if (incorrectList.length > 0) {
        improvementAreas.push({
            label: "Mistake drill",
            detail: incorrectList.slice(0, 5).map((item) => item.label).join(", "),
        });
    }

    if (slowList.length > 0) {
        improvementAreas.push({
            label: "Timing control",
            detail: slowList.slice(0, 5).map((item) => `${item.label} (${formatMockTimeSpent(item.timeSpentSeconds)})`).join(", "),
        });
    }

    if (Number(summary.unanswered || 0) > 0) {
        improvementAreas.push({
            label: "Attempt planning",
            detail: `${summary.unanswered} unanswered ${summary.unanswered === 1 ? "question" : "questions"} need a clearer skip-and-return rhythm.`,
        });
    }

    if (improvementAreas.length === 0 && summary.attempted > 0) {
        improvementAreas.push({
            label: "Retention",
            detail: "Repeat this paper later and compare whether accuracy stays stable under time pressure.",
        });
    }

    const ga = summary.sectionSummary?.GA;
    const cs = summary.sectionSummary?.CS;
    if (ga && cs && ga.total > 0 && cs.total > 0) {
        const gaAcc = ga.attempted > 0 ? (ga.correct / ga.attempted) : 0;
        const csAcc = cs.attempted > 0 ? (cs.correct / cs.attempted) : 0;

        const resolvedTrack = resolveCoreSectionTrack({ questions, attemptMeta });
        const activeBranchInfo = getBranchSectionInfo(resolvedTrack);
        const coreName = activeBranchInfo.status;

        if (gaAcc > csAcc + 0.25) {
            observations.push({
                type: "info",
                text: `Strong performance in General Aptitude. Dedicate more practice to core ${coreName} syllabus topics to balance your scoring potential.`
            });
        } else if (csAcc > gaAcc + 0.25) {
            observations.push({
                type: "info",
                text: `Strong performance in ${coreName}. Do not neglect General Aptitude (worth 15% of the total GATE score) during daily reviews.`
            });
        }
    }

    return {
        incorrectList,
        weakTopics,
        skippedTopics,
        observations,
        improvementAreas,
        isSingleSubject,
    };
};

const StructuredReviewSection = ({
    questions = [],
    summary = {},
    attemptMeta = null,
    onSelectQuestion = null,
}) => {
    const [showAllWeakTopics, setShowAllWeakTopics] = React.useState(false);
    const { incorrectList, weakTopics, skippedTopics, observations, isSingleSubject } = generatePerformanceAnalysis(questions, summary, attemptMeta);
    const hasPerfectAttempt = Number(summary.attempted || 0) > 0
        && Number(summary.incorrect || 0) === 0
        && Number(summary.unanswered || 0) === 0
        && incorrectList.length === 0;

    const visibleWeakTopics = showAllWeakTopics ? weakTopics : weakTopics.slice(0, 6);
    const hiddenWeakCount = Math.max(0, weakTopics.length - 6);
    const groupedWeakTopics = React.useMemo(() => {
        const groups = new Map();
        visibleWeakTopics.forEach((wt) => {
            const subj = wt.subject || "General";
            if (!groups.has(subj)) groups.set(subj, []);
            groups.get(subj).push(wt);
        });
        return Array.from(groups.entries());
    }, [visibleWeakTopics]);

    const visibleSkippedTopics = skippedTopics.slice(0, 5);
    const showSkippedTopics = Number(summary.unanswered || 0) >= 3 && visibleSkippedTopics.length > 0;

    if (hasPerfectAttempt && !observations.length) {
        return (
            <div className="mt-6 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200">
                <div className="flex items-center gap-2">
                    <FaCheckCircle className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span className="font-bold text-sm">Perfect Performance!</span>
                </div>
                <p className="mt-1 text-xs">Congratulations! You answered every question correctly on this mock test. Keep up the flawless work.</p>
            </div>
        );
    }

    return (
        <section className="mt-3 rounded-lg border border-[#d6e0ea] bg-white px-3.5 py-3 dark:border-slate-700/80 dark:bg-slate-900/60">
            <h3 className="text-xs font-bold uppercase tracking-[0.06em] text-[#1f2f40] dark:text-slate-100">
                Key Improvements
            </h3>

            {observations.length > 0 ? (
                <ul className="mt-2.5 space-y-2">
                    {observations.map((obs, i) => {
                        let iconColor = "text-sky-700 dark:text-sky-400";
                        if (obs.type === "caution") iconColor = "text-rose-700 dark:text-rose-400";
                        else if (obs.type === "warning") iconColor = "text-amber-700 dark:text-amber-300";
                        else if (obs.type === "success") iconColor = "text-emerald-700 dark:text-emerald-400";

                        return (
                            <li key={i} className="flex items-start gap-2 text-xs leading-relaxed text-[#334155] text-pretty dark:text-slate-300">
                                <FaExclamationTriangle className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${iconColor}`} aria-hidden="true" />
                                <span className="min-w-0 break-words">{obs.text}</span>
                            </li>
                        );
                    })}
                </ul>
            ) : null}

            {groupedWeakTopics.length > 0 ? (
                <div className={`${observations.length > 0 ? "mt-3 border-t border-[#e6edf5] pt-3 dark:border-slate-800" : "mt-2.5"}`}>
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.05em] text-[#61758a] dark:text-slate-400">
                            <FaBook className="shrink-0 text-[#125B9A] dark:text-sky-400" aria-hidden="true" />
                            <span>Weak Topics</span>
                        </span>
                        {hiddenWeakCount > 0 ? (
                            <button
                                type="button"
                                data-testid="weak-topics-toggle"
                                aria-expanded={showAllWeakTopics}
                                onClick={() => setShowAllWeakTopics((prev) => !prev)}
                                className="text-xs font-semibold text-[#125B9A] hover:underline dark:text-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#125B9A] dark:focus-visible:ring-sky-500 rounded"
                            >
                                {showAllWeakTopics ? "Show top 6" : `Show all (${weakTopics.length})`}
                            </button>
                        ) : null}
                    </div>
                    <div className="space-y-2">
                        {groupedWeakTopics.map(([subjectName, items]) => (
                            <div key={subjectName} className="flex flex-wrap items-center gap-1.5">
                                <span className="mr-1 text-xs font-bold text-[#1f2f40] dark:text-slate-100">{subjectName}:</span>
                                {items.map((wt) => (
                                    <button
                                        key={wt.topic}
                                        type="button"
                                        data-testid="weak-topic-chip"
                                        onClick={() => onSelectQuestion?.({
                                            questionUid: wt.questionUids?.[0],
                                            status: "incorrect",
                                            label: wt.labels?.[0],
                                        })}
                                        className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-md border border-rose-200 bg-rose-50/70 px-2 py-0.5 text-xs font-medium text-rose-900 transition-colors hover:bg-rose-100 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200 dark:hover:bg-rose-900/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#125B9A] dark:focus-visible:ring-sky-500"
                                    >
                                        <span className="min-w-0 break-words">{wt.subtopic}</span>
                                        <span className="shrink-0 text-[11px] font-semibold text-rose-700 dark:text-rose-300 tabular-nums">
                                            ({wt.count}{wt.marksLost > 0 ? `, ${formatMockNegativeMarks(wt.marksLost)}` : ""})
                                        </span>
                                    </button>
                                ))}
                            </div>
                        ))}
                    </div>
                </div>
            ) : null}

            {showSkippedTopics ? (
                <div className="mt-3 border-t border-[#e6edf5] pt-3 dark:border-slate-800">
                    <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.05em] text-[#61758a] dark:text-slate-400">
                        <span>Most Skipped Topics</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                        {visibleSkippedTopics.map((st) => (
                            <button
                                key={st.topic}
                                type="button"
                                data-testid="skipped-topic-chip"
                                onClick={() => onSelectQuestion?.({
                                    questionUid: st.questionUids?.[0],
                                    status: "unanswered",
                                    label: st.labels?.[0],
                                })}
                                className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-md border border-dashed border-amber-300 bg-amber-50/60 px-2 py-0.5 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100/70 dark:border-amber-700/70 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-900/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#125B9A] dark:focus-visible:ring-sky-500"
                            >
                                <span className="min-w-0 break-words">{isSingleSubject ? st.subtopic : st.topic}</span>
                                <span className="shrink-0 text-[11px] font-semibold text-amber-800 dark:text-amber-300 tabular-nums">
                                    ({st.count} skipped)
                                </span>
                            </button>
                        ))}
                    </div>
                </div>
            ) : null}

            {observations.length === 0 && groupedWeakTopics.length === 0 && !showSkippedTopics ? (
                <p className="mt-2 text-xs text-[#61758a] dark:text-slate-400">No weak topics or pacing issues flagged in this attempt.</p>
            ) : null}
        </section>
    );
};

const MockTestResults = ({ onExit, onReview, onPracticeMistakes, onOpenHistory }) => {
    const { questions, resultSummary, attemptMeta } = useMockTest();

    const resolvedTrack = resolveCoreSectionTrack({ questions, attemptMeta });
    const activeBranchInfo = getBranchSectionInfo(resolvedTrack);
    const coreSectionTitle = activeBranchInfo.paletteTitle || activeBranchInfo.full;

    const summary = resultSummary || {
        attempted: 0,
        correct: 0,
        incorrect: 0,
        unanswered: questions.length,
        bonus: 0,
        excluded: 0,
        score: 0,
        maxScore: 0,
        positiveMarks: 0,
        bonusMarks: 0,
        negativeMarks: 0,
        negativeQuestionCount: 0,
        accuracy: null,
        attemptRate: questions.length > 0 ? 0 : null,
        scorePercentage: null,
        typeBreakdown: [],
        timeAnalysis: {
            totalSeconds: 0,
            averageSeconds: 0,
            slowQuestionCount: 0,
            slowThresholdSeconds: 180,
        },
        sectionSummary: {
            GA: { total: 0, attempted: 0, correct: 0, incorrect: 0, unanswered: 0, bonus: 0, excluded: 0, score: 0, maxScore: 0, positiveMarks: 0, bonusMarks: 0, negativeMarks: 0, negativeQuestionCount: 0, accuracy: null, attemptRate: null, scorePercentage: null },
            CS: { total: 0, attempted: 0, correct: 0, incorrect: 0, unanswered: 0, bonus: 0, excluded: 0, score: 0, maxScore: 0, positiveMarks: 0, bonusMarks: 0, negativeMarks: 0, negativeQuestionCount: 0, accuracy: null, attemptRate: null, scorePercentage: null },
        },
        perQuestionResult: {},
    };

    const derivedOverallMetrics = React.useMemo(() => {
        const resultValues = Object.values(summary?.perQuestionResult || {}).filter(Boolean);
        const computed = resultValues.length > 0 ? computeMockMetricsFromResults(resultValues) : null;
        const attempted = Number(summary.attempted || 0);
        const correct = Number(summary.correct || 0);
        const unanswered = Number(summary.unanswered || 0);
        const score = Number(summary.score || 0);
        const maxScore = Number(summary.maxScore || 0);

        return {
            positiveMarks: summary.positiveMarks !== undefined ? Number(summary.positiveMarks) : (computed?.positiveMarks ?? 0),
            bonusMarks: summary.bonusMarks !== undefined ? Number(summary.bonusMarks) : (computed?.bonusMarks ?? 0),
            negativeMarks: summary.negativeMarks !== undefined ? Number(summary.negativeMarks) : (computed?.negativeMarks ?? 0),
            negativeQuestionCount: summary.negativeQuestionCount !== undefined ? Number(summary.negativeQuestionCount) : (computed?.negativeQuestionCount ?? 0),
            accuracy: summary.accuracy !== undefined
                ? summary.accuracy
                : (attempted > 0 ? Number(((correct / attempted) * 100).toFixed(1)) : null),
            attemptRate: summary.attemptRate !== undefined
                ? summary.attemptRate
                : ((attempted + unanswered) > 0 ? Number(((attempted / (attempted + unanswered)) * 100).toFixed(1)) : null),
            scorePercentage: summary.scorePercentage !== undefined
                ? summary.scorePercentage
                : (maxScore > 0 ? Number(((score / maxScore) * 100).toFixed(1)) : null),
        };
    }, [summary]);

    const typeBreakdown = React.useMemo(() => {
        if (Array.isArray(summary.typeBreakdown) && summary.typeBreakdown.length > 0) {
            return summary.typeBreakdown;
        }
        return buildMockTypeBreakdown(Object.values(summary?.perQuestionResult || {}));
    }, [summary]);

    const missedQuestions = React.useMemo(() => {
        const list = [];
        (questions || []).forEach((q) => {
            const uid = q?.question_uid;
            const res = summary?.perQuestionResult?.[uid];
            if (res && (res.status === "incorrect" || res.status === "unanswered")) {
                list.push(uid);
            }
        });
        return list;
    }, [questions, summary?.perQuestionResult]);

    const outcomeItems = React.useMemo(() => (
        (questions || []).map((question, index) => {
            const uid = String(question?.question_uid || "").trim();
            const result = summary?.perQuestionResult?.[uid] || {};
            const answerRecord = result.answerRecord
                || (question ? AnswerService.getAnswerForQuestion(question) : null);
            const status = result.status
                || (result.excluded ? "excluded" : result.correct ? "correct" : result.answered ? "incorrect" : "unanswered");
            return {
                questionUid: uid,
                label: formatQuestionLabel(result, index),
                type: result.type || answerRecord?.type || question?.type || "MCQ",
                status,
                scoreDelta: result.scoreDelta ?? 0,
                timeSpentSeconds: result.timeSpentSeconds ?? 0,
                userResponse: result.response,
                answerRecord,
                question,
                title: question?.title || "",
                subjectLabel: question?.subjectLabel || question?.subject || "",
                subtopicLabel: question?.subtopics?.[0]?.label || "",
            };
        })
    ), [questions, summary?.perQuestionResult]);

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

    return (
        <div className="mocktest-root flex min-h-[100dvh] w-full flex-col items-center bg-gray-50 px-3 py-4 text-gray-800 sm:px-4 sm:py-6">
            <div className="w-full max-w-5xl rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
                <h2 className="mb-1 text-center text-2xl font-bold text-[#125B9A] text-balance">Exam Submitted Successfully</h2>
                <p className="mb-5 border-b pb-4 text-center text-sm text-gray-500 text-pretty">
                    Your responses have been evaluated. Review your answers and solutions directly below or switch to exam review mode.
                </p>

                <div className="mb-2.5 grid grid-cols-2 gap-2.5 md:grid-cols-4">
                    <ResultCard
                        label="Net Score"
                        value={`${formatMockMarks(summary.score)} / ${formatMockMarks(summary.maxScore)}`}
                        sublabel={derivedOverallMetrics.scorePercentage !== null ? formatMockPercent(derivedOverallMetrics.scorePercentage) : undefined}
                        accentClass="border-blue-100 bg-blue-50 text-blue-800"
                    />
                    <ResultCard
                        label="Accuracy"
                        value={formatMockPercent(derivedOverallMetrics.accuracy)}
                        sublabel={summary.attempted > 0 ? `${summary.correct} / ${summary.attempted} correct` : "No attempts"}
                        accentClass="border-sky-100 bg-sky-50 text-sky-800"
                    />
                    <ResultCard
                        label="Marks Earned"
                        value={`+${formatMockMarks(derivedOverallMetrics.positiveMarks)}`}
                        sublabel={derivedOverallMetrics.bonusMarks > 0 ? `+${formatMockMarks(derivedOverallMetrics.bonusMarks)} bonus` : "From correct answers"}
                        accentClass="border-emerald-100 bg-emerald-50 text-emerald-800"
                    />
                    <ResultCard
                        label="Negative Marks"
                        value={formatMockNegativeMarks(derivedOverallMetrics.negativeMarks)}
                        sublabel={derivedOverallMetrics.negativeQuestionCount > 0 ? `from ${derivedOverallMetrics.negativeQuestionCount} wrong ${derivedOverallMetrics.negativeQuestionCount === 1 ? "MCQ" : "MCQs"}` : "No penalty"}
                        accentClass={derivedOverallMetrics.negativeMarks > 0 ? "border-rose-200 bg-rose-50 text-rose-800" : "border-slate-200 bg-slate-50 text-slate-700"}
                    />
                </div>

                <div className={`mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3 ${Number(summary.excluded || 0) > 0 ? "md:grid-cols-6" : "md:grid-cols-5"}`}>
                    <ResultCard
                        compact
                        label="Attempted"
                        value={summary.attempted}
                        sublabel={derivedOverallMetrics.attemptRate !== null ? `${formatMockPercent(derivedOverallMetrics.attemptRate)} rate` : undefined}
                        accentClass="border-slate-200 bg-slate-50 text-slate-700"
                    />
                    <ResultCard
                        compact
                        label="Correct"
                        value={summary.correct}
                        accentClass="border-green-100 bg-green-50 text-green-700"
                    />
                    <ResultCard
                        compact
                        label="Incorrect"
                        value={summary.incorrect}
                        accentClass="border-red-100 bg-red-50 text-red-700"
                    />
                    <ResultCard
                        compact
                        label="Unanswered"
                        value={summary.unanswered}
                        accentClass="border-amber-100 bg-amber-50 text-amber-700"
                    />
                    <ResultCard
                        compact
                        label="Bonus"
                        value={summary.bonus || 0}
                        accentClass="border-emerald-100 bg-emerald-50 text-emerald-700"
                    />
                    {Number(summary.excluded || 0) > 0 ? (
                        <ResultCard
                            compact
                            label="Excluded"
                            value={summary.excluded}
                            accentClass="border-slate-200 bg-slate-100 text-slate-700"
                        />
                    ) : null}
                </div>

                {((summary.sectionSummary.GA?.total || 0) > 0 || (summary.sectionSummary.CS?.total || 0) > 0) ? (
                    <div className={`grid gap-3 ${((summary.sectionSummary.GA?.total || 0) > 0 && (summary.sectionSummary.CS?.total || 0) > 0) ? "lg:grid-cols-2" : ""}`}>
                        {(summary.sectionSummary.GA?.total || 0) > 0 ? (
                            <SectionSummaryCard title="General Aptitude" summary={summary.sectionSummary.GA} />
                        ) : null}
                        {(summary.sectionSummary.CS?.total || 0) > 0 ? (
                            <SectionSummaryCard title={coreSectionTitle} summary={summary.sectionSummary.CS} />
                        ) : null}
                    </div>
                ) : null}

                <QuestionTypeBreakdownCard breakdown={typeBreakdown} />

                <TopicPerformanceMap
                    questions={questions}
                    perQuestionResult={summary.perQuestionResult}
                    onSelectQuestion={handleSelectQuestion}
                    onPracticeMissed={typeof onPracticeMistakes === "function" ? onPracticeMistakes : null}
                />

                <TimeDistributionSummary
                    questions={questions}
                    summary={summary}
                    onSelectQuestion={handleSelectQuestion}
                />

                <MockOutcomeBreakdown items={outcomeItems} focusedTarget={focusedOutcomeTarget} />

                <p
                    data-testid="mock-solved-reassurance"
                    className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-center text-xs text-slate-600 text-pretty"
                >
                    Saved to <span className="font-semibold text-[#125B9A]">Mock History</span> — revisit full question-by-question analysis anytime from Home or Insights. Only <span className="font-semibold text-emerald-700">Correct</span> answers count toward your Solved count; incorrect and unanswered items remain <span className="font-semibold text-slate-800">Unsolved</span>.
                </p>

                <div className="mt-4 flex flex-wrap justify-center gap-3">
                    <button
                        type="button"
                        onClick={onReview}
                        className="rounded-lg border border-[#0f4f87] bg-[#125B9A] px-8 py-3 font-bold text-white shadow-md transition-all hover:bg-[#0e497d]"
                    >
                        Review Questions
                    </button>
                    {missedQuestions.length > 0 && typeof onPracticeMistakes === "function" && (
                        <button
                            type="button"
                            onClick={() => onPracticeMistakes(missedQuestions)}
                            className="rounded-lg border border-[#d97706] bg-[#f59e0b] px-8 py-3 font-bold text-white shadow-md transition-all hover:bg-[#d97706]"
                        >
                            Practice Missed ({missedQuestions.length})
                        </button>
                    )}
                    {typeof onOpenHistory === "function" && (
                        <button
                            type="button"
                            data-testid="mock-results-history-btn"
                            onClick={onOpenHistory}
                            className="rounded-lg border border-sky-200 bg-sky-50 px-6 py-3 font-bold text-[#125B9A] shadow-sm transition-all hover:bg-sky-100"
                        >
                            View in Mock History
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={onExit}
                        className="rounded-lg border border-[#aebccc] bg-white px-8 py-3 font-bold text-[#27425d] shadow-sm transition-all hover:bg-[#f0f5f9]"
                    >
                        Return to Dashboard
                    </button>
                </div>
            </div>
        </div>
    );
};

export {
    formatQuestionLabel,
    generatePerformanceAnalysis,
    QuestionTypeBreakdownCard,
    SectionSummaryCard,
    StructuredReviewSection,
    TimeDistributionSummary,
};
export default MockTestResults;
