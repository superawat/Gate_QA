/**
 * @vitest-environment jsdom
 */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import MockTestQuestion from "./MockTestQuestion";
import * as hydrateHelper from "../../utils/hydrateQuestionDetail";

let mockContextValue = null;

vi.mock("../../contexts/MockTestContext", () => ({
  useMockTest: () => mockContextValue,
}));

vi.mock("../Math/MathRuntime", () => ({
  MathContent: ({ children, dynamic, className }) => (
    <div data-mathjax="true" data-dynamic={String(!!dynamic)} className={className}>
      {children}
    </div>
  ),
}));

const baseMcqQuestion = {
  question_uid: "go:111",
  title: "Sample",
  subject: "General Aptitude",
  question: "<p>Sample question stem</p>",
  options: ["First option", "Second option", "Third option", "Fourth option"],
  normalizedOptions: [
    { label: "A", text: "First option", html: "First option" },
    { label: "B", text: "Second option", html: "Second option" },
    { label: "C", text: "Third option", html: "Third option" },
    { label: "D", text: "Fourth option", html: "Fourth option" },
  ],
};

const baseMsqQuestion = {
  question_uid: "go:222",
  title: "MSQ Sample",
  subject: "Computer Science",
  question: "<p>MSQ question stem</p>",
  options: ["Option A", "Option B", "Option C", "Option D"],
  normalizedOptions: [
    { label: "A", text: "Option A", html: "Option A" },
    { label: "B", text: "Option B", html: "Option B" },
    { label: "C", text: "Option C", html: "Option C" },
    { label: "D", text: "Option D", html: "Option D" },
  ],
};

const baseNatQuestion = {
  question_uid: "go:333",
  title: "NAT Sample",
  subject: "Computer Science",
  question: "<p>NAT question stem</p>",
  options: [],
};

describe("MockTestQuestion", () => {
  beforeEach(() => {
    mockContextValue = {
      currentQuestion: { ...baseMcqQuestion },
      currentQuestionMeta: {
        questionUid: "go:111",
        section: "GA",
        type: "MCQ",
        marks: 1,
        negativeMarks: 0.3333333333,
      },
      currentQuestionResult: null,
      currentSection: "GA",
      currentSectionIndex: 0,
      sectionQuestionUids: { GA: ["go:111"], CS: [] },
      responses: { "go:111": "A" },
      saveResponse: vi.fn(),
    };
  });

  test("renders question metadata from currentQuestionMeta instead of raw question fields", () => {
    const { container } = render(<MockTestQuestion isReviewPhase={false} />);

    expect(screen.getByText("MCQ")).toBeTruthy();
    const metaRow = container.querySelector(".mocktest-meta-row");
    expect(metaRow.textContent).toContain("Marks for correct answer: 1");
    expect(metaRow.textContent).toContain("Negative Marks: 1/3");
  });

  test("renders the numeric-output incident as an MCQ with selectable A-D options", () => {
    mockContextValue.currentQuestion = {
      ...baseMcqQuestion,
      question_uid: "go:422894",
      type: "MCQ",
      title: "GATE CSE 2024 | Set 2 | Question: 3",
      tags: ["numerical-answers", "multiple-selects", "output"],
      question: "<p>Which option is the correct program output?</p>",
      options: [
        { label: "A", text: "20101020" },
        { label: "B", text: "10202010" },
        { label: "C", text: "20102010" },
        { label: "D", text: "10201020" },
      ],
      normalizedOptions: [
        { label: "A", text: "20101020", html: "20101020" },
        { label: "B", text: "10202010", html: "10202010" },
        { label: "C", text: "20102010", html: "20102010" },
        { label: "D", text: "10201020", html: "10201020" },
      ],
    };
    mockContextValue.currentQuestionMeta = {
      questionUid: "go:422894",
      section: "CS",
      type: "MCQ",
      marks: 1,
      negativeMarks: 0.3333333333,
    };

    render(<MockTestQuestion isReviewPhase={false} />);

    expect(screen.getByText("MCQ")).toBeTruthy();
    expect(screen.getByTestId("mock-option-selector-A")).toBeTruthy();
    expect(screen.getByText("20101020")).toBeTruthy();
    expect(screen.queryByTestId("mock-nat-input")).toBeNull();
  });

  test("shows choices but disables scoring controls when explicit type metadata conflicts", () => {
    mockContextValue.currentQuestion = {
      ...baseMcqQuestion,
      type: "NAT",
    };

    render(<MockTestQuestion isReviewPhase={false} />);

    expect(screen.getByRole("alert").textContent).toContain("excluded from scoring");
    expect(screen.getByTestId("mock-options-display").textContent).toContain("First option");
    expect(screen.queryByTestId("mock-option-selector-A")).toBeNull();
    expect(screen.queryByTestId("mock-nat-input")).toBeNull();
  });

  test("strips embedded option lists from the mock question stem", () => {
    mockContextValue.currentQuestion = {
      ...baseMcqQuestion,
      question: `
        <p>Sample question stem</p>
        <ol style="list-style-type: upper-alpha;">
          <li>First option</li>
          <li>Second option</li>
          <li>Third option</li>
          <li>Fourth option</li>
        </ol>
      `,
    };

    const { container } = render(<MockTestQuestion isReviewPhase={false} />);

    const stem = container.querySelector(".mocktest-question-stem");
    expect(stem.textContent).toContain("Sample question stem");
    expect(stem.textContent).not.toContain("First option");
    expect(screen.getByText("First option")).toBeTruthy();
  });

  test("renders embedded visual option content when no separate options array exists", () => {
    mockContextValue.currentQuestion = {
      ...baseMcqQuestion,
      options: [],
      normalizedOptions: [
        { label: "A", text: "Diagram A", html: '<img src="/Gate_QA/question-images/a.webp" alt="Diagram A">' },
        { label: "B", text: "Diagram B", html: '<img src="/Gate_QA/question-images/b.webp" alt="Diagram B">' },
        { label: "C", text: "Diagram C", html: '<img src="/Gate_QA/question-images/c.webp" alt="Diagram C">' },
        { label: "D", text: "Diagram D", html: '<img src="/Gate_QA/question-images/d.webp" alt="Diagram D">' },
      ],
      question: `
        <p>Choose the matching diagram.</p>
        <ol style="list-style-type: upper-alpha;">
          <li><img src="/Gate_QA/question-images/a.webp" alt="Diagram A"></li>
          <li><img src="/Gate_QA/question-images/b.webp" alt="Diagram B"></li>
          <li><img src="/Gate_QA/question-images/c.webp" alt="Diagram C"></li>
          <li><img src="/Gate_QA/question-images/d.webp" alt="Diagram D"></li>
        </ol>
      `,
    };

    const { container } = render(<MockTestQuestion isReviewPhase={false} />);

    const stem = container.querySelector(".mocktest-question-stem");
    expect(stem.textContent).toContain("Choose the matching diagram.");
    expect(stem.querySelector("img")).toBeFalsy();

    const optionImages = container.querySelectorAll(".mock-option-text img");
    expect(optionImages.length).toBe(4);
    expect(optionImages[0].getAttribute("src")).toBe("/question-images/a.webp");
  });

  test("normalizes paragraph-labeled options without duplicating them in the stem", () => {
    mockContextValue.currentQuestion = {
      ...baseMcqQuestion,
      options: [],
      normalizedOptions: [],
      question: `
        <p>Choose the largest floating-point number among the following options.</p>
        <p>A. Small value</p>
        <p>B. Largest value</p>
        <p>C. Not a number</p>
        <p>D. Tiny value</p>
      `,
    };

    const { container } = render(<MockTestQuestion isReviewPhase={false} />);

    const stem = container.querySelector(".mocktest-question-stem");
    expect(stem.textContent).toContain("Choose the largest floating-point number");
    expect(stem.textContent).not.toContain("Largest value");
    expect(screen.getByText("Largest value")).toBeTruthy();
    expect(screen.getByTestId("mock-option-selector-B")).toBeTruthy();
  });

  test("renders NAT input and clears through Clear All", () => {
    mockContextValue.currentQuestion = { ...baseNatQuestion };
    mockContextValue.currentQuestionMeta = {
      questionUid: "go:333",
      section: "CS",
      type: "NAT",
      marks: 2,
      negativeMarks: 0,
    };
    mockContextValue.currentSection = "CS";
    mockContextValue.sectionQuestionUids = { GA: [], CS: ["go:333"] };
    mockContextValue.responses = {};

    render(<MockTestQuestion isReviewPhase={false} />);

    const input = screen.getByTestId("mock-nat-input");
    fireEvent.change(input, { target: { value: "42.5" } });
    expect(mockContextValue.saveResponse).toHaveBeenCalledWith("go:333", "42.5");

    fireEvent.click(screen.getByRole("button", { name: "Clear All" }));
    expect(mockContextValue.saveResponse).toHaveBeenCalledWith("go:333", "");
  });

  test("renders MSQ with checkboxes and option text", () => {
    mockContextValue.currentQuestion = { ...baseMsqQuestion };
    mockContextValue.currentQuestionMeta = {
      questionUid: "go:222",
      section: "CS",
      type: "MSQ",
      marks: 2,
      negativeMarks: 0,
    };
    mockContextValue.currentSection = "CS";
    mockContextValue.sectionQuestionUids = { GA: [], CS: ["go:222"] };
    mockContextValue.responses = { "go:222": ["B"] };

    render(<MockTestQuestion isReviewPhase={false} />);

    expect(screen.getByText(/Option B/)).toBeTruthy();
    expect(screen.getByText(/B\./)).toBeTruthy();

    const selectorB = screen.getByTestId("mock-option-selector-B");
    expect(selectorB.querySelector('input[type="checkbox"]')).toBeTruthy();
  });

  test("review mode shows verdict, expected NAT answer, and score delta from currentQuestionResult", () => {
    mockContextValue.currentQuestion = { ...baseNatQuestion };
    mockContextValue.currentQuestionMeta = {
      questionUid: "go:333",
      section: "CS",
      type: "NAT",
      marks: 2,
      negativeMarks: 0,
    };
    mockContextValue.currentQuestionResult = {
      questionUid: "go:333",
      status: "correct",
      scoreDelta: 2,
      response: "42",
      timeSpentSeconds: 181,
      timeExceededThreshold: true,
      answerRecord: {
        type: "NAT",
        answer: "42",
        tolerance: { abs: 0.01 },
      },
    };
    mockContextValue.currentSection = "CS";
    mockContextValue.sectionQuestionUids = { GA: [], CS: ["go:333"] };
    mockContextValue.responses = { "go:333": "42" };

    render(<MockTestQuestion isReviewPhase />);

    expect(screen.getByText("Correct")).toBeTruthy();
    expect(screen.getByText(/Expected answer: 42 \(\+\/- 0.01\)/)).toBeTruthy();
    expect(screen.getByText("Score change: +2")).toBeTruthy();
    expect(screen.getByText("Time spent: 3m 01s (over 3 min)")).toBeTruthy();
  });

  test("renders legacy subjective prompts as auto-awarded in mock mode", () => {
    mockContextValue.currentQuestion = {
      question_uid: "go:legacy",
      title: "Legacy subjective sample",
      subject: "Computer Science",
      question: "<p>Design the required circuit.</p>",
      options: [],
    };
    mockContextValue.currentQuestionMeta = {
      questionUid: "go:legacy",
      section: "CS",
      type: "SUBJECTIVE",
      marks: 2,
      negativeMarks: 0,
      autoAwarded: true,
    };
    mockContextValue.currentSection = "CS";
    mockContextValue.sectionQuestionUids = { GA: [], CS: ["go:legacy"] };
    mockContextValue.responses = {};

    render(<MockTestQuestion isReviewPhase={false} />);

    expect(screen.getByText("SUBJECTIVE")).toBeTruthy();
    expect(screen.getByText(/legacy subjective prompt is awarded automatically/i)).toBeTruthy();
  });

  test("review mode highlights correct and incorrect MCQ options from result data", () => {
    mockContextValue.currentQuestionResult = {
      questionUid: "go:111",
      status: "incorrect",
      scoreDelta: -0.3333333333,
      response: "A",
      answerRecord: {
        type: "MCQ",
        answer: "B",
      },
    };

    render(<MockTestQuestion isReviewPhase />);

    expect(screen.getByText("Incorrect")).toBeTruthy();
    expect(screen.getByText("Score change: -0.3333333333")).toBeTruthy();
    expect(screen.getByTestId("mock-option-selector-B").className).toContain("border-[#1e8f3f]");
    expect(screen.getByTestId("mock-option-selector-A").className).toContain("border-[#cc5d5d]");
  });

  test("renders True/False options for NAT question tagged true-false", () => {
    mockContextValue.currentQuestion = {
      ...baseNatQuestion,
      tags: ["true-false"],
    };
    mockContextValue.currentQuestionMeta = {
      questionUid: "go:333",
      section: "CS",
      type: "NAT",
      marks: 1,
      negativeMarks: 0,
    };
    mockContextValue.currentSection = "CS";
    mockContextValue.sectionQuestionUids = { GA: [], CS: ["go:333"] };
    mockContextValue.responses = { "go:333": "1" };

    render(<MockTestQuestion isReviewPhase={false} />);

    expect(screen.getByText("NAT")).toBeTruthy();
    expect(screen.queryByTestId("mock-nat-input")).toBeNull();
    expect(screen.getByTestId("mock-nat-tf-TRUE")).toBeTruthy();
    expect(screen.getByTestId("mock-nat-tf-FALSE")).toBeTruthy();

    const trueSelector = screen.getByTestId("mock-nat-tf-TRUE");
    const trueInput = trueSelector.querySelector('input[type="radio"]');
    expect(trueInput.checked).toBe(true);

    const falseSelector = screen.getByTestId("mock-nat-tf-FALSE");
    fireEvent.click(falseSelector);
    expect(mockContextValue.saveResponse).toHaveBeenCalledWith("go:333", "0");
  });

  test("detects legacy true-false NAT questions from the stem when tags are missing", () => {
    mockContextValue.currentQuestion = {
      ...baseNatQuestion,
      question: "State whether the following statements are TRUE or FALSE:<br/><br/>Regularity is preserved under the operation of string reversal.",
      tags: [],
    };
    mockContextValue.currentQuestionMeta = {
      questionUid: "go:80589",
      section: "CS",
      type: "NAT",
      marks: 2,
      negativeMarks: 0,
    };
    mockContextValue.currentSection = "CS";
    mockContextValue.sectionQuestionUids = { GA: [], CS: ["go:80589"] };
    mockContextValue.responses = {};

    render(<MockTestQuestion isReviewPhase={false} />);

    expect(screen.getByText("NAT")).toBeTruthy();
    expect(screen.queryByTestId("mock-nat-input")).toBeNull();
    expect(screen.getByTestId("mock-nat-tf-TRUE")).toBeTruthy();
    expect(screen.getByTestId("mock-nat-tf-FALSE")).toBeTruthy();
  });

  test("review mode shows TRUE/FALSE for expected and actual answers on true-false NAT question", () => {
    mockContextValue.currentQuestion = {
      ...baseNatQuestion,
      tags: ["true-false"],
    };
    mockContextValue.currentQuestionMeta = {
      questionUid: "go:333",
      section: "CS",
      type: "NAT",
      marks: 1,
      negativeMarks: 0,
    };
    mockContextValue.currentQuestionResult = {
      questionUid: "go:333",
      status: "correct",
      scoreDelta: 1,
      response: "1",
      timeSpentSeconds: 45,
      answerRecord: {
        type: "NAT",
        answer: "1",
      },
    };
    mockContextValue.currentSection = "CS";
    mockContextValue.sectionQuestionUids = { GA: [], CS: ["go:333"] };
    mockContextValue.responses = { "go:333": "1" };

    render(<MockTestQuestion isReviewPhase />);

    expect(screen.getByText("Correct")).toBeTruthy();
    expect(screen.getByText(/Your answer: TRUE/)).toBeTruthy();
    expect(screen.getByText(/Expected answer: TRUE/)).toBeTruthy();
  });

  test("renders standard NAT input and numeric keypad for numeric NAT question like go:1767", () => {
    mockContextValue.currentQuestion = {
      question_uid: "go:1767",
      title: "GATE CSE 2014 Set 1 | Question: 9",
      tags: ["numerical-answers", "machine-instruction"],
      answerMeta: {
        type: "NAT",
        answer: 16383,
        tolerance: { abs: 0.01 },
      },
    };
    mockContextValue.currentQuestionMeta = {
      questionUid: "go:1767",
      section: "CS",
      type: "NAT",
      marks: 2,
      negativeMarks: 0,
    };
    mockContextValue.currentSection = "CS";
    mockContextValue.sectionQuestionUids = { GA: [], CS: ["go:1767"] };
    mockContextValue.responses = {};

    render(<MockTestQuestion isReviewPhase={false} />);

    expect(screen.getByText("NAT")).toBeTruthy();
    expect(screen.getByTestId("mock-nat-input")).toBeTruthy();
    expect(screen.queryByTestId("mock-nat-tf-TRUE")).toBeNull();
    expect(screen.queryByTestId("mock-nat-tf-FALSE")).toBeNull();

    // Verify keypad keys
    expect(screen.getByRole("button", { name: "Backspace" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Clear All" })).toBeTruthy();
  });

  test("clicking diagram in mocktest question stem does not open any modal (lightbox removed)", () => {
    mockContextValue.currentQuestion = {
      question_uid: "isro:cs:2025:q1",
      title: "ISRO CS 2025 | Question 1",
      question: "When a tree given in the diagram is traversed inorder, the order would be<br /><img src=\"/question-images/external/isro/isro_2025_q1.webp\" alt=\"ISRO 2025 Q1 Diagram\" />",
      options: ["A", "B", "C", "D"],
    };
    mockContextValue.currentQuestionMeta = {
      questionUid: "isro:cs:2025:q1",
      section: "CS",
      type: "MCQ",
      marks: 1,
      negativeMarks: 0.33,
    };
    mockContextValue.currentSection = "CS";
    mockContextValue.sectionQuestionUids = { GA: [], CS: ["isro:cs:2025:q1"] };
    mockContextValue.responses = {};

    const { container } = render(<MockTestQuestion isReviewPhase={false} />);
    const htmlBody = container.querySelector(".mocktest-html-body");
    expect(htmlBody).toBeTruthy();

    const img = htmlBody.querySelector("img");
    expect(img).toBeTruthy();

    // No modal should exist — lightbox has been removed
    expect(screen.queryByRole("dialog", { name: /enlarged diagram/i })).toBeNull();

    // Clicking image should NOT open any modal
    fireEvent.click(img);
    expect(screen.queryByRole("dialog", { name: /enlarged diagram/i })).toBeNull();
  });

  test("renders syllabus topic and secondary taxonomy in review phase", () => {
    mockContextValue.currentQuestion = {
      question_uid: "go:333214",
      title: "GATE CSE 2020 | Set 1 | Question: 17",
      question: "<p>Question stem</p>",
      options: [],
      taxonomy: {
        primary: {
          subjectSlug: "engg-math",
          subjectLabel: "Engineering Mathematics",
          subtopicSlug: "probability",
          subtopicLabel: "Probability",
        },
        secondary: [
          {
            subjectSlug: "discrete-math",
            subjectLabel: "Discrete Mathematics",
            subtopicSlug: "relations",
            subtopicLabel: "Relations",
          },
        ],
      },
    };
    mockContextValue.currentQuestionMeta = {
      questionUid: "go:333214",
      section: "CS",
      type: "NAT",
      marks: 2,
      negativeMarks: 0,
    };
    mockContextValue.currentQuestionResult = {
      isCorrect: true,
      marks: 2,
    };
    mockContextValue.currentSection = "CS";
    mockContextValue.sectionQuestionUids = { GA: [], CS: ["go:333214"] };
    mockContextValue.responses = { "go:333214": "0.125" };

    render(<MockTestQuestion isReviewPhase={true} />);

    expect(screen.getByText(/Syllabus Topic:/i)).toBeTruthy();
    expect(screen.getByText(/Engineering Mathematics › Probability/i)).toBeTruthy();
    expect(screen.getByText(/Also: Discrete Mathematics › Relations/i)).toBeTruthy();
  });

  test("renders bonus banner with 0 negative marks for unresolved mock-bonus items and unavailable placeholders", () => {
    mockContextValue.currentQuestion = {
      ...baseMcqQuestion,
      question_uid: "go:unkeyed-slot",
      autoAwarded: true,
      bonusReason: "mock_data_issue",
    };
    mockContextValue.currentQuestionMeta = {
      questionUid: "go:unkeyed-slot",
      section: "GA",
      type: "MCQ",
      marks: 2,
      negativeMarks: 0.67,
      autoAwarded: true,
      bonusReason: "mock_data_issue",
    };

    const { container, rerender } = render(<MockTestQuestion isReviewPhase={false} />);
    expect(screen.getByTestId("mock-bonus-banner").textContent).toContain("unresolved answer key");
    expect(screen.getByTestId("mock-options-display")).toBeTruthy();
    expect(container.querySelector(".mocktest-negative-marks").textContent).toBe("0");

    mockContextValue.currentQuestion = {
      question_uid: "go:missing-shard",
      question: "",
      options: [],
      unavailable: true,
      autoAwarded: true,
      bonusReason: "unavailable",
    };
    mockContextValue.currentQuestionMeta = {
      questionUid: "go:missing-shard",
      section: "CS",
      type: "",
      marks: 1,
      negativeMarks: 0,
      autoAwarded: true,
      bonusReason: "unavailable",
    };

    rerender(<MockTestQuestion isReviewPhase={false} />);
    expect(screen.getByTestId("mock-unavailable-stem")).toBeTruthy();
    expect(screen.getByTestId("mock-bonus-banner").textContent).toContain("could not be loaded");
  });

  test("renders inline DetailedSolutionView and GateOverflow discussion link in review mode without extra fetches when solution is present", () => {
    const hydrateSpy = vi.spyOn(hydrateHelper, "hydrateQuestionDetailForUid");
    mockContextValue.currentQuestion = {
      ...baseMcqQuestion,
      question_uid: "go:777",
      reference_link: "https://gateoverflow.in/777/sample-question",
      detailed_solution: {
        concept: "NAT Header Fields",
        markdown: "### Step 1\nSource IP and Header Checksum are modified.",
      },
    };
    mockContextValue.currentQuestionMeta = {
      questionUid: "go:777",
      section: "CS",
      type: "MCQ",
      marks: 1,
      negativeMarks: 0.3333333333,
    };
    mockContextValue.currentQuestionResult = {
      status: "incorrect",
      scoreDelta: -0.33,
      response: "B",
      answerRecord: { type: "MCQ", answer: "A" },
    };
    mockContextValue.responses = { "go:777": "B" };

    render(<MockTestQuestion isReviewPhase={true} />);

    expect(screen.getByTestId("mock-review-solution-panel")).toBeTruthy();
    expect(screen.getByText(/NAT Header Fields/i)).toBeTruthy();
    expect(screen.getByText(/Source IP and Header Checksum are modified/i)).toBeTruthy();
    const discussionLink = screen.getByRole("link", { name: /discussion/i });
    expect(discussionLink.getAttribute("href")).toBe("https://gateoverflow.in/777/sample-question");
    expect(hydrateSpy).not.toHaveBeenCalled();
    hydrateSpy.mockRestore();
  });

  test("lazily hydrates missing detailed_solution once per UID in review mode", async () => {
    const hydrateSpy = vi
      .spyOn(hydrateHelper, "hydrateQuestionDetailForUid")
      .mockResolvedValue({
        ...baseMcqQuestion,
        question_uid: "go:888",
        detailed_solution: {
          concept: "Lazy Loaded Concept",
          markdown: "Recovered step-by-step derivation.",
        },
      });
    mockContextValue.currentQuestion = {
      ...baseMcqQuestion,
      question_uid: "go:888",
    };
    mockContextValue.currentQuestionMeta = {
      questionUid: "go:888",
      section: "CS",
      type: "MCQ",
      marks: 1,
      negativeMarks: 0.3333333333,
    };
    mockContextValue.currentQuestionResult = {
      status: "correct",
      scoreDelta: 1,
      response: "A",
      answerRecord: { type: "MCQ", answer: "A" },
    };

    render(<MockTestQuestion isReviewPhase={true} />);

    await waitFor(() => {
      expect(screen.getByText(/Lazy Loaded Concept/i)).toBeTruthy();
    });
    expect(screen.getByText(/Recovered step-by-step derivation/i)).toBeTruthy();
    expect(hydrateSpy).toHaveBeenCalledTimes(1);
    hydrateSpy.mockRestore();
  });

  test("hides verdict, answer highlights, and solution in re-attempt mode and writes only to re-attempt handler", () => {
    const onReattemptResponseChange = vi.fn();
    mockContextValue.currentQuestion = {
      ...baseMcqQuestion,
      question_uid: "go:999",
      detailed_solution: {
        concept: "Hidden Concept",
        markdown: "Secret explanation.",
      },
    };
    mockContextValue.currentQuestionMeta = {
      questionUid: "go:999",
      section: "CS",
      type: "MCQ",
      marks: 1,
      negativeMarks: 0.3333333333,
    };
    mockContextValue.currentQuestionResult = {
      status: "incorrect",
      scoreDelta: -0.33,
      response: "B",
      answerRecord: { type: "MCQ", answer: "A" },
    };
    mockContextValue.responses = { "go:999": "B" };

    const { rerender } = render(
      <MockTestQuestion
        isReviewPhase={true}
        isReattemptMode={true}
        reattemptResponse={undefined}
        onReattemptResponseChange={onReattemptResponseChange}
      />
    );

    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByTestId("mock-review-solution-panel")).toBeNull();
    expect(screen.getByTestId("mock-option-selector-A").className).not.toContain("bg-[#eef9f1]");
    expect(screen.getByTestId("mock-option-selector-B").className).not.toContain("bg-[#fff1f1]");

    fireEvent.click(screen.getByTestId("mock-option-selector-C").querySelector("input"));
    expect(onReattemptResponseChange).toHaveBeenCalledWith("go:999", "C");
    expect(mockContextValue.saveResponse).not.toHaveBeenCalled();

    rerender(
      <MockTestQuestion
        isReviewPhase={true}
        isReattemptMode={false}
        reattemptResponse="C"
        onReattemptResponseChange={onReattemptResponseChange}
      />
    );
    expect(screen.getByRole("alert").textContent).toContain("Incorrect");
    expect(screen.getByTestId("mock-review-solution-panel")).toBeTruthy();
    expect(screen.getByTestId("mock-option-selector-A").className).toContain("bg-[#eef9f1]");
    expect(screen.getByTestId("mock-option-selector-B").className).toContain("bg-[#fff1f1]");
  });

  test("makes NAT keypad interactive in re-attempt mode and writes via re-attempt handler", () => {
    const onReattemptResponseChange = vi.fn();
    mockContextValue.currentQuestion = { ...baseNatQuestion, question_uid: "go:nat-re" };
    mockContextValue.currentQuestionMeta = {
      questionUid: "go:nat-re",
      section: "CS",
      type: "NAT",
      marks: 2,
      negativeMarks: 0,
    };
    mockContextValue.currentQuestionResult = {
      status: "incorrect",
      scoreDelta: 0,
      response: "5",
      answerRecord: { type: "NAT", answer: "42" },
    };
    mockContextValue.responses = { "go:nat-re": "5" };

    render(
      <MockTestQuestion
        isReviewPhase={true}
        isReattemptMode={true}
        reattemptResponse="4"
        onReattemptResponseChange={onReattemptResponseChange}
      />
    );

    const input = screen.getByTestId("mock-nat-input");
    expect(input.readOnly).toBe(false);
    expect(input.value).toBe("4");
    fireEvent.change(input, { target: { value: "42" } });
    expect(onReattemptResponseChange).toHaveBeenCalledWith("go:nat-re", "42");
    expect(mockContextValue.saveResponse).not.toHaveBeenCalled();
  });
});

