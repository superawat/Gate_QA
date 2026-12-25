import React, { useMemo, useState } from "react";
import { FiChevronDown } from "react-icons/fi";
import {
  buildMockTopicBreakdown,
  formatMockMarks,
  formatMockNegativeMarks,
  formatMockPercent,
} from "../../utils/mockTest";

const STATUS_BADGE_META = {
  strong: {
    label: "Strong",
    className: "text-emerald-700 dark:text-emerald-400",
  },
  on_track: {
    label: "On track",
    className: "text-sky-700 dark:text-sky-400",
  },
  low_attempt: {
    label: "Attempt more",
    className: "text-amber-800 dark:text-amber-300",
  },
  needs_review: {
    label: "Needs review",
    className: "text-rose-700 dark:text-rose-400",
  },
  unattempted: {
    label: "Skipped",
    className: "text-amber-800 dark:text-amber-300",
  },
  bonus_only: {
    label: "Bonus",
    className: "text-sky-700 dark:text-sky-400",
  },
  excluded: {
    label: "Excluded",
    className: "text-slate-600 dark:text-slate-400",
  },
};

const PILL_STATUS_STYLES = {
  correct: {
    label: "Correct",
    className: "border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-200 dark:hover:bg-emerald-900/60",
    swatchClass: "border-emerald-300 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950/60",
  },
  incorrect: {
    label: "Incorrect",
    className: "border-rose-200 bg-rose-50 text-rose-900 hover:bg-rose-100 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200 dark:hover:bg-rose-900/60",
    swatchClass: "border-rose-300 bg-rose-50 dark:border-rose-700 dark:bg-rose-950/60",
  },
  unanswered: {
    label: "Skipped",
    className: "border-dashed border-amber-300 bg-amber-50/60 text-amber-900 hover:bg-amber-50 dark:border-amber-700/70 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-900/50",
    swatchClass: "border-dashed border-amber-400 bg-amber-50/60 dark:border-amber-600 dark:bg-amber-950/50",
  },
  bonus: {
    label: "Bonus",
    className: "border-sky-200 bg-sky-50 text-sky-900 hover:bg-sky-100 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-sky-200 dark:hover:bg-sky-900/60",
    swatchClass: "border-sky-300 bg-sky-50 dark:border-sky-700 dark:bg-sky-950/60",
  },
  excluded: {
    label: "Excluded",
    className: "border-dashed border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-800",
    swatchClass: "border-dashed border-slate-400 bg-slate-50 dark:border-slate-600 dark:bg-slate-800/60",
  },
};

const formatPillDelta = (scoreDelta = 0) => {
  const num = Number(scoreDelta);
  if (!Number.isFinite(num) || num === 0) return "0 marks";
  return `${num > 0 ? "+" : ""}${formatMockMarks(num)} marks`;
};

const SegmentedBar = ({ correct = 0, incorrect = 0, unanswered = 0, bonus = 0, total = 0 }) => {
  const safeTotal = Math.max(1, correct + incorrect + unanswered + bonus || total || 1);
  const seg = (count) => `${Math.max(0, (count / safeTotal) * 100)}%`;

  return (
    <div
      aria-hidden="true"
      className="flex h-1.5 w-full max-w-[11rem] overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800"
    >
      {correct > 0 ? (
        <span className="h-full bg-emerald-500" style={{ width: seg(correct) }} />
      ) : null}
      {incorrect > 0 ? (
        <span className="h-full bg-rose-500" style={{ width: seg(incorrect) }} />
      ) : null}
      {unanswered > 0 ? (
        <span className="h-full bg-amber-300" style={{ width: seg(unanswered) }} />
      ) : null}
      {bonus > 0 ? (
        <span className="h-full bg-sky-500" style={{ width: seg(bonus) }} />
      ) : null}
    </div>
  );
};

const StatusText = ({ status, isTopFocus = false }) => {
  const meta = STATUS_BADGE_META[status] || STATUS_BADGE_META.on_track;
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
      <span className={meta.className}>{meta.label}</span>
      {isTopFocus ? (
        <span className="text-[#125B9A] dark:text-sky-400">· Top focus</span>
      ) : null}
    </span>
  );
};

const isAptitudeOffsetLabel = (label = "") => {
  const match = String(label || "").match(/^([A-Z]+)-(\d+)$/);
  return Boolean(match && Number(match[2]) >= 100000);
};

const TopicPerformanceMap = ({
  questions = [],
  perQuestionResult = {},
  onSelectQuestion = null,
  onPracticeMissed = null,
}) => {
  const [sortBy, setSortBy] = useState("priority");
  const [expandedSubjects, setExpandedSubjects] = useState(() => new Set());
  const [statusFilters, setStatusFilters] = useState(() => new Set());

  const breakdown = useMemo(
    () => buildMockTopicBreakdown({ questions, perQuestionResult, sortBy }),
    [questions, perQuestionResult, sortBy]
  );

  const toggleStatusFilter = (statusKey) => {
    setStatusFilters((current) => {
      const next = new Set(current);
      if (next.has(statusKey)) {
        next.delete(statusKey);
      } else {
        next.add(statusKey);
      }
      return next;
    });
  };

  const hasActiveFilter = statusFilters.size > 0;

  // Build compact sequential display labels only for aptitude offset labels (e.g. GA-103747 -> Q1).
  const displayLabelByUid = useMemo(() => {
    const allPills = breakdown.subjects.flatMap((s) => s.subtopics.flatMap((st) => st.questions));
    const sorted = [...allPills].sort((a, b) => (a.orderKey - b.orderKey) || a.label.localeCompare(b.label));
    const map = new Map();
    sorted.forEach((pill, idx) => {
      map.set(pill.questionUid, isAptitudeOffsetLabel(pill.label) ? `Q${idx + 1}` : pill.label);
    });
    return map;
  }, [breakdown]);

  const hasBonus = breakdown.subjects.some((s) => s.bonus > 0);
  const hasExcluded = breakdown.subjects.some((s) => s.excluded > 0);

  if (!breakdown.subjects.length) {
    return null;
  }

  const toggleSubject = (subjectKey) => {
    setExpandedSubjects((current) => {
      const next = new Set(current);
      if (next.has(subjectKey)) {
        next.delete(subjectKey);
      } else {
        next.add(subjectKey);
      }
      return next;
    });
  };

  const legendItems = [
    { key: "correct", label: "Correct" },
    { key: "incorrect", label: "Incorrect" },
    { key: "unanswered", label: "Skipped" },
  ];
  if (hasBonus) legendItems.push({ key: "bonus", label: "Bonus" });
  if (hasExcluded) legendItems.push({ key: "excluded", label: "Excluded" });

  return (
    <section
      data-testid="topic-performance-map"
      className="mock-topic-map mt-3 rounded-lg border border-[#d6e0ea] bg-white px-3.5 py-3 dark:border-slate-700/80 dark:bg-slate-900/60"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#e6edf5] dark:border-slate-800">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5">
          <h3 className="text-xs font-bold uppercase tracking-[0.06em] text-[#1f2f40] dark:text-slate-100">
            Topic Performance
          </h3>
          <div role="group" aria-label="Filter questions by status" className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs">
            {legendItems.map((item) => {
              const style = PILL_STATUS_STYLES[item.key];
              const isSelected = statusFilters.has(item.key);
              const isDimmed = hasActiveFilter && !isSelected;
              return (
                <button
                  key={item.key}
                  type="button"
                  data-testid={`topic-filter-${item.key}`}
                  aria-pressed={isSelected}
                  onClick={() => toggleStatusFilter(item.key)}
                  className={`inline-flex min-h-[28px] items-center gap-1.5 rounded-md border px-2 py-0.5 font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#125B9A] dark:focus-visible:ring-sky-500 ${
                    isSelected
                      ? `${style.className} font-semibold ring-1 ring-current/25`
                      : isDimmed
                        ? "border-transparent text-[#94a3b8] hover:bg-[#f0f5f9] hover:text-[#41576c] dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-300"
                        : "border-transparent text-[#41576c] hover:bg-[#f0f5f9] hover:text-[#1f2f40] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`inline-block h-2.5 w-2.5 rounded-sm border ${style.swatchClass} ${
                      isSelected ? "scale-110" : isDimmed ? "opacity-45" : ""
                    }`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
            {hasActiveFilter ? (
              <button
                type="button"
                data-testid="topic-filter-clear"
                onClick={() => setStatusFilters(new Set())}
                className="min-h-[28px] rounded px-1.5 text-xs font-semibold text-[#125B9A] hover:underline dark:text-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#125B9A]"
              >
                All
              </button>
            ) : null}
          </div>
        </div>

        <div
          role="group"
          aria-label="Sort topics"
          className="inline-flex shrink-0 items-center gap-1 text-xs"
        >
          <button
            type="button"
            data-testid="topic-sort-priority"
            aria-pressed={sortBy === "priority"}
            onClick={() => setSortBy("priority")}
            className={`min-h-[32px] rounded-md px-2 font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#125B9A] dark:focus-visible:ring-sky-500 ${
              sortBy === "priority"
                ? "bg-[#125B9A] text-white dark:bg-sky-600"
                : "text-[#61758a] hover:bg-[#f0f5f9] hover:text-[#1f2f40] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            }`}
          >
            Weakest first
          </button>
          <button
            type="button"
            data-testid="topic-sort-paper"
            aria-pressed={sortBy === "paper"}
            onClick={() => setSortBy("paper")}
            className={`min-h-[32px] rounded-md px-2 font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#125B9A] dark:focus-visible:ring-sky-500 ${
              sortBy === "paper"
                ? "bg-[#125B9A] text-white dark:bg-sky-600"
                : "text-[#61758a] hover:bg-[#f0f5f9] hover:text-[#1f2f40] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            }`}
          >
            Paper order
          </button>
        </div>
      </div>

      <div className="divide-y divide-[#e6edf5] dark:divide-slate-800">
        {breakdown.subjects.map((subjectGroup) => {
          const visibleSubtopics = hasActiveFilter
            ? subjectGroup.subtopics
              .map((row) => ({
                ...row,
                visibleQuestions: row.questions.filter((q) => statusFilters.has(q.status)),
              }))
              .filter((row) => row.visibleQuestions.length > 0)
            : subjectGroup.subtopics.map((row) => ({
              ...row,
              visibleQuestions: row.questions,
            }));

          if (hasActiveFilter && visibleSubtopics.length === 0) {
            return null;
          }

          const isExpanded = hasActiveFilter || expandedSubjects.has(subjectGroup.key);
          const showSubjectPractice = subjectGroup.missedUids.length > 0
            && typeof onPracticeMissed === "function";

          return (
            <article
              key={subjectGroup.key}
              data-testid={`topic-subject-${subjectGroup.key}`}
              className="py-3 first:pt-3 last:pb-1"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-label={`${isExpanded ? "Collapse" : "Expand"} ${subjectGroup.subject}`}
                    title={`${isExpanded ? "Collapse" : "Expand"} ${subjectGroup.subject}`}
                    onClick={() => toggleSubject(subjectGroup.key)}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#61758a] transition-colors duration-150 hover:bg-[#f0f5f9] hover:text-[#1f2f40] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#125B9A] dark:focus-visible:ring-sky-500"
                  >
                    <FiChevronDown
                      aria-hidden="true"
                      className={`h-4 w-4 transition-transform duration-150 motion-reduce:transition-none ${isExpanded ? "" : "-rotate-90"}`}
                    />
                  </button>
                  <h4 className="min-w-0 break-words text-sm font-bold text-[#1f2f40] dark:text-slate-100">
                    {subjectGroup.subject}
                  </h4>
                  <span className="text-xs text-[#61758a] dark:text-slate-400 tabular-nums">
                    {subjectGroup.correct}/{subjectGroup.attempted + subjectGroup.unanswered || subjectGroup.total}
                    {" · "}
                    {formatMockPercent(subjectGroup.accuracy)}
                    {subjectGroup.negativeMarks > 0 ? (
                      <span className="text-rose-700 dark:text-rose-400"> · {formatMockNegativeMarks(subjectGroup.negativeMarks)}</span>
                    ) : null}
                  </span>
                </div>

                {showSubjectPractice ? (
                  <button
                    type="button"
                    data-testid={`topic-practice-subject-${subjectGroup.key}`}
                    onClick={() => onPracticeMissed(subjectGroup.missedUids)}
                    className="min-h-[32px] shrink-0 text-xs font-semibold text-[#125B9A] hover:underline dark:text-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#125B9A] dark:focus-visible:ring-sky-500 rounded px-1 tabular-nums"
                  >
                    Practice missed ({subjectGroup.missedUids.length})
                  </button>
                ) : null}
              </div>

              {isExpanded ? (
                <div className="mt-2.5 space-y-3 pl-0 sm:pl-1">
                  {visibleSubtopics.map((row) => {
                    const rowScorable = row.attempted + row.unanswered;
                    const showSubtopicPractice = breakdown.totalSubtopics > 1
                      && row.missedUids.length > 0
                      && typeof onPracticeMissed === "function";

                    return (
                      <div
                        key={row.key}
                        data-testid={`topic-row-${row.key}`}
                        className="grid gap-2 lg:grid-cols-[minmax(12rem,14.5rem)_minmax(0,1fr)] lg:items-start lg:gap-4"
                      >
                        <div className="min-w-0">
                          <div className="break-words text-xs font-semibold leading-snug text-[#1f2f40] dark:text-slate-100">
                            {row.subtopic}
                          </div>
                          <div className="mt-1">
                            <SegmentedBar
                              correct={row.correct}
                              incorrect={row.incorrect}
                              unanswered={row.unanswered}
                              bonus={row.bonus}
                              total={row.total}
                            />
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#61758a] dark:text-slate-400 tabular-nums">
                            <span className="font-semibold text-[#1f2f40] dark:text-slate-100">
                              {row.correct}/{rowScorable || row.total}
                            </span>
                            <span>{formatMockPercent(row.accuracy)}</span>
                            {row.negativeMarks > 0 ? (
                              <span className="font-medium text-rose-700 dark:text-rose-400">
                                {formatMockNegativeMarks(row.negativeMarks)}
                              </span>
                            ) : null}
                            <StatusText status={row.status} isTopFocus={row.isTopFocus} />
                          </div>
                        </div>

                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          {row.visibleQuestions.map((q) => {
                            const style = PILL_STATUS_STYLES[q.status] || PILL_STATUS_STYLES.unanswered;
                            const pillText = displayLabelByUid.get(q.questionUid) || q.label;
                            const ariaLabel = `${q.label} · ${style.label} · ${formatPillDelta(q.scoreDelta)} · ${row.subtopic}`;
                            return (
                              <button
                                key={q.questionUid}
                                type="button"
                                data-testid={`topic-pill-${q.questionUid}`}
                                aria-label={ariaLabel}
                                title={ariaLabel}
                                onClick={() => onSelectQuestion?.({
                                  questionUid: q.questionUid,
                                  status: q.status,
                                  label: q.label,
                                })}
                                className={`inline-flex min-h-[36px] min-w-[40px] items-center justify-center rounded-md border px-2 text-xs font-semibold leading-none tabular-nums transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#125B9A] focus-visible:ring-offset-1 ${style.className}`}
                              >
                                {pillText}
                              </button>
                            );
                          })}
                          {showSubtopicPractice ? (
                            <button
                              type="button"
                              data-testid={`topic-practice-subtopic-${row.key}`}
                              onClick={() => onPracticeMissed(row.missedUids)}
                              className="ml-1 min-h-[36px] rounded px-1.5 text-xs font-semibold text-[#125B9A] hover:underline dark:text-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#125B9A] dark:focus-visible:ring-sky-500 tabular-nums"
                            >
                              Drill ({row.missedUids.length})
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
};

export default TopicPerformanceMap;


