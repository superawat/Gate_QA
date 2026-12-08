/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { UgcnetQuestionService } from "./UgcnetQuestionService";

describe("UgcnetQuestionService", () => {
  beforeEach(() => {
    UgcnetQuestionService.reset();
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    UgcnetQuestionService.reset();
  });

  test("initializes slim search-index, preserves marks=2/negativeMarks=0, omits Paper 1 by default, and lazy-hydrates paper shard", async () => {
    const mockManifest = {
      version: 1,
      totalQuestions: 3,
      csQuestions: 2,
      generalQuestions: 1,
      papers: [{ shardKey: "ugcnet-2026-june-p2", count: 2 }],
    };

    const mockSearchIndex = {
      questions: [
        {
          question_uid: "ugcnet:544429",
          exam_uid: "ugcnet:2026-june:p2:q1",
          title: "UGC NET CSE | June 2026 | Part 2 | Question: 1",
          link: "https://gateoverflow.in/544429/ugc-net-2026",
          origin_year: 2026,
          origin_month: "june",
          paper_part: 2,
          paper_track: "cs",
          type: "MCQ",
          answer_status: "resolved",
          scorable: true,
          marks: 2,
          negativeMarks: 0,
          subject: "algorithms",
          subtopic: "dynamic-programming",
          preview: "Find the longest common subsequence...",
          detailShardKey: "ugcnet-2026-june-p2",
        },
        {
          question_uid: "ugcnet:999001",
          exam_uid: "ugcnet:2023-june:p2:q5",
          title: "UGC NET CSE | June 2023 | Part 2 | Question: 5",
          link: "https://gateoverflow.in/999001/unkeyed",
          origin_year: 2023,
          origin_month: "june",
          paper_part: 2,
          paper_track: "cs",
          type: null,
          answer_status: "pending_official_key",
          scorable: false,
          marks: 2,
          negativeMarks: 0,
          subject: "os",
          preview: "Pending key question...",
          detailShardKey: "ugcnet-2023-june-p2",
        },
        {
          question_uid: "ugcnet:888001",
          exam_uid: "ugcnet:2026-june:p1:q1",
          title: "UGC NET | June 2026 | Part 1 | Question: 1",
          link: "https://gateoverflow.in/888001/paper-1",
          origin_year: 2026,
          origin_month: "june",
          paper_part: 1,
          paper_track: "general",
          type: "MCQ",
          answer_status: "resolved",
          scorable: true,
          marks: 2,
          negativeMarks: 0,
          subject: "paper-1",
          preview: "Teaching aptitude question...",
          detailShardKey: "ugcnet-2026-june-p1",
        },
      ],
    };

    const mockAnswers = {
      records_by_question_uid: {
        "ugcnet:544429": {
          question_uid: "ugcnet:544429",
          type: "MCQ",
          answer: ["A", "C"],
          status: "multi_accepted",
          source: "verified_derivation",
        },
        "ugcnet:888001": {
          question_uid: "ugcnet:888001",
          type: "MTA",
          answer: "MTA",
          status: "marks_to_all",
          source: "official_answer_patch",
        },
      },
    };

    const mockShard = {
      shardKey: "ugcnet-2026-june-p2",
      questions: [
        {
          question_uid: "ugcnet:544429",
          exam_uid: "ugcnet:2026-june:p2:q1",
          title: "UGC NET CSE | June 2026 | Part 2 | Question: 1",
          link: "https://gateoverflow.in/544429/ugc-net-2026",
          origin_year: 2026,
          origin_month: "june",
          paper_part: 2,
          paper_track: "cs",
          question: "<p>Full HTML stem</p>",
          options: [
            { label: "A", text: "Opt A", html: "Opt A" },
            { label: "B", text: "Opt B", html: "Opt B" },
            { label: "C", text: "Opt C", html: "Opt C" },
            { label: "D", text: "Opt D", html: "Opt D" },
          ],
          type: "MCQ",
          answer_status: "multi_accepted",
          scorable: true,
          marks: 2,
          negativeMarks: 0,
          subject: "algorithms",
          detailShardKey: "ugcnet-2026-june-p2",
        },
      ],
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const s = String(url);
      if (s.includes("data/ugcnet/manifest.json")) {
        return new Response(JSON.stringify(mockManifest), { status: 200 });
      }
      if (s.includes("data/ugcnet/search-index.json")) {
        return new Response(JSON.stringify(mockSearchIndex), { status: 200 });
      }
      if (s.includes("data/ugcnet/answers-ugcnet.json")) {
        return new Response(JSON.stringify(mockAnswers), { status: 200 });
      }
      if (s.includes("data/ugcnet/papers/ugcnet-2026-june-p2.json")) {
        return new Response(JSON.stringify(mockShard), { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    });

    await UgcnetQuestionService.init();
    expect(UgcnetQuestionService.loaded).toBe(true);
    expect(UgcnetQuestionService.questions).toHaveLength(3);

    const csTags = UgcnetQuestionService.getStructuredTags({ includePaper1: false });
    expect(csTags.subjects.map((s) => s.slug)).not.toContain("ugcnet:paper-1");
    expect(csTags.yearSets.map((y) => y.key)).toEqual([
      "ugcnet:2026-june:p2",
      "ugcnet:2023-june:p2",
    ]);

    const allTags = UgcnetQuestionService.getStructuredTags({ includePaper1: true });
    expect(allTags.subjects.map((s) => s.slug)).toContain("ugcnet:paper-1");
    expect(allTags.yearSets.map((y) => y.key)).toContain("ugcnet:2026-june:p1");

    // Unkeyed record returns null (never MCQ with answer: null)
    expect(UgcnetQuestionService.getAnswerForQuestion({ question_uid: "ugcnet:999001" })).toBeNull();

    // Multi-accepted & MTA answer records
    expect(UgcnetQuestionService.getAnswerForQuestion({ question_uid: "ugcnet:544429" })).toMatchObject({
      type: "MCQ",
      answer: ["A", "C"],
    });
    expect(UgcnetQuestionService.getAnswerForQuestion({ question_uid: "ugcnet:888001" })).toMatchObject({
      type: "MTA",
      answer: "MTA",
    });

    // Lazy shard hydration fetches paper shard once
    const hydrated = await UgcnetQuestionService.ensureQuestionDetail("ugcnet:544429");
    expect(hydrated?.question).toContain("Full HTML stem");
    expect(hydrated?.question).toContain("question-options");
    expect(hydrated?.marks).toBe(2);
    expect(hydrated?.negativeMarks).toBe(0);

    const shardFetches = fetchSpy.mock.calls.filter(([u]) => String(u).includes("ugcnet-2026-june-p2.json"));
    expect(shardFetches).toHaveLength(1);
    await UgcnetQuestionService.ensureQuestionDetail("ugcnet:544429");
    expect(fetchSpy.mock.calls.filter(([u]) => String(u).includes("ugcnet-2026-june-p2.json"))).toHaveLength(1);
  });
});
