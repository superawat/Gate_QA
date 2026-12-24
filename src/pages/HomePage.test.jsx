/**
 * @vitest-environment jsdom
 */
import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";

const readMockTestHistoryMock = vi.fn(() => []);
const loadWeakTopicInsightsMock = vi.fn(async () => ({
  subjects: [],
  subtopics: [],
  attemptedQuestionCount: 0,
}));
const loadStudyActivityFastMock = vi.fn(() => ({
  currentStreak: 0,
  longestStreak: 0,
  xp: 0,
  activeDayCount: 0,
  badges: [],
  todayAttempts: 0,
  attemptTimeline: [],
  streakDateKeys: [],
}));

const preloadPracticeStartExperienceMock = vi.fn();
const preloadExploreRouteMock = vi.fn();
const preloadMockExperienceMock = vi.fn();
const preloadInsightsRouteMock = vi.fn();
const preloadTrackerRouteMock = vi.fn();

vi.mock("../utils/routePreload", () => ({
  preloadPracticeStartExperience: () => preloadPracticeStartExperienceMock(),
  preloadExploreRoute: () => preloadExploreRouteMock(),
  preloadMockExperience: () => preloadMockExperienceMock(),
  preloadInsightsRoute: () => preloadInsightsRouteMock(),
  preloadTrackerRoute: () => preloadTrackerRouteMock(),
}));

vi.mock("../contexts/FilterContext", () => ({
  useFilterState: () => ({
    solvedCount: 12,
    bookmarkedCount: 7,
    progressPercentage: 18,
    totalQuestions: 3271,
  }),
}));

vi.mock("../components/Layout/PageShell", () => ({
  default: ({ children, onResume, resumeLabel, subHeader }) => (
    <div data-testid="page-shell" data-resume-label={resumeLabel}>
      {subHeader ?? null}
      {children}
      {onResume && (
        <button type="button" onClick={onResume} aria-label={resumeLabel || "Continue"}>
          {resumeLabel || "Continue"}
        </button>
      )}
    </div>
  ),
}));

vi.mock("../utils/mockTestHistory", () => ({
  readMockTestHistory: () => readMockTestHistoryMock(),
}));

vi.mock("../utils/weakTopicAnalyzer", () => ({
  loadWeakTopicInsights: () => loadWeakTopicInsightsMock(),
  loadStudyActivityFast: () => loadStudyActivityFastMock(),
}));

import HomePage from "./HomePage";

const renderHomePage = (props = {}) => {
  const defaultProps = {
    hasResumeRoute: false,
    lastSession: null,
    mockModeEnabled: true,
    onStartRandomPractice: vi.fn(),
    onExplorePractice: vi.fn(),
    onOpenInsights: vi.fn(),
    onOpenTracker: vi.fn(),
    onOpenMockHistory: vi.fn(),
    onStartMockTest: vi.fn(),
    onResumePractice: vi.fn(),
  };

  return render(
    <MemoryRouter>
      <HomePage {...defaultProps} {...props} />
    </MemoryRouter>
  );
};

describe("HomePage", () => {
  beforeEach(() => {
    readMockTestHistoryMock.mockReset();
    readMockTestHistoryMock.mockReturnValue([]);
    loadWeakTopicInsightsMock.mockClear();
    loadWeakTopicInsightsMock.mockResolvedValue({
      subjects: [],
      subtopics: [],
      attemptedQuestionCount: 0,
    });
    preloadPracticeStartExperienceMock.mockClear();
    preloadExploreRouteMock.mockClear();
    preloadMockExperienceMock.mockClear();
    preloadInsightsRouteMock.mockClear();
    preloadTrackerRouteMock.mockClear();
  });

  test("renders search hero banner with input, background image, and screen-reader heading", () => {
    const { container } = renderHomePage();

    // Screen reader accessible heading
    expect(screen.getByRole("heading", { name: "GateQA practice dashboard", level: 1 })).toBeTruthy();

    // Search hero container and background asset
    const heroBg = container.querySelector(".home-search-hero-bg img");
    expect(heroBg).toBeTruthy();
    expect(heroBg.getAttribute("src")).toContain("searchbar.webp");

    // Search bar input
    const searchInput = screen.getByPlaceholderText("Search topics, subjects, questions...");
    expect(searchInput).toBeTruthy();
  });

  test("renders quick actions container with accessible label and all 5 action cards in sequence", () => {
    const { container } = renderHomePage();

    const quickActionsSection = screen.getByRole("region", { name: "Dashboard actions" });
    expect(quickActionsSection).toBeTruthy();

    const actionButtons = within(quickActionsSection).getAllByRole("button");
    expect(actionButtons).toHaveLength(5);

    // Primary Hero Action
    expect(actionButtons[0].textContent).toMatch(/Practice/i);
    expect(actionButtons[0].className).toContain("home-action-card--primary");

    // 4 Secondary Feature Actions: Filter Questions, Mock Test, Performance Insights, Tracker
    expect(actionButtons[1].textContent).toMatch(/Filter Questions/i);
    expect(actionButtons[1].className).toContain("home-action-card--secondary");

    expect(actionButtons[2].textContent).toMatch(/Mock Test/i);
    expect(actionButtons[2].className).toContain("home-action-card--secondary");

    expect(actionButtons[3].textContent).toMatch(/Performance Insights/i);
    expect(actionButtons[3].className).toContain("home-action-card--secondary");

    expect(actionButtons[4].textContent).toMatch(/Tracker/i);
    expect(actionButtons[4].className).toContain("home-action-card--secondary");

    // Verify Tracker card subtext and badge
    expect(within(actionButtons[4]).getByText("Syllabus & progress")).toBeTruthy();
    expect(within(actionButtons[4]).getByText("Study Planner")).toBeTruthy();

    // Verify 5 carousel indicator dots
    const dots = container.querySelectorAll(".home-action-carousel-dots span");
    expect(dots).toHaveLength(5);
  });

  test("clicking Practice card calls onStartRandomPractice and renders badge and copy", () => {
    const onStartRandomPractice = vi.fn();
    renderHomePage({ onStartRandomPractice });

    const practiceCard = screen.getByRole("button", { name: /^Practice/i });
    expect(practiceCard).toBeTruthy();
    expect(screen.getByText("Start with a fresh question")).toBeTruthy();
    expect(screen.getByText("Instant PYQ")).toBeTruthy();

    fireEvent.click(practiceCard);
    expect(onStartRandomPractice).toHaveBeenCalledTimes(1);
  });

  test("clicking Filter Questions card calls onExplorePractice and renders badge", () => {
    const onExplorePractice = vi.fn();
    renderHomePage({ onExplorePractice });

    const filterCard = screen.getByRole("button", { name: /Filter Questions/i });
    expect(filterCard).toBeTruthy();
    expect(screen.getByText("By subject and year")).toBeTruthy();
    expect(screen.getByText("3,500+ PYQs")).toBeTruthy();

    fireEvent.click(filterCard);
    expect(onExplorePractice).toHaveBeenCalledTimes(1);
  });

  test("shows mock entry buttons when mock mode is enabled", () => {
    const onStartMockTest = vi.fn();
    readMockTestHistoryMock.mockReturnValue([{ score: 44, maxScore: 100 }]);

    renderHomePage({ mockModeEnabled: true, onStartMockTest });

    const mockCard = screen.getByRole("button", { name: /Mock Test/i });
    expect(mockCard).toBeTruthy();
    expect(mockCard.hasAttribute("disabled")).toBe(false);
    expect(screen.getByText("1:1 CBT Simulator")).toBeTruthy();
    expect(screen.getByText("Full-length practice")).toBeTruthy();

    fireEvent.click(mockCard);
    expect(onStartMockTest).toHaveBeenCalledTimes(1);
  });

  test("disables Mock Test card when mockModeEnabled is false", () => {
    const onStartMockTest = vi.fn();
    renderHomePage({ mockModeEnabled: false, onStartMockTest });

    const mockCard = screen.getByRole("button", { name: /Mock Test/i });
    expect(mockCard.hasAttribute("disabled")).toBe(true);
    expect(mockCard.className).toContain("home-action-card--disabled");

    fireEvent.click(mockCard);
    expect(onStartMockTest).not.toHaveBeenCalled();
  });

  test("opens the dedicated insights page from the insights button", () => {
    const onOpenInsights = vi.fn();
    renderHomePage({ onOpenInsights });

    const insightsCard = screen.getByRole("button", { name: /Performance Insights/i });
    expect(insightsCard).toBeTruthy();
    expect(screen.getByText("Track your progress")).toBeTruthy();
    expect(screen.getByText("Analytics & Streak")).toBeTruthy();

    fireEvent.click(insightsCard);
    expect(onOpenInsights).toHaveBeenCalledTimes(1);
  });

  test("opens the tracker page from the Tracker button", () => {
    const onOpenTracker = vi.fn();
    renderHomePage({ onOpenTracker });

    const trackerCard = screen.getByRole("button", { name: /^Tracker/i });
    expect(trackerCard).toBeTruthy();
    expect(screen.getByText("Syllabus & progress")).toBeTruthy();
    expect(screen.getByText("Study Planner")).toBeTruthy();

    fireEvent.click(trackerCard);
    expect(onOpenTracker).toHaveBeenCalledTimes(1);
  });

  test("preloads respective route experiences on card pointer enter or focus", () => {
    renderHomePage({ mockModeEnabled: true });

    const practiceCard = screen.getByRole("button", { name: /^Practice/i });
    fireEvent.pointerEnter(practiceCard);
    expect(preloadPracticeStartExperienceMock).toHaveBeenCalledTimes(1);

    const filterCard = screen.getByRole("button", { name: /Filter Questions/i });
    fireEvent.focus(filterCard);
    expect(preloadExploreRouteMock).toHaveBeenCalledTimes(1);

    const mockCard = screen.getByRole("button", { name: /Mock Test/i });
    fireEvent.pointerEnter(mockCard);
    expect(preloadMockExperienceMock).toHaveBeenCalledTimes(1);

    const insightsCard = screen.getByRole("button", { name: /Performance Insights/i });
    fireEvent.focus(insightsCard);
    expect(preloadInsightsRouteMock).toHaveBeenCalledTimes(1);

    const trackerCard = screen.getByRole("button", { name: /^Tracker/i });
    fireEvent.pointerEnter(trackerCard);
    expect(preloadTrackerRouteMock).toHaveBeenCalledTimes(1);
    fireEvent.focus(trackerCard);
    expect(preloadTrackerRouteMock).toHaveBeenCalledTimes(2);
  });

  test("does not trigger preload on disabled Mock Test card", () => {
    renderHomePage({ mockModeEnabled: false });

    const mockCard = screen.getByRole("button", { name: /Mock Test/i });
    fireEvent.pointerEnter(mockCard);
    expect(preloadMockExperienceMock).not.toHaveBeenCalled();
  });

  test("applies 3D tilt styles on mouse move and resets on mouse leave", () => {
    renderHomePage();

    const practiceCard = screen.getByRole("button", { name: /^Practice/i });

    vi.spyOn(practiceCard, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 200,
      height: 100,
      right: 200,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => {},
    });

    fireEvent.mouseMove(practiceCard, { clientX: 150, clientY: 75 });
    expect(practiceCard.style.getPropertyValue("--rx")).not.toBe("");
    expect(practiceCard.style.getPropertyValue("--ry")).not.toBe("");

    fireEvent.mouseLeave(practiceCard);
    expect(practiceCard.style.getPropertyValue("--rx")).toBe("0deg");
    expect(practiceCard.style.getPropertyValue("--ry")).toBe("0deg");
  });

  test("renders daily inspiration quote in Practice card and mobile banner", () => {
    const { container } = renderHomePage();

    // Practice card contains quote
    const quoteInCard = container.querySelector(".home-action-quote");
    expect(quoteInCard).toBeTruthy();

    // Mobile quote banner contains quote text
    const mobileQuoteBanner = container.querySelector(".home-quote-banner");
    expect(mobileQuoteBanner).toBeTruthy();
    expect(mobileQuoteBanner.getAttribute("aria-label")).toBe("Daily inspiration");
  });

  test("passes onResume handler to PageShell when hasResumeRoute is true", () => {
    const onResumePractice = vi.fn();
    renderHomePage({ hasResumeRoute: true, onResumePractice });

    const resumeBtn = screen.getByRole("button", { name: "Continue" });
    expect(resumeBtn).toBeTruthy();

    fireEvent.click(resumeBtn);
    expect(onResumePractice).toHaveBeenCalledTimes(1);
  });

  test("does not render resume button when hasResumeRoute is false", () => {
    renderHomePage({ hasResumeRoute: false });

    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  });

  test("does not show answer coverage tracking on the home dashboard", () => {
    renderHomePage();

    expect(screen.queryByText(/verified answers/i)).toBeNull();
    expect(screen.queryByText(/still pending/i)).toBeNull();
  });

  test("refreshes activity data when progress-updated event is dispatched", () => {
    loadStudyActivityFastMock.mockReturnValueOnce({
      currentStreak: 0,
      longestStreak: 0,
      todayAttempts: 0,
      xp: 0,
      activeDayCount: 0,
      badges: [],
      attemptTimeline: [],
      streakDateKeys: [],
    });

    renderHomePage();

    expect(screen.getByText("Start a new streak today! 💪")).toBeTruthy();

    loadStudyActivityFastMock.mockReturnValue({
      currentStreak: 5,
      longestStreak: 5,
      todayAttempts: 1,
      xp: 50,
      activeDayCount: 5,
      badges: ["3-day streak"],
      attemptTimeline: [{ date: "2026-08-15", attempts: 1, correct: 1, totalDurationMs: 30000 }],
      streakDateKeys: ["2026-08-15"],
    });

    fireEvent(window, new CustomEvent("gateqa:progress-updated", { detail: { storageKey: "go:1767" } }));

    expect(screen.getAllByText("5").length).toBeGreaterThan(0);
    expect(screen.getByText("Keep your streak moving today.")).toBeTruthy();
  });

  test("refreshes activity on sync-complete, workspace-imported, storage, focus, and visibilitychange", () => {
    loadStudyActivityFastMock.mockClear();
    renderHomePage();

    expect(loadStudyActivityFastMock).toHaveBeenCalled();

    const callCountBefore = loadStudyActivityFastMock.mock.calls.length;

    // Trigger sync-complete
    fireEvent(window, new CustomEvent("gateqa:sync-complete"));
    expect(loadStudyActivityFastMock.mock.calls.length).toBe(callCountBefore + 1);

    // Trigger workspace-imported
    fireEvent(window, new CustomEvent("gateqa:workspace-imported"));
    expect(loadStudyActivityFastMock.mock.calls.length).toBe(callCountBefore + 2);

    // Trigger storage
    fireEvent(window, new Event("storage"));
    expect(loadStudyActivityFastMock.mock.calls.length).toBe(callCountBefore + 3);

    // Trigger focus
    fireEvent(window, new Event("focus"));
    expect(loadStudyActivityFastMock.mock.calls.length).toBe(callCountBefore + 4);

    // Trigger visibilitychange when visible
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
    fireEvent(document, new Event("visibilitychange"));
    expect(loadStudyActivityFastMock.mock.calls.length).toBe(callCountBefore + 5);
  });

  test("renders announcement marquee ribbon directly below header on homepage", () => {
    renderHomePage();

    const marqueeRegion = screen.getByRole("region", {
      name: "GATE 2027 exam dates and paper schedule by branch",
    });
    expect(marqueeRegion).toBeTruthy();
    expect(screen.getByText("GATE 2027")).toBeTruthy();
    expect(screen.getAllByText("All Papers").length).toBeGreaterThan(0);
    expect(screen.getAllByText("CS").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "READ: Open GATE 2027 full exam dates and paper schedule" })).toBeTruthy();
  });

  test("renders search bar without moving light (border beam) on homepage", () => {
    const { container } = renderHomePage();

    const searchInput = screen.getByPlaceholderText("Search topics, subjects, questions...");
    expect(searchInput).toBeTruthy();

    const inputBox = container.querySelector(".home-search-input-box");
    expect(inputBox).toBeTruthy();
    const beamEl = inputBox.querySelector(".border-beam-element");
    expect(beamEl).toBeNull();
  });

  test("renders Practice Map section heading and activity heatmap on dashboard", () => {
    renderHomePage();

    // Verify the renamed Practice Map heading (level 2)
    const mapHeading = screen.getByRole("heading", { name: "Practice Map", level: 2 });
    expect(mapHeading).toBeTruthy();

    // Verify practice map scroll container
    expect(screen.getByLabelText("Practice map heatmap")).toBeTruthy();
    // Ensure old "Practice Activity" text is no longer rendered
    expect(screen.queryByText("Practice Activity")).toBeNull();
  });

  test("renders major dashboard action labels and streak banner", () => {
    const { container } = renderHomePage();

    const actionLabels = Array.from(container.querySelectorAll(".home-action-label")).map(
      (el) => el.textContent?.trim()
    );

    expect(actionLabels).toEqual([
      "Practice",
      "Filter Questions",
      "Mock Test",
      "Performance Insights",
      "Tracker",
    ]);

    // Verify streak banner title element exists
    const streakTitle = container.querySelector(".home-streak-title");
    expect(streakTitle).toBeTruthy();
    expect(streakTitle.textContent).toMatch(/Day Streak/i);
  });

  test("renders Latest Test Analysis card when mock history exists and wires View Analysis + Practice Missed", () => {
    window.sessionStorage.clear();
    const onOpenMockHistory = vi.fn();
    readMockTestHistoryMock.mockReturnValue([
      {
        id: "attempt-123",
        submittedAt: "2026-12-03T10:30:00.000Z",
        kindTitle: "Custom Builder",
        selectedPaperLabel: "Algorithms Mix",
        score: 12,
        maxScore: 20,
        correct: 6,
        incorrect: 1,
        unanswered: 1,
        incorrectQuestions: [{ questionUid: "go:wrong-1" }],
        unansweredQuestions: [{ questionUid: "go:skip-2" }],
      },
    ]);

    const LocationProbe = () => {
      const loc = useLocation();
      return <div data-testid="home-route-probe">{loc.pathname}</div>;
    };

    const { container } = render(
      <MemoryRouter initialEntries={["/"]}>
        <LocationProbe />
        <Routes>
          <Route
            path="/"
            element={(
              <HomePage
                hasResumeRoute={false}
                lastSession={null}
                mockModeEnabled={true}
                onStartRandomPractice={vi.fn()}
                onExplorePractice={vi.fn()}
                onOpenInsights={vi.fn()}
                onOpenTracker={vi.fn()}
                onOpenMockHistory={onOpenMockHistory}
                onStartMockTest={vi.fn()}
                onResumePractice={vi.fn()}
              />
            )}
          />
          <Route path="/practice/question/:questionUid" element={<div>Solve route</div>} />
        </Routes>
      </MemoryRouter>
    );

    const card = screen.getByTestId("home-latest-mock-card");
    expect(card).toBeTruthy();
    expect(within(card).getByText("Custom Builder — Algorithms Mix")).toBeTruthy();
    expect(within(card).getByText(/Score 12 \/ 20/)).toBeTruthy();
    expect(within(card).getByText(/85.7% Accuracy/)).toBeTruthy();
    expect(within(card).queryByText(/Neg/)).toBeNull();

    // Card must sit below the Practice Map (activity heatmap) on the dashboard.
    const heatmap = screen.getByLabelText("Practice map heatmap");
    expect(
      heatmap.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(container.querySelector(".home-latest-mock-card")).toBe(card);

    fireEvent.click(screen.getByTestId("home-latest-mock-analysis"));
    expect(onOpenMockHistory).toHaveBeenCalledWith("attempt-123");

    fireEvent.click(screen.getByTestId("home-latest-mock-practice-missed"));
    expect(screen.getByTestId("home-route-probe").textContent).toBe("/practice/question/go%3Awrong-1");
    expect(JSON.parse(window.sessionStorage.getItem("gateqa_mock_missed_review_v1")).uids).toEqual([
      "go:wrong-1",
      "go:skip-2",
    ]);
  });

  test("renders negative marks in Latest Test Analysis banner when negativeMarks > 0", () => {
    readMockTestHistoryMock.mockReturnValue([
      {
        id: "attempt-neg-1",
        submittedAt: "2026-12-24T10:30:00.000Z",
        kindTitle: "Past Papers",
        selectedPaperLabel: "GATE CSE 2024",
        score: 1.3333,
        maxScore: 4,
        correct: 1,
        incorrect: 1,
        unanswered: 0,
        correctQuestions: [{ questionUid: "go:ok-1", type: "MCQ", marks: 2, scoreDelta: 2 }],
        incorrectQuestions: [{ questionUid: "go:bad-1", type: "MCQ", marks: 2, scoreDelta: -0.6667 }],
        unansweredQuestions: [],
      },
    ]);

    renderHomePage({ mockModeEnabled: true });

    const card = screen.getByTestId("home-latest-mock-card");
    expect(within(card).getByText(/Score 1.33 \/ 4/)).toBeTruthy();
    expect(within(card).getByText(/50% Accuracy/)).toBeTruthy();
    expect(within(card).getByText(/-0.67 Neg/)).toBeTruthy();
  });
});
