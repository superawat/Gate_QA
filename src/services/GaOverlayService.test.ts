import { beforeEach, describe, expect, test, vi } from "vitest";
import { GaOverlayService } from "./GaOverlayService";
import { AnswerService } from "./AnswerService";
import { BranchQuestionService } from "./BranchQuestionService";
import { DaQuestionService } from "./DaQuestionService";
import { QuestionService } from "./QuestionService";

const MOCK_OVERLAY_PAYLOAD = {
  version: "1.0.0",
  subtopicCatalog: [
    ["verbal-aptitude", "Verbal Aptitude"],
    ["quantitative-aptitude", "Quantitative Aptitude"],
  ],
  questionCount: 4,
  questions: [
    {
      uid: "ce:2011:ga:q2",
      gk: "ga:eq:2011:test1",
      tr: "ce",
      trs: ["ce", "cse", "me"],
      au: ["ce:2011:ga:q2", "go:2165", "me:2011:ga:q2"],
      sp: [
        ["cse", 2011, 0, 1, "go:2165"],
        ["me", 2011, 1, 2, "me:2011:ga:q2"],
        ["ce", 2011, 1, 2, ""],
      ],
      sub: [0],
      y: 2011,
      n: 2,
      t: "GATE CE 2011 | Set 1 | GA | Question: 2",
      q: "The question below consists of a pair of related words.",
    },
    {
      uid: "go:422971",
      gk: "ga:eq:2024:col1",
      tr: "da",
      trs: ["cse", "da"],
      as: { "go:422971": "both" },
      sp: [
        ["cse", 2024, "add", 1, "", "GATE DS&AI 2024 | GA Q1"],
        ["da", 2024, 1, 1, ""],
      ],
      sub: [0, 1],
      ss: "general-aptitude",
      y: 2024,
      n: 1,
      t: "GATE DA 2024 | Question: 56",
      q: "Silly to daff analogy question.",
    },
    {
      uid: "go:2364",
      tr: "cse",
      sub: [0],
      y: 2010,
      s: 0,
      n: 1,
      t: "GATE CSE 2010 | Question: 56",
      q: "His rather casual remarks on politics.",
    },
    {
      uid: "APT-99999",
      tr: "aptitude",
      sub: [1],
      y: 2023,
      n: 1,
      t: "Special Aptitude leaked row",
      q: "Should be stripped by APT guard.",
    },
  ],
};

const MOCK_GA_ANSWERS_PAYLOAD = {
  version: "1.0.0",
  records_by_question_uid: {
    "ce:2011:ga:q2": { type: "MCQ", answer: "A" },
    "go:2165": { type: "MCQ", answer: "A" },
    "me:2011:ga:q2": { type: "MCQ", answer: "A" },
    "go:422971": { type: "MCQ", answer: "D" },
    "go:2364": { type: "MCQ", answer: "B" },
  },
};

describe("GaOverlayService (Phase 2 lightweight loader & detail dispatcher)", () => {
  beforeEach(() => {
    GaOverlayService.reset();
    BranchQuestionService.resetAll();
    DaQuestionService.reset();
    AnswerService.answersByQuestionUid = {};
    AnswerService.answersByUid = {};
    AnswerService.answersByExamUid = {};
    AnswerService.loaded = false;
    QuestionService.clearBranch();
    vi.restoreAllMocks();
  });

  test("init() deduplicates index fetch, excludes APT-*, builds alias/stream lookups, and skips answers", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("data/ga/all-branches-search-index.json")) {
        return { ok: true, json: async () => MOCK_OVERLAY_PAYLOAD } as any;
      }
      throw new Error(`Unexpected fetch during init(): ${url}`);
    });
    global.fetch = fetchMock as any;

    const [first, second] = await Promise.all([GaOverlayService.init(), GaOverlayService.init()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first).toBe(second);
    expect(GaOverlayService.isLoaded()).toBe(true);
    expect(GaOverlayService.areAnswersLoaded()).toBe(false);

    // APT-99999 must be excluded cleanly
    expect(GaOverlayService.getQuestions().map((q) => q.question_uid)).toEqual([
      "ce:2011:ga:q2",
      "go:422971",
      "go:2364",
    ]);

    // Alias + legacy_uid lookups resolve to canonical group
    expect(GaOverlayService.getQuestionByUid("go:2165")?.question_uid).toBe("ce:2011:ga:q2");
    expect(GaOverlayService.getQuestionByUid("me:2011:ga:q2")?.question_uid).toBe("ce:2011:ga:q2");
    expect(GaOverlayService.getQuestionByUid("pp:ce:2011:q57")?.question_uid).toBe("ce:2011:ga:q2");
    expect(GaOverlayService.getAliasUids("go:2165")).toEqual([
      "ce:2011:ga:q2",
      "go:2165",
      "me:2011:ga:q2",
    ]);
    expect(GaOverlayService.getAliasTargets("go:422971")).toEqual([
      { uid: "go:422971", stream: "both" },
    ]);

    // Structured tags aggregate across source_papers without duplicating groups
    const tags = GaOverlayService.getStructuredTags();
    expect(tags.subjects).toEqual([{ slug: "ga", label: "General Aptitude", count: 3 }]);
    expect(tags.structuredSubtopics?.ga?.map((s) => s.slug)).toEqual([
      "quantitative-aptitude",
      "verbal-aptitude",
    ]);
    expect(tags.yearSets?.find((ys) => ys.yearSetIdentity === "me:2011:set-1")?.count).toBe(1);
    expect(tags.yearSets?.find((ys) => ys.yearSetIdentity === "da:2024:set-1")?.count).toBe(1);
  });

  test("resolves branch-shard detail (with uid -> legacy_uid fallback) and answers without full CSE download", async () => {
    const requestedUrls: string[] = [];
    global.fetch = vi.fn(async (url: string) => {
      requestedUrls.push(url);
      if (url.endsWith("data/ga/all-branches-search-index.json")) {
        return { ok: true, json: async () => MOCK_OVERLAY_PAYLOAD } as any;
      }
      if (url.endsWith("data/ga/ga-answers-v1.json")) {
        return { ok: true, json: async () => MOCK_GA_ANSWERS_PAYLOAD } as any;
      }
      if (url.endsWith("question-detail-shards/ce-2011-s1.json")) {
        return {
          ok: true,
          json: async () => ({
            recordsByQuestionUid: {
              // Stored strictly under legacy_uid to test uid -> legacy_uid fallback (CC-09)
              "pp:ce:2011:q57": {
                question: "<p>Full CE 2011 GA Q2 stem</p>",
                options: ["Opt A", "Opt B", "Opt C", "Opt D"],
                detailed_solution: { markdown: "### Option A derivation" },
              },
            },
          }),
        } as any;
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as any;

    const detailed = await GaOverlayService.ensureQuestionDetail("pp:me:2011:q57");
    expect(detailed?.question_uid).toBe("ce:2011:ga:q2");
    expect(detailed?.track).toBe("ce");
    expect(detailed?._isGaOverlay).toBe(true);
    expect(detailed?.question).toContain("Full CE 2011 GA Q2 stem");
    expect(detailed?.options).toEqual(["Opt A", "Opt B", "Opt C", "Opt D"]);
    expect((detailed?.detailed_solution as any)?.markdown).toContain("Option A");
    expect(detailed?.source_papers?.map((sp) => sp.uid)).toEqual([
      "go:2165",
      "me:2011:ga:q2",
      "ce:2011:ga:q2",
    ]);

    // Never fetched 6.14 MB CSE answers or branch search-index.json
    expect(requestedUrls.some((u) => u.includes("answers_by_question_uid_v1.json"))).toBe(false);
    expect(requestedUrls.some((u) => u.includes("data/ce/search-index.json"))).toBe(false);
    expect(AnswerService.getAnswerForQuestion(detailed)?.answer).toBe("A");
  });

  test("resolves da-shard detail and seeds DA answers without calling DaQuestionService.init() or downloading 68 KB DA answers", async () => {
    const requestedUrls: string[] = [];
    global.fetch = vi.fn(async (url: string) => {
      requestedUrls.push(url);
      if (url.endsWith("data/ga/all-branches-search-index.json")) {
        return { ok: true, json: async () => MOCK_OVERLAY_PAYLOAD } as any;
      }
      if (url.endsWith("data/ga/ga-answers-v1.json")) {
        return { ok: true, json: async () => MOCK_GA_ANSWERS_PAYLOAD } as any;
      }
      if (url.endsWith("data/da/shards/2024.json")) {
        return {
          ok: true,
          json: async () => ({
            recordsByQuestionUid: {
              "go:422971": {
                question_uid: "go:422971",
                title: "GATE DA 2024 | Question: 56",
                question: "<p>Silly -> ______ -> daff</p><ol><li>frown</li><li>fawn</li><li>vein</li><li>vain</li></ol>",
                link: "https://gateoverflow.in/422971",
                tags: ["gateda-2024", "general-aptitude", "mcq"],
              },
            },
          }),
        } as any;
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as any;

    await GaOverlayService.init();
    const row = GaOverlayService.getQuestionByUid("go:422971");
    const detailed = await GaOverlayService.ensureQuestionDetail(row);

    expect(detailed?.question_uid).toBe("go:422971");
    expect(detailed?.track).toBe("da");
    expect(detailed?.subjectSlug).toBe("ga");
    expect(detailed?._isGaOverlay).toBe(true);
    expect(detailed?.alias_streams?.["go:422971"]).toBe("both");
    expect(detailed?.answerMeta?.answer).toBe("D");
    expect(detailed?.question).toContain("Silly");
    expect(AnswerService.getAnswerForQuestion(detailed)?.answer).toBe("D");

    // Must not initialize full DA bank or fetch 68 KB DA answer registry
    expect(DaQuestionService.loaded).toBe(false);
    expect(requestedUrls.some((u) => u.includes("data/da/search-index.json"))).toBe(false);
    expect(requestedUrls.some((u) => u.includes("data/da/manifest.json"))).toBe(false);
    expect(requestedUrls.some((u) => u.includes("data/da/answers-by-question-uid-v1.json"))).toBe(false);
  });

  test("resolves cse-shard detail and grades via ga-answers-v1.json without AnswerService.init() (zero 6.14 MB fetch)", async () => {
    const requestedUrls: string[] = [];
    global.fetch = vi.fn(async (url: string) => {
      requestedUrls.push(url);
      if (url.endsWith("data/ga/all-branches-search-index.json")) {
        return { ok: true, json: async () => MOCK_OVERLAY_PAYLOAD } as any;
      }
      if (url.endsWith("data/ga/ga-answers-v1.json")) {
        return { ok: true, json: async () => MOCK_GA_ANSWERS_PAYLOAD } as any;
      }
      if (url.endsWith("question-detail-shards/2010-s0.json")) {
        return {
          ok: true,
          json: async () => ({
            recordsByQuestionUid: {
              "go:2364": {
                question_uid: "go:2364",
                title: "GATE CSE 2010 | Question: 56",
                year: 2010,
                question: "<p>His rather casual remarks on politics...</p><ol style=\"list-style-type:upper-alpha\"><li>betrays</li><li>betray</li><li>betrayed</li><li>betraying</li></ol>",
                tags: ["gatecse-2010", "verbal-aptitude"],
              },
            },
          }),
        } as any;
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as any;

    const detailed = await GaOverlayService.ensureQuestionDetail("go:2364");
    expect(detailed?.question_uid).toBe("go:2364");
    expect(detailed?.track).toBe("cse");
    expect(detailed?._isGaOverlay).toBe(true);
    expect(detailed?.normalizedOptions).toHaveLength(4);
    expect(AnswerService.getAnswerForQuestion(detailed)?.answer).toBe("B");
    expect(QuestionService.loaded).toBe(false);
    expect(AnswerService.loaded).toBe(false);
    expect(requestedUrls.some((u) => u.includes("answers_by_question_uid_v1.json"))).toBe(false);
    expect(requestedUrls.some((u) => u.includes("question-search-index.json"))).toBe(false);
  });

  test("records load errors and allows clean retry once back online", async () => {
    let failNext = true;
    global.fetch = vi.fn(async (url: string) => {
      if (failNext) throw new Error("Network offline");
      if (url.endsWith("data/ga/all-branches-search-index.json")) {
        return { ok: true, json: async () => MOCK_OVERLAY_PAYLOAD } as any;
      }
      throw new Error(`Unexpected url: ${url}`);
    }) as any;

    await expect(GaOverlayService.init()).rejects.toThrow("Network offline");
    expect(GaOverlayService.isLoaded()).toBe(false);
    expect(GaOverlayService.loadError).toContain("Network offline");

    failNext = false;
    const rows = await GaOverlayService.init();
    expect(rows).toHaveLength(3);
    expect(GaOverlayService.isLoaded()).toBe(true);
    expect(GaOverlayService.loadError).toBe("");
  });
});
