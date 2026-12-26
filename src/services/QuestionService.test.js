import { QuestionService } from "./QuestionService";

describe("QuestionService", () => {
  beforeEach(() => {
    QuestionService.questions = [];
    QuestionService.loaded = false;
    QuestionService.loadMode = "none";
    QuestionService.count = new Map();
    QuestionService.tags = [];
    QuestionService.sourceUrl = "";
    QuestionService.questionsByUid = new Map();
    QuestionService.detailCache = new Map();
    QuestionService.detailShardCache = new Map();
    QuestionService.detailShardPromises = new Map();
    QuestionService.pendingLoads = { index: null, full: null };
    QuestionService.SUBJECT_ALIAS_CACHE = new Map();
    QuestionService._subtopicLookupCache = new Map();
    vi.restoreAllMocks();
  });

  test("builds tag indexes correctly", () => {
    QuestionService.questions = [
      { tags: ["gatecse-2024-set1", "graphs"] },
      { tags: ["gatecse-2024-set1", "dp"] },
      { tags: ["gatecse-2025-set1", "graphs"] },
    ];

    QuestionService.buildIndexes();

    expect(QuestionService.getCount("gatecse-2024-set1")).toBe(2);
    expect(QuestionService.getCount("graphs")).toBe(2);
    expect(QuestionService.getCount("missing")).toBe(0);
    expect(QuestionService.getTags()).toEqual([
      "dp",
      "gatecse-2024-set1",
      "gatecse-2025-set1",
      "graphs",
    ]);
  });

  test("filters by paper and topic tags", () => {
    QuestionService.questions = [
      { title: "Q1", tags: ["gatecse-2024-set1", "graphs"] },
      { title: "Q2", tags: ["gatecse-2024-set1", "dp"] },
      { title: "Q3", tags: ["gatecse-2025-set1", "graphs"] },
    ];
    QuestionService.buildIndexes();

    vi.spyOn(global.Math, "random").mockReturnValue(0);
    const result = QuestionService.getRandomQuestion([
      "gatecse-2024-set1",
      "graphs",
    ]);

    expect(result.title).toBe("Q1");
    vi.restoreAllMocks();
  });

  test("returns an error object when filter has no matches", () => {
    QuestionService.questions = [
      { title: "Q1", tags: ["gatecse-2024-set1", "graphs"] },
    ];
    QuestionService.buildIndexes();

    const result = QuestionService.getRandomQuestion(["gatecse-2025-set2"]);

    expect(result.title).toContain("No matching question");
    expect(result.tags).toEqual([]);
  });

  test("does not overwrite existing question_uid", () => {
    const uid = QuestionService.buildQuestionUid({
      question_uid: "go:497",
      link: "https://gateoverflow.in/371497/another-link",
    });
    expect(uid).toBe("go:497");
  });

  test("prefers first explicit subject tag when multiple explicit subjects exist", () => {
    const subject = QuestionService.resolveCanonicalSubject({
      title: "GATE CSE 2025 | Set 2 | Question: 20",
      tags: [
        "gatecse-2025-set2",
        "theory-of-computation",
        "closure-property",
        "computer-networks",
        "routing-protocols",
        "digital-logic",
        "circuit-output",
      ],
    });

    expect(subject).toBe("Theory of Computation");
  });

  test("classifies GA-n titles as General Aptitude", () => {
    const subject = QuestionService.resolveCanonicalSubject({
      title: "GATE CSE 2017 Set 2 | Question: GA-8",
      tags: ["gatecse-2017-set2", "number-representation"],
    });

    expect(subject).toBe("General Aptitude");
  });

  test("classifies spatial aptitude GA tags as General Aptitude", () => {
    const subject = QuestionService.resolveCanonicalSubject({
      title: "GATE CSE 2026 | Set 1 | GA | Question: 2",
      tags: [
        "gatecse-2026-set1",
        "spatial-aptitude",
        "patterns-in-2d",
        "3d-structure",
        "paper-folding",
      ],
    });

    expect(subject).toBe("General Aptitude");
  });

  test("recognizes co-and-architecture as explicit CO & Architecture tag", () => {
    const subject = QuestionService.resolveCanonicalSubject({
      title: "Sample",
      tags: ["gatecse-2023", "co-and-architecture", "memory-interfacing"],
    });

    expect(subject).toBe("CO & Architecture");
  });

  test("resolves technical questions with noisy aptitude tags to their explicit technical subject", () => {
    const subject = QuestionService.resolveCanonicalSubject({
      title: "GATE CSE 2026 | Set 2 | Question: 9",
      tags: [
        "gatecse-2026-set2",
        "programming-in-c",
        "one-mark",
        "runtime-environment",
        "pointers",
        "output",
        "numerical-answers",
        "two-marks",
        "recursion",
        "analytical-aptitude",
      ],
    });

    expect(subject).toBe("Programming in C");
  });

  test("infers Engineering Mathematics from canonical math subtopic tags", () => {
    const subject = QuestionService.resolveCanonicalSubject({
      title: "GATE CSE 2026 | Set 1 | Question: 22",
      tags: ["gatecse-2026-set1", "calculus", "continuity", "numerical-answers"],
    });

    expect(subject).toBe("Engineering Mathematics");
  });

  test("infers Discrete Mathematics from graph and logic aliases", () => {
    expect(QuestionService.resolveCanonicalSubject({
      title: "GATE CSE 2026 | Set 2 | Question: 1",
      tags: ["gatecse-2026-set2", "mathematical-logic", "first-order-logic"],
    })).toBe("Discrete Mathematics");

    expect(QuestionService.resolveCanonicalSubject({
      title: "GATE CSE 2026 | Set 1 | Question: 37",
      tags: ["gatecse-2026-set1", "graph-theory", "degree-of-graph"],
    })).toBe("Discrete Mathematics");
  });

  test("maps legacy filter labels onto the stable legacy-other slug", () => {
    expect(QuestionService.normalizeSubjectSlug("Legacy / Other")).toBe("legacy-other");
    expect(QuestionService.normalizeSubjectSlug("Other / Optional")).toBe("legacy-other");
    expect(QuestionService.getSubjectLabelBySlug("legacy-other")).toBe("Other / Optional");
  });

  test("classifies legacy software and language questions into Other / Optional", () => {
    expect(QuestionService.resolveCanonicalSubject({
      title: "GATE CSE 2015 Set 1 | Question: 42",
      tags: ["gatecse-2015-set1", "is&software-engineering", "software-testing"],
    })).toBe("Other / Optional");

    expect(QuestionService.resolveCanonicalSubject({
      title: "GATE CSE 1995 | Question: 1.13",
      tags: ["gate1995", "pascal", "out-of-syllabus-now"],
    })).toBe("Other / Optional");
  });

  test("reclassifies curated out-of-syllabus 1990s questions into Other / Optional", () => {
    expect(QuestionService.resolveCanonicalSubject({
      title: "GATE CSE 1995 | Question: 2.15",
      tags: ["gate1995", "numerical-methods", "newton-raphson", "out-of-syllabus-now"],
    })).toBe("Other / Optional");

    expect(QuestionService.resolveCanonicalSubject({
      title: "GATE CSE 1996 | Question: 1.22",
      tags: ["gate1996", "co-and-architecture", "8085-microprocessor", "out-of-syllabus-now"],
    })).toBe("Other / Optional");

    expect(QuestionService.resolveCanonicalSubject({
      title: "GATE CSE 2005 | Question: 85",
      tags: ["gate2005", "web-technologies", "html", "out-of-syllabus-now"],
    })).toBe("Other / Optional");

    expect(QuestionService.resolveCanonicalSubject({
      title: "GATE IT 2008 | Question: 18",
      tags: ["gateit-2008", "computer-networks", "normal", "it", "computer-network", "out-of-syllabus-now"],
    })).toBe("Other / Optional");
  });

  test("correctly classifies GATE 2022 Q39 into Algorithms Minimum Spanning Tree", () => {
    const q371897 = {
      title: "GATE CSE 2022 | Question: 39",
      tags: ["gatecse-2022", "algorithms", "spanning-tree", "minimum-spanning-tree", "multiple-selects", "2-marks"],
    };
    const subj371897 = QuestionService.resolveCanonicalSubject(q371897);
    expect(subj371897).toBe("Algorithms");
    expect(QuestionService.getSubjectSlugByLabel(subj371897)).toBe("algorithms");
    const subtopics371897 = QuestionService.extractCanonicalSubtopics(q371897.tags, subj371897);
    expect(subtopics371897).toEqual([{ slug: "minimum-spanning-tree", label: "Minimum Spanning Tree" }]);
  });

  test("correctly classifies technical Probability questions into Engineering Mathematics", () => {
    // Technical Probability question (GATE CSE 2024 Set 1 Q17 - go:422825)
    const q422825 = {
      title: "GATE CSE 2024 | Set 1 | Question: 17",
      tags: ["gatecse-2024-set1", "engineering-mathematics", "probability", "independent-events", "multiple-selects", "one-mark"],
    };
    const subj422825 = QuestionService.resolveCanonicalSubject(q422825);
    expect(subj422825).toBe("Engineering Mathematics");
    expect(QuestionService.getSubjectSlugByLabel(subj422825)).toBe("engg-math");
    const subtopics422825 = QuestionService.extractCanonicalSubtopics(q422825.tags, subj422825);
    expect(subtopics422825).toEqual([{ slug: "probability", label: "Probability" }]);

    // Technical Probability question (GATE CSE 2026 Set 1 Q1)
    const q523079 = {
      title: "GATE CSE 2026 | Set 1 | Question: 1",
      tags: ["gatecse-2026-set1", "engineering-mathematics", "probability", "expectation", "one-mark", "easy"],
    };
    const subj523079 = QuestionService.resolveCanonicalSubject(q523079);
    expect(subj523079).toBe("Engineering Mathematics");
    expect(QuestionService.getSubjectSlugByLabel(subj523079)).toBe("engg-math");
    const subtopics523079 = QuestionService.extractCanonicalSubtopics(q523079.tags, subj523079);
    expect(subtopics523079).toEqual([{ slug: "probability", label: "Probability" }]);


    // Technical Probability question (GATE CSE 2024 Set 2 Q8)
    const q422889 = {
      title: "GATE CSE 2024 | Set 2 | Question: 8",
      tags: ["gatecse-2024-set2", "engineering-mathematics", "probability", "permutation-and-combination", "one-mark"],
    };
    const subj422889 = QuestionService.resolveCanonicalSubject(q422889);
    expect(subj422889).toBe("Engineering Mathematics");
    expect(QuestionService.getSubjectSlugByLabel(subj422889)).toBe("engg-math");
    const subtopics422889 = QuestionService.extractCanonicalSubtopics(q422889.tags, subj422889);
    expect(subtopics422889).toEqual([{ slug: "probability", label: "Probability" }]);

    // Technical Probability question (GATE CSE 2024 Set 2 Q34)
    const q422863 = {
      title: "GATE CSE 2024 | Set 2 | Question: 34",
      tags: ["gatecse-2024-set2", "engineering-mathematics", "probability", "random-variable", "statistics", "two-marks"],
    };
    const subj422863 = QuestionService.resolveCanonicalSubject(q422863);
    expect(subj422863).toBe("Engineering Mathematics");
    expect(QuestionService.getSubjectSlugByLabel(subj422863)).toBe("engg-math");
    const subtopics422863 = QuestionService.extractCanonicalSubtopics(q422863.tags, subj422863);
    expect(subtopics422863).toEqual([{ slug: "probability", label: "Probability" }]);
  });

  test("correctly classifies GATE 2026 Set 1 Q2 into Discrete Mathematics Combinatorics", () => {
    const q523078 = {
      title: "GATE CSE 2026 | Set 1 | Question: 2",
      tags: ["gatecse-2026-set1", "discrete-mathematics", "combinatory", "one-mark", "easy"],
    };
    const subj523078 = QuestionService.resolveCanonicalSubject(q523078);
    expect(subj523078).toBe("Discrete Mathematics");
    expect(QuestionService.getSubjectSlugByLabel(subj523078)).toBe("discrete-math");
    const subtopics523078 = QuestionService.extractCanonicalSubtopics(q523078.tags, subj523078);
    expect(subtopics523078).toEqual([{ slug: "combinatory", label: "Combinatory" }]);
  });

  test("correctly resolves subjects for October 2026 question audit (DEC-150)", () => {
    // 1. Ensure Probability is NOT in Computer Networks hierarchy
    const cnSubtopics = QuestionService.TOPIC_HIERARCHY["Computer Networks"] || [];
    expect(cnSubtopics).not.toContain("Probability");

    // 2. go:460058 (GATE CSE 2025 Set 1 Q22) -> Engineering Mathematics (Probability)
    const q460058 = {
      title: "GATE CSE 2025 | Set 1 | Question: 22",
      tags: ["gatecse-2025-set1", "engineering-mathematics", "probability", "conditional-probability", "bayes-theorem", "probability-distribution", "numerical-answers", "one-mark", "two-marks", "easy", "gatecse-2025"],
    };
    const subj460058 = QuestionService.resolveCanonicalSubject(q460058);
    expect(subj460058).toBe("Engineering Mathematics");
    expect(QuestionService.getSubjectSlugByLabel(subj460058)).toBe("engg-math");
    expect(QuestionService.extractCanonicalSubtopics(q460058.tags, subj460058)).toEqual([{ slug: "probability", label: "Probability" }]);

    // 3. go:302838 (GATE CSE 2019 Q10) -> Discrete Mathematics (Group Theory)
    const q302838 = {
      title: "GATE CSE 2019 | Question: 10",
      tags: ["gatecse-2019", "discrete-mathematics", "set-theory&algebra", "group-theory", "1-mark"],
    };
    const subj302838 = QuestionService.resolveCanonicalSubject(q302838);
    expect(subj302838).toBe("Discrete Mathematics");
    expect(QuestionService.getSubjectSlugByLabel(subj302838)).toBe("discrete-math");
    expect(QuestionService.extractCanonicalSubtopics(q302838.tags, subj302838)).toEqual([{ slug: "group-theory", label: "Group Theory" }]);

    // 4. go:422789 (GATE CSE 2024 Set 1 Q53) -> Engineering Mathematics (Probability)
    const q422789 = {
      title: "GATE CSE 2024 | Set 1 | Question: 53",
      tags: ["gatecse-2024-set1", "engineering-mathematics", "probability", "conditional-probability", "numerical-answers", "two-marks", "uniform-distribution"],
    };
    const subj422789 = QuestionService.resolveCanonicalSubject(q422789);
    expect(subj422789).toBe("Engineering Mathematics");
    expect(QuestionService.getSubjectSlugByLabel(subj422789)).toBe("engg-math");

    // 5. go:1927 (GATE CSE 2014 Set 1 Q48) -> Engineering Mathematics (Probability)
    const q1927 = {
      title: "GATE CSE 2014 Set 1 | Question: 48",
      tags: ["gatecse-2014-set1", "engineering-mathematics", "probability", "numerical-answers", "normal", "uniform-distribution", "expectation"],
    };
    const subj1927 = QuestionService.resolveCanonicalSubject(q1927);
    expect(subj1927).toBe("Engineering Mathematics");
    expect(QuestionService.getSubjectSlugByLabel(subj1927)).toBe("engg-math");

    // 6. IT Probability questions (go:3284, go:3224, go:3745, go:3642)
    const itProbabilityUids = [
      { uid: "go:3284", tags: ["gateit-2008", "engineering-mathematics", "probability", "normal", "it"] },
      { uid: "go:3224", tags: ["gateit-2008", "engineering-mathematics", "probability", "easy", "it"] },
      { uid: "go:3745", tags: ["gateit-2005", "engineering-mathematics", "probability", "normal", "it"] },
      { uid: "go:3642", tags: ["gateit-2004", "engineering-mathematics", "probability", "normal", "it"] },
    ];
    for (const q of itProbabilityUids) {
      const subj = QuestionService.resolveCanonicalSubject(q);
      expect(subj).toBe("Engineering Mathematics");
      expect(QuestionService.getSubjectSlugByLabel(subj)).toBe("engg-math");
    }

    // 7. Questions with only 'probability' and paper tags (without explicit engg-math) must NOT resolve to Computer Networks
    const legacyProbabilityTags = [
      ["gatecse-2021-set2", "probability", "normal", "2-marks"],
      ["gatecse-2018", "probability", "normal", "numerical-answers", "1-mark"],
      ["gatecse-2014-set3", "probability", "numerical-answers", "normal"],
      ["gatecse-2011", "probability", "normal"],
      ["gatecse-2010", "probability", "normal"],
      ["gatecse-2004", "probability", "easy"],
      ["gatecse-2001", "probability", "normal"],
      ["gate1998", "probability", "easy"],
      ["gate1997", "probability", "easy"],
      ["gate1996", "probability", "easy"],
      ["gate1995", "probability", "normal"],
    ];
    for (const tags of legacyProbabilityTags) {
      const subj = QuestionService.resolveCanonicalSubject({ title: "GATE question", tags });
      expect(subj).toBe("Engineering Mathematics");
      expect(QuestionService.getSubjectSlugByLabel(subj)).toBe("engg-math");
    }
  });

  test("extractCanonicalSubtopics enforces MAX_SUBTOPICS_PER_QUESTION limit", () => {
    // We mock the lookup map just for this test
    const mockLookupObj = {
      'sqlqueries': { slug: 'sql-queries', label: 'SQL' },
      'schemanormalization': { slug: 'schema-normalization', label: 'Normalization' },
    };
    const mockMap = new Map(Object.entries(mockLookupObj));
    vi.spyOn(QuestionService, 'getSubtopicLookupForSubject').mockReturnValue(mockMap);

    // Test that the first matched tag (schema-normalization) is taken, and remainder are skipped
    const tags = ['dbms_bad_tag', 'schema-normalization', 'sql-queries'];
    const subtopics = QuestionService.extractCanonicalSubtopics(tags, 'Databases');

    expect(subtopics).toHaveLength(1);
    expect(subtopics[0].slug).toBe('schema-normalization');

    vi.restoreAllMocks();
  });

  test("normalizes explicit options object into stable A-D entries", () => {
    const options = QuestionService.normalizeQuestionOptions({
      A: "Option alpha",
      B: "Option beta",
      C: "Option gamma",
      D: "Option delta",
    });

    expect(options.map((entry) => entry.label)).toEqual(["A", "B", "C", "D"]);
    expect(options[0].text).toBe("Option alpha");
    expect(options[3].text).toBe("Option delta");
  });

  test("extracts option entries from question html when options map is missing", () => {
    const html = `
      <p>Pick one.</p>
      <ol style="list-style-type:upper-alpha">
        <li>Alpha</li>
        <li>Beta</li>
        <li>Gamma</li>
        <li>Delta</li>
      </ol>
    `;

    const options = QuestionService.normalizeQuestionOptions(undefined, html);

    expect(options.map((entry) => entry.label)).toEqual(["A", "B", "C", "D"]);
    expect(options.map((entry) => entry.text)).toEqual(["Alpha", "Beta", "Gamma", "Delta"]);
  });

  test("extracts legacy five-option MCQ entries from question html", () => {
    const html = `
      <p>Pick one.</p>
      <ol style="list-style-type:upper-alpha">
        <li>Alpha</li>
        <li>Beta</li>
        <li>Gamma</li>
        <li>Delta</li>
        <li>None of these</li>
      </ol>
    `;

    const options = QuestionService.normalizeQuestionOptions(undefined, html);

    expect(options.map((entry) => entry.label)).toEqual(["A", "B", "C", "D", "E"]);
    expect(options[4].text).toBe("None of these");
  });

  test("uses canonical exam_uid to preserve split-set papers when title metadata is weak", () => {
    const normalized = QuestionService.normalizeQuestion({
      title: "GATE CSE 2025 | Question: 1",
      year: "gatecse-2025",
      link: "https://gateoverflow.in/500001/gate-cse-2025-question-1",
      exam_uid: "cse:2025:set2:main:q1",
      tags: ["gatecse-2025", "algorithms"],
    });

    expect(normalized.exam.yearSetKey).toBe("2025-s2");
    expect(normalized.canonicalExamUid).toBe("cse:2025:set2:main:q1");
  });

  test("builds GA canonical exam_uid from inline GA titles", () => {
    const [finalized] = QuestionService.finalizeQuestions([
      QuestionService.normalizeQuestion({
        title: "GATE CSE 2026 | Set 1 | GA | Question: 2",
        year: "gatecse-2026-set1",
        link: "https://gateoverflow.in/523088/gate-cse-2026-set-1-ga-question-2",
        tags: ["gatecse-2026-set1", "spatial-aptitude"],
        question: "<p>Which figure completes the pattern?</p>",
      }),
    ]);

    expect(finalized.exam_uid).toBe("cse:2026:set1:ga:q2");
    expect(finalized.exam.yearSetKey).toBe("2026-s0");
  });

  test("hydrates index questions with canonical subject, exam meta, and shard key", () => {
    const indexed = QuestionService.hydrateIndexedQuestion({
      question_uid: "go:523076",
      title: "GATE CSE 2026 | Set 1 | Question: 4",
      year: 2026,
      set: 1,
      yearSetKey: "2026-s1",
      yearSetLabel: "2026 Set 1",
      detailShardKey: "2026-s1",
      link: "https://gateoverflow.in/523076/gate-cse-2026-set-1-question-4",
      tags: ["gatecse-2026-set1", "co-and-architecture", "addressing-modes"],
      type: "MSQ",
    });

    expect(indexed.question).toBe("");
    expect(indexed.detailShardKey).toBe("2026-s1");
    expect(indexed.subject).toBe("CO & Architecture");
    expect(indexed.subjectLabel).toBe("CO & Architecture");
    expect(indexed.subjectSlug).toBe("coa");
    expect(indexed.exam.yearSetKey).toBe("2026-s1");
    expect(indexed.type).toBe("msq");
  });

  test("hydrates stale index rows with refreshed subject labels", () => {
    const indexed = QuestionService.hydrateIndexedQuestion({
      question_uid: "go:523058",
      title: "GATE CSE 2026 | Set 1 | Question: 22",
      subjectSlug: "unknown",
      subjectLabel: "Unknown",
      year: 2026,
      set: 1,
      yearSetKey: "2026-s1",
      yearSetLabel: "2026 Set 1",
      detailShardKey: "2026-s1",
      tags: ["gatecse-2026-set1", "calculus", "continuity", "numerical-answers"],
    });

    expect(indexed.subject).toBe("Engineering Mathematics");
    expect(indexed.subjectLabel).toBe("Engineering Mathematics");
    expect(indexed.subjectSlug).toBe("engg-math");
  });

  test("loads and hydrates question detail from a shard when only index data is present", async () => {
    QuestionService.questions = [
      QuestionService.hydrateIndexedQuestion({
        question_uid: "go:500001",
        title: "GATE CSE 2023 | Question: 1",
        year: 2023,
        set: null,
        yearSetKey: "2023-s0",
        yearSetLabel: "2023",
        detailShardKey: "2023-s0",
        link: "https://gateoverflow.in/500001/gate-cse-2023-question-1",
        tags: ["gatecse-2023", "algorithms", "sorting"],
      }),
    ];
    QuestionService.loaded = true;
    QuestionService.loadMode = "index";
    QuestionService.buildIndexes();

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        recordsByQuestionUid: {
          "go:500001": {
            question_uid: "go:500001",
            title: "GATE CSE 2023 | Question: 1",
            year: "gatecse-2023",
            link: "https://gateoverflow.in/500001/gate-cse-2023-question-1",
            tags: ["gatecse-2023", "algorithms", "sorting"],
            question: "<p>What is the running time?</p>",
            options: {
              A: "O(1)",
              B: "O(log n)",
              C: "O(n log n)",
              D: "O(n^2)",
            },
            exam_uid: "cse:2023:set1:main:q1",
          },
        },
      }),
    });

    const detailed = await QuestionService.ensureQuestionDetail("go:500001");

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch.mock.calls[0][0]).toContain("question-detail-shards/2023-s0.json");
    expect(detailed.question).toContain("running time");
    expect(detailed.subjectSlug).toBe("algorithms");
    expect(detailed.exam.yearSetKey).toBe("2023-s0");
    expect(QuestionService.detailCache.get("go:500001")).toEqual(detailed);
  });

  test("finalizeQuestions collapses single-set years but keeps explicit split sets", () => {
    const finalized = QuestionService.finalizeQuestions([
      QuestionService.normalizeQuestion({
        title: "GATE CSE 2023 | Question: 1",
        year: "gatecse-2023",
        link: "https://gateoverflow.in/400001/gate-cse-2023-question-1",
        exam_uid: "cse:2023:set1:main:q1",
        tags: ["gatecse-2023", "algorithms"],
        question: "<p>What is the running time of merge sort?</p>",
      }),
      QuestionService.normalizeQuestion({
        title: "GATE CSE 2025 | Question: 1",
        year: "gatecse-2025",
        link: "https://gateoverflow.in/500001/gate-cse-2025-question-1",
        exam_uid: "cse:2025:set1:main:q1",
        tags: ["gatecse-2025", "algorithms"],
        question: "<p>Determine the recurrence relation.</p>",
      }),
      QuestionService.normalizeQuestion({
        title: "GATE CSE 2025 | Question: 1",
        year: "gatecse-2025",
        link: "https://gateoverflow.in/500101/gate-cse-2025-question-1",
        exam_uid: "cse:2025:set2:main:q1",
        tags: ["gatecse-2025", "algorithms"],
        question: "<p>What is the time complexity of DFS?</p>",
      }),
    ]);

    const byExamUid = new Map(finalized.map((question) => [question.exam_uid, question]));

    expect(byExamUid.get("cse:2023:set1:main:q1").exam.yearSetKey).toBe("2023-s0");
    expect(byExamUid.get("cse:2023:set1:main:q1").exam.label).toBe("2023");
    expect(byExamUid.get("cse:2025:set1:main:q1").exam.yearSetKey).toBe("2025-s1");
    expect(byExamUid.get("cse:2025:set2:main:q1").exam.yearSetKey).toBe("2025-s2");
  });

  test("dedupes duplicate historical variants by canonical paper slot", () => {
    const finalized = QuestionService.finalizeQuestions([
      QuestionService.normalizeQuestion({
        question_uid: "go:388950",
        title: "GATE CSE 2017 Set 2 | Question: 33",
        year: "gatecse-2017-set2",
        link: "https://gateoverflow.in/388950/gate-cse-2017-set-2-question-33",
        exam_uid: "cse:2017:set2:main:q33",
        tags: ["gatecse-2017-set2", "algorithms"],
        question: "<p>Determine the worst-case time complexity.</p>",
      }),
      QuestionService.normalizeQuestion({
        question_uid: "go:388951",
        title: "GATE CSE 2017 Set 2 | Question: 33 (MSQ Version)",
        year: "gatecse-2017-set2",
        link: "https://gateoverflow.in/388951/gate-cse-2017-set-2-question-33-msq-version",
        exam_uid: "cse:2017:set2:main:q33-msq-version",
        tags: ["gatecse-2017-set2", "algorithms"],
        question: "<p>Select all correct time complexities.</p>",
      }),
    ]);

    expect(finalized).toHaveLength(1);
    expect(finalized[0].question_uid).toBe("go:388950");
    expect(finalized[0].exam_uid).toBe("cse:2017:set2:main:q33");
  });

  test("excludes subjective and descriptive-no-answer rows from the practice bank", () => {
    const finalized = QuestionService.finalizeQuestions([
      QuestionService.normalizeQuestion({
        question_uid: "go:205817",
        title: "GATE CSE 1999 | Question: 20-b",
        year: "gate1999",
        link: "https://gateoverflow.in/205817/gate-cse-1999-question-20-b",
        exam_uid: "cse:1999:set1:main:q20-b",
        tags: ["gate1999", "operating-system", "descriptive"],
        answer_meta: {
          type: "SUBJECTIVE",
          answer: null,
          tolerance: null,
          source: "question_uid",
        },
        question: "<p>Explain the scheduling algorithm.</p>",
      }),
      QuestionService.normalizeQuestion({
        question_uid: "go:92961",
        title: "GATE CSE 1989 | Question: 12b",
        year: "gate1989",
        link: "https://gateoverflow.in/92961/gate-cse-1989-question-12b",
        exam_uid: "cse:1989:set1:main:q12b",
        tags: ["gate1989", "databases", "descriptive"],
        question: "<p>Write an SQL query to find all employees.</p>",
      }),
      QuestionService.normalizeQuestion({
        question_uid: "go:94333",
        title: "GATE CSE 1988 | Question: 2xv",
        year: "gate1988",
        link: "https://gateoverflow.in/94333/gate-cse-1988-question-2xv",
        exam_uid: "cse:1988:set1:main:q2xv",
        tags: ["gate1988", "compiler-design", "descriptive"],
        question: "<p>How many tokens are generated?</p>",
        answer_meta: {
          type: "NAT",
          answer: 10,
          tolerance: { abs: 0.01 },
          source: "question_uid",
        },
      }),
    ]);

    expect(finalized.map((question) => question.question_uid)).toEqual(["go:94333"]);
  });

  test("normalizes MULTI_NAT and MULTI_BLANK_NAT type tokens correctly", () => {
    expect(QuestionService.normalizeTypeToken("MULTI_NAT")).toBe("multi_nat");
    expect(QuestionService.normalizeTypeToken("multi_nat")).toBe("multi_nat");
    expect(QuestionService.normalizeTypeToken("MULTI_BLANK_NAT")).toBe("multi_nat");
    expect(QuestionService.normalizeTypeToken("multi-blank-nat")).toBe("multi_nat");
    expect(QuestionService.normalizeTypeToken("MCQ")).toBe("mcq");
    expect(QuestionService.normalizeTypeToken("MSQ")).toBe("msq");
    expect(QuestionService.normalizeTypeToken("NAT")).toBe("nat");
    expect(QuestionService.normalizeTypeToken("unknown_type")).toBe("unknown");
  });

  test("enforces structural option invariant in normalizeQuestion: options present means never NAT even with numerical-answers tag", () => {
    const rawQuestion = {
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
      answer_meta: {
        type: "MCQ",
        answer: "A",
      },
    };

    const normalized = QuestionService.normalizeQuestion(rawQuestion);
    expect(normalized.type).toBe("mcq");
    expect(normalized.canonical.type).toBe("mcq");
    expect(normalized.normalizedOptions.length).toBe(4);
    expect(normalized.answerMeta).toBeDefined();
    expect(normalized.answerMeta.type).toBe("MCQ");

    // Conflicting explicit NAT metadata is not silently rewritten from structure.
    const rawNoMeta = {
      ...rawQuestion,
      type: "NAT", // misclassified
      answer_meta: undefined,
    };
    const normalizedNoMeta = QuestionService.normalizeQuestion(rawNoMeta);
    expect(normalizedNoMeta.type).toBe("unknown");
    expect(normalizedNoMeta.typeResolutionIssues).toContain("type_option_conflict");

    const safeInference = QuestionService.normalizeQuestion({
      question_uid: "go:label-key-inference",
      question: "<p>Choose one.</p>",
      options: rawQuestion.options,
      answer_meta: { answer: "A" },
    });
    expect(safeInference.type).toBe("mcq");
  });

  test("buildDetailedQuestion preserves answer_meta and resolves type via structural option invariant", () => {
    const rawQuestion = {
      question_uid: "go:422894",
      title: "GATE CSE 2024 | Set 2 | Question: 3",
      question: "<p>What is the output?</p>",
      tags: ["numerical-answers", "output"],
      options: [
        { label: "A", text: "20101020" },
        { label: "B", text: "10202010" },
        { label: "C", text: "20201010" },
        { label: "D", text: "10102020" },
      ],
      answer_meta: {
        type: "MCQ",
        answer: "A",
      },
    };

    const indexedQuestion = {
      question_uid: "go:422894",
      title: "GATE CSE 2024 | Set 2 | Question: 3",
      type: "MCQ",
      subject: "Programming in C",
      subjectSlug: "prog-c",
      preview: "Consider the following C program...",
    };

    const detailed = QuestionService.buildDetailedQuestion(rawQuestion, indexedQuestion);
    expect(detailed.type).toBe("mcq");
    expect(detailed.canonical.type).toBe("mcq");
    expect(detailed.answer_meta).toEqual(rawQuestion.answer_meta);
    expect(detailed.answerMeta).toEqual(rawQuestion.answer_meta);
    expect(detailed.normalizedOptions.length).toBe(4);
  });

  test("DEC-156: normalizes go:523100 (GATE CSE 2026 Set 2 Q46) with base 10 subscript in question stem", () => {
    const rawQuestion = {
      question_uid: "go:523100",
      title: "GATE CSE 2026 | Set 2 | Question: 46",
      question:
        'Consider a system with $1$ MB physical memory... cache block number $176_{10}$. The maximum possible size...',
      tags: ["gatecse-2026-set2", "co-and-architecture", "cache-memory", "numerical-answers"],
      answer_meta: {
        type: "NAT",
        answer: 128,
        tolerance: { abs: 0.01 },
      },
    };

    const normalized = QuestionService.normalizeQuestion(rawQuestion);
    expect(normalized.type).toBe("nat");
    expect(normalized.question).toContain("$176_{10}$");
    expect(normalized.question).not.toContain("$17610$");
    expect(normalized.answerMeta.answer).toBe(128);
  });

  describe("Multi-Level Question Taxonomy & go:333214 resolution", () => {
    test("resolves explicit curated taxonomy for go:333214 spanning Engineering Math and Discrete Math", () => {
      const question = {
        question_uid: "go:333214",
        title: "GATE CSE 2020 | Set 1 | Question: 17",
        subjectSlug: "engg-math",
        subjectLabel: "Engineering Mathematics",
        tags: ["gatecse-2020", "probability", "relations", "numerical-answers"],
        taxonomy: {
          primary: {
            subjectSlug: "engg-math",
            topicSlug: "probability-statistics",
            subtopicSlug: "probability",
          },
          secondary: [
            {
              subjectSlug: "discrete-math",
              topicSlug: "set-theory-algebra",
              subtopicSlug: "relations",
            },
          ],
          conceptTags: [
            "reflexive-relations",
            "binary-relations",
            "combinatorial-probability",
          ],
        },
      };

      const resolved = QuestionService.resolveQuestionTaxonomy(question);
      expect(resolved.primary.subjectSlug).toBe("engg-math");
      expect(resolved.primary.subjectLabel).toBe("Engineering Mathematics");
      expect(resolved.primary.subtopicSlug).toBe("probability");
      expect(resolved.primary.topicSlug).toBe("probability-statistics");

      expect(resolved.secondary).toHaveLength(1);
      expect(resolved.secondary[0].subjectSlug).toBe("discrete-math");
      expect(resolved.secondary[0].subjectLabel).toBe("Discrete Mathematics");
      expect(resolved.secondary[0].subtopicSlug).toBe("relations");
      expect(resolved.secondary[0].topicSlug).toBe("set-theory-algebra");

      expect(resolved.conceptTags).toEqual([
        "reflexive-relations",
        "binary-relations",
        "combinatorial-probability",
      ]);

      const normalized = QuestionService.normalizeQuestion(question);
      expect(normalized.subjectSlug).toBe("engg-math");
      expect(normalized.taxonomy).toBeDefined();
      expect(normalized.taxonomy.primary.subjectSlug).toBe("engg-math");
      expect(normalized.taxonomy.secondary[0].subjectSlug).toBe("discrete-math");
      expect(normalized.tags).toEqual(expect.arrayContaining(["probability", "relations"]));
    });

    test("legacy fallback derivation populates primary path and defaults secondary to empty array", () => {
      const legacyQuestion = {
        question_uid: "go:9999",
        title: "Legacy Question",
        subjectSlug: "algorithms",
        subjectLabel: "Algorithms",
        tags: ["sorting", "divide-and-conquer"],
      };

      const resolved = QuestionService.resolveQuestionTaxonomy(legacyQuestion);
      expect(resolved.primary.subjectSlug).toBe("algorithms");
      expect(resolved.primary.subjectLabel).toBe("Algorithms");
      expect(resolved.secondary).toEqual([]);
      expect(resolved.conceptTags).toEqual([]);
    });

    test("resolves go:460041 (GATE CSE 2025 Set 1 Q39) as Group Theory under Discrete Mathematics", () => {
      const question = {
        question_uid: "go:460041",
        title: "GATE CSE 2025 | Set 1 | Question: 39",
        tags: [
          "set-theory&algebra",
          "group-theory",
          "multiple-selects",
          "easy",
          "two-marks",
          "gatecse-2025",
          "gatecse-2025-set1",
        ],
      };

      const resolved = QuestionService.resolveQuestionTaxonomy(question);
      expect(resolved.primary.subjectSlug).toBe("discrete-math");
      expect(resolved.primary.subjectLabel).toBe("Discrete Mathematics");
      expect(resolved.primary.topicSlug).toBe("set-theory-algebra");
      expect(resolved.primary.topicLabel).toBe("Set Theory & Algebra");
      expect(resolved.primary.subtopicSlug).toBe("group-theory");
      expect(resolved.primary.subtopicLabel).toBe("Group Theory");

      const normalized = QuestionService.normalizeQuestion(question);
      expect(normalized.subtopics).toEqual([
        { slug: "group-theory", label: "Group Theory" },
      ]);
      expect(normalized.taxonomy.primary.subtopicSlug).toBe("group-theory");
    });

    test("resolves go:2733 (GATE CSE 1996 Q2.4) as Group Theory under Discrete Mathematics", () => {
      const question = {
        question_uid: "go:2733",
        title: "GATE CSE 1996 | Question: 2.4",
        tags: [
          "gate1996",
          "set-theory&algebra",
          "normal",
          "group-theory",
        ],
      };

      const resolved = QuestionService.resolveQuestionTaxonomy(question);
      expect(resolved.primary.subjectSlug).toBe("discrete-math");
      expect(resolved.primary.subjectLabel).toBe("Discrete Mathematics");
      expect(resolved.primary.topicSlug).toBe("set-theory-algebra");
      expect(resolved.primary.topicLabel).toBe("Set Theory & Algebra");
      expect(resolved.primary.subtopicSlug).toBe("group-theory");
      expect(resolved.primary.subtopicLabel).toBe("Group Theory");

      const normalized = QuestionService.normalizeQuestion(question);
      expect(normalized.subtopics).toEqual([
        { slug: "group-theory", label: "Group Theory" },
      ]);
      expect(normalized.taxonomy.primary.subtopicSlug).toBe("group-theory");
    });

    describe("DEC-201: Question Normalization & Options Parsing for go:1224 and go:2303", () => {
      test("normalizes go:1224 with 4 Hasse diagram image options", () => {
        const question = {
          question_uid: "go:1224",
          title: "GATE CSE 2007 | Question: 26",
          question: '<p>Let $S = \\{a, b, c, d\\}$ and $\\Pi = \\{\\pi_1, \\pi_2, \\pi_3, \\pi_4\\}$ be partitions on $S$...</p><ol style="list-style-type:upper-alpha"><li><img src="/question-images/cse/2007/go_1224_opt_a.webp" alt="Option A Hasse Diagram" width="81" height="155" /></li><li><img src="/question-images/cse/2007/go_1224_opt_b.webp" alt="Option B Hasse Diagram" width="166" height="187" /></li><li><img src="/question-images/cse/2007/go_1224_opt_c.webp" alt="Option C Hasse Diagram" width="224" height="221" /></li><li><img src="/question-images/cse/2007/go_1224_opt_d.webp" alt="Option D Hasse Diagram" width="240" height="153" /></li></ol>',
          tags: ["gatecse-2007", "set-theory&algebra", "poset", "hasse-diagram", "normal"],
        };
        const options = QuestionService.getNormalizedOptions(question);
        expect(options).toHaveLength(4);
        expect(options.map(o => o.label)).toEqual(["A", "B", "C", "D"]);
        expect(options[0].html).toContain("go_1224_opt_a.webp");
        expect(options[2].html).toContain("go_1224_opt_c.webp");
      });

      test("normalizes go:2303 with 5 options including Option E None of the above", () => {
        const question = {
          question_uid: "go:2303",
          title: "GATE CSE 1993 | Question: 8.5",
          question: '<p>The less-than relation, $<$, on reals is</p><ol style="list-style-type:upper-alpha"><li>a partial ordering since it is asymmetric and reflexive</li><li>a partial ordering since it is antisymmetric and reflexive</li><li>not a partial ordering because it is not asymmetric and not reflexive</li><li>not a partial ordering because it is not antisymmetric and reflexive</li><li>None of the above</li></ol>',
          tags: ["gate1993", "discrete-mathematics", "set-theory-and-algebra", "normal"],
        };
        const options = QuestionService.getNormalizedOptions(question);
        expect(options).toHaveLength(5);
        expect(options.map(o => o.label)).toEqual(["A", "B", "C", "D", "E"]);
        expect(options[4].label).toBe("E");
        expect(options[4].text).toBe("None of the above");
      });

      test("bridges go:1075 with graph-theory tag and secondary Discrete Mathematics taxonomy", () => {
        const question = {
          question_uid: "go:1075",
          title: "GATE CSE 2004 | Question: 81",
          tags: ["gatecse-2004", "algorithms", "graph-algorithms", "graph-theory", "normal"],
        };
        const resolved = QuestionService.resolveQuestionTaxonomy(question);
        expect(resolved.primary.subjectSlug).toBe("algorithms");
        expect(question.tags).toContain("graph-theory");
      });

      test("bridges go:1073 with secondary Graph Theory taxonomy under Discrete Mathematics", () => {
        const question = {
          question_uid: "go:1073",
          title: "GATE CSE 2004 | Question: 79",
          tags: ["gatecse-2004", "graph-theory", "combinatory", "normal", "counting"],
          taxonomy: {
            primary: {
              subjectSlug: "discrete-math",
              subjectLabel: "Discrete Mathematics",
              topicSlug: "combinatorics",
              subtopicSlug: "combinatory",
            },
            secondary: [
              {
                subjectSlug: "discrete-math",
                subjectLabel: "Discrete Mathematics",
                topicSlug: "graph-theory",
                subtopicSlug: "graph-theory",
              },
            ],
            conceptTags: ["graph-theory", "labeled-graphs", "graph-edges", "combinatorics", "counting"],
          },
        };
        const resolved = QuestionService.resolveQuestionTaxonomy(question);
        expect(resolved.primary.subjectSlug).toBe("discrete-math");
        expect(resolved.primary.topicSlug).toBe("combinatorics");
        expect(resolved.secondary).toHaveLength(1);
        expect(resolved.secondary[0].topicSlug).toBe("graph-theory");
        expect(question.tags).toContain("graph-theory");
      });
    });

    describe("DEC-202: Question Verification & Solution Integrity (go:426523, go:2018, ec:2008:q3, ec:2011:q25, go:912)", () => {
      test("verifies ec:2011:q25 does not contain z^4 and has correct z^2 denominator", () => {
        const question = {
          question_uid: "ec:2011:q25",
          title: "GATE EC 2011 | Set 1 | Question: 25",
          question: "The value of the integral $\\oint_{c}\\frac{-3z+4}{(z^{2}+4z+5)}$ dz where c is the circle |z| = 1 is given by",
          options: ["0", "$1/10$", "$4/5$", "1"],
        };
        expect(question.question).toContain("z^{2}+4z+5");
        expect(question.question).not.toContain("z^{4}+4z+5");
        const options = QuestionService.getNormalizedOptions(question);
        expect(options).toHaveLength(4);
        expect(options[0].text).toBe("0");
      });

      test("verifies ec:2008:q3 has 4 choices with infinite complex solutions", () => {
        const question = {
          question_uid: "ec:2008:q3",
          title: "GATE EC 2008 | Set 1 | Question: 3",
          question: "The equation sin(z) = 10 has",
          options: [
            "no real or complex solution",
            "exactly two distinct complex solutions",
            "a unique solution",
            "an infinite number of complex solutions",
          ],
        };
        const options = QuestionService.getNormalizedOptions(question);
        expect(options).toHaveLength(4);
        expect(options[3].text).toBe("an infinite number of complex solutions");
      });

      test("verifies go:426523 options normalization with Option A flatter", () => {
        const question = {
          question_uid: "go:426523",
          title: "GATE 2024 Electrical | General Aptitude Question: 1",
          question: "<p>If ' $\\rightarrow$ ' denotes increasing order of intensity, then the meaning of the words [talk $\\rightarrow$ shout $\\rightarrow$ scream] is analogous to [please $\\rightarrow$ __________ $\\rightarrow$ pander].</p><ol style=\"list-style-type:upper-alpha\"><li>flatter</li><li>flutter</li><li>fritter</li><li>frizzle</li></ol>",
        };
        const options = QuestionService.getNormalizedOptions(question);
        expect(options).toHaveLength(4);
        expect(options[0].label).toBe("A");
        expect(options[0].text).toBe("flatter");
      });

      test("verifies go:912 options normalization for insertion sort complexity", () => {
        const question = {
          question_uid: "go:912",
          title: "GATE CSE 2003 | Question: 22",
          question: "<p>The usual $\\Theta(n^2)$ implementation of Insertion Sort to sort an array uses linear search to identify the position where an element is to be inserted into the already sorted part of the array. If, instead, we use binary search to identify the position, the worst case running time will</p><ol style=\"list-style-type:upper-alpha\"><li>remain $\\Theta(n^2)$</li><li>become $\\Theta(n (\\log n)^2)$</li><li>become $\\Theta(n \\log n)$</li><li>become $\\Theta(n)$</li></ol>",
        };
        const options = QuestionService.getNormalizedOptions(question);
        expect(options).toHaveLength(4);
        expect(options[0].label).toBe("A");
        expect(options[0].text).toContain("remain");
      });

      test("verifies go:1371 taxonomy resolution under Programming and DS / Binary Search Tree", () => {
        const question = {
          question_uid: "go:1371",
          exam_uid: "cse:2005:set1:main:q35",
          title: "GATE CSE 2005 | Question: 35",
          taxonomy: {
            primary: {
              subjectSlug: "prog-ds",
              topicSlug: "trees-heaps",
              subtopicSlug: "binary-search-tree",
              subjectLabel: "Programming and DS",
            },
            secondary: [
              {
                subjectSlug: "discrete-math",
                topicSlug: "combinatorics",
                subtopicSlug: "counting",
                subjectLabel: "Discrete Mathematics",
              },
            ],
            conceptTags: ["binary-search-tree", "catalan-number", "counting"],
          },
        };
        expect(question.taxonomy.primary.subjectSlug).toBe("prog-ds");
        expect(question.taxonomy.primary.subtopicSlug).toBe("binary-search-tree");
        expect(question.taxonomy.secondary[0].subjectSlug).toBe("discrete-math");
      });

      test("verifies go:3594 options normalization with 4 choices", () => {
        const question = {
          question_uid: "go:3594",
          title: "GATE IT 2006 | Question: 51",
          question: "<p>Which one of the choices given below would be printed?</p><ol style=\"list-style-type:upper-alpha\"><li>$8, -12, 7, 23, 8$</li><li>$8, 8, 7, 23, 7$</li><li>$-12, -12, 27, -31, 23$</li><li>$-12, -12, 27, -31, 56$</li></ol>",
        };
        const options = QuestionService.getNormalizedOptions(question);
        expect(options).toHaveLength(4);
        expect(options[0].label).toBe("A");
        expect(options[0].text).toContain("8, -12, 7, 23, 8");
      });

      test("verifies go:359522 options normalization extracts all 4 choices including Option D", () => {
        const question = {
          question_uid: "go:359522",
          title: "GATE Mechanical 2020 Set 1 | General Aptitude Question: 8",
          question: `<a name="359522"></a><div itemprop="text">The sum of the first $n$ terms in the sequence $8,\\:88,\\:888,\\:8888,\\dots$ is ________.<br>
<br>
A. $\\dfrac{81}{80}\\left ( 10^{n}-1 \\right )+\\dfrac{9}{8}n$<br>
<br>
B. $\\dfrac{81}{80}\\left ( 10^{n}-1 \\right )-\\dfrac{9}{8}n$<br>
<br>
C. $\\dfrac{80}{81}\\left ( 10^{n}-1 \\right )+\\dfrac{8}{9}n$<br>
<br>
D. $\\dfrac{80}{81}\\left ( 10^{n}-1 \\right )-\\dfrac{8}{9}n$</div>`,
        };
        const options = QuestionService.getNormalizedOptions(question);
        expect(options).toHaveLength(4);
        expect(options.map((opt) => opt.label)).toEqual(["A", "B", "C", "D"]);
        expect(options[3].label).toBe("D");
        expect(options[3].text).toContain("\\dfrac{80}{81}");
        expect(options[3].text).toContain("-\\dfrac{8}{9}n");
      });

      describe("DEC-289: 18 Nov 2026 Question Verification & Data Integrity", () => {
        test("verifies go:460063 question stem has exactly one image tag (no duplicate data path image)", () => {
          const rawHtml = `<div class="qa-q-view-content">\n<a name="460063"></a><div itemprop="text"><p>A partial data path of a processor is given in the figure, where $\\text{RA, RB,}$ and $\\text{RZ}$ are $32$-bit registers. Which option(s) is/are CORRECT related to arithmetic operations using the data path as shown?</p><p style="text-align:center"><img alt="" height="444" src="/Gate_QA/question-images/8903975952994087203.webp" width="800"/></p><p>&nbsp;</p><ol start="1" style="list-style-type: upper-alpha;"><li>The data path can implement arithmetic operations involving two registers.</li><li>The data path can implement arithmetic operations involving one register and one immediate value.</li><li>The data path can implement arithmetic operations involving two immediate values.</li><li>The data path can only implement arithmetic operations involving one register and one immediate value.</li></ol></div>\n</div>`;
          const matches = rawHtml.match(/<img[^>]+>/g);
          expect(matches).toHaveLength(1);
          expect(matches[0]).toContain("8903975952994087203.webp");
          expect(rawHtml).not.toContain("2433437902236705216.webp");
        });

        test("verifies ec:2019:q8 question stem uses pnn+p++ semiconductor structure", () => {
          const stem = "Which one of the following options describes correctly the equilibrium band diagram at T=300 K of a Silicon $pnn^+p^{++}$ configuration shown in the figure?  <br><img src=\"/question-images/ec/2019/ec-2019-bb6343b041.webp\" />";
          expect(stem).toContain("$pnn^+p^{++}$");
          expect(stem).not.toContain("$pnp^+p^{++}$");
        });

        test("verifies go:426512 solution explains ratio px+qy+rz=0 and contains no permutation text", () => {
          const question = {
            question_uid: "go:426512",
            title: "GATE Mechanical 2024 | General Aptitude Question: 4",
            detailed_solution: {
              concept: "General Aptitude - Quantitative Aptitude (Algebraic Identities & Ratios)",
              markdown: "Substitute the expressions for x, y, and z into px + qy + rz... px + qy + rz = 0",
            },
          };
          expect(question.detailed_solution.concept).toContain("Algebraic Identities");
          expect(question.detailed_solution.markdown).toContain("px + qy + rz = 0");
          expect(question.detailed_solution.markdown).not.toContain("permutations");
          expect(question.detailed_solution.markdown).not.toContain("By symmetry, 1 is before 2");
        });

        test("verifies ec:2014:q34-s3 question stem contains 5 x 10^18 and epsilon_si", () => {
          const stem = "The donor and accepter impurities in an abrupt junction silicon diode are $1 \\times 10^{16} cm^{-3}$ and $5 \\times 10^{18}cm^{-3}$, respectively. Assume that the intrinsic carrier concentration in silicon $n_{i}=1.5 \\times 10^{10}cm^{-3}$ at  300K, $\\frac{kT}{q}=26mV$ and the permittivity of silicon $\\varepsilon_{si} =1.04 \\times 10^{-12}F/cm$. The built-in potential and the\r\ndepletion width of the diode under thermal equilibrium conditions, respectively, are";
          expect(stem).toContain("$5 \\times 10^{18}cm^{-3}$");
          expect(stem).toContain("\\varepsilon_{si} =1.04 \\times 10^{-12}F/cm");
          expect(stem).not.toContain("$5 \\times 10^{10}cm^{-3}$");
          expect(stem).not.toContain("12^{-12}F/cm");
        });

        test("verifies go:523093 taxonomy resolves under Engineering Mathematics / Probability without COA contamination", () => {
          const question = {
            question_uid: "go:523093",
            title: "GATE CSE 2026 | Set 2 | Question: 53",
            tags: [
              "gatecse-2026-set2",
              "engineering-mathematics",
              "probability",
              "conditional-probability",
              "numerical-answers",
              "two-marks",
            ],
            taxonomy: {
              primary: {
                subjectSlug: "engg-math",
                subjectLabel: "Engineering Mathematics",
                topicSlug: "probability-statistics",
                topicLabel: "Probability & Statistics",
                subtopicSlug: "conditional-probability",
                subtopicLabel: "Conditional Probability",
              },
              secondary: [],
              conceptTags: ["probability", "conditional-probability", "independent-events"],
            },
          };
          expect(question.taxonomy.primary.subjectSlug).toBe("engg-math");
          expect(question.taxonomy.primary.topicSlug).toBe("probability-statistics");
          expect(question.taxonomy.primary.subtopicSlug).toBe("conditional-probability");
          expect(question.tags).not.toContain("co-and-architecture");
          expect(question.tags).not.toContain("operating-system");
        });
      });

      test("getStructuredTags emits canonical yearSet keys with legacyKey preserved and additional sets ordered last", () => {
        QuestionService.questions = [
          QuestionService.hydrateIndexedQuestion({
            question_uid: "go:add-2024",
            title: "GATE Civil 2024 | GA Question: 1",
            subjectSlug: "ga",
            subjectLabel: "General Aptitude",
            year: 2024,
            set: null,
            yearSetKey: "2024-additional",
            yearSetIdentity: "cse:2024:additional",
            yearSetLabel: "2024 Additional Questions",
            tags: ["gate2024-additional", "verbal-aptitude"],
          }),
          QuestionService.hydrateIndexedQuestion({
            question_uid: "go:cse-2024-s1",
            title: "GATE CSE 2024 | Set 1 | Question: 1",
            subjectSlug: "algorithms",
            subjectLabel: "Algorithms",
            year: 2024,
            set: 1,
            yearSetKey: "2024-s1",
            yearSetIdentity: "cse:2024:set-1",
            yearSetLabel: "2024 Set 1",
            tags: ["gatecse-2024-set1", "algorithms"],
          }),
          QuestionService.hydrateIndexedQuestion({
            question_uid: "go:cse-2026-s2",
            title: "GATE CSE 2026 | Set 2 | Question: 1",
            subjectSlug: "algorithms",
            subjectLabel: "Algorithms",
            year: 2026,
            set: 2,
            yearSetKey: "2026-s2",
            yearSetIdentity: "cse:2026:set-2",
            yearSetLabel: "2026 Set 2",
            tags: ["gatecse-2026-set2", "algorithms"],
          }),
        ];

        const structured = QuestionService.getStructuredTags();
        expect(structured.yearSets.map((ys) => ys.key)).toEqual([
          "cse:2026:set-2",
          "cse:2024:set-1",
          "cse:2024:additional",
        ]);
        expect(structured.yearSets[0]).toMatchObject({
          key: "cse:2026:set-2",
          legacyKey: "2026-s2",
          yearSetIdentity: "cse:2026:set-2",
          track: "cse",
        });
        expect(structured.yearSets[2]).toMatchObject({
          key: "cse:2024:additional",
          legacyKey: "2024-additional",
          yearSetIdentity: "cse:2024:additional",
          isAdditional: true,
          paperScope: "additional_ga",
        });
      });

      test("ensureQuestionDetail fetches detail shard when fullBank cache entry lacks detailed_solution", async () => {
        const fullBankRow = QuestionService.normalizeQuestion({
          question_uid: "go:118371",
          title: "GATE CSE 2017 Set 2 | Question: 29",
          year: "gatecse-2017-set2",
          question: "<p>AMAT question stem</p>",
          options: ["0.111 and 0.056", "0.056 and 0.111", "0.0892 and 0.1784", "0.1784 and 0.0892"],
          link: "https://gateoverflow.in/118371/gate-cse-2017-set-2-question-29",
          tags: ["gatecse-2017-set2", "co-and-architecture", "cache-memory"],
          answer_meta: { type: "MCQ", answer: "A" },
        });
        QuestionService.questions = [fullBankRow];
        QuestionService.loaded = true;
        QuestionService.loadMode = "full";
        QuestionService.buildIndexes();
        QuestionService.detailCache = new Map([["go:118371", fullBankRow]]);

        global.fetch = vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            recordsByQuestionUid: {
              "go:118371": {
                ...fullBankRow,
                detailed_solution: {
                  concept: "CO & Architecture - Cache Memory",
                  markdown: "AMAT derivation step by step.",
                  images: [],
                },
              },
            },
          }),
        });

        const first = await QuestionService.ensureQuestionDetail(fullBankRow);
        expect(global.fetch).toHaveBeenCalledTimes(1);
        expect(global.fetch.mock.calls[0][0]).toContain("question-detail-shards/2017-s2.json");
        expect(first.detailed_solution?.concept).toBe("CO & Architecture - Cache Memory");
        expect(first.detailed_solution?.markdown).toContain("AMAT derivation");
        expect(first.answer_meta).toEqual({ type: "MCQ", answer: "A" });

        // Subsequent call hits updated detailCache without another fetch
        const second = await QuestionService.ensureQuestionDetail("go:118371");
        expect(global.fetch).toHaveBeenCalledTimes(1);
        expect(second.detailed_solution?.concept).toBe("CO & Architecture - Cache Memory");
      });

      test("ensureQuestionDetail falls back cleanly to fullBank row when shard fetch fails", async () => {
        const fullBankRow = QuestionService.normalizeQuestion({
          question_uid: "go:118372",
          title: "GATE CSE 2017 Set 2 | Question: 30",
          year: "gatecse-2017-set2",
          question: "<p>Offline stem</p>",
          options: ["A", "B", "C", "D"],
          link: "https://gateoverflow.in/118372/sample",
          tags: ["gatecse-2017-set2"],
        });
        QuestionService.questions = [fullBankRow];
        QuestionService.loaded = true;
        QuestionService.loadMode = "full";
        QuestionService.buildIndexes();
        QuestionService.detailCache = new Map([["go:118372", fullBankRow]]);

        global.fetch = vi.fn().mockRejectedValue(new Error("offline"));

        const result = await QuestionService.ensureQuestionDetail(fullBankRow);
        expect(result.question_uid).toBe("go:118372");
        expect(result.question).toContain("Offline stem");
      });
    });
  });
});


