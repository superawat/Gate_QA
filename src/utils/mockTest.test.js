/**
 * @vitest-environment node
 */
import { describe, expect, test } from "vitest";
import {
  buildMockQuestionResult,
  buildMockResultSummary,
  buildMockTopicBreakdown,
  buildMockTypeBreakdown,
  computeMockMetricsFromAttempt,
  filterMockQuestionsByScope,
  formatMockMarks,
  formatMockNegativeMarks,
  formatMockPercent,
  getMockQuestionSubjectKey,
  getMockQuestionYearSetIdentity,
  formatExpectedAnswer,
  formatMockAttemptTitle,
  formatMockTimeSpent,
  hasMeaningfulResponse,
  isTechnicalMockQuestion,
  MOCK_SLOW_QUESTION_THRESHOLD_SECONDS,
  validateMockQuestionForPool,
  resolveCoreSectionTrack,
  getBranchSectionInfo,
  BRANCH_SECTION_INFO,
} from "./mockTest";

describe("mockTest utilities", () => {
  test("strictly scopes a custom pool to selected subjects and any selected subtopic", () => {
    const questions = [
      { question_uid: "ds:1", subject: "Data Structures", subtopics: [{ slug: "trees" }, { slug: "graphs" }] },
      { question_uid: "os:1", subjectSlug: "operating-system", subtopics: [{ slug: "processes" }] },
      { question_uid: "ga:1", subjectSlug: "ga", subtopics: [{ slug: "probability" }] },
    ];

    expect(filterMockQuestionsByScope(questions, {
      selectedSubjects: ["Data Structures", "ga"],
      selectedSubtopics: ["graphs"],
    }).map((question) => question.question_uid)).toEqual(["ds:1"]);

    expect(filterMockQuestionsByScope(questions, {
      selectedSubjects: ["ga"],
    }).map((question) => question.question_uid)).toEqual(["ga:1"]);
  });

  test("keeps DA subjects distinct from same-named CSE subjects", () => {
    const questions = [
      { question_uid: "go:cse-ga:1", title: "GATE CSE 2024 | Set 1", subjectSlug: "ga", yearSetKey: "2024-s1", tags: ["gatecse-2024", "gateda-2024"] },
      { question_uid: "da:ga:1", title: "GATE DA 2024", subjectSlug: "general-aptitude", yearSetKey: "2024-s1", tags: ["gateda-2024"] },
    ];

    expect(getMockQuestionSubjectKey(questions[0])).toBe("ga");
    expect(getMockQuestionSubjectKey(questions[1])).toBe("da:general-aptitude");
    expect(filterMockQuestionsByScope(questions, {
      selectedSubjects: ["da:general-aptitude"],
    }).map((question) => question.question_uid)).toEqual(["da:ga:1"]);
    expect(getMockQuestionYearSetIdentity(questions[0])).toBe("cse:2024:set-1");
    expect(getMockQuestionYearSetIdentity(questions[1])).toBe("da:2024:set-1");
  });

  test("hasMeaningfulResponse treats empty NAT and MSQ as unanswered", () => {
    expect(hasMeaningfulResponse("", "NAT")).toBe(false);
    expect(hasMeaningfulResponse("   ", "NAT")).toBe(false);
    expect(hasMeaningfulResponse("12.5", "NAT")).toBe(true);
    expect(hasMeaningfulResponse([], "MSQ")).toBe(false);
    expect(hasMeaningfulResponse([""], "MSQ")).toBe(false);
    expect(hasMeaningfulResponse(["A"], "MSQ")).toBe(true);
    expect(hasMeaningfulResponse([], "MULTI_NAT")).toBe(false);
    expect(hasMeaningfulResponse(["3", ""], "MULTI_NAT")).toBe(false);
    expect(hasMeaningfulResponse(["3", "abc"], "MULTI_NAT")).toBe(false);
    expect(hasMeaningfulResponse(["3", "4"], "MULTI_NAT")).toBe(true);
    expect(hasMeaningfulResponse([3, 4], "MULTI_NAT")).toBe(true);
  });

  test("formatExpectedAnswer formats MULTI_NAT answers cleanly", () => {
    expect(formatExpectedAnswer({
      type: "MULTI_NAT",
      answer: [3, 4],
    })).toBe("3, 4");
  });

  test("formatExpectedAnswer includes NAT tolerance details", () => {
    expect(formatExpectedAnswer({
      type: "NAT",
      answer: "42",
      tolerance: { abs: 0.01 },
    })).toBe("42 (+/- 0.01)");
  });

  test("formatMockAttemptTitle prefers customTitle over kindTitle and selectedPaperLabel", () => {
    expect(formatMockAttemptTitle({
      kindTitle: "Custom Builder",
      customTitle: "  DBMS Full Revision #1  ",
      selectedPaperLabel: "Ignored",
    })).toBe("DBMS Full Revision #1");
    expect(formatMockAttemptTitle({
      kindTitle: "Past Paper",
      selectedPaperLabel: "2024 Set 1",
    })).toBe("Past Paper - 2024 Set 1");
    expect(formatMockAttemptTitle({
      kindTitle: "Past Paper",
      selectedPaperLabel: "2024 Set 1",
    }, { separator: " — " })).toBe("Past Paper — 2024 Set 1");
    expect(formatMockAttemptTitle({ kindTitle: "Custom Builder" })).toBe("Custom Builder");
    expect(formatMockAttemptTitle({}, { fallback: "Recent Mock Test" })).toBe("Recent Mock Test");
  });

  test("formatMockTimeSpent renders compact hour, minute, and second labels", () => {
    expect(formatMockTimeSpent(0)).toBe("0s");
    expect(formatMockTimeSpent(65)).toBe("1m 05s");
    expect(formatMockTimeSpent(180)).toBe("3m");
    expect(formatMockTimeSpent(3600)).toBe("1h");
    expect(formatMockTimeSpent(9000)).toBe("2h 30m");
    expect(formatMockTimeSpent(9005)).toBe("2h 30m 05s");
  });

  test("buildMockQuestionResult scores MCQ and NAT correctly", () => {
    expect(buildMockQuestionResult({
      questionMeta: { questionUid: "q1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333 },
      response: "B",
      answerRecord: { type: "MCQ", answer: "B" },
    })).toMatchObject({
      status: "correct",
      correct: true,
      scoreDelta: 1,
    });

    expect(buildMockQuestionResult({
      questionMeta: { questionUid: "q2", section: "CS", type: "NAT", marks: 2, negativeMarks: 0 },
      response: "10.1",
      answerRecord: { type: "NAT", answer: "10", tolerance: { abs: 0.05 } },
    })).toMatchObject({
      status: "incorrect",
      correct: false,
      scoreDelta: 0,
    });
  });

  test("auto-awarded mock questions score without requiring a response", () => {
    const result = buildMockQuestionResult({
      questionMeta: {
        questionUid: "q-bonus",
        section: "CS",
        type: "MARKS_TO_ALL",
        marks: 2,
        negativeMarks: 0,
        autoAwarded: true,
      },
      response: "",
      answerRecord: { type: "MARKS_TO_ALL", answer: null },
    });

    expect(result).toMatchObject({
      status: "bonus",
      answered: false,
      autoAwarded: true,
      scoreDelta: 2,
    });
    expect(formatExpectedAnswer({ type: "MARKS_TO_ALL" })).toBe("Awarded to all");

    expect(buildMockQuestionResult({
      questionMeta: {
        questionUid: "q-subjective",
        section: "CS",
        type: "SUBJECTIVE",
        marks: 2,
        negativeMarks: 0,
        autoAwarded: true,
      },
      response: "",
      answerRecord: { type: "SUBJECTIVE", answer: null },
    })).toMatchObject({
      status: "bonus",
      answered: false,
      autoAwarded: true,
      scoreDelta: 2,
    });
  });

  test("buildMockResultSummary aggregates per-section scoring and unanswered counts", () => {
    const questions = [
      { question_uid: "ga:1" },
      { question_uid: "cs:1" },
      { question_uid: "cs:2" },
    ];
    const questionMetaByUid = {
      "ga:1": { questionUid: "ga:1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333 },
      "cs:1": { questionUid: "cs:1", section: "CS", type: "MSQ", marks: 2, negativeMarks: 0 },
      "cs:2": { questionUid: "cs:2", section: "CS", type: "NAT", marks: 2, negativeMarks: 0 },
    };
    const responses = {
      "ga:1": "A",
      "cs:1": ["A", "C"],
      "cs:2": "",
    };
    const answers = {
      "ga:1": { type: "MCQ", answer: "B" },
      "cs:1": { type: "MSQ", answer: ["A", "C"] },
      "cs:2": { type: "NAT", answer: "5", tolerance: { abs: 0 } },
    };

    const summary = buildMockResultSummary({
      questions,
      responses,
      questionMetaByUid,
      getAnswerRecord: (question) => answers[question.question_uid] || null,
    });

    expect(summary).toMatchObject({
      attempted: 2,
      correct: 1,
      incorrect: 1,
      unanswered: 1,
      score: 1.6667,
      maxScore: 5,
    });
    expect(summary.sectionSummary.GA).toMatchObject({
      total: 1,
      incorrect: 1,
      score: -0.3333,
    });
    expect(summary.sectionSummary.CS).toMatchObject({
      total: 2,
      correct: 1,
      unanswered: 1,
      score: 2,
    });
  });

  test("buildMockResultSummary attaches per-question timing analysis", () => {
    const summary = buildMockResultSummary({
      questions: [
        { question_uid: "ga:1" },
        { question_uid: "cs:1" },
      ],
      questionMetaByUid: {
        "ga:1": { questionUid: "ga:1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333 },
        "cs:1": { questionUid: "cs:1", section: "CS", type: "NAT", marks: 2, negativeMarks: 0 },
      },
      questionTimeSpentByUid: {
        "ga:1": 95,
        "cs:1": MOCK_SLOW_QUESTION_THRESHOLD_SECONDS + 1,
      },
      getAnswerRecord: () => null,
    });

    expect(summary.perQuestionResult["ga:1"]).toMatchObject({
      timeSpentSeconds: 95,
      timeExceededThreshold: false,
    });
    expect(summary.perQuestionResult["cs:1"]).toMatchObject({
      timeSpentSeconds: 181,
      timeExceededThreshold: true,
    });
    expect(summary.timeAnalysis).toMatchObject({
      totalSeconds: 276,
      averageSeconds: 138,
      slowQuestionCount: 1,
      slowThresholdSeconds: MOCK_SLOW_QUESTION_THRESHOLD_SECONDS,
    });
  });

  test("buildMockResultSummary separates auto-awarded questions from attempted counts", () => {
    const summary = buildMockResultSummary({
      questions: [{ question_uid: "bonus:1" }],
      responses: {},
      questionMetaByUid: {
        "bonus:1": {
          questionUid: "bonus:1",
          section: "CS",
          type: "AMBIGUOUS",
          marks: 1,
          negativeMarks: 0,
          autoAwarded: true,
        },
      },
      getAnswerRecord: () => ({ type: "AMBIGUOUS", answer: null }),
    });

    expect(summary).toMatchObject({
      attempted: 0,
      correct: 0,
      incorrect: 0,
      unanswered: 0,
      bonus: 1,
      score: 1,
      maxScore: 1,
    });
    expect(summary.sectionSummary.CS).toMatchObject({
      bonus: 1,
      score: 1,
      maxScore: 1,
    });
  });

  test("missing answer records are preserved in per-question results", () => {
    const summary = buildMockResultSummary({
      questions: [{ question_uid: "q1" }],
      responses: { q1: "A" },
      questionMetaByUid: {
        q1: { questionUid: "q1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333 },
      },
      getAnswerRecord: () => null,
    });

    expect(summary.perQuestionResult.q1.status).toBe("missing_answer");
    expect(summary.incorrect).toBe(1);
  });

  test("validateMockQuestionForPool blocks MCQ/MSQ rows without options", () => {
    const validation = validateMockQuestionForPool({
      question: {
        question_uid: "go:bad",
        question: "<p>Choose the correct statement.</p>",
      },
      questionMeta: {
        questionUid: "go:bad",
        section: "CS",
        type: "MCQ",
        marks: 1,
        scorable: true,
      },
      answerRecord: {
        type: "MCQ",
        answer: "A",
      },
    });

    expect(validation.valid).toBe(false);
    expect(validation.issues).toContain("missing_options");
  });

  test("validateMockQuestionForPool accepts embedded visual options", () => {
    const validation = validateMockQuestionForPool({
      question: {
        question_uid: "go:visual",
        question: `
          <p>Pick the matching graph.</p>
          <ol style="list-style-type: upper-alpha;">
            <li><img src="/Gate_QA/question-images/a.webp" alt="A"></li>
            <li><img src="/Gate_QA/question-images/b.webp" alt="B"></li>
            <li><img src="/Gate_QA/question-images/c.webp" alt="C"></li>
            <li><img src="/Gate_QA/question-images/d.webp" alt="D"></li>
          </ol>
        `,
      },
      questionMeta: {
        questionUid: "go:visual",
        section: "CS",
        type: "MCQ",
        marks: 1,
        scorable: true,
      },
      answerRecord: {
        type: "MCQ",
        answer: "C",
      },
    });

    expect(validation.valid).toBe(true);
    expect(validation.optionCount).toBe(4);
    expect(validation.imageCount).toBe(4);
  });

  test("validateMockQuestionForPool accepts paragraph-labeled embedded options", () => {
    const validation = validateMockQuestionForPool({
      question: {
        question_uid: "go:paragraph-options",
        question: `
          <p>Choose the largest floating-point number among the following options.</p>
          <p>A. Small value</p>
          <p>B. Largest value</p>
          <p>C. Not a number</p>
          <p>D. Tiny value</p>
        `,
      },
      questionMeta: {
        questionUid: "go:paragraph-options",
        section: "CS",
        type: "MCQ",
        marks: 1,
        scorable: true,
      },
      answerRecord: {
        type: "MCQ",
        answer: "B",
      },
    });

    expect(validation.valid).toBe(true);
    expect(validation.optionCount).toBe(4);
    expect(validation.structuredOptionCount).toBe(0);
    expect(validation.embeddedOptionCount).toBe(4);
  });

  test("validateMockQuestionForPool reports mixed structured and embedded options", () => {
    const validation = validateMockQuestionForPool({
      question: {
        question_uid: "go:mixed-options",
        question: `
          <p>Choose the correct option.</p>
          <ol style="list-style-type: upper-alpha;">
            <li>First option</li>
            <li>Second option</li>
            <li>Third option</li>
            <li>Fourth option</li>
          </ol>
        `,
        options: ["First option", "Second option", "Third option", "Fourth option"],
      },
      questionMeta: {
        questionUid: "go:mixed-options",
        section: "CS",
        type: "MCQ",
        marks: 1,
        scorable: true,
      },
      answerRecord: {
        type: "MCQ",
        answer: "A",
      },
    });

    expect(validation.valid).toBe(true);
    expect(validation.hasMixedOptionSources).toBe(true);
  });

  test("defective questions are excluded from scoring without penalty in mock results", () => {
    const questionMeta = {
      questionUid: "go:1376",
      section: "CS",
      type: "MCQ",
      marks: 2,
      negativeMarks: 0.6666666667,
    };
    const answerRecord = {
      type: "MCQ",
      answer: null,
      is_defective: true,
    };

    // Selecting option A
    const resultA = buildMockQuestionResult({
      questionMeta,
      response: "A",
      answerRecord,
    });
    expect(resultA).toMatchObject({
      status: "excluded",
      correct: false,
      scoreDelta: 0,
      marks: 0,
      negativeMarks: 0,
      excluded: true,
    });

    // Selecting option C
    const resultC = buildMockQuestionResult({
      questionMeta,
      response: "C",
      answerRecord,
    });
    expect(resultC).toMatchObject({
      status: "excluded",
      correct: false,
      scoreDelta: 0,
      marks: 0,
      negativeMarks: 0,
      excluded: true,
    });

    expect(formatExpectedAnswer(answerRecord)).toBe("None (Defective Question - Excluded from scoring)");
  });

  test("buildMockResultSummary excludes defective questions from scoring summary without penalizing student", () => {
    const questions = [
      { question_uid: "ga:1" },
      { question_uid: "go:1376" },
      { question_uid: "go:43485" },
    ];
    const questionMetaByUid = {
      "ga:1": { questionUid: "ga:1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333 },
      "go:1376": { questionUid: "go:1376", section: "CS", type: "MCQ", marks: 2, negativeMarks: 0.6666666667 },
      "go:43485": { questionUid: "go:43485", section: "CS", type: "MCQ", marks: 1, negativeMarks: 0.3333333333 },
    };
    const responses = {
      "ga:1": "B",
      "go:1376": "A", // Student selected option A on defective question
      "go:43485": "C", // Student selected option C on defective question
    };
    const answers = {
      "ga:1": { type: "MCQ", answer: "B" },
      "go:1376": { type: "MCQ", answer: null, is_defective: true },
      "go:43485": { type: "MCQ", answer: null, is_defective: true },
    };

    const summary = buildMockResultSummary({
      questions,
      responses,
      questionMetaByUid,
      getAnswerRecord: (question) => answers[question.question_uid] || null,
    });

    expect(summary).toMatchObject({
      attempted: 1, // Only ga:1 is considered a standard scored attempt
      correct: 1,
      incorrect: 0, // Defective questions were NOT marked incorrect
      unanswered: 0,
      excluded: 2,
      score: 1, // Full 1 mark from GA, 0 deducted for defective questions
      maxScore: 1, // Excluded question marks omitted from scorable maxScore
    });
    expect(summary.sectionSummary.CS).toMatchObject({
      total: 2,
      correct: 0,
      incorrect: 0,
      excluded: 2,
      score: 0,
      maxScore: 0,
    });
  });

  test("normalizes aptitude subject keys and preserves their identities", () => {
    const englishQ = { question_uid: "APT-ENG-0001", subjectSlug: "english", subject: "English" };
    const quantQ = { question_uid: "APT-QNT-0001", subjectSlug: "quantitative-aptitude", subject: "Quant" };
    const reasoningQ = { question_uid: "APT-RSN-0001", subjectSlug: "reasoning", subject: "Reasoning" };

    expect(getMockQuestionSubjectKey(englishQ)).toBe("english");
    expect(getMockQuestionSubjectKey(quantQ)).toBe("quant");
    expect(getMockQuestionSubjectKey(reasoningQ)).toBe("reasoning");

    const pool = [englishQ, quantQ, reasoningQ];
    expect(filterMockQuestionsByScope(pool, { selectedSubjects: ["english"] })).toEqual([englishQ]);
    expect(filterMockQuestionsByScope(pool, { selectedSubjects: ["quant"] })).toEqual([quantQ]);
    expect(filterMockQuestionsByScope(pool, { selectedSubjects: ["reasoning"] })).toEqual([reasoningQ]);
  });

  test("validateMockQuestionForPool allows unhydrated aptitude questions with deferred hydration", () => {
    const unhydratedAptitude = {
      question_uid: "APT-ENG-0001",
      preview: "Select the option that contains a grammatical error",
      _detailShard: "data/aptitude/english/spot-the-error.json",
      options: [],
      type: "mcq",
    };
    const questionMeta = {
      questionUid: "APT-ENG-0001",
      section: "GA",
      type: "MCQ",
      scorable: true,
    };
    const emptyAnswerRecord = {
      answer_uid: "apt:APT-ENG-0001",
      type: "MCQ",
      answer: "",
    };

    const result = validateMockQuestionForPool({
      question: unhydratedAptitude,
      questionMeta,
      answerRecord: emptyAnswerRecord,
    });
    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
  });

  test("validateMockQuestionForPool strictly validates hydrated aptitude questions", () => {
    const hydratedAptitude = {
      question_uid: "APT-ENG-0001",
      question: "<p>Select the option that contains a grammatical error</p>",
      preview: "Select the option that contains a grammatical error",
      _detailShard: "data/aptitude/english/spot-the-error.json",
      options: ["<p>A</p>", "<p>B</p>", "<p>C</p>", "<p>D</p>"],
      type: "mcq",
    };
    const questionMeta = {
      questionUid: "APT-ENG-0001",
      section: "GA",
      type: "MCQ",
      scorable: true,
    };
    const validAnswerRecord = {
      answer_uid: "apt:APT-ENG-0001",
      type: "MCQ",
      answer: "B",
    };

    const validResult = validateMockQuestionForPool({
      question: hydratedAptitude,
      questionMeta,
      answerRecord: validAnswerRecord,
    });
    expect(validResult.valid).toBe(true);

    // If hydrated but missing answer, it should fail validation
    const invalidResult = validateMockQuestionForPool({
      question: hydratedAptitude,
      questionMeta,
      answerRecord: { type: "MCQ", answer: "" },
    });
    expect(invalidResult.valid).toBe(false);
    expect(invalidResult.issues).toContain("missing_answer");
  });

  test("isTechnicalMockQuestion correctly identifies CSE and DA technical questions", () => {
    // GATE DA 2025 Q8 Hash Table question
    const hashTableQ = {
      question_uid: "go:461014",
      title: "GATE DA 2025 | Question: 8",
      tags: ["gateda-2025", "programming-data-structures-and-algorithms", "one-mark", "mcq"],
      subject: "Programming & DSA",
      subjectSlug: "programming-data-structures-and-algorithms",
    };
    expect(isTechnicalMockQuestion(hashTableQ)).toBe(true);

    // GATE DA Linear Algebra question
    const linearAlgebraQ = {
      question_uid: "go:461019",
      title: "GATE DA 2025 | Question: 3",
      tags: ["gateda-2025", "linear-algebra", "one-mark", "mcq"],
      subject: "Linear Algebra",
      subjectSlug: "linear-algebra",
    };
    expect(isTechnicalMockQuestion(linearAlgebraQ)).toBe(true);

    // Raw question without subjectSlug populated, relying on tags
    const rawTagQ = {
      question_uid: "go:999999",
      tags: ["database-management-and-warehousing"],
    };
    expect(isTechnicalMockQuestion(rawTagQ)).toBe(true);

    // CSE Operating System question
    const osQ = {
      question_uid: "go:1234",
      subject: "Operating System",
      subjectSlug: "os",
      tags: ["operating-system"],
    };
    expect(isTechnicalMockQuestion(osQ)).toBe(true);

    // Genuine General Aptitude question
    const gaQ = {
      question_uid: "go:461032",
      title: "GATE DA 2025 | Question: 56",
      tags: ["gateda-2025", "general-aptitude", "verbal-ability"],
      subject: "General Aptitude",
      subjectSlug: "general-aptitude",
    };
    expect(isTechnicalMockQuestion(gaQ)).toBe(false);

    // Standalone Aptitude question
    const standaloneAptQ = {
      question_uid: "APT-ENG-0001",
      subject: "English",
      subjectSlug: "english",
      tags: ["english"],
    };
    expect(isTechnicalMockQuestion(standaloneAptQ)).toBe(false);

    // Multi-branch technical questions
    expect(isTechnicalMockQuestion({ subjectSlug: "me-fluid-mechanics", subject: "Fluid Mechanics" })).toBe(true);
    expect(isTechnicalMockQuestion({ subjectSlug: "ec-signals-and-systems", subject: "Signals and Systems" })).toBe(true);
    expect(isTechnicalMockQuestion({ subjectSlug: "ee-power-systems", subject: "Power Systems" })).toBe(true);
    expect(isTechnicalMockQuestion({ subjectSlug: "ce-structural-analysis", subject: "Structural Analysis" })).toBe(true);
    expect(isTechnicalMockQuestion({ subjectSlug: "me-math", subject: "Engineering Mathematics (ME)" })).toBe(true);

    // Multi-branch General Aptitude questions must NOT be technical
    expect(isTechnicalMockQuestion({ subjectSlug: "ga", subject: "General Aptitude" })).toBe(false);
    expect(isTechnicalMockQuestion({ subjectSlug: "general-aptitude", subject: "General Aptitude" })).toBe(false);
  });

  test("enforces structural option invariant: questions with options never resolve to NAT even with numerical-answers tag", () => {
    const questionWithNumericalTagAndOptions = {
      question_uid: "go:422894",
      title: "GATE CSE 2024 | Set 2 | Question: 3",
      question: "<p>What is the output?</p>",
      tags: ["numerical-answers", "multiple-selects", "output"],
      options: [
        { label: "A", text: "20101020" },
        { label: "B", text: "10202010" },
        { label: "C", text: "20201010" },
        { label: "D", text: "10102020" },
      ],
    };
    const answerRecord = {
      type: "MCQ",
      answer: "A",
    };

    // The catalog and answer registry both carry the canonical MCQ type.
    const validation = validateMockQuestionForPool({
      question: questionWithNumericalTagAndOptions,
      questionMeta: {
        questionUid: "go:422894",
        type: "MCQ",
        marks: 1,
        scorable: true,
      },
      answerRecord,
    });

    expect(validation.valid).toBe(true);
    expect(validation.type).toBe("MCQ");
    expect(validation.issues).toEqual([]);

    const conflictingValidation = validateMockQuestionForPool({
      question: questionWithNumericalTagAndOptions,
      questionMeta: { questionUid: "go:422894", type: "NAT", marks: 1, scorable: true },
      answerRecord,
    });
    expect(conflictingValidation.valid).toBe(false);
    expect(conflictingValidation.type).toBe("");
    expect(conflictingValidation.issues).toContain("type_mismatch");
  });

  test("rejects non-numeric letter answers or invalid answers for NAT questions", () => {
    const natQuestionWithoutOptions = {
      question_uid: "go:real-nat",
      title: "GATE CSE 2024 | Set 2 | Question: 15",
      question: "<p>Enter the numerical value:</p>",
      tags: ["numerical-answers"],
      options: [],
    };

    // A disagreement between the catalog format and answer record is rejected.
    const letterAnswerNat = validateMockQuestionForPool({
      question: natQuestionWithoutOptions,
      questionMeta: {
        questionUid: "go:real-nat",
        type: "NAT",
        marks: 2,
        scorable: true,
      },
      answerRecord: {
        type: "MCQ",
        answer: "A",
      },
    });
    expect(letterAnswerNat.valid).toBe(false);
    expect(letterAnswerNat.type).toBe("");
    expect(letterAnswerNat.issues).toContain("type_mismatch");

    // If answer is non-numeric text for NAT:
    const invalidNat = validateMockQuestionForPool({
      question: natQuestionWithoutOptions,
      questionMeta: {
        questionUid: "go:real-nat",
        type: "NAT",
        marks: 2,
        scorable: true,
      },
      answerRecord: {
        type: "NAT",
        answer: "not_a_number",
      },
    });
    expect(invalidNat.valid).toBe(false);
    expect(invalidNat.issues).toContain("missing_answer");

    // If answer is valid numeric:
    const validNat = validateMockQuestionForPool({
      question: natQuestionWithoutOptions,
      questionMeta: {
        questionUid: "go:real-nat",
        type: "NAT",
        marks: 2,
        scorable: true,
      },
      answerRecord: {
        type: "NAT",
        answer: "42.5",
      },
    });
    expect(validNat.valid).toBe(true);
    expect(validNat.type).toBe("NAT");
    expect(validNat.issues).toEqual([]);
  });

  test("type mismatches are excluded from scoring with no negative marks", () => {
    const result = buildMockQuestionResult({
      question: {
        question_uid: "go:type-mismatch",
        question: "<p>Choose the correct option.</p>",
        options: [{ label: "A", text: "12" }, { label: "B", text: "13" }],
      },
      questionMeta: {
        questionUid: "go:type-mismatch",
        type: "NAT",
        marks: 1,
        negativeMarks: 0.3333333333,
      },
      answerRecord: { type: "MCQ", answer: "A" },
      response: "B",
    });

    expect(result.status).toBe("excluded");
    expect(result.exclusionReason).toBe("type_mismatch");
    expect(result.scoreDelta).toBe(0);
    expect(result.marks).toBe(0);
    expect(result.negativeMarks).toBe(0);
  });

  test("scores the reported output question by option label and excludes a stale numeric NAT response", () => {
    const question = {
      question_uid: "go:422894",
      type: "MCQ",
      question: "<p>Which option is the correct program output?</p>",
      options: [
        { label: "A", text: "20101020" },
        { label: "B", text: "10202010" },
        { label: "C", text: "20102010" },
        { label: "D", text: "10201020" },
      ],
    };
    const questionMeta = {
      questionUid: "go:422894",
      type: "MCQ",
      marks: 1,
      negativeMarks: 0,
    };
    const answerRecord = { type: "MCQ", answer: "A" };

    const selectedOption = buildMockQuestionResult({
      question,
      questionMeta,
      answerRecord,
      response: "A",
    });
    expect(selectedOption.status).toBe("correct");
    expect(selectedOption.scoreDelta).toBe(1);

    const staleNatResponse = buildMockQuestionResult({
      question,
      questionMeta,
      answerRecord,
      response: "20101020",
    });
    expect(staleNatResponse.status).toBe("excluded");
    expect(staleNatResponse.exclusionReason).toBe("invalid_response_for_type");
    expect(staleNatResponse.scoreDelta).toBe(0);
    expect(staleNatResponse.negativeMarks).toBe(0);
  });

  test("resolveCoreSectionTrack resolves correct track from current technical question", () => {
    const currentQuestion = {
      question_uid: "pp:ec:2023:q15",
      track: "ec",
      subjectSlug: "ec-edc",
      subject: "Electronic Devices",
    };
    expect(resolveCoreSectionTrack({ currentQuestion })).toBe("ec");
    const info = getBranchSectionInfo("ec");
    expect(info.full).toBe("Electronics and Communication Engineering");
    expect(info.short).toBe("ECE");
  });

  test("resolveCoreSectionTrack resolves track from exam questions when on General Aptitude", () => {
    const currentQuestion = {
      question_uid: "pp:me:2026:q60",
      subjectSlug: "ga",
      subject: "General Aptitude",
    };
    const questions = [
      currentQuestion,
      { question_uid: "pp:me:2026:q1", track: "me", subjectSlug: "me-thermo" },
      { question_uid: "pp:me:2026:q2", track: "me", subjectSlug: "me-som" },
    ];
    expect(resolveCoreSectionTrack({ currentQuestion, questions })).toBe("me");
    const info = getBranchSectionInfo("me");
    expect(info.full).toBe("Mechanical Engineering");
    expect(info.short).toBe("ME");
  });

  test("resolveCoreSectionTrack falls back to attemptMeta when questions empty", () => {
    expect(resolveCoreSectionTrack({ attemptMeta: { track: "ee" } })).toBe("ee");
    expect(getBranchSectionInfo("ee").full).toBe("Electrical Engineering");

    expect(resolveCoreSectionTrack({ attemptMeta: { selectedPaperYearSetKey: "ce:2024:set-1" } })).toBe("ce");
    expect(getBranchSectionInfo("ce").full).toBe("Civil Engineering");

    expect(resolveCoreSectionTrack({ attemptMeta: { track: "da" } })).toBe("da");
    expect(getBranchSectionInfo("da").full).toBe("Data Science and AI");
  });

  test("autoAwarded and unavailable mock slots score as bonus even when type or options are broken", () => {
    const missingTypeBonus = buildMockQuestionResult({
      question: { question_uid: "go:bad-type", unavailable: true, marks: 2 },
      questionMeta: {
        questionUid: "go:bad-type",
        section: "GA",
        type: "",
        marks: 2,
        negativeMarks: 0,
        autoAwarded: true,
        bonusReason: "unavailable",
      },
      response: "A",
      answerRecord: null,
    });
    expect(missingTypeBonus).toMatchObject({
      status: "bonus",
      answered: false,
      autoAwarded: true,
      bonusReason: "unavailable",
      scoreDelta: 2,
      negativeMarks: 0,
    });

    const summary = buildMockResultSummary({
      questions: [
        { question_uid: "go:bad-type", unavailable: true },
        { question_uid: "cs:valid" },
      ],
      responses: { "cs:valid": "B" },
      questionMetaByUid: {
        "go:bad-type": {
          questionUid: "go:bad-type",
          section: "GA",
          type: "MCQ",
          marks: 2,
          negativeMarks: 0,
          autoAwarded: true,
          bonusReason: "mock_data_issue",
        },
        "cs:valid": {
          questionUid: "cs:valid",
          section: "CS",
          type: "MCQ",
          marks: 1,
          negativeMarks: 0.3333333333,
        },
      },
      getAnswerRecord: (q) => (q.question_uid === "cs:valid" ? { type: "MCQ", answer: "B" } : null),
    });

    expect(summary).toMatchObject({
      bonus: 1,
      correct: 1,
      excluded: 0,
      score: 3,
      maxScore: 3,
    });
    expect(summary.perQuestionResult["go:bad-type"].bonusReason).toBe("mock_data_issue");
  });

  test("buildMockResultSummary computes negativeMarks, positiveMarks, bonusMarks, accuracy, attemptRate, scorePercentage, and typeBreakdown", () => {
    const questions = [
      { question_uid: "ga:1" }, // MCQ 1m correct -> +1
      { question_uid: "ga:2" }, // MCQ 2m wrong -> -0.6667
      { question_uid: "cs:1" }, // MSQ 2m wrong -> 0 penalty
      { question_uid: "cs:2" }, // NAT 2m unanswered -> 0
      { question_uid: "cs:3" }, // MCQ 1m bonus -> +1 (excluded from accuracy/attemptRate)
      { question_uid: "cs:4" }, // MCQ 1m missing_answer -> 0 penalty
    ];
    const questionMetaByUid = {
      "ga:1": { questionUid: "ga:1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333 },
      "ga:2": { questionUid: "ga:2", section: "GA", type: "MCQ", marks: 2, negativeMarks: 0.6666666667 },
      "cs:1": { questionUid: "cs:1", section: "CS", type: "MSQ", marks: 2, negativeMarks: 0 },
      "cs:2": { questionUid: "cs:2", section: "CS", type: "NAT", marks: 2, negativeMarks: 0 },
      "cs:3": { questionUid: "cs:3", section: "CS", type: "MCQ", marks: 1, negativeMarks: 0, autoAwarded: true },
      "cs:4": { questionUid: "cs:4", section: "CS", type: "MCQ", marks: 1, negativeMarks: 0.3333333333 },
    };
    const responses = {
      "ga:1": "A",
      "ga:2": "B",
      "cs:1": ["A"],
      "cs:2": "",
      "cs:4": "C",
    };
    const answers = {
      "ga:1": { type: "MCQ", answer: "A" },
      "ga:2": { type: "MCQ", answer: "D" },
      "cs:1": { type: "MSQ", answer: ["A", "B"] },
      "cs:2": { type: "NAT", answer: "10" },
      "cs:3": { type: "MCQ", answer: "A" },
      "cs:4": null,
    };

    const summary = buildMockResultSummary({
      questions,
      responses,
      questionMetaByUid,
      getAnswerRecord: (q) => answers[q.question_uid] || null,
    });

    expect(summary).toMatchObject({
      attempted: 4,
      correct: 1,
      incorrect: 3,
      unanswered: 1,
      bonus: 1,
      excluded: 0,
      positiveMarks: 1,
      bonusMarks: 1,
      negativeMarks: 0.6667,
      negativeQuestionCount: 1,
      score: 1.3333,
      maxScore: 9,
      accuracy: 25,
      attemptRate: 80,
      scorePercentage: 14.8,
    });
    expect(Number((summary.positiveMarks + summary.bonusMarks - summary.negativeMarks).toFixed(4))).toBe(summary.score);

    expect(summary.sectionSummary.GA).toMatchObject({
      positiveMarks: 1,
      negativeMarks: 0.6667,
      negativeQuestionCount: 1,
      accuracy: 50,
      attemptRate: 100,
    });
    expect(summary.sectionSummary.CS).toMatchObject({
      positiveMarks: 0,
      bonusMarks: 1,
      negativeMarks: 0,
      negativeQuestionCount: 0,
      accuracy: 0,
    });

    expect(summary.typeBreakdown).toEqual([
      expect.objectContaining({
        type: "MCQ",
        total: 3,
        attempted: 3,
        correct: 1,
        incorrect: 2,
        negativeMarks: 0.6667,
        accuracy: 33.3,
      }),
      expect.objectContaining({
        type: "MSQ",
        total: 1,
        attempted: 1,
        correct: 0,
        incorrect: 1,
        negativeMarks: 0,
        accuracy: 0,
      }),
      expect.objectContaining({
        type: "NAT",
        total: 1,
        attempted: 0,
        correct: 0,
        incorrect: 0,
        unanswered: 1,
        negativeMarks: 0,
        accuracy: null,
      }),
    ]);
  });

  test("zero-attempt mock returns null accuracy, 0 attemptRate, and signed negative scorePercentage", () => {
    const emptyAttempt = buildMockResultSummary({
      questions: [{ question_uid: "ga:1" }],
      responses: {},
      questionMetaByUid: {
        "ga:1": { questionUid: "ga:1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333 },
      },
      getAnswerRecord: () => ({ type: "MCQ", answer: "A" }),
    });
    expect(emptyAttempt.accuracy).toBeNull();
    expect(emptyAttempt.attemptRate).toBe(0);
    expect(emptyAttempt.negativeMarks).toBe(0);
    expect(emptyAttempt.scorePercentage).toBe(0);

    const negativeScore = buildMockResultSummary({
      questions: [{ question_uid: "ga:1" }],
      responses: { "ga:1": "B" },
      questionMetaByUid: {
        "ga:1": { questionUid: "ga:1", section: "GA", type: "MCQ", marks: 1, negativeMarks: 0.3333333333 },
      },
      getAnswerRecord: () => ({ type: "MCQ", answer: "A" }),
    });
    expect(negativeScore.scorePercentage).toBe(-33.3);
    expect(negativeScore.negativeMarks).toBe(0.3333);
    expect(negativeScore.negativeQuestionCount).toBe(1);
  });

  test("formatMockMarks, formatMockNegativeMarks, formatMockPercent, and computeMockMetricsFromAttempt handle edge cases", () => {
    expect(formatMockMarks(1.6667)).toBe("1.67");
    expect(formatMockMarks(2)).toBe("2");
    expect(formatMockMarks(-0.0001)).toBe("0");
    expect(formatMockMarks(-0.3333)).toBe("-0.33");

    expect(formatMockNegativeMarks(0)).toBe("0");
    expect(formatMockNegativeMarks(0.6667)).toBe("-0.67");
    expect(formatMockNegativeMarks(-0.3333)).toBe("-0.33");

    expect(formatMockPercent(null)).toBe("—");
    expect(formatMockPercent(undefined)).toBe("—");
    expect(formatMockPercent(75)).toBe("75%");
    expect(formatMockPercent(66.66)).toBe("66.7%");
    expect(formatMockPercent(-22.2)).toBe("-22.2%");

    const fromAttempt = computeMockMetricsFromAttempt({
      score: 1.6667,
      maxScore: 5,
      correctQuestions: [{ questionUid: "q1", section: "GA", type: "MCQ", marks: 2, scoreDelta: 2 }],
      incorrectQuestions: [
        { questionUid: "q2", section: "CS", type: "MCQ", marks: 1, scoreDelta: -0.3333 },
        { questionUid: "q3", section: "CS", type: "MSQ", marks: 2, scoreDelta: 0 },
      ],
      unansweredQuestions: [],
    });
    expect(fromAttempt).toMatchObject({
      attempted: 3,
      correct: 1,
      incorrect: 2,
      positiveMarks: 2,
      negativeMarks: 0.3333,
      negativeQuestionCount: 1,
      accuracy: 33.3,
      scorePercentage: 33.3,
    });

    const legacy = computeMockMetricsFromAttempt({
      score: 12,
      maxScore: 20,
      correct: 6,
      incorrect: 2,
      unanswered: 2,
    });
    expect(legacy).toMatchObject({
      attempted: 8,
      accuracy: 75,
      attemptRate: 80,
      scorePercentage: 60,
      negativeMarks: 0,
    });

    expect(buildMockTypeBreakdown([{ type: "MULTI_NAT", status: "correct", answered: true, correct: true, marks: 2, scoreDelta: 2 }])).toEqual([
      expect.objectContaining({ type: "NAT", correct: 1, accuracy: 100 }),
    ]);

    const partial = computeMockMetricsFromAttempt({
      score: 12,
      maxScore: 20,
      correct: 6,
      incorrect: 1,
      unanswered: 1,
      incorrectQuestions: [{ questionUid: "go:wrong-1", scoreDelta: -0.3333 }],
      unansweredQuestions: [{ questionUid: "go:skip-2" }],
    });
    expect(partial).toMatchObject({
      attempted: 7,
      correct: 6,
      incorrect: 1,
      unanswered: 1,
      accuracy: 85.7,
      attemptRate: 87.5,
      scorePercentage: 60,
      negativeMarks: 0.3333,
      negativeQuestionCount: 1,
      positiveMarks: 12.3333,
    });
  });

  test("buildMockTopicBreakdown groups subject-first with nested subtopics, status pills, isTopFocus, sorting, and empty-label fallbacks", () => {
    const questions = [
      { question_uid: "ga:1", subjectLabel: "General Aptitude", subtopics: [{ label: "Verbal" }] },
      { question_uid: "cs:1", subjectLabel: "Computer Networks", subtopics: [{ label: "TCP" }] },
      { question_uid: "cs:2", subjectLabel: "Computer Networks", subtopics: [{ label: "TCP" }] },
      { question_uid: "cs:3", subjectLabel: "Computer Networks", subtopics: [{ label: "Routing" }] },
      { question_uid: "cs:4", subjectLabel: "Computer Networks", subtopics: [{ label: "IP Packet" }] },
      { question_uid: "cs:5", subjectLabel: "", subtopics: [] },
    ];
    const perQuestionResult = {
      "ga:1": { section: "GA", orderIndex: 1, type: "MCQ", status: "correct", answered: true, correct: true, marks: 1, scoreDelta: 1 },
      "cs:1": { section: "CS", orderIndex: 1, type: "MCQ", status: "incorrect", answered: true, correct: false, marks: 2, scoreDelta: -0.6667 },
      "cs:2": { section: "CS", orderIndex: 2, type: "MCQ", status: "incorrect", answered: true, correct: false, marks: 1, scoreDelta: -0.3333 },
      "cs:3": { section: "CS", orderIndex: 3, type: "NAT", status: "unanswered", answered: false, correct: false, marks: 2, scoreDelta: 0 },
      "cs:4": { section: "CS", orderIndex: 4, type: "MCQ", status: "correct", answered: true, correct: true, marks: 2, scoreDelta: 2 },
      "cs:5": { section: "CS", orderIndex: 5, type: "MCQ", status: "bonus", answered: false, correct: false, marks: 1, scoreDelta: 1 },
    };

    const byPriority = buildMockTopicBreakdown({ questions, perQuestionResult, sortBy: "priority" });
    expect(byPriority.totalSubjects).toBe(3);
    expect(byPriority.totalSubtopics).toBe(5);
    // Weakest subject first: Computer Networks (needs_review/low_attempt) before GA (strong) and Other (bonus_only)
    expect(byPriority.subjects[0].subject).toBe("Computer Networks");
    expect(byPriority.subjects[0].subtopics[0].subtopic).toBe("TCP");
    expect(byPriority.subjects[0].subtopics[0].isTopFocus).toBe(true);
    expect(byPriority.subjects[0].subtopics[0]).toMatchObject({
      status: "needs_review",
      incorrect: 2,
      negativeMarks: 1,
      accuracy: 0,
      missedUids: ["cs:1", "cs:2"],
    });
    expect(byPriority.subjects[0].subtopics[1]).toMatchObject({
      subtopic: "Routing",
      status: "unattempted",
      unanswered: 1,
      missedUids: ["cs:3"],
    });
    expect(byPriority.subjects[0].subtopics[2]).toMatchObject({
      subtopic: "IP Packet",
      status: "strong",
      correct: 1,
      accuracy: 100,
    });
    expect(byPriority.subjects.find((s) => s.subject === "Other")?.subtopics[0]).toMatchObject({
      subtopic: "General Concept",
      status: "bonus_only",
    });

    const byPaper = buildMockTopicBreakdown({ questions, perQuestionResult, sortBy: "paper" });
    expect(byPaper.subjects[0].subject).toBe("General Aptitude");
    expect(byPaper.subjects[1].subject).toBe("Computer Networks");
    expect(byPaper.subjects[1].subtopics.map((st) => st.subtopic)).toEqual(["TCP", "Routing", "IP Packet"]);
  });
});


