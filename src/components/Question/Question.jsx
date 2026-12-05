import React, { useMemo, useState, useEffect } from "react";
import { FaCheckCircle, FaStar } from "react-icons/fa";
import AnswerPanel from "../AnswerPanel/AnswerPanel";
import { useFilterActions } from "../../contexts/FilterContext";
import { MathContent } from "../Math/MathRuntime";
import QuestionNotes from "./QuestionNotes";
import { normalizeHtmlAssetUrls } from "../../utils/htmlAssets";
import { cleanLatexHtml } from "../../utils/latexClean";
import { getQuestionSolutionLink } from "../../utils/solutionLink";
import { formatCodeSnippets, formatInlineCode } from "../../utils/codeSnippet";
import DetailedSolutionView from "../QuestionDetail/DetailedSolutionView";
import { extractEmbeddedOptions } from "../../utils/stripEmbeddedOptions";
import { sanitizeQuestionHtml } from "../../utils/htmlSanitizer";
import { collectQuestionAliasUids } from "../../utils/gaProgressAlias";

function Question({
  question = {},
  onNextQuestion,
  changeQuestion,
  onPreviousQuestion,
  canGoPrevious,
  canGoNext,
}) {
  const { isQuestionSolved, isQuestionBookmarked, getQuestionProgressId, getQuestionById } = useFilterActions();
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [hasNote, setHasNote] = useState(false);
  const [isDetailedSolutionOpen, setIsDetailedSolutionOpen] = useState(false);

  useEffect(() => {
    setIsEditingNote(false);
    setIsDetailedSolutionOpen(false);
  }, [question?.question_uid]);

  const handleOpenNotes = () => {
    if (!hasNote) {
      setIsEditingNote(true);
    } else {
      const notesEl = document.getElementById("question-notes-section");
      if (notesEl) {
        notesEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
  };

  const sanitizedQuestionHtml = useMemo(() => {
    let rawContent = question.question || question.questionHtml || "";
    const hasEmbeddedOptions = /<ol\b[^>]*(?:class=["'][^"']*(?:qa-options|question-options)|style=["'][^"']*(?:upper-alpha|lower-alpha)|type=["'][Aa]["']|data-option-label)/i.test(rawContent)
      || extractEmbeddedOptions(rawContent).length >= 2;
    const options = (Array.isArray(question.normalizedOptions) && question.normalizedOptions.length > 0)
      ? question.normalizedOptions
      : (Array.isArray(question.options) && question.options.length > 0)
        ? question.options
        : null;

    if (!hasEmbeddedOptions && options && options.length > 0) {
      const validOptions = options
        .map((opt) => (typeof opt === "string" ? opt : (opt?.html || opt?.text || opt?.value || "")))
        .filter((val) => typeof val === "string" && val.trim().length > 0);

      if (validOptions.length > 0) {
        const optionsHtml = `<ol class="question-options" style="list-style-type: upper-alpha; margin-top: 1rem; padding-left: 1.75rem;">${validOptions
          .map((opt) => `<li style="margin: 0.4rem 0; padding-left: 0.35rem;">${opt}</li>`)
          .join("")}</ol>`;
        rawContent = rawContent ? `${rawContent}<br><br>${optionsHtml}` : optionsHtml;
      }
    }

    if (!rawContent) return "";
    const questionHtml = formatInlineCode(
      formatCodeSnippets(
        normalizeHtmlAssetUrls(cleanLatexHtml(rawContent))
          .replace(/\n\n/g, "<br />")
          .replace(/\n<li>/g, "<br><li>")
      )
    );
    return sanitizeQuestionHtml(questionHtml);
  }, [question.question_uid, question.question, question.questionHtml, question.options, question.normalizedOptions]);

  const isMalformed = question.malformed || !sanitizedQuestionHtml.trim();
  const questionProgressId = getQuestionProgressId(question);
  const isSolved = isQuestionSolved(questionProgressId);
  const isBookmarked = isQuestionBookmarked(questionProgressId);
  const solutionLink = getQuestionSolutionLink(question);
  const nextHandler = onNextQuestion || changeQuestion;
  const showStatusChips = isSolved || isBookmarked;

  const aliasStorageKeys = useMemo(() => {
    const safeLookup = typeof getQuestionById === "function" ? getQuestionById : null;
    const keys = collectQuestionAliasUids(question, safeLookup, getQuestionProgressId);
    return keys.filter((key) => key && key !== questionProgressId);
  }, [question, getQuestionById, getQuestionProgressId, questionProgressId]);

  return (
    <div>
      <div className="rounded-xl sm:rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-4 sm:p-6 shadow-sm sm:shadow-lg">
        <div className="mb-4">
          {showStatusChips ? (
            <div className="flex flex-wrap items-start justify-end gap-2 pb-3">
              {isSolved && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--color-success-soft)] px-2.5 py-1 text-xs font-semibold text-[color:var(--color-success-text)]">
                  <FaCheckCircle className="text-[color:var(--color-success-text)]" />
                  Solved
                </span>
              )}
              {isBookmarked && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--color-warning-soft)] px-2.5 py-1 text-xs font-semibold text-[color:var(--color-warning-text)]">
                  <FaStar className="text-[color:var(--color-warning-text)]" />
                  Bookmarked
                </span>
              )}
            </div>
          ) : null}

          {isMalformed ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-950">
              <p className="text-sm font-semibold flex items-center gap-1.5"><span role="img" aria-label="warning">⚠️</span> Question content unavailable</p>
              <p className="mt-2 text-sm leading-6 text-amber-900">
                This question could not be loaded — the source data may be missing or malformed.
                {question.link ? (
                  <>
                    {" "}You can try viewing it directly on{" "}
                    <a
                      href={question.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold underline hover:text-amber-700"
                    >
                      GateOverflow
                    </a>.
                  </>
                ) : null}
              </p>
            </div>
          ) : (
            <MathContent
              key={`${question.question_uid || ""}:${sanitizedQuestionHtml}`}
              as="div"
              dynamic={false}
              className="question-stem-content mt-1 overflow-auto whitespace-normal text-lg sm:text-xl leading-relaxed text-[color:var(--color-text)]"
            >
              <div
                className="question-html-body"
                dangerouslySetInnerHTML={{
                  __html: sanitizedQuestionHtml,
                }}
              ></div>
            </MathContent>
          )}
        </div>

        <AnswerPanel
          question={question}
          onNextQuestion={nextHandler}
          onPreviousQuestion={onPreviousQuestion}
          canGoPrevious={canGoPrevious}
          canGoNext={canGoNext}
          solutionLink={solutionLink}
          onOpenNotes={handleOpenNotes}
          hasNote={hasNote}
          isDetailedSolutionOpen={isDetailedSolutionOpen}
          onToggleDetailedSolution={() => setIsDetailedSolutionOpen((prev) => !prev)}
          hasDetailedSolution={true}
        />

        {isDetailedSolutionOpen && (
          <div id="detailed-solution-section" className="mt-6">
            <DetailedSolutionView
              solution={question?.detailed_solution}
              question={question}
              solutionLink={solutionLink}
            />
          </div>
        )}

        <QuestionNotes
          storageKey={questionProgressId}
          aliasStorageKeys={aliasStorageKeys}
          isEditing={isEditingNote}
          setIsEditing={setIsEditingNote}
          onHasNoteChange={setHasNote}
        />
      </div>
    </div>
  );
}

export default React.memo(Question);
