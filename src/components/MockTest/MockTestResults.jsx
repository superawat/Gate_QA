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
import MockOutcomeBreakdown from "./MockOutcomeBreakdown";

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
        <div className="rounded-lg border border-[#d6e0ea] bg-[#f8fbff] p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="text-xs font-bold uppercase tracking-[0.05em] text-[#1f2f40]">{title}</div>
                <div className="text-xs font-bold text-[#125B9A] tabular-nums">
                    {formatMockMarks(summary.score)} / {formatMockMarks(summary.maxScore)}
                    {scorePct !== null ? (
                        <span className="ml-1.5 text-[11px] font-semibold text-[#61758a]">
                            ({formatMockPercent(scorePct)})
                        </span>
                    ) : null}
                </div>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-x-3 gap-y-1.5 text-xs text-[#41576c] tabular-nums">
                <div>Total: <span className="font-semibold text-[#1f2f40]">{summary.total || 0}</span></div>
                <div>Attempted: <span className="font-semibold text-[#1f2f40]">{summary.attempted || 0}</span></div>
                <div>Correct: <span className="font-semibold text-emerald-700">{summary.correct || 0}</span></div>
                <div>Incorrect: <span className="font-semibold text-rose-700">{summary.incorrect || 0}</span></div>
                <div>Unanswered: <span className="font-semibold text-amber-700">{summary.unanswered || 0}</span></div>
                <div>Bonus: <span className="font-semibold text-[#1f2f40]">{summary.bonus || 0}</span></div>
                <div>Accuracy: <span className="font-semibold text-[#1f2f40]">{formatMockPercent(accuracy)}</span></div>
                <div>
                    Earned: <span className="font-semibold text-emerald-700">+{formatMockMarks(positiveMarks)}</span>
                    {hasBonusMarks ? (
                        <span className="ml-1 text-[11px] font-medium text-sky-700">(+{formatMockMarks(bonusMarks)} bonus)</span>
                    ) : null}
                </div>
                <div>
                    Negative: <span className={`font-semibold ${negativeMarks > 0 ? "text-rose-700" : "text-[#41576c]"}`}>{formatMockNegativeMarks(negativeMarks)}</span>
                </div>
            </div>
        </div>
    );
};

const QuestionTypeBreakdownCard = ({ breakdown = [] }) => {
    if (!Array.isArray(breakdown) || breakdown.length === 0) {
        return null;
    }

    return (
        <div
            data-testid="mock-type-breakdown"
            className="mt-3 rounded-lg border border-[#d6e0ea] bg-[#f8fbff] p-3"
        >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="text-xs font-bold uppercase tracking-[0.05em] text-[#1f2f40]">
                    Performance by Question Type
                </div>
                <div className="text-[11px] font-medium text-[#61758a]">
                    Only MCQ carries negative marking in GATE
                </div>
            </div>
            <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[440px] border-collapse text-left text-xs tabular-nums">
                    <thead>
                        <tr className="border-b border-[#dbe5ef] text-[10px] font-bold uppercase tracking-[0.05em] text-[#61758a]">
                            <th className="py-1.5 pr-3">Type</th>
                            <th className="px-2 py-1.5 text-right">Attempted</th>
                            <th className="px-2 py-1.5 text-right">Correct</th>
                            <th className="px-2 py-1.5 text-right">Incorrect</th>
                            <th className="px-2 py-1.5 text-right">Negative</th>
                            <th className="pl-2 py-1.5 text-right">Accuracy</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e6edf5] bg-white">
                        {breakdown.map((row) => (
                            <tr key={row.type} data-testid={`type-breakdown-row-${row.type}`}>
                                <td className="py-1.5 pl-2 pr-3 font-bold text-[#1f2f40]">{row.type}</td>
                                <td className="px-2 py-1.5 text-right font-semibold text-[#41576c]">
                                    {row.attempted}
                                    <span className="ml-1 text-[11px] font-normal text-[#61758a]">/ {row.total}</span>
                                </td>
                                <td className="px-2 py-1.5 text-right font-semibold text-emerald-700">{row.correct}</td>
                                <td className="px-2 py-1.5 text-right font-semibold text-rose-700">{row.incorrect}</td>
                                <td className={`px-2 py-1.5 text-right font-semibold ${row.negativeMarks > 0 ? "text-rose-700" : "text-[#61758a]"}`}>
                                    {formatMockNegativeMarks(row.negativeMarks)}
                                </td>
                                <td className="pl-2 pr-2 py-1.5 text-right font-bold text-[#1f2f40]">
                                    {formatMockPercent(row.accuracy)}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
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

const TimeDistributionSummary = ({ questions = [], summary }) => {
    const rows = questions
        .map((question, index) => {
            const result = summary?.perQuestionResult?.[question?.question_uid];
            if (!result) return null;
            return {
                key: question.question_uid || `${index}`,
                label: formatQuestionLabel(result, index),
                timeSpentSeconds: Number(result.timeSpentSeconds || 0),
                timeExceededThreshold: Boolean(result.timeExceededThreshold),
            };
        })
        .filter(Boolean);

    const hasTimingData = rows.some((row) => row.timeSpentSeconds > 0)
        || Number(summary?.timeAnalysis?.totalSeconds || 0) > 0;
    if (!rows.length || !hasTimingData) {
        return null;
    }

    const maxSeconds = Math.max(1, ...rows.map((row) => row.timeSpentSeconds));
    const slowCount = Number(summary?.timeAnalysis?.slowQuestionCount || 0);
    const averageSeconds = Number(summary?.timeAnalysis?.averageSeconds || 0);

    return (
        <div className="mt-4 rounded-lg border border-[#d6e0ea] bg-[#f8fbff] p-3">
            <div className="flex items-center justify-between gap-3">
                <div>
                    <div className="text-xs font-bold uppercase tracking-wide text-[#1f2f40]">Per-question time</div>
                    <div className="mt-0.5 text-[11px] font-semibold text-[#61758a]">
                        Avg {formatMockTimeSpent(averageSeconds)} | {slowCount} over 3 min
                    </div>
                </div>
                <div className="rounded-full border border-[#f3c26f] bg-[#fff7e6] px-2.5 py-1 text-[11px] font-bold text-[#8a4b00]">
                    {formatMockTimeSpent(summary?.timeAnalysis?.totalSeconds)}
                </div>
            </div>

            <div className="mt-3 grid max-h-40 gap-1.5 overflow-y-auto pr-1">
                {rows.map((row) => {
                    const width = `${Math.max(4, Math.round((row.timeSpentSeconds / maxSeconds) * 100))}%`;
                    return (
                        <div
                            key={row.key}
                            className={`grid grid-cols-[4rem_minmax(0,1fr)_4.25rem] items-center gap-2 rounded border px-2 py-1.5 text-xs ${
                                row.timeExceededThreshold
                                    ? "border-[#efb84f] bg-[#fff8e6] text-[#6f4100]"
                                    : "border-[#dbe5ef] bg-white text-[#41576c]"
                            }`}
                        >
                            <span className="truncate font-bold">{row.label}</span>
                            <div className="h-1.5 overflow-hidden rounded-full bg-[#dce5ef]">
                                <div
                                    className={`h-full rounded-full ${row.timeExceededThreshold ? "bg-[#f0a51b]" : "bg-[#1a8bc5]"}`}
                                    style={{ width }}
                                />
                            </div>
                            <span className="text-right font-bold tabular-nums">
                                {formatMockTimeSpent(row.timeSpentSeconds)}
                            </span>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

/* ── Performance Analysis Generator ────────────────────────────────────────── */

const generatePerformanceAnalysis = (questions = [], summary = {}, attemptMeta = null) => {
    const incorrectList = [];
    const slowList = [];
    const weakTopicsMap = new Map();

    questions.forEach((q, idx) => {
        const uid = q.question_uid;
        const result = summary?.perQuestionResult?.[uid];
        if (!result) return;

        const label = formatQuestionLabel(result, idx);
        const subtopicLabel = q.subtopics?.[0]?.label || "General Concept";

        if (result.timeExceededThreshold || result.timeSpentSeconds > 180) {
            slowList.push({ label, timeSpentSeconds: result.timeSpentSeconds });
        }

        if (!result.correct && result.answered && result.status !== "excluded" && !result.excluded) {
            incorrectList.push({ label, uid, subtopic: subtopicLabel, subject: q.subjectLabel });
            const topicKey = `${q.subjectLabel} - ${subtopicLabel}`;
            weakTopicsMap.set(topicKey, (weakTopicsMap.get(topicKey) || 0) + 1);
        }
    });

    const weakTopics = Array.from(weakTopicsMap.entries())
        .map(([topic, count]) => ({ topic, count }))
        .sort((a, b) => b.count - a.count);

    const observations = [];
    const accuracy = summary.attempted > 0 ? (summary.correct / summary.attempted) * 100 : 0;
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
        observations.push({
            type: "caution",
            text: `Negative marking deducted ${formatMockMarks(negativeMarks)} ${Math.abs(negativeMarks) === 1 ? "mark" : "marks"} across ${negativeQuestionCount} incorrect ${negativeQuestionCount === 1 ? "MCQ" : "MCQs"} (score without penalty: ${formatMockMarks(scoreWithoutPenalty)}).`,
        });
    }

    if (summary.incorrect > 4) {
        observations.push({
            type: "caution",
            text: `High error count (${summary.incorrect} incorrect answers). Focus on reducing guessing to preserve marks (GATE deducts 1/3 for 1-mark and 2/3 for 2-mark MCQs).`
        });
    } else if (summary.attempted > 0 && accuracy >= 85) {
        observations.push({
            type: "success",
            text: `Excellent accuracy! (${accuracy.toFixed(1)}% of attempted questions correct). You demonstrate strong subject mastery.`
        });
    } else if (summary.attempted > 0 && accuracy >= 60) {
        observations.push({
            type: "info",
            text: `Moderate accuracy (${accuracy.toFixed(1)}%). Review fundamental concepts in your weak areas to clear cutoffs consistently.`
        });
    }

    if (slowList.length > 1) {
        observations.push({
            type: "warning",
            text: `Time management check: You spent over 3 minutes on ${slowList.length} questions (e.g. ${slowList.slice(0, 3).map(s => s.label).join(", ")}). Practice dynamic skipping to preserve exam buffer.`
        });
    }

    if (weakTopics.length > 0) {
        improvementAreas.push({
            label: "Concept review",
            detail: weakTopics.slice(0, 3).map((item) => item.topic).join(", "),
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
        observations,
        improvementAreas
    };
};

const StructuredReviewSection = ({ questions = [], summary = {}, attemptMeta = null }) => {
    const { incorrectList, weakTopics, observations, improvementAreas } = generatePerformanceAnalysis(questions, summary, attemptMeta);
    const hasPerfectAttempt = Number(summary.attempted || 0) > 0
        && Number(summary.incorrect || 0) === 0
        && Number(summary.unanswered || 0) === 0
        && incorrectList.length === 0;

    if (hasPerfectAttempt && !observations.length) {
        return (
            <div className="mt-6 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-emerald-800">
                <div className="flex items-center gap-2">
                    <FaCheckCircle className="h-5 w-5 shrink-0 text-emerald-600" />
                    <span className="font-bold text-sm">Perfect Performance!</span>
                </div>
                <p className="mt-1 text-xs">Congratulations! You answered every question correctly on this mock test. Keep up the flawless work.</p>
            </div>
        );
    }

    return (
        <div className="mt-4 border-t border-gray-100 pt-4">
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#1f2f40] mb-3">Structured Performance Diagnostic</h3>

            <div className="grid gap-3 md:grid-cols-2">
                {/* Left Column: Weak Topics & Mistakes */}
                <div className="space-y-4">
                    <div className="rounded-lg border border-[#d6e0ea] bg-white p-3">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-[#61758a] mb-2 flex items-center gap-1.5">
                            <FaBook className="text-[#125B9A]" />
                            Mistakes & Weak Topics
                        </h4>
                        {weakTopics.length > 0 ? (
                            <div className="flex flex-wrap gap-2">
                                {weakTopics.slice(0, 6).map((wt, i) => (
                                    <div
                                        key={i}
                                        className="inline-flex items-center gap-1.5 rounded-full border border-rose-100 bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-800"
                                    >
                                        <span className="truncate max-w-[150px]">{wt.topic}</span>
                                        <span className="rounded-full bg-rose-200 px-1.5 py-0.5 text-[10px] text-rose-900 font-extrabold">
                                            {wt.count} {wt.count === 1 ? "mistake" : "mistakes"}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <p className="text-xs text-gray-500">No weak topics found. Good subject consistency!</p>
                        )}
                    </div>

                    <div className="rounded-lg border border-[#d6e0ea] bg-white p-3">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-[#61758a] mb-2">
                            Incorrect Questions Summary
                        </h4>
                        {incorrectList.length > 0 ? (
                            <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                                {incorrectList.map((iq, i) => (
                                    <div key={i} className="flex items-center justify-between gap-3 rounded border border-gray-100 bg-gray-50 px-2.5 py-2 text-xs text-[#41576c]">
                                        <span className="font-bold text-[#125B9A]">{iq.label}</span>
                                        <span className="truncate text-gray-500 font-semibold max-w-[180px]">{iq.subtopic}</span>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <p className="text-xs text-gray-500">No incorrect questions to review.</p>
                        )}
                    </div>
                </div>

                {/* Right Column: Performance Observations & Improvements */}
                <div className="rounded-lg border border-[#d6e0ea] bg-white p-3 flex flex-col justify-between">
                    <div>
                        <h4 className="text-xs font-bold uppercase tracking-wider text-[#61758a] mb-2">
                            Performance Observations
                        </h4>
                        {observations.length > 0 ? (
                            <div className="space-y-3">
                                {observations.map((obs, i) => {
                                    let bg = "bg-blue-50 border-blue-100 text-blue-800";
                                    let iconColor = "text-blue-600";
                                    if (obs.type === "caution") {
                                        bg = "bg-rose-50 border-rose-100 text-rose-800";
                                        iconColor = "text-rose-600";
                                    } else if (obs.type === "warning") {
                                        bg = "bg-amber-50 border-amber-100 text-amber-800";
                                        iconColor = "text-amber-600";
                                    } else if (obs.type === "success") {
                                        bg = "bg-emerald-50 border-emerald-100 text-emerald-800";
                                        iconColor = "text-emerald-600";
                                    }

                                    return (
                                        <div key={i} className={`flex items-start gap-2.5 rounded-lg border p-3 text-xs leading-5 ${bg}`}>
                                            <FaExclamationTriangle className={`h-4 w-4 shrink-0 mt-0.5 ${iconColor}`} />
                                            <span>{obs.text}</span>
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <p className="text-xs text-gray-500">No specific observations. Review incorrect items to start improvement drills.</p>
                        )}
                    </div>

                    <div className="mt-3 rounded-lg border border-[#d6e0ea] bg-[#f8fbff] p-2.5">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-[#61758a] mb-2">
                            Areas Requiring Improvement
                        </h4>
                        <div className="space-y-2">
                            {improvementAreas.map((area) => (
                                <div key={area.label} className="rounded border border-[#e1e8f0] bg-white px-3 py-2">
                                    <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#125B9A]">{area.label}</div>
                                    <div className="mt-1 text-xs leading-5 text-[#41576c]">{area.detail}</div>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="mt-3 border-t border-gray-100 pt-2.5 text-center text-xs font-bold text-[#125B9A]">
                        Use Review Questions to inspect answer keys and score changes question by question.
                    </div>
                </div>
            </div>
        </div>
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

    return (
        <div className="mocktest-root flex min-h-[100dvh] w-full flex-col items-center bg-gray-50 px-4 py-6 text-gray-800">
            <div className="w-full max-w-5xl rounded-xl border border-gray-200 bg-white p-5 shadow-lg">
                <h2 className="mb-1 text-center text-2xl font-bold text-[#125B9A]">Exam Submitted Successfully</h2>
                <p className="mb-5 border-b pb-4 text-center text-sm text-gray-500">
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

                <div className={`mb-5 grid grid-cols-3 gap-2 ${Number(summary.excluded || 0) > 0 ? "md:grid-cols-6" : "md:grid-cols-5"}`}>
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

                <div className="grid gap-3 md:grid-cols-2">
                    <SectionSummaryCard title="General Aptitude" summary={summary.sectionSummary.GA} />
                    <SectionSummaryCard title={coreSectionTitle} summary={summary.sectionSummary.CS} />
                </div>

                <QuestionTypeBreakdownCard breakdown={typeBreakdown} />

                <TimeDistributionSummary questions={questions} summary={summary} />

                <MockOutcomeBreakdown items={outcomeItems} />

                <StructuredReviewSection questions={questions} summary={summary} attemptMeta={attemptMeta} />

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
