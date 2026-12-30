import { describe, expect, test } from "vitest";
import {
  getWeekRangeForDateKey,
  getLatestActiveDateKey,
  filterPracticeEvents,
  aggregatePracticePeriod,
  buildDailySeries,
  buildWeeklySeries,
  buildCustomSubjectTestUrl,
  formatDateKeyLabel,
  resolveQuestionBranch,
} from "./practiceLog";

const makeEvent = (overrides = {}) => ({
  storageKey: "go:1001",
  title: "GATE CSE 2022 | Q1",
  subjectSlug: "os",
  subjectLabel: "Operating System",
  subtopics: [{ slug: "scheduling", label: "Scheduling" }],
  type: "MCQ",
  submittedAt: "2026-12-30T10:00:00.000Z",
  dateKey: "2026-12-30",
  correct: true,
  durationMs: 60000,
  source: "practice",
  ...overrides,
});

describe("practiceLog utility", () => {
  test("getWeekRangeForDateKey computes Monday-Sunday range across year boundary", () => {
    // 2026-12-30 is a Wednesday
    const range = getWeekRangeForDateKey("2026-12-30");
    expect(range.startDateKey).toBe("2026-12-28");
    expect(range.endDateKey).toBe("2027-01-03");
    expect(range.label).toContain("Dec 28, 2026");
    expect(range.label).toContain("Jan 3, 2027");

    // Same-month week: 2026-12-10 (Thursday) -> Dec 7..13
    const sameMonth = getWeekRangeForDateKey("2026-12-10");
    expect(sameMonth.startDateKey).toBe("2026-12-07");
    expect(sameMonth.endDateKey).toBe("2026-12-13");
    expect(sameMonth.label).toBe("Dec 7–13");
  });

  test("formatDateKeyLabel handles Today, Yesterday, and older dates", () => {
    expect(formatDateKeyLabel("2026-12-30", "2026-12-30")).toBe("Today, Dec 30");
    expect(formatDateKeyLabel("2026-12-29", "2026-12-30")).toBe("Yesterday, Dec 29");
    expect(formatDateKeyLabel("2026-12-15", "2026-12-30")).toBe("Dec 15");
    expect(formatDateKeyLabel("2025-12-15", "2026-12-30")).toBe("Dec 15, 2025");
  });

  test("getLatestActiveDateKey finds newest valid dateKey", () => {
    expect(getLatestActiveDateKey([])).toBe("");
    expect(getLatestActiveDateKey([
      makeEvent({ dateKey: "2026-12-20" }),
      makeEvent({ dateKey: "2026-12-29" }),
      makeEvent({ dateKey: "2026-12-24" }),
    ])).toBe("2026-12-29");
  });

  test("filterPracticeEvents respects day, week, 30d, all, source, and subject filters", () => {
    const events = [
      makeEvent({ storageKey: "go:1", dateKey: "2026-12-30", source: "practice", subjectSlug: "os" }),
      makeEvent({ storageKey: "go:2", dateKey: "2026-12-28", source: "mock", subjectSlug: "dbms" }),
      makeEvent({ storageKey: "go:3", dateKey: "2026-12-05", source: "practice", subjectSlug: "os" }),
      makeEvent({ storageKey: "go:4", dateKey: "2026-11-15", source: "mock", subjectSlug: "cn" }),
    ];

    expect(filterPracticeEvents(events, { period: "day", dateKey: "2026-12-30", todayKey: "2026-12-30" }).map((e) => e.storageKey)).toEqual(["go:1"]);
    expect(filterPracticeEvents(events, { period: "week", dateKey: "2026-12-30", todayKey: "2026-12-30" }).map((e) => e.storageKey)).toEqual(["go:1", "go:2"]);
    expect(filterPracticeEvents(events, { period: "30d", todayKey: "2026-12-30" }).map((e) => e.storageKey)).toEqual(["go:1", "go:2", "go:3"]);
    expect(filterPracticeEvents(events, { period: "all", todayKey: "2026-12-30" }).length).toBe(4);
    expect(filterPracticeEvents(events, { period: "all", source: "mock", todayKey: "2026-12-30" }).map((e) => e.storageKey)).toEqual(["go:2", "go:4"]);
    expect(filterPracticeEvents(events, { period: "all", source: "practice", todayKey: "2026-12-30" }).map((e) => e.storageKey)).toEqual(["go:1", "go:3"]);
    expect(filterPracticeEvents(events, { period: "all", subjectSlug: "os", todayKey: "2026-12-30" }).map((e) => e.storageKey)).toEqual(["go:1", "go:3"]);
  });

  test("aggregatePracticePeriod handles retry recovery semantics and accuracy rates", () => {
    const events = [
      // Q1: wrong then right in same period -> recovered (final right, first-try wrong)
      makeEvent({ storageKey: "go:1", subjectSlug: "os", subjectLabel: "Operating System", submittedAt: "2026-12-30T08:00:00Z", correct: false, durationMs: 40000 }),
      makeEvent({ storageKey: "go:1", subjectSlug: "os", subjectLabel: "Operating System", submittedAt: "2026-12-30T09:00:00Z", correct: true, durationMs: 30000 }),
      // Q2: right on first try
      makeEvent({ storageKey: "go:2", subjectSlug: "os", subjectLabel: "Operating System", submittedAt: "2026-12-30T10:00:00Z", correct: true, durationMs: 50000 }),
      // Q3: still wrong (mock)
      makeEvent({ storageKey: "go:3", subjectSlug: "dbms", subjectLabel: "Databases", submittedAt: "2026-12-30T11:00:00Z", correct: false, durationMs: 80000, source: "mock" }),
    ];

    const agg = aggregatePracticePeriod(events);
    expect(agg.totals.uniqueQuestionCount).toBe(3);
    expect(agg.totals.totalSubmissions).toBe(4);
    expect(agg.totals.rightCount).toBe(1);
    expect(agg.totals.recoveredCount).toBe(1);
    expect(agg.totals.wrongCount).toBe(1);
    expect(agg.totals.solvedCount).toBe(2);
    expect(agg.totals.firstTryRightCount).toBe(1);
    expect(agg.totals.hasRetries).toBe(true);
    expect(agg.totals.accuracyRate).toBeCloseTo(2 / 3, 4);
    expect(agg.totals.firstTryAccuracyRate).toBeCloseTo(1 / 3, 4);
    expect(agg.totals.totalDurationMs).toBe(200000);

    // Subjects sorted by uniqueQuestions desc, then accuracy asc
    expect(agg.subjects.map((s) => s.subjectSlug)).toEqual(["os", "dbms"]);
    expect(agg.subjects[0].uniqueQuestions).toBe(2);
    expect(agg.subjects[0].solvedCount).toBe(2);
    expect(agg.subjects[0].recoveredCount).toBe(1);
    expect(agg.subjects[1].wrongCount).toBe(1);

    // Questions sorted latest-first
    expect(agg.questions.map((q) => q.storageKey)).toEqual(["go:3", "go:2", "go:1"]);
    expect(agg.questions[0].outcome).toBe("wrong");
    expect(agg.questions[0].source).toBe("mock");
    expect(agg.questions[1].outcome).toBe("right");
    expect(agg.questions[2].outcome).toBe("recovered");
    expect(agg.questions[2].attemptCount).toBe(2);
  });

  test("buildDailySeries and buildWeeklySeries emit contiguous buckets with right/wrong/accuracy", () => {
    const events = [
      makeEvent({ storageKey: "go:1", dateKey: "2026-12-30", correct: true }),
      makeEvent({ storageKey: "go:2", dateKey: "2026-12-30", correct: false }),
      makeEvent({ storageKey: "go:3", dateKey: "2026-12-22", correct: true }),
    ];

    const daily = buildDailySeries(events, { endDateKey: "2026-12-30", days: 14 });
    expect(daily).toHaveLength(14);
    expect(daily[13].dateKey).toBe("2026-12-30");
    expect(daily[13].right).toBe(1);
    expect(daily[13].wrong).toBe(1);
    expect(daily[13].total).toBe(2);
    expect(daily[13].accuracyPercent).toBe(50);

    const weekly = buildWeeklySeries(events, { endDateKey: "2026-12-30", weeks: 12 });
    expect(weekly).toHaveLength(12);
    expect(weekly[11].dateKey).toBe("2026-12-28");
    expect(weekly[11].total).toBe(2);
    expect(weekly[10].dateKey).toBe("2026-12-21");
    expect(weekly[10].right).toBe(1);
    expect(weekly[10].total).toBe(1);
  });

  test("buildCustomSubjectTestUrl omits non-testable slugs and encodes valid params", () => {
    expect(buildCustomSubjectTestUrl({ subjects: ["unknown"] })).toBeNull();
    expect(buildCustomSubjectTestUrl({ subjects: ["general"] })).toBeNull();
    expect(buildCustomSubjectTestUrl({ subjects: ["legacy-other"] })).toBeNull();
    expect(buildCustomSubjectTestUrl({ subjects: [] })).toBeNull();

    const url = buildCustomSubjectTestUrl({
      subjects: ["os", "unknown"],
      subtopics: ["scheduling"],
      solvedFilter: "all",
      count: 25,
    });
    expect(url).toBe("/mock?stage=setup&mode=custom&subjects=os&subtopics=scheduling&solvedFilter=all&count=25");

    const invalidFilterUrl = buildCustomSubjectTestUrl({
      subjects: ["da:machine-learning"],
      solvedFilter: "bogus",
      count: 999,
      ga: 0,
    });
    expect(invalidFilterUrl).toBe("/mock?stage=setup&mode=custom&subjects=da%3Amachine-learning&ga=0");
  });

  test("resolveQuestionBranch maps titles and storageKey prefixes accurately", () => {
    expect(resolveQuestionBranch({ storageKey: "go:100" }, "GATE CSE 2004 | Question: 54")).toEqual({ key: "cse", label: "GATE CSE" });
    expect(resolveQuestionBranch({ storageKey: "ugcnet:544429" }, "UGC NET CSE | December 2009 | Part 2 | Question: 37")).toEqual({ key: "ugcnet", label: "UGC NET" });
    expect(resolveQuestionBranch({ storageKey: "pp:ce:2022:q1-s1" }, "GATE Civil 2022 Set 1 | General Aptitude Question: 1")).toEqual({ key: "ce", label: "GATE CE" });
    expect(resolveQuestionBranch({ storageKey: "go:999" }, "GATE CH 2023 | General Aptitude Question: 6")).toEqual({ key: "ch", label: "GATE CH" });
    expect(resolveQuestionBranch({ storageKey: "pp:ec:2024:q10" }, "GATE ECE 2024 | General Aptitude Question: 10")).toEqual({ key: "ec", label: "GATE EC" });
    expect(resolveQuestionBranch({ storageKey: "isro:cs:2020:q12" }, "")).toEqual({ key: "isro", label: "ISRO" });
    expect(resolveQuestionBranch({ storageKey: "APT-QNT-1001" }, "")).toEqual({ key: "aptitude", label: "Special Aptitude" });
    expect(resolveQuestionBranch({ storageKey: "da:2024:q15" }, "")).toEqual({ key: "da", label: "GATE DA" });
    expect(resolveQuestionBranch({ storageKey: "go:523037" }, "")).toEqual({ key: "cse", label: "GATE CSE" });
    expect(resolveQuestionBranch({ storageKey: "go:523037" }, "go:523037")).toEqual({ key: "cse", label: "GATE CSE" });
    expect(resolveQuestionBranch({ storageKey: "da:2024:q1" }, "GATE DS&AI 2024 | Question: 1")).toEqual({ key: "da", label: "GATE DA" });
    expect(resolveQuestionBranch({ storageKey: "go:123" }, "GATE DS 2025 | Question: 2")).toEqual({ key: "da", label: "GATE DA" });
  });
});

