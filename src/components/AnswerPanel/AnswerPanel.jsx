import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { FaCheck, FaStar, FaRegStar, FaLink, FaFlag, FaStickyNote, FaLock, FaBookOpen } from "react-icons/fa";
import { useFilterActions, useFilterState } from "../../contexts/FilterContext";
import { useSession } from "../../contexts/SessionContext";
import { evaluateAnswer, evaluateMultiNatPart } from "../../utils/evaluateAnswer";
import { trackEvent } from "../../utils/analytics";
import Toast from "../Toast/Toast";
import AskAIButton from "../AskAI/AskAIButton";
import { getQuestionSolutionLink, isSpecialAptitudeQuestion, getGateOverflowSearchUrl } from "../../utils/solutionLink";
import { buildReportIssueUrl } from "../../utils/reportIssue";
import { buildSolvePath } from "../../utils/routes";
import { getShortcutKey, isEditableTarget, shouldIgnorePlainShortcut } from "../../utils/keyboardShortcuts";
import { AnswerService } from "../../services/AnswerService";
import { QuestionService } from "../../services/QuestionService";
import { DaQuestionService } from "../../services/DaQuestionService";
import {
  recordPracticeAttempt,
  readPracticeProgress,
  PRACTICE_PROGRESS_STORAGE_KEY,
  APTITUDE_PROGRESS_STORAGE_KEY,
  DA_PROGRESS_STORAGE_KEY,
  UGCNET_PROGRESS_STORAGE_KEY,
} from "../../utils/practiceProgress";
import { enqueueChange } from "../../utils/syncQueue";
import { isDaQuestion as isDaQuestionByMetadata, isUgcnetQuestion as isUgcnetQuestionByMetadata } from "../../utils/examTrack";
import { MTA_EXPLANATION_TEXT, isMtaQuestion } from "../../utils/questionType";
import { collectQuestionAliasUids } from "../../utils/gaProgressAlias";

const isDaQuestion = (question = {}) => isDaQuestionByMetadata(question);
const isUgcnetQuestion = (question = {}) => isUgcnetQuestionByMetadata(question);

export default function AnswerPanel({
  question = {},
  onNextQuestion,
  onPreviousQuestion,
  canGoPrevious = false,
  canGoNext = false,
  solutionLink: passedSolutionLink,
  onOpenNotes,
  hasNote = false,
  isDetailedSolutionOpen = false,
  onToggleDetailedSolution,
  hasDetailedSolution = true,
}) {
  const {
    toggleSolved,
    toggleBookmark,
    isQuestionSolved,
    isQuestionBookmarked,
    getQuestionProgressId,
    getQuestionById,
  } = useFilterActions();

  const { filters } = useFilterState();

  const { goBack, canGoBack } = useSession();
  const canMovePrevious = typeof canGoPrevious === "boolean" ? canGoPrevious : canGoBack;
  const canMoveNext = typeof canGoNext === "boolean" ? canGoNext : false;

  const [mcqSelection, setMcqSelection] = useState("");
  const [msqSelection, setMsqSelection] = useState([]);
  const [natInput, setNatInput] = useState("");
  const [multiNatInputs, setMultiNatInputs] = useState([]);
  const [result, setResult] = useState(null);

  const questionOpenedAtRef = useRef(Date.now());

  const storageKey = useMemo(
    () => AnswerService.getStorageKeyForQuestion(question),
    [question]
  );
  const questionProgressId = useMemo(
    () => (typeof getQuestionProgressId === "function" ? getQuestionProgressId(question) : null) || storageKey,
    [getQuestionProgressId, question, storageKey]
  );

  const isStatusActionDisabled = !questionProgressId;
  const isSolved = isQuestionSolved(questionProgressId);
  const isBookmarked = isQuestionBookmarked(questionProgressId);

  const answerRecord = useMemo(
    () => (isDaQuestion(question) ? DaQuestionService.getAnswerForQuestion(question) : AnswerService.getAnswerForQuestion(question)),
    [question]
  );

  const isMultiNat = Boolean(
    answerRecord && (answerRecord.type === "MULTI_NAT" || answerRecord.type === "MULTI_BLANK_NAT")
  );

  const blankCount = useMemo(() => {
    if (isMultiNat) {
      if (Array.isArray(answerRecord?.answer)) return answerRecord.answer.length;
      if (Array.isArray(question?.answer_meta?.answer)) return question.answer_meta.answer.length;
      if (Number.isFinite(question?.blankCount)) return question.blankCount;
      return 2;
    }
    return 0;
  }, [isMultiNat, answerRecord, question]);

  const multiNatLabels = useMemo(() => {
    if (!isMultiNat) return [];
    if (Array.isArray(answerRecord?.blank_labels) && answerRecord.blank_labels.length === blankCount) {
      return answerRecord.blank_labels;
    }
    if (Array.isArray(answerRecord?.labels) && answerRecord.labels.length === blankCount) {
      return answerRecord.labels;
    }
    if (Array.isArray(question?.blank_labels) && question.blank_labels.length === blankCount) {
      return question.blank_labels;
    }
    if (Array.isArray(question?.labels) && question.labels.length === blankCount) {
      return question.labels;
    }
    return Array.from({ length: blankCount }, (_, i) => `Blank ${i + 1}`);
  }, [isMultiNat, answerRecord, question, blankCount]);

  const multiNatUnits = useMemo(() => {
    if (!isMultiNat) return [];
    if (Array.isArray(answerRecord?.units) && answerRecord.units.length === blankCount) {
      return answerRecord.units;
    }
    if (Array.isArray(question?.answer_meta?.units) && question.answer_meta.units.length === blankCount) {
      return question.answer_meta.units;
    }
    if (Array.isArray(question?.units) && question.units.length === blankCount) {
      return question.units;
    }
    return [];
  }, [isMultiNat, answerRecord, question, blankCount]);

  const questionIdentity = useMemo(() => {
    const trackingId = questionProgressId || question.question_uid || question.id || "";
    const parsedYear = Number(question.year || question.exam?.year);
    const parsedQuestionNumber = Number(question.question_number || question.questionNumber);
    const hasLegacyIdentity = Number.isFinite(parsedYear) && Number.isFinite(parsedQuestionNumber);
    return {
      hasIdentity: Boolean(trackingId || hasLegacyIdentity),
      trackingId,
    };
  }, [question, questionProgressId]);

  const targetStorageKey = useMemo(
    () => questionProgressId || storageKey || question?.question_uid || question?.id || "",
    [questionProgressId, storageKey, question]
  );

  const progressStorageKey = useMemo(() => {
    if (isUgcnetQuestion(question) || String(targetStorageKey || "").startsWith("ugcnet:")) return UGCNET_PROGRESS_STORAGE_KEY;
    if (isDaQuestion(question)) return DA_PROGRESS_STORAGE_KEY;
    if (String(targetStorageKey || "").startsWith("APT-")) return APTITUDE_PROGRESS_STORAGE_KEY;
    return PRACTICE_PROGRESS_STORAGE_KEY;
  }, [question, targetStorageKey]);

  const hasDetailedSol = hasDetailedSolution !== undefined ? Boolean(hasDetailedSolution) : true;

  const aliasLookupKeys = useMemo(() => {
    const safeLookup = typeof getQuestionById === "function" ? getQuestionById : null;
    const keys = collectQuestionAliasUids(
      question,
      safeLookup,
      () => targetStorageKey
    );
    if (targetStorageKey && !keys.includes(targetStorageKey)) {
      keys.unshift(targetStorageKey);
    }
    return keys;
  }, [getQuestionById, question, targetStorageKey]);

  const hasAttempted = useMemo(() => {
    if (result !== null) return true;
    if (isSolved) return true;
    if (!targetStorageKey && aliasLookupKeys.length === 0) return false;
    try {
      const storage = typeof window !== "undefined" ? window.localStorage : null;
      const storeKeysToCheck = progressStorageKey === APTITUDE_PROGRESS_STORAGE_KEY
        ? [APTITUDE_PROGRESS_STORAGE_KEY]
        : Array.from(new Set([progressStorageKey, PRACTICE_PROGRESS_STORAGE_KEY, DA_PROGRESS_STORAGE_KEY, UGCNET_PROGRESS_STORAGE_KEY]));

      const isEntryAttempted = (entry) => {
        if (!entry) return false;
        const attempts = Number(entry.attempts || entry.attemptsCount || 0);
        return (
          attempts > 0 ||
          entry.correct === true ||
          entry.isSolved ||
          (Array.isArray(entry.history) && entry.history.length > 0)
        );
      };

      for (const storeKey of storeKeysToCheck) {
        const progress = readPracticeProgress(storage, storeKey);
        if (!progress || typeof progress !== "object") continue;
        for (const uid of aliasLookupKeys) {
          if (isEntryAttempted(progress[uid])) {
            return true;
          }
        }
      }
    } catch (_) {}
    return false;
  }, [result, isSolved, targetStorageKey, aliasLookupKeys, progressStorageKey]);

  const isMta = useMemo(
    () => isMtaQuestion(question, answerRecord),
    [question, answerRecord]
  );

  const unlockDetailedSolutions = Boolean(filters?.unlockDetailedSolutions);
  const isUnlocked = isMta || hasAttempted || unlockDetailedSolutions;

  const solutionLink = useMemo(() => {
    if (passedSolutionLink) {
      return passedSolutionLink;
    }
    return getQuestionSolutionLink(question);
  }, [passedSolutionLink, question]);

  const isInteractive = Boolean(
    answerRecord && ["MCQ", "MSQ", "NAT", "MULTI_NAT", "MULTI_BLANK_NAT"].includes(answerRecord.type)
  );

  const answerOptions = useMemo(() => {
    if (!answerRecord) return [];
    if (Array.isArray(answerRecord.options) && answerRecord.options.length > 0) {
      return answerRecord.options;
    }
    const extracted = QuestionService.getNormalizedOptions(question);
    if (Array.isArray(extracted) && extracted.length > 0) {
      return extracted.map((opt) => opt.label);
    }
    if (["MCQ", "MSQ"].includes(answerRecord.type)) {
      return ["A", "B", "C", "D"];
    }
    return [];
  }, [answerRecord, question]);

  const isTrueFalse = useMemo(() => {
    if (answerRecord?.type !== "NAT") {
      return false;
    }
    const yearMatch = String(question?.year || question?.yearSetKey || question?.title || "").match(/\b(19\d\d|20\d\d)\b/);
    const examYear = yearMatch ? parseInt(yearMatch[1], 10) : null;
    if (examYear && examYear > 1994) {
      return false;
    }
    const ansStr = String(answerRecord?.answer ?? "").trim();
    const isBinaryAnswer = ansStr === "0" || ansStr === "1";
    if (answerRecord && !isBinaryAnswer) {
      return false;
    }
    const tags = question?.tags || [];
    return Array.isArray(tags) && tags.some((t) => String(t || "").toLowerCase().trim() === "true-false");
  }, [question, answerRecord]);

  useEffect(() => {
    setMcqSelection("");
    setMsqSelection([]);
    setNatInput("");
    setMultiNatInputs(Array(blankCount).fill(""));
    setResult(null);
    questionOpenedAtRef.current = Date.now();
  }, [questionProgressId, question.question_uid, blankCount]);

  const evaluateSubmission = useCallback(() => {
    if (!isInteractive || !answerRecord) return;

    let payload = null;
    if (answerRecord.type === "MCQ") payload = mcqSelection;
    if (answerRecord.type === "MSQ") payload = msqSelection;
    if (answerRecord.type === "NAT") payload = natInput;
    if (isMultiNat) {
      payload = multiNatInputs.map((val) => {
        const trimmed = String(val ?? "").trim();
        return trimmed === "" ? "" : Number(trimmed);
      });
    }

    const evaluation = evaluateAnswer(answerRecord, payload);
    setResult(evaluation);

    if (evaluation.correct && !isSolved && questionProgressId) {
      toggleSolved(question);
    }

    const submittedAt = new Date();

    recordPracticeAttempt({
      storageKey: targetStorageKey,
      question,
      evaluation,
      correct: evaluation?.correct === true,
      type: answerRecord?.type || question?.type || "",
      input: payload,
      submittedAt: submittedAt.toISOString(),
      durationMs: submittedAt.getTime() - questionOpenedAtRef.current,
      progressStorageKey,
    });
    enqueueChange("SOLVE", {
      questionUid: targetStorageKey,
      evaluation,
      submittedAt: submittedAt.toISOString(),
    });
  }, [
    isInteractive,
    answerRecord,
    mcqSelection,
    msqSelection,
    natInput,
    isMultiNat,
    multiNatInputs,
    isSolved,
    questionProgressId,
    toggleSolved,
    question,
    storageKey,
  ]);

  const triggerHaptic = (duration = 15) => {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      try {
        navigator.vibrate(duration);
      } catch (_) {}
    }
  };

  const handleToggleSolved = useCallback(() => {
    if (isStatusActionDisabled) return;
    triggerHaptic();
    toggleSolved(question);
  }, [isStatusActionDisabled, question, toggleSolved]);

  const handleToggleBookmark = useCallback(() => {
    if (isStatusActionDisabled) return;
    triggerHaptic();
    toggleBookmark(question);
  }, [isStatusActionDisabled, question, toggleBookmark]);

  const handleMcqSelect = (option) => {
    triggerHaptic();
    setMcqSelection(option);
    setResult(null);
  };

  const handleMsqToggle = (option, checked) => {
    triggerHaptic();
    if (checked) {
      setMsqSelection((prev) => [...prev, option]);
    } else {
      setMsqSelection((prev) => prev.filter((item) => item !== option));
    }
    setResult(null);
  };

  const handleNatChange = (e) => {
    setNatInput(e.target.value);
    setResult(null);
  };

  const handleMultiNatChange = (index, value) => {
    setMultiNatInputs((prev) => {
      const next = [...prev];
      while (next.length <= index) next.push("");
      next[index] = value;
      return next;
    });
    setResult(null);
  };

  const hasValidInput = useMemo(() => {
    if (!answerRecord) return false;
    if (answerRecord.type === "MCQ") return !!mcqSelection;
    if (answerRecord.type === "MSQ") return msqSelection.length > 0;
    if (answerRecord.type === "NAT") return !!natInput.trim();
    if (isMultiNat) {
      return (
        blankCount > 0 &&
        multiNatInputs.length === blankCount &&
        multiNatInputs.every((val) => {
          const trimmed = String(val ?? "").trim();
          return trimmed !== "" && Number.isFinite(Number(trimmed));
        })
      );
    }
    return false;
  }, [answerRecord, mcqSelection, msqSelection, natInput, isMultiNat, blankCount, multiNatInputs]);

  // --- Toast State ---
  const [toastMessage, setToastMessage] = useState("Link copied!");
  const [toastVisible, setToastVisible] = useState(false);
  const toastTimeoutRef = useRef(null);

  const showToast = useCallback((msg = "Link copied!") => {
    if (toastTimeoutRef.current) {
      clearTimeout(toastTimeoutRef.current);
    }
    setToastMessage(msg);
    setToastVisible(true);
    toastTimeoutRef.current = setTimeout(() => setToastVisible(false), 2500);
  }, []);

  const reportIssueUrl = useMemo(() => {
    return buildReportIssueUrl(question, questionProgressId);
  }, [question, questionProgressId]);

  const fallbackCopyToClipboard = (text) => {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    textarea.style.top = "-9999px";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    try {
      document.execCommand("copy");
    } catch (_) {
      // Silently fail
    }
    document.body.removeChild(textarea);
  };

  const handleShare = useCallback(async () => {
    const questionId = question.question_uid || "";
    if (!questionId) return;

    const solvePath = buildSolvePath(questionId);
    const url = `${window.location.origin}${solvePath}`;
    const shareTitle = question.title || `GATE Question ${questionId}`;

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: shareTitle,
          text: "Practice this GATE question on GateQA:",
          url,
        });
        trackEvent("share_question_native", { question_uid: questionId });
        return;
      } catch (err) {
        if (err.name === "AbortError") return;
      }
    }

    const triggerShareToast = () => {
      showToast("Link copied!");
      trackEvent("share_question", { question_uid: questionId });
    };

    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      navigator.clipboard.writeText(url).then(triggerShareToast).catch(() => {
        fallbackCopyToClipboard(url);
        triggerShareToast();
      });
    } else {
      fallbackCopyToClipboard(url);
      triggerShareToast();
    }
  }, [question, showToast]);

  // --- Keyboard Shortcuts ---
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (isEditableTarget(event.target)) {
        if (event.key === "Enter" && event.target.tagName === "INPUT" && isInteractive && hasValidInput) {
          event.preventDefault();
          evaluateSubmission();
        }
        return;
      }

      if (shouldIgnorePlainShortcut(event)) {
        return;
      }

      const shortcutKey = getShortcutKey(event);

      if (shortcutKey === "s") {
        event.preventDefault();
        if (isInteractive && hasValidInput) {
          evaluateSubmission();
        }
        return;
      }

      if (shortcutKey === "m") {
        event.preventDefault();
        if (!isStatusActionDisabled) {
          handleToggleSolved();
        }
        return;
      }

      if (shortcutKey === "b") {
        event.preventDefault();
        if (!isStatusActionDisabled) {
          handleToggleBookmark();
        }
        return;
      }

      if (shortcutKey === "l") {
        event.preventDefault();
        handleShare();
        return;
      }

      if (answerRecord && answerRecord.type === "MCQ") {
        const keyIndex = ["1", "2", "3", "4"].indexOf(shortcutKey);
        if (keyIndex !== -1 && keyIndex < answerOptions.length) {
          event.preventDefault();
          handleMcqSelect(answerOptions[keyIndex]);
        }
      }

      if (answerRecord && answerRecord.type === "MSQ") {
        const keyIndex = ["1", "2", "3", "4"].indexOf(shortcutKey);
        if (keyIndex !== -1 && keyIndex < answerOptions.length) {
          event.preventDefault();
          const opt = answerOptions[keyIndex];
          handleMsqToggle(opt, !msqSelection.includes(opt));
        }
      }

      if (isTrueFalse) {
        if (shortcutKey === "1" || shortcutKey === "t") {
          event.preventDefault();
          setNatInput("1");
          setResult(null);
        } else if (shortcutKey === "0" || shortcutKey === "f") {
          event.preventDefault();
          setNatInput("0");
          setResult(null);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    answerRecord,
    answerOptions,
    evaluateSubmission,
    handleShare,
    handleToggleBookmark,
    handleToggleSolved,
    hasValidInput,
    isInteractive,
    isStatusActionDisabled,
    isTrueFalse,
    msqSelection,
  ]);

  // --- Render Logic for Input Section ---
  const renderInputSection = () => {
    if (!questionIdentity.hasIdentity) {
      return (
        <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 text-sm text-amber-900 dark:text-amber-200">
          Missing question identity.
        </div>
      );
    }

    if (!answerRecord && !isMta) {
      return (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 dark:bg-amber-950/30 p-4 text-amber-950 dark:text-amber-100">
          <p className="text-sm font-semibold">Answer unavailable</p>
          <p className="mt-2 text-sm leading-6 text-amber-900 dark:text-amber-200">
            This question does not have a verified answer in the current bank yet. You can still bookmark it, share it, or report the gap for review.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href={reportIssueUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[40px] items-center rounded-xl border border-amber-300 bg-[color:var(--color-surface)] px-4 py-2 text-sm font-semibold text-amber-900 dark:text-amber-200 transition hover:bg-amber-100 dark:hover:bg-amber-950/50 focus:outline-none focus:ring-2 focus:ring-amber-500"
            >
              Report this question
            </a>
          </div>
        </div>
      );
    }

    if (isMta || (answerRecord && ["UNSUPPORTED", "SUBJECTIVE", "AMBIGUOUS", "MTA", "MARKS_TO_ALL"].includes(answerRecord.type))) {
      let colorClass = "border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] text-[color:var(--color-text)]";
      let message = "Refer to standard solution.";

      if (isMta) {
        colorClass = "border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200";
        message = MTA_EXPLANATION_TEXT;
      } else if (answerRecord?.type === "UNSUPPORTED") {
        colorClass = "border-amber-300 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200";
        message = "Non-standard format.";
      } else if (answerRecord?.type === "SUBJECTIVE") {
        colorClass = "border-purple-300 bg-purple-50 dark:bg-purple-950/30 text-purple-900 dark:text-purple-200";
        message = "Subjective answer.";
      } else if (answerRecord?.type === "AMBIGUOUS") {
        colorClass = "border-orange-300 bg-orange-50 dark:bg-orange-950/30 text-orange-900 dark:text-orange-200";
        message = "Ambiguous question.";
      }

      return (
        <div className="flex flex-col gap-3">
          {isMta && (
            <div className="flex">
              <span
                className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 ring-emerald-600/20"
                title={MTA_EXPLANATION_TEXT}
              >
                MTA
              </span>
            </div>
          )}
          <div className={`rounded-xl border p-3.5 ${colorClass}`}>
            <div className="text-sm font-medium leading-relaxed">{message}</div>
          </div>
        </div>
      );
    }

    // Standard Interaction (MCQ, MSQ, NAT)
    return (
      <div className="flex flex-col gap-3">
        {/* Question Type Badge */}
        <div className="flex">
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
              answerRecord.type === "NAT" || isMultiNat
                ? "bg-[color:var(--color-purple-soft)] text-[color:var(--color-purple-text)] ring-[color:var(--color-purple-border)]"
                : answerRecord.type === "MSQ"
                ? "bg-[color:var(--color-warning-soft)] text-[color:var(--color-warning-text)] ring-[color:var(--color-warning-border)]"
                : "bg-[color:var(--color-info-soft)] text-[color:var(--color-info-text)] ring-[color:var(--color-info-border)]"
            }`}
          >
            {isMultiNat ? "Multi-NAT" : answerRecord.type}
          </span>
        </div>

        {/* Input Interface */}
        <div className="w-full">
          {answerRecord.type === "MCQ" && (
            <div className="flex flex-wrap gap-2">
              {answerOptions.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => handleMcqSelect(option)}
                  className={`flex-1 min-h-[44px] rounded-xl border px-3 py-2 text-center text-sm font-medium transition ${
                    mcqSelection === option
                      ? "border-sky-600 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 font-semibold ring-2 ring-sky-500/20"
                      : "border-[color:var(--color-border)] bg-[color:var(--color-surface)] text-[color:var(--color-text)] hover:bg-[color:var(--color-surface-muted)]"
                  }`}
                >
                  {option}
                </button>
              ))}
            </div>
          )}

          {answerRecord.type === "MSQ" && (
            <div className="flex flex-wrap gap-2">
              {answerOptions.map((option) => (
                <label
                  key={option}
                  className={`flex-1 min-h-[44px] flex items-center justify-center gap-2 rounded-xl border px-3 py-2 cursor-pointer transition ${
                    msqSelection.includes(option)
                      ? "border-sky-600 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 font-semibold ring-2 ring-sky-500/20"
                      : "border-[color:var(--color-border)] bg-[color:var(--color-surface)] text-[color:var(--color-text)] hover:bg-[color:var(--color-surface-muted)]"
                  }`}
                >
                  <input
                    type="checkbox"
                    className="hidden"
                    checked={msqSelection.includes(option)}
                    onChange={(event) => handleMsqToggle(option, event.target.checked)}
                  />
                  {option}
                </label>
              ))}
            </div>
          )}

          {answerRecord.type === "NAT" && (
            <div>
              {isTrueFalse ? (
                <div className="flex gap-2">
                  {[
                    { label: "TRUE", value: "1" },
                    { label: "FALSE", value: "0" },
                  ].map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => {
                        setNatInput(option.value);
                        setResult(null);
                      }}
                      className={`flex-1 min-h-[44px] rounded-xl border px-3 py-2 text-center text-sm font-medium transition ${
                        natInput === option.value
                          ? "border-sky-600 bg-sky-600 text-white font-semibold"
                          : "border-[color:var(--color-border)] bg-[color:var(--color-surface)] text-[color:var(--color-text)] hover:bg-[color:var(--color-surface-muted)]"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              ) : (
                <input
                  type="text"
                  value={natInput}
                  onChange={handleNatChange}
                  placeholder="Enter numeric answer"
                  aria-keyshortcuts="Enter"
                  className="w-full min-h-[44px] rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-4 py-2.5 text-base sm:text-sm text-[color:var(--color-text)] placeholder:text-[color:var(--color-text-muted)] focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              )}
            </div>
          )}

          {isMultiNat && (
            <div className="flex flex-col gap-3">
              <div className="text-xs font-medium text-[color:var(--color-text-muted)]">
                {`Enter numeric answers for each blank in order (all ${blankCount} blanks required):`}
              </div>
              <div className="flex flex-col gap-3.5">
                {Array.from({ length: blankCount }).map((_, idx) => {
                  const label = multiNatLabels[idx] || `Blank ${idx + 1}`;
                  const unit = multiNatUnits[idx];
                  const val = multiNatInputs[idx] ?? "";
                  const hasEval = Boolean(result && result.status === "evaluated");
                  const partEval = hasEval ? evaluateMultiNatPart(answerRecord, idx, val) : null;
                  const isPartCorrect = partEval?.correct;

                  return (
                    <div key={idx} className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-baseline gap-1">
                          <label
                            htmlFor={`multi-nat-input-${idx}`}
                            className="text-xs font-semibold uppercase tracking-wider text-[color:var(--color-text-muted)]"
                          >
                            {label}
                          </label>
                          {unit && (
                            <span className="text-[11px] font-normal lowercase tracking-normal text-[color:var(--color-text-muted)]">
                              ({unit})
                            </span>
                          )}
                        </div>
                        {hasEval && (
                          <span
                            data-testid={`multi-nat-status-${idx}`}
                            className={`text-xs font-semibold ${
                              isPartCorrect
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            {isPartCorrect ? "✓ Correct" : "✗ Incorrect"}
                          </span>
                        )}
                      </div>
                      <input
                        id={`multi-nat-input-${idx}`}
                        type="text"
                        inputMode="numeric"
                        value={val}
                        onChange={(e) => handleMultiNatChange(idx, e.target.value)}
                        placeholder={`Enter numeric answer for ${label}${unit ? ` (in ${unit})` : ""}`}
                        className={`w-full min-h-[44px] rounded-xl border px-4 py-2.5 text-base sm:text-sm text-[color:var(--color-text)] placeholder:text-[color:var(--color-text-muted)] focus:outline-none focus:ring-2 ${
                          hasEval
                            ? isPartCorrect
                              ? "border-emerald-500 bg-emerald-50/30 dark:bg-emerald-950/20 focus:border-emerald-500 focus:ring-emerald-500"
                              : "border-rose-500 bg-rose-50/30 dark:bg-rose-950/20 focus:border-rose-500 focus:ring-rose-500"
                            : "border-[color:var(--color-border)] bg-[color:var(--color-surface)] focus:border-sky-500 focus:ring-sky-500"
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  // --- Render Helpers ---

  const renderSubmitButton = (additionalClasses = "") => (
    <button
      type="button"
      disabled={!isInteractive || !hasValidInput}
      aria-keyshortcuts="S Enter"
      className={`min-h-[44px] px-6 rounded-xl font-bold text-sm shadow-sm transition flex items-center justify-center ${
        !isInteractive || !hasValidInput
          ? "border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] text-[color:var(--color-text-muted)] cursor-not-allowed opacity-60"
          : "bg-[color:var(--color-primary)] text-white hover:bg-[color:var(--color-primary-hover)]"
      } ${additionalClasses}`}
      onClick={evaluateSubmission}
    >
      {result ? "Submit Again" : "Submit Answer"}
    </button>
  );

  const renderNextButton = (additionalClasses = "") => (
    <button
      type="button"
      disabled={!canMoveNext || typeof onNextQuestion !== "function"}
      onClick={onNextQuestion}
      aria-keyshortcuts="ArrowRight"
      className={`min-h-[44px] px-6 rounded-xl font-bold text-sm shadow-sm transition flex items-center justify-center ${
        !canMoveNext || typeof onNextQuestion !== "function"
          ? "border border-[color:var(--color-border)] text-[color:var(--color-text-muted)] bg-[color:var(--color-surface-muted)] opacity-50 cursor-not-allowed"
          : "bg-[color:var(--color-primary)] text-white hover:bg-[color:var(--color-primary-hover)]"
      } ${additionalClasses}`}
    >
      Next &rarr;
    </button>
  );

  const renderPreviousButton = (additionalClasses = "") => (
    <button
      type="button"
      disabled={!canMovePrevious}
      onClick={onPreviousQuestion || goBack}
      aria-keyshortcuts="ArrowLeft"
      className={`min-h-[44px] px-6 rounded-xl font-bold text-sm shadow-sm transition flex items-center justify-center ${
        !canMovePrevious
          ? "border border-[color:var(--color-border)] text-[color:var(--color-text-muted)] bg-[color:var(--color-surface-muted)] opacity-50 cursor-not-allowed"
          : "border border-[color:var(--color-border)] text-[color:var(--color-text)] bg-[color:var(--color-surface)] hover:bg-[color:var(--color-surface-muted)]"
      } ${additionalClasses}`}
    >
      &larr; Previous
    </button>
  );

  const handleToggleDetailedSolution = useCallback(() => {
    if (!isUnlocked) {
      showToast("Please attempt the question at least once to view the detailed solution.");
      return;
    }
    if (typeof onToggleDetailedSolution === "function") {
      const willOpen = !isDetailedSolutionOpen;
      onToggleDetailedSolution();
      if (willOpen) {
        setTimeout(() => {
          if (typeof document !== "undefined" && typeof document.getElementById === "function") {
            const el = document.getElementById("detailed-solution-section");
            if (el && typeof el.scrollIntoView === "function") {
              el.scrollIntoView({ behavior: "smooth", block: "start" });
            }
          }
        }, 100);
      }
    }
  }, [isUnlocked, isDetailedSolutionOpen, onToggleDetailedSolution, showToast]);

  const renderDetailedSolutionButton = (additionalClasses = "") => {
    if (!hasDetailedSol) return null;

    return (
      <button
        type="button"
        onClick={handleToggleDetailedSolution}
        title={
          isUnlocked
            ? isDetailedSolutionOpen
              ? "Hide Detailed Solution"
              : "View Detailed Solution"
            : "Attempt the question at least once to view the detailed solution"
        }
        aria-label={
          isDetailedSolutionOpen
            ? "Hide Detailed Solution"
            : "Detailed Solution"
        }
        aria-expanded={isDetailedSolutionOpen}
        className={`min-h-[44px] px-4 sm:px-5 rounded-xl border font-bold text-sm shadow-sm transition flex items-center justify-center gap-2 select-none ${
          isDetailedSolutionOpen
            ? "border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] text-[color:var(--color-text)] shadow-inner"
            : isUnlocked
            ? "border-[color:var(--color-border)] bg-[color:var(--color-surface)] text-[color:var(--color-text)] hover:bg-[color:var(--color-surface-muted)]"
            : "border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] text-[color:var(--color-text-muted)] hover:text-[color:var(--color-text)]"
        } ${additionalClasses}`}
      >
        <FaBookOpen className="text-sm shrink-0" />
        <span>{isDetailedSolutionOpen ? "Hide Solution" : "Detailed Solution"}</span>
        {!isUnlocked && (
          <FaLock className="text-xs text-amber-500 shrink-0 ml-0.5" />
        )}
      </button>
    );
  };

  const renderSolutionButton = (additionalClasses = "") => {
    const isSpecialAptitude = isSpecialAptitudeQuestion(question);
    const fallbackSearchLink = !isSpecialAptitude && !solutionLink
      ? getGateOverflowSearchUrl(question)
      : null;
    const targetLink = solutionLink || fallbackSearchLink;

    if (targetLink) {
      return (
        <a
          href={targetLink}
          target="_blank"
          rel="noopener noreferrer"
          className={`min-h-[44px] px-6 rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] text-[color:var(--color-text)] font-bold text-sm shadow-sm hover:bg-[color:var(--color-surface)] transition flex items-center justify-center ${additionalClasses}`}
        >
          Solution
        </a>
      );
    }
    return (
      <button
        type="button"
        disabled
        aria-label="Solution unavailable"
        title="Solution unavailable"
        className={`min-h-[44px] px-6 rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] text-[color:var(--color-text-muted)] font-bold text-sm shadow-sm flex items-center justify-center cursor-not-allowed opacity-50 ${additionalClasses}`}
      >
        Solution
      </button>
    );
  };

  const renderIconTray = (containerClasses = "") => (
    <div className={`flex items-center gap-3 ${containerClasses}`}>
      {/* 1. Mark as Solved */}
      <button
        type="button"
        disabled={isStatusActionDisabled}
        onClick={handleToggleSolved}
        aria-keyshortcuts="M"
        title={isSolved ? "Mark as Unsolved" : "Mark as Solved"}
        aria-label={isSolved ? "Mark question as unsolved" : "Mark question as solved"}
        aria-pressed={isSolved}
        className={`w-11 h-11 rounded-full border-2 transition duration-150 flex items-center justify-center hover:scale-105 ${
          isStatusActionDisabled
            ? "border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] text-[color:var(--color-text-muted)] cursor-not-allowed opacity-50"
            : isSolved
            ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 shadow-sm"
            : "border-[color:var(--color-border)] bg-[color:var(--color-surface)] text-[color:var(--color-text-muted)] hover:border-emerald-300 hover:text-emerald-500"
        }`}
      >
        <FaCheck className="text-[18px]" />
      </button>

      {/* 2. Bookmark */}
      <button
        type="button"
        disabled={isStatusActionDisabled}
        onClick={handleToggleBookmark}
        aria-keyshortcuts="B"
        title={isBookmarked ? "Remove Bookmark" : "Bookmark Question"}
        aria-label={isBookmarked ? "Remove question bookmark" : "Bookmark question"}
        aria-pressed={isBookmarked}
        className={`w-11 h-11 rounded-full border-2 transition duration-150 flex items-center justify-center hover:scale-105 ${
          isStatusActionDisabled
            ? "border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] text-[color:var(--color-text-muted)] cursor-not-allowed opacity-50"
            : isBookmarked
            ? "border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 shadow-sm"
            : "border-[color:var(--color-border)] bg-[color:var(--color-surface)] text-[color:var(--color-text-muted)] hover:border-amber-300 hover:text-amber-500"
        }`}
      >
        {isBookmarked ? <FaStar className="text-[18px]" /> : <FaRegStar className="text-[18px]" />}
      </button>

      {/* 4. Share */}
      <button
        type="button"
        onClick={handleShare}
        title="Share Question Link"
        aria-label="Copy question link"
        aria-keyshortcuts="L"
        className="w-11 h-11 rounded-full border-2 border-[color:var(--color-border)] bg-[color:var(--color-surface)] text-[color:var(--color-text-muted)] transition duration-150 flex items-center justify-center hover:scale-105 hover:border-sky-300 hover:text-sky-600 dark:hover:text-sky-400"
      >
        <FaLink className="text-[18px]" />
      </button>

      <a
        href={reportIssueUrl}
        target="_blank"
        rel="noopener noreferrer"
        title="Report a bad question"
        aria-label="Report a bad question via Google Form"
        className="w-11 h-11 rounded-full border-2 border-rose-200 dark:border-rose-900/40 bg-rose-50 dark:bg-rose-950/30 text-rose-400 hover:border-rose-300 hover:text-rose-600 transition duration-150 flex items-center justify-center hover:scale-105"
      >
        <FaFlag className="text-[16px]" />
      </a>
    </div>
  );

  return (
    <div className="mt-6 border-t border-[color:var(--color-border)] pt-6">
      <div className="mb-6">
        {renderInputSection()}

        {answerRecord?.is_defective && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 p-2.5 text-xs text-amber-900 dark:text-amber-200 font-medium">
            Defective Question Notice: {answerRecord?.defective_reason || "None of the provided options is correct. This question is excluded from scoring."}
          </div>
        )}

        {result && (
          <div
            role="alert"
            aria-live="assertive"
            className={`mt-3 rounded-xl p-3 text-center text-sm font-semibold border ${
              result.status === "excluded"
                ? "border-amber-300 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200"
                : result.correct
                ? "border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300"
                : "border-rose-200 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300"
            }`}
          >
            {result.status === "excluded"
              ? (result.reason && result.reason !== "defective_question" ? result.reason : "Defective question: No option is correct (Excluded from scoring)")
              : result.status === "invalid_input"
              ? "Invalid Input"
              : result.correct
              ? "Correct!"
              : "Incorrect"}
          </div>
        )}
      </div>

      <div className="mt-8 border-t border-[color:var(--color-border)] px-2 pt-4">
        <div className="hidden items-center justify-between md:flex">
          <div className="flex items-center gap-2">
            {renderSubmitButton()}
            {renderIconTray()}
          </div>
          <div className="flex items-center gap-2">
            {renderDetailedSolutionButton()}
            <AskAIButton question={question} onNotification={showToast} />
            {renderPreviousButton()}
            {renderNextButton()}
          </div>
        </div>

        <div className="flex flex-col gap-3 md:hidden">
          <div>
            {renderSubmitButton("w-full")}
          </div>

          {hasDetailedSol && (
            <div>
              {renderDetailedSolutionButton("w-full")}
            </div>
          )}

          <div>
            <AskAIButton question={question} onNotification={showToast} isMobile className="w-full" />
          </div>

          <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[color:var(--color-border)]">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                disabled={isStatusActionDisabled}
                onClick={handleToggleSolved}
                title={isSolved ? "Mark as Unsolved" : "Mark as Solved"}
                aria-label={isSolved ? "Mark question as unsolved" : "Mark question as solved"}
                aria-pressed={isSolved}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3 rounded-lg border text-xs font-semibold transition ${
                  isStatusActionDisabled
                    ? "border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] text-[color:var(--color-text-muted)] cursor-not-allowed opacity-50"
                    : isSolved
                    ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400"
                    : "border-[color:var(--color-border)] bg-[color:var(--color-surface)] text-[color:var(--color-text-muted)] hover:text-[color:var(--color-text)]"
                }`}
              >
                <FaCheck className="text-xs" />
                <span>{isSolved ? "Solved" : "Mark Solved"}</span>
              </button>

              {onOpenNotes && (
                <button
                  type="button"
                  onClick={onOpenNotes}
                  title={hasNote ? "View personal note" : "Add personal note"}
                  aria-label={hasNote ? "View personal note" : "Add personal note"}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3 rounded-lg border text-xs font-semibold transition ${
                    hasNote
                      ? "border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400"
                      : "border-[color:var(--color-border)] bg-[color:var(--color-surface)] text-[color:var(--color-text-muted)] hover:text-[color:var(--color-text)]"
                  }`}
                >
                  <FaStickyNote className="text-xs" />
                  <span>{hasNote ? "Note" : "Add Note"}</span>
                </button>
              )}
            </div>

            <a
              href={reportIssueUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Report an issue with this question"
              aria-label="Report an issue via Google Form"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3 rounded-lg border border-rose-200 dark:border-rose-900/40 bg-rose-50 dark:bg-rose-950/30 text-rose-500 hover:text-rose-700 text-xs font-semibold transition shrink-0"
            >
              <FaFlag className="text-xs" />
              <span>Report</span>
            </a>
          </div>
        </div>
      </div>

      {isStatusActionDisabled && (
        <p className="mt-3 text-xs text-amber-700 dark:text-amber-400 text-center">
          Progress status is unavailable for this question identifier.
        </p>
      )}

      <Toast message={toastMessage} visible={toastVisible} />
    </div>
  );
}
