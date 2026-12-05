/**
 * @vitest-environment jsdom
 */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  ensureQuestionDetail: vi.fn(),
  ensureDaQuestionDetail: vi.fn(),
  gaOverlayInit: vi.fn(async () => []),
  gaOverlayGetByUid: vi.fn(() => null),
  gaOverlayEnsureDetail: vi.fn(),
  writeLastSession: vi.fn(),
  startRandomSession: vi.fn(),
  startOrderedSession: vi.fn(),
  startReviewSession: vi.fn(),
  setCurrentQuestionUid: vi.fn(),
  dismissExhaustionBanner: vi.fn(),
  goToNextQuestion: vi.fn(),
  goToPreviousQuestion: vi.fn(),
  getNavigationState: vi.fn(),
}));

let filterState;
let filterActions;
let sessionState;

vi.mock("../components/Layout/PageShell", () => ({
  default: ({ children, showHeader, showFooter, showMobileBottomNav, fluid }) => (
    <div
      data-testid="page-shell"
      data-show-header={String(showHeader)}
      data-show-footer={String(showFooter)}
      data-show-mobile-bottom-nav={String(showMobileBottomNav)}
      data-fluid={String(fluid)}
    >
      {children}
    </div>
  ),
}));

vi.mock("../components/Question/Question", () => ({
  default: ({ question, onNextQuestion, onPreviousQuestion, canGoNext, canGoPrevious }) => (
    <div>
      <div>Question view: {question.title}</div>
      <button type="button" onClick={onPreviousQuestion} disabled={!canGoPrevious}>
        Previous in session
      </button>
      <button type="button" onClick={onNextQuestion} disabled={!canGoNext}>
        Next in session
      </button>
    </div>
  ),
}));

vi.mock("../components/Loaders/LoadingState", () => ({
  default: ({ label }) => <div>{label}</div>,
}));

vi.mock("../components/Calculator/CalculatorWidget", () => ({
  default: () => <div>Calculator widget</div>,
}));

vi.mock("../components/Calculator/CalculatorButton", () => ({
  default: React.forwardRef(function MockCalculatorButton(props, ref) {
    return (
      <button ref={ref} type="button" onClick={props.onClick}>
        Calculator
      </button>
    );
  }),
}));

vi.mock("../components/Math/MathRuntime", () => ({
  MathRuntimeProvider: ({ children }) => <>{children}</>,
}));

vi.mock("../contexts/FilterContext", () => ({
  useFilterState: () => filterState,
  useFilterActions: () => filterActions,
}));

vi.mock("../contexts/SessionContext", () => ({
  useSession: () => sessionState,
}));

vi.mock("../services/QuestionService", () => ({
  QuestionService: {
    ensureQuestionDetail: mocks.ensureQuestionDetail,
    getSubjectLabelBySlug: vi.fn((slug) => {
      if (slug === "algorithms") return "Algorithms";
      if (slug === "operating-systems") return "Operating Systems";
      return "Unknown";
    }),
  },
}));

vi.mock("../services/AptitudeQuestionService", () => ({
  AptitudeQuestionService: {
    ensureQuestionDetail: mocks.ensureQuestionDetail,
  },
}));

vi.mock("../services/DaQuestionService", () => ({
  DaQuestionService: {
    ensureQuestionDetail: mocks.ensureDaQuestionDetail,
    getAnswerForQuestion: vi.fn((question) => ({
      type: question?.type || "MCQ",
      answer: "A",
    })),
  },
}));

vi.mock("../services/GaOverlayService", () => ({
  GaOverlayService: {
    init: mocks.gaOverlayInit,
    getQuestionByUid: mocks.gaOverlayGetByUid,
    ensureQuestionDetail: mocks.gaOverlayEnsureDetail,
  },
}));

vi.mock("../utils/lastSession", () => ({
  writeLastSession: mocks.writeLastSession,
}));

import SolvePage from "./SolvePage";

const LocationProbe = () => {
  const location = useLocation();
  return (
    <div data-testid="location-probe">
      {location.pathname}
      {location.search}
    </div>
  );
};

const buildQuestion = (question_uid, overrides = {}) => ({
  question_uid,
  title: `Question ${question_uid}`,
  question: "<p>Question body</p>",
  yearSetLabel: "2025 Set 1",
  subjectSlug: "algorithms",
  type: "mcq",
  exam: { label: "2025 Set 1", yearSetKey: "2025-s1", year: 2025 },
  ...overrides,
});

const renderSolvePage = ({
  route = "/practice/question/go%3A1?subjects=algorithms&page=2",
  locationState = undefined,
  loading = false,
  error = "",
  filteredQuestions = [buildQuestion("go:1"), buildQuestion("go:2")],
  indexedQuestion = buildQuestion("go:1"),
  getQuestionById: customGetQuestionById,
  sessionOverrides = {},
  loadQuestions = vi.fn(),
} = {}) => {
  filterState = {
    filteredQuestions,
    isInitialized: true,
  };

  filterActions = {
    getQuestionById: customGetQuestionById || vi.fn((uid) => {
      if (!indexedQuestion) return null;
      return uid === indexedQuestion.question_uid ? indexedQuestion : null;
    }),
    isQuestionSolved: vi.fn(() => false),
    isQuestionBookmarked: vi.fn(() => false),
  };

  sessionState = {
    sessionMode: "ordered",
    sessionQueue: filteredQuestions.map((question) => question.question_uid),
    showExhaustionBanner: false,
    dismissExhaustionBanner: mocks.dismissExhaustionBanner,
    startRandomSession: mocks.startRandomSession,
    startOrderedSession: mocks.startOrderedSession,
    startReviewSession: mocks.startReviewSession,
    setCurrentQuestionUid: mocks.setCurrentQuestionUid,
    getNavigationState: mocks.getNavigationState,
    goToNextQuestion: mocks.goToNextQuestion,
    goToPreviousQuestion: mocks.goToPreviousQuestion,
    ...sessionOverrides,
  };

  const initialEntry = locationState
    ? {
        pathname: route.split("?")[0],
        search: route.includes("?") ? `?${route.split("?")[1]}` : "",
        state: locationState,
      }
    : route;

  return {
    loadQuestions,
    ...render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <LocationProbe />
        <Routes>
          <Route
            path="/practice/question/:questionUid"
            element={(
              <SolvePage
                loading={loading}
                error={error}
                loadQuestions={loadQuestions}
                hasResumeRoute={false}
                onResumePractice={vi.fn()}
              />
            )}
          />
          <Route path="/practice" element={<div>Explore route placeholder</div>} />
        </Routes>
      </MemoryRouter>
    ),
  };
};

describe("SolvePage", () => {
  beforeEach(() => {
    mocks.ensureQuestionDetail.mockReset();
    mocks.ensureDaQuestionDetail.mockReset();
    mocks.writeLastSession.mockReset();
    mocks.startRandomSession.mockReset();
    mocks.startOrderedSession.mockReset();
    mocks.startReviewSession.mockReset();
    mocks.setCurrentQuestionUid.mockReset();
    mocks.dismissExhaustionBanner.mockReset();
    mocks.goToNextQuestion.mockReset();
    mocks.goToPreviousQuestion.mockReset();
    mocks.getNavigationState.mockReset();
    mocks.getNavigationState.mockReturnValue({
      mode: "ordered",
      index: 0,
      total: 2,
      canGoPrevious: false,
      canGoNext: true,
    });
    window.scrollTo = vi.fn();
  });

  test("shows the loading state before solve data is initialized", async () => {
    filterState = {
      filteredQuestions: [],
      isInitialized: false,
    };
    filterActions = {
      getQuestionById: vi.fn(() => null),
      isQuestionSolved: vi.fn(() => false),
      isQuestionBookmarked: vi.fn(() => false),
    };
    sessionState = {
      sessionMode: "",
      sessionQueue: [],
      showExhaustionBanner: false,
      dismissExhaustionBanner: mocks.dismissExhaustionBanner,
      startOrderedSession: mocks.startOrderedSession,
      setCurrentQuestionUid: mocks.setCurrentQuestionUid,
      getNavigationState: mocks.getNavigationState,
      goToNextQuestion: mocks.goToNextQuestion,
      goToPreviousQuestion: mocks.goToPreviousQuestion,
    };

    render(
      <MemoryRouter initialEntries={["/practice/question/go%3A1"]}>
        <Routes>
          <Route
            path="/practice/question/:questionUid"
            element={(
              <SolvePage
                loading
                error=""
                loadQuestions={vi.fn()}
                hasResumeRoute={false}
                onResumePractice={vi.fn()}
              />
            )}
          />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("Loading Solve page...")).toBeTruthy();
  });

  test("shows a not-found message when the question uid is missing from the index", async () => {
    renderSolvePage({ indexedQuestion: null, filteredQuestions: [] });

    expect(await screen.findByText("Question not found.")).toBeTruthy();
  });

  test("renders the resolved indexed question without requesting detail again", async () => {
    renderSolvePage();

    expect(await screen.findByText("Question view: Question go:1")).toBeTruthy();
    expect(mocks.ensureQuestionDetail).not.toHaveBeenCalled();
  });

  test("uses answer metadata for the question type chip when raw type is unknown", async () => {
    renderSolvePage({
      indexedQuestion: buildQuestion("go:1", {
        type: "unknown",
        answer_meta: { type: "MSQ", answer: ["A", "C"] },
      }),
    });

    expect(await screen.findByText("Question view: Question go:1")).toBeTruthy();
    expect(screen.getByText("MSQ")).toBeTruthy();
    expect(screen.queryByText("UNKNOWN")).toBeNull();
  });

  test("hides the question type chip when the type cannot be resolved", async () => {
    renderSolvePage({
      indexedQuestion: buildQuestion("go:1", {
        type: "unknown",
        answer_meta: undefined,
      }),
    });

    expect(await screen.findByText("Question view: Question go:1")).toBeTruthy();
    expect(screen.queryByText("UNKNOWN")).toBeNull();
  });

  test("hydrates question detail when the indexed question is missing HTML", async () => {
    mocks.ensureQuestionDetail.mockResolvedValueOnce(buildQuestion("go:1", {
      title: "Hydrated detail",
      question: "<p>Loaded detail</p>",
    }));

    renderSolvePage({
      indexedQuestion: buildQuestion("go:1", {
        title: "Stub row",
        question: "",
      }),
    });

    expect(await screen.findByText("Question view: Hydrated detail")).toBeTruthy();
    expect(mocks.ensureQuestionDetail).toHaveBeenCalledTimes(1);
  });

  test("hydrates DA detail through DaQuestionService", async () => {
    mocks.ensureDaQuestionDetail.mockResolvedValueOnce(buildQuestion("da:2026:set1:main:q1", {
      title: "Hydrated DA detail",
      question: "<p>Loaded DA detail</p>",
      tags: ["gateda-2026", "general-aptitude", "mcq"],
    }));

    renderSolvePage({
      route: "/practice/question/da%3A2026%3Aset1%3Amain%3Aq1",
      filteredQuestions: [buildQuestion("da:2026:set1:main:q1", { question: "", tags: ["gateda-2026"] })],
      indexedQuestion: buildQuestion("da:2026:set1:main:q1", { question: "", tags: ["gateda-2026"] }),
    });

    expect(await screen.findByText("Question view: Hydrated DA detail")).toBeTruthy();
    expect(mocks.ensureDaQuestionDetail).toHaveBeenCalledTimes(1);
    expect(mocks.ensureQuestionDetail).not.toHaveBeenCalled();
  });

  test("keeps a CSE question on the CSE loader and hides the DA badge despite a stale DA tag", async () => {
    const cseQuestion = buildQuestion("go:523089", {
      title: "GATE CSE 2026 | Set 1 | GA | Question: 1",
      question: "",
      tags: ["gatecse-2026-set1", "gateda-2026"],
      exam: { paper: "CSE", year: 2026, set: 1, yearSetKey: "2026-s1" },
    });
    mocks.ensureQuestionDetail.mockResolvedValueOnce({
      ...cseQuestion,
      question: "<p>Loaded CSE detail</p>",
    });

    renderSolvePage({
      route: "/practice/question/go%3A523089",
      filteredQuestions: [cseQuestion],
      indexedQuestion: cseQuestion,
    });

    expect(await screen.findByText(/Question view: GATE CSE 2026/)).toBeTruthy();
    expect(mocks.ensureQuestionDetail).toHaveBeenCalledTimes(1);
    expect(mocks.ensureDaQuestionDetail).not.toHaveBeenCalled();
    expect(screen.queryByText("GATE DA")).toBeNull();
  });

  test("shows a retry state when detail hydration fails and retries successfully", async () => {
    mocks.ensureQuestionDetail
      .mockRejectedValueOnce(new Error("Unable to load question detail."))
      .mockResolvedValueOnce(buildQuestion("go:1", {
        title: "Recovered detail",
        question: "<p>Recovered</p>",
      }));

    renderSolvePage({
      indexedQuestion: buildQuestion("go:1", {
        title: "Stub row",
        question: "",
      }),
    });

    expect(await screen.findByText("Unable to load question detail.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /retry question/i }));

    expect(await screen.findByText("Question view: Recovered detail")).toBeTruthy();
    expect(mocks.ensureQuestionDetail).toHaveBeenCalledTimes(2);
  });

  test("back to results preserves the current practice query string", async () => {
    renderSolvePage();

    fireEvent.click(await screen.findByRole("button", { name: /filter|back to results/i }));

    await waitFor(() => {
      expect(screen.getByTestId("location-probe").textContent).toBe("/practice?subjects=algorithms&page=2");
    });
  });

  test("next question navigation uses the session helper and preserves search params", async () => {
    mocks.goToNextQuestion.mockReturnValueOnce({ question_uid: "go:2" });
    mocks.getNavigationState.mockReturnValue({
      index: 0,
      total: 2,
      canGoPrevious: false,
      canGoNext: true,
    });

    renderSolvePage();

    fireEvent.click(await screen.findByRole("button", { name: /next in session/i }));

    await waitFor(() => {
      expect(screen.getByTestId("location-probe").textContent).toBe("/practice/question/go%3A2?subjects=algorithms&page=2");
    });
  });

  test("right arrow moves to the next question when session navigation allows it", async () => {
    mocks.goToNextQuestion.mockReturnValueOnce({ question_uid: "go:2" });
    mocks.getNavigationState.mockReturnValue({
      index: 0,
      total: 2,
      canGoPrevious: false,
      canGoNext: true,
    });

    renderSolvePage();

    await screen.findByText("Question view: Question go:1");
    fireEvent.keyDown(window, { key: "ArrowRight" });

    await waitFor(() => {
      expect(screen.getByTestId("location-probe").textContent).toBe("/practice/question/go%3A2?subjects=algorithms&page=2");
    });
  });

  test("previous question navigation uses the session helper and preserves search params", async () => {
    mocks.goToPreviousQuestion.mockReturnValueOnce({ question_uid: "go:0" });
    mocks.getNavigationState.mockReturnValue({
      index: 1,
      total: 2,
      canGoPrevious: true,
      canGoNext: false,
    });

    renderSolvePage({
      route: "/practice/question/go%3A1?subjects=algorithms",
      sessionOverrides: {
        getNavigationState: mocks.getNavigationState,
      },
    });

    fireEvent.click(await screen.findByRole("button", { name: /previous in session/i }));

    await waitFor(() => {
      expect(screen.getByTestId("location-probe").textContent).toBe("/practice/question/go%3A0?subjects=algorithms");
    });
  });

  test("left arrow moves to the previous question when session navigation allows it", async () => {
    mocks.goToPreviousQuestion.mockReturnValueOnce({ question_uid: "go:0" });
    mocks.getNavigationState.mockReturnValue({
      index: 1,
      total: 2,
      canGoPrevious: true,
      canGoNext: false,
    });

    renderSolvePage({
      route: "/practice/question/go%3A1?subjects=algorithms",
      sessionOverrides: {
        getNavigationState: mocks.getNavigationState,
      },
    });

    await screen.findByText("Question view: Question go:1");
    fireEvent.keyDown(window, { key: "ArrowLeft" });

    await waitFor(() => {
      expect(screen.getByTestId("location-probe").textContent).toBe("/practice/question/go%3A0?subjects=algorithms");
    });
  });

  test("dismisses the random-session exhaustion banner", async () => {
    renderSolvePage({
      sessionOverrides: {
        showExhaustionBanner: true,
      },
    });

    fireEvent.click(await screen.findByRole("button", { name: /dismiss/i }));

    expect(mocks.dismissExhaustionBanner).toHaveBeenCalledTimes(1);
  });

  test("displays CURRENT FILTERED QUEUE and Question X of Y when entering through filtered explore context", async () => {
    mocks.getNavigationState.mockReturnValue({
      mode: "ordered",
      index: 0,
      total: 58,
      canGoPrevious: false,
      canGoNext: true,
    });

    renderSolvePage({
      route: "/practice/question/go%3A1?subjects=algorithms",
    });

    expect(await screen.findByText("Current filtered queue")).toBeTruthy();
    expect(screen.getByText("Question 1 of 58")).toBeTruthy();
  });

  test("displays RANDOM SESSION and Question details when opening a direct question link without explore context", async () => {
    mocks.getNavigationState.mockReturnValue({
      mode: "random",
      index: 0,
      total: 1,
      canGoPrevious: false,
      canGoNext: false,
    });

    renderSolvePage({
      route: "/practice/question/go%3A1",
      sessionOverrides: {
        sessionMode: "random",
      },
    });

    expect(await screen.findByText("Random session")).toBeTruthy();
    expect(screen.getByText("Question details")).toBeTruthy();
  });

  test("initializes random session on explore route cold-load when shuffle is enabled", async () => {
    window.localStorage.setItem("gateqa_practice_shuffle_v1", "true");
    renderSolvePage({
      route: "/practice/question/go%3A1?subjects=algorithms",
      sessionOverrides: {
        sessionMode: null,
        sessionQueue: [],
        sourceQuestionUids: [],
      },
    });

    expect(mocks.startRandomSession).toHaveBeenCalledWith(
      [expect.objectContaining({ question_uid: "go:1" }), expect.objectContaining({ question_uid: "go:2" })],
      "go:1"
    );
  });

  test("initializes ordered session on explore route cold-load when shuffle is disabled", async () => {
    window.localStorage.setItem("gateqa_practice_shuffle_v1", "false");
    renderSolvePage({
      route: "/practice/question/go%3A1?subjects=algorithms",
      sessionOverrides: {
        sessionMode: null,
        sessionQueue: [],
        sourceQuestionUids: [],
      },
    });

    expect(mocks.startOrderedSession).toHaveBeenCalledWith(
      [expect.objectContaining({ question_uid: "go:1" }), expect.objectContaining({ question_uid: "go:2" })],
      "go:1"
    );
  });

  test("preserves active random session when arriving from Explore with matching pool", async () => {
    renderSolvePage({
      route: "/practice/question/go%3A1?subjects=algorithms",
      sessionOverrides: {
        sessionMode: "random",
        sessionQueue: ["go:2", "go:1"],
        sourceQuestionUids: ["go:1", "go:2"],
      },
    });

    expect(mocks.setCurrentQuestionUid).toHaveBeenCalledWith("go:1");
    expect(mocks.startOrderedSession).not.toHaveBeenCalled();
    expect(mocks.startRandomSession).not.toHaveBeenCalled();
  });

  test("renders PageShell with showHeader=false, showFooter=false, and fluid=true for distraction-free practice", () => {
    renderSolvePage();
    const pageShell = screen.getByTestId("page-shell");
    expect(pageShell.getAttribute("data-show-header")).toBe("false");
    expect(pageShell.getAttribute("data-show-footer")).toBe("false");
    expect(pageShell.getAttribute("data-show-mobile-bottom-nav")).toBe("false");
    expect(pageShell.getAttribute("data-fluid")).toBe("true");
  });

  test("renders Back to Home button and navigates to home", () => {
    renderSolvePage();
    const homeBtn = screen.getByRole("button", { name: /back to home/i });
    expect(homeBtn).toBeTruthy();
    fireEvent.click(homeBtn);
    expect(screen.getByTestId("location-probe").textContent).toBe("/");
  });

  test("renders theme toggle button in practice header and toggles theme", () => {
    window.localStorage.setItem("gate_qa_theme", "light");
    renderSolvePage();
    const themeToggle = screen.getByRole("switch", { name: /switch to dark mode/i });
    expect(themeToggle).toBeTruthy();
    fireEvent.click(themeToggle);
    expect(window.localStorage.getItem("gate_qa_theme")).toBe("dark");
  });

  test("displays Spaced Revision when session mode is review", async () => {
    mocks.getNavigationState.mockReturnValue({
      mode: "review",
      index: 1,
      total: 5,
      canGoPrevious: true,
      canGoNext: true,
    });

    renderSolvePage({
      route: "/practice/question/go%3A1",
      sessionOverrides: {
        sessionMode: "review",
        sessionQueue: ["go:0", "go:1", "go:2", "go:3", "go:4"],
      },
    });

    expect(await screen.findByText("Spaced Revision")).toBeTruthy();
    expect(screen.getByText("Question 2 of 5")).toBeTruthy();
  });

  test("back to results honors returnTo route provided in location state", async () => {
    renderSolvePage({
      route: "/practice/question/go%3A1",
      locationState: { returnTo: "/insights?tab=review" },
    });

    fireEvent.click(await screen.findByRole("button", { name: /filter|back to results/i }));

    await waitFor(() => {
      expect(screen.getByTestId("location-probe").textContent).toBe("/insights?tab=review");
    });
  });

  test.each([
    "//evil.example/phish",
    "https://evil.example/phish",
    "/\\evil.example",
    "javascript:alert(1)",
  ])("back to results ignores unsafe returnTo route %s", async (returnTo) => {
    renderSolvePage({
      route: "/practice/question/go%3A1",
      locationState: { returnTo },
    });

    fireEvent.click(await screen.findByRole("button", { name: /filter|back to results/i }));

    await waitFor(() => {
      expect(screen.getByTestId("location-probe").textContent).toBe("/practice");
    });
  });

  test("renders hierarchical hero chips with primary topic and accessible secondary learning path chips", async () => {
    const questionWithTaxonomy = buildQuestion("go:333214", {
      title: "GATE CSE 2020 | Question 17",
      subjectSlug: "engg-math",
      subjectLabel: "Engineering Mathematics",
      taxonomy: {
        primary: {
          subjectSlug: "engg-math",
          subjectLabel: "Engineering Mathematics",
          topicSlug: "probability-statistics",
          topicLabel: "Probability & Statistics",
          subtopicSlug: "probability",
          subtopicLabel: "Probability",
        },
        secondary: [
          {
            subjectSlug: "discrete-math",
            subjectLabel: "Discrete Mathematics",
            topicSlug: "set-theory-algebra",
            topicLabel: "Set Theory & Algebra",
            subtopicSlug: "relations",
            subtopicLabel: "Relations",
          },
        ],
        conceptTags: ["reflexive-relations"],
      },
    });

    mocks.ensureQuestionDetail.mockResolvedValueOnce(questionWithTaxonomy);

    renderSolvePage({
      route: "/practice/question/go%3A333214",
      indexedQuestion: questionWithTaxonomy,
      filteredQuestions: [questionWithTaxonomy],
    });

    expect(await screen.findByRole("link", { name: "Engineering Mathematics" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Probability" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /additional learning path: discrete mathematics: relations/i })).toBeTruthy();
  });

  test("resolves standalone GA deep link lazily via GaOverlayService with multi-paper provenance chip and zero global toggle persistence", async () => {
    window.localStorage.clear();
    mocks.gaOverlayInit.mockClear();
    mocks.gaOverlayGetByUid.mockClear();
    mocks.gaOverlayEnsureDetail.mockClear();
    const standaloneGa = buildQuestion("ec:2024:ga:q1", {
      title: "GATE EC 2024 | GA Question: 1",
      subjectSlug: "ga",
      subjectLabel: "General Aptitude",
      yearSetLabel: "EC 2024 Set 1",
      source_papers: [
        { track: "ec", label: "EC 2024 Set 1 · GA Q1" },
        { track: "ee", label: "EE 2024 Set 1 · GA Q1" },
      ],
    });
    mocks.gaOverlayInit.mockResolvedValueOnce([standaloneGa]);
    mocks.gaOverlayGetByUid.mockReturnValueOnce(standaloneGa);
    mocks.gaOverlayEnsureDetail.mockResolvedValueOnce(standaloneGa);

    renderSolvePage({
      route: "/practice/question/ec%3A2024%3Aga%3Aq1",
      indexedQuestion: null,
      filteredQuestions: [],
      sessionOverrides: { sessionMode: null, sessionQueue: [], sourceQuestionUids: [] },
    });

    expect(await screen.findByText("Question view: GATE EC 2024 | GA Question: 1")).toBeTruthy();
    expect(mocks.gaOverlayInit).toHaveBeenCalledTimes(1);
    expect(mocks.gaOverlayEnsureDetail).toHaveBeenCalledWith("ec:2024:ga:q1");
    expect(mocks.ensureQuestionDetail).not.toHaveBeenCalled();
    expect(screen.getByTestId("ga-provenance-chip").textContent).toContain("Also asked in: EE 2024 Set 1 · GA Q1");
    expect(window.localStorage.getItem("gateqa_all_gate_ga_enabled")).toBeNull();
  });

  test("hides redundant Also asked in provenance chip when alias papers mirror the same branch exam", async () => {
    const mirrorGa = buildQuestion("ec:2022:ga:q9", {
      title: "GATE EC 2022 | Set 1 | GA | Question: 9",
      track: "ec",
      source_track: "ec",
      year: 2022,
      set: 1,
      number: 9,
      subjectSlug: "ga",
      subjectLabel: "General Aptitude",
      yearSetLabel: "2022 Set 1",
      yearSetIdentity: "ec:2022:set-1",
      subtopics: [{ slug: "analytical-aptitude", label: "Analytical Aptitude" }],
      taxonomy: {
        primary: {
          subjectSlug: "ga",
          subjectLabel: "General Aptitude",
          subtopicSlug: "analytical-aptitude",
          subtopicLabel: "Analytical Aptitude",
        },
        secondary: [],
      },
      source_papers: [
        { track: "ec", year: 2022, set: 1, number: 9, yearSetIdentity: "ec:2022:set-1", uid: "ec:2022:ga:q9", label: "EC 2022 · GA Q9" },
        { track: "cse", year: 2022, set: null, number: 9, yearSetIdentity: "cse:2022:additional", uid: "go:411686", label: "ECE 2022 · GA Q9" },
      ],
    });

    renderSolvePage({
      route: "/practice/question/ec%3A2022%3Aga%3Aq9",
      indexedQuestion: mirrorGa,
      filteredQuestions: [mirrorGa],
    });

    expect(await screen.findByText("Question view: GATE EC 2022 | Set 1 | GA | Question: 9")).toBeTruthy();
    expect(screen.queryByTestId("ga-provenance-chip")).toBeNull();
  });

  test("consumes pending mock missed review queue and starts review session without falling back to random/ordered", async () => {
    window.sessionStorage.setItem(
      "gateqa_mock_missed_review_v1",
      JSON.stringify({
        uids: ["go:1", "go:2"],
        initialUid: "go:1",
        createdAt: Date.now(),
      })
    );

    renderSolvePage({
      route: "/practice/question/go%3A1",
      indexedQuestion: buildQuestion("go:1"),
      filteredQuestions: [buildQuestion("go:1"), buildQuestion("go:2")],
      sessionOverrides: { sessionMode: null, sessionQueue: [], sourceQuestionUids: [] },
    });

    await waitFor(() => {
      expect(mocks.startReviewSession).toHaveBeenCalledTimes(1);
    });
    expect(mocks.startReviewSession.mock.calls[0][1]).toBe("go:1");
    expect(mocks.startReviewSession.mock.calls[0][0].map((q) => q.question_uid)).toEqual(["go:1", "go:2"]);
    expect(mocks.startOrderedSession).not.toHaveBeenCalled();
    expect(mocks.startRandomSession).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem("gateqa_mock_missed_review_v1")).toBeNull();
  });

  test("keeps APT missed review question on SolvePage even when global aptitude toggle is off", async () => {
    const aptQ = buildQuestion("APT-ENG-0001", { title: "English Missed Q" });
    window.sessionStorage.setItem(
      "gateqa_mock_missed_review_v1",
      JSON.stringify({
        uids: ["APT-ENG-0001"],
        initialUid: "APT-ENG-0001",
        createdAt: Date.now(),
      })
    );
    mocks.ensureQuestionDetail.mockResolvedValueOnce(aptQ);

    renderSolvePage({
      route: "/practice/question/APT-ENG-0001",
      indexedQuestion: null,
      filteredQuestions: [],
      sessionOverrides: { sessionMode: null, sessionQueue: [], sourceQuestionUids: [] },
    });

    expect(await screen.findByText("Question view: English Missed Q")).toBeTruthy();
    expect(screen.getByTestId("location-probe").textContent).toBe("/practice/question/APT-ENG-0001");
  });

  test("resolves alias GA overlay UIDs to canonical question_uid when starting and syncing sessions", async () => {
    window.localStorage.setItem("gateqa_practice_shuffle_v1", "true");
    const canonicalGa = buildQuestion("me:2021:ga:q8-s2", {
      title: "GATE ME 2021 | Set 2 | GA | Question: 8",
      subjectSlug: "ga",
      subjectLabel: "General Aptitude",
      alias_uids: ["go:359494", "me:2021:ga:q8-s2"],
      _isGaOverlay: true,
    });
    const otherGa = buildQuestion("go:61", { subjectSlug: "ga", _isGaOverlay: true });

    const { rerender } = renderSolvePage({
      route: "/practice/question/go%3A359494",
      indexedQuestion: canonicalGa,
      filteredQuestions: [canonicalGa, otherGa],
      getQuestionById: vi.fn((uid) => (uid === "go:359494" || uid === "me:2021:ga:q8-s2" ? canonicalGa : null)),
      sessionOverrides: {
        sessionMode: null,
        sessionQueue: [],
        sourceQuestionUids: [],
      },
    });

    await waitFor(() => {
      expect(mocks.startRandomSession).toHaveBeenCalledTimes(1);
    });
    expect(mocks.startRandomSession).toHaveBeenCalledWith(
      [canonicalGa, otherGa],
      "me:2021:ga:q8-s2"
    );

    // Once the session queue contains canonical UID "me:2021:ga:q8-s2",
    // SolvePage must recognize it as already in session instead of restarting.
    mocks.startRandomSession.mockClear();
    sessionState = {
      ...sessionState,
      sessionMode: "random",
      sessionQueue: ["me:2021:ga:q8-s2", "go:61"],
      sourceQuestionUids: ["me:2021:ga:q8-s2", "go:61"],
    };
    rerender(
      <MemoryRouter initialEntries={["/practice/question/go%3A359494"]}>
        <LocationProbe />
        <Routes>
          <Route
            path="/practice/question/:questionUid"
            element={(
              <SolvePage
                loading={false}
                error=""
                loadQuestions={vi.fn()}
                hasResumeRoute={false}
                onResumePractice={vi.fn()}
              />
            )}
          />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(mocks.setCurrentQuestionUid).toHaveBeenCalledWith("me:2021:ga:q8-s2");
    });
    expect(mocks.startRandomSession).not.toHaveBeenCalled();
  });

  test("falls back to [indexedQuestion] when standalone GA question is excluded from active filtered pool", async () => {
    window.localStorage.setItem("gateqa_practice_shuffle_v1", "true");
    const standaloneGa = buildQuestion("me:2021:ga:q8-s2", {
      title: "GATE ME 2021 | Set 2 | GA | Question: 8",
      subjectSlug: "ga",
      _isGaOverlay: true,
    });
    const unrelatedPool = [
      buildQuestion("go:100", { subjectSlug: "operating-systems" }),
      buildQuestion("go:101", { subjectSlug: "operating-systems" }),
    ];

    renderSolvePage({
      route: "/practice/question/me%3A2021%3Aga%3Aq8-s2",
      indexedQuestion: standaloneGa,
      filteredQuestions: unrelatedPool,
      sessionOverrides: {
        sessionMode: null,
        sessionQueue: [],
        sourceQuestionUids: [],
      },
    });

    await waitFor(() => {
      expect(mocks.startRandomSession).toHaveBeenCalledTimes(1);
    });
    expect(mocks.startRandomSession).toHaveBeenCalledWith(
      [standaloneGa],
      "me:2021:ga:q8-s2"
    );
  });
});

