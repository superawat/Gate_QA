/**
 * @vitest-environment jsdom
 */
import React from "react";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { MockTestProvider, useMockTest, useMockTimer, isValidStoredAttempt } from "./MockTestContext";
import { MockCatalogService } from "../services/MockCatalogService";
import { AnswerService } from "../services/AnswerService";
import { IsroQuestionService } from "../services/IsroQuestionService";
import { UgcnetQuestionService } from "../services/UgcnetQuestionService";
import { readMockTestHistory } from "../utils/mockTestHistory";
import {
  APTITUDE_PROGRESS_STORAGE_KEY,
  ISRO_PROGRESS_STORAGE_KEY,
  PRACTICE_PROGRESS_STORAGE_KEY,
  UGCNET_PROGRESS_STORAGE_KEY,
} from "../utils/practiceProgress";
import { mergeMockHistoryIntoProgress } from "../utils/weakTopicAnalyzer";

const aptitudeMock = vi.hoisted(() => ({
  loaded: true,
  questions: [],
  init: vi.fn(async () => {}),
}));

let mockAllQuestions = [];
let mockEligibleQuestionsOverride;
const mockMarkQuestionsSolved = vi.fn();

vi.mock("./FilterContext", () => ({
  useFilterState: () => ({
    allQuestions: mockAllQuestions,
    ...(mockEligibleQuestionsOverride !== undefined
      ? { mockEligibleQuestions: mockEligibleQuestionsOverride }
      : {}),
  }),
  useFilterActions: () => ({
    markQuestionsSolved: mockMarkQuestionsSolved,
  }),
}));

vi.mock("../services/AptitudeQuestionService", () => ({
  AptitudeQuestionService: {
    get loaded() {
      return aptitudeMock.loaded;
    },
    get questions() {
      return aptitudeMock.questions;
    },
    get loadError() {
      return "";
    },
    init: aptitudeMock.init,
  },
}));

const DEFAULT_OPTIONS = [
  { label: "A", text: "A", html: "A" },
  { label: "B", text: "B", html: "B" },
  { label: "C", text: "C", html: "C" },
  { label: "D", text: "D", html: "D" },
];

const seedFixtureAnswer = (question_uid, type = "MCQ") => {
  const normalizedType = String(type || "MCQ").trim().toUpperCase();
  if (normalizedType === "NAT") {
    AnswerService.answersByQuestionUid[question_uid] = { type: "NAT", answer: "42", tolerance: { abs: 0.1 } };
  } else if (normalizedType === "MULTI_NAT" || normalizedType === "MULTI_BLANK_NAT") {
    AnswerService.answersByQuestionUid[question_uid] = { type: "MULTI_NAT", answer: ["10", "20"] };
  } else if (normalizedType === "MTA" || normalizedType === "MARKS_TO_ALL") {
    AnswerService.answersByQuestionUid[question_uid] = { type: "MTA", answer: "MTA" };
  } else if (normalizedType === "MSQ") {
    AnswerService.answersByQuestionUid[question_uid] = { type: "MSQ", answer: ["A", "C"] };
  } else {
    AnswerService.answersByQuestionUid[question_uid] = { type: "MCQ", answer: "A" };
  }
};

const buildQuestion = (question_uid, subject, yearSetKey, year, type = "MCQ") => {
  const normalizedType = String(type || "MCQ").trim().toUpperCase();
  seedFixtureAnswer(question_uid, normalizedType);

  const isNat = normalizedType === "NAT" || normalizedType === "MULTI_NAT" || normalizedType === "MULTI_BLANK_NAT";
  return {
    question_uid,
    title: question_uid,
    subject,
    subjectSlug: subject === "General Aptitude" ? "ga" : "os",
    question: `<p>${question_uid}</p>`,
    normalizedOptions: isNat ? [] : DEFAULT_OPTIONS,
    type: normalizedType.toLowerCase(),
    exam: { yearSetKey, year },
  };
};

const buildAptitudeQuestion = (question_uid, subject = "English", subtopic = "Spot the Error") => ({
  question_uid,
  uid: question_uid,
  id: question_uid,
  title: `${subject} Practice`,
  subject,
  subjectLabel: subject,
  subjectSlug: subject.toLowerCase(),
  question: `<p>${question_uid}</p>`,
  normalizedOptions: [
    { label: "A", text: "A", html: "A" },
    { label: "B", text: "B", html: "B" },
    { label: "C", text: "C", html: "C" },
    { label: "D", text: "D", html: "D" },
  ],
  subtopics: [{ slug: subtopic.toLowerCase().replaceAll(" ", "-"), label: subtopic }],
  type: "mcq",
  answerMeta: { type: "MCQ", answer: "A", source: "aptitude_embedded" },
  exam: { year: null, yearSetKey: null, paper: "Aptitude" },
});

describe("MockTestContext", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.sessionStorage.clear();
    window.localStorage.clear();
    mockAllQuestions = [];
    aptitudeMock.loaded = true;
    aptitudeMock.questions = [];
    mockMarkQuestionsSolved.mockReset();
    aptitudeMock.init.mockClear();
    MockCatalogService.reset();
    AnswerService.answersByQuestionUid = {};
    AnswerService.answersByUid = {};
    AnswerService.answersByExamUid = {};
    AnswerService.unsupportedQuestionUids = new Set();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllTimers();
    vi.useRealTimers();
    MockCatalogService.reset();
  });

  test("keeps strict GA/CS counts and preserves section-local index on toggle", async () => {
    const ga = Array.from({ length: 10 }, (_, index) => buildQuestion(`ga:${index + 1}`, "General Aptitude", "2024-s1", 2024));
    const cs = Array.from({ length: 55 }, (_, index) => buildQuestion(`cs:${index + 1}`, "Operating System", "2024-s1", 2024));
    mockAllQuestions = [...ga, ...cs];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [{ yearSetKey: "2024-s1", paperReady: true, year: 2024, label: "2024 Set 1", gaCount: 10, csCount: 55 }],
      byQuestionUid: Object.fromEntries([
        ...ga.map((question, index) => [question.question_uid, {
          questionUid: question.question_uid,
          section: "GA",
          type: "MCQ",
          marks: index < 5 ? 1 : 2,
          negativeMarks: index < 5 ? 0.3333333333 : 0.6666666667,
          yearSetKey: "2024-s1",
          orderIndex: index + 1,
          scorable: true,
          paperReady: true,
        }]),
        ...cs.map((question, index) => [question.question_uid, {
          questionUid: question.question_uid,
          section: "CS",
          type: "MCQ",
          marks: index < 25 ? 1 : 2,
          negativeMarks: index < 25 ? 0.3333333333 : 0.6666666667,
          yearSetKey: "2024-s1",
          orderIndex: index + 1,
          scorable: true,
          paperReady: true,
        }]),
      ]),
      scorableQuestionUids: [...ga, ...cs].map((question) => question.question_uid),
    });
    MockCatalogService.loaded = true;

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    act(() => {
      const started = latest.startTest({
        gaQuestions: ga,
        csQuestions: cs,
        meta: {
          strictSectionCounts: { GA: 10, CS: 55 },
        },
      });
      expect(started).toBe(true);
    });

    await waitFor(() => {
      expect(latest.sectionQuestionUids.GA).toHaveLength(10);
      expect(latest.sectionQuestionUids.CS).toHaveLength(55);
      expect(latest.currentSection).toBe("GA");
      expect(latest.currentQuestion.question_uid).toBe("ga:1");
    });

    act(() => {
      latest.goToQuestion(3, "GA");
      latest.setCurrentSection("CS");
      latest.goToQuestion(16, "CS");
      latest.setCurrentSection("GA");
    });

    await waitFor(() => {
      expect(latest.currentSection).toBe("GA");
      expect(latest.currentSectionIndex).toBe(3);
      expect(latest.currentQuestion.question_uid).toBe("ga:4");
    });
  });

  test("includes aptitude questions in mock pool", async () => {
    const aptitudeQuestion = buildAptitudeQuestion("APT-ENG-0001", "English", "Spot the Error");
    aptitudeMock.questions = [aptitudeQuestion];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {},
      scorableQuestionUids: [],
    });
    MockCatalogService.loaded = true;

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
      expect(latest.aptitudeMockLoading).toBe(false);
    });

    // Aptitude questions should appear in the mock pool
    expect(latest.mockQuestionPool.filter(
      (q) => q.question_uid.startsWith("APT-")
    )).toHaveLength(1);
    expect(latest.questionMetaByUid["APT-ENG-0001"]).toBeDefined();
  });

  test("empty NAT values stay unanswered and submitTest stores a result summary", async () => {
    const natQuestion = buildQuestion("cs:nat", "Operating System", "2024-s1", 2024, "NAT");
    mockAllQuestions = [natQuestion];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "cs:nat": {
          questionUid: "cs:nat",
          section: "CS",
          type: "NAT",
          marks: 2,
          negativeMarks: 0,
          yearSetKey: "2024-s1",
          orderIndex: 1,
          scorable: true,
          paperReady: false,
        },
      },
      scorableQuestionUids: ["cs:nat"],
    });
    MockCatalogService.loaded = true;
    AnswerService.answersByQuestionUid["cs:nat"] = {
      type: "NAT",
      answer: "42",
      tolerance: { abs: 0.1 },
    };

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    act(() => {
      latest.startTest({
        csQuestions: [natQuestion],
        meta: { kindId: "custom" },
      });
    });

    await waitFor(() => {
      expect(latest.testActive).toBe(true);
    });

    act(() => {
      latest.saveResponse("cs:nat", "");
      latest.saveAndNext();
    });

    await waitFor(() => {
      expect(latest.questionStates["cs:nat"]).toBe(latest.STATUS.NOT_ANSWERED);
    });

    act(() => {
      latest.submitTest();
    });

    await waitFor(() => {
      expect(latest.testSubmitted).toBe(true);
      expect(latest.resultSummary).toMatchObject({
        attempted: 0,
        unanswered: 1,
        score: 0,
      });
    });

    expect(readMockTestHistory()).toEqual([
      expect.objectContaining({
        kindId: "custom",
        unanswered: 1,
      }),
    ]);
    expect(mockMarkQuestionsSolved).not.toHaveBeenCalled();
  });

  test("correct mock answers are marked solved in the shared question progress store", async () => {
    const question = buildQuestion("ga:1", "General Aptitude", "2024-s1", 2024);
    mockAllQuestions = [question];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:1": {
          questionUid: "ga:1",
          section: "GA",
          type: "MCQ",
          marks: 1,
          negativeMarks: 0.3333333333,
          yearSetKey: "2024-s1",
          orderIndex: 1,
          scorable: true,
          paperReady: false,
        },
      },
      scorableQuestionUids: ["ga:1"],
    });
    MockCatalogService.loaded = true;
    AnswerService.answersByQuestionUid["ga:1"] = {
      type: "MCQ",
      answer: "A",
    };

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    act(() => {
      latest.startTest({
        gaQuestions: [question],
        meta: { kindId: "custom" },
      });
    });

    await waitFor(() => {
      expect(latest.testActive).toBe(true);
    });

    act(() => {
      latest.saveResponse("ga:1", "A");
    });

    await waitFor(() => {
      expect(latest.responses["ga:1"]).toBe("A");
    });

    act(() => {
      latest.submitTest();
    });

    await waitFor(() => {
      expect(latest.testSubmitted).toBe(true);
    });

    expect(mockMarkQuestionsSolved).toHaveBeenCalledTimes(1);
    expect(mockMarkQuestionsSolved.mock.calls[0][0]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ question_uid: "ga:1" }),
      ])
    );
  });

  test("invalid restored attempts are rejected when catalog metadata is missing", async () => {
    mockAllQuestions = [buildQuestion("ga:1", "General Aptitude", "2024-s1", 2024)];
    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {},
      scorableQuestionUids: [],
    });
    MockCatalogService.loaded = true;

    window.sessionStorage.setItem("gateqa_mock_attempt_v1", JSON.stringify({
      v: 3,
      gaUids: ["ga:1"],
      csUids: [],
      activeSection: "GA",
      gaIndex: 0,
      csIndex: 0,
      responses: {},
      questionStates: { "ga:1": "answered" },
      timeLeft: 600,
      meta: { kindId: "paper_mode" },
    }));

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
      expect(latest.testActive).toBe(false);
      expect(latest.attemptError).toBe("Attempt invalid, restart mock.");
    });
  });

  test("ending an in-progress mock does not write submitted attempt history", async () => {
    const question = buildQuestion("ga:1", "General Aptitude", "2024-s1", 2024);
    mockAllQuestions = [question];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:1": {
          questionUid: "ga:1",
          section: "GA",
          type: "MCQ",
          marks: 1,
          negativeMarks: 0.3333333333,
          yearSetKey: "2024-s1",
          orderIndex: 1,
          scorable: true,
          paperReady: false,
        },
      },
      scorableQuestionUids: ["ga:1"],
    });
    MockCatalogService.loaded = true;

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    act(() => {
      latest.startTest({
        gaQuestions: [question],
        meta: { kindId: "full_length", kindTitle: "Full-length generated mock" },
      });
    });

    await waitFor(() => {
      expect(latest.testActive).toBe(true);
    });

    act(() => {
      latest.endMockTest();
    });

    expect(readMockTestHistory()).toEqual([]);
  });

  test("tracks per-question time spent and persists it into mock history", async () => {
    const gaQuestion = buildQuestion("ga:timed", "General Aptitude", "2024-s1", 2024);
    const csQuestion = buildQuestion("cs:timed", "Operating System", "2024-s1", 2024, "NAT");
    mockAllQuestions = [gaQuestion, csQuestion];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:timed": {
          questionUid: "ga:timed",
          section: "GA",
          type: "MCQ",
          marks: 1,
          negativeMarks: 0.3333333333,
          yearSetKey: "2024-s1",
          orderIndex: 1,
          scorable: true,
          paperReady: false,
        },
        "cs:timed": {
          questionUid: "cs:timed",
          section: "CS",
          type: "NAT",
          marks: 2,
          negativeMarks: 0,
          yearSetKey: "2024-s1",
          orderIndex: 1,
          scorable: true,
          paperReady: false,
        },
      },
      scorableQuestionUids: ["ga:timed", "cs:timed"],
    });
    MockCatalogService.loaded = true;

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    act(() => {
      latest.startTest({
        gaQuestions: [gaQuestion],
        csQuestions: [csQuestion],
        timeSeconds: 600,
        meta: { kindId: "custom", kindTitle: "Custom Builder", durationMinutes: 10 },
      });
    });

    await waitFor(() => {
      expect(latest.testActive).toBe(true);
      expect(latest.currentQuestionUid).toBe("ga:timed");
    });

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    act(() => {
      latest.goToQuestion(0, "CS");
    });

    await waitFor(() => {
      expect(latest.currentQuestionUid).toBe("cs:timed");
    });

    act(() => {
      vi.advanceTimersByTime(181000);
      latest.submitTest();
    });

    await waitFor(() => {
      expect(latest.testSubmitted).toBe(true);
      expect(latest.resultSummary.perQuestionResult["ga:timed"]).toMatchObject({
        timeSpentSeconds: 2,
        timeExceededThreshold: false,
      });
      expect(latest.resultSummary.perQuestionResult["cs:timed"]).toMatchObject({
        timeSpentSeconds: 181,
        timeExceededThreshold: true,
      });
      expect(latest.resultSummary.timeAnalysis).toMatchObject({
        totalSeconds: 183,
        averageSeconds: 92,
        slowQuestionCount: 1,
      });
    });

    expect(readMockTestHistory()[0]).toMatchObject({
      timeAnalysis: expect.objectContaining({
        totalSeconds: 183,
        slowQuestionCount: 1,
      }),
      unansweredQuestions: expect.arrayContaining([
        expect.objectContaining({ questionUid: "cs:timed", timeSpentSeconds: 181, timeExceededThreshold: true }),
      ]),
    });
  });

  test("preserves accumulated questionTimeSpent across saveResponse edits and NAT keystrokes on direct submit", async () => {
    const gaQuestion = buildQuestion("ga:edit-time", "General Aptitude", "2024-s1", 2024, "MCQ");
    const csQuestion = buildQuestion("cs:edit-time", "Databases", "2024-s1", 2024, "NAT");
    mockAllQuestions = [gaQuestion, csQuestion];
    AnswerService.answersByQuestionUid["ga:edit-time"] = { type: "MCQ", answer: "B" };
    AnswerService.answersByQuestionUid["cs:edit-time"] = { type: "NAT", answer: "42", tolerance: { abs: 0 } };
    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:edit-time": { questionUid: "ga:edit-time", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
        "cs:edit-time": { questionUid: "cs:edit-time", section: "CS", type: "NAT", marks: 2, negativeMarks: 0, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
      },
      scorableQuestionUids: ["ga:edit-time", "cs:edit-time"],
    });
    MockCatalogService.loaded = true;

    let latest;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };
    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => expect(latest.catalogLoading).toBe(false));

    act(() => {
      latest.startTest({
        gaQuestions: [gaQuestion],
        csQuestions: [csQuestion],
        timeSeconds: 600,
        meta: { kindId: "custom", kindTitle: "Custom Builder", durationMinutes: 10 },
      });
    });

    await waitFor(() => {
      expect(latest.testActive).toBe(true);
      expect(latest.currentQuestionUid).toBe("ga:edit-time");
    });

    // Spend 120s on Q1, select an answer, change it, spend 10s more, then move on.
    act(() => {
      vi.advanceTimersByTime(120000);
      latest.saveResponse("ga:edit-time", "A");
    });
    act(() => {
      vi.advanceTimersByTime(5000);
      latest.saveResponse("ga:edit-time", "B");
    });
    act(() => {
      vi.advanceTimersByTime(5000);
      latest.saveAndNext();
    });

    await waitFor(() => expect(latest.currentQuestionUid).toBe("cs:edit-time"));

    // Spend 90s on Q2, type NAT digits across multiple saveResponse calls, then submit directly.
    act(() => {
      vi.advanceTimersByTime(90000);
      latest.saveResponse("cs:edit-time", "4");
    });
    act(() => {
      vi.advanceTimersByTime(10000);
      latest.saveResponse("cs:edit-time", "42");
    });
    act(() => {
      vi.advanceTimersByTime(5000);
      latest.submitTest();
    });

    await waitFor(() => {
      expect(latest.testSubmitted).toBe(true);
      expect(latest.resultSummary.perQuestionResult["ga:edit-time"].timeSpentSeconds).toBe(130);
      expect(latest.resultSummary.perQuestionResult["cs:edit-time"].timeSpentSeconds).toBe(105);
      expect(latest.resultSummary.timeAnalysis.totalSeconds).toBe(235);
    });

    expect(readMockTestHistory()[0].timeAnalysis.totalSeconds).toBe(235);
  });

  test("credits full elapsed time across hidden-tab jumps and final tick before auto-submit", async () => {
    const gaQuestion = buildQuestion("ga:vis-time", "General Aptitude", "2024-s1", 2024, "MCQ");
    mockAllQuestions = [gaQuestion];
    AnswerService.answersByQuestionUid["ga:vis-time"] = { type: "MCQ", answer: "A" };
    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:vis-time": { questionUid: "ga:vis-time", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
      },
      scorableQuestionUids: ["ga:vis-time"],
    });
    MockCatalogService.loaded = true;

    const originalVisibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
    let currentVisibility = "visible";
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => currentVisibility,
    });

    try {
      let latest;
      const Probe = () => {
        latest = useMockTest();
        return null;
      };
      render(
        <MockTestProvider>
          <Probe />
        </MockTestProvider>
      );

      await waitFor(() => expect(latest.catalogLoading).toBe(false));

      act(() => {
        latest.startTest({
          gaQuestions: [gaQuestion],
          csQuestions: [],
          timeSeconds: 60,
          meta: { kindId: "custom", kindTitle: "Custom Builder", durationMinutes: 1 },
        });
      });

      await waitFor(() => expect(latest.testActive).toBe(true));

      // Simulate user switching tabs for 30s (throttled gap > 5s), then returning.
      act(() => {
        currentVisibility = "hidden";
        vi.setSystemTime(Date.now() + 30000);
        currentVisibility = "visible";
        document.dispatchEvent(new Event("visibilitychange"));
      });

      expect(latest.timeLeft).toBe(30);
      expect(latest.questionTimeSpent["ga:vis-time"]).toBe(30);

      // Jump past expiry by 40s; only remaining 30s should be credited before auto-submit.
      act(() => {
        vi.setSystemTime(Date.now() + 40000);
        vi.advanceTimersByTime(1000);
      });

      await waitFor(() => {
        expect(latest.testSubmitted).toBe(true);
        expect(latest.resultSummary.perQuestionResult["ga:vis-time"].timeSpentSeconds).toBe(60);
        expect(latest.resultSummary.timeAnalysis.totalSeconds).toBe(60);
      });
    } finally {
      if (originalVisibility) {
        Object.defineProperty(document, "visibilityState", originalVisibility);
      } else {
        delete document.visibilityState;
      }
    }
  });

  test("preserves restored questionTimeSpent when saveResponse runs right after reload", async () => {
    const uid = "ga:restore-time";
    const q = buildQuestion(uid, "General Aptitude", "2024-s1", 2024, "MCQ");
    mockAllQuestions = [q];
    AnswerService.answersByQuestionUid[uid] = { type: "MCQ", answer: "B" };
    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        [uid]: { questionUid: uid, section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
      },
      scorableQuestionUids: [uid],
    });
    MockCatalogService.loaded = true;

    window.localStorage.setItem("gateqa_mock_attempt_v1", JSON.stringify({
      v: 5,
      status: "active",
      gaUids: [uid],
      csUids: [],
      questions: [q],
      activeSection: "GA",
      gaIndex: 0,
      csIndex: 0,
      responses: {},
      questionStates: { [uid]: "not_answered" },
      questionTimeSpent: { [uid]: 125 },
      timeLeft: 475,
      meta: { kindId: "custom", kindTitle: "Custom Builder", durationMinutes: 10 },
      savedAt: Date.now(),
    }));

    let latest;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };
    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.testActive).toBe(true);
      expect(latest.questionTimeSpent[uid]).toBe(125);
    });

    act(() => {
      latest.saveResponse(uid, "B");
    });
    act(() => {
      vi.advanceTimersByTime(5000);
      latest.submitTest();
    });

    await waitFor(() => {
      expect(latest.testSubmitted).toBe(true);
      expect(latest.resultSummary.perQuestionResult[uid].timeSpentSeconds).toBe(130);
    });
  });

  test("flushes pending between-tick seconds on goToQuestion, setCurrentSection, and submitTest (and auto-submits on expiry)", async () => {
    const gaQuestion = buildQuestion("ga:flush-1", "General Aptitude", "2024-s1", 2024, "MCQ");
    const csQuestion = buildQuestion("cs:flush-1", "Databases", "2024-s1", 2024, "MCQ");
    mockAllQuestions = [gaQuestion, csQuestion];
    AnswerService.answersByQuestionUid["ga:flush-1"] = { type: "MCQ", answer: "A" };
    AnswerService.answersByQuestionUid["cs:flush-1"] = { type: "MCQ", answer: "B" };
    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:flush-1": { questionUid: "ga:flush-1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
        "cs:flush-1": { questionUid: "cs:flush-1", section: "CS", type: "MCQ", marks: 2, negativeMarks: 0.6666666667, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
      },
      scorableQuestionUids: ["ga:flush-1", "cs:flush-1"],
    });
    MockCatalogService.loaded = true;

    let latest;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };
    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => expect(latest.catalogLoading).toBe(false));

    act(() => {
      latest.startTest({
        gaQuestions: [gaQuestion],
        csQuestions: [csQuestion],
        timeSeconds: 100,
        meta: { kindId: "custom", kindTitle: "Custom Builder", durationMinutes: 2 },
      });
    });

    await waitFor(() => expect(latest.currentQuestionUid).toBe("ga:flush-1"));

    // Jump wall-clock by 4.6s WITHOUT firing setInterval, then switch section to CS.
    act(() => {
      vi.setSystemTime(Date.now() + 4600);
      latest.setCurrentSection("CS");
    });

    await waitFor(() => expect(latest.currentQuestionUid).toBe("cs:flush-1"));
    expect(latest.questionTimeSpent["ga:flush-1"]).toBe(4);
    expect(latest.questionTimeSpent["cs:flush-1"] || 0).toBe(0);

    // Jump wall-clock by 6.2s WITHOUT firing setInterval, then switch back to GA via goToQuestion.
    act(() => {
      vi.setSystemTime(Date.now() + 6200);
      latest.goToQuestion(0, "GA");
    });

    await waitFor(() => expect(latest.currentQuestionUid).toBe("ga:flush-1"));
    expect(latest.questionTimeSpent["cs:flush-1"]).toBe(6);

    // Jump wall-clock by 5.5s WITHOUT firing setInterval, then manually submit.
    act(() => {
      vi.setSystemTime(Date.now() + 5500);
      latest.submitTest();
    });

    await waitFor(() => {
      expect(latest.testSubmitted).toBe(true);
      // Sub-second remainders carry forward: 4.6 + 6.2 + 5.5 = 16.3s => ga gets 4 + 6 = 10s, cs gets 6s.
      expect(latest.resultSummary.perQuestionResult["ga:flush-1"].timeSpentSeconds).toBe(10);
      expect(latest.resultSummary.perQuestionResult["cs:flush-1"].timeSpentSeconds).toBe(6);
      expect(latest.resultSummary.timeAnalysis.totalSeconds).toBe(16);
    });
  });

  test("aborts navigation and finalizes cleanly when goToQuestion flush hits timeLeft === 0", async () => {
    const gaQuestion = buildQuestion("ga:expire-nav", "General Aptitude", "2024-s1", 2024, "MCQ");
    const csQuestion = buildQuestion("cs:expire-nav", "Databases", "2024-s1", 2024, "MCQ");
    mockAllQuestions = [gaQuestion, csQuestion];
    AnswerService.answersByQuestionUid["ga:expire-nav"] = { type: "MCQ", answer: "A" };
    AnswerService.answersByQuestionUid["cs:expire-nav"] = { type: "MCQ", answer: "B" };
    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:expire-nav": { questionUid: "ga:expire-nav", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
        "cs:expire-nav": { questionUid: "cs:expire-nav", section: "CS", type: "MCQ", marks: 2, negativeMarks: 0.6666666667, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
      },
      scorableQuestionUids: ["ga:expire-nav", "cs:expire-nav"],
    });
    MockCatalogService.loaded = true;

    let latest;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };
    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => expect(latest.catalogLoading).toBe(false));

    act(() => {
      latest.startTest({
        gaQuestions: [gaQuestion],
        csQuestions: [csQuestion],
        timeSeconds: 10,
        meta: { kindId: "custom", kindTitle: "Custom Builder", durationMinutes: 1 },
      });
    });

    await waitFor(() => expect(latest.currentQuestionUid).toBe("ga:expire-nav"));

    act(() => {
      vi.setSystemTime(Date.now() + 15000);
      latest.goToQuestion(0, "CS");
    });

    await waitFor(() => {
      expect(latest.testSubmitted).toBe(true);
      expect(latest.currentSection).toBe("GA");
      expect(latest.resultSummary.perQuestionResult["ga:expire-nav"].timeSpentSeconds).toBe(10);
      expect(latest.resultSummary.perQuestionResult["cs:expire-nav"].timeSpentSeconds).toBe(0);
    });
  });

  test("wrong 1-mark MCQ applies negative marks on submission", async () => {
    const question = buildQuestion("ga:mcq-1", "General Aptitude", "2024-s1", 2024);
    mockAllQuestions = [question];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:mcq-1": {
          questionUid: "ga:mcq-1",
          section: "GA",
          type: "MCQ",
          marks: 1,
          negativeMarks: 0.3333333333,
          yearSetKey: "2024-s1",
          orderIndex: 1,
          scorable: true,
          paperReady: false,
        },
      },
      scorableQuestionUids: ["ga:mcq-1"],
    });
    MockCatalogService.loaded = true;
    AnswerService.answersByQuestionUid["ga:mcq-1"] = {
      type: "MCQ",
      answer: "A",
    };

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    act(() => {
      latest.startTest({
        gaQuestions: [question],
        meta: { kindId: "custom" },
      });
      latest.saveResponse("ga:mcq-1", "B");
      latest.submitTest();
    });

    await waitFor(() => {
      expect(latest.resultSummary).toMatchObject({
        attempted: 1,
        incorrect: 1,
        score: -0.3333,
      });
      expect(latest.resultSummary.perQuestionResult["ga:mcq-1"]).toMatchObject({
        correct: false,
        scoreDelta: -0.3333333333,
      });
    });
  });

  test("wrong 2-mark MCQ applies two-third negative marks on submission", async () => {
    const question = buildQuestion("cs:mcq-2", "Operating System", "2024-s1", 2024);
    mockAllQuestions = [question];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "cs:mcq-2": {
          questionUid: "cs:mcq-2",
          section: "CS",
          type: "MCQ",
          marks: 2,
          negativeMarks: 0.6666666667,
          yearSetKey: "2024-s1",
          orderIndex: 1,
          scorable: true,
          paperReady: false,
        },
      },
      scorableQuestionUids: ["cs:mcq-2"],
    });
    MockCatalogService.loaded = true;
    AnswerService.answersByQuestionUid["cs:mcq-2"] = {
      type: "MCQ",
      answer: "C",
    };

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    act(() => {
      latest.startTest({
        csQuestions: [question],
        meta: { kindId: "custom" },
      });
      latest.saveResponse("cs:mcq-2", "A");
      latest.submitTest();
    });

    await waitFor(() => {
      expect(latest.resultSummary).toMatchObject({
        attempted: 1,
        incorrect: 1,
        score: -0.6667,
      });
      expect(latest.resultSummary.perQuestionResult["cs:mcq-2"].scoreDelta).toBe(-0.6666666667);
    });
  });

  test("partial MSQ answers score zero without negative marks", async () => {
    const question = buildQuestion("cs:msq", "Operating System", "2024-s1", 2024, "MSQ");
    mockAllQuestions = [question];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "cs:msq": {
          questionUid: "cs:msq",
          section: "CS",
          type: "MSQ",
          marks: 2,
          negativeMarks: 0,
          yearSetKey: "2024-s1",
          orderIndex: 1,
          scorable: true,
          paperReady: false,
        },
      },
      scorableQuestionUids: ["cs:msq"],
    });
    MockCatalogService.loaded = true;
    AnswerService.answersByQuestionUid["cs:msq"] = {
      type: "MSQ",
      answer: ["A", "C"],
    };

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    act(() => {
      latest.startTest({
        csQuestions: [question],
        meta: { kindId: "custom" },
      });
      latest.saveResponse("cs:msq", ["A"]);
      latest.submitTest();
    });

    await waitFor(() => {
      expect(latest.resultSummary).toMatchObject({
        attempted: 1,
        incorrect: 1,
        score: 0,
      });
      expect(latest.resultSummary.perQuestionResult["cs:msq"]).toMatchObject({
        correct: false,
        scoreDelta: 0,
      });
    });
  });

  test("NAT answers within tolerance receive full marks", async () => {
    const question = buildQuestion("cs:nat-tolerance", "Operating System", "2024-s1", 2024, "NAT");
    mockAllQuestions = [question];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "cs:nat-tolerance": {
          questionUid: "cs:nat-tolerance",
          section: "CS",
          type: "NAT",
          marks: 2,
          negativeMarks: 0,
          yearSetKey: "2024-s1",
          orderIndex: 1,
          scorable: true,
          paperReady: false,
        },
      },
      scorableQuestionUids: ["cs:nat-tolerance"],
    });
    MockCatalogService.loaded = true;
    AnswerService.answersByQuestionUid["cs:nat-tolerance"] = {
      type: "NAT",
      answer: "42",
      tolerance: { abs: 0.1 },
    };

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    act(() => {
      latest.startTest({
        csQuestions: [question],
        meta: { kindId: "custom" },
      });
      latest.saveResponse("cs:nat-tolerance", "42.08");
      latest.submitTest();
    });

    await waitFor(() => {
      expect(latest.resultSummary).toMatchObject({
        attempted: 1,
        correct: 1,
        score: 2,
      });
      expect(latest.resultSummary.perQuestionResult["cs:nat-tolerance"]).toMatchObject({
        correct: true,
        scoreDelta: 2,
      });
    });
  });

  test("NAT answers outside tolerance stay incorrect without negative marks", async () => {
    const question = buildQuestion("cs:nat-outside", "Operating System", "2024-s1", 2024, "NAT");
    mockAllQuestions = [question];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "cs:nat-outside": {
          questionUid: "cs:nat-outside",
          section: "CS",
          type: "NAT",
          marks: 2,
          negativeMarks: 0,
          yearSetKey: "2024-s1",
          orderIndex: 1,
          scorable: true,
          paperReady: false,
        },
      },
      scorableQuestionUids: ["cs:nat-outside"],
    });
    MockCatalogService.loaded = true;
    AnswerService.answersByQuestionUid["cs:nat-outside"] = {
      type: "NAT",
      answer: "42",
      tolerance: { abs: 0.1 },
    };

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    act(() => {
      latest.startTest({
        csQuestions: [question],
        meta: { kindId: "custom" },
      });
      latest.saveResponse("cs:nat-outside", "42.4");
      latest.submitTest();
    });

    await waitFor(() => {
      expect(latest.resultSummary).toMatchObject({
        attempted: 1,
        incorrect: 1,
        score: 0,
      });
      expect(latest.resultSummary.perQuestionResult["cs:nat-outside"]).toMatchObject({
        correct: false,
        scoreDelta: 0,
      });
    });
  });

  test("goToNext on last GA question navigates to first CS question", async () => {
    const ga1 = buildQuestion("ga:1", "General Aptitude", "2024-s1", 2024);
    const ga2 = buildQuestion("ga:2", "General Aptitude", "2024-s1", 2024);
    const cs1 = buildQuestion("cs:1", "Operating System", "2024-s1", 2024);
    
    mockAllQuestions = [ga1, ga2, cs1];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:1": {
          questionUid: "ga:1",
          section: "GA",
          type: "MCQ",
          marks: 1,
          negativeMarks: 0.3333333333,
          yearSetKey: "2024-s1",
          orderIndex: 1,
          scorable: true,
          paperReady: false,
        },
        "ga:2": {
          questionUid: "ga:2",
          section: "GA",
          type: "MCQ",
          marks: 1,
          negativeMarks: 0.3333333333,
          yearSetKey: "2024-s1",
          orderIndex: 2,
          scorable: true,
          paperReady: false,
        },
        "cs:1": {
          questionUid: "cs:1",
          section: "CS",
          type: "MCQ",
          marks: 1,
          negativeMarks: 0.3333333333,
          yearSetKey: "2024-s1",
          orderIndex: 1,
          scorable: true,
          paperReady: false,
        },
      },
      scorableQuestionUids: ["ga:1", "ga:2", "cs:1"],
    });
    MockCatalogService.loaded = true;

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    act(() => {
      latest.startTest({
        gaQuestions: [ga1, ga2],
        csQuestions: [cs1],
        meta: { kindId: "custom" },
      });
    });

    await waitFor(() => {
      expect(latest.testActive).toBe(true);
      expect(latest.currentSection).toBe("GA");
      expect(latest.currentSectionIndex).toBe(0);
    });

    act(() => {
      latest.goToQuestion(1, "GA"); // last GA question
    });

    await waitFor(() => {
      expect(latest.currentSectionIndex).toBe(1);
    });

    act(() => {
      latest.goToNext(); // should move to CS index 0
    });

    await waitFor(() => {
      expect(latest.currentSection).toBe("CS");
      expect(latest.currentSectionIndex).toBe(0);
      expect(latest.currentQuestion.question_uid).toBe("cs:1");
    });
  });

  test("restores active attempt from localStorage when sessionStorage is empty (AUG-013 crash recovery)", async () => {
    const ga1 = buildQuestion("ga:crash-1", "General Aptitude", "2024-s1", 2024);
    const cs1 = buildQuestion("cs:crash-1", "Operating System", "2024-s1", 2024, "NAT");
    mockAllQuestions = [ga1, cs1];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:crash-1": { questionUid: "ga:crash-1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
        "cs:crash-1": { questionUid: "cs:crash-1", section: "CS", type: "NAT", marks: 2, negativeMarks: 0, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
      },
      scorableQuestionUids: ["ga:crash-1", "cs:crash-1"],
    });
    MockCatalogService.loaded = true;

    // Simulate saved state in localStorage, but empty sessionStorage (e.g. browser crash / tab reopen)
    const savedAttempt = {
      v: 5,
      gaUids: ["ga:crash-1"],
      csUids: ["cs:crash-1"],
      activeSection: "CS",
      gaIndex: 0,
      csIndex: 0,
      responses: { "ga:crash-1": "A", "cs:crash-1": "0" },
      questionStates: { "ga:crash-1": "answered", "cs:crash-1": "answered" },
      questionTimeSpent: { "ga:crash-1": 45, "cs:crash-1": 30 },
      timeLeft: 5400,
      meta: { kindId: "custom", durationMinutes: 90 },
      questions: [ga1, cs1],
    };
    window.localStorage.setItem("gateqa_mock_attempt_v1", JSON.stringify(savedAttempt));
    window.sessionStorage.clear();

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.testActive).toBe(true);
      expect(latest.timeLeft).toBe(5400);
      expect(latest.currentSection).toBe("CS");
      expect(latest.currentQuestion.question_uid).toBe("cs:crash-1");
      expect(latest.responses["ga:crash-1"]).toBe("A");
      expect(latest.responses["cs:crash-1"]).toBe("0");
      expect(latest.questionStates["ga:crash-1"]).toBe("answered");
      expect(latest.questionStates["cs:crash-1"]).toBe("answered");
      expect(latest.questionTimeSpent["ga:crash-1"]).toBe(45);
      expect(latest.questionTimeSpent["cs:crash-1"]).toBe(30);
    });
  });

  test("restores legacy embedded type from current catalog metadata and preserves its response and time", async () => {
    const uid = "go:422894";
    const legacyEmbeddedQuestion = {
      question_uid: uid,
      title: "GATE CSE 2024 | Set 2 | Question: 3",
      subject: "Programming in C",
      subjectSlug: "prog-c",
      question: "<p>Which option is the correct output?</p>",
      options: DEFAULT_OPTIONS,
      normalizedOptions: DEFAULT_OPTIONS,
      type: "NAT",
      answerMeta: { type: "NAT", answer: 20101020 },
    };
    AnswerService.answersByQuestionUid[uid] = { type: "MCQ", answer: "A" };
    mockAllQuestions = [];
    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        [uid]: {
          questionUid: uid,
          section: "CS",
          type: "MCQ",
          marks: 1,
          negativeMarks: 0.3333333333,
          scorable: true,
          paperReady: false,
        },
      },
      scorableQuestionUids: [uid],
    });
    MockCatalogService.loaded = true;

    window.localStorage.setItem("gateqa_mock_attempt_v1", JSON.stringify({
      v: 5,
      gaUids: [],
      csUids: [uid],
      activeSection: "CS",
      gaIndex: 0,
      csIndex: 0,
      responses: { [uid]: "20101020" },
      questionStates: { [uid]: "answered" },
      questionTimeSpent: { [uid]: 47 },
      timeLeft: 3120,
      meta: { kindId: "custom", durationMinutes: 60 },
      questions: [legacyEmbeddedQuestion],
    }));

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };
    render(<MockTestProvider><Probe /></MockTestProvider>);

    await waitFor(() => {
      expect(latest.testActive).toBe(true);
      expect(latest.currentQuestion.type).toBe("MCQ");
      expect(latest.currentQuestion.answerMeta).toBeUndefined();
      expect(latest.responses[uid]).toBe("20101020");
      expect(latest.questionTimeSpent[uid]).toBe(47);
      expect(latest.timeLeft).toBe(3120);
    });
  });

  test("persists active attempt to both localStorage and sessionStorage simultaneously (AUG-013)", async () => {
    const ga1 = buildQuestion("ga:sync-1", "General Aptitude", "2024-s1", 2024);
    const cs1 = buildQuestion("cs:sync-1", "Operating System", "2024-s1", 2024);
    mockAllQuestions = [ga1, cs1];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:sync-1": { questionUid: "ga:sync-1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
        "cs:sync-1": { questionUid: "cs:sync-1", section: "CS", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
      },
      scorableQuestionUids: ["ga:sync-1", "cs:sync-1"],
    });
    MockCatalogService.loaded = true;

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    act(() => {
      latest.startTest({
        gaQuestions: [ga1],
        csQuestions: [cs1],
        timeSeconds: 7200,
        meta: { kindId: "custom" },
      });
      latest.saveResponse("ga:sync-1", "B");
    });

    await waitFor(() => {
      expect(latest.testActive).toBe(true);
    });

    const localRaw = window.localStorage.getItem("gateqa_mock_attempt_v1");
    const sessionRaw = window.sessionStorage.getItem("gateqa_mock_attempt_v1");
    expect(localRaw).toBeTruthy();
    expect(sessionRaw).toBeTruthy();

    const localParsed = JSON.parse(localRaw);
    const sessionParsed = JSON.parse(sessionRaw);
    expect(localParsed.responses["ga:sync-1"]).toBe("B");
    expect(sessionParsed.responses["ga:sync-1"]).toBe("B");
    expect(localParsed.v).toBe(5);
  });

  test("resolves newest snapshot between localStorage and sessionStorage based on savedAt timestamp", async () => {
    const ga1 = buildQuestion("ga:time-1", "General Aptitude", "2024-s1", 2024);
    const cs1 = buildQuestion("cs:time-1", "Operating System", "2024-s1", 2024);
    mockAllQuestions = [ga1, cs1];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:time-1": { questionUid: "ga:time-1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
        "cs:time-1": { questionUid: "cs:time-1", section: "CS", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
      },
      scorableQuestionUids: ["ga:time-1", "cs:time-1"],
    });
    MockCatalogService.loaded = true;

    // Older local storage snapshot
    const olderLocal = {
      v: 5,
      gaUids: ["ga:time-1"],
      csUids: ["cs:time-1"],
      activeSection: "GA",
      gaIndex: 0,
      csIndex: 0,
      responses: { "ga:time-1": "A" },
      questionStates: { "ga:time-1": "answered" },
      timeLeft: 10000,
      meta: { kindId: "custom" },
      questions: [ga1, cs1],
      savedAt: 1000,
    };

    // Newer session storage snapshot with updated answers and timer
    const newerSession = {
      v: 5,
      gaUids: ["ga:time-1"],
      csUids: ["cs:time-1"],
      activeSection: "CS",
      gaIndex: 0,
      csIndex: 0,
      responses: { "ga:time-1": "A", "cs:time-1": "D" },
      questionStates: { "ga:time-1": "answered", "cs:time-1": "answered" },
      timeLeft: 8500,
      meta: { kindId: "custom" },
      questions: [ga1, cs1],
      savedAt: 2000,
    };

    window.localStorage.setItem("gateqa_mock_attempt_v1", JSON.stringify(olderLocal));
    window.sessionStorage.setItem("gateqa_mock_attempt_v1", JSON.stringify(newerSession));

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.testActive).toBe(true);
      expect(latest.timeLeft).toBe(8500);
      expect(latest.currentSection).toBe("CS");
      expect(latest.responses["cs:time-1"]).toBe("D");
    });
  });

  test("rejects corrupted embedded questions and falls back to canonical question bank", async () => {
    const ga1 = buildQuestion("ga:corrupt-1", "General Aptitude", "2024-s1", 2024);
    const cs1 = buildQuestion("cs:corrupt-1", "Operating System", "2024-s1", 2024);
    mockAllQuestions = [ga1, cs1];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:corrupt-1": { questionUid: "ga:corrupt-1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
        "cs:corrupt-1": { questionUid: "cs:corrupt-1", section: "CS", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
      },
      scorableQuestionUids: ["ga:corrupt-1", "cs:corrupt-1"],
    });
    MockCatalogService.loaded = true;

    // Corrupted embedded question missing question content and type
    const corruptedEmbedded = {
      question_uid: "cs:corrupt-1",
      question: "", // empty question stem!
      type: "INVALID_TYPE",
    };

    const savedAttempt = {
      v: 5,
      gaUids: ["ga:corrupt-1"],
      csUids: ["cs:corrupt-1"],
      activeSection: "GA",
      gaIndex: 0,
      csIndex: 0,
      responses: {},
      questionStates: {},
      timeLeft: 9000,
      meta: { kindId: "custom" },
      questions: [ga1, corruptedEmbedded],
      savedAt: 1500,
    };

    window.localStorage.setItem("gateqa_mock_attempt_v1", JSON.stringify(savedAttempt));
    window.sessionStorage.clear();

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.testActive).toBe(true);
      expect(latest.questions.length).toBe(2);
      // Valid question from question bank used instead of corrupted embedded item
      expect(latest.questions[1].question_uid).toBe("cs:corrupt-1");
      expect(latest.questions[1].type.toUpperCase()).toBe("MCQ");
    });
  });

  test("maintains previous attempt backup key during storage rotation", async () => {
    const ga1 = buildQuestion("ga:rot-1", "General Aptitude", "2024-s1", 2024);
    const cs1 = buildQuestion("cs:rot-1", "Operating System", "2024-s1", 2024);
    mockAllQuestions = [ga1, cs1];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:rot-1": { questionUid: "ga:rot-1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
        "cs:rot-1": { questionUid: "cs:rot-1", section: "CS", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
      },
      scorableQuestionUids: ["ga:rot-1", "cs:rot-1"],
    });
    MockCatalogService.loaded = true;

    // Seed existing attempt from a previous exam
    const existing = {
      v: 5,
      gaUids: ["ga:old-1"],
      csUids: ["cs:old-1"],
      responses: { "ga:old-1": "A" },
      savedAt: 100,
    };
    window.localStorage.setItem("gateqa_mock_attempt_v1", JSON.stringify(existing));

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    act(() => {
      latest.startTest({
        gaQuestions: [ga1],
        csQuestions: [cs1],
        meta: { kindId: "custom" },
      });
    });

    await waitFor(() => {
      expect(latest.testActive).toBe(true);
    });

    const backupRaw = window.localStorage.getItem("gateqa_mock_attempt_backup_v1");
    expect(backupRaw).toBeTruthy();
    const backupParsed = JSON.parse(backupRaw);
    expect(backupParsed.savedAt).toBe(100);
  });

  test("custom builder test with non-catalog questions restores cleanly and remains scorable (DEC-110)", async () => {
    const ga1 = buildQuestion("ga:custom-1", "General Aptitude", "1995", 1995);
    const cs1 = buildQuestion("cs:custom-1", "Operating System", "1995", 1995);
    mockAllQuestions = [ga1, cs1];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {}, // empty catalog - questions not in official catalog!
      scorableQuestionUids: [],
    });
    MockCatalogService.loaded = true;

    const savedAttempt = {
      v: 5,
      gaUids: ["ga:custom-1"],
      csUids: ["cs:custom-1"],
      activeSection: "GA",
      gaIndex: 0,
      csIndex: 0,
      responses: { "ga:custom-1": "A" },
      questionStates: { "ga:custom-1": "answered" },
      timeLeft: 3600,
      meta: { kindId: "custom", durationMinutes: 60 },
      questions: [ga1, cs1],
      savedAt: 2000,
    };

    window.localStorage.setItem("gateqa_mock_attempt_v1", JSON.stringify(savedAttempt));
    window.sessionStorage.clear();

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
      expect(latest.testActive).toBe(true);
      expect(latest.attemptError).toBe("");
      expect(latest.questions.length).toBe(2);
      expect(latest.questionMetaByUid["cs:custom-1"]).toBeDefined();
      expect(latest.questionMetaByUid["cs:custom-1"].scorable).toBe(true);
    });
  });

  test("custom builder test with MULTI_NAT and MTA questions restores cleanly without invalidation (DEC-110)", async () => {
    const ga1 = buildQuestion("ga:custom-mn-1", "General Aptitude", "2021-s1", 2021);
    const csMultiNat = buildQuestion("cs:multi-nat-1", "Algorithms", "2021-s1", 2021, "MULTI_NAT");
    const csMta = buildQuestion("cs:mta-1", "Computer Networks", "2021-s1", 2021, "MTA");
    mockAllQuestions = [ga1, csMultiNat, csMta];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {},
      scorableQuestionUids: [],
    });
    MockCatalogService.loaded = true;

    const savedAttempt = {
      v: 5,
      gaUids: ["ga:custom-mn-1"],
      csUids: ["cs:multi-nat-1", "cs:mta-1"],
      activeSection: "CS",
      gaIndex: 0,
      csIndex: 0,
      responses: {},
      questionStates: {},
      timeLeft: 1800,
      meta: { kindId: "custom", durationMinutes: 30 },
      questions: [ga1, csMultiNat, csMta],
      savedAt: 3000,
    };

    window.localStorage.setItem("gateqa_mock_attempt_v1", JSON.stringify(savedAttempt));
    window.sessionStorage.clear();

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.testActive).toBe(true);
      expect(latest.attemptError).toBe("");
      expect(latest.questions.length).toBe(3);
      expect(latest.questionMetaByUid["cs:multi-nat-1"].type).toBe("MULTI_NAT");
      expect(latest.questionMetaByUid["cs:mta-1"].scorable).toBe(true);
    });
  });

  test("custom builder test respects 30m configured duration and remains active beyond 25 minutes without invalidation (DEC-110)", async () => {
    const ga1 = buildQuestion("ga:dur-1", "General Aptitude", "2023", 2023);
    const cs1 = buildQuestion("cs:dur-1", "Operating System", "2023", 2023);
    mockAllQuestions = [ga1, cs1];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {},
      scorableQuestionUids: [],
    });
    MockCatalogService.loaded = true;

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    // Start 30-minute exam (1800 seconds)
    act(() => {
      latest.startTest({
        gaQuestions: [ga1],
        csQuestions: [cs1],
        timeSeconds: 1800,
        meta: { kindId: "custom", durationMinutes: 30 },
      });
    });

    await waitFor(() => {
      expect(latest.testActive).toBe(true);
      expect(latest.timeLeft).toBe(1800);
    });

    // Advance by 1500 seconds (25 minutes)
    act(() => {
      vi.advanceTimersByTime(1500 * 1000);
    });

    // Test MUST remain active and valid, with exactly 300s (5 minutes) left
    expect(latest.testActive).toBe(true);
    expect(latest.attemptError).toBe("");
    expect(latest.timeLeft).toBe(300);

    // Advance another 100 seconds (26m40s total)
    act(() => {
      vi.advanceTimersByTime(100 * 1000);
    });

    expect(latest.testActive).toBe(true);
    expect(latest.attemptError).toBe("");
    expect(latest.timeLeft).toBe(200);
  });

  test("throttles periodic storage writes while flushing immediately on response changes and window unload (DEC-110)", async () => {
    const ga1 = buildQuestion("ga:throt-1", "General Aptitude", "2023", 2023);
    const cs1 = buildQuestion("cs:throt-1", "Operating System", "2023", 2023);
    mockAllQuestions = [ga1, cs1];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {},
      scorableQuestionUids: [],
    });
    MockCatalogService.loaded = true;

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    act(() => {
      latest.startTest({
        gaQuestions: [ga1],
        csQuestions: [cs1],
        timeSeconds: 3600,
        meta: { kindId: "custom" },
      });
    });

    const initialRaw = window.localStorage.getItem("gateqa_mock_attempt_v1");
    expect(initialRaw).toBeTruthy();
    const initialSavedAt = JSON.parse(initialRaw).savedAt;

    // Advance by 1 second — storage write is throttled (savedAt unchanged)
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    const after1sRaw = window.localStorage.getItem("gateqa_mock_attempt_v1");
    const after1sSavedAt = JSON.parse(after1sRaw).savedAt;
    expect(after1sSavedAt).toBe(initialSavedAt);

    // Advance past the 5-second throttle threshold
    act(() => {
      vi.advanceTimersByTime(5000);
    });

    const after5sRaw = window.localStorage.getItem("gateqa_mock_attempt_v1");
    const after5sSavedAt = JSON.parse(after5sRaw).savedAt;
    expect(after5sSavedAt).toBeGreaterThan(initialSavedAt);

    // Now save a user response — MUST write immediately without waiting for throttle
    const beforeResponseTime = after5sSavedAt;
    act(() => {
      vi.advanceTimersByTime(500); // only 500ms elapsed
      latest.saveResponse("ga:throt-1", "C");
    });

    const afterResponseRaw = window.localStorage.getItem("gateqa_mock_attempt_v1");
    const afterResponseSavedAt = JSON.parse(afterResponseRaw).savedAt;
    expect(afterResponseSavedAt).toBeGreaterThan(beforeResponseTime);
    expect(JSON.parse(afterResponseRaw).responses["ga:throt-1"]).toBe("C");
    expect(JSON.parse(afterResponseRaw).status).toBe("active");
  });

  test("Bug 1 regression: isValidStoredAttempt rejects expired attempts and non-active statuses", () => {
    const validAttempt = {
      v: 5,
      status: "active",
      gaUids: ["ga:1"],
      csUids: [],
      meta: { durationSeconds: 1800 },
      savedAt: Date.now() - 1000,
    };
    expect(isValidStoredAttempt(validAttempt)).toBe(true);

    // Stale: savedAt is 5000 seconds ago, duration is 1800s (maxStaleAge = 3600s)
    const staleAttempt = {
      ...validAttempt,
      savedAt: Date.now() - (5000 * 1000),
    };
    expect(isValidStoredAttempt(staleAttempt)).toBe(false);

    // Non-active status: submitted
    const submittedAttempt = {
      ...validAttempt,
      status: "submitted",
    };
    expect(isValidStoredAttempt(submittedAttempt)).toBe(false);

    // Missing status is allowed for backwards compatibility
    const legacyAttempt = {
      ...validAttempt,
      status: undefined,
    };
    expect(isValidStoredAttempt(legacyAttempt)).toBe(true);
  });

  test("Bug 1 regression: provider clears and discards expired attempts on restore", async () => {
    const ga1 = buildQuestion("ga:exp-1", "General Aptitude", "2024-s1", 2024);
    mockAllQuestions = [ga1];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:exp-1": { questionUid: "ga:exp-1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
      },
      scorableQuestionUids: ["ga:exp-1"],
    });
    MockCatalogService.loaded = true;

    // Stored attempt that is expired (saved 10 hours ago for a 30-min test)
    const expiredPayload = {
      v: 5,
      status: "active",
      gaUids: ["ga:exp-1"],
      csUids: [],
      activeSection: "GA",
      gaIndex: 0,
      csIndex: 0,
      responses: {},
      questionStates: { "ga:exp-1": "not_visited" },
      timeLeft: 1800,
      meta: { kindId: "custom", durationSeconds: 1800 },
      questions: [ga1],
      savedAt: Date.now() - (10 * 3600 * 1000),
    };

    window.localStorage.setItem("gateqa_mock_attempt_v1", JSON.stringify(expiredPayload));

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.testActive).toBe(false);
      expect(latest.questions).toHaveLength(0);
      expect(window.localStorage.getItem("gateqa_mock_attempt_v1")).toBeNull();
    });
  });

  test("timer ticks do not cause re-render of useMockTest consumers while useMockTimer updates reactively (Bug 3)", async () => {
    const ga1 = buildQuestion("ga:iso-1", "General Aptitude", "2024-s1", 2024);
    const cs1 = buildQuestion("cs:iso-1", "Operating System", "2024-s1", 2024);
    mockAllQuestions = [ga1, cs1];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:iso-1": { questionUid: "ga:iso-1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
        "cs:iso-1": { questionUid: "cs:iso-1", section: "CS", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
      },
      scorableQuestionUids: ["ga:iso-1", "cs:iso-1"],
    });
    MockCatalogService.loaded = true;

    let mockTestRenderCount = 0;
    let timerRenderCount = 0;
    let latestMockTest = null;
    let latestTimer = null;

    const MockTestConsumer = () => {
      latestMockTest = useMockTest();
      mockTestRenderCount += 1;
      return null;
    };

    const TimerConsumer = () => {
      latestTimer = useMockTimer();
      timerRenderCount += 1;
      return null;
    };

    render(
      <MockTestProvider>
        <MockTestConsumer />
        <TimerConsumer />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latestMockTest.catalogLoading).toBe(false);
    });

    act(() => {
      latestMockTest.startTest({
        gaQuestions: [ga1],
        csQuestions: [cs1],
        timeSeconds: 1800,
        meta: { kindId: "custom" },
      });
    });

    await waitFor(() => {
      expect(latestMockTest.testActive).toBe(true);
    });

    const mockTestRendersBefore = mockTestRenderCount;
    const timerRendersBefore = timerRenderCount;

    // Advance by 3 timer seconds
    act(() => {
      vi.advanceTimersByTime(3000);
    });

    // MockTimer consumer MUST re-render on timer ticks to show time
    expect(timerRenderCount).toBeGreaterThan(timerRendersBefore);
    expect(latestTimer.timeLeft).toBe(1797);

    // MockTest consumer MUST NOT re-render on timer ticks (prevents Error Code 11 / OOM)
    expect(mockTestRenderCount).toBe(mockTestRendersBefore);

    // Dynamic getters still provide up-to-date values
    expect(latestMockTest.timeLeft).toBe(1797);
    expect(latestMockTest.questionTimeSpent["ga:iso-1"]).toBe(3);
  });

  test("prefers mockEligibleQuestions over leaking GA overlay questions regardless of allGateGaEnabled (CC-46)", async () => {
    const mockPaperGa = buildQuestion("ga:paper-1", "General Aptitude", "2024-s1", 2024);
    const mockPaperCs = buildQuestion("cs:paper-1", "Operating System", "2024-s1", 2024);
    const leakedCrossBranchGa = buildQuestion("ec:2024:ga:q1", "General Aptitude", "ec-2024-s1", 2024);
    mockEligibleQuestionsOverride = [mockPaperGa, mockPaperCs];
    mockAllQuestions = [mockPaperGa, mockPaperCs, leakedCrossBranchGa];
    window.localStorage.setItem("gateqa_all_gate_ga_enabled", "true");

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:paper-1": { questionUid: "ga:paper-1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
        "cs:paper-1": { questionUid: "cs:paper-1", section: "CS", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
      },
      scorableQuestionUids: ["ga:paper-1", "cs:paper-1"],
    });
    MockCatalogService.loaded = true;

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    const poolUids = (latest.mockQuestionPool || []).map((q) => q.question_uid);
    expect(poolUids).toContain("ga:paper-1");
    expect(poolUids).toContain("cs:paper-1");
    expect(poolUids).not.toContain("ec:2024:ga:q1");
    mockEligibleQuestionsOverride = undefined;
  });

  test("submitTest is idempotent against rapid duplicate calls and preserves attemptId", async () => {
    const q = buildQuestion("ga:dup-1", "General Aptitude", "2024-s1", 2024);
    mockAllQuestions = [q];
    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:dup-1": { questionUid: "ga:dup-1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
      },
      scorableQuestionUids: ["ga:dup-1"],
    });
    MockCatalogService.loaded = true;

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    act(() => {
      latest.startTest({
        gaQuestions: [q],
        meta: { kindId: "custom" },
      });
    });

    await waitFor(() => {
      expect(latest.testActive).toBe(true);
    });

    act(() => {
      latest.saveResponse("ga:dup-1", "A");
    });

    act(() => {
      latest.submitTest();
      latest.submitTest();
    });

    await waitFor(() => {
      expect(latest.testSubmitted).toBe(true);
    });

    expect(readMockTestHistory()).toHaveLength(1);
    expect(latest.attemptMeta?.historyId).toBeTruthy();
  });

  test("openHistoryReview restores saved attempt for Exam View without overwriting active drafts", async () => {
    const q1 = { ...buildQuestion("ga:hist-1", "General Aptitude", "2024-s1", 2024), detailed_solution: { markdown: "GA sol" } };
    const q2 = { ...buildQuestion("cs:hist-2", "Operating Systems", "2024-s1", 2024), detailed_solution: { markdown: "CS sol" } };
    mockAllQuestions = [q1, q2];
    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        "ga:hist-1": { questionUid: "ga:hist-1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.33, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
        "cs:hist-2": { questionUid: "cs:hist-2", section: "CS", type: "MCQ", marks: 2, negativeMarks: 0.67, yearSetKey: "2024-s1", orderIndex: 1, scorable: true, paperReady: false },
      },
      scorableQuestionUids: ["ga:hist-1", "cs:hist-2"],
    });
    MockCatalogService.loaded = true;

    window.localStorage.setItem("gateqa_mock_attempt_v1", JSON.stringify({
      v: 5,
      gaUids: ["ga:hist-1"],
      csUids: [],
      responses: {},
      questionStates: {},
      timeLeft: 1200,
      savedAt: Date.now(),
    }));

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    let loaded = false;
    await act(async () => {
      loaded = await latest.openHistoryReview({
        id: "hist-review-1",
        submittedAt: "2026-12-03T11:00:00.000Z",
        kindId: "custom",
        kindTitle: "Custom Builder",
        track: "cse",
        questionCount: 2,
        durationMinutes: 15,
        score: 0.33,
        maxScore: 3,
        attempted: 2,
        correct: 1,
        incorrect: 1,
        unanswered: 0,
        gaUids: ["ga:hist-1"],
        csUids: ["cs:hist-2"],
        correctQuestions: [{ questionUid: "ga:hist-1", label: "GA-1", section: "GA", type: "MCQ", scoreDelta: 1, userResponse: "A" }],
        incorrectQuestions: [{ questionUid: "cs:hist-2", label: "CS-1", section: "CS", type: "MCQ", scoreDelta: -0.67, userResponse: "B" }],
        unansweredQuestions: [],
      });
    });

    expect(loaded).toBe(true);
    expect(latest.testSubmitted).toBe(true);
    expect(latest.testActive).toBe(false);
    expect(latest.attemptMeta?.isHistoryReview).toBe(true);
    expect(latest.questions.map((q) => q.question_uid)).toEqual(["ga:hist-1", "cs:hist-2"]);
    expect(latest.responses).toEqual({ "ga:hist-1": "A", "cs:hist-2": "B" });

    act(() => {
      latest.endMockTest();
    });

    expect(latest.testSubmitted).toBe(false);
    expect(window.localStorage.getItem("gateqa_mock_attempt_v1")).toContain("ga:hist-1");
  });

  test("loadAptitudeQuestions loads Special Aptitude on demand and adds questions to mockQuestionPool", async () => {
    aptitudeMock.loaded = false;
    aptitudeMock.questions = [];
    const onDemandQ = buildAptitudeQuestion("APT-ON-DEMAND-1", "Quant", "Percentages");
    aptitudeMock.init.mockImplementationOnce(async () => {
      aptitudeMock.questions = [onDemandQ];
      aptitudeMock.loaded = true;
    });

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {},
      scorableQuestionUids: [],
    });
    MockCatalogService.loaded = true;

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    expect(aptitudeMock.init).not.toHaveBeenCalled();
    expect(latest.mockQuestionPool.some((q) => q.question_uid === "APT-ON-DEMAND-1")).toBe(false);

    await act(async () => {
      const list = await latest.loadAptitudeQuestions();
      expect(list.map((q) => q.question_uid)).toContain("APT-ON-DEMAND-1");
    });

    expect(aptitudeMock.init).toHaveBeenCalledTimes(1);
    expect(latest.mockQuestionPool.some((q) => q.question_uid === "APT-ON-DEMAND-1")).toBe(true);
  });

  test("persists answerMeta in active draft and evaluates reloaded aptitude question without missing_answer", async () => {
    const uid = "APT-RELOAD-1";
    const embeddedQ = {
      ...buildAptitudeQuestion(uid, "Quant", "Ratio"),
      answerMeta: { type: "MCQ", answer: "B", source: "aptitude_embedded" },
    };
    aptitudeMock.questions = [embeddedQ];

    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [],
      byQuestionUid: {
        [uid]: {
          questionUid: uid,
          section: "GA",
          type: "MCQ",
          marks: 1,
          negativeMarks: 0.3333333333,
          scorable: true,
          paperReady: false,
        },
      },
      scorableQuestionUids: [uid],
    });
    MockCatalogService.loaded = true;

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    const firstRender = render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    act(() => {
      latest.startTest({
        gaQuestions: [embeddedQ],
        csQuestions: [],
        timeSeconds: 1800,
        meta: { kindId: "custom", durationMinutes: 30 },
      });
    });

    await waitFor(() => {
      expect(latest.testActive).toBe(true);
    });

    const persistedDraft = JSON.parse(window.localStorage.getItem("gateqa_mock_attempt_v1"));
    expect(persistedDraft.questions[0].answerMeta).toEqual({
      type: "MCQ",
      answer: "B",
      source: "aptitude_embedded",
    });

    firstRender.unmount();

    // Simulate reload when live pool does not yet include the question and catalog matches embedded type
    aptitudeMock.questions = [];
    let restoredLatest = null;
    const RestoredProbe = () => {
      restoredLatest = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <RestoredProbe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(restoredLatest.testActive).toBe(true);
      expect(restoredLatest.currentQuestion?.question_uid).toBe(uid);
    });

    expect(restoredLatest.currentQuestion?.answerMeta).toEqual({
      type: "MCQ",
      answer: "B",
      source: "aptitude_embedded",
    });

    act(() => {
      restoredLatest.saveResponse(uid, "B");
      restoredLatest.submitTest();
    });

    await waitFor(() => {
      expect(restoredLatest.testSubmitted).toBe(true);
    });

    expect(restoredLatest.resultSummary.score).toBe(1);
    expect(restoredLatest.resultSummary.perQuestionResult[uid]).toMatchObject({
      status: "correct",
      correct: true,
      scoreDelta: 1,
    });
  });

  test("paper_mode starts, restores, and scores paperBonus and unavailable bonus items without recording practice attempts", async () => {
    const validCs = buildQuestion("cs:valid-1", "Operating System", "2023-s0", 2023);
    const missingKeyGa = {
      question_uid: "ga:unkeyed-1",
      title: "GA Q1",
      subject: "General Aptitude",
      subjectSlug: "ga",
      question: "<p>Unkeyed GA stem</p>",
      options: [{ label: "A", html: "Opt A" }, { label: "B", html: "Opt B" }],
      autoAwarded: true,
      bonusReason: "mock_data_issue",
    };
    const unavailableGa = {
      question_uid: "ga:missing-shard-1",
      title: "GA Q2",
      subject: "General Aptitude",
      subjectSlug: "ga",
      question: "",
      options: [],
      unavailable: true,
      autoAwarded: true,
      bonusReason: "unavailable",
    };

    mockAllQuestions = [validCs];
    MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
      papers: [
        {
          yearSetKey: "2023-s0",
          year: 2023,
          label: "2023",
          paperReady: true,
          gaCount: 2,
          csCount: 1,
          orderedUids: ["ga:unkeyed-1", "ga:missing-shard-1", "cs:valid-1"],
        },
      ],
      byQuestionUid: {
        "ga:unkeyed-1": {
          questionUid: "ga:unkeyed-1",
          section: "GA",
          type: "MCQ",
          marks: 1,
          negativeMarks: 0.3333333333,
          yearSetKey: "2023-s0",
          orderIndex: 1,
          scorable: false,
          paperBonus: true,
          bonusReason: "mock_data_issue",
          paperReady: true,
        },
        "ga:missing-shard-1": {
          questionUid: "ga:missing-shard-1",
          section: "GA",
          type: "MCQ",
          marks: 2,
          negativeMarks: 0.6666666667,
          yearSetKey: "2023-s0",
          orderIndex: 2,
          scorable: true,
          paperReady: true,
        },
        "cs:valid-1": {
          questionUid: "cs:valid-1",
          section: "CS",
          type: "MCQ",
          marks: 2,
          negativeMarks: 0.6666666667,
          yearSetKey: "2023-s0",
          orderIndex: 1,
          scorable: true,
          paperReady: true,
        },
      },
      scorableQuestionUids: ["ga:missing-shard-1", "cs:valid-1"],
    });
    MockCatalogService.loaded = true;

    let latest = null;
    const Probe = () => {
      latest = useMockTest();
      return null;
    };

    const firstRender = render(
      <MockTestProvider>
        <Probe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(latest.catalogLoading).toBe(false);
    });

    let started = false;
    act(() => {
      started = latest.startTest({
        gaQuestions: [missingKeyGa, unavailableGa],
        csQuestions: [validCs],
        timeSeconds: 1800,
        meta: {
          kindId: "paper_mode",
          kindTitle: "Past Papers",
          selectedPaperYearSetKey: "cse:2023:set-0",
          selectedPaperLabel: "2023",
          strictSectionCounts: { GA: 2, CS: 1 },
          runtimeBonusByUid: {
            "ga:missing-shard-1": { autoAwarded: true, bonusReason: "unavailable", marks: 2 },
          },
        },
      });
    });

    expect(started).toBe(true);
    await waitFor(() => {
      expect(latest.testActive).toBe(true);
      expect(latest.questions).toHaveLength(3);
    });

    firstRender.unmount();

    let restored = null;
    const RestoredProbe = () => {
      restored = useMockTest();
      return null;
    };

    render(
      <MockTestProvider>
        <RestoredProbe />
      </MockTestProvider>
    );

    await waitFor(() => {
      expect(restored.testActive).toBe(true);
      expect(restored.questions).toHaveLength(3);
    });

    act(() => {
      restored.saveResponse("cs:valid-1", "A");
      restored.submitTest();
    });

    await waitFor(() => {
      expect(restored.testSubmitted).toBe(true);
    });

    expect(restored.resultSummary).toMatchObject({
      bonus: 2,
      correct: 1,
      excluded: 0,
      score: 5,
      maxScore: 5,
    });
    expect(restored.resultSummary.perQuestionResult["ga:unkeyed-1"]).toMatchObject({
      status: "bonus",
      bonusReason: "mock_data_issue",
      scoreDelta: 1,
    });
    expect(restored.resultSummary.perQuestionResult["ga:missing-shard-1"]).toMatchObject({
      status: "bonus",
      bonusReason: "unavailable",
      scoreDelta: 2,
    });
  });

  test("mock submission stamps source=mock, durationMs, routes ISRO/UGCNET progress stores, and avoids double counting on merge", async () => {
    const csQ = buildQuestion("go:1001", "Operating System", "2024-s1", 2024);
    const isroQ = {
      ...buildQuestion("isro:cs:2020:q1", "Operating System", "isro-2020-s1", 2020),
      track: "isro",
    };
    const ugcnetQ = {
      ...buildQuestion("ugcnet:551100", "Operating System", "ugcnet-2024-p2", 2024),
      track: "ugcnet",
    };
    IsroQuestionService.answersByQuestionUid["isro:cs:2020:q1"] = {
      answer_uid: "isro:cs:2020:q1",
      question_uid: "isro:cs:2020:q1",
      type: "MCQ",
      answer: "A",
    };
    UgcnetQuestionService.answersByQuestionUid["ugcnet:551100"] = {
      answer_uid: "ugcnet:551100",
      question_uid: "ugcnet:551100",
      type: "MCQ",
      answer: "A",
    };
    mockAllQuestions = [csQ, isroQ, ugcnetQ];

    try {
      MockCatalogService.catalog = MockCatalogService.normalizeCatalog({
        papers: [],
        byQuestionUid: {
          "go:1001": { questionUid: "go:1001", section: "CS", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "2024-s1", orderIndex: 1, scorable: true },
          "isro:cs:2020:q1": { questionUid: "isro:cs:2020:q1", section: "CS", type: "MCQ", marks: 1, negativeMarks: 0.3333333333, yearSetKey: "isro-2020-s1", orderIndex: 2, scorable: true },
          "ugcnet:551100": { questionUid: "ugcnet:551100", section: "CS", type: "MCQ", marks: 1, negativeMarks: 0, yearSetKey: "ugcnet-2024-p2", orderIndex: 3, scorable: true },
        },
        scorableQuestionUids: ["go:1001", "isro:cs:2020:q1", "ugcnet:551100"],
      });
      MockCatalogService.loaded = true;

      let latest = null;
      const Probe = () => {
        latest = useMockTest();
        return null;
      };

      render(
        <MockTestProvider>
          <Probe />
        </MockTestProvider>
      );

      await waitFor(() => {
        expect(latest.catalogLoading).toBe(false);
      });

      act(() => {
        const started = latest.startTest({
          csQuestions: [csQ, isroQ, ugcnetQ],
          meta: { kindId: "custom" },
        });
        expect(started).toBe(true);
      });

      await waitFor(() => {
        expect(latest.testActive).toBe(true);
      });

      act(() => {
        vi.advanceTimersByTime(5000);
        latest.saveResponse("go:1001", "A");
        latest.saveResponse("isro:cs:2020:q1", "B");
        latest.saveResponse("ugcnet:551100", "A");
        latest.submitTest();
      });

      await waitFor(() => {
        expect(latest.testSubmitted).toBe(true);
      });

      const history = readMockTestHistory();
      expect(history).toHaveLength(1);
      const submittedAt = history[0].submittedAt;

      const cseStore = JSON.parse(window.localStorage.getItem(PRACTICE_PROGRESS_STORAGE_KEY) || "{}");
      const isroStore = JSON.parse(window.localStorage.getItem(ISRO_PROGRESS_STORAGE_KEY) || "{}");
      const ugcnetStore = JSON.parse(window.localStorage.getItem(UGCNET_PROGRESS_STORAGE_KEY) || "{}");

      expect(cseStore["go:1001"].attempts).toBe(1);
      expect(cseStore["go:1001"].history[0]).toMatchObject({
        submittedAt,
        correct: true,
        durationMs: 5000,
        source: "mock",
      });

      expect(isroStore["isro:cs:2020:q1"].attempts).toBe(1);
      expect(isroStore["isro:cs:2020:q1"].history[0]).toMatchObject({
        submittedAt,
        correct: false,
        source: "mock",
      });
      expect(cseStore["isro:cs:2020:q1"]).toBeUndefined();

      expect(ugcnetStore["ugcnet:551100"].attempts).toBe(1);
      expect(ugcnetStore["ugcnet:551100"].history[0]).toMatchObject({
        submittedAt,
        correct: true,
        source: "mock",
      });
      expect(cseStore["ugcnet:551100"]).toBeUndefined();

      const combinedProgress = { ...cseStore, ...isroStore, ...ugcnetStore };
      const merged = mergeMockHistoryIntoProgress(combinedProgress, [], window.localStorage);
      expect(merged.progressRecords["go:1001"].attempts).toBe(1);
      expect(merged.progressRecords["go:1001"].correctAttempts).toBe(1);
      expect(merged.progressRecords["go:1001"].history).toHaveLength(1);
      expect(merged.progressRecords["isro:cs:2020:q1"].attempts).toBe(1);
      expect(merged.progressRecords["isro:cs:2020:q1"].incorrectAttempts).toBe(1);
      expect(merged.progressRecords["ugcnet:551100"].attempts).toBe(1);
    } finally {
      delete IsroQuestionService.answersByQuestionUid["isro:cs:2020:q1"];
      delete UgcnetQuestionService.answersByQuestionUid["ugcnet:551100"];
    }
  });
});
