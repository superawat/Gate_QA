/**
 * @vitest-environment jsdom
 */
import React from "react";
import { render, screen, waitFor, fireEvent, act, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  loadWeakTopicInsights: vi.fn(),
  clearInsightsCache: vi.fn(),
  readMockTestHistory: vi.fn().mockReturnValue([]),
  startReviewSession: vi.fn(),
  startOrderedSession: vi.fn(),
  startRandomSession: vi.fn(),
}));

vi.mock("../components/Layout/PageShell", () => ({
  default: ({ children, showHeader, showFooter }) => (
    <div
      data-testid="page-shell"
      data-show-header={String(showHeader)}
      data-show-footer={String(showFooter)}
    >
      {children}
    </div>
  ),
}));

vi.mock("../utils/weakTopicAnalyzer", () => ({
  loadWeakTopicInsights: mocks.loadWeakTopicInsights,
  clearInsightsCache: mocks.clearInsightsCache,
}));

vi.mock("../utils/mockTestHistory", () => ({
  readMockTestHistory: mocks.readMockTestHistory,
}));

vi.mock("../contexts/FilterContext", () => ({
  useFilterState: () => ({
    solvedCount: 13,
    totalQuestions: 3527,
    progressPercentage: 0,
    solvedQuestionIds: [],
    bookmarkedQuestionIds: [],
    allQuestions: [],
  }),
  useFilterActions: () => ({
    refreshProgressState: vi.fn(),
    getQuestionById: vi.fn((uid) => ({ question_uid: uid, title: uid })),
  }),
}));

vi.mock("../contexts/SessionContext", () => ({
  useSession: () => ({
    startReviewSession: mocks.startReviewSession,
    startOrderedSession: mocks.startOrderedSession,
    startRandomSession: mocks.startRandomSession,
  }),
}));

import InsightsPage from "./InsightsPage";

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((nextResolve, nextReject) => {
    resolve = nextResolve;
    reject = nextReject;
  });
  return { promise, resolve, reject };
};

const renderInsightsPage = (props = {}) => render(
  <MemoryRouter>
    <InsightsPage hasResumeRoute={false} onResumePractice={vi.fn()} {...props} />
  </MemoryRouter>
);

describe("InsightsPage", () => {
  beforeEach(() => {
    mocks.loadWeakTopicInsights.mockReset();
    mocks.clearInsightsCache.mockReset();
    mocks.readMockTestHistory.mockReset();
    mocks.readMockTestHistory.mockReturnValue([]);
  });

  test("shows a loading message while local insights are being built", async () => {
    const pending = deferred();
    mocks.loadWeakTopicInsights.mockReturnValueOnce(pending.promise);

    renderInsightsPage();

    expect(screen.getByText(/building insights from your practice and mock history/i)).toBeTruthy();

    pending.resolve({
      subjects: [],
      subtopics: [],
      wrongQuestions: [],
      attemptedQuestionCount: 0,
    });

    await screen.findByText(/no insights yet/i);
  });

  test("shows the empty state when no attempted questions exist", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      subjects: [],
      subtopics: [],
      wrongQuestions: [],
      attemptedQuestionCount: 0,
    });

    renderInsightsPage();

    expect(await screen.findByText(/no insights yet/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: /start practice/i }).getAttribute("href")).toBe("/practice");
  });

  test("does not show internal answer coverage tracking on the insights page", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      subjects: [],
      subtopics: [],
      wrongQuestions: [],
      attemptedQuestionCount: 0,
    });

    renderInsightsPage({
      questionBankManifest: {
        questionCount: 3271,
        latestYear: 2026,
        answerCoverage: {
          directQuestionUidMatches: 3150,
          unsupportedQuestionCount: 78,
          estimatedCoverageRatio: 0.963,
          yearSets: [
            { year: 2026, total: 65, covered: 65, unsupported: 0 },
            { year: 2026, total: 65, covered: 65, unsupported: 0 },
          ],
        },
      },
    });

    expect(await screen.findByText(/no insights yet/i)).toBeTruthy();
    expect(screen.queryByText(/answer coverage/i)).toBeNull();
    expect(screen.queryByText(/verified answers/i)).toBeNull();
    expect(screen.queryByText(/still pending/i)).toBeNull();
  });

  test("shows an error banner when insight generation fails", async () => {
    mocks.loadWeakTopicInsights.mockRejectedValueOnce(new Error("Insight load failed"));

    renderInsightsPage();

    expect(await screen.findByText("Insight load failed")).toBeTruthy();
  });

  test("renders the summary stats for attempted questions and weak areas", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 18,
      subjects: [
        { key: "algo", label: "Algorithms", accuracyRate: 0.4, attemptedCount: 7, correctAttempts: 3, incorrectAttempts: 4, coverageRate: 0.5, recentMistakeStreak: 3, availableQuestions: 14 },
        { key: "os", label: "Operating Systems", accuracyRate: 0.8, attemptedCount: 6, correctAttempts: 5, incorrectAttempts: 1, coverageRate: 0.45, recentMistakeStreak: 0, availableQuestions: 13 },
      ],
      subtopics: [
        {
          key: "algo-greedy",
          label: "Greedy",
          subjectLabel: "Algorithms",
          accuracyRate: 0.45,
          attemptedCount: 4,
          correctAttempts: 2,
          incorrectAttempts: 2,
          coverageRate: 0.3,
          recentMistakeStreak: 2,
        },
      ],
      wrongQuestions: [],
    });

    renderInsightsPage();

    // Wait for the overview tab to show attempted count
    expect(await screen.findByText("18")).toBeTruthy();
    // Check for weighted overall accuracy: (3+5)/(7+6) = 8/13 = 62%
    expect(screen.getByText("62%")).toBeTruthy();
  });

  test("renders tab navigation with overview, review, and wrong answers tabs", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 12,
      subjects: [
        { key: "algo", label: "Algorithms", accuracyRate: 0.4, attemptedCount: 7, correctAttempts: 3, incorrectAttempts: 4, coverageRate: 0.5, recentMistakeStreak: 3, availableQuestions: 14 },
        { key: "toc", label: "Theory of Computation", accuracyRate: 0.65, attemptedCount: 3, correctAttempts: 2, incorrectAttempts: 1, coverageRate: 0.2, recentMistakeStreak: 1, availableQuestions: 15 },
      ],
      subtopics: [
        {
          key: "algo-dp",
          label: "Dynamic Programming",
          subjectLabel: "Algorithms",
          accuracyRate: 0.45,
          attemptedCount: 4,
          correctAttempts: 2,
          incorrectAttempts: 2,
          coverageRate: 0.3,
          recentMistakeStreak: 2,
        },
      ],
      wrongQuestions: [
        {
          storageKey: "test-q-1",
          subjectLabel: "Algorithms",
          subjectSlug: "algo",
          subtopics: [],
          attempts: 2,
          correctAttempts: 0,
          incorrectAttempts: 2,
          lastCorrect: false,
          lastSubmittedAt: "2026-04-10T10:00:00Z",
          type: "MCQ",
          lastInput: "A",
        },
      ],
    });

    renderInsightsPage();

    // Wait for tabs to appear
    await screen.findAllByText("Overview");
    expect(screen.getAllByText("Overview").length).toBeGreaterThan(0);

    // Switch to wrong answers tab
    fireEvent.click(screen.getByRole("button", { name: /wrong answers/i }));
    // Should show still wrong count and the question
    expect(await screen.findByText(/total wrong/i)).toBeTruthy();
    expect(screen.getAllByText("Algorithms").length).toBeGreaterThan(0);
  });

  test("keeps the primary practice entry link available in the populated state", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 5,
      subjects: [
        { key: "algo", label: "Algorithms", accuracyRate: 0.75, attemptedCount: 5, correctAttempts: 4, incorrectAttempts: 1, coverageRate: 0.3, recentMistakeStreak: 0, availableQuestions: 16 },
      ],
      subtopics: [],
      wrongQuestions: [],
    });

    renderInsightsPage();

    await waitFor(() => {
      expect(screen.getByRole("link", { name: /open practice/i }).getAttribute("href")).toBe("/practice");
    });
  });

  test("renders review, time, difficulty, and streak insights", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 2,
      subjects: [
        { key: "algo", label: "Algorithms", accuracyRate: 0.4, attemptedCount: 3, correctAttempts: 1, incorrectAttempts: 2, coverageRate: 0.2, recentMistakeStreak: 1, availableQuestions: 12 },
      ],
      subtopics: [],
      wrongQuestions: [],
      reviewQueue: [
        {
          storageKey: "go:review",
          subjectLabel: "Algorithms",
          subjectSlug: "algorithms",
          subtopics: [{ label: "Graphs" }],
          attempts: 3,
          correctAttempts: 1,
          incorrectAttempts: 2,
          difficultyLabel: "Hard",
          difficultyScore: 82,
          daysOverdue: 2,
          reviewLevel: 0,
          type: "MCQ",
        },
      ],
      attemptTimeline: [
        { date: "2026-05-06", attempts: 1, correct: 0, incorrect: 1, accuracyRate: 0, averageDurationMs: 90000 },
        { date: "2026-05-07", attempts: 1, correct: 1, incorrect: 0, accuracyRate: 1, averageDurationMs: 60000 },
      ],
      studyActivity: {
        activeDayCount: 2,
        currentStreak: 2,
        longestStreak: 2,
        xp: 45,
        badges: ["25 attempts"],
      },
      timeSummary: {
        totalDurationMs: 150000,
        timedAttemptCount: 2,
        averageDurationMs: 75000,
      },
      difficultySummary: {
        counts: { Light: 0, Medium: 0, Hard: 1, Unrated: 0 },
        averageDifficultyScore: 82,
        hardQuestions: [{ storageKey: "go:review" }],
      },
    });

    renderInsightsPage();

    expect(await screen.findByText(/due review/i)).toBeTruthy();
    expect(screen.getByText("1m 15s")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /review queue/i }));

    expect(await screen.findByText("go:review")).toBeTruthy();
    expect(screen.getByText(/2d overdue/i)).toBeTruthy();
    expect(screen.getByText(/hard 82/i)).toBeTruthy();
  });

  test("renders the Mock History tab and respect ?tab=mock-history query param", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 5,
      subjects: [],
      subtopics: [],
      wrongQuestions: [],
    });
    mocks.readMockTestHistory.mockReturnValueOnce([
      {
        id: "mock1",
        kindTitle: "Full Mock",
        submittedAt: "2026-04-10T10:00:00Z",
        score: 80,
        maxScore: 100,
        questionCount: 65,
        durationMinutes: 180,
        attempted: 60,
        correct: 50,
        incorrect: 10,
        unanswered: 5,
        correctQuestions: [{ questionUid: "q1", label: "Logic Question", type: "MCQ", scoreDelta: 1 }],
        incorrectQuestions: [],
        unansweredQuestions: [],
      },
    ]);

    // Render with initial search param
    render(
      <MemoryRouter initialEntries={["/insights?tab=mock-history"]}>
        <InsightsPage hasResumeRoute={false} onResumePractice={vi.fn()} />
      </MemoryRouter>
    );

    // Should show Mock History section immediately
    expect(await screen.findByText(/recent mock attempts/i)).toBeTruthy();
    expect(screen.getAllByText("Full Mock").length).toBeGreaterThan(0);

    // Expand details
    const summary = screen.getAllByText("Full Mock")[0].closest("summary");
    fireEvent.click(summary);

    // Expand Question-by-Question Review if collapsed
    const reviewToggle = screen.queryByRole("button", { name: /Question-by-Question Review/i });
    if (reviewToggle && reviewToggle.getAttribute("aria-expanded") === "false") {
      fireEvent.click(reviewToggle);
    }

    expect(screen.getAllByText("Logic Question").length).toBeGreaterThan(0);
    expect(screen.queryByText(/id q1/i)).toBeNull();
  });

  test("auto-expands requested ?attemptId mock analysis and wires Review in Exam View + Practice Missed", async () => {
    window.sessionStorage.clear();
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 5,
      subjects: [],
      subtopics: [],
      wrongQuestions: [],
    });
    mocks.readMockTestHistory.mockReturnValue([
      {
        id: "custom-attempt-9",
        kindId: "custom",
        kindTitle: "Custom Builder",
        selectedPaperLabel: "OS + CN",
        submittedAt: "2026-12-03T11:00:00.000Z",
        track: "cse",
        score: 2,
        maxScore: 4,
        questionCount: 3,
        durationMinutes: 20,
        attempted: 2,
        correct: 1,
        incorrect: 1,
        unanswered: 1,
        gaUids: ["ga:1"],
        csUids: ["cs:2", "cs:3"],
        sectionSummary: {
          GA: { total: 1, attempted: 1, correct: 1, incorrect: 0, unanswered: 0, bonus: 0, score: 2, maxScore: 2 },
          CS: { total: 2, attempted: 1, correct: 0, incorrect: 1, unanswered: 1, bonus: 0, score: 0, maxScore: 2 },
        },
        correctQuestions: [{ questionUid: "ga:1", label: "GA-1", section: "GA", type: "MCQ", scoreDelta: 2, userResponse: "A" }],
        incorrectQuestions: [{ questionUid: "cs:2", label: "CS-1", section: "CS", type: "MCQ", scoreDelta: -0.33, userResponse: "B", subjectLabel: "Operating Systems", subtopicLabel: "Deadlocks" }],
        unansweredQuestions: [{ questionUid: "cs:3", label: "CS-2", section: "CS", type: "NAT", scoreDelta: 0 }],
      },
    ]);

    const LocationProbe = () => {
      const loc = useLocation();
      return <div data-testid="insights-nav-probe">{`${loc.pathname}${loc.search}`}</div>;
    };

    render(
      <MemoryRouter initialEntries={["/insights?tab=mock-history&attemptId=custom-attempt-9"]}>
        <LocationProbe />
        <Routes>
          <Route path="/insights" element={<InsightsPage hasResumeRoute={false} onResumePractice={vi.fn()} />} />
          <Route path="/practice/question/:questionUid" element={<div>Solve View</div>} />
          <Route path="/mock" element={<div>Mock Exam Review View</div>} />
        </Routes>
      </MemoryRouter>
    );

    const breakdown = await screen.findByTestId("mock-outcome-breakdown");
    expect(breakdown).toBeTruthy();
    expect(screen.queryByText("Key Improvements")).toBeNull();
    const reviewToggle = screen.queryByRole("button", { name: /Question-by-Question Review/i });
    if (reviewToggle && reviewToggle.getAttribute("aria-expanded") === "false") {
      fireEvent.click(reviewToggle);
    }
    expect(screen.getAllByText(/Deadlocks/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByTestId("history-review-exam-custom-attempt-9"));
    expect(screen.getByTestId("insights-nav-probe").textContent).toBe(
      "/mock?stage=review&historyId=custom-attempt-9"
    );
  });

  test("MockHistoryPanel Practice Missed button queues missed UIDs and navigates to solve", async () => {
    window.sessionStorage.clear();
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 2,
      subjects: [],
      subtopics: [],
      wrongQuestions: [],
    });
    mocks.readMockTestHistory.mockReturnValue([
      {
        id: "attempt-missed-2",
        kindId: "custom",
        kindTitle: "Custom Builder",
        submittedAt: "2026-12-03T11:30:00.000Z",
        score: 0,
        maxScore: 2,
        questionCount: 2,
        durationMinutes: 10,
        attempted: 1,
        correct: 0,
        incorrect: 1,
        unanswered: 1,
        correctQuestions: [],
        incorrectQuestions: [{ questionUid: "cs:wrong", label: "CS-1", section: "CS", type: "MCQ", scoreDelta: -0.33 }],
        unansweredQuestions: [{ questionUid: "cs:skip", label: "CS-2", section: "CS", type: "NAT", scoreDelta: 0 }],
      },
    ]);

    const LocationProbe = () => {
      const loc = useLocation();
      return <div data-testid="insights-nav-probe">{loc.pathname}</div>;
    };

    render(
      <MemoryRouter initialEntries={["/insights?tab=mock-history&attemptId=attempt-missed-2"]}>
        <LocationProbe />
        <Routes>
          <Route path="/insights" element={<InsightsPage hasResumeRoute={false} onResumePractice={vi.fn()} />} />
          <Route path="/practice/question/:questionUid" element={<div>Solve View</div>} />
        </Routes>
      </MemoryRouter>
    );

    const practiceMissedBtn = await screen.findByTestId("history-practice-missed-attempt-missed-2");
    expect(practiceMissedBtn.textContent).toContain("Practice Missed (2)");
    fireEvent.click(practiceMissedBtn);

    expect(screen.getByTestId("insights-nav-probe").textContent).toBe("/practice/question/cs%3Awrong");
    expect(JSON.parse(window.sessionStorage.getItem("gateqa_mock_missed_review_v1")).uids).toEqual([
      "cs:wrong",
      "cs:skip",
    ]);
  });

  test("renders Mock History tab even when attemptedQuestionCount is 0 (user only completed mock tests)", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 0,
      subjects: [],
      subtopics: [],
      wrongQuestions: [],
      mockSummary: {
        attemptCount: 1,
        attemptedQuestionCount: 25,
      },
    });
    mocks.readMockTestHistory.mockReturnValue([
      {
        id: "custom-mock-1",
        kindTitle: "Custom Builder",
        submittedAt: "2026-09-17T19:20:00Z",
        score: 42,
        maxScore: 60,
        questionCount: 25,
        durationMinutes: 75,
        attempted: 20,
        correct: 15,
        incorrect: 5,
        unanswered: 5,
        correctQuestions: [{ questionUid: "q1", label: "Custom Question 1", type: "MCQ", scoreDelta: 2 }],
        incorrectQuestions: [],
        unansweredQuestions: [],
      },
    ]);

    render(
      <MemoryRouter initialEntries={["/insights?tab=mock-history"]}>
        <InsightsPage hasResumeRoute={false} onResumePractice={vi.fn()} />
      </MemoryRouter>
    );

    // Should display Recent Mock Attempts instead of "No insights yet"
    expect(await screen.findByText(/recent mock attempts/i)).toBeTruthy();
    expect(screen.getAllByText("Custom Builder").length).toBeGreaterThan(0);
    expect(screen.queryByText(/no insights yet/i)).toBeNull();
  });

  test("generates correct practice filter URLs for DA subtopics with multi-colon keys", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 4,
      subjects: [
        { key: "da:linear-algebra", label: "Linear Algebra", accuracyRate: 0.3, attemptedCount: 4, correctAttempts: 1, incorrectAttempts: 3, coverageRate: 0.2, recentMistakeStreak: 2, availableQuestions: 20 },
      ],
      subtopics: [
        {
          key: "da:linear-algebra:matrices",
          subjectSlug: "da:linear-algebra",
          subtopicSlug: "matrices",
          label: "Matrices",
          subjectLabel: "Linear Algebra",
          accuracyRate: 0.25,
          attemptedCount: 4,
          correctAttempts: 1,
          incorrectAttempts: 3,
          coverageRate: 0.2,
          recentMistakeStreak: 2,
        },
      ],
      wrongQuestions: [],
      reviewQueue: [],
    });

    renderInsightsPage();

    // Wait for the Smart Practice banner to render
    expect(await screen.findByText("Practice Weak Areas")).toBeTruthy();

    const autoFilterLink = screen.getByRole("link", { name: /auto-filter practice/i });
    expect(autoFilterLink).toBeTruthy();
    expect(autoFilterLink.getAttribute("href")).toContain("subjects=da%3Alinear-algebra");
    expect(autoFilterLink.getAttribute("href")).toContain("subtopics=matrices");
  });

  test("shows retry button on error and recovers when clicked", async () => {
    mocks.loadWeakTopicInsights.mockRejectedValueOnce(new Error("Network timeout loading insights"));
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 5,
      subjects: [
        { key: "algo", label: "Algorithms", accuracyRate: 0.8, attemptedCount: 5, correctAttempts: 4, incorrectAttempts: 1, coverageRate: 0.3, recentMistakeStreak: 0, availableQuestions: 16 },
      ],
      subtopics: [],
      wrongQuestions: [],
    });

    renderInsightsPage();

    expect(await screen.findByText("Network timeout loading insights")).toBeTruthy();
    const retryBtn = screen.getByRole("button", { name: /try again/i });
    expect(retryBtn).toBeTruthy();

    fireEvent.click(retryBtn);

    expect(mocks.clearInsightsCache).toHaveBeenCalled();
    expect(await screen.findByText("5")).toBeTruthy();
  });

  test("renders safely without crashing when insights object has undefined fields", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 2,
      subjects: undefined,
      subtopics: undefined,
      wrongQuestions: undefined,
      reviewQueue: undefined,
      attemptTimeline: undefined,
      studyActivity: undefined,
      timeSummary: undefined,
      difficultySummary: undefined,
      mockSummary: undefined,
    });

    renderInsightsPage();

    expect(await screen.findByText("2")).toBeTruthy();
  });

  test("re-triggers load when gateqa:progress-updated event is dispatched", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValue({
      attemptedQuestionCount: 3,
      subjects: [],
      subtopics: [],
      wrongQuestions: [],
    });

    renderInsightsPage();

    expect(await screen.findByText("3")).toBeTruthy();
    expect(mocks.loadWeakTopicInsights).toHaveBeenCalledTimes(1);

    act(() => {
      window.dispatchEvent(new CustomEvent("gateqa:progress-updated"));
    });

    await waitFor(() => {
      expect(mocks.loadWeakTopicInsights).toHaveBeenCalledTimes(2);
    });
    expect(mocks.clearInsightsCache).toHaveBeenCalled();
  });

  test("renders PageShell with showHeader=false for distraction-free analytics", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 0,
      subjects: [],
      subtopics: [],
      wrongQuestions: [],
    });

    renderInsightsPage();
    await screen.findByText(/no insights yet/i);

    const pageShell = screen.getByTestId("page-shell");
    expect(pageShell.getAttribute("data-show-header")).toBe("false");
  });

  test("renders Home navigation button and theme toggle in hero header", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 0,
      subjects: [],
      subtopics: [],
      wrongQuestions: [],
    });

    renderInsightsPage();
    await screen.findByText(/no insights yet/i);

    const homeLink = screen.getByRole("link", { name: /back to home/i });
    expect(homeLink).toBeTruthy();
    expect(homeLink.getAttribute("href")).toBe("/");

    const themeToggle = screen.getByRole("switch", { name: /switch to (dark|light) mode/i });
    expect(themeToggle).toBeTruthy();
  });

  test("renders track switcher in header and does not render ProgressManager import/export buttons", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 0,
      subjects: [],
      subtopics: [],
      wrongQuestions: [],
    });

    renderInsightsPage();
    await screen.findByText(/no insights yet/i);

    expect(screen.getByRole("button", { name: /^cs$/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^da$/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^aptitude$/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^combined$/i })).toBeTruthy();

    expect(screen.queryByRole("button", { name: /export json/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /export csv/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /import/i })).toBeNull();
  });

  test("renders sorting control in Subject Progress and dynamically reorders cards", async () => {
    window.localStorage.clear();
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 20,
      subjects: [
        { key: "cn", label: "Computer Networks", coverageRate: 0.01, accuracyRate: 0.4, attemptedCount: 2, availableQuestions: 200 },
        { key: "dl", label: "Digital Logic", coverageRate: 0.09, accuracyRate: 0.61, attemptedCount: 9, availableQuestions: 100 },
        { key: "os", label: "Operating System", coverageRate: 0.29, accuracyRate: 0.66, attemptedCount: 29, availableQuestions: 100 },
      ],
      subtopics: [],
      wrongQuestions: [],
    });

    renderInsightsPage();
    fireEvent.click(await screen.findByText("Subject Progress"));

    // Default sort is Coverage — High to Low (coverage_desc)
    expect(screen.getByText("Coverage ↓")).toBeTruthy();

    // Verify initial ordering: Operating System (29%) -> Digital Logic (9%) -> Computer Networks (1%)
    let subjectNames = screen.getAllByText(/Computer Networks|Digital Logic|Operating System/).map((el) => el.textContent);
    expect(subjectNames).toEqual([
      "Operating System",
      "Digital Logic",
      "Computer Networks",
    ]);

    // Open sorting dropdown
    const sortBtn = screen.getByRole("button", { name: /sort subjects/i });
    fireEvent.click(sortBtn);

    // Select Coverage — Low to High (coverage_asc)
    const covAscOption = screen.getByRole("option", { name: /coverage — low to high/i });
    fireEvent.click(covAscOption);

    // Verify updated header display
    expect(screen.getByText("Coverage ↑")).toBeTruthy();

    // Verify updated ordering: Computer Networks (1%) -> Digital Logic (9%) -> Operating System (29%)
    subjectNames = screen.getAllByText(/Computer Networks|Digital Logic|Operating System/).map((el) => el.textContent);
    expect(subjectNames).toEqual([
      "Computer Networks",
      "Digital Logic",
      "Operating System",
    ]);

    // Verify persistence in localStorage
    expect(window.localStorage.getItem("gateqa_subject_progress_sort")).toBe("coverage_asc");
  });

  test("restores persisted sorting preference on initial mount", async () => {
    window.localStorage.setItem("gateqa_subject_progress_sort", "accuracy_asc");
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 20,
      subjects: [
        { key: "os", label: "Operating System", coverageRate: 0.29, accuracyRate: 0.85, attemptedCount: 29, availableQuestions: 100 },
        { key: "cn", label: "Computer Networks", coverageRate: 0.01, accuracyRate: 0.4, attemptedCount: 2, availableQuestions: 200 },
        { key: "dl", label: "Digital Logic", coverageRate: 0.09, accuracyRate: 0.61, attemptedCount: 9, availableQuestions: 100 },
      ],
      subtopics: [],
      wrongQuestions: [],
    });

    renderInsightsPage();
    fireEvent.click(await screen.findByText("Subject Progress"));

    // Restores Accuracy ↑
    expect(screen.getByText("Accuracy ↑")).toBeTruthy();

    // Accuracy low to high: Computer Networks (40%) -> Digital Logic (61%) -> Operating System (85%)
    const subjectNames = screen.getAllByText(/Computer Networks|Digital Logic|Operating System/).map((el) => el.textContent);
    expect(subjectNames).toEqual([
      "Computer Networks",
      "Digital Logic",
      "Operating System",
    ]);
  });

  test("Subject Progress collapse and expand toggles without interfering with sorting control", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 5,
      subjects: [
        { key: "algo", label: "Algorithms", coverageRate: 0.5, accuracyRate: 0.7, attemptedCount: 5, availableQuestions: 10 },
      ],
      subtopics: [],
      wrongQuestions: [],
    });

    renderInsightsPage();
    const heading = await screen.findByText("Subject Progress");
    const section = heading.closest("section");
    expect(section).toBeTruthy();

    // Collapsed by default
    expect(within(section).queryByText("Algorithms")).toBeNull();

    // Click expand chevron button inside Subject Progress section
    const expandBtn = within(section).getByRole("button", { name: /expand section/i });
    fireEvent.click(expandBtn);

    // Subject rings are expanded
    expect(within(section).getByText("Algorithms")).toBeTruthy();

    // Click collapse chevron button inside Subject Progress section
    const collapseBtn = within(section).getByRole("button", { name: /collapse section/i });
    fireEvent.click(collapseBtn);

    // Subject rings collapsed again
    expect(within(section).queryByText("Algorithms")).toBeNull();
  });

  test("clicking Start Review in Spaced Repetition banner initializes review session with all due questions", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 5,
      subjects: [],
      subtopics: [],
      wrongQuestions: [],
      reviewQueue: [
        { storageKey: "q-rev-1", subjectLabel: "Algorithms", difficultyLabel: "Medium" },
        { storageKey: "q-rev-2", subjectLabel: "Algorithms", difficultyLabel: "Hard" },
        { storageKey: "q-rev-3", subjectLabel: "OS", difficultyLabel: "Easy" },
      ],
    });

    renderInsightsPage();

    const startReviewBtn = await screen.findByRole("link", { name: /start review/i });
    expect(startReviewBtn).toBeTruthy();

    fireEvent.click(startReviewBtn);

    expect(mocks.startReviewSession).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ question_uid: "q-rev-1" }),
        expect.objectContaining({ question_uid: "q-rev-2" }),
        expect.objectContaining({ question_uid: "q-rev-3" }),
      ]),
      "q-rev-1"
    );
  });

  test("clicking a card in Review Queue tab initializes review session starting at that question", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 5,
      subjects: [],
      subtopics: [],
      wrongQuestions: [],
      reviewQueue: [
        { storageKey: "q-rev-1", subjectLabel: "Algorithms", difficultyLabel: "Medium" },
        { storageKey: "q-rev-2", subjectLabel: "Algorithms", difficultyLabel: "Hard" },
      ],
    });

    renderInsightsPage();

    fireEvent.click(await screen.findByRole("button", { name: /review queue/i }));

    const card = await screen.findByText("q-rev-2");
    fireEvent.click(card.closest("button"));

    expect(mocks.startReviewSession).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ question_uid: "q-rev-1" }),
        expect.objectContaining({ question_uid: "q-rev-2" }),
      ]),
      "q-rev-2"
    );
  });

  test("allows switching between CS, DA, Combined, and Aptitude sections with strict isolation", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 30,
      subjects: [
        { key: "algo", label: "Algorithms", accuracyRate: 0.8, attemptedCount: 10, correctAttempts: 8, incorrectAttempts: 2, availableQuestions: 20 },
        { key: "da:python", label: "Python Programming", accuracyRate: 0.6, attemptedCount: 10, correctAttempts: 6, incorrectAttempts: 4, availableQuestions: 20 },
        { key: "english", label: "English", accuracyRate: 0.9, attemptedCount: 10, correctAttempts: 9, incorrectAttempts: 1, availableQuestions: 50 },
      ],
      subtopics: [
        { key: "algo-graphs", label: "Graphs", subjectLabel: "Algorithms", subjectSlug: "algo" },
        { key: "da:python-numpy", label: "NumPy", subjectLabel: "Python Programming", subjectSlug: "da:python" },
        { key: "english-vocab", label: "Vocabulary", subjectLabel: "English", subjectSlug: "english" },
      ],
      wrongQuestions: [],
      reviewQueue: [],
    });

    renderInsightsPage();
    fireEvent.click(await screen.findByText("Subject Progress"));

    // Initially "all" (Combined) -> all 3 subjects visible
    expect(screen.getByText("Algorithms")).toBeTruthy();
    expect(screen.getByText("Python Programming")).toBeTruthy();
    expect(screen.getByText("English")).toBeTruthy();

    // Click "APTITUDE"
    const aptBtn = screen.getByRole("button", { name: /^aptitude$/i });
    fireEvent.click(aptBtn);

    // In Aptitude: English must be visible, Algorithms and Python must NOT be visible
    expect(screen.getByText("English")).toBeTruthy();
    expect(screen.queryByText("Algorithms")).toBeNull();
    expect(screen.queryByText("Python Programming")).toBeNull();

    // Check Open Practice link has track=aptitude
    const openPracticeLink = screen.getByRole("link", { name: /open practice/i });
    expect(openPracticeLink.getAttribute("href")).toBe("/practice?track=aptitude");

    // Click "CS"
    const csBtn = screen.getByRole("button", { name: /^cs$/i });
    fireEvent.click(csBtn);

    // In CS: Algorithms visible, English and Python NOT visible
    expect(screen.getByText("Algorithms")).toBeTruthy();
    expect(screen.queryByText("English")).toBeNull();
    expect(screen.queryByText("Python Programming")).toBeNull();
    expect(openPracticeLink.getAttribute("href")).toBe("/practice?track=cs");

    // Click "DA"
    const daBtn = screen.getByRole("button", { name: /^da$/i });
    fireEvent.click(daBtn);

    // In DA: Python visible, English and Algorithms NOT visible
    expect(screen.getByText("Python Programming")).toBeTruthy();
    expect(screen.queryByText("English")).toBeNull();
    expect(screen.queryByText("Algorithms")).toBeNull();
    expect(openPracticeLink.getAttribute("href")).toBe("/practice?track=da");

    // Click "COMBINED"
    const allBtn = screen.getByRole("button", { name: /^combined$/i });
    fireEvent.click(allBtn);

    // Combined: All 3 visible
    expect(screen.getByText("Algorithms")).toBeTruthy();
    expect(screen.getByText("Python Programming")).toBeTruthy();
    expect(screen.getByText("English")).toBeTruthy();
    expect(openPracticeLink.getAttribute("href")).toBe("/practice");
  });

  test("displays standardized categories CS, DA, APTITUDE, COMBINED and invokes loadWeakTopicInsights with includeIsro", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 0,
      subjects: [],
      subtopics: [],
      wrongQuestions: [],
      reviewQueue: [],
    });

    renderInsightsPage();
    await screen.findByText(/no insights yet/i);

    // Verify all 4 category buttons exist with exact labels
    const csBtn = screen.getByRole("button", { name: /^cs$/i });
    const daBtn = screen.getByRole("button", { name: /^da$/i });
    const aptBtn = screen.getByRole("button", { name: /^aptitude$/i });
    const combinedBtn = screen.getByRole("button", { name: /^combined$/i });

    expect(csBtn).toBeTruthy();
    expect(daBtn).toBeTruthy();
    expect(aptBtn).toBeTruthy();
    expect(combinedBtn).toBeTruthy();

    // Verify legacy names are absent
    expect(screen.queryByRole("button", { name: /gate cs/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /gate da/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /general aptitude/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /special aptitude/i })).toBeNull();

    // Verify loadWeakTopicInsights was called with includeIsro: true
    expect(mocks.loadWeakTopicInsights).toHaveBeenCalledWith(
      expect.objectContaining({
        includeAptitude: true,
        includeIsro: true,
      })
    );
  });

  test("classifies ISRO CSE questions under CS track and COMBINED track while strictly isolating from DA and APTITUDE", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 40,
      subjects: [
        { key: "os", label: "Operating Systems", accuracyRate: 0.85, attemptedCount: 10, correctAttempts: 8, incorrectAttempts: 2, availableQuestions: 50 },
        { key: "da:dbms", label: "DBMS & Warehousing", accuracyRate: 0.7, attemptedCount: 10, correctAttempts: 7, incorrectAttempts: 3, availableQuestions: 30 },
        { key: "verbal", label: "Verbal Ability", accuracyRate: 0.9, attemptedCount: 10, correctAttempts: 9, incorrectAttempts: 1, availableQuestions: 40 },
      ],
      subtopics: [
        { key: "os:scheduling", label: "CPU Scheduling", subjectLabel: "Operating Systems", subjectSlug: "os" },
        { key: "da:dbms:sql", label: "SQL", subjectLabel: "DBMS & Warehousing", subjectSlug: "da:dbms" },
        { key: "verbal:grammar", label: "Grammar", subjectLabel: "Verbal Ability", subjectSlug: "verbal" },
      ],
      wrongQuestions: [
        { storageKey: "isro:2020:15", subjectLabel: "Operating Systems", subjectSlug: "os", attempts: 2, incorrectAttempts: 1 },
        { storageKey: "da:2024:5", subjectLabel: "DBMS & Warehousing", subjectSlug: "da:dbms", attempts: 1, incorrectAttempts: 1 },
      ],
      reviewQueue: [
        { storageKey: "isro:2020:15", subjectLabel: "Operating Systems", subjectSlug: "os" },
      ],
    });

    renderInsightsPage();
    fireEvent.click(await screen.findByText("Subject Progress"));

    // Initially COMBINED (all 3 visible)
    expect(screen.getByText("Operating Systems")).toBeTruthy();
    expect(screen.getByText("DBMS & Warehousing")).toBeTruthy();
    expect(screen.getByText("Verbal Ability")).toBeTruthy();

    // Switch to CS track -> Operating Systems (which includes ISRO) must be visible, DA and Verbal must NOT
    fireEvent.click(screen.getByRole("button", { name: /^cs$/i }));
    expect(screen.getByText("Operating Systems")).toBeTruthy();
    expect(screen.queryByText("DBMS & Warehousing")).toBeNull();
    expect(screen.queryByText("Verbal Ability")).toBeNull();

    // Switch to DA track -> only DA visible; ISRO Operating Systems must NOT be present
    fireEvent.click(screen.getByRole("button", { name: /^da$/i }));
    expect(screen.getByText("DBMS & Warehousing")).toBeTruthy();
    expect(screen.queryByText("Operating Systems")).toBeNull();
    expect(screen.queryByText("Verbal Ability")).toBeNull();

    // Switch to APTITUDE track -> only Verbal visible; ISRO Operating Systems must NOT be present
    fireEvent.click(screen.getByRole("button", { name: /^aptitude$/i }));
    expect(screen.getByText("Verbal Ability")).toBeTruthy();
    expect(screen.queryByText("Operating Systems")).toBeNull();
    expect(screen.queryByText("DBMS & Warehousing")).toBeNull();
  });

  test("renders Infographics tab between Review and Wrong tabs, moves Skill Radar, Exam Year Coverage, and Practice Trend to Infographics tab, and removes Subject Progress subtitle", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 20,
      subjects: [
        { key: "algo", label: "Algorithms", accuracyRate: 0.8, attemptedCount: 10, correctAttempts: 8, incorrectAttempts: 2, coverageRate: 0.5, availableQuestions: 20 },
        { key: "os", label: "Operating Systems", accuracyRate: 0.7, attemptedCount: 10, correctAttempts: 7, incorrectAttempts: 3, coverageRate: 0.5, availableQuestions: 20 },
        { key: "cn", label: "Computer Networks", accuracyRate: 0.6, attemptedCount: 5, correctAttempts: 3, incorrectAttempts: 2, coverageRate: 0.3, availableQuestions: 20 },
      ],
      subtopics: [],
      wrongQuestions: [],
      reviewQueue: [],
      years: [
        { key: "2024", attemptedQuestions: 10, availableQuestions: 65, coverageRate: 0.15, accuracyRate: 0.8, attemptedCount: 10 },
        { key: "2023", attemptedQuestions: 10, availableQuestions: 65, coverageRate: 0.15, accuracyRate: 0.7, attemptedCount: 10 },
        { key: "2022", attemptedQuestions: 5, availableQuestions: 65, coverageRate: 0.08, accuracyRate: 0.6, attemptedCount: 5 },
      ],
      attemptTimeline: [
        { date: "2026-05-01", attempts: 5, correct: 4, incorrect: 1, accuracyRate: 0.8, averageDurationMs: 60000 },
        { date: "2026-05-02", attempts: 10, correct: 7, incorrect: 3, accuracyRate: 0.7, averageDurationMs: 55000 },
      ],
    });

    renderInsightsPage();
    await screen.findByText("Subject Progress");

    // 1. Verify subheading is removed
    expect(screen.queryByText(/questions attempted out of total available per subject/i)).toBeNull();

    // 2. Verify header has clean typography and links
    expect(screen.getByText("Performance & Practice Analytics")).toBeTruthy();
    expect(screen.getByRole("link", { name: /back to home/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /open practice/i })).toBeTruthy();

    // 3. Verify Overview tab does NOT render Skill Radar, Exam Year Coverage, or Practice Trend
    expect(screen.queryByText("Skill Radar")).toBeNull();
    expect(screen.queryByText("Decade & Year Breakdown")).toBeNull();

    // 4. Verify Infographics tab button exists
    const infographicsTabBtn = screen.getByRole("button", { name: /infographics/i });
    expect(infographicsTabBtn).toBeTruthy();

    // Verify tab order: Overview, Practice Log, Review Queue, Infographics, Wrong Answers, Mock History
    const tabButtons = screen.getAllByRole("button").filter((btn) =>
      ["Overview", "Practice Log", "Review Queue", "Infographics", "Wrong Answers", "Mock History"].includes(btn.getAttribute("aria-label"))
    );
    const tabLabels = tabButtons.map((btn) => btn.getAttribute("aria-label"));
    expect(tabLabels).toEqual([
      "Overview",
      "Practice Log",
      "Review Queue",
      "Infographics",
      "Wrong Answers",
      "Mock History",
    ]);

    // 5. Click Infographics tab -> Skill Radar, Practice Trend, and Exam Year Coverage start collapsed by default
    fireEvent.click(infographicsTabBtn);

    expect(await screen.findByText("Skill Radar")).toBeTruthy();
    expect(screen.getByText("Practice Trend")).toBeTruthy();
    expect(screen.getByText("Exam Year Coverage")).toBeTruthy();
    expect(screen.queryByText("Decade & Year Breakdown")).toBeNull();
    expect(screen.queryByText("Year-wise Accuracy Trend")).toBeNull();

    // Expanding Exam Year Coverage reveals Decade & Year Breakdown and Year-wise Accuracy Trend
    fireEvent.click(screen.getByText("Exam Year Coverage"));
    expect(await screen.findByText("Decade & Year Breakdown")).toBeTruthy();
    expect(screen.getByText("Year-wise Accuracy Trend")).toBeTruthy();
  });

  test("supports ?tab=infographics query parameter directly", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 15,
      subjects: [
        { key: "algo", label: "Algorithms", accuracyRate: 0.8, attemptedCount: 10, correctAttempts: 8, incorrectAttempts: 2, coverageRate: 0.5, availableQuestions: 20 },
        { key: "os", label: "Operating Systems", accuracyRate: 0.7, attemptedCount: 10, correctAttempts: 7, incorrectAttempts: 3, coverageRate: 0.5, availableQuestions: 20 },
        { key: "cn", label: "Computer Networks", accuracyRate: 0.6, attemptedCount: 5, correctAttempts: 3, incorrectAttempts: 2, coverageRate: 0.3, availableQuestions: 20 },
      ],
      subtopics: [],
      wrongQuestions: [],
      reviewQueue: [],
      years: [],
      attemptTimeline: [],
    });

    render(
      <MemoryRouter initialEntries={["/insights?tab=infographics"]}>
        <InsightsPage hasResumeRoute={false} onResumePractice={vi.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByText("Skill Radar")).toBeTruthy();
    expect(screen.getByText("Practice Trend")).toBeTruthy();
  });

  test("ReviewQueueTab renders summary stats, search filter, and Start Review CTA", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 5,
      subjects: [],
      subtopics: [],
      wrongQuestions: [],
      reviewQueue: [
        { storageKey: "q-rev-1", subjectLabel: "Algorithms", difficultyLabel: "Hard", daysOverdue: 3 },
        { storageKey: "q-rev-2", subjectLabel: "Databases", difficultyLabel: "Medium", daysOverdue: 0 },
      ],
    });

    renderInsightsPage();

    fireEvent.click(await screen.findByRole("button", { name: /review queue/i }));

    // Check StatCards
    expect(await screen.findByText("Due Reviews")).toBeTruthy();
    expect(screen.getByText("Hard Due")).toBeTruthy();
    expect(screen.getByText("Max Overdue")).toBeTruthy();
    expect(screen.getByText("3d")).toBeTruthy();

    // Check Start Review CTA button
    const startReviewBtn = screen.getByRole("button", { name: /start review/i });
    expect(startReviewBtn).toBeTruthy();

    // Test Search input filtering
    const searchInput = screen.getByPlaceholderText(/search by uid/i);
    fireEvent.change(searchInput, { target: { value: "Databases" } });

    expect(screen.queryByText("q-rev-1")).toBeNull();
    expect(screen.getByText("q-rev-2")).toBeTruthy();

    // Clear search
    fireEvent.click(screen.getByRole("button", { name: /clear search/i }));
    expect(screen.getByText("q-rev-1")).toBeTruthy();
    expect(screen.getByText("q-rev-2")).toBeTruthy();
  });

  test("ReviewQueueTab renders baseline empty state when queue is empty", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 5,
      subjects: [],
      subtopics: [],
      wrongQuestions: [],
      reviewQueue: [],
    });

    renderInsightsPage();

    fireEvent.click(await screen.findByRole("button", { name: /review queue/i }));

    expect(await screen.findByText("Review Queue Clear")).toBeTruthy();
    expect(screen.getByRole("link", { name: /practice questions/i })).toBeTruthy();
  });

  test("WrongAnswersTab renders summary stats, status segmented pills, search filter, and Drill CTA", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 8,
      subjects: [],
      subtopics: [],
      wrongQuestions: [
        { storageKey: "q-wrong-1", subjectLabel: "Algorithms", difficultyLabel: "Hard", lastCorrect: false, attempts: 2, correctAttempts: 0, incorrectAttempts: 2 },
        { storageKey: "q-wrong-2", subjectLabel: "Computer Networks", difficultyLabel: "Medium", lastCorrect: true, attempts: 3, correctAttempts: 1, incorrectAttempts: 2 },
      ],
      reviewQueue: [],
    });

    renderInsightsPage();

    fireEvent.click(await screen.findByRole("button", { name: /wrong answers/i }));

    // Check StatCards
    expect(await screen.findByText("Total Wrong")).toBeTruthy();
    expect(screen.getAllByText("Still Wrong").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Recovered").length).toBeGreaterThan(0);

    // Check Drill Still-Wrong CTA button
    expect(screen.getByRole("button", { name: /drill still-wrong/i })).toBeTruthy();

    // Check Status segmented control buttons
    const stillWrongFilterBtn = screen.getByRole("button", { name: /^still wrong \(/i });
    const recoveredFilterBtn = screen.getByRole("button", { name: /^recovered \(/i });
    expect(stillWrongFilterBtn).toBeTruthy();
    expect(recoveredFilterBtn).toBeTruthy();

    // Defaults to Still Wrong first (q-wrong-1 shown, recovered q-wrong-2 hidden)
    expect(screen.getByText("q-wrong-1")).toBeTruthy();
    expect(screen.queryByText("q-wrong-2")).toBeNull();

    // Filter to All shows both
    fireEvent.click(screen.getByRole("button", { name: /^all \(/i }));
    expect(screen.getByText("q-wrong-1")).toBeTruthy();
    expect(screen.getByText("q-wrong-2")).toBeTruthy();

    // Filter to Still Wrong only
    fireEvent.click(stillWrongFilterBtn);
    expect(screen.getByText("q-wrong-1")).toBeTruthy();
    expect(screen.queryByText("q-wrong-2")).toBeNull();

    // Filter to Recovered only
    fireEvent.click(recoveredFilterBtn);
    expect(screen.queryByText("q-wrong-1")).toBeNull();
    expect(screen.getByText("q-wrong-2")).toBeTruthy();

    // Search filter
    const searchInput = screen.getByPlaceholderText(/search by uid/i);
    fireEvent.change(searchInput, { target: { value: "Algorithms" } });
    expect(screen.queryByText("q-wrong-2")).toBeNull();
    expect(screen.getByText(/no questions match the selected filters/i)).toBeTruthy();
  });

  test("WrongAnswersTab renders baseline empty state when no wrong questions exist", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 5,
      subjects: [],
      subtopics: [],
      wrongQuestions: [],
      reviewQueue: [],
    });

    renderInsightsPage();

    fireEvent.click(await screen.findByRole("button", { name: /wrong answers/i }));

    expect(await screen.findByText("Zero Incorrect Questions")).toBeTruthy();
    expect(screen.getByRole("link", { name: /start practicing/i })).toBeTruthy();
  });

  test("displays question titles instead of raw IDs and hides IDs behind in Review Queue and Wrong Answers", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 5,
      subjects: [],
      subtopics: [],
      wrongQuestions: [
        {
          storageKey: "go:359762",
          title: "GATE ECE 2020 | General Aptitude Question: 9",
          subjectLabel: "General Aptitude",
          difficultyLabel: "Medium",
          lastCorrect: false,
          attempts: 4,
          correctAttempts: 1,
          incorrectAttempts: 3,
        },
      ],
      reviewQueue: [
        {
          storageKey: "APT-RSN-9655",
          subjectLabel: "Reasoning",
          difficultyLabel: "Light",
          daysOverdue: 132,
          attempts: 1,
          correctAttempts: 1,
          incorrectAttempts: 0,
        },
        {
          storageKey: "go:2195",
          title: "GATE CSE 2012 | Question: 57",
          subjectLabel: "General Aptitude",
          difficultyLabel: "Light",
          daysOverdue: 132,
          attempts: 1,
          correctAttempts: 1,
          incorrectAttempts: 0,
        },
      ],
    });

    renderInsightsPage();

    // Check Review Queue tab
    fireEvent.click(await screen.findByRole("button", { name: /review queue/i }));

    // Authentic titles are displayed as headings
    expect(await screen.findByText("GATE CSE 2012 | Question: 57")).toBeTruthy();
    expect(screen.getByText("Reasoning Practice")).toBeTruthy();

    // Raw IDs are hidden behind in sr-only spans with tooltips
    const rsnHeading = screen.getByTitle("Question ID: APT-RSN-9655");
    expect(rsnHeading).toBeTruthy();
    expect(rsnHeading.querySelector(".sr-only")?.textContent).toBe("APT-RSN-9655");

    const goHeading = screen.getByTitle("Question ID: go:2195");
    expect(goHeading).toBeTruthy();
    expect(goHeading.querySelector(".sr-only")?.textContent).toBe("go:2195");

    // Check Wrong Answers tab
    fireEvent.click(screen.getByRole("button", { name: /wrong answers/i }));

    // Authentic title displayed
    expect(await screen.findByText("GATE ECE 2020 | General Aptitude Question: 9")).toBeTruthy();
    const wrongHeading = screen.getByTitle("Question ID: go:359762");
    expect(wrongHeading).toBeTruthy();
    expect(wrongHeading.querySelector(".sr-only")?.textContent).toBe("go:359762");
  });

  test("renders dedicated All-Branch GATE GA card outside Aptitude tab while hiding it inside Special Aptitude (CC-72)", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 14,
      subjects: [
        { key: "algorithms", label: "Algorithms", accuracyRate: 0.75, attemptedCount: 8, correctAttempts: 6, incorrectAttempts: 2, availableQuestions: 30 },
        { key: "english", label: "English", accuracyRate: 0.9, attemptedCount: 6, correctAttempts: 5, incorrectAttempts: 1, availableQuestions: 50 },
      ],
      subtopics: [],
      wrongQuestions: [],
      reviewQueue: [],
      allBranchGaSummary: {
        enabled: true,
        totalDistinct: 993,
        attemptedQuestions: 12,
        solvedQuestions: 10,
        attemptedCount: 15,
        correctAttempts: 12,
        incorrectAttempts: 3,
        accuracyRate: 0.8,
        coverageRate: 10 / 993,
        branchesCovered: ["cse", "da", "me"],
      },
    });

    renderInsightsPage();
    expect(await screen.findByText("All-Branch GATE GA")).toBeTruthy();
    expect(screen.getByText((_, node) => (
      node?.tagName === "SPAN" && /10 \/ 993 distinct solved/i.test(node.textContent || "")
    ))).toBeTruthy();
    // Collapsed by default; expands on click to reveal branch breakdown
    expect(screen.queryByText(/CSE, DA, ME/i)).toBeNull();
    fireEvent.click(screen.getByText("All-Branch GATE GA"));
    expect(await screen.findByText(/CSE, DA, ME/i)).toBeTruthy();

    // Switch to APTITUDE (Special Aptitude) tab -> All-Branch GATE GA card must stay excluded
    fireEvent.click(screen.getByRole("button", { name: /^aptitude$/i }));
    expect(screen.queryByText("All-Branch GATE GA")).toBeNull();
    fireEvent.click(screen.getByText("Subject Progress"));
    expect(await screen.findByText("English")).toBeTruthy();
  });

  test("scopes attemptTimeline in Infographics by selectedTrack when practiceEvents are available", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 3,
      subjects: [
        { key: "os", label: "Operating Systems", accuracyRate: 1, attemptedCount: 1, correctAttempts: 1, incorrectAttempts: 0, availableQuestions: 20 },
        { key: "da:ml", label: "Machine Learning", accuracyRate: 0, attemptedCount: 1, correctAttempts: 0, incorrectAttempts: 1, availableQuestions: 20 },
        { key: "english", label: "English", accuracyRate: 1, attemptedCount: 1, correctAttempts: 1, incorrectAttempts: 0, availableQuestions: 20 },
      ],
      subtopics: [],
      wrongQuestions: [],
      reviewQueue: [],
      attemptTimeline: [
        { date: "2026-06-01", attempts: 1, correct: 1, incorrect: 0, accuracyRate: 1, averageDurationMs: 20000 },
        { date: "2026-06-02", attempts: 1, correct: 0, incorrect: 1, accuracyRate: 0, averageDurationMs: 30000 },
      ],
      practiceEvents: [
        {
          storageKey: "go:100",
          subjectSlug: "os",
          subjectLabel: "Operating Systems",
          dateKey: "2026-06-01",
          submittedAt: "2026-06-01T10:00:00.000Z",
          correct: true,
          durationMs: 20000,
          source: "practice",
        },
        {
          storageKey: "da:2024:q1",
          subjectSlug: "da:ml",
          subjectLabel: "Machine Learning",
          dateKey: "2026-06-02",
          submittedAt: "2026-06-02T10:00:00.000Z",
          correct: false,
          durationMs: 30000,
          source: "practice",
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={["/insights?tab=infographics"]}>
        <InsightsPage hasResumeRoute={false} onResumePractice={vi.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByText("Practice Trend")).toBeTruthy();
    // Expand Practice Trend (collapsed by default)
    fireEvent.click(screen.getByText("Practice Trend"));

    // Switching to APTITUDE (which has zero practiceEvents) scopes attemptTimeline to empty
    fireEvent.click(screen.getByRole("button", { name: /^aptitude$/i }));
    expect(await screen.findByText(/timed attempt trends will appear/i)).toBeTruthy();

    // Switching to CS restores the chart cleanly (empty message disappears)
    fireEvent.click(screen.getByRole("button", { name: /^cs$/i }));
    await waitFor(() => {
      expect(screen.queryByText(/timed attempt trends will appear/i)).toBeNull();
    });
  });

  test("renders Practice Log tab with day/week/30d/all, source filter, subject row filter, and recovery badge", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 3,
      subjects: [
        { key: "os", label: "Operating System", accuracyRate: 1, attemptedCount: 2, correctAttempts: 2, incorrectAttempts: 1, availableQuestions: 20 },
        { key: "dbms", label: "Databases", accuracyRate: 0, attemptedCount: 1, correctAttempts: 0, incorrectAttempts: 1, availableQuestions: 20 },
      ],
      subtopics: [],
      wrongQuestions: [],
      reviewQueue: [],
      attemptTimeline: [],
      practiceEvents: [
        {
          storageKey: "go:101",
          title: "GATE CSE 2022 | Q1",
          subjectSlug: "os",
          subjectLabel: "Operating System",
          type: "MCQ",
          dateKey: "2026-12-30",
          submittedAt: "2026-12-30T08:00:00.000Z",
          correct: false,
          durationMs: 40000,
          source: "practice",
        },
        {
          storageKey: "go:101",
          title: "GATE CSE 2022 | Q1",
          subjectSlug: "os",
          subjectLabel: "Operating System",
          type: "MCQ",
          dateKey: "2026-12-30",
          submittedAt: "2026-12-30T09:00:00.000Z",
          correct: true,
          durationMs: 30000,
          source: "practice",
        },
        {
          storageKey: "go:202",
          title: "GATE CSE 2021 | Q5",
          subjectSlug: "dbms",
          subjectLabel: "Databases",
          type: "NAT",
          dateKey: "2026-12-30",
          submittedAt: "2026-12-30T11:00:00.000Z",
          correct: false,
          durationMs: 90000,
          source: "mock",
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={["/insights?tab=practice-log&period=day&date=2026-12-30"]}>
        <InsightsPage hasResumeRoute={false} onResumePractice={vi.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByText("2 practiced")).toBeTruthy();
    const practiceLogTab = screen.getByRole("button", { name: "Practice Log" });
    expect(practiceLogTab.textContent).not.toContain("New");
    expect(screen.getByText("1 right")).toBeTruthy();
    expect(screen.getByText("1 wrong")).toBeTruthy();
    expect(screen.getByText(/0% 1st try/i)).toBeTruthy();
    expect(screen.getByText("Recovered")).toBeTruthy();
    expect(screen.getByText("Mock")).toBeTruthy();
    expect(screen.getByText("GATE CSE 2022 | Q1")).toBeTruthy();
    expect(screen.getByText("GATE CSE 2021 | Q5")).toBeTruthy();

    // Subjects breakdown starts collapsed by default
    const subjectsToggle = screen.getByRole("button", { name: /subjects \(2\)/i });
    expect(subjectsToggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(subjectsToggle);
    expect(subjectsToggle.getAttribute("aria-expanded")).toBe("true");

    // Filter by subject row click
    fireEvent.click(screen.getByRole("button", { name: /operating system/i, pressed: false }));
    expect(screen.getByText("GATE CSE 2022 | Q1")).toBeTruthy();
    expect(screen.queryByText("GATE CSE 2021 | Q5")).toBeNull();

    // Clear filter and switch Source to Mock Tests
    fireEvent.click(screen.getByRole("button", { name: /clear filter/i }));
    fireEvent.change(screen.getByLabelText("Filter by source"), { target: { value: "mock" } });
    expect(screen.getByText("GATE CSE 2021 | Q5")).toBeTruthy();
    expect(screen.queryByText("GATE CSE 2022 | Q1")).toBeNull();
  });

  test("shows Jump to latest active day on empty day in Practice Log", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 1,
      subjects: [
        { key: "os", label: "Operating System", accuracyRate: 1, attemptedCount: 1, correctAttempts: 1, incorrectAttempts: 0, availableQuestions: 20 },
      ],
      subtopics: [],
      wrongQuestions: [],
      reviewQueue: [],
      attemptTimeline: [],
      practiceEvents: [
        {
          storageKey: "go:303",
          title: "GATE CSE 2023 | Q9",
          subjectSlug: "os",
          subjectLabel: "Operating System",
          type: "MCQ",
          dateKey: "2026-12-20",
          submittedAt: "2026-12-20T09:00:00.000Z",
          correct: true,
          durationMs: 30000,
          source: "practice",
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={["/insights?tab=practice-log&period=day&date=2026-12-25"]}>
        <InsightsPage hasResumeRoute={false} onResumePractice={vi.fn()} />
      </MemoryRouter>
    );

    const jumpBtn = await screen.findByRole("button", { name: /jump to dec 20/i });
    fireEvent.click(jumpBtn);
    expect(await screen.findByText("GATE CSE 2023 | Q9")).toBeTruthy();
  });

  test("toggles Branch, Subject, and Topic filters inside Practice Log question list", async () => {
    mocks.loadWeakTopicInsights.mockResolvedValueOnce({
      attemptedQuestionCount: 3,
      subjects: [
        { key: "ga", label: "General Aptitude", accuracyRate: 1, attemptedCount: 2, correctAttempts: 2, incorrectAttempts: 0, availableQuestions: 20 },
        { key: "os", label: "Operating System", accuracyRate: 1, attemptedCount: 1, correctAttempts: 1, incorrectAttempts: 0, availableQuestions: 20 },
      ],
      subtopics: [],
      wrongQuestions: [],
      reviewQueue: [],
      attemptTimeline: [],
      practiceEvents: [
        {
          storageKey: "go:1",
          title: "GATE CSE 2024 | Question: 10",
          subjectSlug: "os",
          subjectLabel: "Operating System",
          subtopics: [{ slug: "scheduling", label: "CPU Scheduling" }],
          type: "MCQ",
          dateKey: "2026-12-30",
          submittedAt: "2026-12-30T09:00:00.000Z",
          correct: true,
          durationMs: 30000,
          source: "practice",
        },
        {
          storageKey: "pp:ce:2022:q1-s1",
          title: "GATE Civil 2022 Set 1 | General Aptitude Question: 1",
          subjectSlug: "ga",
          subjectLabel: "General Aptitude",
          subtopics: [{ slug: "verbal", label: "Verbal Ability" }],
          type: "MCQ",
          dateKey: "2026-12-30",
          submittedAt: "2026-12-30T10:00:00.000Z",
          correct: true,
          durationMs: 20000,
          source: "practice",
        },
        {
          storageKey: "go:2",
          title: "GATE CH 2023 | General Aptitude Question: 6",
          subjectSlug: "ga",
          subjectLabel: "General Aptitude",
          subtopics: [{ slug: "quant", label: "Quantitative Aptitude" }],
          type: "MCQ",
          dateKey: "2026-12-30",
          submittedAt: "2026-12-30T11:00:00.000Z",
          correct: true,
          durationMs: 25000,
          source: "practice",
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={["/insights?tab=practice-log&period=day&date=2026-12-30"]}>
        <InsightsPage hasResumeRoute={false} onResumePractice={vi.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByText("GATE Civil 2022 Set 1 | General Aptitude Question: 1")).toBeTruthy();

    // Collapsed by default
    expect(screen.queryByLabelText("Filter by branch")).toBeNull();

    // Toggle filter drawer open
    const toggleBtn = screen.getByRole("button", { name: /toggle branch, subject, and topic filters/i });
    fireEvent.click(toggleBtn);

    const branchSelect = screen.getByLabelText("Filter by branch");
    const topicSelect = screen.getByLabelText("Filter by topic");
    expect(branchSelect).toBeTruthy();
    expect(topicSelect).toBeTruthy();

    // Filter by branch GATE CE
    fireEvent.change(branchSelect, { target: { value: "ce" } });
    expect(screen.getByText("GATE Civil 2022 Set 1 | General Aptitude Question: 1")).toBeTruthy();
    expect(screen.queryByText("GATE CSE 2024 | Question: 10")).toBeNull();
    expect(screen.queryByText("GATE CH 2023 | General Aptitude Question: 6")).toBeNull();

    // Clear filters and filter by topic Quantitative Aptitude
    fireEvent.click(screen.getByRole("button", { name: /clear filters/i }));
    fireEvent.change(screen.getByLabelText("Filter by topic"), { target: { value: "quant" } });
    expect(screen.getByText("GATE CH 2023 | General Aptitude Question: 6")).toBeTruthy();
    expect(screen.queryByText("GATE Civil 2022 Set 1 | General Aptitude Question: 1")).toBeNull();
  });
});


