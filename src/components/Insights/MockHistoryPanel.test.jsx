/**
 * @vitest-environment jsdom
 */
import React from "react";
import { describe, expect, test, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const mockReadHistory = vi.fn(() => []);
const mockDeleteHistoryEntry = vi.fn();
const mockEnqueueChange = vi.fn();

vi.mock("../../utils/mockTestHistory", () => ({
  readMockTestHistory: () => mockReadHistory(),
  deleteMockTestHistoryEntry: (...args) => mockDeleteHistoryEntry(...args),
}));

vi.mock("../../utils/syncQueue", () => ({
  enqueueChange: (...args) => mockEnqueueChange(...args),
}));

vi.mock("recharts", () => {
  const Stub = ({ children }) => <div>{children}</div>;
  return {
    ResponsiveContainer: Stub,
    LineChart: Stub,
    BarChart: Stub,
    Line: () => null,
    Bar: () => null,
    XAxis: () => null,
    YAxis: () => null,
    CartesianGrid: () => null,
    Tooltip: () => null,
    Legend: () => null,
    ReferenceLine: () => null,
  };
});

import MockHistoryPanel from "./MockHistoryPanel";

describe("MockHistoryPanel", () => {
  beforeEach(() => {
    mockReadHistory.mockReset();
    mockDeleteHistoryEntry.mockReset();
    mockEnqueueChange.mockReset();
  });

  test("renders Accuracy, Negative Marks, expanded metrics, type breakdown, and Accuracy Trend chart", () => {
    mockReadHistory.mockReturnValue([
      {
        id: "attempt-2",
        submittedAt: "2026-12-24T10:00:00.000Z",
        kindId: "paper_mode",
        kindTitle: "Past Papers",
        selectedPaperLabel: "GATE CSE 2024",
        durationMinutes: 180,
        score: 1.3333,
        maxScore: 4,
        attempted: 3,
        correct: 1,
        incorrect: 2,
        unanswered: 0,
        bonus: 0,
        correctQuestions: [
          { questionUid: "ga:1", label: "GA-1", section: "GA", orderIndex: 1, type: "MCQ", marks: 2, scoreDelta: 2, timeSpentSeconds: 30 },
        ],
        incorrectQuestions: [
          { questionUid: "cs:1", label: "CS-1", section: "CS", orderIndex: 1, type: "MCQ", marks: 2, scoreDelta: -0.6667, timeSpentSeconds: 40 },
          { questionUid: "cs:2", label: "CS-2", section: "CS", orderIndex: 2, type: "MSQ", marks: 2, scoreDelta: 0, timeSpentSeconds: 20 },
        ],
        unansweredQuestions: [],
        bonusQuestions: [],
      },
      {
        id: "attempt-1",
        submittedAt: "2026-12-20T10:00:00.000Z",
        kindId: "custom",
        kindTitle: "Custom Builder",
        selectedPaperLabel: "Algorithms Mix",
        durationMinutes: 30,
        score: 4,
        maxScore: 4,
        attempted: 2,
        correct: 2,
        incorrect: 0,
        unanswered: 0,
        bonus: 0,
        correctQuestions: [
          { questionUid: "cs:10", label: "CS-1", section: "CS", orderIndex: 1, type: "NAT", marks: 2, scoreDelta: 2, timeSpentSeconds: 50 },
          { questionUid: "cs:11", label: "CS-2", section: "CS", orderIndex: 2, type: "NAT", marks: 2, scoreDelta: 2, timeSpentSeconds: 40 },
        ],
        incorrectQuestions: [],
        unansweredQuestions: [],
        bonusQuestions: [],
      },
    ]);

    render(<MockHistoryPanel onStartMockTest={vi.fn()} />);

    // Accuracy Trend chart appears when >= 2 attempts exist
    expect(screen.getByTestId("mock-accuracy-trend-chart")).toBeTruthy();
    expect(screen.getByText("Accuracy Trend")).toBeTruthy();

    // Collapsed attempt header + Accuracy Trend chart header both display 33.3%
    expect(screen.getAllByText("33.3%").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("-0.67")).toBeTruthy();
    expect(screen.getByText("100%")).toBeTruthy();

    // Expand latest attempt and verify non-repetitive summary + collapsible type breakdown table + TopicPerformanceMap
    fireEvent.click(screen.getByText("Past Papers - GATE CSE 2024"));
    expect(screen.getByTestId("mock-type-breakdown")).toBeTruthy();
    expect(screen.queryByTestId("type-breakdown-row-MCQ")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Expand Performance by Question Type" }));
    expect(screen.getByTestId("type-breakdown-row-MCQ").textContent).toContain("-0.67");
    expect(screen.getByTestId("type-breakdown-row-MSQ").textContent).toContain("0%");
    expect(screen.getByText("+2 earned")).toBeTruthy();
    expect(screen.getByTestId("topic-performance-map")).toBeTruthy();

    // Subject cards start collapsed by default; expand General Aptitude then click GA-1 (correct) pill
    expect(screen.queryByTestId("topic-pill-ga:1")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Expand General Aptitude" }));
    fireEvent.click(screen.getByTestId("topic-pill-ga:1"));
    expect(screen.getByTestId("outcome-row-ga:1")).toBeTruthy();
  });

  test("shows warning confirmation dialog before deleting an attempt and enqueues cloud sync on confirm", () => {
    const attemptKeep = {
      id: "attempt-keep",
      submittedAt: "2026-12-23T20:06:44.325Z",
      kindId: "custom",
      kindTitle: "Custom Builder",
      durationMinutes: 60,
      score: 51,
      maxScore: 94,
      attempted: 56,
      correct: 37,
      incorrect: 19,
      unanswered: 5,
      bonus: 0,
      correctQuestions: [],
      incorrectQuestions: [],
      unansweredQuestions: [],
      bonusQuestions: [],
    };
    const attemptDrop = {
      id: "attempt-drop",
      submittedAt: "2026-12-22T17:37:22.258Z",
      kindId: "custom",
      kindTitle: "Custom Builder",
      durationMinutes: 60,
      score: 0,
      maxScore: 96,
      attempted: 0,
      correct: 0,
      incorrect: 0,
      unanswered: 61,
      bonus: 0,
      correctQuestions: [],
      incorrectQuestions: [],
      unansweredQuestions: [],
      bonusQuestions: [],
    };

    mockReadHistory.mockReturnValue([attemptKeep, attemptDrop]);
    mockDeleteHistoryEntry.mockImplementation(() => {
      mockReadHistory.mockReturnValue([attemptKeep]);
      return {
        deleted: true,
        history: [attemptKeep],
        removals: ["attempt-drop"],
      };
    });

    const eventListener = vi.fn();
    window.addEventListener("gateqa:mock-history-updated", eventListener);

    try {
      render(<MockHistoryPanel onStartMockTest={vi.fn()} />);

      // Open dialog via delete button on attempt-drop (should NOT expand the card)
      fireEvent.click(screen.getByTestId("history-delete-attempt-drop"));
      expect(screen.getByTestId("delete-mock-confirm-dialog")).toBeTruthy();
      expect(screen.getByText(/This action cannot be undone/i)).toBeTruthy();
      expect(mockDeleteHistoryEntry).not.toHaveBeenCalled();

      // Cancel closes dialog without deleting
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.queryByTestId("delete-mock-confirm-dialog")).toBeNull();
      expect(mockDeleteHistoryEntry).not.toHaveBeenCalled();

      // Re-open and Escape closes dialog
      fireEvent.click(screen.getByTestId("history-delete-attempt-drop"));
      expect(screen.getByTestId("delete-mock-confirm-dialog")).toBeTruthy();
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByTestId("delete-mock-confirm-dialog")).toBeNull();

      // Re-open and confirm permanent deletion
      fireEvent.click(screen.getByTestId("history-delete-attempt-drop"));
      fireEvent.click(screen.getByTestId("confirm-delete-mock-btn"));

      expect(mockDeleteHistoryEntry).toHaveBeenCalledWith("attempt-drop");
      expect(mockEnqueueChange).toHaveBeenCalledWith("MOCK_DELETE", { id: "attempt-drop" });
      expect(eventListener).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId("delete-mock-confirm-dialog")).toBeNull();
      expect(screen.queryByTestId("history-delete-attempt-drop")).toBeNull();
      expect(screen.getByTestId("history-delete-attempt-keep")).toBeTruthy();
    } finally {
      window.removeEventListener("gateqa:mock-history-updated", eventListener);
    }
  });
});

