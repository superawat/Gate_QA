import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useInRouterContext } from "react-router-dom";
import {
  FiAlertCircle,
  FiAward,
  FiCheckCircle,
  FiChevronDown,
  FiChevronUp,
  FiClock,
  FiExternalLink,
  FiMinusCircle,
  FiXCircle,
} from "react-icons/fi";
import { MathContent, MathRuntimeProvider } from "../Math/MathRuntime";
import DetailedSolutionView from "../QuestionDetail/DetailedSolutionView";
import { AnswerService } from "../../services/AnswerService";
import { AptitudeQuestionService } from "../../services/AptitudeQuestionService";
import { BranchQuestionService } from "../../services/BranchQuestionService";
import { DaQuestionService } from "../../services/DaQuestionService";
import { IsroQuestionService } from "../../services/IsroQuestionService";
import { UgcnetQuestionService } from "../../services/UgcnetQuestionService";
import { QuestionService } from "../../services/QuestionService";
import { formatCodeSnippets, formatInlineCode } from "../../utils/codeSnippet";
import { getQuestionTrack, isDaQuestion, isIsroQuestion, isUgcnetQuestion } from "../../utils/examTrack";
import { normalizeHtmlAssetUrls } from "../../utils/htmlAssets";
import { sanitizeQuestionHtml } from "../../utils/htmlSanitizer";
import { cleanLatexHtml } from "../../utils/latexClean";
import {
  formatExpectedAnswer,
  formatMockResponse,
  formatMockTimeSpent,
  getMockQuestionOptions,
} from "../../utils/mockTest";
import { buildSolvePath } from "../../utils/routes";
import { stripEmbeddedOptions } from "../../utils/stripEmbeddedOptions";

const STATUS_META = {
  incorrect: {
    label: "Incorrect",
    badgeClass: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300",
    scoreClass: "text-rose-700 dark:text-rose-300",
    icon: FiXCircle,
  },
  unanswered: {
    label: "Unanswered",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300",
    scoreClass: "text-slate-600 dark:text-slate-400",
    icon: FiMinusCircle,
  },
  correct: {
    label: "Correct",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300",
    scoreClass: "text-emerald-700 dark:text-emerald-300",
    icon: FiCheckCircle,
  },
  bonus: {
    label: "Awarded to all",
    badgeClass: "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-300",
    scoreClass: "text-sky-700 dark:text-sky-300",
    icon: FiAward,
  },
  excluded: {
    label: "Excluded",
    badgeClass: "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
    scoreClass: "text-slate-600 dark:text-slate-400",
    icon: FiAlertCircle,
  },
};

const stripHtmlToPlainText = (html = "") => (
  String(html || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim()
);

const formatScoreDelta = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric === 0) return "0";
  const rounded = Number(numeric.toFixed(2));
  return rounded > 0 ? `+${rounded}` : String(rounded);
};

const formatDisplayAnswer = (response, type, isTrueFalse = false) => {
  const formatted = formatMockResponse(response, type);
  if (isTrueFalse) {
    if (formatted === "1") return "TRUE";
    if (formatted === "0") return "FALSE";
  }
  return formatted;
};

const formatDisplayExpected = (answerRecord, isTrueFalse = false) => {
  const formatted = formatExpectedAnswer(answerRecord);
  if (isTrueFalse) {
    if (formatted === "1") return "TRUE";
    if (formatted === "0") return "FALSE";
  }
  return formatted;
};

const buildCorrectOptionSet = (answerRecord = null) => {
  const set = new Set();
  const type = String(answerRecord?.type || "").trim().toUpperCase();
  if (type === "MCQ") {
    if (Array.isArray(answerRecord?.answer)) {
      answerRecord.answer.forEach((v) => {
        const token = String(v || "").trim().toUpperCase();
        if (token) set.add(token);
      });
    } else {
      const token = String(answerRecord?.answer || "").trim().toUpperCase();
      if (token) set.add(token);
    }
  } else if (type === "MSQ") {
    const values = Array.isArray(answerRecord?.answer)
      ? answerRecord.answer
      : String(answerRecord?.answer || "").split(/[\s,;|]+/);
    values.forEach((v) => {
      const token = String(v || "").trim().toUpperCase();
      if (token) set.add(token);
    });
  }
  return set;
};

const resolveQuestionByUidSync = (uid = "") => {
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

const resolveBranchTrackFromQuestionOrUid = (target = null, targetUid = "") => {
  const explicitTrack = getQuestionTrack(target);
  if (["ec", "ee", "me", "ce"].includes(explicitTrack)) {
    return explicitTrack;
  }
  const match = String(targetUid || "").match(/^(?:pp:)?(ec|ee|me|ce):/i);
  return match ? match[1].toLowerCase() : "";
};

const hydrateQuestionDetailForUid = async (question = null, uid = "") => {
  const target = question || resolveQuestionByUidSync(uid) || { question_uid: uid };
  const targetUid = String(target?.question_uid || uid || "").trim();
  if (!targetUid) return target;

  if (!AnswerService.loaded && typeof AnswerService.init === "function") {
    try {
      await AnswerService.init();
    } catch {
      // Non-fatal: embedded/service answers may still resolve on detail records.
    }
  }

  if (targetUid.startsWith("APT-")) {
    if (!AptitudeQuestionService.loaded && typeof AptitudeQuestionService.init === "function") {
      await AptitudeQuestionService.init();
    }
    const indexed = AptitudeQuestionService.getQuestionByUid?.(targetUid) || target;
    return await AptitudeQuestionService.ensureQuestionDetail?.(indexed) || indexed;
  }

  if (isDaQuestion(target) || targetUid.startsWith("da:")) {
    if (!DaQuestionService.loaded && typeof DaQuestionService.init === "function") {
      await DaQuestionService.init();
    }
    return await DaQuestionService.ensureQuestionDetail?.(target) || target;
  }

  if (isIsroQuestion(target) || targetUid.startsWith("isro:")) {
    if (!IsroQuestionService.loaded && typeof IsroQuestionService.init === "function") {
      await IsroQuestionService.init();
    }
    return await IsroQuestionService.ensureQuestionDetail?.(target) || target;
  }

  if (isUgcnetQuestion(target) || targetUid.startsWith("ugcnet:")) {
    if (!UgcnetQuestionService.loaded && typeof UgcnetQuestionService.init === "function") {
      await UgcnetQuestionService.init();
    }
    return await UgcnetQuestionService.ensureQuestionDetail?.(target) || target;
  }

  const branchTrack = resolveBranchTrackFromQuestionOrUid(target, targetUid);
  if (branchTrack || targetUid.startsWith("pp:")) {
    const resolvedTrack = branchTrack || getQuestionTrack(target);
    if (resolvedTrack && !BranchQuestionService.isLoaded?.(resolvedTrack) && typeof BranchQuestionService.init === "function") {
      await BranchQuestionService.init(resolvedTrack);
    }
    const indexed = BranchQuestionService.getQuestionByUid?.(targetUid) || target;
    return await BranchQuestionService.ensureQuestionDetail?.(indexed) || indexed;
  }

  if (!QuestionService.loaded && typeof QuestionService.init === "function") {
    await QuestionService.init();
  }
  const indexed = QuestionService.getQuestionByUid?.(targetUid) || target;
  if (typeof QuestionService.ensureQuestionDetail === "function") {
    return await QuestionService.ensureQuestionDetail(indexed) || indexed;
  }
  return indexed;
};

const PracticeLink = ({ uid, className, children }) => {
  const inRouter = useInRouterContext();
  const href = buildSolvePath(uid);
  if (!inRouter) {
    return (
      <a href={href} className={className}>
        {children}
      </a>
    );
  }
  return (
    <Link to={href} className={className}>
      {children}
    </Link>
  );
};

const formatDisplayOutcomeLabel = (label = "", fallbackIndex = 0) => {
  const match = String(label || "").match(/^([A-Z]+)-(\d+)$/);
  if (match && Number(match[2]) >= 100000) {
    return `Q${fallbackIndex + 1}`;
  }
  return label || `Q${fallbackIndex + 1}`;
};

const hasRecordedResponse = (response) => {
  if (response === undefined || response === null) return false;
  if (Array.isArray(response)) return response.some((v) => String(v ?? "").trim() !== "");
  return String(response).trim() !== "";
};

const OutcomeQuestionRow = ({ item, displayLabel = "", showQuestionUid = false, focusSeq = null }) => {
  const [expanded, setExpanded] = useState(false);
  const [highlighted, setHighlighted] = useState(false);
  const [hydratedQuestion, setHydratedQuestion] = useState(() => item.question || resolveQuestionByUidSync(item.questionUid));
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState("");
  const rowRef = useRef(null);
  const attemptedHydrateRef = useRef(false);

  useEffect(() => {
    setHydratedQuestion(item.question || resolveQuestionByUidSync(item.questionUid));
    attemptedHydrateRef.current = false;
  }, [item.question, item.questionUid]);

  const effectiveQuestion = hydratedQuestion || item.question || null;
  const effectiveAnswerRecord = useMemo(() => {
    const hasAnswer = (rec) => {
      if (!rec) return false;
      const ans = rec.answer;
      if (Array.isArray(ans)) return ans.length > 0;
      return ans !== undefined && ans !== null && String(ans).trim() !== "";
    };
    if (hasAnswer(item.answerRecord)) return item.answerRecord;
    const fromService = effectiveQuestion
      ? AnswerService.getAnswerForQuestion(effectiveQuestion)
      : AnswerService.getAnswerForQuestion({ question_uid: item.questionUid });
    if (hasAnswer(fromService)) return fromService;
    if (effectiveQuestion?.answer !== undefined && effectiveQuestion?.answer !== null && String(effectiveQuestion.answer).trim() !== "") {
      return {
        type: String(effectiveQuestion.type || item.type || "MCQ").trim().toUpperCase(),
        answer: effectiveQuestion.answer,
      };
    }
    return item.answerRecord || fromService || null;
  }, [effectiveQuestion, item.answerRecord, item.questionUid, item.type]);

  useEffect(() => {
    if (!expanded || attemptedHydrateRef.current) return;
    const hasStem = Boolean(String(effectiveQuestion?.question || "").trim());
    const hasSolution = Boolean(effectiveQuestion?.detailed_solution);
    if (hasStem && hasSolution) return;

    attemptedHydrateRef.current = true;
    let cancelled = false;
    setLoadingDetail(true);
    setDetailError("");
    hydrateQuestionDetailForUid(effectiveQuestion, item.questionUid)
      .then((detail) => {
        if (!cancelled && detail) {
          setHydratedQuestion(detail);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setDetailError(err?.message || "Unable to load full question details.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingDetail(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [effectiveQuestion, expanded, item.questionUid]);

  useEffect(() => {
    if (!focusSeq) return;
    setExpanded(true);
    setHighlighted(true);
    const node = rowRef.current;
    if (node && typeof node.scrollIntoView === "function") {
      const prefersReduced = typeof window !== "undefined"
        && typeof window.matchMedia === "function"
        && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      node.scrollIntoView({
        behavior: prefersReduced ? "auto" : "smooth",
        block: "center",
      });
    }
    const timer = setTimeout(() => setHighlighted(false), 1600);
    return () => clearTimeout(timer);
  }, [focusSeq]);

  const handleToggleExpand = useCallback(() => {
    setExpanded((prev) => !prev);
  }, []);

  const statusKey = STATUS_META[item.status] ? item.status : "unanswered";
  const statusMeta = STATUS_META[statusKey];
  const StatusIcon = statusMeta.icon;
  const typeUpper = String(item.type || effectiveAnswerRecord?.type || effectiveQuestion?.type || "MCQ").trim().toUpperCase();
  const isTrueFalse = Boolean(item.isTrueFalse)
    || (typeUpper === "NAT" && /\btrue\s+or\s+false\b/i.test(stripHtmlToPlainText(effectiveQuestion?.question || "")));

  const userResponseText = item.status === "bonus"
    ? "Not required"
    : ((statusKey === "correct" || statusKey === "incorrect") && !hasRecordedResponse(item.userResponse))
      ? "Not recorded"
      : formatDisplayAnswer(item.userResponse, typeUpper, isTrueFalse);
  const rawExpectedText = formatDisplayExpected(effectiveAnswerRecord, isTrueFalse);
  const hasEmbeddedAptAnswer = (meta) => (
    meta && meta.answer !== undefined && meta.answer !== null && String(meta.answer).trim() !== ""
  );
  const isDeferredAptitudeUnloaded = rawExpectedText === "Unavailable"
    && String(item.questionUid || "").startsWith("APT-")
    && !hasEmbeddedAptAnswer(effectiveQuestion?.answerMeta)
    && !hasEmbeddedAptAnswer(effectiveQuestion?.answer_meta);
  const expectedAnswerText = isDeferredAptitudeUnloaded
    ? (loadingDetail ? "Loading…" : "View to load")
    : rawExpectedText;

  const displayOptions = useMemo(
    () => (effectiveQuestion ? getMockQuestionOptions(effectiveQuestion) : []),
    [effectiveQuestion]
  );

  const previewText = useMemo(() => {
    const rawHtml = String(effectiveQuestion?.question || effectiveQuestion?.preview || "");
    const shouldStrip = displayOptions.length > 0 && typeUpper !== "NAT" && typeUpper !== "MULTI_NAT" && typeUpper !== "MULTI_BLANK_NAT";
    const cleaned = cleanLatexHtml(shouldStrip ? stripEmbeddedOptions(rawHtml) : rawHtml);
    const directPreview = stripHtmlToPlainText(cleaned)
      .replace(/\$\$\s*\\begin\{(?:array|tabular|matrix|bmatrix|pmatrix|vmatrix|cases|align\*?)\}[\s\S]*?\\end\{(?:array|tabular|matrix|bmatrix|pmatrix|vmatrix|cases|align\*?)\}\s*\$\$/gi, " [Table] ")
      .replace(/\\begin\{(?:array|tabular|matrix|bmatrix|pmatrix|vmatrix|cases|align\*?)\}[\s\S]*?\\end\{(?:array|tabular|matrix|bmatrix|pmatrix|vmatrix|cases|align\*?)\}/gi, " [Table] ")
      .replace(/\s+/g, " ")
      .trim();
    if (directPreview) return directPreview;
    const candidateTitle = String(item.title || effectiveQuestion?.title || "").trim();
    return candidateTitle && candidateTitle !== String(item.label || "").trim() ? candidateTitle : "";
  }, [displayOptions.length, effectiveQuestion?.preview, effectiveQuestion?.question, effectiveQuestion?.title, item.label, item.title, typeUpper]);

  const subjectDisplay = item.subjectLabel
    || effectiveQuestion?.subjectLabel
    || effectiveQuestion?.subject
    || "";
  const subtopicDisplay = item.subtopicLabel
    || effectiveQuestion?.subtopics?.[0]?.label
    || "";

  const correctOptionSet = useMemo(
    () => buildCorrectOptionSet(effectiveAnswerRecord),
    [effectiveAnswerRecord]
  );
  const selectedOptionSet = useMemo(() => {
    if (typeUpper === "MSQ") {
      const list = Array.isArray(item.userResponse)
        ? item.userResponse
        : String(item.userResponse || "").split(/[\s,;|]+/);
      return new Set(list.map((v) => String(v || "").trim().toUpperCase()).filter(Boolean));
    }
    const single = String(item.userResponse || "").trim().toUpperCase();
    return single ? new Set([single]) : new Set();
  }, [item.userResponse, typeUpper]);

  const sanitizedStemHtml = useMemo(() => {
    if (!expanded || !effectiveQuestion?.question) return "";
    const formatted = formatInlineCode(
      formatCodeSnippets(
        normalizeHtmlAssetUrls(cleanLatexHtml(String(effectiveQuestion.question)))
          .replace(/\n\n/g, "<br />")
          .replace(/\n<li>/g, "<br><li>")
      )
    );
    const shouldStrip = displayOptions.length > 0 && typeUpper !== "NAT" && typeUpper !== "MULTI_NAT" && typeUpper !== "MULTI_BLANK_NAT";
    return sanitizeQuestionHtml(shouldStrip ? stripEmbeddedOptions(formatted) : formatted);
  }, [displayOptions.length, effectiveQuestion?.question, expanded, typeUpper]);

  const sanitizedOptions = useMemo(() => {
    if (!expanded || displayOptions.length === 0) return [];
    return displayOptions.map((opt, idx) => ({
      label: String(opt?.label || String.fromCharCode(65 + idx)).trim().toUpperCase(),
      html: sanitizeQuestionHtml(normalizeHtmlAssetUrls(cleanLatexHtml(String(opt?.html || opt?.text || "")))),
    }));
  }, [displayOptions, expanded]);

  return (
    <article
      ref={rowRef}
      data-testid={`outcome-row-${item.questionUid}`}
      data-highlighted={highlighted ? "true" : undefined}
      className={`scroll-mt-24 rounded-lg border bg-white p-3 transition-colors duration-150 motion-reduce:transition-none dark:bg-slate-900 ${
        highlighted
          ? "border-[#125B9A] ring-2 ring-[#125B9A]/40 dark:border-sky-500 dark:ring-sky-500/40"
          : "border-[#d6e0ea] dark:border-slate-800"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-extrabold text-[#125B9A] tabular-nums dark:text-sky-400">
              {displayLabel || item.label}
            </span>
            {showQuestionUid && item.questionUid ? (
              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                ID {item.questionUid}
              </span>
            ) : null}
            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${statusMeta.badgeClass}`}>
              <StatusIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
              {statusMeta.label}
            </span>
            <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {typeUpper}
            </span>
            {subjectDisplay ? (
              <span className="min-w-0 break-words text-xs font-medium text-slate-600 dark:text-slate-400">
                {subjectDisplay}{subtopicDisplay ? ` · ${subtopicDisplay}` : ""}
              </span>
            ) : null}
          </div>

          {previewText ? (
            <MathContent
              as="p"
              dynamic
              className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-700 text-pretty dark:text-slate-300"
            >
              {previewText}
            </MathContent>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2 text-xs tabular-nums">
          <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
            <FiClock className="h-3 w-3" aria-hidden="true" />
            {formatMockTimeSpent(item.timeSpentSeconds)}
          </span>
          <span className={`min-w-[3.25rem] text-right font-bold ${statusMeta.scoreClass}`}>
            {formatScoreDelta(item.scoreDelta)} marks
          </span>
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <div>
            <span className="font-semibold text-slate-500 dark:text-slate-400">Your Answer: </span>
            <span
              className={`font-bold ${
                statusKey === "incorrect"
                  ? "text-rose-700 dark:text-rose-300"
                  : statusKey === "correct"
                    ? "text-emerald-700 dark:text-emerald-300"
                    : "text-slate-700 dark:text-slate-300"
              }`}
            >
              {userResponseText}
            </span>
          </div>
          <div>
            <span className="font-semibold text-slate-500 dark:text-slate-400">Correct Answer: </span>
            <span className={`font-bold ${
              expectedAnswerText === "Unavailable"
                ? "text-slate-500 dark:text-slate-400"
                : isDeferredAptitudeUnloaded
                  ? "text-[#125B9A] dark:text-sky-400"
                  : "text-emerald-700 dark:text-emerald-300"
            }`}>
              {expectedAnswerText}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleExpand}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1 rounded border border-[#cfdbe7] bg-[#f8fbff] px-2.5 py-1 text-xs font-semibold text-[#1f2f40] transition hover:bg-[#edf4fb] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {expanded ? (
              <>
                <FiChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Hide Question &amp; Solution</span>
              </>
            ) : (
              <>
                <FiChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>View Question &amp; Solution</span>
              </>
            )}
          </button>

          {item.questionUid ? (
            <PracticeLink
              uid={item.questionUid}
              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <span>Practice</span>
              <FiExternalLink className="h-3 w-3" aria-hidden="true" />
            </PracticeLink>
          ) : null}
        </div>
      </div>

      {expanded && (
        <div className="mt-3 space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
          {loadingDetail ? (
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Loading full question and solution...
            </p>
          ) : detailError ? (
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {detailError}
            </p>
          ) : (
            <>
              {sanitizedStemHtml ? (
                <MathContent
                  as="div"
                  dynamic
                  className="overflow-x-auto text-sm leading-relaxed text-slate-900 dark:text-slate-100"
                >
                  <div dangerouslySetInnerHTML={{ __html: sanitizedStemHtml }} />
                </MathContent>
              ) : (
                <p className="text-xs italic text-slate-500 dark:text-slate-400">
                  Full question text unavailable offline. Open Practice to load this question.
                </p>
              )}

              {sanitizedOptions.length > 0 && (
                <div className="grid gap-1.5">
                  {sanitizedOptions.map((opt) => {
                    const isExpectedOpt = correctOptionSet.has(opt.label);
                    const isPickedOpt = selectedOptionSet.has(opt.label);
                    const optClass = isExpectedOpt
                      ? "border-emerald-300 bg-emerald-50/70 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200"
                      : isPickedOpt
                        ? "border-rose-300 bg-rose-50/70 text-rose-950 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200"
                        : "border-slate-200 bg-slate-50/50 text-slate-700 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300";

                    return (
                      <div
                        key={opt.label}
                        className={`flex items-start gap-2 rounded border px-2.5 py-2 text-xs leading-relaxed ${optClass}`}
                      >
                        <span className="font-bold shrink-0">{opt.label}.</span>
                        <MathContent as="div" dynamic className="min-w-0 flex-1 overflow-x-auto">
                          <span dangerouslySetInnerHTML={{ __html: opt.html }} />
                        </MathContent>
                        {isExpectedOpt ? (
                          <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200">
                            Correct
                          </span>
                        ) : isPickedOpt ? (
                          <span className="shrink-0 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-rose-800 dark:bg-rose-900/50 dark:text-rose-200">
                            Your Pick
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}

              <DetailedSolutionView
                solution={effectiveQuestion?.detailed_solution || null}
                question={effectiveQuestion || { question_uid: item.questionUid, title: item.label }}
                isVisible={true}
              />
            </>
          )}
        </div>
      )}
    </article>
  );
};

const MockOutcomeBreakdown = ({
  items = [],
  title = "Question-by-Question Review",
  showQuestionUid = false,
  focusedTarget = null,
}) => {
  const counts = useMemo(() => {
    const next = { all: items.length, incorrect: 0, unanswered: 0, correct: 0, bonus: 0 };
    items.forEach((item) => {
      if (item.status === "incorrect") next.incorrect += 1;
      else if (item.status === "unanswered") next.unanswered += 1;
      else if (item.status === "correct") next.correct += 1;
      else if (item.status === "bonus") next.bonus += 1;
    });
    return next;
  }, [items]);

  const defaultTab = counts.incorrect > 0
    ? "incorrect"
    : counts.unanswered > 0
      ? "unanswered"
      : "all";

  const [activeTab, setActiveTab] = useState(defaultTab);
  const [isExpanded, setIsExpanded] = useState(false);

  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);

  useEffect(() => {
    if (!focusedTarget?.questionUid) return;
    setIsExpanded(true);
    const targetItem = items.find((item) => item.questionUid === focusedTarget.questionUid);
    const desiredStatus = targetItem?.status || focusedTarget.status || "all";
    const allowedTabs = new Set(["incorrect", "unanswered", "correct"]);
    if (counts.bonus > 0) allowedTabs.add("bonus");
    setActiveTab(allowedTabs.has(desiredStatus) ? desiredStatus : "all");
  }, [counts.bonus, focusedTarget, items]);

  const tabs = useMemo(() => {
    const list = [
      { id: "incorrect", label: "Incorrect", count: counts.incorrect },
      { id: "unanswered", label: "Unanswered", count: counts.unanswered },
      { id: "correct", label: "Correct", count: counts.correct },
      { id: "all", label: "All", count: counts.all },
    ];
    if (counts.bonus > 0) {
      list.splice(3, 0, { id: "bonus", label: "Bonus", count: counts.bonus });
    }
    return list;
  }, [counts]);

  const filteredItems = useMemo(() => {
    if (activeTab === "all") return items;
    return items.filter((item) => item.status === activeTab);
  }, [activeTab, items]);

  if (!items.length) {
    return null;
  }

  return (
    <section
      data-testid="mock-outcome-breakdown"
      className="mt-3 rounded-lg border border-[#d6e0ea] bg-white px-3.5 py-3 dark:border-slate-700/80 dark:bg-slate-900/60"
    >
      <div className={`flex flex-wrap items-center justify-between gap-2.5 ${isExpanded ? "border-b border-[#e6edf5] pb-2.5 dark:border-slate-800" : ""}`}>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
          <button
            type="button"
            aria-expanded={isExpanded}
            aria-label={`${isExpanded ? "Collapse" : "Expand"} ${title}`}
            title={`${isExpanded ? "Collapse" : "Expand"} ${title}`}
            onClick={() => setIsExpanded((prev) => !prev)}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#61758a] transition-colors duration-150 hover:bg-[#f0f5f9] hover:text-[#1f2f40] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#125B9A] dark:focus-visible:ring-sky-500"
          >
            <FiChevronDown
              aria-hidden="true"
              className={`h-4 w-4 transition-transform duration-150 motion-reduce:transition-none ${isExpanded ? "" : "-rotate-90"}`}
            />
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
              <h3 className="text-xs font-bold uppercase tracking-[0.06em] text-[#1f2f40] dark:text-slate-100">
                {title}
              </h3>
              {!isExpanded ? (
                <span className="text-xs text-[#61758a] dark:text-slate-400 tabular-nums">
                  {counts.correct} correct · {counts.incorrect} incorrect · {counts.unanswered} skipped
                  {counts.bonus > 0 ? ` · ${counts.bonus} bonus` : ""}
                </span>
              ) : null}
            </div>
            {isExpanded ? (
              <p className="mt-0.5 text-xs text-[#61758a] text-pretty dark:text-slate-400">
                Inspect your answer, the correct answer, and full solutions below.
              </p>
            ) : null}
          </div>
        </div>

        {isExpanded ? (
          <div
            role="tablist"
            aria-label="Filter reviewed questions by outcome"
            className="flex max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible"
          >
            {tabs.map((tab) => {
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  data-testid={`outcome-tab-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold tabular-nums transition ${
                    isSelected
                      ? "border-[#125B9A] bg-[#125B9A] text-white shadow-sm dark:border-sky-500 dark:bg-sky-600"
                      : "border-[#cfdbe7] bg-white text-[#41576c] hover:bg-[#eef4fa] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none ${
                      isSelected
                        ? "bg-white/20 text-white"
                        : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {isExpanded ? (
        <MathRuntimeProvider>
          {filteredItems.length === 0 ? (
            <div className="mt-3 rounded-lg border border-dashed border-[#cfdbe7] bg-white px-4 py-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              No questions in the <span className="font-bold">{activeTab}</span> category for this attempt.
            </div>
          ) : (
            <div className="mt-3 max-h-[540px] space-y-2.5 overflow-y-auto pr-1">
              {filteredItems.map((item) => {
                const globalIndex = items.indexOf(item);
                return (
                  <OutcomeQuestionRow
                    key={`${item.questionUid}-${item.label}`}
                    item={item}
                    displayLabel={formatDisplayOutcomeLabel(item.label, globalIndex >= 0 ? globalIndex : 0)}
                    showQuestionUid={showQuestionUid}
                    focusSeq={focusedTarget?.questionUid === item.questionUid ? focusedTarget.seq : null}
                  />
                );
              })}
            </div>
          )}
        </MathRuntimeProvider>
      ) : null}
    </section>
  );
};

export default MockOutcomeBreakdown;

