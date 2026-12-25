/**
 * @vitest-environment jsdom
 */
import React from "react";
import { describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import TopicPerformanceMap from "./TopicPerformanceMap";

describe("TopicPerformanceMap", () => {
  const sampleQuestions = [
    { question_uid: "cs:1", subjectLabel: "Computer Networks", subtopics: [{ label: "TCP Congestion Control" }] },
    { question_uid: "cs:2", subjectLabel: "Computer Networks", subtopics: [{ label: "TCP Congestion Control" }] },
    { question_uid: "cs:3", subjectLabel: "Computer Networks", subtopics: [{ label: "Routing Algorithms" }] },
    { question_uid: "ga:1", subjectLabel: "General Aptitude", subtopics: [{ label: "Verbal Ability" }] },
  ];

  const sampleResults = {
    "cs:1": { section: "CS", orderIndex: 1, type: "MCQ", status: "incorrect", answered: true, correct: false, marks: 2, scoreDelta: -0.6667 },
    "cs:2": { section: "CS", orderIndex: 2, type: "NAT", status: "unanswered", answered: false, correct: false, marks: 2, scoreDelta: 0 },
    "cs:3": { section: "CS", orderIndex: 3, type: "MCQ", status: "correct", answered: true, correct: true, marks: 1, scoreDelta: 1 },
    "ga:1": { section: "GA", orderIndex: 1, type: "MCQ", status: "correct", answered: true, correct: true, marks: 1, scoreDelta: 1 },
  };

  test("renders subject-first headers, color-only pills without symbols, full subtopic text, and accessible tooltips", () => {
    const onSelectQuestion = vi.fn();
    const onPracticeMissed = vi.fn();

    const { container } = render(
      <TopicPerformanceMap
        questions={sampleQuestions}
        perQuestionResult={sampleResults}
        onSelectQuestion={onSelectQuestion}
        onPracticeMissed={onPracticeMissed}
      />
    );

    const map = screen.getByTestId("topic-performance-map");
    expect(map).toBeTruthy();

    // Anti-slop guard: no gradients or glow shadows
    expect(container.innerHTML).not.toMatch(/bg-gradient-|shadow-lg|shadow-xl|animate-bounce/);

    // Subjects start collapsed by default
    const cnCard = screen.getByTestId("topic-subject-computer-networks");
    expect(within(cnCard).getByText("Computer Networks")).toBeTruthy();
    expect(screen.queryByText("TCP Congestion Control")).toBeNull();

    // Expand subject card to view nested subtopics and pills
    fireEvent.click(screen.getByRole("button", { name: "Expand Computer Networks" }));
    expect(within(cnCard).getByText("TCP Congestion Control")).toBeTruthy();
    expect(within(cnCard).getByText("Routing Algorithms")).toBeTruthy();
    expect(within(cnCard).getByText(/Top focus/)).toBeTruthy();
    expect(within(cnCard).getByText("TCP Congestion Control").className).not.toContain("truncate");

    // Color-only pills: no checkmark/cross/circle glyphs inside
    const wrongPill = screen.getByTestId("topic-pill-cs:1");
    expect(wrongPill.textContent.trim()).toBe("CS-1");
    expect(wrongPill.textContent).not.toMatch(/[✓✗◌]/);
    expect(wrongPill.className).toContain("min-h-[36px]");
    expect(wrongPill.getAttribute("aria-label")).toContain("Incorrect");
    expect(wrongPill.getAttribute("aria-label")).toContain("-0.67 marks");

    const skippedPill = screen.getByTestId("topic-pill-cs:2");
    expect(skippedPill.textContent.trim()).toBe("CS-2");
    expect(skippedPill.className).toContain("border-dashed");

    // Click pill invokes jump callback
    fireEvent.click(wrongPill);
    expect(onSelectQuestion).toHaveBeenCalledWith({
      questionUid: "cs:1",
      status: "incorrect",
      label: "CS-1",
    });

    // Subject-level Practice missed invokes missed UIDs
    fireEvent.click(screen.getByTestId("topic-practice-subject-computer-networks"));
    expect(onPracticeMissed).toHaveBeenCalledWith(["cs:1", "cs:2"]);

    // Collapse subject card again
    fireEvent.click(screen.getByRole("button", { name: "Collapse Computer Networks" }));
    expect(screen.queryByText("TCP Congestion Control")).toBeNull();

    // Sort toggle switches to Paper order (GA before CN)
    fireEvent.click(screen.getByTestId("topic-sort-paper"));
    const subjectCards = map.querySelectorAll('[data-testid^="topic-subject-"]');
    expect(subjectCards[0].getAttribute("data-testid")).toBe("topic-subject-general-aptitude");

    // Legend checkboxes filter pills (auto-expands matching subjects; default shows all when expanded)
    fireEvent.click(screen.getByRole("button", { name: "Expand Computer Networks" }));
    expect(screen.getByTestId("topic-pill-cs:1")).toBeTruthy();
    expect(screen.getByTestId("topic-pill-cs:2")).toBeTruthy();
    expect(screen.getByTestId("topic-pill-cs:3")).toBeTruthy();

    fireEvent.click(screen.getByTestId("topic-filter-incorrect"));
    expect(screen.getByTestId("topic-pill-cs:1")).toBeTruthy();
    expect(screen.queryByTestId("topic-pill-cs:2")).toBeNull();
    expect(screen.queryByTestId("topic-pill-cs:3")).toBeNull();

    // Multi-select: adding Skipped shows both incorrect and skipped
    fireEvent.click(screen.getByTestId("topic-filter-unanswered"));
    expect(screen.getByTestId("topic-pill-cs:1")).toBeTruthy();
    expect(screen.getByTestId("topic-pill-cs:2")).toBeTruthy();
    expect(screen.queryByTestId("topic-pill-cs:3")).toBeNull();

    // Clear restores all questions
    fireEvent.click(screen.getByTestId("topic-filter-clear"));
    expect(screen.getByTestId("topic-pill-cs:3")).toBeTruthy();
  });
});

