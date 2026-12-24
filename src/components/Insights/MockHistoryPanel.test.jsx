/**
 * @vitest-environment jsdom
 */
import React from "react";
import { describe, expect, test, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const mockReadHistory = vi.fn(() => []);

vi.mock("../../utils/mockTestHistory", () => ({
  readMockTestHistory: () => mockReadHistory(),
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

    // Collapsed attempt header displays formatted Score, Accuracy, and Negative
    expect(screen.getByText("33.3%")).toBeTruthy();
    expect(screen.getByText("-0.67")).toBeTruthy();
    expect(screen.getByText("100%")).toBeTruthy();

    // Expand latest attempt and verify pills + type breakdown table
    fireEvent.click(screen.getByText("Past Papers - GATE CSE 2024"));
    expect(screen.getByTestId("mock-type-breakdown")).toBeTruthy();
    expect(screen.getByTestId("type-breakdown-row-MCQ").textContent).toContain("-0.67");
    expect(screen.getByTestId("type-breakdown-row-MSQ").textContent).toContain("0%");
    expect(screen.getByText("Earned")).toBeTruthy();
    expect(screen.getAllByText("+2").length).toBeGreaterThan(0);
  });
});

