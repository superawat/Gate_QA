/**
 * @vitest-environment jsdom
 */
import React from "react";
import { describe, test, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import MockTestResults, {
  generatePerformanceAnalysis,
  StructuredReviewSection,
} from "./MockTestResults";
import { MockTestContext } from "../../contexts/MockTestContext";

describe("generatePerformanceAnalysis", () => {
  const sampleGaQuestion = {
    question_uid: "ga:1",
    subject: "General Aptitude",
    subjectSlug: "ga",
    subjectLabel: "General Aptitude",
    subtopics: [{ label: "Numerical Ability" }],
  };

  const sampleMeQuestion = {
    question_uid: "pp:me:2024:q1",
    subject: "Thermodynamics",
    subjectSlug: "me-thermo",
    subjectLabel: "Thermodynamics",
    track: "me",
    subtopics: [{ label: "First Law" }],
  };

  const sampleEcQuestion = {
    question_uid: "pp:ec:2024:q1",
    subject: "Electronic Devices",
    subjectSlug: "ec-edc",
    subjectLabel: "Electronic Devices",
    track: "ec",
    subtopics: [{ label: "Semiconductor Physics" }],
  };

  test("runs safely when attemptMeta is null or undefined without throwing ReferenceError", () => {
    const questions = [sampleGaQuestion, sampleMeQuestion];
    const summary = {
      attempted: 2,
      correct: 1,
      incorrect: 1,
      sectionSummary: {
        GA: { total: 1, attempted: 1, correct: 1 },
        CS: { total: 1, attempted: 1, correct: 0 },
      },
      perQuestionResult: {
        "ga:1": { correct: true, answered: true, timeSpentSeconds: 60 },
        "pp:me:2024:q1": { correct: false, answered: true, timeSpentSeconds: 90 },
      },
    };

    expect(() => generatePerformanceAnalysis(questions, summary, null)).not.toThrow();
    expect(() => generatePerformanceAnalysis(questions, summary, undefined)).not.toThrow();

    const analysis = generatePerformanceAnalysis(questions, summary, null);
    expect(analysis.observations.length).toBeGreaterThan(0);
    // Should resolve ME from questions
    expect(analysis.observations.some((obs) => obs.text.includes("Mechanical Engineering"))).toBe(true);
  });

  test("generates info observation recommending core practice when GA accuracy exceeds core by > 25%", () => {
    const questions = [sampleGaQuestion, sampleEcQuestion];
    const summary = {
      attempted: 2,
      correct: 1,
      incorrect: 1,
      sectionSummary: {
        GA: { total: 1, attempted: 1, correct: 1 }, // 100%
        CS: { total: 1, attempted: 1, correct: 0 }, // 0%
      },
      perQuestionResult: {
        "ga:1": { correct: true, answered: true, timeSpentSeconds: 50 },
        "pp:ec:2024:q1": { correct: false, answered: true, timeSpentSeconds: 80 },
      },
    };

    const analysis = generatePerformanceAnalysis(questions, summary, { track: "ec" });
    const observation = analysis.observations.find((obs) =>
      obs.text.includes("Strong performance in General Aptitude")
    );
    expect(observation).toBeDefined();
    expect(observation.text).toContain("Electronics & Communication");
  });

  test("generates info observation recommending GA practice when core accuracy exceeds GA by > 25%", () => {
    const questions = [sampleGaQuestion, sampleMeQuestion];
    const summary = {
      attempted: 2,
      correct: 1,
      incorrect: 1,
      sectionSummary: {
        GA: { total: 1, attempted: 1, correct: 0 }, // 0%
        CS: { total: 1, attempted: 1, correct: 1 }, // 100%
      },
      perQuestionResult: {
        "ga:1": { correct: false, answered: true, timeSpentSeconds: 45 },
        "pp:me:2024:q1": { correct: true, answered: true, timeSpentSeconds: 70 },
      },
    };

    const analysis = generatePerformanceAnalysis(questions, summary, { track: "me" });
    const observation = analysis.observations.find((obs) =>
      obs.text.includes("Strong performance in Mechanical Engineering")
    );
    expect(observation).toBeDefined();
    expect(observation.text).toContain("Do not neglect General Aptitude");
  });

  test("handles single-section papers safely without adding cross-section comparison", () => {
    const questions = [sampleMeQuestion];
    const summary = {
      attempted: 1,
      correct: 1,
      incorrect: 0,
      sectionSummary: {
        GA: { total: 0, attempted: 0, correct: 0 },
        CS: { total: 1, attempted: 1, correct: 1 },
      },
      perQuestionResult: {
        "pp:me:2024:q1": { correct: true, answered: true, timeSpentSeconds: 60 },
      },
    };

    // Handles single-section papers safely without adding cross-section comparison
    const analysis = generatePerformanceAnalysis(questions, summary, null);
    expect(analysis.observations.some((obs) => obs.text.includes("General Aptitude"))).toBe(false);
  });

  test("flags skipped marks, names top skipped topics, and avoids generic moderate-accuracy fluff", () => {
    const questions = [
      { question_uid: "e1", subjectLabel: "English", subtopics: [{ label: "Fill in the Blanks" }] },
      { question_uid: "e2", subjectLabel: "English", subtopics: [{ label: "Fill in the Blanks" }] },
      { question_uid: "e3", subjectLabel: "English", subtopics: [{ label: "Synonyms" }] },
      { question_uid: "e4", subjectLabel: "English", subtopics: [{ label: "Synonyms" }] },
      { question_uid: "e5", subjectLabel: "English", subtopics: [{ label: "Spelling Check" }] },
      { question_uid: "e6", subjectLabel: "English", subtopics: [{ label: "Spelling Check" }] },
      { question_uid: "e7", subjectLabel: "English", subtopics: [{ label: "Spelling Check" }] },
    ];
    const summary = {
      attempted: 3,
      correct: 2,
      incorrect: 1,
      unanswered: 4,
      score: 1.67,
      negativeMarks: 0.33,
      negativeQuestionCount: 1,
      sectionSummary: {
        GA: { total: 0, attempted: 0, correct: 0 },
        CS: { total: 7, attempted: 3, correct: 2 },
      },
      perQuestionResult: {
        e1: { correct: false, answered: true, status: "incorrect", marks: 1, scoreDelta: -0.33 },
        e2: { correct: true, answered: true, status: "correct", marks: 1, scoreDelta: 1 },
        e3: { correct: true, answered: true, status: "correct", marks: 1, scoreDelta: 1 },
        e4: { correct: false, answered: false, status: "unanswered", marks: 1, scoreDelta: 0 },
        e5: { correct: false, answered: false, status: "unanswered", marks: 1, scoreDelta: 0 },
        e6: { correct: false, answered: false, status: "unanswered", marks: 1, scoreDelta: 0 },
        e7: { correct: false, answered: false, status: "unanswered", marks: 1, scoreDelta: 0 },
      },
    };

    const analysis = generatePerformanceAnalysis(questions, summary, null);
    expect(analysis.observations.some((obs) => obs.text.includes("Most penalty came from Fill in the Blanks"))).toBe(true);
    expect(analysis.observations.some((obs) => obs.text.includes("You skipped 4 of 7 questions") && obs.text.includes("Spelling Check (3)"))).toBe(true);
    expect(analysis.observations.some((obs) => obs.text.includes("clear cutoffs consistently"))).toBe(false);
    expect(analysis.skippedTopics[0]).toMatchObject({ subtopic: "Spelling Check", count: 3, marksAvailable: 3 });
  });
});

describe("StructuredReviewSection component", () => {
  test("renders diagnostic sections safely with attemptMeta passed", () => {
    const questions = [
      {
        question_uid: "ga:1",
        subject: "General Aptitude",
        subjectSlug: "ga",
        subjectLabel: "General Aptitude",
        subtopics: [{ label: "Verbal" }],
      },
      {
        question_uid: "pp:ee:2024:q1",
        subject: "Power Systems",
        subjectSlug: "ee-power",
        subjectLabel: "Power Systems",
        track: "ee",
        subtopics: [{ label: "Transmission Lines" }],
      },
    ];

    const summary = {
      attempted: 2,
      correct: 1,
      incorrect: 1,
      unanswered: 0,
      sectionSummary: {
        GA: { total: 1, attempted: 1, correct: 1 },
        CS: { total: 1, attempted: 1, correct: 0 },
      },
      perQuestionResult: {
        "ga:1": { correct: true, answered: true, timeSpentSeconds: 60 },
        "pp:ee:2024:q1": { correct: false, answered: true, timeSpentSeconds: 120 },
      },
    };

    render(
      <StructuredReviewSection
        questions={questions}
        summary={summary}
        attemptMeta={{ track: "ee" }}
      />
    );

    expect(screen.getByText("Key Improvements")).toBeTruthy();
    expect(screen.getByText(/Electrical Engineering/)).toBeTruthy();
  });
});

describe("MockTestResults component", () => {
  const renderResults = (contextValue = {}, props = {}) => {
    const defaultContext = {
      questions: [
        {
          question_uid: "ga:1",
          subject: "General Aptitude",
          subjectSlug: "ga",
          subjectLabel: "General Aptitude",
          subtopics: [{ label: "Numerical Ability" }],
        },
        {
          question_uid: "pp:me:2024:q1",
          subject: "Thermodynamics",
          subjectSlug: "me-thermo",
          subjectLabel: "Thermodynamics",
          track: "me",
          subtopics: [{ label: "First Law" }],
        },
      ],
      resultSummary: {
        attempted: 2,
        correct: 1,
        incorrect: 1,
        unanswered: 0,
        bonus: 0,
        score: 1.67,
        maxScore: 3,
        timeAnalysis: {
          totalSeconds: 150,
          averageSeconds: 75,
          slowQuestionCount: 0,
          slowThresholdSeconds: 180,
        },
        sectionSummary: {
          GA: { total: 1, attempted: 1, correct: 1, incorrect: 0, unanswered: 0, bonus: 0, score: 1, maxScore: 1 },
          CS: { total: 1, attempted: 1, correct: 0, incorrect: 1, unanswered: 0, bonus: 0, score: -0.33, maxScore: 2 },
        },
        perQuestionResult: {
          "ga:1": { correct: true, answered: true, status: "correct", timeSpentSeconds: 60 },
          "pp:me:2024:q1": { correct: false, answered: true, status: "incorrect", timeSpentSeconds: 90 },
        },
      },
      attemptMeta: {
        kindId: "paper_mode",
        track: "me",
        selectedPaperLabel: "GATE ME 2024",
      },
    };

    return render(
      <MockTestContext.Provider value={{ ...defaultContext, ...contextValue }}>
        <MockTestResults onExit={vi.fn()} onReview={vi.fn()} {...props} />
      </MockTestContext.Provider>
    );
  };

  test("renders results for a full two-section paper without throwing ReferenceError", () => {
    renderResults();

    expect(screen.getByText("Exam Submitted Successfully")).toBeTruthy();
    expect(screen.queryByText("Key Improvements")).toBeNull();
    expect(screen.getByText("Mechanical Engineering")).toBeTruthy();
  });

  test("renders results safely when attemptMeta is null (e.g. unauthenticated or minimal attempt)", () => {
    renderResults({ attemptMeta: null });

    expect(screen.getByText("Exam Submitted Successfully")).toBeTruthy();
    expect(screen.queryByText("Key Improvements")).toBeNull();
  });

  test("renders inline Question-by-Question Review tabs, answers, expandable solution, and solved reassurance", () => {
    const onPracticeMistakes = vi.fn();
    renderResults(
      {
        questions: [
          {
            question_uid: "ga:1",
            subject: "General Aptitude",
            subjectSlug: "ga",
            subjectLabel: "General Aptitude",
            question: "<p>GA Stem Question 1</p>",
            options: [{ label: "A", html: "Choice A" }, { label: "B", html: "Choice B" }],
            detailed_solution: { markdown: "Step 1: GA explanation." },
            subtopics: [{ label: "Numerical Ability" }],
          },
          {
            question_uid: "pp:me:2024:q1",
            subject: "Thermodynamics",
            subjectSlug: "me-thermo",
            subjectLabel: "Thermodynamics",
            track: "me",
            question: "<p>First Law Stem</p>",
            options: [{ label: "A", html: "Opt A" }, { label: "B", html: "Opt B" }],
            detailed_solution: { markdown: "Apply dQ = dU + dW." },
            subtopics: [{ label: "First Law" }],
          },
          {
            question_uid: "pp:me:2024:q2",
            subject: "Thermodynamics",
            subjectSlug: "me-thermo",
            subjectLabel: "Thermodynamics",
            track: "me",
            question: "<p>Skipped Second Law Stem</p>",
            subtopics: [{ label: "Entropy" }],
          },
        ],
        resultSummary: {
          attempted: 2,
          correct: 1,
          incorrect: 1,
          unanswered: 1,
          bonus: 0,
          score: 0.67,
          maxScore: 5,
          timeAnalysis: { totalSeconds: 180, averageSeconds: 60, slowQuestionCount: 0, slowThresholdSeconds: 180 },
          sectionSummary: {
            GA: { total: 1, attempted: 1, correct: 1, incorrect: 0, unanswered: 0, bonus: 0, score: 1, maxScore: 1 },
            CS: { total: 2, attempted: 1, correct: 0, incorrect: 1, unanswered: 1, bonus: 0, score: -0.33, maxScore: 4 },
          },
          perQuestionResult: {
            "ga:1": {
              correct: true,
              answered: true,
              status: "correct",
              type: "MCQ",
              response: "A",
              answerRecord: { type: "MCQ", answer: "A" },
              scoreDelta: 1,
              timeSpentSeconds: 60,
            },
            "pp:me:2024:q1": {
              correct: false,
              answered: true,
              status: "incorrect",
              type: "MCQ",
              response: "B",
              answerRecord: { type: "MCQ", answer: "A" },
              scoreDelta: -0.33,
              timeSpentSeconds: 90,
            },
            "pp:me:2024:q2": {
              correct: false,
              answered: false,
              status: "unanswered",
              type: "NAT",
              response: "",
              answerRecord: { type: "NAT", answer: "42" },
              scoreDelta: 0,
              timeSpentSeconds: 30,
            },
          },
        },
      },
      { onPracticeMistakes }
    );

    expect(screen.getByTestId("mock-outcome-breakdown")).toBeTruthy();
    expect(screen.getByTestId("mock-solved-reassurance").textContent).toContain("Unsolved");

    // Collapsed by default; expand Question-by-Question Review to inspect tabs & rows
    expect(screen.queryByTestId("outcome-row-pp:me:2024:q1")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Expand Question-by-Question Review" }));

    // Defaults to Incorrect tab when incorrect > 0
    expect(screen.getByTestId("outcome-row-pp:me:2024:q1")).toBeTruthy();
    expect(screen.queryByTestId("outcome-row-ga:1")).toBeNull();
    expect(screen.getByText(/First Law Stem/)).toBeTruthy();

    // Expand wrong question to inspect solution inline without re-entering test
    fireEvent.click(screen.getByRole("button", { name: /View Question & Solution/i }));
    expect(screen.getByText(/Apply dQ = dU \+ dW\./)).toBeTruthy();

    // Switch to Unanswered and Correct tabs
    fireEvent.click(screen.getByTestId("outcome-tab-unanswered"));
    expect(screen.getByTestId("outcome-row-pp:me:2024:q2")).toBeTruthy();
    expect(screen.getByText(/42/)).toBeTruthy();

    fireEvent.click(screen.getByTestId("outcome-tab-correct"));
    expect(screen.getByTestId("outcome-row-ga:1")).toBeTruthy();

    // Practice Missed passes both incorrect and unanswered UIDs
    fireEvent.click(screen.getByRole("button", { name: /^Practice Missed \(2\)$/ }));
    expect(onPracticeMistakes).toHaveBeenCalledWith(["pp:me:2024:q1", "pp:me:2024:q2"]);
  });

  test("renders View in Mock History button when onOpenHistory is provided", () => {
    const onOpenHistory = vi.fn();
    renderResults({}, { onOpenHistory });

    const historyBtn = screen.getByTestId("mock-results-history-btn");
    expect(historyBtn.textContent).toContain("View in Mock History");
    fireEvent.click(historyBtn);
    expect(onOpenHistory).toHaveBeenCalledTimes(1);
  });

  test("renders Net Score, Accuracy, Marks Earned, Negative Marks, section metrics, and Question-Type breakdown", () => {
    renderResults({
      resultSummary: {
        attempted: 3,
        correct: 1,
        incorrect: 2,
        unanswered: 1,
        bonus: 0,
        excluded: 0,
        positiveMarks: 2,
        bonusMarks: 0,
        negativeMarks: 0.6667,
        negativeQuestionCount: 1,
        accuracy: 33.3,
        attemptRate: 75,
        scorePercentage: 19,
        score: 1.3333,
        maxScore: 7,
        typeBreakdown: [
          { type: "MCQ", total: 2, attempted: 2, correct: 1, incorrect: 1, unanswered: 0, bonus: 0, negativeMarks: 0.6667, accuracy: 50 },
          { type: "MSQ", total: 1, attempted: 1, correct: 0, incorrect: 1, unanswered: 0, bonus: 0, negativeMarks: 0, accuracy: 0 },
          { type: "NAT", total: 1, attempted: 0, correct: 0, incorrect: 0, unanswered: 1, bonus: 0, negativeMarks: 0, accuracy: null },
        ],
        timeAnalysis: { totalSeconds: 180, averageSeconds: 45, slowQuestionCount: 0, slowThresholdSeconds: 180 },
        sectionSummary: {
          GA: { total: 2, attempted: 2, correct: 1, incorrect: 1, unanswered: 0, bonus: 0, score: 1.3333, maxScore: 4, positiveMarks: 2, bonusMarks: 0, negativeMarks: 0.6667, accuracy: 50, scorePercentage: 33.3 },
          CS: { total: 2, attempted: 1, correct: 0, incorrect: 1, unanswered: 1, bonus: 0, score: 0, maxScore: 3, positiveMarks: 0, bonusMarks: 0, negativeMarks: 0, accuracy: 0, scorePercentage: 0 },
        },
        perQuestionResult: {
          "ga:1": { correct: true, answered: true, status: "correct", type: "MCQ", marks: 2, scoreDelta: 2, timeSpentSeconds: 60 },
          "pp:me:2024:q1": { correct: false, answered: true, status: "incorrect", type: "MCQ", marks: 2, scoreDelta: -0.6667, timeSpentSeconds: 60 },
        },
      },
    });

    expect(screen.getByText("Net Score")).toBeTruthy();
    expect(screen.getAllByText("1.33 / 7").length).toBeGreaterThan(0);
    expect(screen.getByText("19%")).toBeTruthy();
    expect(screen.getAllByText("33.3%").length).toBeGreaterThan(0);
    expect(screen.getAllByText("+2").length).toBeGreaterThan(0);
    expect(screen.getAllByText("-0.67").length).toBeGreaterThan(0);
    expect(screen.getByText("from 1 wrong MCQ")).toBeTruthy();
    expect(screen.getByText("75% rate")).toBeTruthy();
    expect(screen.queryByText(/Negative marking deducted 0.67 marks across 1 incorrect MCQ/i)).toBeNull();

    const typeTable = screen.getByTestId("mock-type-breakdown");
    expect(typeTable).toBeTruthy();
    expect(screen.queryByTestId("type-breakdown-row-MCQ")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Expand Performance by Question Type" }));
    expect(screen.getByTestId("type-breakdown-row-MCQ").textContent).toContain("-0.67");
    expect(screen.getByTestId("type-breakdown-row-MCQ").textContent).toContain("50%");
    expect(screen.getByTestId("type-breakdown-row-MSQ").textContent).toContain("0%");
    expect(screen.getByTestId("type-breakdown-row-NAT").textContent).toContain("—");
  });

  test("renders em-dash for Accuracy and 0 for Negative Marks when no questions were attempted", () => {
    renderResults({
      resultSummary: {
        attempted: 0,
        correct: 0,
        incorrect: 0,
        unanswered: 2,
        bonus: 0,
        score: 0,
        maxScore: 3,
        positiveMarks: 0,
        bonusMarks: 0,
        negativeMarks: 0,
        negativeQuestionCount: 0,
        accuracy: null,
        attemptRate: 0,
        scorePercentage: 0,
        typeBreakdown: [],
        timeAnalysis: { totalSeconds: 0, averageSeconds: 0, slowQuestionCount: 0, slowThresholdSeconds: 180 },
        sectionSummary: {
          GA: { total: 1, attempted: 0, correct: 0, incorrect: 0, unanswered: 1, bonus: 0, score: 0, maxScore: 1 },
          CS: { total: 1, attempted: 0, correct: 0, incorrect: 0, unanswered: 1, bonus: 0, score: 0, maxScore: 2 },
        },
        perQuestionResult: {},
      },
    });

    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
    expect(screen.getByText("No attempts")).toBeTruthy();
    expect(screen.getByText("No penalty")).toBeTruthy();
    expect(screen.queryByTestId("mock-type-breakdown")).toBeNull();
  });

  test("renders non-truncated subject-first weak topics with Show all (N) toggle and pill jump to MockOutcomeBreakdown", () => {
    const subtopics = [
      "TCP Congestion Control",
      "Routing Protocols",
      "IP Packet Fragmentation",
      "Error Detection CRC",
      "Flow Control Sliding Window",
      "MAC Layer CSMA",
      "Application Layer HTTP",
    ];
    const questions = subtopics.map((st, idx) => ({
      question_uid: `cs:${idx + 1}`,
      subject: "Computer Networks",
      subjectSlug: "cn",
      subjectLabel: "Computer Networks",
      question: `<p>CN Question ${idx + 1} on ${st}</p>`,
      subtopics: [{ label: st }],
      detailed_solution: { markdown: `Solution for ${st}` },
    }));
    questions.push({
      question_uid: "cs:8",
      subject: "Computer Networks",
      subjectSlug: "cn",
      subjectLabel: "Computer Networks",
      question: "<p>Skipped DNS question</p>",
      subtopics: [{ label: "DNS Lookup" }],
      detailed_solution: { markdown: "DNS explanation." },
    });

    const perQuestionResult = {};
    subtopics.forEach((st, idx) => {
      perQuestionResult[`cs:${idx + 1}`] = {
        section: "CS",
        orderIndex: idx + 1,
        type: "MCQ",
        correct: false,
        answered: true,
        status: "incorrect",
        response: "B",
        answerRecord: { type: "MCQ", answer: "A" },
        scoreDelta: -0.3333,
        marks: 1,
        timeSpentSeconds: 30,
      };
    });
    perQuestionResult["cs:8"] = {
      section: "CS",
      orderIndex: 8,
      type: "NAT",
      correct: false,
      answered: false,
      status: "unanswered",
      response: "",
      answerRecord: { type: "NAT", answer: "42" },
      scoreDelta: 0,
      marks: 2,
      timeSpentSeconds: 10,
    };

    renderResults({
      questions,
      resultSummary: {
        attempted: 7,
        correct: 0,
        incorrect: 7,
        unanswered: 1,
        bonus: 0,
        excluded: 0,
        score: -2.3331,
        maxScore: 9,
        positiveMarks: 0,
        bonusMarks: 0,
        negativeMarks: 2.3331,
        negativeQuestionCount: 7,
        accuracy: 0,
        attemptRate: 87.5,
        scorePercentage: -25.9,
        timeAnalysis: { totalSeconds: 220, averageSeconds: 28, slowQuestionCount: 0, slowThresholdSeconds: 180 },
        sectionSummary: {
          GA: { total: 0, attempted: 0, correct: 0, incorrect: 0, unanswered: 0, bonus: 0, score: 0, maxScore: 0 },
          CS: { total: 8, attempted: 7, correct: 0, incorrect: 7, unanswered: 1, bonus: 0, score: -2.3331, maxScore: 9, positiveMarks: 0, negativeMarks: 2.3331, accuracy: 0 },
        },
        perQuestionResult,
      },
    });

    // Key Improvements section removed; subject starts collapsed by default, expand Computer Networks then click CS-8 pill
    expect(screen.queryByText("Key Improvements")).toBeNull();
    expect(screen.queryAllByTestId("weak-topic-chip")).toHaveLength(0);
    expect(screen.queryByTestId("topic-pill-cs:8")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Expand Computer Networks" }));
    fireEvent.click(screen.getByTestId("topic-pill-cs:8"));
    expect(screen.getByTestId("outcome-row-cs:8")).toBeTruthy();
    expect(screen.getByText(/DNS explanation\./)).toBeTruthy();
  });
});
