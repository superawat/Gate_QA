/**
 * @vitest-environment jsdom
 */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import MockTestShell, { isSolvedQuestion, isBookmarkedQuestion, buildCustomMockSelection } from "./MockTestShell";

let mockMockTestContext = null;
let mockFilterContext = null;

vi.mock("../../contexts/MockTestContext", () => ({
  useMockTest: () => mockMockTestContext,
  useMockTimer: () => ({ timeLeft: mockMockTestContext?.timeLeft ?? 10800 }),
  hasActiveAttemptInStorage: () => false,
}));

vi.mock("../../contexts/FilterContext", () => ({
  useFilterState: () => mockFilterContext,
}));

vi.mock("../../services/AnswerService", () => ({
  AnswerService: {
    getAnswerForQuestion: () => ({ type: "MCQ", answer: "A" }),
    getStorageKeyForQuestion: (question) => question.link ? "go:456" : question.question_uid,
  },
}));

let shouldQuestionThrow = false;

vi.mock("./MockTestQuestion", () => ({
  default: () => {
    if (shouldQuestionThrow) {
      throw new Error("Simulated render crash");
    }
    return (
      <div
        className="mock-question-content font-sans"
        data-testid="mock-question-content"
      >
        Question Content
      </div>
    );
  },
}));

vi.mock("../Calculator/CalculatorWidget", () => ({
  default: () => null,
}));

describe("MockTestShell", () => {
  const renderInMockRoute = (ui, initialEntry = "/mock?stage=setup") => render(
    <MemoryRouter initialEntries={[initialEntry]}>
      {ui}
    </MemoryRouter>
  );

  beforeEach(() => {
    window.localStorage.clear();
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      writable: true,
      value: 1280,
    });

    const STATUS = {
      NOT_VISITED: "not_visited",
      NOT_ANSWERED: "not_answered",
      ANSWERED: "answered",
      MARKED_FOR_REVIEW: "review",
      ANSWERED_AND_MARKED_FOR_REVIEW: "review_answered",
    };

    const question = {
      question_uid: "go:111",
      title: "Sample",
      subject: "General Aptitude",
      subjectSlug: "ga",
      question: "<p>Question</p>",
      exam: { year: 2024, yearSetKey: "2024-s1" },
    };

    mockMockTestContext = {
      attemptError: "",
      attemptMeta: null,
      aptitudeMockLoading: false,
      catalogError: "",
      catalogLoading: false,
      clearAttemptError: vi.fn(),
      currentSection: "GA",
      endMockTest: vi.fn(),
      loadAptitudeQuestions: vi.fn(async () => []),
      mockQuestionPool: [question],
      questionMetaByUid: {
        "go:111": {
          questionUid: "go:111",
          section: "GA",
          type: "MCQ",
          marks: 1,
          negativeMarks: 0.3333333333,
          yearSetKey: "2024-s1",
          orderIndex: 1,
          scorable: true,
          paperReady: true,
        },
      },
      questionStates: { "go:111": STATUS.NOT_VISITED },
      questions: [question],
      paperCatalog: [
        { yearSetKey: "2024-s1", year: 2024, set: 1, label: "2024 Set 1", paperReady: true, gaCount: 10, csCount: 55, blockedQuestions: [], statusReason: "" },
      ],
      readyPapers: [
        { yearSetKey: "2024-s1", year: 2024, set: 1, label: "2024 Set 1", paperReady: true, gaCount: 10, csCount: 55 },
      ],
      resultSummary: {
        perQuestionResult: {},
        sectionSummary: {
          GA: { total: 1, attempted: 0, correct: 0, incorrect: 0, unanswered: 1, score: 0, maxScore: 1 },
          CS: { total: 0, attempted: 0, correct: 0, incorrect: 0, unanswered: 0, score: 0, maxScore: 0 },
        },
      },
      responses: {},
      saveAndNext: vi.fn(),
      markForReviewAndNext: vi.fn(),
      clearResponse: vi.fn(),
      goToPrevious: vi.fn(),
      goToNext: vi.fn(),
      submitTest: vi.fn(),
      startTest: vi.fn(() => true),
      sectionQuestionUids: { GA: ["go:111"], CS: [] },
      sectionQuestions: { GA: [question], CS: [] },
      setCurrentSection: vi.fn(),
      testActive: false,
      testSubmitted: false,
      timeLeft: 3600,
      STATUS,
    };

    mockFilterContext = {
      allQuestions: [question],
      structuredTags: {
        minYear: 2000,
        maxYear: 2025,
        subjects: [{ slug: "ga", label: "General Aptitude" }],
        structuredSubtopics: { ga: [] },
        yearSets: [{ key: "2024-s1", year: 2024, set: 1, label: "2024 Set 1" }],
      },
      isInitialized: true,
    };
  });

  test("recognizes the canonical AnswerService storage key before question_uid", () => {
    const question = { question_uid: "local:legacy", link: "https://gateoverflow.in/456" };
    const solvedIds = new Set(["go:456"]);

    expect(isSolvedQuestion(question, solvedIds)).toBe(true);
  });

  test("recognizes bookmarked question by canonical AnswerService storage key and question_uid", () => {
    const questionWithLink = { question_uid: "local:legacy", link: "https://gateoverflow.in/456" };
    const questionWithUid = { question_uid: "go:789" };
    const bookmarkedIds = new Set(["go:456", "go:789"]);

    expect(isBookmarkedQuestion(questionWithLink, bookmarkedIds)).toBe(true);
    expect(isBookmarkedQuestion(questionWithUid, bookmarkedIds)).toBe(true);
    expect(isBookmarkedQuestion({ question_uid: "go:999" }, bookmarkedIds)).toBe(false);
  });

  test("shows loading state while the mock catalog is loading", () => {
    mockMockTestContext.catalogLoading = true;
    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);
    expect(screen.getByRole("status", { name: /preparing validated mock catalog/i })).toBeTruthy();
    expect(screen.queryByText("Preparing validated mock catalog...")).toBeNull();
  });

  test("falls back to the portal for stale exam-stage URLs without an active attempt", () => {
    const onStageChange = vi.fn();
    renderInMockRoute(
      <MockTestShell onExit={vi.fn()} initialStage="exam" onStageChange={onStageChange} />,
      "/mock?stage=exam"
    );

    expect(screen.getByTestId("mock-portal-option-paper_mode")).toBeTruthy();
    expect(screen.queryByText("Could not start a valid mock attempt.")).toBeNull();
    expect(onStageChange).toHaveBeenCalledWith("setup");
  });

  test("simplifies the portal to the supported start modes", () => {
    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);

    expect(screen.getByTestId("mock-portal-option-paper_mode")).toBeTruthy();
    expect(screen.getByTestId("mock-portal-option-custom")).toBeTruthy();
    expect(screen.queryByTestId("mock-portal-option-full_length")).toBeNull();
    expect(screen.queryByText("Mini mock 15Q")).toBeNull();
    expect(screen.queryByText("Mini mock 25Q")).toBeNull();
    expect(screen.queryByText("Random generated exam (GATE pattern)")).toBeNull();
  });

  test("header back exits immediately from setup without teardown or route re-sync", async () => {
    const onExit = vi.fn();
    const onStageChange = vi.fn();
    const { rerender } = renderInMockRoute(
      <MockTestShell onExit={onExit} onStageChange={onStageChange} />
    );

    expect(onStageChange).toHaveBeenCalledTimes(1);
    expect(onStageChange).toHaveBeenLastCalledWith("setup");
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Back Home" }));

    await waitFor(() => {
      expect(onExit).toHaveBeenCalledTimes(1);
    });
    expect(mockMockTestContext.endMockTest).not.toHaveBeenCalled();

    mockMockTestContext = {
      ...mockMockTestContext,
      questions: [],
      testActive: false,
      testSubmitted: false,
    };
    rerender(
      <MemoryRouter initialEntries={["/mock?stage=setup"]}>
        <MockTestShell onExit={onExit} onStageChange={onStageChange} />
      </MemoryRouter>
    );

    expect(onStageChange).toHaveBeenCalledTimes(1);
  });

  test("exit in exam layout calls endMockTest and onExit (Bug 1 regression)", async () => {
    mockMockTestContext = {
      ...mockMockTestContext,
      testActive: true,
      testSubmitted: false,
    };
    const onExit = vi.fn();
    renderInMockRoute(
      <MockTestShell onExit={onExit} />
    );

    fireEvent.click(screen.getByTestId("mock-exit-button"));
    fireEvent.click(screen.getByRole("button", { name: "Exit" }));

    await waitFor(() => {
      expect(mockMockTestContext.endMockTest).toHaveBeenCalledTimes(1);
      expect(onExit).toHaveBeenCalledTimes(1);
    });
  });

  test("keeps custom setup focused on essential filters only", () => {
    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);

    fireEvent.click(screen.getByTestId("mock-portal-option-custom"));
    fireEvent.click(screen.getByTestId("mock-portal-continue"));

    expect(screen.getByText("Question count")).toBeTruthy();
    expect(screen.getByText("Subjects & subtopics")).toBeTruthy();
    expect(screen.getByText("Question types")).toBeTruthy();
    expect(screen.getByTestId("mock-setup-year-scope-all")).toBeTruthy();
    expect(screen.queryByText("Year Sets (optional)")).toBeNull();
    expect(screen.queryByText("Subtopics")).toBeNull();
    expect(screen.queryByText("Year Range Start")).toBeNull();
  });

  test("includes standalone aptitude subjects in custom mock filters", () => {
    const aptitudeQuestion = {
      question_uid: "APT-ENG-0001",
      title: "English Practice",
      subject: "English",
      subjectLabel: "English",
      subjectSlug: "english",
      question: "<p>Aptitude question</p>",
      options: [
        { label: "A", html: "Option A" },
        { label: "B", html: "Option B" }
      ],
      exam: { year: null, yearSetKey: null },
      subtopics: [{ slug: "spot-the-error", label: "Spot the Error" }],
    };
    mockMockTestContext = {
      ...mockMockTestContext,
      mockQuestionPool: [...mockFilterContext.allQuestions, aptitudeQuestion],
      questionMetaByUid: {
        ...mockMockTestContext.questionMetaByUid,
        "APT-ENG-0001": {
          questionUid: "APT-ENG-0001",
          section: "GA",
          type: "MCQ",
          marks: 1,
          negativeMarks: 0.3333333333,
          yearSetKey: null,
          orderIndex: 100001,
          scorable: true,
          paperReady: true,
        },
      },
    };

    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);

    fireEvent.click(screen.getByTestId("mock-portal-option-custom"));
    fireEvent.click(screen.getByTestId("mock-portal-continue"));

    expect(screen.getByRole("checkbox", { name: "English" })).toBeTruthy();
  });

  test("lets setup sub-pages return to the mock mode selection", () => {
    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);

    fireEvent.click(screen.getByTestId("mock-portal-option-paper_mode"));
    fireEvent.click(screen.getByTestId("mock-portal-continue"));

    expect(screen.getByText("Mock Test Setup")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /back to modes/i }));

    expect(screen.getByTestId("mock-portal-option-paper_mode")).toBeTruthy();
    expect(screen.getByTestId("mock-portal-option-custom")).toBeTruthy();
  });

  test("uses direct paper cards instead of year and set dropdowns", () => {
    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);

    fireEvent.click(screen.getByTestId("mock-portal-option-paper_mode"));
    fireEvent.click(screen.getByTestId("mock-portal-continue"));

    expect(screen.getByTestId("mock-paper-option-2024-s1")).toBeTruthy();
    expect(screen.queryAllByRole("combobox")).toHaveLength(0);
    expect(screen.queryByText("Supported papers")).toBeNull();
  });

  test("shows near-ready blocked papers with the missing-answer reason", () => {
    mockMockTestContext.paperCatalog = [
      { yearSetKey: "2024-s1", year: 2024, set: 1, label: "2024 Set 1", paperReady: true, gaCount: 10, csCount: 55, blockedQuestions: [], statusReason: "" },
      {
        yearSetKey: "2019-s0",
        year: 2019,
        set: null,
        label: "2019",
        paperReady: false,
        gaCount: 10,
        csCount: 55,
        missingScorableCount: 1,
        statusReason: "Missing verified answers for 1 question.",
        blockedQuestions: [{ questionUid: "go:302794", section: "CS", orderIndex: 54 }],
      },
    ];

    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);

    fireEvent.click(screen.getByTestId("mock-portal-option-paper_mode"));
    fireEvent.click(screen.getByTestId("mock-portal-continue"));

    expect(screen.getByTestId("mock-paper-option-2019-s0")).toBeTruthy();
    expect(screen.getByText("Missing verified answers for 1 question.")).toBeTruthy();
    expect(screen.getByText(/Missing: CS Q54/i)).toBeTruthy();

    fireEvent.click(screen.getByTestId("mock-paper-option-2019-s0"));

    expect(screen.getByRole("button", { name: /start mock/i }).disabled).toBe(true);
    expect(screen.getAllByText("Missing verified answers for 1 question.").length).toBeGreaterThan(0);
  });

  test("keeps font override scoped to question content while preserving shell chrome", async () => {
    mockMockTestContext.testActive = true;
    mockMockTestContext.attemptMeta = {
      kindId: "full_length",
      kindTitle: "Full-length generated mock",
      durationMinutes: 180,
      questionCount: 1,
    };

    const { container } = renderInMockRoute(
      <MockTestShell onExit={vi.fn()} initialStage="exam" />,
      "/mock?stage=exam"
    );
    await waitFor(() => {
      expect(screen.getByTestId("mock-question-content")).toBeTruthy();
      expect(container.querySelector(".mocktest-header-wrap")).toBeTruthy();
    });

    const questionContent = screen.getByTestId("mock-question-content");
    const header = container.querySelector(".mocktest-header-wrap");
    const palette = container.querySelector(".mocktest-palette-root");
    const footer = container.querySelector(".mocktest-action-bar");

    expect(questionContent.className).toContain("mock-question-content");
    expect(questionContent.className).toContain("font-sans");
    expect(header).toBeTruthy();
    expect(palette).toBeTruthy();
    expect(footer).toBeTruthy();
    expect(header.className).not.toContain("mock-question-content");
    expect(footer.className).not.toContain("mock-question-content");
  });

  test("keeps the exam shell available at the minimum supported desktop width", async () => {
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      writable: true,
      value: 1024,
    });

    mockMockTestContext.testActive = true;
    mockMockTestContext.attemptMeta = {
      kindId: "full_length",
      kindTitle: "Full-length generated mock",
      durationMinutes: 180,
      questionCount: 1,
    };

    const { container } = renderInMockRoute(
      <MockTestShell onExit={vi.fn()} initialStage="exam" />,
      "/mock?stage=exam"
    );

    await waitFor(() => {
      expect(screen.getByTestId("mock-question-content")).toBeTruthy();
      expect(screen.getByRole("button", { name: /save & next/i })).toBeTruthy();
      expect(screen.getByTestId("mock-submit-button")).toBeTruthy();
    });

    expect(screen.queryByText("Try on desktop")).toBeNull();
    expect(container.querySelector(".mocktest-palette-root")).toBeTruthy();
    expect(container.querySelector(".mocktest-action-bar")).toBeTruthy();
  });

  test("allows custom builder duration mode switching and custom minutes entry", async () => {
    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);

    fireEvent.click(screen.getByTestId("mock-portal-option-custom"));
    fireEvent.click(screen.getByTestId("mock-portal-continue"));

    expect(screen.getByText("Duration mode")).toBeTruthy();
    expect(screen.queryByText("Custom minutes")).toBeNull();

    fireEvent.click(screen.getByTestId("duration-mode-manual"));

    expect(screen.getByText("Custom minutes")).toBeTruthy();
    const input = screen.getByTestId("mock-setup-custom-duration");
    expect(input.value).toBe("180");
    expect(screen.queryByTestId("custom-duration-warning")).toBeNull();

    // Flexible down to 1 minute
    fireEvent.change(input, { target: { value: "1" } });
    expect(input.value).toBe("1");
    expect(screen.queryByTestId("custom-duration-warning")).toBeNull();

    // Flexible mid-range minutes
    fireEvent.change(input, { target: { value: "95" } });
    expect(input.value).toBe("95");
    expect(screen.queryByTestId("custom-duration-warning")).toBeNull();

    // If 0 is entered, flag warning and disable starting
    fireEvent.change(input, { target: { value: "0" } });
    expect(input.value).toBe("0");
    expect(screen.getByTestId("custom-duration-warning")).toBeTruthy();
    expect(screen.getByText(/Please set duration to at least 1 minute/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /start mock/i }).disabled).toBe(true);
  });

  test("allows custom builder solved policy selection including bookmarked only", async () => {
    mockFilterContext.activeBookmarkedQuestionIds = ["go:111"];
    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);

    fireEvent.click(screen.getByTestId("mock-portal-option-custom"));
    fireEvent.click(screen.getByTestId("mock-portal-continue"));

    expect(screen.getByText("Solved Questions Policy")).toBeTruthy();
    expect(screen.getByTestId("solved-filter-unsolved")).toBeTruthy();
    expect(screen.getByTestId("solved-filter-all")).toBeTruthy();
    expect(screen.getByTestId("solved-filter-solved-only")).toBeTruthy();
    expect(screen.getByTestId("solved-filter-bookmarked-only")).toBeTruthy();

    fireEvent.click(screen.getByTestId("solved-filter-bookmarked-only"));
    expect(screen.getByText(/Pool restricted to your 1 bookmarked question/i)).toBeTruthy();
  });

  test("enables only General Aptitude when CSE toggle is turned off, keeping 0 CS questions", async () => {
    const gaQuestion = {
      question_uid: "go:111",
      title: "Sample GA",
      subject: "General Aptitude",
      subjectSlug: "ga",
      question: "<p>GA Question</p>",
      options: [{ label: "A", html: "A" }, { label: "B", html: "B" }],
      exam: { year: 2024, yearSetKey: "2024-s1" },
    };
    const csQuestion = {
      question_uid: "go:222",
      title: "Sample CS",
      subject: "Algorithms",
      subjectSlug: "algorithms",
      question: "<p>CS Question</p>",
      options: [{ label: "A", html: "A" }, { label: "B", html: "B" }],
      exam: { year: 2024, yearSetKey: "2024-s1" },
    };

    mockFilterContext.allQuestions = [gaQuestion, csQuestion];
    mockMockTestContext.mockQuestionPool = [gaQuestion, csQuestion];
    mockMockTestContext.questionMetaByUid = {
      "go:111": {
        questionUid: "go:111",
        section: "GA",
        type: "MCQ",
        marks: 1,
        negativeMarks: 0.3333333333,
        yearSetKey: "2024-s1",
        orderIndex: 1,
        scorable: true,
      },
      "go:222": {
        questionUid: "go:222",
        section: "CS",
        type: "MCQ",
        marks: 1,
        negativeMarks: 0.3333333333,
        yearSetKey: "2024-s1",
        orderIndex: 2,
        scorable: true,
      },
    };

    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);

    fireEvent.click(screen.getByTestId("mock-portal-option-custom"));
    fireEvent.click(screen.getByTestId("mock-portal-continue"));

    // Initially both CSE and GA are enabled: GA: 1, CS: 1, Total: 2
    expect(screen.getByTestId("preview-ga").textContent).toBe("1");
    expect(screen.getByTestId("preview-cs").textContent).toBe("1");
    expect(screen.getByTestId("preview-total").textContent).toBe("2");

    // Turn off CSE track toggle
    const cseToggle = screen.getByLabelText("Toggle Computer Science / CSE");
    fireEvent.click(cseToggle);

    // Now only General Aptitude is enabled (and checkbox is NOT selected):
    // CS must be 0, GA must be 1, Total must be 1
    expect(screen.getByTestId("preview-ga").textContent).toBe("1");
    expect(screen.getByTestId("preview-cs").textContent).toBe("0");
    expect(screen.getByTestId("preview-total").textContent).toBe("1");
  });

  test("renders ErrorBoundary fallback with retry, previous, and skip actions when question crashes", async () => {
    shouldQuestionThrow = true;
    const goToNext = vi.fn();
    const goToPrevious = vi.fn();
    mockMockTestContext.testActive = true;
    mockMockTestContext.goToNext = goToNext;
    mockMockTestContext.goToPrevious = goToPrevious;
    mockMockTestContext.questions = [{ question_uid: "go:111", section: "GA" }];

    renderInMockRoute(
      <MockTestShell onExit={vi.fn()} initialStage="exam" />,
      "/mock?stage=exam"
    );

    expect(screen.getByText("Question Render Issue")).toBeTruthy();
    expect(screen.getByTestId("mock-error-retry")).toBeTruthy();
    expect(screen.getByTestId("mock-error-prev")).toBeTruthy();
    expect(screen.getByTestId("mock-error-skip")).toBeTruthy();

    fireEvent.click(screen.getByTestId("mock-error-skip"));
    expect(goToNext).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("mock-error-prev"));
    expect(goToPrevious).toHaveBeenCalledTimes(1);

    shouldQuestionThrow = false;
  });

  test("Bug 2 regression: displays non-zero counts for aptitude categories and filters by selected category", () => {
    const englishQ = {
      question_uid: "APT-ENG-0001",
      title: "English Practice",
      subject: "English",
      subjectLabel: "English",
      subjectSlug: "english",
      preview: "English question stem",
      _detailShard: "data/aptitude/english/spot-the-error.json",
      options: [],
      type: "mcq",
      exam: { year: 2024, yearSetKey: null },
      subtopics: [{ slug: "spot-the-error", label: "Spot the Error" }],
    };
    const quantQ = {
      question_uid: "APT-QNT-0001",
      title: "Quant Practice",
      subject: "Quant",
      subjectLabel: "Quant",
      subjectSlug: "quant",
      preview: "Quant question stem",
      _detailShard: "data/aptitude/quant/number-system.json",
      options: [],
      type: "mcq",
      exam: { year: 2024, yearSetKey: null },
      subtopics: [{ slug: "number-system", label: "Number System" }],
    };
    const reasoningQ = {
      question_uid: "APT-RSN-0001",
      title: "Reasoning Practice",
      subject: "Reasoning",
      subjectLabel: "Reasoning",
      subjectSlug: "reasoning",
      preview: "Reasoning question stem",
      _detailShard: "data/aptitude/reasoning/coding-decoding.json",
      options: [],
      type: "mcq",
      exam: { year: 2024, yearSetKey: null },
      subtopics: [{ slug: "coding-decoding", label: "Coding - Decoding" }],
    };

    mockMockTestContext = {
      ...mockMockTestContext,
      mockQuestionPool: [...mockFilterContext.allQuestions, englishQ, quantQ, reasoningQ],
      questionMetaByUid: {
        ...mockMockTestContext.questionMetaByUid,
        "APT-ENG-0001": {
          questionUid: "APT-ENG-0001",
          section: "GA",
          type: "MCQ",
          marks: 1,
          negativeMarks: 0.33,
          scorable: true,
          paperReady: true,
        },
        "APT-QNT-0001": {
          questionUid: "APT-QNT-0001",
          section: "GA",
          type: "MCQ",
          marks: 1,
          negativeMarks: 0.33,
          scorable: true,
          paperReady: true,
        },
        "APT-RSN-0001": {
          questionUid: "APT-RSN-0001",
          section: "GA",
          type: "MCQ",
          marks: 1,
          negativeMarks: 0.33,
          scorable: true,
          paperReady: true,
        },
      },
    };

    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);

    fireEvent.click(screen.getByTestId("mock-portal-option-custom"));
    fireEvent.click(screen.getByTestId("mock-portal-continue"));

    const englishCheckbox = screen.getByRole("checkbox", { name: "English" });
    const quantCheckbox = screen.getByRole("checkbox", { name: "Quant" });
    const reasoningCheckbox = screen.getByRole("checkbox", { name: "Reasoning" });
    const gaCheckbox = screen.getByRole("checkbox", { name: "General Aptitude" });

    expect(englishCheckbox).toBeTruthy();
    expect(quantCheckbox).toBeTruthy();
    expect(reasoningCheckbox).toBeTruthy();
    expect(gaCheckbox).toBeTruthy();

    // General Aptitude is selected by default; English, Quant, Reasoning are unselected until manually selected
    expect(gaCheckbox.checked).toBe(true);
    expect(englishCheckbox.checked).toBe(false);
    expect(quantCheckbox.checked).toBe(false);
    expect(reasoningCheckbox.checked).toBe(false);

    // Initial pool has only English, Quant, Reasoning questions, so preview-ga starts at 0 until an aptitude category is selected
    expect(screen.getByTestId("preview-ga").textContent).toBe("0");

    // Select English only
    fireEvent.click(englishCheckbox);
    expect(screen.getByTestId("preview-ga").textContent).toBe("1");

    // Select Quant as well
    fireEvent.click(quantCheckbox);
    expect(screen.getByTestId("preview-ga").textContent).toBe("2");

    // Unselect English
    fireEvent.click(englishCheckbox);
    expect(screen.getByTestId("preview-ga").textContent).toBe("1");

    // Toggle off Aptitude
    fireEvent.click(screen.getByTestId("mock-toggle-ga"));
    expect(screen.getByTestId("preview-ga").textContent).toBe("0");
  });

  test("enforces light mode on documentElement while mounted and restores previous theme on unmount", () => {
    document.documentElement.setAttribute("data-theme", "dark");
    const { unmount } = renderInMockRoute(<MockTestShell onExit={vi.fn()} />);

    expect(document.documentElement.getAttribute("data-theme")).toBe("light");

    unmount();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  test("General Aptitude (538) is selected by default while English, Quant, Reasoning are unselected until manually checked", () => {
    const gaQuestion = {
      question_uid: "go:111",
      title: "GATE GA Question",
      subject: "General Aptitude",
      subjectSlug: "general-aptitude",
      question: "<p>GATE GA question</p>",
      options: [{ label: "A", html: "A" }, { label: "B", html: "B" }],
      type: "mcq",
      exam: { year: 2024, yearSetKey: "2024-s1" },
    };
    const englishQuestion = {
      question_uid: "APT-ENG-0010",
      title: "English Vocab",
      subject: "English",
      subjectSlug: "english",
      question: "<p>English question</p>",
      options: [],
      type: "mcq",
      exam: { year: 2024, yearSetKey: null },
    };
    const quantQuestion = {
      question_uid: "APT-QNT-0020",
      title: "Quant Math",
      subject: "Quant",
      subjectSlug: "quant",
      question: "<p>Quant question</p>",
      options: [],
      type: "mcq",
      exam: { year: 2024, yearSetKey: null },
    };
    const reasoningQuestion = {
      question_uid: "APT-RSN-0030",
      title: "Reasoning Logic",
      subject: "Reasoning",
      subjectSlug: "reasoning",
      question: "<p>Reasoning question</p>",
      options: [],
      type: "mcq",
      exam: { year: 2024, yearSetKey: null },
    };

    mockFilterContext.allQuestions = [gaQuestion, englishQuestion, quantQuestion, reasoningQuestion];
    mockMockTestContext = {
      ...mockMockTestContext,
      mockQuestionPool: [gaQuestion, englishQuestion, quantQuestion, reasoningQuestion],
      questionMetaByUid: {
        "go:111": { questionUid: "go:111", section: "GA", type: "MCQ", marks: 1, scorable: true, paperReady: true, yearSetKey: "2024-s1" },
        "APT-ENG-0010": { questionUid: "APT-ENG-0010", section: "GA", type: "MCQ", marks: 1, scorable: true, paperReady: true },
        "APT-QNT-0020": { questionUid: "APT-QNT-0020", section: "GA", type: "MCQ", marks: 1, scorable: true, paperReady: true },
        "APT-RSN-0030": { questionUid: "APT-RSN-0030", section: "GA", type: "MCQ", marks: 1, scorable: true, paperReady: true },
      },
    };

    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);

    fireEvent.click(screen.getByTestId("mock-portal-option-custom"));
    fireEvent.click(screen.getByTestId("mock-portal-continue"));

    const gaCheckbox = screen.getByRole("checkbox", { name: "General Aptitude" });
    const englishCheckbox = screen.getByRole("checkbox", { name: "English" });
    const quantCheckbox = screen.getByRole("checkbox", { name: "Quant" });
    const reasoningCheckbox = screen.getByRole("checkbox", { name: "Reasoning" });

    // General Aptitude is selected by default; English, Quant, Reasoning are NOT selected
    expect(gaCheckbox.checked).toBe(true);
    expect(englishCheckbox.checked).toBe(false);
    expect(quantCheckbox.checked).toBe(false);
    expect(reasoningCheckbox.checked).toBe(false);

    // Only General Aptitude question (1) is in the pool initially
    expect(screen.getByTestId("preview-ga").textContent).toBe("1");

    // Manually selecting English adds English to the pool (1 GA + 1 English = 2)
    fireEvent.click(englishCheckbox);
    expect(englishCheckbox.checked).toBe(true);
    expect(screen.getByTestId("preview-ga").textContent).toBe("2");

    // Manually selecting Quant adds Quant to the pool (1 GA + 1 English + 1 Quant = 3)
    fireEvent.click(quantCheckbox);
    expect(quantCheckbox.checked).toBe(true);
    expect(screen.getByTestId("preview-ga").textContent).toBe("3");

    // Manually selecting Reasoning adds Reasoning (all 4 = 4)
    fireEvent.click(reasoningCheckbox);
    expect(reasoningCheckbox.checked).toBe(true);
    expect(screen.getByTestId("preview-ga").textContent).toBe("4");

    // Unselecting General Aptitude removes General Aptitude (3 left)
    fireEvent.click(gaCheckbox);
    expect(gaCheckbox.checked).toBe(false);
    expect(screen.getByTestId("preview-ga").textContent).toBe("3");
  });

  describe("buildCustomMockSelection", () => {
    test("deduplicates questions by question_uid before sampling", () => {
      const rows = [
        { question_uid: "q1", subjectSlug: "os" },
        { question_uid: "q1", subjectSlug: "os" }, // Duplicate!
        { question_uid: "q2", subjectSlug: "os" },
      ];
      const result = buildCustomMockSelection(rows, 10, {});
      expect(result.csQuestions).toHaveLength(2);
      expect(result.csQuestions.map((q) => q.question_uid).sort()).toEqual(["q1", "q2"]);
    });

    test("allocates single question tests to CS when CS pool is larger than GA", () => {
      const rows = [
        { question_uid: "ga1", subjectSlug: "ga" },
        { question_uid: "cs1", subjectSlug: "os" },
        { question_uid: "cs2", subjectSlug: "os" },
      ];
      const result = buildCustomMockSelection(rows, 1, {});
      expect(result.gaQuestions).toHaveLength(0);
      expect(result.csQuestions).toHaveLength(1);
    });

    test("balances selection across subjects in multi-subject pool", () => {
      const rows = [
        ...Array.from({ length: 10 }, (_, i) => ({ question_uid: `os_${i}`, subjectSlug: "os" })),
        ...Array.from({ length: 10 }, (_, i) => ({ question_uid: `algo_${i}`, subjectSlug: "algorithms" })),
      ];
      const result = buildCustomMockSelection(rows, 6, {});
      expect(result.csQuestions).toHaveLength(6);
      const osCount = result.csQuestions.filter((q) => q.subjectSlug === "os").length;
      const algoCount = result.csQuestions.filter((q) => q.subjectSlug === "algorithms").length;
      expect(osCount).toBe(3);
      expect(algoCount).toBe(3);
    });
  });

  test("Practice Missed seeds sessionStorage review queue and navigates to /practice/question/:uid instead of /solve", async () => {
    window.sessionStorage.clear();
    const q1 = { question_uid: "go:111", subject: "General Aptitude", subjectSlug: "ga" };
    const q2 = { question_uid: "go:222", subject: "Algorithms", subjectSlug: "algorithms" };
    mockMockTestContext = {
      ...mockMockTestContext,
      testActive: false,
      testSubmitted: true,
      questions: [q1, q2],
      resultSummary: {
        attempted: 1,
        correct: 0,
        incorrect: 1,
        unanswered: 1,
        bonus: 0,
        score: -0.33,
        maxScore: 2,
        timeAnalysis: { totalSeconds: 40, averageSeconds: 20, slowQuestionCount: 0, slowThresholdSeconds: 180 },
        sectionSummary: {
          GA: { total: 1, attempted: 1, correct: 0, incorrect: 1, unanswered: 0, bonus: 0, score: -0.33, maxScore: 1 },
          CS: { total: 1, attempted: 0, correct: 0, incorrect: 0, unanswered: 1, bonus: 0, score: 0, maxScore: 1 },
        },
        perQuestionResult: {
          "go:111": { status: "incorrect", correct: false, answered: true, scoreDelta: -0.33, timeSpentSeconds: 25 },
          "go:222": { status: "unanswered", correct: false, answered: false, scoreDelta: 0, timeSpentSeconds: 15 },
        },
      },
    };

    const LocationProbe = () => {
      const loc = useLocation();
      return <div data-testid="mock-nav-location">{`${loc.pathname}${loc.search}`}</div>;
    };

    render(
      <MemoryRouter initialEntries={["/mock?stage=setup"]}>
        <LocationProbe />
        <Routes>
          <Route path="/mock" element={<MockTestShell onExit={vi.fn()} />} />
          <Route path="/practice/question/:questionUid" element={<div>Practice Solve Placeholder</div>} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: /Practice Missed \(2\)/i }));

    await waitFor(() => {
      expect(screen.getByTestId("mock-nav-location").textContent).toBe("/practice/question/go%3A111");
    });

    const pending = JSON.parse(window.sessionStorage.getItem("gateqa_mock_missed_review_v1"));
    expect(pending.uids).toEqual(["go:111", "go:222"]);
    const activeSession = JSON.parse(window.sessionStorage.getItem("gateqa_active_session_v1"));
    expect(activeSession).toEqual({
      mode: "review",
      queue: ["go:111", "go:222"],
      sourceUids: ["go:111", "go:222"],
      currentIndex: 0,
    });
  });

  test("Portal Recent Test Analysis button and Results View in Mock History navigate to /insights?tab=mock-history", async () => {
    window.localStorage.setItem("gateqa_mock_history_v1", JSON.stringify([
      {
        id: "hist-nav-1",
        submittedAt: "2026-12-03T12:00:00.000Z",
        kindId: "custom",
        kindTitle: "Custom Builder",
        score: 4,
        maxScore: 10,
      },
    ]));

    const LocationProbe = () => {
      const loc = useLocation();
      return <div data-testid="mock-portal-nav-loc">{`${loc.pathname}${loc.search}`}</div>;
    };

    render(
      <MemoryRouter initialEntries={["/mock?stage=setup"]}>
        <LocationProbe />
        <Routes>
          <Route path="/mock" element={<MockTestShell onExit={vi.fn()} />} />
          <Route path="/insights" element={<div>Insights Mock History Placeholder</div>} />
        </Routes>
      </MemoryRouter>
    );

    const portalHistoryBtn = screen.getByTestId("mock-portal-history-btn");
    expect(portalHistoryBtn.textContent).toContain("1");
    fireEvent.click(portalHistoryBtn);

    await waitFor(() => {
      expect(screen.getByTestId("mock-portal-nav-loc").textContent).toBe("/insights?tab=mock-history");
    });
  });

  test("opening /mock?stage=review&historyId=... invokes openHistoryReview and preserves review stage", async () => {
    window.localStorage.setItem("gateqa_mock_history_v1", JSON.stringify([
      {
        id: "hist-exam-review-1",
        submittedAt: "2026-12-03T12:00:00.000Z",
        kindId: "custom",
        kindTitle: "Custom Builder",
        score: 2,
        maxScore: 2,
      },
    ]));

    const openHistoryReview = vi.fn(async () => true);
    mockMockTestContext = {
      ...mockMockTestContext,
      openHistoryReview,
      testActive: false,
      testSubmitted: true,
      questions: [{ question_uid: "go:111", subject: "General Aptitude", subjectSlug: "ga" }],
      resultSummary: {
        attempted: 1,
        correct: 1,
        incorrect: 0,
        unanswered: 0,
        bonus: 0,
        score: 2,
        maxScore: 2,
        timeAnalysis: { totalSeconds: 10, averageSeconds: 10, slowQuestionCount: 0, slowThresholdSeconds: 180 },
        sectionSummary: {
          GA: { total: 1, attempted: 1, correct: 1, incorrect: 0, unanswered: 0, bonus: 0, score: 2, maxScore: 2 },
          CS: { total: 0, attempted: 0, correct: 0, incorrect: 0, unanswered: 0, bonus: 0, score: 0, maxScore: 0 },
        },
        perQuestionResult: {
          "go:111": { status: "correct", correct: true, answered: true, scoreDelta: 2, timeSpentSeconds: 10 },
        },
      },
    };

    const onStageChange = vi.fn();
    renderInMockRoute(
      <MockTestShell onExit={vi.fn()} initialStage="review" historyId="hist-exam-review-1" onStageChange={onStageChange} />,
      "/mock?stage=review&historyId=hist-exam-review-1"
    );

    await waitFor(() => {
      expect(openHistoryReview).toHaveBeenCalledWith(
        expect.objectContaining({ id: "hist-exam-review-1" })
      );
      expect(screen.getByTestId("mock-question-content")).toBeTruthy();
    });
    expect(onStageChange).toHaveBeenCalledWith("review", "hist-exam-review-1");
  });

  test("opening /mock?stage=review&historyId=... finishes loading even when openHistoryReview identity changes mid-flight", async () => {
    window.localStorage.setItem("gateqa_mock_history_v1", JSON.stringify([
      {
        id: "hist-exam-review-race",
        submittedAt: "2026-12-03T12:00:00.000Z",
        kindId: "custom",
        kindTitle: "Custom Builder",
        score: 2,
        maxScore: 2,
      },
    ]));

    let resolveReview;
    const firstOpenHistoryReview = vi.fn(() => new Promise((resolve) => {
      resolveReview = resolve;
    }));
    const secondOpenHistoryReview = vi.fn(async () => true);

    mockMockTestContext = {
      ...mockMockTestContext,
      openHistoryReview: firstOpenHistoryReview,
      testActive: false,
      testSubmitted: true,
      questions: [{ question_uid: "go:111", subject: "General Aptitude", subjectSlug: "ga" }],
      resultSummary: {
        attempted: 1,
        correct: 1,
        incorrect: 0,
        unanswered: 0,
        bonus: 0,
        score: 2,
        maxScore: 2,
        timeAnalysis: { totalSeconds: 10, averageSeconds: 10, slowQuestionCount: 0, slowThresholdSeconds: 180 },
        sectionSummary: {
          GA: { total: 1, attempted: 1, correct: 1, incorrect: 0, unanswered: 0, bonus: 0, score: 2, maxScore: 2 },
          CS: { total: 0, attempted: 0, correct: 0, incorrect: 0, unanswered: 0, bonus: 0, score: 0, maxScore: 0 },
        },
        perQuestionResult: {
          "go:111": { status: "correct", correct: true, answered: true, scoreDelta: 2, timeSpentSeconds: 10 },
        },
      },
    };

    const onStageChange = vi.fn();
    const { rerender } = render(
      <MemoryRouter initialEntries={["/mock?stage=review&historyId=hist-exam-review-race"]}>
        <MockTestShell onExit={vi.fn()} initialStage="review" historyId="hist-exam-review-race" onStageChange={onStageChange} />
      </MemoryRouter>
    );

    expect(screen.getByText("Loading saved mock review...")).toBeTruthy();
    expect(firstOpenHistoryReview).toHaveBeenCalledTimes(1);

    mockMockTestContext = {
      ...mockMockTestContext,
      openHistoryReview: secondOpenHistoryReview,
    };
    rerender(
      <MemoryRouter initialEntries={["/mock?stage=review&historyId=hist-exam-review-race"]}>
        <MockTestShell onExit={vi.fn()} initialStage="review" historyId="hist-exam-review-race" onStageChange={onStageChange} />
      </MemoryRouter>
    );

    resolveReview(true);

    await waitFor(() => {
      expect(screen.queryByText("Loading saved mock review...")).toBeNull();
      expect(screen.getByTestId("mock-question-content")).toBeTruthy();
    });
    expect(secondOpenHistoryReview).not.toHaveBeenCalled();
  });

  test("opening /mock?stage=review&historyId=... recovers under React StrictMode double-mount", async () => {
    window.localStorage.setItem("gateqa_mock_history_v1", JSON.stringify([
      {
        id: "hist-exam-review-strict",
        submittedAt: "2026-12-03T12:00:00.000Z",
        kindId: "custom",
        kindTitle: "Custom Builder",
        score: 2,
        maxScore: 2,
      },
    ]));

    const pendingResolvers = [];
    const openHistoryReview = vi.fn(() => new Promise((resolve) => {
      pendingResolvers.push(resolve);
    }));

    mockMockTestContext = {
      ...mockMockTestContext,
      openHistoryReview,
      testActive: false,
      testSubmitted: true,
      questions: [{ question_uid: "go:111", subject: "General Aptitude", subjectSlug: "ga" }],
      resultSummary: {
        attempted: 1,
        correct: 1,
        incorrect: 0,
        unanswered: 0,
        bonus: 0,
        score: 2,
        maxScore: 2,
        timeAnalysis: { totalSeconds: 10, averageSeconds: 10, slowQuestionCount: 0, slowThresholdSeconds: 180 },
        sectionSummary: {
          GA: { total: 1, attempted: 1, correct: 1, incorrect: 0, unanswered: 0, bonus: 0, score: 2, maxScore: 2 },
          CS: { total: 0, attempted: 0, correct: 0, incorrect: 0, unanswered: 0, bonus: 0, score: 0, maxScore: 0 },
        },
        perQuestionResult: {
          "go:111": { status: "correct", correct: true, answered: true, scoreDelta: 2, timeSpentSeconds: 10 },
        },
      },
    };

    render(
      <React.StrictMode>
        <MemoryRouter initialEntries={["/mock?stage=review&historyId=hist-exam-review-strict"]}>
          <MockTestShell onExit={vi.fn()} initialStage="review" historyId="hist-exam-review-strict" onStageChange={vi.fn()} />
        </MemoryRouter>
      </React.StrictMode>
    );

    expect(screen.getByText("Loading saved mock review...")).toBeTruthy();

    pendingResolvers.forEach((resolve) => resolve(true));

    await waitFor(() => {
      expect(screen.queryByText("Loading saved mock review...")).toBeNull();
      expect(screen.getByTestId("mock-question-content")).toBeTruthy();
    });
  });

  test("multi-branch toggleTrack and Reset to All preserve enabled track selections and clear only target track", () => {
    window.localStorage.setItem("gateqa_selected_branches", JSON.stringify(["cse", "me"]));
    window.localStorage.setItem("gateqa_active_branch", "cse");
    window.localStorage.setItem("gateqa_branch_onboarding_completed", "true");

    const sampleOptions = [{ label: "A", html: "A" }, { label: "B", html: "B" }];
    const osQ = { question_uid: "cs:os1", subject: "Operating System", subjectSlug: "os", question: "<p>OS</p>", options: sampleOptions, exam: { year: 2024 } };
    const meQ = { question_uid: "pp:me:2024:q1", subject: "Thermodynamics", subjectSlug: "me-thermodynamics", question: "<p>ME</p>", options: sampleOptions, exam: { year: 2024 } };
    const gaQ = { question_uid: "ga:1", subject: "General Aptitude", subjectSlug: "ga", question: "<p>GA</p>", options: sampleOptions, exam: { year: 2024 } };

    mockMockTestContext.mockQuestionPool = [osQ, meQ, gaQ];
    mockMockTestContext.questionMetaByUid = {
      "cs:os1": { questionUid: "cs:os1", section: "CS", type: "MCQ", marks: 1, scorable: true },
      "pp:me:2024:q1": { questionUid: "pp:me:2024:q1", section: "CS", type: "MCQ", marks: 1, scorable: true },
      "ga:1": { questionUid: "ga:1", section: "GA", type: "MCQ", marks: 1, scorable: true },
    };
    mockFilterContext = {
      allQuestions: [osQ, meQ, gaQ],
      structuredTags: {
        minYear: 2010,
        maxYear: 2024,
        subjects: [
          { slug: "os", label: "Operating System" },
          { slug: "me-thermodynamics", label: "Thermodynamics" },
          { slug: "ga", label: "General Aptitude" },
        ],
        structuredSubtopics: {},
      },
    };

    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);
    fireEvent.click(screen.getByTestId("mock-portal-option-custom"));
    fireEvent.click(screen.getByTestId("mock-portal-continue"));

    const osCheckbox = screen.getByRole("checkbox", { name: /^operating system$/i });
    const thermoCheckbox = screen.getByRole("checkbox", { name: /^thermodynamics$/i });
    fireEvent.click(osCheckbox);
    fireEvent.click(thermoCheckbox);
    expect(osCheckbox.checked).toBe(true);
    expect(thermoCheckbox.checked).toBe(true);

    // "Reset to All" button inside GATE CSE track resets only CSE selections, keeping ME subject selected
    const resetButtons = screen.getAllByRole("button", { name: /reset to all/i });
    expect(resetButtons.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(resetButtons[0]);
    expect(screen.getByRole("checkbox", { name: /^operating system$/i }).checked).toBe(false);
    expect(screen.getByRole("checkbox", { name: /^thermodynamics$/i }).checked).toBe(true);

    // Re-select OS and disable ME track toggle -> purges only ME's Thermodynamics
    fireEvent.click(screen.getByRole("checkbox", { name: /^operating system$/i }));
    fireEvent.click(screen.getByTestId("mock-toggle-me"));
    expect(screen.getByRole("checkbox", { name: /^operating system$/i }).checked).toBe(true);

    // Re-enable ME track -> Thermodynamics was cleanly purged
    fireEvent.click(screen.getByTestId("mock-toggle-me"));
    expect(screen.getByRole("checkbox", { name: /^thermodynamics$/i }).checked).toBe(false);
  });

  test("scoped subject::subtopic isolation prevents cross-subject leakage and prunes on subject uncheck", () => {
    const sampleOptions = [{ label: "A", html: "A" }, { label: "B", html: "B" }];
    const q1 = {
      question_uid: "cs:os1",
      subject: "Operating System",
      subjectSlug: "os",
      question: "<p>OS Shared</p>",
      options: sampleOptions,
      tags: ["Custom Shared"],
      exam: { year: 2024 },
    };
    const q2 = {
      question_uid: "cs:cn1",
      subject: "Computer Networks",
      subjectSlug: "cn",
      question: "<p>CN Shared</p>",
      options: sampleOptions,
      tags: ["Custom Shared"],
      exam: { year: 2024 },
    };
    mockMockTestContext.mockQuestionPool = [q1, q2];
    mockMockTestContext.questionMetaByUid = {
      "cs:os1": { questionUid: "cs:os1", section: "CS", type: "MCQ", marks: 1, scorable: true },
      "cs:cn1": { questionUid: "cs:cn1", section: "CS", type: "MCQ", marks: 1, scorable: true },
    };
    mockFilterContext = {
      allQuestions: [q1, q2],
      structuredTags: {
        minYear: 2020,
        maxYear: 2024,
        subjects: [
          { slug: "os", label: "Operating System" },
          { slug: "cn", label: "Computer Networks" },
        ],
        structuredSubtopics: {
          os: [{ slug: "custom-shared", label: "Custom Shared" }],
          cn: [{ slug: "custom-shared", label: "Custom Shared" }],
        },
      },
    };

    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);
    fireEvent.click(screen.getByTestId("mock-portal-option-custom"));
    fireEvent.click(screen.getByTestId("mock-portal-continue"));

    // Expand Operating System topics -> expand all topic groups -> select Custom Shared under OS only
    fireEvent.click(screen.getByRole("button", { name: /show operating system topics/i }));
    fireEvent.click(screen.getAllByRole("button", { name: /expand all/i })[0]);
    const osSubCheckbox = screen.getByRole("checkbox", { name: /^custom shared$/i });
    fireEvent.click(osSubCheckbox);

    // Only 1 question matches (OS Custom Shared, NOT CN Custom Shared)
    expect(screen.getByTestId("preview-total").textContent).toBe("1");

    // Expanding CN shows its own Custom Shared subtopic UNCHECKED
    fireEvent.click(screen.getByRole("button", { name: /show computer networks topics/i }));
    const expandAllBtns = screen.getAllByRole("button", { name: /expand all/i });
    fireEvent.click(expandAllBtns[expandAllBtns.length - 1]);
    const sharedCheckboxes = screen.getAllByRole("checkbox", { name: /^custom shared$/i });
    expect(sharedCheckboxes).toHaveLength(2);
    // Alphabetical subject order puts Computer Networks first (unchecked) and Operating System second (checked)
    expect(sharedCheckboxes[0].checked).toBe(false);
    expect(sharedCheckboxes[1].checked).toBe(true);

    // Unchecking Operating System prunes os::custom-shared (accessible name includes "1 selected" badge before uncheck)
    fireEvent.click(screen.getByRole("checkbox", { name: /^operating system/i }));
    expect(screen.getByRole("checkbox", { name: /^operating system$/i }).checked).toBe(false);
    expect(screen.queryByText("1 selected")).toBeNull();
  });

  test("excludes legacy-other by default, exempts un-yeared APT questions from year filters, and triggers on-demand Aptitude load", async () => {
    const sampleOptions = [{ label: "A", html: "A" }, { label: "B", html: "B" }];
    const qGa = { question_uid: "ga:2024", subject: "General Aptitude", subjectSlug: "ga", question: "<p>GA</p>", options: sampleOptions, exam: { year: 2024 } };
    const qOld = { question_uid: "cs:2005", subject: "Algorithms", subjectSlug: "algorithms", question: "<p>Old</p>", options: sampleOptions, exam: { year: 2005 } };
    const qLegacy = { question_uid: "cs:leg", subject: "Legacy / Other", subjectSlug: "legacy-other", question: "<p>Legacy</p>", options: sampleOptions, exam: { year: 2024 } };
    const qAptNoYear = { question_uid: "APT-99", subject: "English", subjectSlug: "english", question: "<p>Vocab</p>", options: sampleOptions, exam: { year: null } };

    mockMockTestContext.mockQuestionPool = [qGa, qOld, qLegacy, qAptNoYear];
    mockMockTestContext.questionMetaByUid = {
      "ga:2024": { questionUid: "ga:2024", section: "GA", type: "MCQ", marks: 1, scorable: true },
      "cs:2005": { questionUid: "cs:2005", section: "CS", type: "MCQ", marks: 1, scorable: true },
      "cs:leg": { questionUid: "cs:leg", section: "CS", type: "MCQ", marks: 1, scorable: true },
      "APT-99": { questionUid: "APT-99", section: "GA", type: "MCQ", marks: 1, scorable: true },
    };
    mockFilterContext = {
      allQuestions: [qGa, qOld, qLegacy, qAptNoYear],
      structuredTags: {
        minYear: 2005,
        maxYear: 2024,
        subjects: [
          { slug: "ga", label: "General Aptitude", count: 1 },
          { slug: "english", label: "English", count: 0 },
          { slug: "algorithms", label: "Algorithms", count: 1 },
          { slug: "legacy-other", label: "Legacy / Other", count: 1 },
        ],
        structuredSubtopics: {},
      },
    };

    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);
    fireEvent.click(screen.getByTestId("mock-portal-option-custom"));
    fireEvent.click(screen.getByTestId("mock-portal-continue"));

    // Switch to Recent years (2015-2024): cs:2005 is excluded, legacy-other excluded by default, Special Aptitude disabled by default -> only ga:2024 (1)
    fireEvent.click(screen.getByTestId("mock-setup-year-scope-recent"));
    expect(screen.getByTestId("preview-total").textContent).toBe("1");

    // Opting in Special Aptitude toggle calls loadAptitudeQuestions and includes un-yeared APT-99 despite Recent years
    fireEvent.click(screen.getByTestId("mock-toggle-special-aptitude"));
    expect(mockMockTestContext.loadAptitudeQuestions).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("preview-total").textContent).toBe("2");

    // Explicitly checking Other / Optional (legacy-other) includes cs:leg
    const legacyCheckboxes = screen.getAllByRole("checkbox", { name: /^other \/ optional$/i });
    fireEvent.click(legacyCheckboxes[legacyCheckboxes.length - 1]);
    expect(screen.getByTestId("preview-total").textContent).toBe("3");
  });

  test("Incorrect Only solved filter restricts Custom Builder pool strictly to wrong attempts", () => {
    const sampleOptions = [{ label: "A", html: "A" }, { label: "B", html: "B" }];
    const qCorrect = { question_uid: "cs:ok", subject: "Algorithms", subjectSlug: "algorithms", question: "<p>OK</p>", options: sampleOptions, exam: { year: 2024 } };
    const qWrong = { question_uid: "cs:bad", subject: "Algorithms", subjectSlug: "algorithms", question: "<p>Wrong</p>", options: sampleOptions, exam: { year: 2024 } };
    const qNew = { question_uid: "cs:new", subject: "Algorithms", subjectSlug: "algorithms", question: "<p>New</p>", options: sampleOptions, exam: { year: 2024 } };
    window.localStorage.setItem("gateqa_progress_v1", JSON.stringify({
      "cs:ok": { attempts: 1, correct: true },
      "cs:bad": { attempts: 1, correct: false },
    }));

    mockMockTestContext.mockQuestionPool = [qCorrect, qWrong, qNew];
    mockMockTestContext.questionMetaByUid = {
      "cs:ok": { questionUid: "cs:ok", section: "CS", type: "MCQ", marks: 1, scorable: true },
      "cs:bad": { questionUid: "cs:bad", section: "CS", type: "MCQ", marks: 1, scorable: true },
      "cs:new": { questionUid: "cs:new", section: "CS", type: "MCQ", marks: 1, scorable: true },
    };
    mockFilterContext = {
      allQuestions: [qCorrect, qWrong, qNew],
      activeSolvedQuestionIds: ["cs:ok"],
      structuredTags: {
        minYear: 2020,
        maxYear: 2024,
        subjects: [{ slug: "algorithms", label: "Algorithms" }],
        structuredSubtopics: {},
      },
    };

    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);
    fireEvent.click(screen.getByTestId("mock-portal-option-custom"));
    fireEvent.click(screen.getByTestId("mock-portal-continue"));

    // Unsolved Only -> 2 (cs:bad + cs:new); Include Solved -> 3
    expect(screen.getByTestId("preview-total").textContent).toBe("2");
    fireEvent.click(screen.getByTestId("solved-filter-all"));
    expect(screen.getByTestId("preview-total").textContent).toBe("3");

    // Incorrect Only -> strictly 1 (cs:bad only, excluding both cs:ok and unattempted cs:new)
    fireEvent.click(screen.getByTestId("solved-filter-incorrect-only"));
    expect(screen.getByTestId("preview-total").textContent).toBe("1");
  });

  test("validates manual duration bounds (1-180 min) and clamps empty numeric fields on blur", () => {
    const validGa = {
      question_uid: "go:111",
      subject: "General Aptitude",
      subjectSlug: "ga",
      question: "<p>Valid GA</p>",
      options: [{ label: "A", html: "A" }, { label: "B", html: "B" }],
      exam: { year: 2024 },
    };
    mockMockTestContext.mockQuestionPool = [validGa];
    mockFilterContext.allQuestions = [validGa];

    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);
    fireEvent.click(screen.getByTestId("mock-portal-option-custom"));
    fireEvent.click(screen.getByTestId("mock-portal-continue"));

    const countInput = screen.getByDisplayValue("25");
    fireEvent.change(countInput, { target: { value: "1" } });

    fireEvent.click(screen.getByTestId("duration-mode-manual"));

    const durationInput = screen.getByTestId("mock-setup-custom-duration");
    fireEvent.change(durationInput, { target: { value: "200" } });
    expect(screen.getByTestId("custom-duration-warning")).toBeTruthy();
    expect(screen.getByText(/Please set duration to at most 180 minutes/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /start mock/i }).disabled).toBe(true);

    fireEvent.blur(durationInput);
    expect(durationInput.value).toBe("180");
    expect(screen.getByRole("button", { name: /start mock/i }).disabled).toBe(false);
  });

  test("launches catalog paper with orderedUids even when a GA item is missing from runtime pool and marks missing shard hydration as unavailable bonus", async () => {
    const validCs = {
      question_uid: "cs:2023-q1",
      title: "GATE CSE 2023 | Question: 1",
      subject: "Operating System",
      subjectSlug: "os",
      question: "<p>Valid CS question</p>",
      options: [{ label: "A", html: "A" }, { label: "B", html: "B" }],
      answerMeta: { type: "MCQ", answer: "A" },
      yearSetKey: "2023-s0",
      exam: { year: 2023, yearSetKey: "2023-s0" },
    };

    mockMockTestContext.mockQuestionPool = [validCs];
    mockFilterContext.allQuestions = [validCs];
    mockMockTestContext.questionMetaByUid = {
      "ga:missing-from-pool": {
        questionUid: "ga:missing-from-pool",
        section: "GA",
        type: "MCQ",
        marks: 1,
        negativeMarks: 0.3333333333,
        yearSetKey: "2023-s0",
        detailShardKey: "2023-s0",
        orderIndex: 1,
        scorable: false,
        paperBonus: true,
        bonusReason: "mock_data_issue",
        paperReady: true,
      },
      "cs:2023-q1": {
        questionUid: "cs:2023-q1",
        section: "CS",
        type: "MCQ",
        marks: 2,
        negativeMarks: 0.6666666667,
        yearSetKey: "2023-s0",
        detailShardKey: "2023-s0",
        orderIndex: 1,
        scorable: true,
        paperReady: true,
      },
    };
    mockMockTestContext.paperCatalog = [
      {
        yearSetKey: "2023-s0",
        year: 2023,
        set: null,
        label: "2023",
        paperReady: true,
        gaCount: 1,
        csCount: 1,
        requiredQuestionCount: 2,
        requiredGaCount: 1,
        requiredCsCount: 1,
        mockBonusCount: 1,
        bonusCount: 1,
        orderedUids: ["ga:missing-from-pool", "cs:2023-q1"],
        statusReason: "Paper ready with 1 bonus-awarded question (unresolved question/answer metadata).",
        blockedQuestions: [{ questionUid: "ga:missing-from-pool", section: "GA", orderIndex: 1, bonusReason: "mock_data_issue" }],
      },
    ];

    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);
    fireEvent.click(screen.getByTestId("mock-portal-option-paper_mode"));
    fireEvent.click(screen.getByTestId("mock-portal-continue"));

    expect(screen.getByTestId("mock-paper-bonus-notice")).toBeTruthy();
    expect(screen.getByText(/Bonus-awarded: GA Q1/i)).toBeTruthy();
    const startButton = screen.getByRole("button", { name: /start mock/i });
    expect(startButton.disabled).toBe(false);

    fireEvent.click(startButton);

    await waitFor(() => {
      expect(mockMockTestContext.startTest).toHaveBeenCalledTimes(1);
    });

    const startConfig = mockMockTestContext.startTest.mock.calls[0][0];
    expect(startConfig.gaQuestions).toHaveLength(1);
    expect(startConfig.gaQuestions[0]).toMatchObject({
      question_uid: "ga:missing-from-pool",
      autoAwarded: true,
      unavailable: true,
      bonusReason: "unavailable",
    });
    expect(startConfig.csQuestions).toHaveLength(1);
    expect(startConfig.csQuestions[0].question_uid).toBe("cs:2023-q1");
    expect(startConfig.meta.runtimeBonusByUid["ga:missing-from-pool"]).toMatchObject({
      autoAwarded: true,
      bonusReason: "unavailable",
      marks: 1,
    });
  });

  test("skips Portal and initializes Custom Builder from ?stage=setup&mode=custom&subjects=os with GA excluded", async () => {
    const sampleOptions = [{ label: "A", html: "A" }, { label: "B", html: "B" }];
    const qOs = { question_uid: "cs:os-1", subject: "Operating System", subjectSlug: "os", question: "<p>OS</p>", options: sampleOptions, exam: { year: 2024 } };
    const qGa = { question_uid: "ga:2024-1", subject: "General Aptitude", subjectSlug: "ga", question: "<p>GA</p>", options: sampleOptions, exam: { year: 2024 } };

    mockMockTestContext.mockQuestionPool = [qOs, qGa];
    mockMockTestContext.questionMetaByUid = {
      "cs:os-1": { questionUid: "cs:os-1", section: "CS", type: "MCQ", marks: 1, scorable: true },
      "ga:2024-1": { questionUid: "ga:2024-1", section: "GA", type: "MCQ", marks: 1, scorable: true },
    };
    mockFilterContext = {
      allQuestions: [qOs, qGa],
      structuredTags: {
        minYear: 2020,
        maxYear: 2024,
        subjects: [
          { slug: "os", label: "Operating System", count: 1 },
          { slug: "ga", label: "General Aptitude", count: 1 },
        ],
        structuredSubtopics: {},
      },
    };

    render(
      <MemoryRouter initialEntries={["/mock?stage=setup&mode=custom&subjects=os"]}>
        <MockTestShell onExit={vi.fn()} initialStage="setup" />
      </MemoryRouter>
    );

    // Skips Portal and lands directly in Custom Builder setup
    expect(screen.queryByTestId("mock-portal-continue")).toBeNull();
    expect(await screen.findByTestId("preview-total")).toBeTruthy();
    // Only OS question is included; GA is excluded by default for subjectwise preset
    expect(screen.getByTestId("preview-total").textContent).toBe("1");
    expect(screen.getByRole("checkbox", { name: /^operating system$/i }).checked).toBe(true);
  });

  test("enables Special Aptitude and triggers loadAptitudeQuestions when preset subjects include quant", async () => {
    const sampleOptions = [{ label: "A", html: "A" }, { label: "B", html: "B" }];
    const qQuant = { question_uid: "APT-QNT-1", subject: "Quant", subjectSlug: "quant", question: "<p>Quant</p>", options: sampleOptions, exam: { year: null } };
    const qOs = { question_uid: "cs:os-2", subject: "Operating System", subjectSlug: "os", question: "<p>OS</p>", options: sampleOptions, exam: { year: 2024 } };

    mockMockTestContext.mockQuestionPool = [qQuant, qOs];
    mockMockTestContext.questionMetaByUid = {
      "APT-QNT-1": { questionUid: "APT-QNT-1", section: "GA", type: "MCQ", marks: 1, scorable: true },
      "cs:os-2": { questionUid: "cs:os-2", section: "CS", type: "MCQ", marks: 1, scorable: true },
    };
    mockFilterContext = {
      allQuestions: [qQuant, qOs],
      structuredTags: {
        minYear: 2020,
        maxYear: 2024,
        subjects: [
          { slug: "quant", label: "Quant", count: 1 },
          { slug: "os", label: "Operating System", count: 1 },
        ],
        structuredSubtopics: {},
      },
    };

    render(
      <MemoryRouter initialEntries={["/mock?stage=setup&mode=custom&subjects=quant"]}>
        <MockTestShell onExit={vi.fn()} initialStage="setup" />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(mockMockTestContext.loadAptitudeQuestions).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByTestId("preview-total").textContent).toBe("1");
  });

  test("passes optional trimmed Custom Builder test name into startTest meta and omits when blank", async () => {
    const validGa = {
      question_uid: "go:222",
      subject: "General Aptitude",
      subjectSlug: "ga",
      question: "<p>Valid GA</p>",
      options: [{ label: "A", html: "A" }, { label: "B", html: "B" }],
      exam: { year: 2024 },
    };
    mockMockTestContext.mockQuestionPool = [validGa];
    mockMockTestContext.questionMetaByUid = {
      "go:222": { questionUid: "go:222", section: "GA", type: "MCQ", marks: 1, scorable: true },
    };
    mockFilterContext = {
      allQuestions: [validGa],
      structuredTags: {
        minYear: 2020,
        maxYear: 2024,
        subjects: [{ slug: "ga", label: "General Aptitude", count: 1 }],
        structuredSubtopics: {},
      },
    };
    mockMockTestContext.startTest.mockReturnValue(false);

    renderInMockRoute(<MockTestShell onExit={vi.fn()} />);
    fireEvent.click(screen.getByTestId("mock-portal-option-custom"));
    fireEvent.click(screen.getByTestId("mock-portal-continue"));

    fireEvent.change(screen.getByDisplayValue("25"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: /^Start Mock$/i }));
    await waitFor(() => expect(mockMockTestContext.startTest).toHaveBeenCalledTimes(1));
    expect(mockMockTestContext.startTest.mock.calls[0][0].meta.customTitle).toBeUndefined();

    const nameInput = screen.getByTestId("mock-setup-custom-title");
    fireEvent.change(nameInput, { target: { value: "  DBMS Revision #1  " } });
    fireEvent.click(screen.getByRole("button", { name: /^Start Mock$/i }));

    await waitFor(() => expect(mockMockTestContext.startTest).toHaveBeenCalledTimes(2));
    const startedMeta = mockMockTestContext.startTest.mock.calls[1][0].meta;
    expect(startedMeta.customTitle).toBe("DBMS Revision #1");
    expect(startedMeta.customTitleUpdatedAt).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^Reset$/i }));
    expect(screen.getByTestId("mock-setup-custom-title").value).toBe("");
  });
});

