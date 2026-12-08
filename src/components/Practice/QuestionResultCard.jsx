import React from "react";
import { FaCheckCircle, FaRegStar, FaStar } from "react-icons/fa";
import { MathContent } from "../Math/MathRuntime";
import { formatExplorePreview } from "../../utils/questionPreview";
import { getDisplayQuestionTypeToken, MTA_EXPLANATION_TEXT } from "../../utils/questionType";
import { isDaQuestion as isDaQuestionByMetadata, isIsroQuestion as isIsroQuestionByMetadata, isUgcnetQuestion as isUgcnetQuestionByMetadata, isItQuestion, getQuestionTrack } from "../../utils/examTrack";

const typeStyles = {
  mcq: "bg-[color:var(--color-info-soft)] text-[color:var(--color-info-text)] ring-[color:var(--color-info-border)]",
  msq: "bg-[color:var(--color-warning-soft)] text-[color:var(--color-warning-text)] ring-[color:var(--color-warning-border)]",
  nat: "bg-[color:var(--color-purple-soft)] text-[color:var(--color-purple-text)] ring-[color:var(--color-purple-border)]",
  multi_nat: "bg-[color:var(--color-purple-soft)] text-[color:var(--color-purple-text)] ring-[color:var(--color-purple-border)]",
  mta: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 ring-emerald-600/20",
  unknown: "bg-[color:var(--color-neutral-soft)] text-[color:var(--color-neutral-text)] ring-[color:var(--color-neutral-border)]",
};
const isDaQuestion = (question = {}) => isDaQuestionByMetadata(question);
const isIsroQuestion = (question = {}) => isIsroQuestionByMetadata(question);
const isUgcnetQuestion = (question = {}) => isUgcnetQuestionByMetadata(question);

const QuestionResultCard = ({
  question,
  isSolved,
  isBookmarked,
  onOpen,
}) => {
  const typeToken = getDisplayQuestionTypeToken(question);
  const preview = formatExplorePreview(question);
  const subjectLabel = question?.subjectLabel || question?.subject || "Unknown Subject";
  const subtopicLabel = Array.isArray(question?.subtopics) && question.subtopics[0]?.label
    ? question.subtopics[0].label
    : "";

  return (
    <article className="question-result-card rounded-[var(--radius-card)] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-5 shadow-[var(--shadow-card)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--color-text-muted)]">
            {isIsroQuestion(question) ? (
              <span
                data-testid="isro-badge"
                className="rounded-full border border-amber-400/40 bg-amber-100 dark:bg-amber-950/40 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-amber-800 dark:text-amber-300"
              >
                ISRO CS
              </span>
            ) : null}
            {isUgcnetQuestion(question) ? (
              <span
                data-testid="ugcnet-badge"
                className="rounded-full border border-teal-400/40 bg-teal-100 dark:bg-teal-950/40 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-teal-800 dark:text-teal-300"
              >
                UGC NET
              </span>
            ) : null}
            {isDaQuestion(question) ? <span className="rounded-full bg-violet-100 px-2 py-1 text-[10px] tracking-[0.12em] text-violet-800">GATE DA</span> : null}
            {getQuestionTrack(question) === "ec" ? (
              <span className="rounded-full border border-amber-400/40 bg-amber-100 dark:bg-amber-950/40 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-amber-800 dark:text-amber-300">
                GATE EC (ECE)
              </span>
            ) : null}
            {getQuestionTrack(question) === "ee" ? (
              <span className="rounded-full border border-yellow-400/40 bg-yellow-100 dark:bg-yellow-950/40 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-yellow-800 dark:text-yellow-300">
                GATE EE
              </span>
            ) : null}
            {getQuestionTrack(question) === "me" ? (
              <span className="rounded-full border border-blue-400/40 bg-blue-100 dark:bg-blue-950/40 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-blue-800 dark:text-blue-300">
                GATE ME
              </span>
            ) : null}
            {getQuestionTrack(question) === "ce" ? (
              <span className="rounded-full border border-emerald-400/40 bg-emerald-100 dark:bg-emerald-950/40 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-emerald-800 dark:text-emerald-300">
                GATE CE
              </span>
            ) : null}
            {isItQuestion(question) ? (
              <span
                data-testid="gate-it-badge"
                className="rounded-full border border-cyan-300 dark:border-cyan-800 bg-cyan-50 dark:bg-cyan-950/40 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-cyan-800 dark:text-cyan-300"
              >
                GATE IT
              </span>
            ) : null}
            <span>{question?.yearSetLabel || "Unknown Year"}</span>
            <span className="h-1 w-1 rounded-full bg-[color:var(--color-neutral-border)]" />
            <span>{subjectLabel}</span>
            {subtopicLabel ? (
              <>
                <span className="h-1 w-1 rounded-full bg-[color:var(--color-neutral-border)]" />
                <span className="normal-case tracking-normal text-[color:var(--color-text-muted)]">{subtopicLabel}</span>
              </>
            ) : null}
            {Array.isArray(question?.taxonomy?.secondary) && question.taxonomy.secondary.length > 0 ? (
              question.taxonomy.secondary.map((sec, i) => {
                const label = sec.subtopicLabel ? `${sec.subjectLabel || sec.subjectSlug}: ${sec.subtopicLabel}` : (sec.subjectLabel || sec.subjectSlug);
                return (
                  <span
                    key={`sec-tag-${i}`}
                    className="rounded-full border border-dashed border-indigo-400/50 bg-indigo-50/60 dark:bg-indigo-950/30 px-2 py-0.5 text-[10px] font-medium normal-case tracking-normal text-indigo-700 dark:text-indigo-300"
                  >
                    Also: {label}
                  </span>
                );
              })
            ) : null}
          </div>
          <h2 className="text-lg font-semibold leading-snug text-[color:var(--color-text)]">{question?.title || "Untitled question"}</h2>
          <MathContent
            as="div"
            dynamic
            className="max-w-3xl overflow-hidden text-sm leading-6 text-[color:var(--color-text-muted)]"
            style={{
              display: "-webkit-box",
              WebkitLineClamp: 3,
              WebkitBoxOrient: "vertical",
            }}
          >
            {preview}
          </MathContent>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {typeToken ? (
            <span
              title={typeToken === "mta" ? MTA_EXPLANATION_TEXT : undefined}
              className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold uppercase ring-1 ring-inset ${typeStyles[typeToken] || typeStyles.unknown}`}
            >
              {typeToken === "multi_nat" ? "Multi-NAT" : typeToken}
            </span>
          ) : null}
          {isSolved ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--color-success-soft)] px-3 py-1 text-xs font-semibold text-[color:var(--color-success-text)] ring-1 ring-inset ring-[color:var(--color-success-border)]">
              <FaCheckCircle className="text-[color:var(--color-success-text)]" />
              Solved
            </span>
          ) : null}
          {isBookmarked ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--color-warning-soft)] px-3 py-1 text-xs font-semibold text-[color:var(--color-warning-text)] ring-1 ring-inset ring-[color:var(--color-warning-border)]">
              <FaStar className="text-[color:var(--color-warning-text)]" />
              Saved
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--color-neutral-soft)] px-3 py-1 text-xs font-semibold text-[color:var(--color-neutral-text)] ring-1 ring-inset ring-[color:var(--color-neutral-border)]">
              <FaRegStar className="text-[color:var(--color-neutral-text)]" />
              Ready
            </span>
          )}
        </div>
      </div>

      <div className="mt-5 flex items-center justify-end">
        <button
          type="button"
          onClick={onOpen}
          className="inline-flex min-h-[44px] items-center rounded-xl bg-[color:var(--color-primary)] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[color:var(--color-primary-hover)] focus:outline-none focus:ring-2 focus:ring-sky-500"
        >
          Open Question
        </button>
      </div>
    </article>
  );
};

export default QuestionResultCard;
