import React, { useMemo, useRef, useState, useEffect } from "react";
import { useMockTest } from "../../contexts/MockTestContext";
import { QuestionService } from "../../services/QuestionService";
import {
    formatExpectedAnswer,
    formatMockResponse,
    formatMockTimeSpent,
    getNegativeMarksForQuestion,
    isMockAutoAwardType,
} from "../../utils/mockTest";
import { normalizeHtmlAssetUrls } from "../../utils/htmlAssets";
import { countStructuredEmbeddedOptions, stripEmbeddedOptions } from "../../utils/stripEmbeddedOptions";
import { MathContent } from "../Math/MathRuntime";
import { cleanLatexHtml } from "../../utils/latexClean";
import { formatCodeSnippets, formatInlineCode } from "../../utils/codeSnippet";
import { MTA_EXPLANATION_TEXT } from "../../utils/questionType";
import { resolveQuestionType } from "../../utils/questionTypeResolution.js";
import { sanitizeQuestionHtml } from "../../utils/htmlSanitizer";
import { hydrateQuestionDetailForUid } from "../../utils/hydrateQuestionDetail";
import DetailedSolutionView from "../QuestionDetail/DetailedSolutionView";

const hasSolutionData = (question = null) => {
    const sol = question?.detailed_solution;
    if (!sol) return false;
    if (typeof sol === "string") return sol.trim().length > 0;
    if (typeof sol === "object") {
        return Boolean(
            (typeof sol.markdown === "string" && sol.markdown.trim().length > 0)
            || (typeof sol.concept === "string" && sol.concept.trim().length > 0)
            || (Array.isArray(sol.images) && sol.images.length > 0)
        );
    }
    return false;
};

const ReviewSolutionPanel = ({ question }) => {
    const questionUid = String(question?.question_uid || "").trim();
    const [resolvedQuestion, setResolvedQuestion] = useState(question);
    const [isLoading, setIsLoading] = useState(false);
    const attemptedUidsRef = useRef(new Set());

    useEffect(() => {
        setResolvedQuestion((prev) => {
            if (hasSolutionData(question)) {
                return question;
            }
            if (prev?.question_uid === questionUid && hasSolutionData(prev)) {
                return prev;
            }
            return question;
        });
    }, [question, questionUid]);

    useEffect(() => {
        if (!questionUid || hasSolutionData(question) || attemptedUidsRef.current.has(questionUid)) {
            setIsLoading(false);
            return undefined;
        }
        attemptedUidsRef.current.add(questionUid);
        let cancelled = false;
        setIsLoading(true);
        hydrateQuestionDetailForUid(question, questionUid)
            .then((detail) => {
                if (!cancelled && detail) {
                    setResolvedQuestion(detail);
                }
            })
            .catch(() => {
                // Non-fatal: DetailedSolutionView renders its polite fallback with discussion & report links.
            })
            .finally(() => {
                if (!cancelled) {
                    setIsLoading(false);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [question, questionUid]);

    const effectiveQuestion = resolvedQuestion || question;

    if (isLoading && !hasSolutionData(effectiveQuestion)) {
        return (
            <div
                data-testid="mock-review-solution-loading"
                className="w-full mt-6 rounded-xl border border-[#d7e3ee] bg-[#f6f9fc] px-5 py-4 text-sm font-medium text-[#41576c]"
            >
                Loading explanation...
            </div>
        );
    }

    return (
        <div data-testid="mock-review-solution-panel">
            <DetailedSolutionView
                key={questionUid}
                solution={effectiveQuestion?.detailed_solution || null}
                question={effectiveQuestion}
                isVisible={true}
            />
        </div>
    );
};

const OPTION_LABELS = QuestionService.OPTION_LABELS;

const formatNegativeMarks = (value) => {
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue) || numericValue <= 0) {
        return "0";
    }
    if (Math.abs(numericValue - 0.3333333333) < 0.0001) {
        return "1/3";
    }
    if (Math.abs(numericValue - 0.6666666667) < 0.0001) {
        return "2/3";
    }
    return numericValue.toString();
};

const buildCorrectOptionSet = (answerRecord = null) => {
    const set = new Set();
    const type = String(answerRecord?.type || "").toUpperCase();

    if (type === "MCQ") {
        const option = String(answerRecord?.answer || "").trim().toUpperCase();
        if (option) {
            set.add(option);
        }
    }

    if (type === "MSQ" && Array.isArray(answerRecord?.answer)) {
        answerRecord.answer.forEach((option) => {
            const value = String(option || "").trim().toUpperCase();
            if (value) {
                set.add(value);
            }
        });
    }

    return set;
};

const getVerdictCopy = (result = null) => {
    switch (result?.status) {
        case "excluded":
            return { label: "Excluded from scoring", tone: "text-[#d97706]" };
        case "bonus":
            return { label: "Awarded to all", tone: "text-[#0f6f2f]" };
        case "correct":
            return { label: "Correct", tone: "text-[#0f6f2f]" };
        case "incorrect":
            return { label: "Incorrect", tone: "text-[#c4302b]" };
        case "missing_answer":
            return { label: "No mapped answer record", tone: "text-[#9b2a2a]" };
        case "unsupported_type":
            return { label: "Unsupported answer type", tone: "text-[#9b2a2a]" };
        case "unanswered":
        default:
            return { label: "Unanswered", tone: "text-[#6a7f94]" };
    }
};

const formatQuestionTypeLabel = (type = "") => {
    const normalized = String(type || "").trim().toUpperCase();
    if (normalized === "MARKS_TO_ALL" || normalized === "MTA") {
        return "MTA (Marks To All)";
    }
    if (normalized === "MULTI_NAT" || normalized === "MULTI_BLANK_NAT") {
        return "Multi-NAT";
    }
    return normalized || "MCQ";
};

const stripHtmlToText = (value = "") => (
    String(value || "")
        .replace(/<[^>]*>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/\s+/g, " ")
        .trim()
);

const TRUE_FALSE_PROMPT_RE = /\b(?:state|decide)\s+(?:whether\s+)?[\s\S]{0,220}\btrue\s+or\s+false\b|\btrue\s+or\s+false\s+with\b/i;

const isTrueFalseMockQuestion = (question = {}, rawType = "", answerRecord = null) => {
    if (String(rawType || "").trim().toUpperCase() !== "NAT") {
        return false;
    }

    // True/False format only ever existed in early legacy exams (1987-1994)
    const yearMatch = String(question?.year || question?.yearSetKey || question?.title || "").match(/\b(19\d\d|20\d\d)\b/);
    const examYear = yearMatch ? parseInt(yearMatch[1], 10) : null;
    if (examYear && examYear > 1994) {
        return false;
    }

    if (answerRecord?.answer != null) {
        const ansStr = String(answerRecord.answer).trim();
        if (ansStr !== "0" && ansStr !== "1") {
            return false;
        }
    }

    const tagValues = [
        ...(Array.isArray(question?.tags) ? question.tags : []),
        ...(Array.isArray(question?.tagsRaw) ? question.tagsRaw : []),
        ...(Array.isArray(question?.canonical?.tagsRaw) ? question.canonical.tagsRaw : []),
    ];
    if (tagValues.some((tag) => String(tag || "").toLowerCase().trim() === "true-false")) {
        return true;
    }

    const promptText = [
        stripHtmlToText(question?.question || ""),
        question?.preview || "",
        question?.searchText || "",
    ].join(" ");
    return TRUE_FALSE_PROMPT_RE.test(promptText);
};

const MockTestQuestion = ({
    isReviewPhase = false,
    isReattemptMode = false,
    reattemptResponse,
    reattemptResponses = null,
    onReattemptResponseChange,
}) => {
    const {
        currentQuestion,
        currentQuestionMeta,
        currentQuestionResult,
        currentSection,
        currentSectionIndex,
        responses,
        saveResponse,
        sectionQuestionUids,
    } = useMockTest();

    const questionUid = String(currentQuestion?.question_uid || "").trim();
    if (!currentQuestion || !questionUid) {
        return null;
    }

    const activeReattempt = Boolean(isReviewPhase && isReattemptMode);
    const showReviewSpoilers = Boolean(isReviewPhase && !activeReattempt);
    const isReadOnly = showReviewSpoilers;
    const reviewResult = showReviewSpoilers ? currentQuestionResult : null;

    const normalizedOptions = useMemo(
        () => QuestionService.getNormalizedOptions(currentQuestion),
        [currentQuestion]
    );

    // Check if options are explicitly provided in the array, so we must render them
    // separately above the A/B/C/D selector.
    const explicitOptions = useMemo(
        () => QuestionService.normalizeQuestionOptionsFromRaw(currentQuestion?.options || []),
        [currentQuestion]
    );
    const displayOptions = explicitOptions.length > 0 ? explicitOptions : normalizedOptions;
    // Parsed A/B/C fragments can also be multipart prompts. Only explicit choices
    // or structured alpha lists can contradict explicit NAT answer metadata.
    const typeResolution = useMemo(() => {
        const answerRecord = reviewResult?.answerRecord;
        return resolveQuestionType({
            candidates: [
                { source: "answer_record", type: answerRecord?.type },
                { source: "answer_meta", type: currentQuestion?.answer_meta?.type },
                { source: "answerMeta", type: currentQuestion?.answerMeta?.type },
                { source: "catalog", type: currentQuestionMeta?.type },
                { source: "question.type", type: currentQuestion?.type },
            ],
            optionCount: displayOptions.length,
            conflictOptionCount: Math.max(
                explicitOptions.length,
                countStructuredEmbeddedOptions(currentQuestion?.question || ""),
            ),
            answer: answerRecord?.answer ?? currentQuestion?.answer_meta?.answer ?? currentQuestion?.answerMeta?.answer,
        });
    }, [currentQuestion, currentQuestionMeta?.type, displayOptions.length, reviewResult?.answerRecord]);
    const effectiveType = typeResolution.type;
    const isTypeResolved = Boolean(effectiveType);

    const isTrueFalse = useMemo(
        () => isTrueFalseMockQuestion(
            currentQuestion,
            effectiveType,
            reviewResult?.answerRecord || currentQuestion?.answerMeta || currentQuestion?.answer_meta
        ),
        [currentQuestion, effectiveType, reviewResult?.answerRecord]
    );
    const typeLabel = formatQuestionTypeLabel(effectiveType);
    const marks = Number(currentQuestionMeta?.marks || currentQuestion?.marks || 0);
    const resolvedNegativeMarks = currentQuestionMeta?.negativeMarks != null
        ? currentQuestionMeta.negativeMarks
        : getNegativeMarksForQuestion(effectiveType, marks);
    const negativeMarks = formatNegativeMarks(resolvedNegativeMarks);
    const isNAT = effectiveType === "NAT";
    const isMultiNAT = effectiveType === "MULTI_NAT" || effectiveType === "MULTI_BLANK_NAT";
    const blankCount = useMemo(() => {
        if (!isMultiNAT) return 0;
        const ansRecord = reviewResult?.answerRecord || currentQuestion?.answerMeta || currentQuestion?.answer_meta;
        if (Array.isArray(ansRecord?.answer)) return ansRecord.answer.length;
        return 2;
    }, [isMultiNAT, reviewResult?.answerRecord, currentQuestion]);
    const multiNatLabels = useMemo(() => {
        if (!isMultiNAT) return [];
        const ansRecord = reviewResult?.answerRecord || currentQuestion?.answerMeta || currentQuestion?.answer_meta;
        if (Array.isArray(ansRecord?.blank_labels) && ansRecord.blank_labels.length === blankCount) {
            return ansRecord.blank_labels;
        }
        if (Array.isArray(ansRecord?.labels) && ansRecord.labels.length === blankCount) {
            return ansRecord.labels;
        }
        return Array.from({ length: blankCount }, (_, i) => `Blank ${i + 1}`);
    }, [isMultiNAT, blankCount, reviewResult?.answerRecord, currentQuestion]);
    const isMSQ = effectiveType === "MSQ";
    const isAutoAwarded = isMockAutoAwardType(effectiveType)
        || Boolean(currentQuestionMeta?.autoAwarded || currentQuestion?.autoAwarded || currentQuestion?.unavailable);
    const bonusReason = currentQuestionMeta?.bonusReason
        || currentQuestion?.bonusReason
        || (currentQuestion?.unavailable
            ? "unavailable"
            : (isMockAutoAwardType(effectiveType) ? "official_mta" : (isAutoAwarded ? "mock_data_issue" : "")));
    const resolvedTypeLabel = (isAutoAwarded && !effectiveType) ? "Bonus" : typeLabel;
    const displayNegativeMarks = isAutoAwarded ? "0" : negativeMarks;

    const autoAwardMessage = bonusReason === "unavailable"
        ? "This question could not be loaded and is awarded as Bonus so you can continue the rest of the paper. No response is required."
        : bonusReason === "mock_data_issue"
            ? "This question has an unresolved answer key or formatting issue in this paper and is awarded as Bonus so you can attempt the rest of the paper. No response is required."
            : (effectiveType === "SUBJECTIVE"
                ? "This legacy subjective prompt is awarded automatically. No response is required."
                : `${MTA_EXPLANATION_TEXT} No response is required.`);
    const currentResponse = activeReattempt
        ? (reattemptResponses && typeof reattemptResponses === "object"
            ? reattemptResponses[questionUid]
            : reattemptResponse)
        : responses[questionUid];
    const writeResponse = (nextValue) => {
        if (activeReattempt) {
            onReattemptResponseChange?.(questionUid, nextValue);
            return;
        }
        saveResponse(questionUid, nextValue);
    };
    const verdictCopy = getVerdictCopy(reviewResult);
    const correctOptionSet = useMemo(
        () => buildCorrectOptionSet(reviewResult?.answerRecord),
        [reviewResult?.answerRecord]
    );

    const sanitizedQuestionHtml = useMemo(() => {
        try {
            const rawHtml = String(currentQuestion?.question || "");
            const rawQuestionHtml = formatInlineCode(
                formatCodeSnippets(
                    normalizeHtmlAssetUrls(cleanLatexHtml(rawHtml))
                        .replace(/\n\n/g, "<br />")
                        .replace(/\n<li>/g, "<br><li>")
                )
            );
            const questionHtmlForDisplay = (displayOptions.length > 0 && isTypeResolved && !isNAT && !isMultiNAT)
                ? stripEmbeddedOptions(rawQuestionHtml)
                : rawQuestionHtml;
            return sanitizeQuestionHtml(questionHtmlForDisplay || "");
        } catch {
            return sanitizeQuestionHtml(String(currentQuestion?.question || ""));
        }
    }, [currentQuestion?.question_uid, currentQuestion?.question, displayOptions.length, isTypeResolved, isNAT, isMultiNAT]);

    const sanitizedDisplayOptions = useMemo(() => {
        try {
            return displayOptions.map((option, index) => {
                const rawOpt = String(option?.html || option?.text || "");
                const optionHtml = normalizeHtmlAssetUrls(cleanLatexHtml(rawOpt));
                const sanitizedHtml = optionHtml ? sanitizeQuestionHtml(optionHtml) : "";
                return {
                    ...option,
                    sanitizedHtml,
                    index,
                };
            });
        } catch {
            return displayOptions.map((option, index) => ({
                ...option,
                sanitizedHtml: sanitizeQuestionHtml(String(option?.html || option?.text || "")),
                index,
            }));
        }
    }, [displayOptions]);

    const sectionTotal = currentSection === "CS"
        ? sectionQuestionUids.CS.length
        : sectionQuestionUids.GA.length;
    const sectionPosition = sectionTotal > 0 ? currentSectionIndex + 1 : 0;
    const reviewScoreDelta = Number(reviewResult?.scoreDelta || 0);
    const reviewScoreText = reviewScoreDelta > 0
        ? `+${reviewScoreDelta}`
        : String(reviewScoreDelta);

    let reviewExpectedAnswer = formatExpectedAnswer(reviewResult?.answerRecord);
    if (isTrueFalse) {
        if (String(reviewExpectedAnswer).trim() === "1") {
            reviewExpectedAnswer = "TRUE";
        } else if (String(reviewExpectedAnswer).trim() === "0") {
            reviewExpectedAnswer = "FALSE";
        }
    }
    let reviewResponseText = reviewResult?.status === "bonus"
        ? "Not required"
        : formatMockResponse(reviewResult?.response, effectiveType);
    if (isTrueFalse) {
        if (String(reviewResponseText).trim() === "1") {
            reviewResponseText = "TRUE";
        } else if (String(reviewResponseText).trim() === "0") {
            reviewResponseText = "FALSE";
        }
    }
    const reviewTimeText = formatMockTimeSpent(reviewResult?.timeSpentSeconds);
    const reviewTimeExceeded = Boolean(reviewResult?.timeExceededThreshold);
    const reviewBonusReason = reviewResult?.bonusReason || bonusReason;
    const reviewMessage = reviewResult?.status === "excluded"
        ? "This question has defective options (no option is correct) and is excluded from scoring."
        : reviewResult?.status === "bonus"
        ? (reviewBonusReason === "unavailable"
            ? "This question could not be loaded and was awarded as Bonus."
            : reviewBonusReason === "mock_data_issue"
                ? "This question had an unresolved answer key or metadata issue and was awarded as Bonus."
                : MTA_EXPLANATION_TEXT)
        : reviewResult?.status === "missing_answer"
        ? "No mapped answer record."
        : reviewResult?.status === "unsupported_type"
            ? "Unsupported answer type."
            : "";

    const handleOptionSelect = (optionValue) => {
        if (isReadOnly) {
            return;
        }

        if (isMSQ) {
            const currentSelected = Array.isArray(currentResponse) ? currentResponse : [];
            const newSelected = currentSelected.includes(optionValue)
                ? currentSelected.filter((value) => value !== optionValue)
                : [...currentSelected, optionValue];
            writeResponse(newSelected);
            return;
        }

        writeResponse(optionValue);
    };

    const NAT_REGEX = /^-?\d*\.?\d*$/;

    const handleNatChange = (event) => {
        if (isReadOnly) {
            return;
        }
        const val = event.target.value;
        if (val === "" || NAT_REGEX.test(val)) {
            writeResponse(val);
        }
    };

    const natInputRef = useRef(null);

    const handleNatInsert = (char) => {
        if (isReadOnly) return;
        const input = natInputRef.current;
        const currentStr = currentResponse !== null && currentResponse !== undefined ? String(currentResponse) : "";
        if (!input) {
            const nextCandidate = currentStr + char;
            if (nextCandidate === "" || NAT_REGEX.test(nextCandidate)) {
                writeResponse(nextCandidate);
            }
            return;
        }
        const start = input.selectionStart || 0;
        const end = input.selectionEnd || 0;
        const val = currentStr;
        const newVal = val.slice(0, start) + char + val.slice(end);
        if (newVal === "" || NAT_REGEX.test(newVal)) {
            writeResponse(newVal);
            setTimeout(() => {
                if (natInputRef.current) {
                    natInputRef.current.setSelectionRange(start + char.length, start + char.length);
                    natInputRef.current.focus();
                }
            }, 0);
        }
    };

    const handleNatBackspace = () => {
        if (isReadOnly) return;
        const input = natInputRef.current;
        if (!input) return;
        const start = input.selectionStart || 0;
        const end = input.selectionEnd || 0;
        const val = currentResponse !== null && currentResponse !== undefined ? String(currentResponse) : "";
        if (start === end && start > 0) {
            const newVal = val.slice(0, start - 1) + val.slice(end);
            writeResponse(newVal);
            setTimeout(() => {
                if (natInputRef.current) {
                    natInputRef.current.setSelectionRange(start - 1, start - 1);
                    natInputRef.current.focus();
                }
            }, 0);
        } else if (start !== end) {
            const newVal = val.slice(0, start) + val.slice(end);
            writeResponse(newVal);
            setTimeout(() => {
                if (natInputRef.current) {
                    natInputRef.current.setSelectionRange(start, start);
                    natInputRef.current.focus();
                }
            }, 0);
        }
    };

    const handleNatArrow = (dir) => {
        if (isReadOnly) return;
        const input = natInputRef.current;
        if (!input) return;
        const val = currentResponse !== null && currentResponse !== undefined ? String(currentResponse) : "";
        const start = input.selectionStart || 0;
        const newPos = dir === 'left' ? Math.max(0, start - 1) : Math.min(val.length, start + 1);
        input.setSelectionRange(newPos, newPos);
        input.focus();
    };

    return (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white">
            <div className="mocktest-meta-row flex items-center justify-between bg-white px-3 text-[13px] text-[#1f2a36]">
                <div className="font-semibold">
                    Question Type: <span className="font-bold">{resolvedTypeLabel}</span>
                </div>
                <div className="font-normal text-[#44505d]">
                    Marks for correct answer: <span className="font-semibold text-[#0f6f2f]">{marks}</span>
                    <span className="px-1 text-[#8894a0]">|</span>
                    Negative Marks: <span className="mocktest-negative-marks font-semibold text-[#c4302b]">{displayNegativeMarks}</span>
                </div>
            </div>

            <div className="mocktest-question-scroll flex-1 overflow-y-auto bg-white">
                <div className="mocktest-question-body w-full bg-white px-4 pb-16 md:px-6">
                    <div className="mocktest-question-number-row flex items-center justify-between px-1 py-2">
                        <h2 className="text-[18px] font-bold text-black">Question No. {sectionPosition}</h2>
                    </div>

                    {showReviewSpoilers ? (
                        <div 
                            role="alert" 
                            aria-live="assertive" 
                            className="mb-4 rounded border border-[#d7e3ee] bg-[#f6f9fc] px-4 py-3 text-sm"
                        >
                            <div className={`font-semibold ${verdictCopy.tone}`}>{verdictCopy.label}</div>
                            <div className="mt-2 text-[#41576c]">Your answer: {reviewResponseText}</div>
                            <div className="mt-1 text-[#41576c]">Expected answer: {reviewExpectedAnswer}</div>
                            <div className="mt-1 text-[#41576c]">Score change: {reviewScoreText}</div>
                            <div className={`mt-1 ${reviewTimeExceeded ? "font-semibold text-[#9a3412]" : "text-[#41576c]"}`}>
                                Time spent: {reviewTimeText}
                                {reviewTimeExceeded ? " (over 3 min)" : ""}
                            </div>
                            {reviewMessage ? (
                                <div className="mt-2 text-[#9b2a2a]">{reviewMessage}</div>
                            ) : null}
                            {currentQuestion?.taxonomy?.primary?.subjectLabel ? (
                                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[#d7e3ee] pt-2 text-xs">
                                    <span className="font-semibold text-[#1f2a36]">Syllabus Topic:</span>
                                    <span className="rounded bg-sky-100 px-2 py-0.5 font-medium text-sky-800">
                                        {currentQuestion.taxonomy.primary.subjectLabel}
                                        {currentQuestion.taxonomy.primary.subtopicLabel ? ` › ${currentQuestion.taxonomy.primary.subtopicLabel}` : ""}
                                    </span>
                                    {Array.isArray(currentQuestion.taxonomy.secondary) && currentQuestion.taxonomy.secondary.map((sec, i) => (
                                        <span key={i} className="rounded border border-dashed border-indigo-300 bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">
                                            Also: {sec.subjectLabel}{sec.subtopicLabel ? ` › ${sec.subtopicLabel}` : ""}
                                        </span>
                                    ))}
                                </div>
                            ) : null}
                        </div>
                    ) : null}

                    <div
                        className="mock-question-content font-sans"
                        data-testid="mock-question-content"
                    >
                        <div className="mocktest-question-stem mb-6 border-l-2 border-transparent py-3">
                            {currentQuestion?.unavailable && !sanitizedQuestionHtml ? (
                                <p className="text-sm text-slate-600" data-testid="mock-unavailable-stem">
                                    Question content is currently unavailable for this paper slot.
                                </p>
                            ) : (
                                <MathContent
                                    as="div"
                                    key={questionUid}
                                    dynamic
                                    className="mt-1 max-w-full overflow-auto whitespace-normal text-lg sm:text-xl leading-relaxed text-[color:var(--color-text)]"
                                >
                                    <div
                                        className="mocktest-html-body"
                                        dangerouslySetInnerHTML={{ __html: sanitizedQuestionHtml }}
                                    ></div>
                                </MathContent>
                            )}
                        </div>

                        <div className="pl-1">
                            {isAutoAwarded ? (
                                <div className="mt-2 flex flex-col gap-3">
                                    <div
                                        data-testid="mock-bonus-banner"
                                        className="rounded border border-[#c8e6d1] bg-[#f1fbf4] px-3 py-3 text-sm font-semibold text-[#0f6f2f]"
                                    >
                                        {autoAwardMessage}
                                    </div>
                                    {!currentQuestion?.unavailable && displayOptions.length > 0 ? (
                                        <div className="flex flex-col gap-2 opacity-85" data-testid="mock-options-display">
                                            {sanitizedDisplayOptions.map((option, index) => (
                                                option.sanitizedHtml ? (
                                                    <div key={index} className="flex items-start gap-2 text-[15px] text-gray-800">
                                                        <span className="font-bold flex-shrink-0">{option.label || OPTION_LABELS[index]}.</span>
                                                        <MathContent as="div" dynamic className="mock-option-text flex-1 overflow-auto">
                                                            <span dangerouslySetInnerHTML={{ __html: option.sanitizedHtml }} />
                                                        </MathContent>
                                                    </div>
                                                ) : null
                                            ))}
                                        </div>
                                    ) : null}
                                </div>
                            ) : !isTypeResolved ? (
                                <div className="mt-2 flex flex-col gap-3">
                                    <div role="alert" className="rounded border border-[#e6c987] bg-[#fff9e9] px-3 py-2 text-sm text-[#6f4d00]">
                                        Question format could not be verified. This item is excluded from scoring until its answer metadata is corrected.
                                    </div>
                                    {displayOptions.length > 0 ? (
                                        <div className="flex flex-col gap-2" data-testid="mock-options-display">
                                            {sanitizedDisplayOptions.map((option, index) => (
                                                option.sanitizedHtml ? (
                                                    <div key={index} className="flex items-start gap-2 text-[15px] text-gray-800">
                                                        <span className="font-bold flex-shrink-0">{option.label || OPTION_LABELS[index]}.</span>
                                                        <MathContent as="div" dynamic className="mock-option-text flex-1 overflow-auto">
                                                            <span dangerouslySetInnerHTML={{ __html: option.sanitizedHtml }} />
                                                        </MathContent>
                                                    </div>
                                                ) : null
                                            ))}
                                        </div>
                                    ) : null}
                                </div>
                            ) : isNAT ? (
                                <div className="relative z-10 mt-4 flex flex-col gap-2">
                                    {isTrueFalse ? (
                                        <div className="flex flex-col gap-2">
                                            <div className="font-semibold text-gray-700 mb-1">Select your answer:</div>
                                            <div className="flex flex-row flex-wrap gap-4">
                                                {[
                                                    { label: "TRUE", value: "1" },
                                                    { label: "FALSE", value: "0" }
                                                ].map((option) => {
                                                    const isChecked = String(currentResponse ?? "") === option.value;
                                                    const isCorrect = showReviewSpoilers && String(reviewExpectedAnswer).trim() === option.label;
                                                    const isIncorrectSelection = showReviewSpoilers && isChecked && !isCorrect;

                                                    const rowClass = showReviewSpoilers
                                                        ? (isCorrect
                                                            ? "border border-[#1e8f3f] bg-[#eef9f1] text-[#0f6f2f]"
                                                            : isIncorrectSelection
                                                                ? "border border-[#cc5d5d] bg-[#fff1f1] text-[#c4302b]"
                                                                : "border border-gray-300 text-gray-500 opacity-70")
                                                        : (isChecked
                                                            ? "border-[#0e76a8] bg-[#f0f7fb] text-[#0e76a8] ring-1 ring-[#0e76a8]"
                                                            : "border-gray-300 text-gray-700");

                                                    return (
                                                        <label
                                                            key={option.value}
                                                            className={`mock-option-selector flex items-center justify-center gap-2 rounded-md border px-4 py-3 min-w-[100px] ${isReadOnly ? "cursor-default" : "cursor-pointer hover:bg-gray-50 transition-colors"} ${rowClass}`}
                                                            data-testid={`mock-nat-tf-${option.label}`}
                                                        >
                                                            <input
                                                                type="radio"
                                                                name={`q-${questionUid}`}
                                                                value={option.value}
                                                                checked={isChecked}
                                                                onChange={() => {
                                                                    if (!isReadOnly) {
                                                                        writeResponse(option.value);
                                                                    }
                                                                }}
                                                                disabled={isReadOnly}
                                                                className="h-[18px] w-[18px] flex-shrink-0 cursor-pointer accent-[#0e76a8] focus:ring-0"
                                                            />
                                                            <span className="mock-option-label text-[16px] font-bold">
                                                                {option.label}
                                                            </span>
                                                        </label>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="flex flex-col items-center p-3 bg-[#f3f4f6] rounded-md border border-gray-300 w-[180px]">
                                            <input
                                                ref={natInputRef}
                                                type="text"
                                                inputMode="text"
                                                data-testid="mock-nat-input"
                                                value={currentResponse !== null && currentResponse !== undefined ? String(currentResponse) : ""}
                                                onChange={handleNatChange}
                                                readOnly={isReadOnly}
                                                className="h-8 w-full mb-2 border-[2px] border-black bg-white px-2 text-[15px] font-bold focus:outline-none"
                                            />
                                            {!isReadOnly ? (
                                                <>
                                                    <button
                                                        type="button"
                                                        className="w-full h-8 mb-2 rounded border border-gray-400 bg-[#e0dfe5] text-[14px] font-bold shadow-sm hover:bg-[#d0cfd5] active:bg-[#c0bfc5]"
                                                        onClick={handleNatBackspace}
                                                    >
                                                        Backspace
                                                    </button>
                                                    <div className="grid grid-cols-3 gap-1.5 mb-2 w-full">
                                                        {['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '.', '-'].map(key => (
                                                            <button
                                                                key={key}
                                                                type="button"
                                                                className="h-9 w-full rounded border border-gray-400 bg-[#f4f4f4] text-[16px] font-bold shadow-sm hover:bg-[#e8e8e8] active:bg-[#d8d8d8]"
                                                                onClick={() => handleNatInsert(key)}
                                                            >
                                                                {key}
                                                            </button>
                                                        ))}
                                                    </div>
                                                    <div className="flex justify-center gap-1.5 mb-2 w-full">
                                                        <button
                                                            type="button"
                                                            className="flex-1 h-8 rounded border border-gray-400 bg-[#e0dfe5] text-[16px] font-bold shadow-sm flex items-center justify-center hover:bg-[#d0cfd5] active:bg-[#c0bfc5]"
                                                            onClick={() => handleNatArrow('left')}
                                                        >
                                                            &#8592;
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="flex-1 h-8 rounded border border-gray-400 bg-[#e0dfe5] text-[16px] font-bold shadow-sm flex items-center justify-center hover:bg-[#d0cfd5] active:bg-[#c0bfc5]"
                                                            onClick={() => handleNatArrow('right')}
                                                        >
                                                            &#8594;
                                                        </button>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        className="w-full h-8 rounded border border-gray-400 bg-[#e0dfe5] text-[14px] font-bold shadow-sm hover:bg-[#d0cfd5] active:bg-[#c0bfc5]"
                                                        onClick={() => writeResponse("")}
                                                    >
                                                        Clear All
                                                    </button>
                                                </>
                                            ) : null}
                                        </div>
                                    )}
                                </div>
                            ) : isMultiNAT ? (
                                <div className="relative z-10 mt-4 flex flex-col gap-3">
                                    <div className="font-semibold text-gray-700">Enter numeric answer for each blank:</div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md">
                                        {Array.from({ length: blankCount }).map((_, idx) => {
                                            const responseArr = Array.isArray(currentResponse) ? currentResponse : [];
                                            const val = responseArr[idx] ?? "";
                                            return (
                                                <div key={idx} className="flex flex-col gap-1">
                                                    <label htmlFor={`mock-multi-nat-${idx}`} className="text-xs font-bold text-gray-600">
                                                        {multiNatLabels[idx] || `Blank ${idx + 1}`}
                                                    </label>
                                                    <input
                                                        id={`mock-multi-nat-${idx}`}
                                                        type="text"
                                                        inputMode="text"
                                                        value={String(val)}
                                                        onChange={(e) => {
                                                            if (isReadOnly) return;
                                                            const next = [...responseArr];
                                                            while (next.length <= idx) next.push("");
                                                            next[idx] = e.target.value;
                                                            writeResponse(next);
                                                        }}
                                                        readOnly={isReadOnly}
                                                        className="h-9 w-full border-[2px] border-black bg-white px-2 text-[15px] font-bold focus:outline-none"
                                                    />
                                                </div>
                                            );
                                        })}
                                    </div>
                                    {!isReadOnly ? (
                                        <button
                                            type="button"
                                            className="w-32 h-8 rounded border border-gray-400 bg-[#e0dfe5] text-[14px] font-bold shadow-sm hover:bg-[#d0cfd5] active:bg-[#c0bfc5]"
                                            onClick={() => writeResponse([])}
                                        >
                                            Clear All
                                        </button>
                                    ) : null}
                                </div>
                            ) : (
                                <div className="mt-2 flex flex-col gap-3">
                                    {displayOptions.length === 0 ? (
                                        <div className="rounded border border-[#e1c3c3] bg-[#fff6f6] px-3 py-2 text-sm text-[#8b2a2a]">
                                            Options unavailable for this question data.
                                        </div>
                                    ) : (
                                        <div
                                            className="mt-1 flex flex-col gap-2"
                                            data-testid="mock-options-display"
                                        >
                                            {displayOptions.length > 0 ? (
                                                <div className="mb-4 flex flex-col gap-2 border-b border-gray-200 pb-4">
                                                    {sanitizedDisplayOptions.map((option, index) => {
                                                        if (!option.sanitizedHtml) return null;
                                                        return (
                                                            <div key={index} className="flex items-start gap-2 text-[15px] text-gray-800">
                                                                <span className="font-bold flex-shrink-0">{OPTION_LABELS[index] ?? option.label}.</span>
                                                                <MathContent
                                                                    as="div"
                                                                    dynamic
                                                                    className="mock-option-text flex-1 overflow-auto"
                                                                >
                                                                    <span dangerouslySetInnerHTML={{ __html: option.sanitizedHtml }} />
                                                                </MathContent>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            ) : null}

                                            <div className="font-semibold text-gray-700 mb-1">Select your answer:</div>
                                            <div className="flex flex-row flex-wrap gap-4">
                                                {displayOptions.map((option, index) => {
                                                    const optionValue = option.label;
                                                    const isChecked = isMSQ
                                                        ? Array.isArray(currentResponse) && currentResponse.includes(optionValue)
                                                        : currentResponse === optionValue;
                                                    const isCorrect = showReviewSpoilers && correctOptionSet.has(optionValue);
                                                    const isIncorrectSelection = showReviewSpoilers && isChecked && !isCorrect && reviewResult?.status !== "excluded";
                                                    const rowClass = showReviewSpoilers
                                                        ? (isCorrect
                                                            ? "border border-[#1e8f3f] bg-[#eef9f1] text-[#0f6f2f]"
                                                            : reviewResult?.status === "excluded" && isChecked
                                                                ? "border border-amber-400 bg-amber-50 text-amber-800"
                                                                : isIncorrectSelection
                                                                    ? "border border-[#cc5d5d] bg-[#fff1f1] text-[#c4302b]"
                                                                    : "border border-gray-300 text-gray-500 opacity-70")
                                                        : (isChecked ? "border-[#0e76a8] bg-[#f0f7fb] text-[#0e76a8] ring-1 ring-[#0e76a8]" : "border-gray-300 text-gray-700");

                                                    return (
                                                        <label
                                                            key={optionValue}
                                                            className={`mock-option-selector flex items-center justify-center gap-2 rounded-md border px-4 py-3 min-w-[70px] ${isReadOnly ? "cursor-default" : "cursor-pointer hover:bg-gray-50 transition-colors"} ${rowClass}`}
                                                            data-testid={`mock-option-selector-${OPTION_LABELS[index] ?? optionValue}`}
                                                        >
                                                            <input
                                                                type={isMSQ ? "checkbox" : "radio"}
                                                                name={`q-${questionUid}`}
                                                                value={optionValue}
                                                                checked={isChecked}
                                                                onChange={() => handleOptionSelect(optionValue)}
                                                                disabled={isReadOnly}
                                                                className={`h-[18px] w-[18px] flex-shrink-0 cursor-pointer accent-[#0e76a8] focus:ring-0 ${isMSQ ? "rounded-sm" : ""}`}
                                                            />
                                                            <span className="mock-option-label text-[16px] font-bold">
                                                                {OPTION_LABELS[index] ?? optionValue}
                                                            </span>
                                                        </label>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {showReviewSpoilers ? (
                        <ReviewSolutionPanel question={currentQuestion} />
                    ) : null}
                </div>
            </div>
        </div>
    );
};

export default MockTestQuestion;
