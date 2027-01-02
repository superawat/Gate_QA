import React from "react";
import { FaArrowRight, FaCheckCircle, FaChevronRight, FaRegStar, FaStar } from "react-icons/fa";
import { preloadSolveExperience } from "../../utils/routePreload";
import { getDisplayQuestionTypeToken, MTA_EXPLANATION_TEXT } from "../../utils/questionType";
import { QuestionService } from "../../services/QuestionService";
import { AptitudeQuestionService } from "../../services/AptitudeQuestionService";
import { DaQuestionService } from "../../services/DaQuestionService";
import { IsroQuestionService } from "../../services/IsroQuestionService";
import { UgcnetQuestionService } from "../../services/UgcnetQuestionService";
import { BranchQuestionService } from "../../services/BranchQuestionService";
import { isDaQuestion as isDaQuestionByMetadata, isIsroQuestion as isIsroQuestionByMetadata, isUgcnetQuestion as isUgcnetQuestionByMetadata, isItQuestion, getQuestionTrack } from "../../utils/examTrack";
import { getDistinctOtherSourcePapers } from "../../utils/gaOverlayHydrator";

const prefetchQuestionShard = (question) => {
  if (!question) return;
  preloadSolveExperience();
  if (question._isGaOverlay) {
    import("../../services/GaOverlayService")
      .then(({ GaOverlayService }) => GaOverlayService.ensureQuestionDetail(question))
      .catch(() => {});
    return;
  }
  const uid = String(question.question_uid || "").trim();
  const track = getQuestionTrack(question);
  if (isUgcnetQuestionByMetadata(question)) {
    UgcnetQuestionService.ensureQuestionDetail(question).catch(() => {});
  } else if (isIsroQuestionByMetadata(question)) {
    IsroQuestionService.ensureQuestionDetail(question).catch(() => {});
  } else if (isDaQuestionByMetadata(question)) {
    DaQuestionService.ensureQuestionDetail(question).catch(() => {});
  } else if (["ec", "ee", "me", "ce"].includes(track)) {
    BranchQuestionService.ensureQuestionDetail(question).catch(() => {});
  } else if (uid.startsWith("APT-")) {
    AptitudeQuestionService.ensureQuestionDetail(question).catch(() => {});
  } else {
    QuestionService.ensureQuestionDetail(question).catch(() => {});
  }
};

const typeStyles = {
  mcq: "bg-[color:var(--color-info-soft)] text-[color:var(--color-info-text)] ring-[color:var(--color-info-border)]",
  msq: "bg-[color:var(--color-warning-soft)] text-[color:var(--color-warning-text)] ring-[color:var(--color-warning-border)]",
  nat: "bg-[color:var(--color-purple-soft)] text-[color:var(--color-purple-text)] ring-[color:var(--color-purple-border)]",
  multi_nat: "bg-[color:var(--color-purple-soft)] text-[color:var(--color-purple-text)] ring-[color:var(--color-purple-border)]",
  mta: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 ring-emerald-600/20",
  unknown: "bg-[color:var(--color-neutral-soft)] text-[color:var(--color-neutral-text)] ring-[color:var(--color-neutral-border)]",
};

const getStatusLabel = ({ isSolved, isBookmarked }) => {
  if (isSolved) {
    return {
      label: "Solved",
      icon: FaCheckCircle,
      className: "bg-[color:var(--color-success-soft)] text-[color:var(--color-success-text)] ring-[color:var(--color-success-border)]",
      iconClassName: "text-[color:var(--color-success-text)]",
    };
  }

  if (isBookmarked) {
    return {
      label: "Saved",
      icon: FaStar,
      className: "bg-[color:var(--color-warning-soft)] text-[color:var(--color-warning-text)] ring-[color:var(--color-warning-border)]",
      iconClassName: "text-[color:var(--color-warning-text)]",
    };
  }

  return {
    label: "Ready",
    icon: FaRegStar,
    className: "bg-[color:var(--color-neutral-soft)] text-[color:var(--color-neutral-text)] ring-[color:var(--color-neutral-border)]",
    iconClassName: "text-[color:var(--color-neutral-text)]",
  };
};

const QuestionPickerList = ({
  questions = [],
  pageStartIndex = 0,
  isQuestionSolved = () => false,
  isQuestionBookmarked = () => false,
  onOpenQuestion,
  className = "",
}) => (
  <section className={`practice-question-list overflow-hidden rounded-[var(--radius-card)] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] md:shadow-[var(--shadow-card)] xl:flex xl:min-h-0 xl:flex-col ${className}`}>
    <div className="practice-question-table-head hidden grid-cols-[88px_minmax(0,1.8fr)_135px_175px_150px] gap-4 border-b border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-4 sm:px-5 py-1.5 sm:py-2 text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--color-text-muted)] md:grid">
      <span>Index</span>
      <span>Question</span>
      <span>Year</span>
      <span>Subject</span>
      <span className="text-right">Open</span>
    </div>

    <div className="practice-question-items divide-y divide-[color:var(--color-border)] xl:min-h-0 xl:flex-1 xl:overflow-y-auto xl:overscroll-contain">
      {questions.map((question, index) => {
        const sequenceNumber = pageStartIndex + index + 1;
        const typeToken = getDisplayQuestionTypeToken(question);
        const titleText = question?.title || "Untitled question";
        const yearSetLabel = question?.yearSetLabel || "Unknown Year";
        const titleIncludesYear = /\b(?:19|20)\d{2}\b/.test(titleText);
        const subjectLabel = question?.subjectLabel || question?.subject || "Unknown Subject";
        const subtopicLabel = Array.isArray(question?.subtopics) && question.subtopics[0]?.label
          ? question.subtopics[0].label
          : "";
        const isSolved = isQuestionSolved(question);
        const isBookmarked = isQuestionBookmarked(question);
        const status = getStatusLabel({ isSolved, isBookmarked });
        const StatusIcon = status.icon;
        const otherPapers = getDistinctOtherSourcePapers(question);

        return (
          <button
            key={question.question_uid}
            type="button"
            onClick={() => onOpenQuestion(question)}
            onPointerEnter={() => prefetchQuestionShard(question)}
            onFocus={() => prefetchQuestionShard(question)}
            onTouchStart={() => prefetchQuestionShard(question)}
            className="practice-question-row group block w-full px-3 py-2.5 sm:px-5 text-left transition-colors duration-150 hover:bg-[color:var(--color-surface-muted)] active:bg-[color:var(--color-surface-muted)] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-sky-500"
          >
            <div className="practice-question-row-grid flex items-center gap-2.5 md:grid md:grid-cols-[88px_minmax(0,1.8fr)_135px_175px_150px] md:items-center md:gap-4">
              <div className="practice-question-kicker hidden md:block">
                <span className="text-sm font-semibold tabular-nums text-[color:var(--color-text)]">#{sequenceNumber}</span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2 md:block">
                  <p className="practice-question-title min-w-0 text-[13.5px] sm:text-[15px] font-semibold leading-snug text-[color:var(--color-text)] line-clamp-2 md:line-clamp-3">
                    <span className="mr-1.5 text-xs font-medium tabular-nums text-[color:var(--color-text-muted)] md:hidden">#{sequenceNumber}</span>
                    {titleText}
                  </p>
                  <div className="flex shrink-0 items-center gap-1 pt-0.5 md:hidden">
                    {isSolved ? (
                      <span className="inline-flex items-center" title="Solved">
                        <FaCheckCircle
                          className="h-3.5 w-3.5 text-[color:var(--color-success-text)]"
                          aria-hidden="true"
                        />
                        <span className="sr-only">Solved</span>
                      </span>
                    ) : isBookmarked ? (
                      <span className="inline-flex items-center" title="Saved">
                        <FaStar
                          className="h-3.5 w-3.5 text-[color:var(--color-warning-text)]"
                          aria-hidden="true"
                        />
                        <span className="sr-only">Saved</span>
                      </span>
                    ) : null}
                    {typeToken ? (
                      <span
                        title={typeToken === "mta" ? MTA_EXPLANATION_TEXT : undefined}
                        className={`inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none ring-1 ring-inset ${typeStyles[typeToken] || typeStyles.unknown}`}
                      >
                        {typeToken === "multi_nat" ? "Multi-NAT" : typeToken}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="practice-question-meta mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs leading-tight text-[color:var(--color-text-muted)] md:hidden">
                  {isIsroQuestionByMetadata(question) ? (
                    <span
                      data-testid="isro-badge-mobile"
                      className="inline-flex rounded border border-amber-400/40 bg-amber-100 dark:bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide text-amber-800 dark:text-amber-300"
                    >
                      ISRO CS
                    </span>
                  ) : null}
                  {isUgcnetQuestionByMetadata(question) ? (
                    <span
                      data-testid="ugcnet-badge-mobile"
                      className="inline-flex rounded border border-teal-400/40 bg-teal-100 dark:bg-teal-950/40 px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide text-teal-800 dark:text-teal-300"
                    >
                      UGC NET
                    </span>
                  ) : null}
                  {["ec", "ee", "me", "ce"].includes(getQuestionTrack(question)) ? (
                    <span className="inline-flex rounded border border-amber-400/40 bg-amber-100 dark:bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide text-amber-800 dark:text-amber-300">
                      GATE {getQuestionTrack(question).toUpperCase() === "EC" ? "EC (ECE)" : getQuestionTrack(question).toUpperCase()}
                    </span>
                  ) : null}
                  {isItQuestion(question) ? (
                    <span
                      data-testid="gate-it-badge-mobile"
                      className="inline-flex rounded border border-cyan-300 dark:border-cyan-800 bg-cyan-50 dark:bg-cyan-950/40 px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide text-cyan-800 dark:text-cyan-300"
                    >
                      GATE IT
                    </span>
                  ) : null}
                  {otherPapers.length > 0 ? (
                    <span
                      data-testid="ga-papers-badge-mobile"
                      title={`Also asked in: ${otherPapers.map((sp) => sp?.label || "").filter(Boolean).join(" • ")}`}
                      className="inline-flex rounded border border-indigo-300/60 dark:border-indigo-700/60 bg-indigo-50/70 dark:bg-indigo-950/40 px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide text-indigo-700 dark:text-indigo-300 tabular-nums"
                    >
                      +{otherPapers.length} {otherPapers.length === 1 ? "paper" : "papers"}
                    </span>
                  ) : null}
                  {!titleIncludesYear ? (
                    <>
                      <span className="tabular-nums">{yearSetLabel}</span>
                      <span className="text-[color:var(--color-neutral-border)]" aria-hidden="true">·</span>
                    </>
                  ) : null}
                  <span>{subjectLabel}</span>
                  {subtopicLabel ? (
                    <>
                      <span className="text-[color:var(--color-neutral-border)]" aria-hidden="true">·</span>
                      <span>{subtopicLabel}</span>
                    </>
                  ) : null}
                  {Array.isArray(question?.taxonomy?.secondary) && question.taxonomy.secondary.length > 0 ? (
                    question.taxonomy.secondary.map((sec, i) => (
                      <span
                        key={`sec-tag-${i}`}
                        className="rounded border border-dashed border-indigo-400/50 bg-indigo-50/60 dark:bg-indigo-950/30 px-1.5 py-0.5 text-[10px] font-medium leading-none text-indigo-700 dark:text-indigo-300"
                      >
                        Also: {sec.subtopicLabel || sec.subjectLabel}
                      </span>
                    ))
                  ) : null}
                </div>
              </div>

              <FaChevronRight className="h-3 w-3 shrink-0 text-[color:var(--color-text-muted)]/60 md:hidden" aria-hidden="true" />

              <div className="hidden text-sm font-medium text-[color:var(--color-text)] md:flex md:flex-col md:items-start md:gap-0.5">
                <span className="tabular-nums">{question?.yearSetLabel || "Unknown Year"}</span>
                {isIsroQuestionByMetadata(question) ? (
                  <span
                    data-testid="isro-badge"
                    className="inline-flex rounded-full border border-amber-400/40 bg-amber-100 dark:bg-amber-950/40 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-amber-800 dark:text-amber-300"
                  >
                    ISRO CS
                  </span>
                ) : null}
                {isUgcnetQuestionByMetadata(question) ? (
                  <span
                    data-testid="ugcnet-badge"
                    className="inline-flex rounded-full border border-teal-400/40 bg-teal-100 dark:bg-teal-950/40 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-teal-800 dark:text-teal-300"
                  >
                    UGC NET
                  </span>
                ) : null}
                {["ec", "ee", "me", "ce"].includes(getQuestionTrack(question)) ? (
                  <span className="inline-flex rounded-full border border-amber-400/40 bg-amber-100 dark:bg-amber-950/40 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-amber-800 dark:text-amber-300">
                    GATE {getQuestionTrack(question).toUpperCase() === "EC" ? "EC (ECE)" : getQuestionTrack(question).toUpperCase()}
                  </span>
                ) : null}
                {isItQuestion(question) ? (
                  <span
                    data-testid="gate-it-badge"
                    className="inline-flex rounded-full border border-cyan-300 dark:border-cyan-800 bg-cyan-50 dark:bg-cyan-950/40 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-cyan-800 dark:text-cyan-300"
                  >
                    GATE IT
                  </span>
                ) : null}
                {otherPapers.length > 0 ? (
                  <span
                    data-testid="ga-papers-badge"
                    title={`Also asked in: ${otherPapers.map((sp) => sp?.label || "").filter(Boolean).join(" • ")}`}
                    className="inline-flex rounded-full border border-indigo-300/60 dark:border-indigo-700/60 bg-indigo-50/70 dark:bg-indigo-950/40 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-indigo-700 dark:text-indigo-300 tabular-nums"
                  >
                    +{otherPapers.length} {otherPapers.length === 1 ? "paper" : "papers"}
                  </span>
                ) : null}
              </div>

              <div className="hidden min-w-0 md:block">
                <p className="truncate text-sm font-medium text-[color:var(--color-text)]">
                  {subjectLabel}
                </p>
                {subtopicLabel ? (
                  <p className="mt-0.5 truncate text-xs text-[color:var(--color-text-muted)]">{subtopicLabel}</p>
                ) : null}
                {Array.isArray(question?.taxonomy?.secondary) && question.taxonomy.secondary.length > 0 ? (
                  <p className="mt-0.5 truncate text-[11px] text-indigo-600 dark:text-indigo-400">
                    Also: {question.taxonomy.secondary.map(sec => sec.subtopicLabel || sec.subjectLabel).join(", ")}
                  </p>
                ) : null}
                {!subtopicLabel && (!question?.taxonomy?.secondary || question.taxonomy.secondary.length === 0) && typeToken ? (
                  <span className={`mt-1.5 inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ring-1 ring-inset ${typeStyles[typeToken] || typeStyles.unknown}`}>
                    {typeToken === "multi_nat" ? "Multi-NAT" : typeToken}
                  </span>
                ) : null}
              </div>

              <div className="hidden items-center justify-end gap-2 md:flex">
                <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${status.className}`}>
                  <StatusIcon className={status.iconClassName} />
                  {status.label}
                </span>
                <span className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[color:var(--color-primary)] px-3.5 py-1.5 text-sm font-semibold text-white transition group-hover:bg-[color:var(--color-primary-hover)]">
                  Open
                  <FaArrowRight className="text-xs" />
                </span>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  </section>
);

export default React.memo(QuestionPickerList);
