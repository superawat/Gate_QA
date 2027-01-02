
/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, test } from "vitest";

import {
  appendMockTestHistoryEntry,
  buildMockAttemptHistoryEntry,
  clearMockTestHistory,
  deleteMockTestHistoryEntry,
  MAX_MOCK_HISTORY_BYTES,
  MOCK_TEST_HISTORY_REMOVALS_STORAGE_KEY,
  MOCK_TEST_HISTORY_STORAGE_KEY,
  readMockTestHistory,
  readMockTestHistoryRemovals,
  reconstructMockAttemptReviewData,
  recoverMockHistoryFromBackups,
  renameMockTestHistoryEntry,
  trimMockHistoryToByteBudget,
} from "./mockTestHistory";

describe("mockTestHistory", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  test("buildMockAttemptHistoryEntry captures correct, incorrect, unanswered, and bonus questions", () => {
    const entry = buildMockAttemptHistoryEntry({
      attemptMeta: {
        kindId: "custom",
        kindTitle: "Custom / Topic-based test",
        questionCount: 4,
        durationMinutes: 40,
      },
      questionMetaByUid: {
        "ga:1": { section: "GA", orderIndex: 1, type: "MCQ" },
        "cs:2": { section: "CS", orderIndex: 2, type: "MSQ" },
        "cs:3": { section: "CS", orderIndex: 3, type: "NAT" },
        "cs:4": { section: "CS", orderIndex: 4, type: "MARKS_TO_ALL" },
      },
      questions: [
        { question_uid: "ga:1" },
        { question_uid: "cs:2" },
        { question_uid: "cs:3" },
        { question_uid: "cs:4" },
      ],
      resultSummary: {
        score: 3.6667,
        maxScore: 7,
        attempted: 2,
        correct: 1,
        incorrect: 1,
        unanswered: 1,
        bonus: 1,
        timeAnalysis: {
          totalSeconds: 421,
          averageSeconds: 105,
          slowQuestionCount: 1,
          slowThresholdSeconds: 180,
        },
        perQuestionResult: {
          "ga:1": { questionUid: "ga:1", section: "GA", orderIndex: 1, type: "MCQ", correct: true, answered: true, scoreDelta: 2, timeSpentSeconds: 75 },
          "cs:2": { questionUid: "cs:2", section: "CS", orderIndex: 2, type: "MSQ", correct: false, answered: true, scoreDelta: -0.3333, timeSpentSeconds: 181 },
          "cs:3": { questionUid: "cs:3", section: "CS", orderIndex: 3, type: "NAT", correct: false, answered: false, scoreDelta: 0, timeSpentSeconds: 120 },
          "cs:4": { questionUid: "cs:4", section: "CS", orderIndex: 4, type: "MARKS_TO_ALL", status: "bonus", correct: false, answered: false, scoreDelta: 2, timeSpentSeconds: 45 },
        },
      },
      submittedAt: "2026-04-05T12:30:00.000Z",
    });

    expect(entry).toMatchObject({
      kindId: "custom",
      correct: 1,
      incorrect: 1,
      unanswered: 1,
      bonus: 1,
    });
    expect(entry.correctQuestions).toEqual([
      expect.objectContaining({ questionUid: "ga:1", label: "GA-1", timeSpentSeconds: 75, timeExceededThreshold: false }),
    ]);
    expect(entry.incorrectQuestions).toEqual([
      expect.objectContaining({ questionUid: "cs:2", label: "CS-2", timeSpentSeconds: 181, timeExceededThreshold: true }),
    ]);
    expect(entry.unansweredQuestions).toEqual([
      expect.objectContaining({ questionUid: "cs:3", label: "CS-3" }),
    ]);
    expect(entry.bonusQuestions).toEqual([
      expect.objectContaining({ questionUid: "cs:4", label: "CS-4" }),
    ]);
    expect(entry.timeAnalysis).toMatchObject({
      totalSeconds: 421,
      averageSeconds: 105,
      slowQuestionCount: 1,
    });
  });

  test("appendMockTestHistoryEntry persists newest attempts first", () => {
    appendMockTestHistoryEntry({
      id: "older",
      submittedAt: "2026-04-05T10:00:00.000Z",
      kindId: "full_length",
      kindTitle: "Full-length generated mock",
      questionCount: 65,
      durationMinutes: 180,
      score: 30,
      maxScore: 100,
      attempted: 40,
      correct: 25,
      incorrect: 15,
      unanswered: 25,
      correctQuestions: [],
      incorrectQuestions: [],
      unansweredQuestions: [],
    });

    appendMockTestHistoryEntry({
      id: "newer",
      submittedAt: "2026-04-05T11:00:00.000Z",
      kindId: "paper_mode",
      kindTitle: "Real paper mode",
      selectedPaperLabel: "2026 Set 2",
      questionCount: 65,
      durationMinutes: 180,
      score: 55,
      maxScore: 100,
      attempted: 50,
      correct: 35,
      incorrect: 15,
      unanswered: 15,
      correctQuestions: [],
      incorrectQuestions: [],
      unansweredQuestions: [],
    });

    const history = readMockTestHistory();
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({
      id: "newer",
      selectedPaperLabel: "2026 Set 2",
    });
    expect(history[1]).toMatchObject({
      id: "older",
    });
    expect(window.localStorage.getItem(MOCK_TEST_HISTORY_STORAGE_KEY)).toContain("newer");

    clearMockTestHistory();
    expect(readMockTestHistory()).toEqual([]);
  });

  test("recovers dropped mock attempts from gate_qa_backup_* snapshots and restores them to localStorage", () => {
    // Simulate user completing a custom builder test that was backed up before sync wiped it
    const droppedAttempt = {
      id: "2026-09-17T19:20:00.000Z:custom:25",
      submittedAt: "2026-09-17T19:20:00.000Z",
      kindId: "custom",
      kindTitle: "Custom Builder",
      questionCount: 25,
      score: 45,
    };

    window.localStorage.setItem(
      "gate_qa_backup_1726600000000",
      JSON.stringify({
        timestamp: "2026-09-17T19:20:05.000Z",
        mockHistory: JSON.stringify([droppedAttempt]),
      })
    );

    // Currently gateqa_mock_history_v1 is empty in localStorage
    expect(window.localStorage.getItem(MOCK_TEST_HISTORY_STORAGE_KEY)).toBeNull();

    // recoverMockHistoryFromBackups finds the attempt
    const recovered = recoverMockHistoryFromBackups(window.localStorage);
    expect(recovered).toHaveLength(1);
    expect(recovered[0].id).toBe("2026-09-17T19:20:00.000Z:custom:25");

    // readMockTestHistory automatically recovers it, returns it, and persists back to storage
    const history = readMockTestHistory(window.localStorage);
    expect(history).toHaveLength(1);
    expect(history[0].kindTitle).toBe("Custom Builder");
    expect(window.localStorage.getItem(MOCK_TEST_HISTORY_STORAGE_KEY)).toContain("Custom Builder");
  });

  test("normalizes attempts with fallback fields (startedAt / testId)", () => {
    window.localStorage.setItem(
      MOCK_TEST_HISTORY_STORAGE_KEY,
      JSON.stringify([
        {
          testId: "legacy-1",
          startedAt: "2026-09-15T08:00:00Z",
          kindTitle: "Legacy Test",
          score: 30,
        },
      ])
    );

    const history = readMockTestHistory(window.localStorage);
    expect(history).toHaveLength(1);
    expect(history[0].id).toBe("legacy-1");
    expect(history[0].submittedAt).toBe("2026-09-15T08:00:00Z");
  });

  test("persists custom builder deterministic section labels, userResponse, sectionSummary, track, and reconstructs review data", () => {
    const entry = buildMockAttemptHistoryEntry({
      attemptMeta: {
        kindId: "custom",
        kindTitle: "Custom Builder",
        track: "me",
        questionCount: 3,
        durationMinutes: 15,
      },
      questionMetaByUid: {
        "go:100": { section: "GA", orderIndex: null, type: "MCQ", marks: 1, negativeMarks: 0.33 },
        "pp:me:2024:q1": { section: "CS", orderIndex: null, type: "MSQ", marks: 2, negativeMarks: 0 },
        "pp:me:2024:q2": { section: "CS", orderIndex: null, type: "NAT", marks: 2, negativeMarks: 0 },
      },
      questions: [
        { question_uid: "go:100", subjectLabel: "General Aptitude", subtopics: [{ label: "Verbal Ability" }] },
        { question_uid: "pp:me:2024:q1", subjectLabel: "Thermodynamics", subtopics: [{ label: "First Law" }], track: "me" },
        { question_uid: "pp:me:2024:q2", subjectLabel: "Fluid Mechanics", subtopics: [{ label: "Bernoulli" }], track: "me" },
      ],
      resultSummary: {
        score: 1,
        maxScore: 5,
        attempted: 2,
        correct: 1,
        incorrect: 1,
        unanswered: 1,
        bonus: 0,
        sectionSummary: {
          GA: { total: 1, attempted: 1, correct: 1, incorrect: 0, unanswered: 0, bonus: 0, score: 1, maxScore: 1 },
          CS: { total: 2, attempted: 1, correct: 0, incorrect: 1, unanswered: 1, bonus: 0, score: 0, maxScore: 4 },
        },
        timeAnalysis: { totalSeconds: 95, averageSeconds: 32, slowQuestionCount: 0, slowThresholdSeconds: 180 },
        perQuestionResult: {
          "go:100": { section: "GA", orderIndex: null, type: "MCQ", correct: true, answered: true, response: "B", scoreDelta: 1, timeSpentSeconds: 30 },
          "pp:me:2024:q1": { section: "CS", orderIndex: null, type: "MSQ", correct: false, answered: true, response: ["A", "C"], scoreDelta: 0, timeSpentSeconds: 45 },
          "pp:me:2024:q2": { section: "CS", orderIndex: null, type: "NAT", correct: false, answered: false, response: "", scoreDelta: 0, timeSpentSeconds: 20 },
        },
      },
      submittedAt: "2026-12-03T10:00:00.000Z",
    });

    expect(entry.track).toBe("me");
    expect(entry.gaUids).toEqual(["go:100"]);
    expect(entry.csUids).toEqual(["pp:me:2024:q1", "pp:me:2024:q2"]);
    expect(entry.correctQuestions[0]).toMatchObject({
      questionUid: "go:100",
      label: "GA-1",
      userResponse: "B",
      marks: 1,
      subjectLabel: "General Aptitude",
      subtopicLabel: "Verbal Ability",
    });
    expect(entry.incorrectQuestions[0]).toMatchObject({
      questionUid: "pp:me:2024:q1",
      label: "CS-1",
      userResponse: ["A", "C"],
      subjectLabel: "Thermodynamics",
    });
    expect(entry.unansweredQuestions[0]).toMatchObject({
      questionUid: "pp:me:2024:q2",
      label: "CS-2",
    });
    expect(entry.unansweredQuestions[0].userResponse).toBeUndefined();

    const reconstructed = reconstructMockAttemptReviewData(entry, {
      resolveAnswerForQuestion: (q) => (
        q.question_uid === "go:100" ? { type: "MCQ", answer: "B" } : { type: "MSQ", answer: ["A", "B"] }
      ),
    });
    expect(reconstructed.gaUids).toEqual(["go:100"]);
    expect(reconstructed.csUids).toEqual(["pp:me:2024:q1", "pp:me:2024:q2"]);
    expect(reconstructed.responses).toEqual({
      "go:100": "B",
      "pp:me:2024:q1": ["A", "C"],
    });
    expect(reconstructed.missedUids).toEqual(["pp:me:2024:q1", "pp:me:2024:q2"]);
    expect(reconstructed.resultSummary.sectionSummary.CS.total).toBe(2);
    expect(reconstructed.outcomeItems).toHaveLength(3);
  });

  test("trimMockHistoryToByteBudget prunes oldest entries before exceeding MAX_MOCK_HISTORY_BYTES", () => {
    const padding = "x".repeat(4000);
    const largeEntries = Array.from({ length: 10 }, (_, idx) => ({
      id: `entry-${idx}`,
      submittedAt: `2026-12-03T10:0${idx}:00.000Z`,
      payload: padding,
    }));

    const trimmed = trimMockHistoryToByteBudget(largeEntries, 10000);
    expect(trimmed.length).toBeGreaterThanOrEqual(1);
    expect(trimmed.length).toBeLessThan(10);
    expect(trimmed[0].id).toBe("entry-0");
    expect(MAX_MOCK_HISTORY_BYTES).toBeLessThan(524288);
  });

  test("preserves bonusReason on bonusQuestions through history normalization and review reconstruction", () => {
    const entry = buildMockAttemptHistoryEntry({
      attemptMeta: {
        kindId: "paper_mode",
        kindTitle: "Past Papers",
        selectedPaperLabel: "2023",
        track: "cse",
        questionCount: 2,
        durationMinutes: 180,
      },
      questionMetaByUid: {
        "go:399254": { section: "GA", orderIndex: 2, type: "MCQ", marks: 1, negativeMarks: 0, autoAwarded: true, bonusReason: "mock_data_issue" },
        "go:399255": { section: "GA", orderIndex: 1, type: "MCQ", marks: 1, negativeMarks: 0.33 },
      },
      questions: [
        { question_uid: "go:399255", subjectLabel: "General Aptitude" },
        { question_uid: "go:399254", subjectLabel: "General Aptitude", autoAwarded: true, bonusReason: "mock_data_issue" },
      ],
      resultSummary: {
        score: 2,
        maxScore: 2,
        attempted: 1,
        correct: 1,
        incorrect: 0,
        unanswered: 0,
        bonus: 1,
        excluded: 0,
        sectionSummary: {
          GA: { total: 2, attempted: 1, correct: 1, incorrect: 0, unanswered: 0, bonus: 1, excluded: 0, score: 2, maxScore: 2 },
          CS: { total: 0, attempted: 0, correct: 0, incorrect: 0, unanswered: 0, bonus: 0, excluded: 0, score: 0, maxScore: 0 },
        },
        perQuestionResult: {
          "go:399255": { section: "GA", orderIndex: 1, type: "MCQ", correct: true, answered: true, response: "B", scoreDelta: 1, timeSpentSeconds: 20 },
          "go:399254": { section: "GA", orderIndex: 2, type: "MCQ", status: "bonus", autoAwarded: true, bonusReason: "mock_data_issue", answered: false, scoreDelta: 1, timeSpentSeconds: 5 },
        },
      },
      submittedAt: "2026-12-17T10:00:00.000Z",
    });

    expect(entry.bonus).toBe(1);
    expect(entry.bonusQuestions[0].bonusReason).toBe("mock_data_issue");

    const reconstructed = reconstructMockAttemptReviewData(entry);
    expect(reconstructed.resultSummary.bonus).toBe(1);
    expect(reconstructed.resultSummary.maxScore).toBe(2);
    expect(reconstructed.resultSummary.perQuestionResult["go:399254"]).toMatchObject({
      status: "bonus",
      autoAwarded: true,
      bonusReason: "mock_data_issue",
      scoreDelta: 1,
    });
  });

  test("reconstructMockAttemptReviewData enriches legacy saved sectionSummary with derived negative marks, accuracy, and typeBreakdown", () => {
    const legacyEntry = {
      id: "legacy-metrics-1",
      submittedAt: "2026-10-01T10:00:00.000Z",
      kindId: "paper_mode",
      kindTitle: "Past Papers",
      score: 1.3333,
      maxScore: 5,
      attempted: 3,
      correct: 1,
      incorrect: 2,
      unanswered: 0,
      bonus: 0,
      sectionSummary: {
        GA: { total: 2, attempted: 2, correct: 1, incorrect: 1, unanswered: 0, bonus: 0, excluded: 0, score: 1.3333, maxScore: 4 },
        CS: { total: 1, attempted: 1, correct: 0, incorrect: 1, unanswered: 0, bonus: 0, excluded: 0, score: 0, maxScore: 1 },
      },
      correctQuestions: [
        { questionUid: "ga:1", section: "GA", orderIndex: 1, type: "MCQ", marks: 2, scoreDelta: 2, timeSpentSeconds: 30 },
      ],
      incorrectQuestions: [
        { questionUid: "ga:2", section: "GA", orderIndex: 2, type: "MCQ", marks: 2, scoreDelta: -0.6667, timeSpentSeconds: 45 },
        { questionUid: "cs:1", section: "CS", orderIndex: 1, type: "MSQ", marks: 1, scoreDelta: 0, timeSpentSeconds: 20 },
      ],
      unansweredQuestions: [],
      bonusQuestions: [],
    };

    const reconstructed = reconstructMockAttemptReviewData(legacyEntry);
    expect(reconstructed.resultSummary).toMatchObject({
      positiveMarks: 2,
      negativeMarks: 0.6667,
      negativeQuestionCount: 1,
      accuracy: 33.3,
      attemptRate: 100,
      scorePercentage: 26.7,
    });
    expect(reconstructed.resultSummary.sectionSummary.GA).toMatchObject({
      positiveMarks: 2,
      negativeMarks: 0.6667,
      accuracy: 50,
    });
    expect(reconstructed.resultSummary.sectionSummary.CS).toMatchObject({
      positiveMarks: 0,
      negativeMarks: 0,
      accuracy: 0,
    });
    expect(reconstructed.resultSummary.typeBreakdown).toEqual([
      expect.objectContaining({ type: "MCQ", negativeMarks: 0.6667, accuracy: 50 }),
      expect.objectContaining({ type: "MSQ", negativeMarks: 0, accuracy: 0 }),
    ]);
  });

  test("deleteMockTestHistoryEntry writes tombstone, scrubs backup snapshots, and blocks resurrection", () => {
    const keep = {
      id: "attempt-keep",
      submittedAt: "2026-12-23T20:06:44.325Z",
      kindId: "custom",
      kindTitle: "Custom Builder",
      score: 51,
      maxScore: 94,
    };
    const drop = {
      id: "attempt-drop",
      submittedAt: "2026-12-22T17:37:22.258Z",
      kindId: "custom",
      kindTitle: "Custom Builder",
      score: 0,
      maxScore: 96,
    };

    appendMockTestHistoryEntry(keep, window.localStorage);
    appendMockTestHistoryEntry(drop, window.localStorage);
    window.localStorage.setItem(
      "gate_qa_backup_1798000000000",
      JSON.stringify({
        timestamp: "2026-12-23T20:10:00.000Z",
        mockHistory: JSON.stringify([keep, drop]),
      })
    );

    const result = deleteMockTestHistoryEntry("attempt-drop", window.localStorage);
    expect(result.deleted).toBe(true);
    expect(result.history.map((h) => h.id)).toEqual(["attempt-keep"]);
    expect(readMockTestHistoryRemovals(window.localStorage)).toEqual(["attempt-drop"]);
    expect(JSON.parse(window.localStorage.getItem(MOCK_TEST_HISTORY_REMOVALS_STORAGE_KEY))).toEqual(["attempt-drop"]);

    // Backup snapshot is scrubbed immediately
    const scrubbedBackup = JSON.parse(window.localStorage.getItem("gate_qa_backup_1798000000000"));
    expect(JSON.parse(scrubbedBackup.mockHistory).map((h) => h.id)).toEqual(["attempt-keep"]);

    // Even if a stale backup still holds attempt-drop, tombstone prevents resurrection
    window.localStorage.setItem(
      "gate_qa_backup_1798000000001",
      JSON.stringify({
        timestamp: "2026-12-23T20:11:00.000Z",
        mockHistory: JSON.stringify([drop]),
      })
    );
    expect(recoverMockHistoryFromBackups(window.localStorage).map((h) => h.id)).toEqual(["attempt-keep"]);
    expect(readMockTestHistory(window.localStorage).map((h) => h.id)).toEqual(["attempt-keep"]);
  });

  test("readMockTestHistory strips entries already listed in removals tombstone key", () => {
    window.localStorage.setItem(
      MOCK_TEST_HISTORY_STORAGE_KEY,
      JSON.stringify([
        { id: "attempt-a", submittedAt: "2026-12-22T10:00:00.000Z", kindTitle: "Mock A" },
      ])
    );
    window.localStorage.setItem(
      MOCK_TEST_HISTORY_REMOVALS_STORAGE_KEY,
      JSON.stringify(["attempt-a"])
    );

    expect(readMockTestHistory(window.localStorage)).toEqual([]);
    expect(JSON.parse(window.localStorage.getItem(MOCK_TEST_HISTORY_STORAGE_KEY))).toEqual([]);
  });

  test("renameMockTestHistoryEntry trims, caps length, preserves through review, and clears blank titles with timestamp", () => {
    appendMockTestHistoryEntry({
      id: "attempt-custom-1",
      submittedAt: "2027-01-02T05:34:00.000Z",
      kindId: "custom",
      kindTitle: "Custom Builder",
      questionCount: 1,
      score: 2,
      maxScore: 2,
      attempted: 1,
      correct: 1,
      incorrect: 0,
      unanswered: 0,
      correctQuestions: [
        { questionUid: "cs:1", section: "CS", orderIndex: 1, type: "MCQ", marks: 2, scoreDelta: 2, timeSpentSeconds: 30 },
      ],
    }, window.localStorage);

    const renamed = renameMockTestHistoryEntry(
      "attempt-custom-1",
      `  ${"A".repeat(100)}  `,
      window.localStorage
    );
    expect(renamed.updated).toBe(true);
    expect(renamed.entry.customTitle).toHaveLength(80);
    expect(renamed.entry.customTitleUpdatedAt).toBeTruthy();

    const stored = readMockTestHistory(window.localStorage);
    expect(stored[0].customTitle).toHaveLength(80);
    expect(reconstructMockAttemptReviewData(stored[0]).attemptMeta.customTitle).toHaveLength(80);

    const cleared = renameMockTestHistoryEntry("attempt-custom-1", "   ", window.localStorage);
    expect(cleared.updated).toBe(true);
    expect(cleared.entry.customTitle).toBeUndefined();
    expect(cleared.entry.customTitleUpdatedAt).toBeTruthy();
  });

  test("renameMockTestHistoryEntry rejects non-custom attempts and avoids evicting an oversized oldest attempt", () => {
    appendMockTestHistoryEntry({
      id: "attempt-paper-1",
      submittedAt: "2027-01-01T05:34:00.000Z",
      kindId: "paper_mode",
      kindTitle: "Past Paper",
      selectedPaperLabel: "GATE CSE 2024",
      questionCount: 1,
      score: 1,
      maxScore: 1,
      attempted: 1,
      correct: 1,
      incorrect: 0,
      unanswered: 0,
      correctQuestions: [],
    }, window.localStorage);

    const rejected = renameMockTestHistoryEntry("attempt-paper-1", "My Custom Name", window.localStorage);
    expect(rejected.updated).toBe(false);
    expect(readMockTestHistory(window.localStorage)[0].customTitle).toBeUndefined();

    // Seed an oversized pair where adding customTitle pushes total slightly past MAX_MOCK_HISTORY_BYTES
    const buildLargeQuestionList = (count, prefix) => Array.from({ length: count }, (_, idx) => ({
      questionUid: `${prefix}:${idx}`,
      label: `CS-${idx + 1}`,
      section: "CS",
      orderIndex: idx + 1,
      type: "MCQ",
      marks: 1,
      scoreDelta: 1,
      timeSpentSeconds: 10,
      subjectLabel: "X".repeat(75),
      subtopicLabel: "Y".repeat(75),
    }));
    window.localStorage.setItem(MOCK_TEST_HISTORY_STORAGE_KEY, JSON.stringify([
      {
        id: "newer-heavy",
        submittedAt: "2027-01-02T05:34:00.000Z",
        kindId: "custom",
        kindTitle: "Custom Builder",
        correctQuestions: buildLargeQuestionList(900, "new"),
      },
      {
        id: "older-heavy",
        submittedAt: "2027-01-01T05:34:00.000Z",
        kindId: "custom",
        kindTitle: "Custom Builder",
        correctQuestions: buildLargeQuestionList(900, "old"),
      },
    ]));

    const evicted = renameMockTestHistoryEntry("older-heavy", "Old Attempt", window.localStorage);
    expect(evicted.updated).toBe(false);
    expect(evicted.entry).toBeNull();
  });
});
