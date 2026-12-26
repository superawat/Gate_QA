import React from "react";
import { useMockTest } from "../../contexts/MockTestContext";
import { formatMockTimeSpent, resolveCoreSectionTrack, getBranchSectionInfo } from "../../utils/mockTest";
import GateStatusIcon, {
    GATE_VISUAL_STATUS,
    getGateStatusModifier,
    getGateVisualStatus,
    getReviewVisualStatus,
} from "./GateStatusIcon";

const hasReattemptAnswer = (value) => {
    if (value === undefined || value === null) return false;
    if (Array.isArray(value)) {
        return value.some((item) => String(item ?? "").trim() !== "");
    }
    return String(value).trim() !== "";
};

const QuestionPalette = ({
    isCollapsed = false,
    isReviewPhase = false,
    isReattemptMode = false,
    reattemptResponses = {},
    onToggleCollapsed,
}) => {
    const {
        currentQuestion,
        questions,
        sectionQuestions,
        currentSection,
        currentSectionIndex,
        goToQuestion,
        questionStates,
        resultSummary,
        STATUS,
        attemptMeta,
    } = useMockTest();

    const resolvedTrack = resolveCoreSectionTrack({ currentQuestion, questions, attemptMeta });
    const activeBranchInfo = getBranchSectionInfo(resolvedTrack);
    const coreSectionTitle = activeBranchInfo.paletteTitle || activeBranchInfo.full;

    const activeReattemptPalette = Boolean(isReviewPhase && isReattemptMode);

    const stats = activeReattemptPalette
        ? {
            reattemptAttempted: 0,
            reattemptUnattempted: 0,
        }
        : isReviewPhase
            ? {
                [GATE_VISUAL_STATUS.CORRECT]: 0,
                [GATE_VISUAL_STATUS.INCORRECT]: 0,
                [GATE_VISUAL_STATUS.NOT_VISITED]: 0,
                [GATE_VISUAL_STATUS.BONUS]: 0,
            }
            : {
                [GATE_VISUAL_STATUS.ANSWERED]: 0,
                [GATE_VISUAL_STATUS.NOT_ANSWERED]: 0,
                [GATE_VISUAL_STATUS.NOT_VISITED]: 0,
                [GATE_VISUAL_STATUS.MARKED]: 0,
                [GATE_VISUAL_STATUS.ANSWERED_MARKED]: 0,
            };

    questions.forEach((question) => {
        if (activeReattemptPalette) {
            if (hasReattemptAnswer(reattemptResponses?.[question.question_uid])) {
                stats.reattemptAttempted += 1;
            } else {
                stats.reattemptUnattempted += 1;
            }
        } else if (isReviewPhase) {
            const result = resultSummary?.perQuestionResult?.[question.question_uid] || null;
            const vs = getReviewVisualStatus(result);
            if (vs in stats) {
                stats[vs] += 1;
            }
        } else {
            const visualStatus = getGateVisualStatus(
                questionStates[question.question_uid] || STATUS.NOT_VISITED,
                STATUS
            );
            stats[visualStatus] = (stats[visualStatus] || 0) + 1;
        }
    });

    const activeSectionQuestions = currentSection === "CS"
        ? sectionQuestions.CS
        : sectionQuestions.GA;

    const legendRows = activeReattemptPalette
        ? [
            {
                key: "reattempt-attempted",
                status: GATE_VISUAL_STATUS.ANSWERED,
                count: stats.reattemptAttempted || 0,
                label: "Attempted",
                iconClassName: "gate-status--reattempt-attempted",
                testId: "legend-status-reattempt-attempted",
            },
            {
                key: "reattempt-unattempted",
                status: GATE_VISUAL_STATUS.NOT_VISITED,
                count: stats.reattemptUnattempted || 0,
                label: "Not Attempted",
                testId: "legend-status-reattempt-unattempted",
            },
        ]
        : isReviewPhase
            ? [
                {
                    status: GATE_VISUAL_STATUS.CORRECT,
                    label: "Correct",
                    testId: "legend-status-correct",
                },
                {
                    status: GATE_VISUAL_STATUS.INCORRECT,
                    label: "Incorrect",
                    testId: "legend-status-incorrect",
                },
                {
                    status: GATE_VISUAL_STATUS.NOT_VISITED,
                    label: "Unanswered",
                    testId: "legend-status-unanswered",
                },
                ...(stats[GATE_VISUAL_STATUS.BONUS] > 0 ? [{
                    status: GATE_VISUAL_STATUS.BONUS,
                    label: "Bonus",
                    testId: "legend-status-bonus",
                }] : []),
            ]
            : [
                {
                    status: GATE_VISUAL_STATUS.ANSWERED,
                    label: "Answered",
                    testId: "legend-status-answered",
                },
                {
                    status: GATE_VISUAL_STATUS.NOT_ANSWERED,
                    label: "Not Answered",
                    testId: "legend-status-not-answered",
                },
                {
                    status: GATE_VISUAL_STATUS.NOT_VISITED,
                    label: "Not Visited",
                    testId: "legend-status-not-visited",
                },
                {
                    status: GATE_VISUAL_STATUS.MARKED,
                    label: "Marked for Review",
                    testId: "legend-status-marked",
                },
                {
                    status: GATE_VISUAL_STATUS.ANSWERED_MARKED,
                    label: "Answered & Marked for Review",
                    wide: true,
                    testId: "legend-status-answered-marked",
                },
            ];

    return (
        <div className="mocktest-palette-root relative flex h-full w-full flex-col overflow-visible">
            <button
                type="button"
                onClick={onToggleCollapsed}
                aria-expanded={!isCollapsed}
                aria-controls="mocktest-palette-content"
                aria-label={isCollapsed ? "Expand question palette" : "Collapse question palette"}
                className="mocktest-collapse-tab"
            >
                {isCollapsed ? "\u203A" : "\u2039"}
            </button>

            <div
                id="mocktest-palette-content"
                className={`mocktest-palette-content flex min-h-0 flex-1 flex-col overflow-hidden transition-opacity duration-200 ${isCollapsed ? "pointer-events-none opacity-0 overflow-hidden" : "opacity-100"}`}
            >
                <div className="mocktest-legend-wrap">
                    <div className="mocktest-legend-grid">
                        {legendRows.map((row) => (
                            <div
                                key={row.key || row.status}
                                className={`mocktest-legend-item ${row.wide ? "mocktest-legend-item-wide" : ""}`}
                            >
                                <GateStatusIcon
                                    variant="legend"
                                    status={row.status}
                                    value={row.count !== undefined ? row.count : (stats[row.status] || 0)}
                                    className={row.iconClassName || ""}
                                    data-testid={row.testId}
                                />
                                <span>{row.label}</span>
                            </div>
                        ))}
                    </div>
                </div>

                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                    <div className="mocktest-palette-section-header">
                        {currentSection === "GA" ? "General Aptitude" : coreSectionTitle}
                    </div>
                    <div className="mocktest-palette-choose-header">
                        Choose a Question
                    </div>

                    <div className="mocktest-palette-scroll min-h-0 flex-1 overflow-y-auto p-2.5">
                        <div className="mocktest-palette-grid pb-3">
                            {activeSectionQuestions.map((question, index) => {
                                const isCurrent = index === currentSectionIndex;
                                const isReattemptAttempted = activeReattemptPalette
                                    && hasReattemptAnswer(reattemptResponses?.[question.question_uid]);
                                const questionResult = (!activeReattemptPalette && isReviewPhase)
                                    ? (resultSummary?.perQuestionResult?.[question.question_uid] || null)
                                    : null;
                                const visualStatus = activeReattemptPalette
                                    ? (isReattemptAttempted ? GATE_VISUAL_STATUS.ANSWERED : GATE_VISUAL_STATUS.NOT_VISITED)
                                    : isReviewPhase
                                        ? getReviewVisualStatus(questionResult)
                                        : getGateVisualStatus(
                                            questionStates[question.question_uid] || STATUS.NOT_VISITED,
                                            STATUS
                                        );
                                const statusModifier = activeReattemptPalette
                                    ? (isReattemptAttempted ? "reattempt-attempted" : "not-visited")
                                    : getGateStatusModifier(visualStatus);
                                const timeExceeded = !activeReattemptPalette
                                    && isReviewPhase
                                    && Boolean(questionResult?.timeExceededThreshold);
                                const timeLabel = (!activeReattemptPalette && isReviewPhase)
                                    ? `Time spent: ${formatMockTimeSpent(questionResult?.timeSpentSeconds)}`
                                    : undefined;

                                const statusLabel = activeReattemptPalette
                                    ? (isReattemptAttempted ? "Attempted" : "Not Attempted")
                                    : isReviewPhase
                                        ? ({
                                            [GATE_VISUAL_STATUS.CORRECT]: "Correct",
                                            [GATE_VISUAL_STATUS.INCORRECT]: "Incorrect",
                                            [GATE_VISUAL_STATUS.NOT_VISITED]: "Unanswered",
                                            [GATE_VISUAL_STATUS.NOT_ANSWERED]: "No answer record",
                                            [GATE_VISUAL_STATUS.BONUS]: "Bonus",
                                        }[visualStatus] ?? "Unknown")
                                        : undefined;

                                const tileAriaLabel = activeReattemptPalette
                                    ? `Question ${index + 1} — ${statusLabel}`
                                    : isReviewPhase
                                        ? `Question ${index + 1} — ${statusLabel}${timeExceeded ? ` (slow: ${formatMockTimeSpent(questionResult?.timeSpentSeconds)})` : ""}`
                                        : `Question ${index + 1}`;

                                const tileTitle = activeReattemptPalette
                                    ? `Question ${index + 1}: ${statusLabel}`
                                    : isReviewPhase
                                        ? `Question ${index + 1}: ${statusLabel}${timeLabel ? `. ${timeLabel}` : ""}`
                                        : undefined;

                                return (
                                    <button
                                        key={question.question_uid}
                                        type="button"
                                        onClick={() => goToQuestion(index, currentSection)}
                                        data-status={activeReattemptPalette ? (isReattemptAttempted ? "REATTEMPT_ATTEMPTED" : "REATTEMPT_UNATTEMPTED") : visualStatus}
                                        data-time-warning={timeExceeded ? "true" : undefined}
                                        data-testid={`tile-status-${statusModifier}`}
                                        aria-current={isCurrent ? "true" : undefined}
                                        aria-label={tileAriaLabel}
                                        title={tileTitle}
                                        className={`palette-btn gate-tile gate-tile--${statusModifier} ${timeExceeded ? "gate-tile--slow-time" : ""} ${isCurrent ? "gate-current-ring" : ""}`}
                                    >
                                        <GateStatusIcon
                                            variant="tile"
                                            status={visualStatus}
                                            value={index + 1}
                                            className={isReattemptAttempted ? "gate-status--reattempt-attempted" : ""}
                                        />
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default QuestionPalette;
