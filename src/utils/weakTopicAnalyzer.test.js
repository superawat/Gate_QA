import { describe, expect, test } from "vitest";

import { buildWeakTopicInsights, loadStudyActivityFast, mergeMockHistoryIntoProgress } from "./weakTopicAnalyzer";
import { BranchQuestionService } from "../services/BranchQuestionService";
import { QuestionService } from "../services/QuestionService";

describe("buildWeakTopicInsights", () => {
  test("builds subject and subtopic accuracy summaries from local progress", () => {
    const insights = buildWeakTopicInsights({
      questions: [
        {
          question_uid: "go:1",
          title: "GATE CSE 2025 | Question: 1",
          year: 2025,
          set: null,
          yearSetKey: "2025-s0",
          yearSetLabel: "2025",
          tags: ["discrete-mathematics", "graph-coloring"],
          type: "MCQ",
        },
        {
          question_uid: "go:2",
          title: "GATE CSE 2025 | Question: 2",
          year: 2025,
          set: null,
          yearSetKey: "2025-s0",
          yearSetLabel: "2025",
          tags: ["discrete-mathematics", "counting"],
          type: "MCQ",
        },
        {
          question_uid: "go:3",
          title: "GATE CSE 2025 | Question: 3",
          year: 2025,
          set: null,
          yearSetKey: "2025-s0",
          yearSetLabel: "2025",
          tags: ["operating-system", "context-switch"],
          type: "MCQ",
        },
      ],
      progressRecords: {
        "go:1": {
          attempts: 2,
          correctAttempts: 0,
          incorrectAttempts: 2,
          correct: false,
          lastSubmittedAt: "2026-04-01T10:00:00.000Z",
        },
        "go:2": {
          attempts: 1,
          correctAttempts: 1,
          incorrectAttempts: 0,
          correct: true,
          lastSubmittedAt: "2026-04-02T10:00:00.000Z",
        },
        "go:3": {
          attempts: 2,
          correctAttempts: 0,
          incorrectAttempts: 2,
          correct: false,
          lastSubmittedAt: "2026-04-03T10:00:00.000Z",
        },
      },
      solvedQuestionIds: ["go:2"],
    });

    expect(insights.subjects[0]).toMatchObject({
      label: "Operating System",
      attemptedCount: 2,
      attemptedQuestions: 1,
      recentMistakeStreak: 1,
    });
    expect(insights.subjects[0].accuracyRate).toBe(0);

    expect(insights.subjects[1]).toMatchObject({
      label: "Discrete Mathematics",
      attemptedCount: 3,
      attemptedQuestions: 2,
    });
    expect(insights.subjects[1].accuracyRate).toBeCloseTo(0.3333, 4);

    expect(insights.subtopics[0]).toMatchObject({
      label: "Context Switch",
      subjectLabel: "Operating System",
      attemptedCount: 2,
    });
    expect(insights.subtopics[0].accuracyRate).toBe(0);
  });

  test("ignores watched and skipped records that do not contain a real attempt", () => {
    const insights = buildWeakTopicInsights({
      questions: [
        {
          question_uid: "go:10",
          title: "GATE CSE 2025 | Question: 10",
          year: 2025,
          set: null,
          yearSetKey: "2025-s0",
          yearSetLabel: "2025",
          tags: ["algorithms", "greedy"],
          type: "MCQ",
        },
        {
          question_uid: "go:11",
          title: "GATE CSE 2025 | Question: 11",
          year: 2025,
          set: null,
          yearSetKey: "2025-s0",
          yearSetLabel: "2025",
          tags: ["algorithms", "dynamic-programming"],
          type: "MCQ",
        },
        {
          question_uid: "go:12",
          title: "GATE CSE 2025 | Question: 12",
          year: 2025,
          set: null,
          yearSetKey: "2025-s0",
          yearSetLabel: "2025",
          tags: ["operating-system", "context-switch"],
          type: "MCQ",
        },
      ],
      progressRecords: {
        "go:10": {
          status: "watched",
          attempts: 0,
          correctAttempts: 0,
          incorrectAttempts: 0,
          lastSubmittedAt: "2026-04-05T10:00:00.000Z",
        },
        "go:11": {
          status: "skipped",
          lastInput: "",
          lastSubmittedAt: "2026-04-05T11:00:00.000Z",
        },
        "go:12": {
          status: "attempted",
          attempts: 1,
          correctAttempts: 0,
          incorrectAttempts: 1,
          correct: false,
          lastInput: "B",
          lastSubmittedAt: "2026-04-05T12:00:00.000Z",
        },
      },
      solvedQuestionIds: [],
    });

    expect(insights.attemptedQuestionCount).toBe(1);
    expect(insights.subjects).toHaveLength(1);
    expect(insights.subjects[0]).toMatchObject({
      label: "Operating System",
      attemptedQuestions: 1,
      attemptedCount: 1,
      incorrectAttempts: 1,
    });
    expect(insights.wrongQuestions).toHaveLength(1);
    expect(insights.wrongQuestions[0]).toMatchObject({
      storageKey: "go:12",
      subjectLabel: "Operating System",
      incorrectAttempts: 1,
    });
  });

  test("builds review queue, time trend, difficulty, and streak summaries", () => {
    const insights = buildWeakTopicInsights({
      now: new Date("2026-05-08T10:00:00.000Z"),
      questions: [
        {
          question_uid: "go:20",
          title: "GATE CSE 2025 | Question: 20",
          year: 2025,
          set: null,
          yearSetKey: "2025-s0",
          yearSetLabel: "2025",
          tags: ["algorithms", "graphs"],
          type: "MCQ",
        },
        {
          question_uid: "go:21",
          title: "GATE CSE 2025 | Question: 21",
          year: 2025,
          set: null,
          yearSetKey: "2025-s0",
          yearSetLabel: "2025",
          tags: ["algorithms", "dynamic-programming"],
          type: "MCQ",
        },
        {
          question_uid: "go:22",
          title: "GATE CSE 2025 | Question: 22",
          year: 2025,
          set: null,
          yearSetKey: "2025-s0",
          yearSetLabel: "2025",
          tags: ["algorithms", "dynamic-programming"],
          type: "MCQ",
        },
      ],
      progressRecords: {
        "go:20": {
          attempts: 1,
          correctAttempts: 0,
          incorrectAttempts: 1,
          correct: false,
          lastSubmittedAt: "2026-05-05T10:00:00.000Z",
          reviewDueAt: "2026-05-07T10:00:00.000Z",
          totalDurationMs: 80000,
          timedAttemptCount: 1,
          history: [
            { submittedAt: "2026-05-05T10:00:00.000Z", correct: false, durationMs: 80000 },
          ],
        },
        "go:22": {
          attempts: 1,
          correctAttempts: 1,
          incorrectAttempts: 0,
          correct: true,
          lastSubmittedAt: "2026-05-06T10:00:00.000Z",
          reviewDueAt: "2026-05-30T10:00:00.000Z",
          totalDurationMs: 90000,
          timedAttemptCount: 1,
          history: [
            { submittedAt: "2026-05-06T10:00:00.000Z", correct: true, durationMs: 90000 },
          ],
        },
        "go:21": {
          attempts: 1,
          correctAttempts: 1,
          incorrectAttempts: 0,
          correct: true,
          lastSubmittedAt: "2026-05-07T10:00:00.000Z",
          reviewDueAt: "2026-05-10T10:00:00.000Z",
          totalDurationMs: 60000,
          timedAttemptCount: 1,
          history: [
            { submittedAt: "2026-05-07T10:00:00.000Z", correct: true, durationMs: 60000 },
          ],
        },
      },
    });

    expect(insights.reviewQueue).toHaveLength(1);
    expect(insights.reviewQueue[0]).toMatchObject({
      storageKey: "go:20",
      difficultyLabel: "Hard",
      daysOverdue: 1,
    });
    expect(insights.timeSummary).toMatchObject({
      totalDurationMs: 230000,
      timedAttemptCount: 3,
      averageDurationMs: 76667,
    });
    expect(insights.attemptTimeline.map((entry) => entry.date)).toEqual([
      "2026-05-05",
      "2026-05-06",
      "2026-05-07",
    ]);
    expect(insights.studyActivity).toMatchObject({
      activeDayCount: 3,
      currentStreak: 3,
      longestStreak: 3,
    });
    expect(insights.difficultySummary.counts.Hard).toBe(1);
    expect(insights.difficultySummary.hardQuestions[0].storageKey).toBe("go:20");
  });

  test("returns currentStreak=0 when last active date is 2+ days before now (BUG-G)", () => {
    const insights = buildWeakTopicInsights({
      now: new Date("2026-05-12T10:00:00.000Z"),
      questions: [
        {
          question_uid: "go:30",
          title: "GATE CSE 2025 | Question: 30",
          year: 2025,
          set: null,
          yearSetKey: "2025-s0",
          yearSetLabel: "2025",
          tags: ["algorithms", "sorting"],
          type: "MCQ",
        },
        {
          question_uid: "go:31",
          title: "GATE CSE 2025 | Question: 31",
          year: 2025,
          set: null,
          yearSetKey: "2025-s0",
          yearSetLabel: "2025",
          tags: ["algorithms", "sorting"],
          type: "MCQ",
        },
      ],
      progressRecords: {
        "go:30": {
          attempts: 1,
          correctAttempts: 0,
          incorrectAttempts: 1,
          correct: false,
          lastSubmittedAt: "2026-05-07T10:00:00.000Z",
          history: [
            { submittedAt: "2026-05-07T10:00:00.000Z", correct: false, durationMs: 30000 },
          ],
        },
        "go:31": {
          attempts: 1,
          correctAttempts: 1,
          incorrectAttempts: 0,
          correct: true,
          lastSubmittedAt: "2026-05-08T10:00:00.000Z",
          history: [
            { submittedAt: "2026-05-08T10:00:00.000Z", correct: true, durationMs: 40000 },
          ],
        },
      },
    });

    // Last active was May 8, now is May 12 — 4-day gap → streak must be 0
    expect(insights.studyActivity.currentStreak).toBe(0);
    // But the historical consecutive run (May 7-8) should still count as longestStreak
    expect(insights.studyActivity.longestStreak).toBe(2);
    expect(insights.studyActivity.activeDayCount).toBe(2);
  });

  test("counts streak days from practice activity across multiple days including reviews", () => {
    const insights = buildWeakTopicInsights({
      now: new Date("2026-05-02T12:00:00.000Z"),
      questions: [
        {
          question_uid: "go:35",
          title: "GATE CSE 2025 | Question: 35",
          year: 2025,
          set: null,
          yearSetKey: "2025-s0",
          yearSetLabel: "2025",
          tags: ["algorithms", "graphs"],
          type: "MCQ",
        },
      ],
      progressRecords: {
        "go:35": {
          attempts: 2,
          correctAttempts: 2,
          incorrectAttempts: 0,
          correct: true,
          firstSubmittedAt: "2026-05-01T10:00:00.000Z",
          lastSubmittedAt: "2026-05-02T10:00:00.000Z",
          history: [
            { submittedAt: "2026-05-01T10:00:00.000Z", correct: true, durationMs: 30000 },
            { submittedAt: "2026-05-02T10:00:00.000Z", correct: true, durationMs: 35000 },
          ],
        },
      },
      solvedQuestionIds: ["go:35"],
    });

    expect(insights.attemptTimeline.map((entry) => entry.date)).toEqual([
      "2026-05-01",
      "2026-05-02",
    ]);
    expect(insights.studyActivity.progressDateKeys).toEqual(["2026-05-01", "2026-05-02"]);
    expect(insights.studyActivity.activeDayCount).toBe(2);
    expect(insights.studyActivity.currentStreak).toBe(2);
  });

  test("maintains alive streak from yesterday while today attempts remain 0", () => {
    const values = new Map([
      ["gateqa_progress_v1", JSON.stringify({
        "go:50": {
          attempts: 1,
          correctAttempts: 1,
          incorrectAttempts: 0,
          correct: true,
          firstSubmittedAt: "2026-08-16T10:00:00",
          lastSubmittedAt: "2026-08-16T10:00:00",
          history: [
            { submittedAt: "2026-08-16T10:00:00", correct: true, durationMs: 30000 },
          ],
        },
      })],
    ]);
    const storage = {
      getItem: (key) => values.get(key) || null,
      setItem: (key, value) => values.set(key, value),
    };

    // Current time is morning of Aug 17 (0 attempts on Aug 17)
    const activity = loadStudyActivityFast({
      storage,
      now: new Date(2026, 7, 17, 9, 0, 0),
    });

    expect(activity.currentStreak).toBe(1); // Alive from Aug 16
    expect(activity.todayAttempts).toBe(0);  // 0 attempts on Aug 17!
    expect(activity.streakDateKeys).toEqual(["2026-08-16"]); // Aug 17 is NOT included
    expect(activity.lastActiveDate).toBe("2026-08-16");
  });

  test("uses a streak freeze to bridge a skipped day between practice days", () => {
    const values = new Map([
      ["gateqa_progress_v1", JSON.stringify({
        "go:36": {
          attempts: 1,
          correctAttempts: 1,
          incorrectAttempts: 0,
          correct: true,
          firstSubmittedAt: "2026-05-01T10:00:00.000Z",
          lastSubmittedAt: "2026-05-01T10:00:00.000Z",
          history: [
            { submittedAt: "2026-05-01T10:00:00.000Z", correct: true, durationMs: 30000 },
          ],
        },
        "go:37": {
          attempts: 1,
          correctAttempts: 1,
          incorrectAttempts: 0,
          correct: true,
          firstSubmittedAt: "2026-05-03T10:00:00.000Z",
          lastSubmittedAt: "2026-05-03T10:00:00.000Z",
          history: [
            { submittedAt: "2026-05-03T10:00:00.000Z", correct: true, durationMs: 30000 },
          ],
        },
      })],
      ["gateqa_streak_freeze_v1", JSON.stringify({
        available: 1,
        earnedCount: 0,
        consumedDates: [],
      })],
    ]);
    const storage = {
      getItem: (key) => values.get(key) || null,
      setItem: (key, value) => values.set(key, value),
    };

    const activity = loadStudyActivityFast({
      storage,
      now: new Date("2026-05-04T10:00:00.000Z"),
    });

    expect(activity.currentStreak).toBe(3);
    expect(activity.longestStreak).toBe(3);
    expect(activity.streakDateKeys).toEqual(["2026-05-01", "2026-05-02", "2026-05-03"]);
    expect(activity.streakFreeze.available).toBe(0);
    expect(activity.streakFreeze.consumedDates).toEqual(["2026-05-02"]);
    expect(JSON.parse(values.get("gateqa_streak_freeze_v1"))).toMatchObject({
      available: 0,
      consumedDates: ["2026-05-02"],
    });
  });

  test("earns 1 freeze shield after 3 consecutive active days, strictly capped at 1 reserve", () => {
    const makeProgress = (dates) => {
      const records = {};
      dates.forEach((d, idx) => {
        records[`go:${idx + 100}`] = {
          attempts: 1,
          correctAttempts: 1,
          incorrectAttempts: 0,
          correct: true,
          firstSubmittedAt: `${d}T10:00:00.000Z`,
          lastSubmittedAt: `${d}T10:00:00.000Z`,
          history: [{ submittedAt: `${d}T10:00:00.000Z`, correct: true, durationMs: 30000 }],
        };
      });
      return records;
    };

    // 2 days: not earned yet
    const values2Days = new Map([
      ["gateqa_progress_v1", JSON.stringify(makeProgress(["2026-05-01", "2026-05-02"]))],
    ]);
    const storage2 = {
      getItem: (k) => values2Days.get(k) || null,
      setItem: (k, v) => values2Days.set(k, v),
    };
    const act2 = loadStudyActivityFast({ storage: storage2, now: new Date("2026-05-02T12:00:00.000Z") });
    expect(act2.currentStreak).toBe(2);
    expect(act2.streakFreeze.available).toBe(0);

    // 3 days: earns 1 freeze!
    const values3Days = new Map([
      ["gateqa_progress_v1", JSON.stringify(makeProgress(["2026-05-01", "2026-05-02", "2026-05-03"]))],
    ]);
    const storage3 = {
      getItem: (k) => values3Days.get(k) || null,
      setItem: (k, v) => values3Days.set(k, v),
    };
    const act3 = loadStudyActivityFast({ storage: storage3, now: new Date("2026-05-03T12:00:00.000Z") });
    expect(act3.currentStreak).toBe(3);
    expect(act3.streakFreeze.available).toBe(1);
    expect(act3.badges).toContain("1 freeze ready");

    // 6 days: capped at 1 reserve!
    const values6Days = new Map([
      ["gateqa_progress_v1", JSON.stringify(makeProgress(["2026-05-01", "2026-05-02", "2026-05-03", "2026-05-04", "2026-05-05", "2026-05-06"]))],
    ]);
    const storage6 = {
      getItem: (k) => values6Days.get(k) || null,
      setItem: (k, v) => values6Days.set(k, v),
    };
    const act6 = loadStudyActivityFast({ storage: storage6, now: new Date("2026-05-06T12:00:00.000Z") });
    expect(act6.currentStreak).toBe(6);
    expect(act6.streakFreeze.available).toBe(1);
  });

  test("enforces 7-day rolling cooldown rate limit: cannot consume freeze within 6 days of last consumed freeze", () => {
    // Student consumed a freeze on 2026-05-02.
    // They practice on 2026-05-03, 2026-05-04, 2026-05-05 (earning a freeze back).
    // Then miss 2026-05-06 (only 4 days after 2026-05-02, cooldown is 7 days!).
    // And practice on 2026-05-07.
    // Because 2026-05-06 violates the 7-day cooldown, it cannot be bridged, breaking the streak.
    const values = new Map([
      ["gateqa_progress_v1", JSON.stringify({
        "go:1": { attempts: 1, correct: true, firstSubmittedAt: "2026-05-01T10:00:00.000Z", lastSubmittedAt: "2026-05-01T10:00:00.000Z", history: [{ submittedAt: "2026-05-01T10:00:00.000Z", correct: true, durationMs: 1000 }] },
        "go:2": { attempts: 1, correct: true, firstSubmittedAt: "2026-05-03T10:00:00.000Z", lastSubmittedAt: "2026-05-03T10:00:00.000Z", history: [{ submittedAt: "2026-05-03T10:00:00.000Z", correct: true, durationMs: 1000 }] },
        "go:3": { attempts: 1, correct: true, firstSubmittedAt: "2026-05-04T10:00:00.000Z", lastSubmittedAt: "2026-05-04T10:00:00.000Z", history: [{ submittedAt: "2026-05-04T10:00:00.000Z", correct: true, durationMs: 1000 }] },
        "go:4": { attempts: 1, correct: true, firstSubmittedAt: "2026-05-05T10:00:00.000Z", lastSubmittedAt: "2026-05-05T10:00:00.000Z", history: [{ submittedAt: "2026-05-05T10:00:00.000Z", correct: true, durationMs: 1000 }] },
        "go:5": { attempts: 1, correct: true, firstSubmittedAt: "2026-05-07T10:00:00.000Z", lastSubmittedAt: "2026-05-07T10:00:00.000Z", history: [{ submittedAt: "2026-05-07T10:00:00.000Z", correct: true, durationMs: 1000 }] },
      })],
      ["gateqa_streak_freeze_v1", JSON.stringify({
        available: 0,
        earnedCount: 1,
        consumedDates: ["2026-05-02"],
      })],
    ]);
    const storage = {
      getItem: (k) => values.get(k) || null,
      setItem: (k, v) => values.set(k, v),
    };
    const activity = loadStudyActivityFast({
      storage,
      now: new Date("2026-05-07T12:00:00.000Z"),
    });

    // 2026-05-06 was not bridged because cooldown between 2026-05-02 and 2026-05-06 is 4 days (< 7).
    // Current streak is only 1 (starting on 2026-05-07).
    expect(activity.currentStreak).toBe(1);
    expect(activity.streakFreeze.consumedDates).toEqual(["2026-05-02"]);
  });

  test("breaks streak when 2 or more consecutive days are missed", () => {
    // Practiced on May 1st and May 4th (May 2nd and 3rd missed = 2 consecutive missed days)
    const values = new Map([
      ["gateqa_progress_v1", JSON.stringify({
        "go:1": { attempts: 1, correct: true, firstSubmittedAt: "2026-05-01T10:00:00.000Z", lastSubmittedAt: "2026-05-01T10:00:00.000Z", history: [{ submittedAt: "2026-05-01T10:00:00.000Z", correct: true, durationMs: 1000 }] },
        "go:2": { attempts: 1, correct: true, firstSubmittedAt: "2026-05-04T10:00:00.000Z", lastSubmittedAt: "2026-05-04T10:00:00.000Z", history: [{ submittedAt: "2026-05-04T10:00:00.000Z", correct: true, durationMs: 1000 }] },
      })],
      ["gateqa_streak_freeze_v1", JSON.stringify({
        available: 1,
        earnedCount: 1,
        consumedDates: [],
      })],
    ]);
    const storage = {
      getItem: (k) => values.get(k) || null,
      setItem: (k, v) => values.set(k, v),
    };
    const activity = loadStudyActivityFast({
      storage,
      now: new Date("2026-05-04T12:00:00.000Z"),
    });

    // A multi-day gap cannot be bridged, streak resets to 1 (just May 4th)
    expect(activity.currentStreak).toBe(1);
    expect(activity.streakFreeze.consumedDates).toEqual([]);
    expect(activity.streakFreeze.available).toBe(1);
  });

  test("re-arms shield to 1 after practicing for 3 consecutive days post-freeze", () => {
    const values = new Map([
      ["gateqa_progress_v1", JSON.stringify({
        "go:1": { attempts: 1, correct: true, firstSubmittedAt: "2026-05-01T10:00:00.000Z", lastSubmittedAt: "2026-05-01T10:00:00.000Z", history: [{ submittedAt: "2026-05-01T10:00:00.000Z", correct: true, durationMs: 1000 }] },
        "go:2": { attempts: 1, correct: true, firstSubmittedAt: "2026-05-03T10:00:00.000Z", lastSubmittedAt: "2026-05-03T10:00:00.000Z", history: [{ submittedAt: "2026-05-03T10:00:00.000Z", correct: true, durationMs: 1000 }] },
        "go:3": { attempts: 1, correct: true, firstSubmittedAt: "2026-05-04T10:00:00.000Z", lastSubmittedAt: "2026-05-04T10:00:00.000Z", history: [{ submittedAt: "2026-05-04T10:00:00.000Z", correct: true, durationMs: 1000 }] },
        "go:4": { attempts: 1, correct: true, firstSubmittedAt: "2026-05-05T10:00:00.000Z", lastSubmittedAt: "2026-05-05T10:00:00.000Z", history: [{ submittedAt: "2026-05-05T10:00:00.000Z", correct: true, durationMs: 1000 }] },
      })],
      ["gateqa_streak_freeze_v1", JSON.stringify({
        available: 1,
        earnedCount: 1,
        consumedDates: [],
      })],
    ]);
    const storage = {
      getItem: (k) => values.get(k) || null,
      setItem: (k, v) => values.set(k, v),
    };
    const activity = loadStudyActivityFast({
      storage,
      now: new Date("2026-05-05T12:00:00.000Z"),
    });

    // 2026-05-02 was bridged (consumed 1 freeze).
    // Then on 2026-05-03, 2026-05-04, 2026-05-05 (3 consecutive days!), shield is re-armed!
    expect(activity.currentStreak).toBe(5);
    expect(activity.streakFreeze.consumedDates).toEqual(["2026-05-02"]);
    expect(activity.streakFreeze.available).toBe(1);
  });

  test("merges mock history into subject accuracy, weak topics, and timing summaries", () => {
    const storage = {
      getItem: (key) => {
        if (key !== "gateqa_mock_history_v1") {
          return null;
        }

        return JSON.stringify([
          {
            id: "mock-1",
            submittedAt: "2026-05-10T09:00:00.000Z",
            correctQuestions: [
              { questionUid: "go:41", timeSpentSeconds: 30 },
            ],
            incorrectQuestions: [
              { questionUid: "go:40", timeSpentSeconds: 45 },
            ],
          },
        ]);
      },
    };

    const merged = mergeMockHistoryIntoProgress({
      "go:40": {
        attempts: 1,
        correctAttempts: 1,
        incorrectAttempts: 0,
        correct: true,
        status: "correct",
        lastSubmittedAt: "2026-05-09T09:00:00.000Z",
        totalDurationMs: 30000,
        timedAttemptCount: 1,
        history: [
          { submittedAt: "2026-05-09T09:00:00.000Z", correct: true, durationMs: 30000 },
        ],
      },
    }, ["go:40"], storage);

    expect(merged.mockSummary).toMatchObject({
      attemptCount: 1,
      attemptedQuestionCount: 2,
      uniqueQuestionCount: 2,
      correctAttempts: 1,
      incorrectAttempts: 1,
      totalDurationMs: 75000,
      timedAttemptCount: 2,
      averageDurationMs: 37500,
    });
    expect(merged.progressRecords["go:40"]).toMatchObject({
      attempts: 2,
      correctAttempts: 1,
      incorrectAttempts: 1,
      correct: false,
      status: "incorrect",
      totalDurationMs: 75000,
      timedAttemptCount: 2,
      lastDurationMs: 45000,
    });

    const insights = buildWeakTopicInsights({
      questions: [
        {
          question_uid: "go:40",
          title: "GATE CSE 2025 | Question: 40",
          year: 2025,
          yearSetKey: "2025-s0",
          yearSetLabel: "2025",
          tags: ["algorithms", "graphs"],
          type: "MCQ",
        },
        {
          question_uid: "go:41",
          title: "GATE CSE 2025 | Question: 41",
          year: 2025,
          yearSetKey: "2025-s0",
          yearSetLabel: "2025",
          tags: ["operating-system", "process-synchronization"],
          type: "MCQ",
        },
      ],
      progressRecords: merged.progressRecords,
      solvedQuestionIds: merged.solvedQuestionIds,
      now: new Date("2026-05-10T12:00:00.000Z"),
    });

    expect(insights.wrongQuestions[0]).toMatchObject({
      storageKey: "go:40",
      lastCorrect: false,
      incorrectAttempts: 1,
    });
    expect(insights.subjects.find((subject) => subject.key === "algorithms")).toMatchObject({
      attemptedCount: 2,
      correctAttempts: 1,
      incorrectAttempts: 1,
      averageDurationMs: 37500,
    });
    expect(insights.subtopics.find((subtopic) => subtopic.key === "algorithms:graphs")).toMatchObject({
      attemptedCount: 2,
      incorrectAttempts: 1,
    });
  });

  test("preserves subtopicSlug for DA topics with multi-colon keys", () => {
    const insights = buildWeakTopicInsights({
      questions: [
        {
          question_uid: "GATE-DA-2024-Q1",
          subjectSlug: "da:linear-algebra",
          subjectLabel: "Linear Algebra (DA)",
          subtopics: [{ slug: "matrices", label: "Matrices" }],
          type: "MCQ",
        },
      ],
      progressRecords: {
        "GATE-DA-2024-Q1": {
          attempts: 2,
          correctAttempts: 1,
          incorrectAttempts: 1,
          correct: true,
          lastSubmittedAt: "2026-05-10T10:00:00.000Z",
        },
      },
      solvedQuestionIds: ["GATE-DA-2024-Q1"],
    });

    expect(insights.attemptedQuestionCount).toBe(1);
    expect(insights.subtopics).toHaveLength(1);
    expect(insights.subtopics[0]).toMatchObject({
      key: "da:linear-algebra:matrices",
      subjectSlug: "da:linear-algebra",
      subtopicSlug: "matrices",
      label: "Matrices",
    });
  });

  test("integrates ISRO CSE questions into canonical CS subjects, aggregating attempts, accuracy, and topic analytics without duplication", () => {
    const insights = buildWeakTopicInsights({
      questions: [
        {
          question_uid: "go:101",
          title: "GATE CSE 2024 | Operating Systems",
          subjectSlug: "os",
          subjectLabel: "Operating Systems",
          subtopics: [{ slug: "cpu-scheduling", label: "CPU Scheduling" }],
          type: "MCQ",
        },
        {
          question_uid: "isro:2020:12",
          title: "ISRO CSE 2020 | Operating Systems",
          subject: "os",
          tags: ["cpu-scheduling"],
          type: "MCQ",
        },
        {
          question_uid: "isro:2020:13",
          title: "ISRO CSE 2020 | Computer Networks",
          subject: "cn",
          tags: ["routing"],
          type: "MCQ",
        },
      ],
      progressRecords: {
        "go:101": {
          attempts: 2,
          correctAttempts: 2,
          incorrectAttempts: 0,
          correct: true,
          lastSubmittedAt: "2026-05-10T10:00:00.000Z",
        },
        "isro:2020:12": {
          attempts: 3,
          correctAttempts: 1,
          incorrectAttempts: 2,
          correct: false,
          lastSubmittedAt: "2026-05-11T10:00:00.000Z",
        },
        "isro:2020:13": {
          attempts: 1,
          correctAttempts: 1,
          incorrectAttempts: 0,
          correct: true,
          lastSubmittedAt: "2026-05-12T10:00:00.000Z",
        },
      },
      solvedQuestionIds: ["go:101", "isro:2020:13"],
    });

    expect(insights.attemptedQuestionCount).toBe(3);

    const osSubject = insights.subjects.find((s) => s.key === "os");
    expect(osSubject).toBeDefined();
    expect(osSubject.label).toBe("Operating Systems");
    expect(osSubject.attemptedQuestions).toBe(2);
    expect(osSubject.attemptedCount).toBe(5);
    expect(osSubject.correctAttempts).toBe(3);
    expect(osSubject.incorrectAttempts).toBe(2);
    expect(osSubject.accuracyRate).toBeCloseTo(3 / 5, 4);

    const cnSubject = insights.subjects.find((s) => s.key === "cn");
    expect(cnSubject).toBeDefined();
    expect(cnSubject.label).toBe("Computer Networks");
    expect(cnSubject.attemptedQuestions).toBe(1);
    expect(cnSubject.attemptedCount).toBe(1);
    expect(cnSubject.correctAttempts).toBe(1);
    expect(cnSubject.accuracyRate).toBe(1);

    const schedSubtopic = insights.subtopics.find((st) => st.key === "os:cpu-scheduling");
    expect(schedSubtopic).toBeDefined();
    expect(schedSubtopic.attemptedCount).toBe(5);

    expect(insights.wrongQuestions.some((q) => q.storageKey === "isro:2020:12")).toBe(true);

    const deduplicatedInsights = buildWeakTopicInsights({
      questions: [
        {
          question_uid: "isro:2020:12",
          subject: "os",
          tags: ["cpu-scheduling"],
          type: "MCQ",
        },
        {
          question_uid: "isro:2020:12",
          subject: "os",
          tags: ["cpu-scheduling"],
          type: "MCQ",
        },
      ],
      progressRecords: {
        "isro:2020:12": {
          attempts: 1,
          correctAttempts: 1,
          incorrectAttempts: 0,
          correct: true,
          lastSubmittedAt: "2026-05-11T10:00:00.000Z",
        },
      },
      solvedQuestionIds: ["isro:2020:12"],
    });
    expect(deduplicatedInsights.attemptedQuestionCount).toBe(1);
    const dedupOs = deduplicatedInsights.subjects.find((s) => s.key === "os");
    expect(dedupOs.attemptedQuestions).toBe(1);
    expect(dedupOs.attemptedCount).toBe(1);
  });

  test("enriches cross-branch GA metadata from overlay index, dedupes equivalence groups, and excludes APT-*", () => {
    const insights = buildWeakTopicInsights({
      questions: [
        {
          question_uid: "go:1",
          title: "GATE CSE 2025 | Question: 1",
          year: 2025,
          tags: ["discrete-mathematics", "graph-coloring"],
          type: "MCQ",
        },
        {
          question_uid: "APT-ENG-0001",
          title: "Special Aptitude English Question",
          subjectSlug: "english",
          subjectLabel: "English",
          type: "MCQ",
        },
      ],
      gaOverlayQuestions: [
        {
          question_uid: "ec:2024:ga:q1",
          is_ga_overlay: true,
          group_key: "2024|shared-ga-1",
          source_track: "ec",
          source_tracks: ["ec", "ee"],
          subjectSlug: "ga",
          subjectLabel: "General Aptitude",
          subtopics: [{ slug: "verbal-aptitude", label: "Verbal Aptitude" }],
          year: 2024,
          title: "GATE EC 2024 | GA Q1",
          alias_uids: ["ec:2024:ga:q1", "ee:2024:ga:q1"],
        },
        {
          question_uid: "go:444720",
          is_ga_overlay: true,
          group_key: "2024|shared-ga-2",
          source_track: "cse",
          source_tracks: ["cse", "da"],
          subjectSlug: "ga",
          subjectLabel: "General Aptitude",
          subtopics: [{ slug: "quantitative-aptitude", label: "Quantitative Aptitude" }],
          year: 2024,
          title: "GATE CSE 2024 | GA Q2",
          alias_uids: ["go:444720", "da:2024:s1:ga:q2"],
        },
      ],
      progressRecords: {
        // Attempt via both aliases of group 1 + DA alias of group 2 + an APT question
        "ec:2024:ga:q1": {
          attempts: 1,
          correctAttempts: 1,
          incorrectAttempts: 0,
          correct: true,
          lastSubmittedAt: "2026-05-11T10:00:00.000Z",
        },
        "ee:2024:ga:q1": {
          attempts: 1,
          correctAttempts: 0,
          incorrectAttempts: 1,
          correct: false,
          lastSubmittedAt: "2026-05-12T10:00:00.000Z",
        },
        "da:2024:s1:ga:q2": {
          attempts: 1,
          correctAttempts: 1,
          incorrectAttempts: 0,
          correct: true,
          lastSubmittedAt: "2026-05-13T10:00:00.000Z",
        },
        "APT-ENG-0001": {
          attempts: 1,
          correctAttempts: 1,
          incorrectAttempts: 0,
          correct: true,
          lastSubmittedAt: "2026-05-14T10:00:00.000Z",
        },
      },
      solvedQuestionIds: ["ec:2024:ga:q1", "da:2024:s1:ga:q2", "APT-ENG-0001"],
      allGateGaEnabled: true,
    });

    // Cross-branch GA resolves to General Aptitude (never Unknown/General)
    const gaSubject = insights.subjects.find((s) => s.key === "ga");
    expect(gaSubject).toBeDefined();
    expect(gaSubject.label).toBe("General Aptitude");
    expect(insights.subjects.find((s) => s.key === "unknown" || s.key === "general")).toBeUndefined();

    // All-Branch GATE GA summary counts 2 distinct equivalence groups (NOT 3 attempts as 3 questions) and excludes APT-*
    expect(insights.allBranchGaSummary).toMatchObject({
      enabled: true,
      totalDistinct: 2,
      attemptedQuestions: 2,
      solvedQuestions: 2,
      attemptedCount: 3,
      correctAttempts: 2,
      incorrectAttempts: 1,
    });
    expect(insights.allBranchGaSummary.branchesCovered).toEqual(["cse", "da", "ec", "ee"]);
  });

  test("deduplicates legacy and source-tagged mock entries in mergeMockHistoryIntoProgress and emits practiceEvents", () => {
    const storage = {
      getItem: (key) => {
        if (key !== "gateqa_mock_history_v1") {
          return null;
        }
        return JSON.stringify([
          {
            id: "mock-legacy",
            submittedAt: "2026-06-01T10:00:00.000Z",
            correctQuestions: [{ questionUid: "go:701", timeSpentSeconds: 40 }],
            incorrectQuestions: [{ questionUid: "go:702", timeSpentSeconds: 25 }],
          },
          {
            id: "mock-tagged",
            submittedAt: "2026-06-02T10:00:00.000Z",
            correctQuestions: [{ questionUid: "go:701", timeSpentSeconds: 30 }],
            incorrectQuestions: [],
          },
        ]);
      },
    };

    const merged = mergeMockHistoryIntoProgress({
      // Legacy record: recordPracticeAttempt ran 12ms after mock_history.submittedAt with durationMs=0 and no source
      "go:701": {
        attempts: 2,
        correctAttempts: 2,
        incorrectAttempts: 0,
        correct: true,
        status: "correct",
        lastSubmittedAt: "2026-06-02T10:00:00.000Z",
        totalDurationMs: 30000,
        timedAttemptCount: 1,
        history: [
          { submittedAt: "2026-06-01T10:00:00.012Z", correct: true, durationMs: 0 },
          { submittedAt: "2026-06-02T10:00:00.000Z", correct: true, durationMs: 30000, source: "mock" },
        ],
      },
      // Solo attempt on June 1 + legacy mock sibling on June 1
      "go:702": {
        attempts: 2,
        correctAttempts: 1,
        incorrectAttempts: 1,
        correct: false,
        status: "incorrect",
        lastSubmittedAt: "2026-06-01T10:00:00.015Z",
        totalDurationMs: 15000,
        timedAttemptCount: 1,
        history: [
          { submittedAt: "2026-06-01T08:00:00.000Z", correct: true, durationMs: 15000 },
          { submittedAt: "2026-06-01T10:00:00.015Z", correct: false, durationMs: 0 },
        ],
      },
    }, ["go:701"], storage);

    expect(merged.progressRecords["go:701"].attempts).toBe(2);
    expect(merged.progressRecords["go:701"].correctAttempts).toBe(2);
    expect(merged.progressRecords["go:701"].totalDurationMs).toBe(70000);
    expect(merged.progressRecords["go:701"].history).toHaveLength(2);
    expect(merged.progressRecords["go:701"].history[0]).toMatchObject({
      source: "mock",
      durationMs: 40000,
    });

    expect(merged.progressRecords["go:702"].attempts).toBe(2);
    expect(merged.progressRecords["go:702"].correctAttempts).toBe(1);
    expect(merged.progressRecords["go:702"].incorrectAttempts).toBe(1);
    expect(merged.progressRecords["go:702"].history).toHaveLength(2);
    expect(merged.progressRecords["go:702"].history[1]).toMatchObject({
      source: "mock",
      durationMs: 25000,
    });

    const insights = buildWeakTopicInsights({
      questions: [
        { question_uid: "go:701", subjectSlug: "os", subjectLabel: "Operating Systems", type: "MCQ" },
        { question_uid: "go:702", subjectSlug: "os", subjectLabel: "Operating Systems", type: "MCQ" },
      ],
      progressRecords: merged.progressRecords,
      solvedQuestionIds: merged.solvedQuestionIds,
      now: new Date("2026-06-03T12:00:00.000Z"),
    });

    expect(insights.practiceEvents).toHaveLength(4);
    expect(insights.practiceEvents.filter((ev) => ev.source === "mock")).toHaveLength(3);
    expect(insights.practiceEvents.filter((ev) => ev.source === "practice")).toHaveLength(1);
  });

  test("resolves BranchQuestionService metadata fallback without overwriting labels with Unknown", () => {
    const originalBranchLookup = BranchQuestionService.getQuestionByUid;
    const originalCseLookup = QuestionService.getQuestionByUid;
    const originalCseLabel = QuestionService.getSubjectLabelBySlug;

    BranchQuestionService.getQuestionByUid = (uid) => (
      uid === "ec:2024:q5"
        ? {
            question_uid: "ec:2024:q5",
            title: "GATE EC 2024 | Question: 5",
            subjectSlug: "ec-network-theory",
            subjectLabel: "Network Theory",
            subtopics: [{ slug: "two-port-networks", label: "Two-Port Networks" }],
            year: 2024,
          }
        : null
    );
    QuestionService.getQuestionByUid = () => null;
    QuestionService.getSubjectLabelBySlug = () => "Unknown";

    try {
      const insights = buildWeakTopicInsights({
        questions: [],
        progressRecords: {
          "ec:2024:q5": {
            attempts: 1,
            correctAttempts: 1,
            incorrectAttempts: 0,
            correct: true,
            lastSubmittedAt: "2026-07-01T09:30:00.000Z",
          },
        },
        solvedQuestionIds: ["ec:2024:q5"],
      });

      expect(insights.subjects).toHaveLength(1);
      expect(insights.subjects[0]).toMatchObject({
        key: "ec-network-theory",
        label: "Network Theory",
        attemptedCount: 1,
      });
      expect(insights.practiceEvents[0]).toMatchObject({
        storageKey: "ec:2024:q5",
        subjectSlug: "ec-network-theory",
        subjectLabel: "Network Theory",
      });
    } finally {
      BranchQuestionService.getQuestionByUid = originalBranchLookup;
      QuestionService.getQuestionByUid = originalCseLookup;
      QuestionService.getSubjectLabelBySlug = originalCseLabel;
    }
  });
});
