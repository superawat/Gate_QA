/**
 * cloudSyncManager.test.js
 * ------------------------
 * Unit and integration tests for the Union-Merge algorithm,
 * pre-merge snapshots, and Supabase sync lifecycles.
 *
 * @vitest-environment jsdom
 */

import { describe, test, expect, beforeEach, vi } from "vitest";
import {
  extractQuestionIdArray,
  extractTimestampMap,
  mergeSolvedQuestionIds,
  mergeLwwElementSet,
  mergeMockHistory,
  mergeStreakFreeze,
  unionMergeData,
  syncUserData,
  mergeTrackerTheory,
  mergeTrackerNotes,
  mergeTrackerRevisionsSummary,
  mergeTrackerPreferences,
  syncTrackerData,
  LOCAL_STORAGE_KEYS,
  SYNC_META_KEY,
  getSyncMeta,
  setSyncMeta,
  markLocalProgressUpdated,
  markLocalTrackerUpdated,
  markProgressSyncSuccess,
  markTrackerSyncSuccess,
  isTimestampNewer,
  isProgressDirty,
  isTrackerDirty,
  getDerivedDirtyState,
  SYNC_LOG_LIMITS,
  buildBoundedSyncLogEntry,
  measureJsonByteSize,
} from "./cloudSyncManager";
import * as supabaseService from "../services/supabase";

describe("cloudSyncManager - Union Merge Algorithm", () => {
  test("merges bookmarks with deduplication (Set.union)", () => {
    const local = { bookmarks: ["go:1", "go:2", "go:3"] };
    const cloud = { bookmarks: ["go:2", "go:3", "go:4", "go:5"] };

    const result = unionMergeData(local, cloud);
    expect(result.bookmarks).toEqual(["go:1", "go:2", "go:3", "go:4", "go:5"]);
  });

  test("handles empty or missing bookmarks gracefully", () => {
    const result1 = unionMergeData({}, {});
    expect(result1.bookmarks).toEqual([]);

    const result2 = unionMergeData({ bookmarks: ["go:10"] }, { bookmarks: null });
    expect(result2.bookmarks).toEqual(["go:10"]);
  });

  // ── DEC-111: Bookmark Unbookmark Permanence ─────────────────────────────────

  describe("DEC-111: Bookmark unbookmark permanence", () => {
    test("unbookmark is not overwritten by cloud union-merge (primary bug fix)", () => {
      // User bookmarked go:123, synced to cloud, then unbookmarked locally.
      // Without the fix: cloud "go:123" would be re-added to merged bookmarks.
      // With the fix: local bookmark_removals tombstone subtracts it from the union.
      const local = {
        bookmarks: [],                        // local no longer contains it
        bookmarkRemovals: ["go:123"],         // explicit unbookmark tombstone
      };
      const cloud = {
        bookmarks: ["go:123"],                // cloud still has the old bookmark
        bookmark_removals: null,              // old cloud row has no removals column
      };

      const result = unionMergeData(local, cloud);
      expect(result.bookmarks).not.toContain("go:123");
      expect(result.bookmark_removals).toContain("go:123");
    });

    test("cloud removal tombstone prevents bookmark even when local has no removal", () => {
      // Another device unbookmarked go:456; local doesn't have the tombstone yet.
      const local = {
        bookmarks: ["go:456"],                // local still shows it bookmarked
        bookmarkRemovals: [],
      };
      const cloud = {
        bookmarks: ["go:456"],
        bookmark_removals: ["go:456"],        // another device recorded the removal
      };

      const result = unionMergeData(local, cloud);
      expect(result.bookmarks).not.toContain("go:456");
      expect(result.bookmark_removals).toContain("go:456");
    });

    test("bookmark_removals are union-merged across local and cloud (additive)", () => {
      // Each side has a different removal; merged set must contain both.
      const local = {
        bookmarks: [],
        bookmarkRemovals: ["go:1"],
      };
      const cloud = {
        bookmarks: [],
        bookmark_removals: ["go:2"],
      };

      const result = unionMergeData(local, cloud);
      expect(result.bookmark_removals).toContain("go:1");
      expect(result.bookmark_removals).toContain("go:2");
    });

    test("re-bookmarking after unbooking: ID absent from removals means it stays in bookmarks", () => {
      // User unbookmarked go:789 on device A (tombstone), then re-bookmarked on device B.
      // Device B clears the tombstone and adds go:789 back to bookmarks.
      // After sync: no tombstone → go:789 should remain bookmarked.
      const local = {
        bookmarks: ["go:789"],                // re-bookmarked locally
        bookmarkRemovals: [],                 // tombstone cleared on re-bookmark
      };
      const cloud = {
        bookmarks: ["go:789"],
        bookmark_removals: [],                // cloud tombstone also cleared
      };

      const result = unionMergeData(local, cloud);
      expect(result.bookmarks).toContain("go:789");
      expect(result.bookmark_removals).not.toContain("go:789");
    });

    test("existing bookmarks without any removal tombstone are preserved unchanged", () => {
      const local = { bookmarks: ["go:A", "go:B"], bookmarkRemovals: [] };
      const cloud = { bookmarks: ["go:B", "go:C"], bookmark_removals: [] };

      const result = unionMergeData(local, cloud);
      expect(result.bookmarks).toContain("go:A");
      expect(result.bookmarks).toContain("go:B");
      expect(result.bookmarks).toContain("go:C");
    });

    test("aptitude bookmark removal tombstones are handled separately from GATE bookmarks", () => {
      const local = {
        bookmarks: ["go:1"],
        bookmarkRemovals: [],
        aptitudeBookmarks: [],
        aptitudeBookmarkRemovals: ["APT-ENG-0001"],
      };
      const cloud = {
        bookmarks: ["go:1"],
        bookmark_removals: [],
        aptitude_bookmarks: ["APT-ENG-0001"],
        aptitude_bookmark_removals: null,
      };

      const result = unionMergeData(local, cloud);
      // GATE bookmark unaffected
      expect(result.bookmarks).toContain("go:1");
      // Aptitude bookmark correctly removed via tombstone
      expect(result.aptitude_bookmarks).not.toContain("APT-ENG-0001");
      expect(result.aptitude_bookmark_removals).toContain("APT-ENG-0001");
    });

    test("DA bookmark removal tombstones are handled separately", () => {
      const local = {
        daBookmarks: [],
        daBookmarkRemovals: ["da:2024:q-prob"],
      };
      const cloud = {
        da_bookmarks: ["da:2024:q-prob"],
        da_bookmark_removals: null,
      };

      const result = unionMergeData(local, cloud);
      expect(result.da_bookmarks).not.toContain("da:2024:q-prob");
      expect(result.da_bookmark_removals).toContain("da:2024:q-prob");
    });

    test("bookmark_removals: null from old cloud row is handled gracefully (backward compat)", () => {
      const local = {
        bookmarks: ["go:safe"],
        bookmarkRemovals: ["go:removed"],
      };
      const cloud = {
        bookmarks: ["go:safe", "go:removed"],
        bookmark_removals: null,              // old schema, column doesn't exist
      };

      const result = unionMergeData(local, cloud);
      expect(result.bookmarks).toContain("go:safe");
      expect(result.bookmarks).not.toContain("go:removed");
      expect(result.bookmark_removals).toContain("go:removed");
    });

    test("explicit false (unbookmark tombstone) always beats stale true (cloud bookmark)", () => {
      // Validates the core invariant: undefined (missing) ≠ false (explicit removal).
      // An entry present in bookmark_removals is a definitive "the user said NO."
      const local = {
        bookmarks: [],
        bookmarkRemovals: ["go:conflict"],
      };
      const cloud = {
        bookmarks: ["go:conflict"],           // stale; user explicitly removed this
        bookmark_removals: null,
      };

      const result = unionMergeData(local, cloud);
      expect(result.bookmarks).toEqual(
        expect.not.arrayContaining(["go:conflict"])
      );
    });
  });

  test("merges notes using the Longest Note Wins policy", () => {
    const local = {
      notes: {
        "go:1": { text: "Short local note", updatedAt: "2026-08-01T10:00:00Z" },
        "go:2": {
          text: "Very detailed local note with formula J=x^y, K=x^y",
          updatedAt: "2026-08-01T10:00:00Z",
        },
        "go:3": { text: "Only in local", updatedAt: "2026-08-01T10:00:00Z" },
      },
    };

    const cloud = {
      notes: {
        "go:1": {
          text: "Very comprehensive cloud note explaining circular linked list pointers",
          updatedAt: "2026-08-02T10:00:00Z",
        },
        "go:2": { text: "Short cloud note", updatedAt: "2026-08-03T10:00:00Z" },
        "go:4": { text: "Only in cloud", updatedAt: "2026-08-01T10:00:00Z" },
      },
    };

    const result = unionMergeData(local, cloud);

    // go:1: cloud is longer
    expect(result.notes["go:1"].text).toBe(cloud.notes["go:1"].text);
    // go:2: local is longer
    expect(result.notes["go:2"].text).toBe(local.notes["go:2"].text);
    // go:3: only in local
    expect(result.notes["go:3"].text).toBe(local.notes["go:3"].text);
    // go:4: only in cloud
    expect(result.notes["go:4"].text).toBe(cloud.notes["go:4"].text);
  });

  test("breaks note ties by choosing the more recent updatedAt timestamp", () => {
    const local = {
      notes: {
        "go:1": { text: "Identical length note A", updatedAt: "2026-08-05T12:00:00Z" },
      },
    };
    const cloud = {
      notes: {
        "go:1": { text: "Identical length note B", updatedAt: "2026-08-01T12:00:00Z" },
      },
    };

    const result = unionMergeData(local, cloud);
    expect(result.notes["go:1"].text).toBe("Identical length note A");
  });

  test("handles legacy plain string notes correctly", () => {
    const local = {
      notes: { "go:1": "Plain string local note" },
    };
    const cloud = {
      notes: { "go:1": { text: "Short", updatedAt: "2026-08-01T10:00:00Z" } },
    };

    const result = unionMergeData(local, cloud);
    expect(result.notes["go:1"]).toBe("Plain string local note");
  });

  test("normalizes solved question arrays and legacy cloud maps into a union", () => {
    const local = {
      solved: ["go:2", "go:1", "go:2"],
    };

    const cloud = {
      solved_questions: {
        "go:1": { solved: true },
        "go:3": { solved: true },
      },
    };

    const result = unionMergeData(local, cloud);

    expect(result.solved_questions).toEqual(["go:1", "go:2", "go:3"]);
  });

  test("recovers all supported corrupted ID shapes", () => {
    expect(extractQuestionIdArray(["go:1", "go:1", "go:2"])).toEqual(["go:1", "go:2"]);
    expect(extractQuestionIdArray({ "0": "go:1", "1": "go:2" })).toEqual(["go:1", "go:2"]);
    expect(extractQuestionIdArray({ "go:1": { solved: true }, "go:2": true })).toEqual(["go:1", "go:2"]);
    expect(extractQuestionIdArray(null)).toEqual([]);
    expect(extractQuestionIdArray(undefined)).toEqual([]);
  });

  test("merges local arrays with numeric-index cloud corruption", () => {
    expect(mergeSolvedQuestionIds(["go:3"], { "0": "go:1", "1": "go:3" })).toEqual(["go:1", "go:3"]);
  });

  test("syncs aptitude solved and bookmarked IDs separately", () => {
    const result = unionMergeData(
      {
        aptitudeSolved: ["APT-1"],
        aptitudeBookmarks: ["APT-2"],
      },
      {
        aptitude_solved: ["APT-3"],
        aptitude_bookmarks: ["APT-4"],
      }
    );

    expect(result.aptitude_solved).toEqual(["APT-1", "APT-3"]);
    expect(result.aptitude_bookmarks).toEqual(["APT-2", "APT-4"]);
  });

  test("syncs DA solved, bookmarks, and namespaced progress separately", () => {
    const result = unionMergeData(
      {
        daSolved: ["da:2026:set1:main:q2"],
        daBookmarks: ["da:2025:set1:main:q4"],
        daProgress: {
          "da:2026:set1:main:q2": {
            attempts: 1,
            firstSubmittedAt: "2026-08-12T10:00:00Z",
            lastSubmittedAt: "2026-08-12T10:00:00Z",
            history: [{ submittedAt: "2026-08-12T10:00:00Z", correct: true }],
          },
        },
      },
      {
        da_solved: ["da:2026:set1:main:q3"],
        da_bookmarks: ["da:2025:set1:main:q5"],
        progress_records: {
          standard: {},
          aptitude: {},
          da: {
            "da:2026:set1:main:q2": {
              attempts: 2,
              lastSubmittedAt: "2026-08-13T10:00:00Z",
              history: [{ submittedAt: "2026-08-13T10:00:00Z", correct: false }],
            },
          },
        },
      }
    );

    expect(result.da_solved).toEqual([
      "da:2026:set1:main:q2",
      "da:2026:set1:main:q3",
    ]);
    expect(result.da_bookmarks).toEqual([
      "da:2025:set1:main:q4",
      "da:2025:set1:main:q5",
    ]);
    expect(result.progress_records.da["da:2026:set1:main:q2"].attempts).toBe(2);
    expect(result.progress_records.da["da:2026:set1:main:q2"].history).toHaveLength(2);
  });

  test("merges ISRO solved IDs with LWW solve and unsolve timestamps", () => {
    const result = unionMergeData(
      {
        isroSolved: ["isro:solve", "isro:unsolve", "isro:resolve"],
        isroSolvedRemovals: { "isro:unsolve": 200, "isro:resolve": 200 },
        isroSolvedTimestamps: { "isro:solve": 100, "isro:resolve": 300 },
      },
      {
        isro_solved: ["isro:solve", "isro:unsolve"],
        isro_solved_removals: { "isro:unsolve": 250, "isro:resolve": 250 },
        isro_solved_timestamps: { "isro:solve": 150, "isro:unsolve": 100 },
      }
    );

    expect(result.isro_solved).toEqual(["isro:resolve", "isro:solve"]);
    expect(result.isro_solved_removals).toEqual({ "isro:unsolve": 250 });
    expect(result.isro_solved_timestamps).toEqual({ "isro:resolve": 300, "isro:solve": 150 });
  });

  test("merges ISRO bookmarks by union minus local and cloud removals", () => {
    const result = unionMergeData(
      {
        isroBookmarks: ["isro:local", "isro:remove-local"],
        isroBookmarkRemovals: ["isro:remove-local"],
      },
      {
        isro_bookmarks: ["isro:cloud", "isro:remove-cloud"],
        isro_bookmark_removals: ["isro:remove-cloud"],
      }
    );

    expect(result.isro_bookmarks).toEqual(["isro:local", "isro:cloud"]);
    expect(result.isro_bookmark_removals).toEqual(["isro:remove-local", "isro:remove-cloud"]);
  });

  test("merges ISRO attempt histories and reads IDs embedded by legacy schema fallbacks", () => {
    const localAttempt = {
      attempts: 1,
      lastSubmittedAt: "2026-11-20T10:00:00Z",
      history: [{ submittedAt: "2026-11-20T10:00:00Z", correct: true }],
    };
    const cloudAttempt = {
      attempts: 2,
      lastSubmittedAt: "2026-11-21T10:00:00Z",
      history: [{ submittedAt: "2026-11-21T10:00:00Z", correct: false }],
    };
    const result = unionMergeData(
      {
        isroProgress: { "isro:cs:2025:q1": localAttempt },
      },
      {
        progress_records: {
          standard: {},
          aptitude: {},
          da: {},
          isro: { "isro:cs:2025:q1": cloudAttempt },
          isro_solved: ["isro:cs:2025:q2"],
          isro_bookmarks: ["isro:cs:2025:q3"],
        },
      }
    );

    expect(result.progress_records.isro["isro:cs:2025:q1"].attempts).toBe(2);
    expect(result.progress_records.isro["isro:cs:2025:q1"].history).toHaveLength(2);
    expect(result.isro_solved).toContain("isro:cs:2025:q2");
    expect(result.isro_bookmarks).toContain("isro:cs:2025:q3");

    const tombstoneOnlyFallback = unionMergeData({}, {
      progress_records: { isro_solved_removals: { "isro:cs:2025:q4": 50 } },
    });
    expect(tombstoneOnlyFallback.isro_solved_removals).toEqual({ "isro:cs:2025:q4": 50 });
    expect(tombstoneOnlyFallback.progress_records.standard).toEqual({});
  });

  test("merges mock test history with chronological deduplication", () => {
    const local = {
      mockHistory: [
        { testId: "mock_1", subject: "Digital Logic", score: 40, startedAt: "2026-08-01T10:00:00Z" },
        { testId: "mock_2", subject: "Databases", score: 50, startedAt: "2026-08-03T10:00:00Z" },
      ],
    };

    const cloud = {
      mock_history: [
        { testId: "mock_1", subject: "Digital Logic", score: 40, startedAt: "2026-08-01T10:00:00Z" },
        { testId: "mock_3", subject: "Operating Systems", score: 60, startedAt: "2026-08-02T10:00:00Z" },
      ],
    };

    const result = unionMergeData(local, cloud);
    expect(result.mock_history).toHaveLength(3);
    // Verified chronological sorting
    expect(result.mock_history[0].testId).toBe("mock_1");
    expect(result.mock_history[1].testId).toBe("mock_3");
    expect(result.mock_history[2].testId).toBe("mock_2");
  });

  test("merges production GateQA mock attempts with id and submittedAt without key collision or erasure", () => {
    const local = {
      mockHistory: [
        {
          id: "2026-09-17T19:20:00.000Z:custom:25",
          submittedAt: "2026-09-17T19:20:00.000Z",
          kindId: "custom",
          kindTitle: "Custom Builder",
          score: 42,
          correctQuestions: [{ questionUid: "go:101" }],
        },
      ],
    };

    const cloud = {
      mock_history: [
        {
          id: "2026-09-16T10:00:00.000Z:full_length:65",
          submittedAt: "2026-09-16T10:00:00.000Z",
          kindId: "full_length",
          kindTitle: "Full Length Mock",
          score: 55,
        },
      ],
    };

    const result = unionMergeData(local, cloud);
    expect(result.mock_history).toHaveLength(2);
    expect(result.mock_history[0].id).toBe("2026-09-16T10:00:00.000Z:full_length:65");
    expect(result.mock_history[1].id).toBe("2026-09-17T19:20:00.000Z:custom:25");
    expect(result.mock_history[1].kindTitle).toBe("Custom Builder");
  });

  test("enriches mock attempt with richer question details when same id exists in local and cloud", () => {
    const local = {
      mockHistory: [
        {
          id: "attempt-1",
          submittedAt: "2026-09-17T12:00:00Z",
          correctQuestions: [{ questionUid: "go:1" }, { questionUid: "go:2" }],
          incorrectQuestions: [{ questionUid: "go:3" }],
        },
      ],
    };
    const cloud = {
      mock_history: [
        {
          id: "attempt-1",
          submittedAt: "2026-09-17T12:00:00Z",
          correctQuestions: [],
          incorrectQuestions: [],
        },
      ],
    };

    const result = unionMergeData(local, cloud);
    expect(result.mock_history).toHaveLength(1);
    expect(result.mock_history[0].correctQuestions).toHaveLength(2);
  });

  test("merges practice progress histories without duplicating repeated syncs", () => {
    const local = {
      progress: {
        "go:1": {
          attempts: 1,
          firstSubmittedAt: "2026-08-08T10:00:00Z",
          lastSubmittedAt: "2026-08-08T10:00:00Z",
          history: [{ submittedAt: "2026-08-08T10:00:00Z", correct: true }],
        },
      },
      aptitudeProgress: {},
    };
    const cloud = {
      progress_records: {
        standard: {
          "go:1": {
            attempts: 1,
            firstSubmittedAt: "2026-08-08T10:00:00Z",
            lastSubmittedAt: "2026-08-08T10:00:00Z",
            history: [{ submittedAt: "2026-08-08T10:00:00Z", correct: true }],
          },
          "go:2": {
            attempts: 1,
            firstSubmittedAt: "2026-08-09T10:00:00Z",
            lastSubmittedAt: "2026-08-09T10:00:00Z",
            history: [{ submittedAt: "2026-08-09T10:00:00Z", correct: false }],
          },
        },
        aptitude: {},
      },
    };

    const result = unionMergeData(local, cloud);
    expect(result.progress_records.standard["go:1"].history).toHaveLength(1);
    expect(result.progress_records.standard["go:2"].lastSubmittedAt).toBe("2026-08-09T10:00:00Z");
  });

  test("merges streak freeze state additively with deduplicated consumed dates and capped reserve", () => {
    const local = {
      streakFreeze: {
        available: 1,
        earnedCount: 2,
        consumedDates: ["2026-05-02"],
      },
    };
    const cloud = {
      progress_records: {
        streak_freeze: {
          available: 1,
          earnedCount: 3,
          consumedDates: ["2026-05-02", "2026-05-15"],
        },
      },
    };

    const result = unionMergeData(local, cloud);
    expect(result.streakFreeze).toEqual({
      available: 1,
      earnedCount: 3,
      consumedDates: ["2026-05-02", "2026-05-15"],
    });
    expect(result.progress_records.streak_freeze).toEqual(result.streakFreeze);
  });

  test("mergeStreakFreeze helper handles missing or null fields and caps available at 1", () => {
    const merged = mergeStreakFreeze(
      { available: 5, earnedCount: 1, consumedDates: ["2026-05-01"] },
      { available: 2, earnedCount: 4, consumedDates: ["2026-05-08"] }
    );
    expect(merged.available).toBe(1);
    expect(merged.earnedCount).toBe(4);
    expect(merged.consumedDates).toEqual(["2026-05-01", "2026-05-08"]);

    const emptyMerge = mergeStreakFreeze(null, undefined);
    expect(emptyMerge).toEqual({
      available: 0,
      earnedCount: 0,
      consumedDates: [],
    });
  });
});

describe("cloudSyncManager - Snapshot & Full Sync Integration", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  test("returns failure gracefully if Supabase or userId is missing", async () => {
    const res1 = await syncUserData(null);
    expect(res1.success).toBe(false);
    expect(res1.reason).toContain("missing");

    const res2 = await syncUserData("");
    expect(res2.success).toBe(false);
  });

  test("creates pre-merge snapshots and retains at most 5 recent backups", async () => {
    // Seed initial local data
    localStorage.setItem("gate_qa_solved_questions", JSON.stringify({ "go:1": { solved: true } }));
    localStorage.setItem("gate_qa_bookmarked_questions", JSON.stringify(["go:1"]));
    localStorage.setItem("gate_qa_user_notes", JSON.stringify({ "go:1": { text: "Note 1" } }));
    localStorage.setItem(LOCAL_STORAGE_KEYS.isroSolved, JSON.stringify(["isro:cs:2025:q1"]));
    localStorage.setItem(LOCAL_STORAGE_KEYS.isroSolvedRemovals, JSON.stringify({}));
    localStorage.setItem(LOCAL_STORAGE_KEYS.isroSolvedTimestamps, JSON.stringify({ "isro:cs:2025:q1": 100 }));
    localStorage.setItem(LOCAL_STORAGE_KEYS.isroBookmarks, JSON.stringify(["isro:cs:2025:q2", "isro:cs:2025:q4"]));
    localStorage.setItem(LOCAL_STORAGE_KEYS.isroBookmarkRemovals, JSON.stringify(["isro:cs:2025:q4"]));
    localStorage.setItem(LOCAL_STORAGE_KEYS.isroProgress, JSON.stringify({
      "isro:cs:2025:q1": {
        attempts: 1,
        lastSubmittedAt: "2026-11-20T10:00:00Z",
        history: [{ submittedAt: "2026-11-20T10:00:00Z", correct: true }],
      },
    }));

    // Mock Supabase client
    const mockUpsert = vi.fn().mockResolvedValue({ error: null });
    const mockInsert = vi.fn().mockResolvedValue({ error: null });
    const mockSingle = vi.fn().mockResolvedValue({
      data: {
        user_id: "user-uuid-123",
        bookmarks: ["go:2"],
        notes: {},
        solved_questions: {},
        isro_solved: ["isro:cs:2025:q3"],
        isro_solved_removals: {},
        isro_solved_timestamps: { "isro:cs:2025:q3": 200 },
        isro_bookmarks: ["isro:cs:2025:q4", "isro:cs:2025:q5"],
        isro_bookmark_removals: [],
        mock_history: [],
        progress_records: {
          standard: {},
          aptitude: {},
          da: {},
          isro: {
            "isro:cs:2025:q1": {
              attempts: 2,
              lastSubmittedAt: "2026-11-21T10:00:00Z",
              history: [{ submittedAt: "2026-11-21T10:00:00Z", correct: false }],
            },
          },
        },
      },
      error: null,
    });
    const mockEq = vi.fn().mockReturnValue({ single: mockSingle });
    const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });

    const mockTrackerHandler = {
      select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ single: vi.fn().mockResolvedValue({ data: null, error: null }) }) }),
      upsert: vi.fn().mockResolvedValue({ error: null }),
    };

    const mockFrom = vi.fn((table) => {
      if (table === "user_progress") {
        return { select: mockSelect, upsert: mockUpsert };
      }
      if (table === "user_tracker") {
        return mockTrackerHandler;
      }
      if (table === "sync_log") {
        return { insert: mockInsert };
      }
      return {};
    });

    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({ from: mockFrom });

    // Run syncUserData
    const result = await syncUserData("user-uuid-123", { shouldSampleSuccess: () => true });
    expect(result.success).toBe(true);

    // Verify pre-merge snapshot was stored
    const backupKeys = Object.keys(localStorage).filter((k) => k.startsWith("gate_qa_backup_"));
    expect(backupKeys.length).toBe(1);

    const snapshot = JSON.parse(localStorage.getItem(backupKeys[0]));
    expect(snapshot.timestamp).toBeDefined();
    expect(JSON.parse(snapshot.bookmarks)).toEqual(["go:1"]);

    const mergedBookmarks = JSON.parse(localStorage.getItem("gate_qa_bookmarked_questions"));
    expect(mergedBookmarks).toEqual(["go:1", "go:2"]);
    expect(JSON.parse(localStorage.getItem("gate_qa_solved_questions"))).toEqual(["go:1"]);
    expect(Array.isArray(JSON.parse(localStorage.getItem("gate_qa_solved_questions")))).toBe(true);
    expect(JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.isroSolved))).toEqual([
      "isro:cs:2025:q1",
      "isro:cs:2025:q3",
    ]);
    expect(JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.isroBookmarks))).toEqual([
      "isro:cs:2025:q2",
      "isro:cs:2025:q5",
    ]);
    expect(JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.isroBookmarkRemovals))).toEqual([
      "isro:cs:2025:q4",
    ]);
    expect(JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.isroProgress))["isro:cs:2025:q1"].history).toHaveLength(2);

    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-uuid-123",
        bookmarks: ["go:1", "go:2"],
        aptitude_solved: expect.any(Array),
        aptitude_bookmarks: expect.any(Array),
        da_solved: expect.any(Array),
        da_bookmarks: expect.any(Array),
        isro_solved: ["isro:cs:2025:q1", "isro:cs:2025:q3"],
        isro_bookmarks: ["isro:cs:2025:q2", "isro:cs:2025:q5"],
        progress_records: expect.objectContaining({ standard: {}, aptitude: {}, da: {}, isro: expect.any(Object) }),
      })
    );

    // Verify sync_log was inserted with a lightweight summary (not full blob)
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-uuid-123",
        action: "incremental_sync",
        payload_snapshot: expect.objectContaining({
          summaryVersion:        1,
          solvedCount:           expect.any(Number),
          bookmarkCount:         expect.any(Number),
          notesCount:            expect.any(Number),
          mockCount:             expect.any(Number),
          standardProgressCount: expect.any(Number),
          aptitudeProgressCount: expect.any(Number),
          daProgressCount:       expect.any(Number),
          isroProgressCount:     1,
        }),
      })
    );
    // Verify payload_snapshot does NOT contain raw student data
    const insertCall = mockInsert.mock.calls[0][0];
    expect(insertCall.payload_snapshot).not.toHaveProperty("bookmarks");
    expect(insertCall.payload_snapshot).not.toHaveProperty("solved_questions");
    expect(insertCall.payload_snapshot).not.toHaveProperty("notes");
  });

  test("handles new users (PGRST116 row not found) seamlessly", async () => {
    localStorage.setItem("gate_qa_bookmarked_questions", JSON.stringify(["go:999"]));

    const mockUpsert = vi.fn().mockResolvedValue({ error: null });
    const mockInsert = vi.fn().mockResolvedValue({ error: null });
    const mockSingle = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "PGRST116", message: "Row not found" },
    });
    const mockEq = vi.fn().mockReturnValue({ single: mockSingle });
    const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });

    const mockTrackerHandler = {
      select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ single: vi.fn().mockResolvedValue({ data: null, error: null }) }) }),
      upsert: vi.fn().mockResolvedValue({ error: null }),
    };

    const mockFrom = vi.fn((table) => {
      if (table === "user_progress") {
        return { select: mockSelect, upsert: mockUpsert };
      }
      if (table === "user_tracker") {
        return mockTrackerHandler;
      }
      if (table === "sync_log") {
        return { insert: mockInsert };
      }
      return {};
    });

    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({ from: mockFrom });

    const result = await syncUserData("new-user-456");
    expect(result.success).toBe(true);
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "new-user-456",
        bookmarks: ["go:999"],
        solved_questions: [],
        aptitude_solved: [],
        aptitude_bookmarks: [],
        da_solved: [],
        da_bookmarks: [],
      })
    );
  });

  test("recovers via Tier 2 fallback when ISRO columns are missing", async () => {
    localStorage.setItem("gate_qa_solved_questions", JSON.stringify(["cse:2026:set1:q1"]));
    localStorage.setItem("gateqa-apt-solved-questions", JSON.stringify(["apt:2026:q1"]));
    localStorage.setItem("gate_qa_da_solved_questions", JSON.stringify(["da:2026:set1:q1"]));
    localStorage.setItem(LOCAL_STORAGE_KEYS.isroSolved, JSON.stringify(["isro:cs:2025:q1"]));
    localStorage.setItem(LOCAL_STORAGE_KEYS.isroSolvedRemovals, JSON.stringify({ "isro:cs:2025:q2": 20 }));
    localStorage.setItem(LOCAL_STORAGE_KEYS.isroSolvedTimestamps, JSON.stringify({ "isro:cs:2025:q1": 30 }));
    localStorage.setItem(LOCAL_STORAGE_KEYS.isroBookmarks, JSON.stringify(["isro:cs:2025:q3"]));
    localStorage.setItem(LOCAL_STORAGE_KEYS.isroBookmarkRemovals, JSON.stringify(["isro:cs:2025:q4"]));

    let upsertPayloads = [];
    const mockUpsert = vi.fn().mockImplementation((payload) => {
      upsertPayloads.push(payload);
      if (upsertPayloads.length === 1) {
        return Promise.resolve({
          error: { code: "PGRST204", message: "Could not find column 'isro_solved' in schema" },
        });
      }
      return Promise.resolve({ error: null });
    });

    const mockInsert = vi.fn().mockResolvedValue({ error: null });
    const mockSingle = vi.fn().mockResolvedValue({
      data: {
        user_id: "user-retry-123",
        bookmarks: [],
        notes: {},
        solved_questions: [],
        aptitude_solved: [],
        aptitude_bookmarks: [],
        mock_history: [],
        progress_records: { standard: {}, aptitude: {}, da: {} },
      },
      error: null,
    });
    const mockEq = vi.fn().mockReturnValue({ single: mockSingle });
    const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });

    const mockTrackerHandler = {
      select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ single: vi.fn().mockResolvedValue({ data: null, error: null }) }) }),
      upsert: vi.fn().mockResolvedValue({ error: null }),
    };

    const mockFrom = vi.fn((table) => {
      if (table === "user_progress") {
        return { select: mockSelect, upsert: mockUpsert };
      }
      if (table === "user_tracker") {
        return mockTrackerHandler;
      }
      if (table === "sync_log") {
        return { insert: mockInsert };
      }
      return {};
    });

    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({ from: mockFrom });

    const result = await syncUserData("user-retry-123");
    expect(result.success).toBe(true);
    expect(mockUpsert).toHaveBeenCalledTimes(2);

    // Initial attempt has all 12 columns
    expect(upsertPayloads[0]).toHaveProperty("da_solved");
    expect(upsertPayloads[0]).toHaveProperty("aptitude_solved");

    // Tier 2 fallback preserves aptitude columns as top-level fields
    expect(upsertPayloads[1]).toHaveProperty("aptitude_solved", ["apt:2026:q1"]);
    expect(upsertPayloads[1]).toHaveProperty("aptitude_bookmarks");
    expect(upsertPayloads[1].progress_records.da_solved).toEqual(["da:2026:set1:q1"]);
    expect(upsertPayloads[1].progress_records.isro_solved).toEqual(["isro:cs:2025:q1"]);
    expect(upsertPayloads[1].progress_records.isro_solved_removals).toEqual({ "isro:cs:2025:q2": 20 });
    expect(upsertPayloads[1].progress_records.isro_solved_timestamps).toEqual({ "isro:cs:2025:q1": 30 });
    expect(upsertPayloads[1].progress_records.isro_bookmarks).toEqual(["isro:cs:2025:q3"]);
    expect(upsertPayloads[1].progress_records.isro_bookmark_removals).toEqual(["isro:cs:2025:q4"]);

    // Merged return data keeps all fields intact
    expect(result.data.aptitude_solved).toEqual(["apt:2026:q1"]);
    expect(result.data.da_solved).toEqual(["da:2026:set1:q1"]);
  });

  test("recovers via Tier 3 core baseline fallback on legacy schema missing both DA and Aptitude columns", async () => {
    localStorage.setItem("gate_qa_solved_questions", JSON.stringify(["cse:2026:set1:q1"]));
    localStorage.setItem("gateqa-apt-solved-questions", JSON.stringify(["apt:2026:q1"]));
    localStorage.setItem("gate_qa_da_solved_questions", JSON.stringify(["da:2026:set1:q1"]));
    localStorage.setItem(LOCAL_STORAGE_KEYS.isroSolved, JSON.stringify(["isro:cs:2025:q1"]));
    localStorage.setItem(LOCAL_STORAGE_KEYS.isroBookmarks, JSON.stringify(["isro:cs:2025:q3"]));

    let callCount = 0;
    const mockUpsert = vi.fn().mockImplementation((payload) => {
      callCount += 1;
      if (callCount === 1) {
        return Promise.resolve({ error: { code: "PGRST204", message: "Missing da_solved" } });
      }
      if (callCount === 2) {
        return Promise.resolve({ error: { code: "PGRST204", message: "Missing aptitude_solved" } });
      }
      return Promise.resolve({ error: null });
    });

    const mockInsert = vi.fn().mockResolvedValue({ error: null });
    const mockSingle = vi.fn().mockResolvedValue({ data: null, error: { code: "PGRST116" } });
    const mockEq = vi.fn().mockReturnValue({ single: mockSingle });
    const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });

    const mockTrackerHandler = {
      select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ single: vi.fn().mockResolvedValue({ data: null, error: null }) }) }),
      upsert: vi.fn().mockResolvedValue({ error: null }),
    };

    const mockFrom = vi.fn((table) => {
      if (table === "user_progress") {
        return { select: mockSelect, upsert: mockUpsert };
      }
      if (table === "user_tracker") {
        return mockTrackerHandler;
      }
      if (table === "sync_log") {
        return { insert: mockInsert };
      }
      return {};
    });

    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({ from: mockFrom });

    const result = await syncUserData("user-legacy-baseline");
    expect(result.success).toBe(true);
    expect(mockUpsert).toHaveBeenCalledTimes(3);

    // In Tier 3, all arrays are preserved safely inside progress_records
    const tier3Payload = mockUpsert.mock.calls[2][0];
    expect(tier3Payload.progress_records.aptitude_solved).toEqual(["apt:2026:q1"]);
    expect(tier3Payload.progress_records.da_solved).toEqual(["da:2026:set1:q1"]);
    expect(tier3Payload.progress_records.isro_solved).toEqual(["isro:cs:2025:q1"]);
    expect(tier3Payload.progress_records.isro_bookmarks).toEqual(["isro:cs:2025:q3"]);
    expect(result.data.aptitude_solved).toEqual(["apt:2026:q1"]);
    expect(result.data.da_solved).toEqual(["da:2026:set1:q1"]);
  });

  test("exact cross-device scenario: syncs mobile progress (25 attempts, 13 days, 6 streak) to desktop", async () => {
    // 1. Setup mobile progress (13 active days, 25 attempts, 3 today, 6-day streak)
    const baseDate = "2026-08-14";
    const generateHistoryEntry = (dayOffset, count = 1) => {
      const d = new Date(`${baseDate}T12:00:00.000Z`);
      d.setUTCDate(d.getUTCDate() - dayOffset);
      const submittedAt = d.toISOString();
      const history = [];
      for (let i = 0; i < count; i++) {
        history.push({
          submittedAt: new Date(d.getTime() + i * 60000).toISOString(),
          correct: true,
          durationMs: 45000,
          type: "MCQ",
        });
      }
      return {
        attempts: count,
        correctAttempts: count,
        incorrectAttempts: 0,
        correct: true,
        firstSubmittedAt: history[0].submittedAt,
        lastSubmittedAt: history[history.length - 1].submittedAt,
        history,
      };
    };

    const mobileProgress = {
      "cse:2026:set1:q1": generateHistoryEntry(0, 1), // Day 0 (Aug 14): 3 attempts on 3 questions
      "cse:2026:set1:q2": generateHistoryEntry(0, 1),
      "cse:2026:set1:q3": generateHistoryEntry(0, 1),
      "cse:2026:set1:q4": generateHistoryEntry(1, 1), // Day 1 (Aug 13): 2 attempts
      "cse:2026:set1:q5": generateHistoryEntry(1, 1),
      "cse:2026:set1:q6": generateHistoryEntry(2, 1), // Day 2 (Aug 12): 2 attempts
      "cse:2026:set1:q7": generateHistoryEntry(2, 1),
      "cse:2026:set1:q8": generateHistoryEntry(3, 1), // Day 3 (Aug 11): 2 attempts
      "cse:2026:set1:q9": generateHistoryEntry(3, 1),
      "cse:2026:set1:q10": generateHistoryEntry(4, 1), // Day 4 (Aug 10): 2 attempts
      "cse:2026:set1:q11": generateHistoryEntry(4, 1),
      "cse:2026:set1:q12": generateHistoryEntry(5, 1), // Day 5 (Aug 09): 2 attempts -> 6 consecutive days (Aug 9-14)
      "cse:2026:set1:q13": generateHistoryEntry(5, 1),
      "cse:2026:set1:q14": generateHistoryEntry(10, 1), // Day 10: 2 attempts
      "cse:2026:set1:q15": generateHistoryEntry(10, 1),
      "cse:2026:set1:q16": generateHistoryEntry(15, 1), // Day 15: 2 attempts
      "cse:2026:set1:q17": generateHistoryEntry(15, 1),
      "cse:2026:set1:q18": generateHistoryEntry(20, 1), // Day 20: 2 attempts
      "cse:2026:set1:q19": generateHistoryEntry(20, 1),
      "cse:2026:set1:q20": generateHistoryEntry(25, 1), // Day 25: 2 attempts
      "cse:2026:set1:q21": generateHistoryEntry(25, 1),
      "cse:2026:set1:q22": generateHistoryEntry(30, 1), // Day 30: 2 attempts
      "cse:2026:set1:q23": generateHistoryEntry(30, 1),
      "cse:2026:set1:q24": generateHistoryEntry(35, 1), // Day 35: 1 attempt
      "cse:2026:set1:q25": generateHistoryEntry(40, 1), // Day 40: 1 attempt -> Total 13 active days, 25 attempts
    };

    const desktopOlderProgress = {
      "cse:2026:set1:q14": generateHistoryEntry(10, 1),
      "cse:2026:set1:q15": generateHistoryEntry(10, 1),
      "cse:2026:set1:q16": generateHistoryEntry(15, 1),
      "cse:2026:set1:q17": generateHistoryEntry(15, 1),
      "cse:2026:set1:q18": generateHistoryEntry(20, 1),
      "cse:2026:set1:q19": generateHistoryEntry(20, 1),
      "cse:2026:set1:q20": generateHistoryEntry(25, 1),
      "cse:2026:set1:q21": generateHistoryEntry(25, 1),
      "cse:2026:set1:q22": generateHistoryEntry(30, 1),
      "cse:2026:set1:q23": generateHistoryEntry(30, 1),
      "cse:2026:set1:q24": generateHistoryEntry(35, 1),
      "cse:2026:set1:q25": generateHistoryEntry(40, 1),
    };

    // Shared cloud state in Supabase
    let cloudStore = {
      user_id: "user-cross-device",
      bookmarks: [],
      notes: {},
      solved_questions: Object.keys(desktopOlderProgress),
      aptitude_solved: [],
      aptitude_bookmarks: [],
      mock_history: [],
      progress_records: { standard: desktopOlderProgress, aptitude: {} },
    };

    const mockUpsert = vi.fn().mockImplementation((payload) => {
      cloudStore = { ...cloudStore, ...payload };
      return Promise.resolve({ error: null });
    });
    const mockInsert = vi.fn().mockResolvedValue({ error: null });
    const mockSingle = vi.fn().mockImplementation(() => Promise.resolve({
      data: cloudStore,
      error: null,
    }));
    const mockEq = vi.fn().mockReturnValue({ single: mockSingle });
    const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });

    const mockTrackerHandler = {
      select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ single: vi.fn().mockResolvedValue({ data: null, error: null }) }) }),
      upsert: vi.fn().mockResolvedValue({ error: null }),
    };

    const mockFrom = vi.fn((table) => {
      if (table === "user_progress") {
        return { select: mockSelect, upsert: mockUpsert };
      }
      if (table === "user_tracker") {
        return mockTrackerHandler;
      }
      if (table === "sync_log") {
        return { insert: mockInsert };
      }
      return {};
    });

    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({ from: mockFrom });

    // Step A: Mobile syncs to cloud
    localStorage.setItem("gateqa_progress_v1", JSON.stringify(mobileProgress));
    localStorage.setItem("gate_qa_solved_questions", JSON.stringify(Object.keys(mobileProgress)));

    const mobileSyncResult = await syncUserData("user-cross-device");
    expect(mobileSyncResult.success).toBe(true);

    // Step B: Desktop (simulated by clearing local and loading desktopOlderProgress) syncs from cloud
    localStorage.clear();
    localStorage.setItem("gateqa_progress_v1", JSON.stringify(desktopOlderProgress));
    localStorage.setItem("gate_qa_solved_questions", JSON.stringify(Object.keys(desktopOlderProgress)));

    const desktopSyncResult = await syncUserData("user-cross-device");
    expect(desktopSyncResult.success).toBe(true);

    // Step C: Verify desktop now contains all 25 questions with complete history
    const finalDesktopProgress = JSON.parse(localStorage.getItem("gateqa_progress_v1"));
    expect(Object.keys(finalDesktopProgress).length).toBe(25);
    expect(finalDesktopProgress["cse:2026:set1:q1"].attempts).toBe(1);

    // Step D: Calculate activity with weakTopicAnalyzer on Desktop
    const { loadStudyActivityFast } = await import("./weakTopicAnalyzer");
    const desktopActivity = loadStudyActivityFast({
      now: new Date(`${baseDate}T15:00:00.000Z`),
    });

    expect(desktopActivity.activeDayCount).toBe(13);
    expect(desktopActivity.currentStreak).toBe(6);
    expect(desktopActivity.longestStreak).toBe(6);
    expect(desktopActivity.todayAttempts).toBe(3);
    expect(desktopActivity.badges).toContain("25 attempts");
  });

  describe("Preparation Tracker Theory Last-Write-Wins Merge & Sync Engine", () => {
    test("keeps a newer local uncheck instead of resurrecting the cloud completion", () => {
      const localTheory = {
        "cse-os-scheduling": { isCompleted: false, completedAt: null, updatedAt: "2026-08-05T10:00:00Z" },
      };
      const cloudTheory = {
        "cse-os-scheduling": { isCompleted: true, completedAt: "2026-08-02T10:00:00Z", updatedAt: "2026-08-02T10:00:00Z" },
      };

      const merged = mergeTrackerTheory(localTheory, cloudTheory);
      expect(merged["cse-os-scheduling"].isCompleted).toBe(false);
    });

    test("accepts a newer cloud uncheck while still merging independent nodes", () => {
      const localTheory = {
        "cse-os-deadlocks": { isCompleted: true, completedAt: "2026-08-01T10:00:00Z", updatedAt: "2026-08-01T10:00:00Z" },
        "cse-os-scheduling": { isCompleted: true, completedAt: "2026-08-02T10:00:00Z", updatedAt: "2026-08-02T10:00:00Z" },
      };
      const cloudTheory = {
        "cse-os-scheduling": { isCompleted: false, completedAt: null, updatedAt: "2026-08-06T10:00:00Z" },
        "cse-os-memory": { isCompleted: true, completedAt: "2026-08-03T10:00:00Z", updatedAt: "2026-08-03T10:00:00Z" },
      };

      const merged = mergeTrackerTheory(localTheory, cloudTheory);
      expect(merged["cse-os-deadlocks"].isCompleted).toBe(true);
      expect(merged["cse-os-scheduling"].isCompleted).toBe(false);
      expect(merged["cse-os-memory"].isCompleted).toBe(true);
    });

    test("prefers the local record when both nodes carry the same timestamp", () => {
      const timestamp = "2026-08-07T10:00:00Z";
      const localTheory = { "cse-os-memory": { isCompleted: false, completedAt: null, updatedAt: timestamp } };
      const cloudTheory = { "cse-os-memory": { isCompleted: true, completedAt: timestamp, updatedAt: timestamp } };

      const merged = mergeTrackerTheory(localTheory, cloudTheory);
      expect(merged["cse-os-memory"].isCompleted).toBe(false);
    });

    test("falls back to completedAt for legacy records that predate updatedAt", () => {
      const localTheory = {
        "cse-os-deadlocks": { isCompleted: true, completedAt: "2026-08-01T10:00:00Z" },
        "cse-os-threads": { isCompleted: true, completedAt: "2026-08-09T10:00:00Z" },
      };
      const cloudTheory = {
        "cse-os-deadlocks": { isCompleted: false, completedAt: "2026-08-04T10:00:00Z" },
        "cse-os-threads": { isCompleted: false, completedAt: null },
      };

      const merged = mergeTrackerTheory(localTheory, cloudTheory);
      expect(merged["cse-os-deadlocks"].isCompleted).toBe(false); // newer legacy uncheck wins
      expect(merged["cse-os-threads"].isCompleted).toBe(true); // local legacy completion is not lost
    });

    test("merges topic notes using Last-Write-Wins (LWW) and respects deletion tombstones", () => {
      const localNotes = {
        "cse-os-deadlocks": {
          content: "Banker's Algorithm: Need <= Available",
          updatedAt: "2026-08-05T12:00:00Z",
          isDeleted: false,
        },
        "cse-os-paging": {
          content: "Old local note",
          updatedAt: "2026-08-01T10:00:00Z",
          isDeleted: false,
        },
        "cse-os-threads": {
          content: "Deleted locally",
          updatedAt: "2026-08-10T15:00:00Z",
          isDeleted: true, // Tombstone
        },
      };

      const cloudNotes = {
        "cse-os-deadlocks": {
          content: "Slightly older cloud note",
          updatedAt: "2026-08-04T12:00:00Z",
          isDeleted: false,
        },
        "cse-os-paging": {
          content: "Newer cloud formula: EMAT = h(tlb+m)+(1-h)(tlb+2m)",
          updatedAt: "2026-08-08T10:00:00Z",
          isDeleted: false,
        },
        "cse-os-threads": {
          content: "Very long thread summary that was deleted later",
          updatedAt: "2026-08-02T10:00:00Z",
          isDeleted: false,
        },
      };

      const merged = mergeTrackerNotes(localNotes, cloudNotes);

      // Local newer note wins
      expect(merged["cse-os-deadlocks"].content).toBe("Banker's Algorithm: Need <= Available");

      // Cloud newer note wins
      expect(merged["cse-os-paging"].content).toBe("Newer cloud formula: EMAT = h(tlb+m)+(1-h)(tlb+2m)");

      // Deletion tombstone wins because it has newer timestamp
      expect(merged["cse-os-threads"].isDeleted).toBe(true);
    });

    test("merges bounded revision summaries without unbounded event growth", () => {
      const localRevisions = {
        "cse-os-deadlocks": [
          { id: "rev_1", timestamp: "2026-08-01T10:00:00Z", source: "practice", accuracyRate: 0.8 },
        ],
      };
      const cloudSummary = {
        "cse-os-deadlocks": {
          lastRevisedAt: "2026-08-10T10:00:00Z",
          lastSessionAccuracy: 0.9,
          totalRevisionCount: 3,
        },
      };

      const merged = mergeTrackerRevisionsSummary(localRevisions, cloudSummary);
      expect(merged["cse-os-deadlocks"].totalRevisionCount).toBe(3);
      expect(merged["cse-os-deadlocks"].lastRevisedAt).toBe("2026-08-10T10:00:00Z");
      expect(merged["cse-os-deadlocks"].lastSessionAccuracy).toBe(0.9);
    });

    test("merges preferences using Last-Write-Wins", () => {
      const localPrefs = {
        activeTrack: "cse",
        countdownDisplayMode: "compact",
        updatedAt: "2026-08-01T10:00:00Z",
      };
      const cloudPrefs = {
        active_track: "da",
        countdown_display_mode: "hero",
        updated_at: "2026-08-05T10:00:00Z", // Newer
      };

      const merged = mergeTrackerPreferences(localPrefs, cloudPrefs);
      expect(merged.activeTrack).toBe("da");
      expect(merged.countdownDisplayMode).toBe("hero");
    });
  });

  describe("cloudSyncManager - LWW-Element-Set Solved Question CRDT & Resurrection Prevention", () => {
    test("extractTimestampMap parses objects, stringified JSON, and arrays gracefully", () => {
      expect(extractTimestampMap({ "go:1": 100, "go:2": 200 })).toEqual({ "go:1": 100, "go:2": 200 });
      expect(extractTimestampMap('{"go:1": 500}')).toEqual({ "go:1": 500 });
      expect(extractTimestampMap(["go:1", "go:2"])).toEqual({ "go:1": 1, "go:2": 1 });
      expect(extractTimestampMap(null)).toEqual({});
      expect(extractTimestampMap(undefined)).toEqual({});
      expect(extractTimestampMap("not-json")).toEqual({});
    });

    test("explicit local unsolve (removal timestamp > 0) wins over stale cloud solved array", () => {
      const now = 1726570000000;
      const localSolved = [];
      const cloudSolved = ["go:1", "go:2"];
      const localRemovals = { "go:1": now };
      const cloudRemovals = {};
      const localTimestamps = {};
      const cloudTimestamps = {}; // no cloud timestamps (legacy or older solve)

      const result = mergeLwwElementSet(
        localSolved,
        cloudSolved,
        localRemovals,
        cloudRemovals,
        localTimestamps,
        cloudTimestamps
      );

      // go:1 was explicitly unsolved locally -> it MUST NOT be in mergedSolved
      expect(result.mergedSolved).not.toContain("go:1");
      // go:2 was never unsolved -> stays solved
      expect(result.mergedSolved).toContain("go:2");
      // Tombstone for go:1 must be retained
      expect(result.mergedRemovals["go:1"]).toBe(now);
    });

    test("re-solving a previously unsolved question (new T_solve > T_remove) clears tombstone and marks solved", () => {
      const tRemove = 1726570000000;
      const tReSolve = 1726570050000; // 50 seconds later, user solves it again

      const localSolved = ["go:1"];
      const cloudSolved = []; // cloud hasn't received the re-solve yet
      const localRemovals = {}; // cleared on re-solve
      const cloudRemovals = { "go:1": tRemove }; // cloud still has old unsolve tombstone
      const localTimestamps = { "go:1": tReSolve };
      const cloudTimestamps = {};

      const result = mergeLwwElementSet(
        localSolved,
        cloudSolved,
        localRemovals,
        cloudRemovals,
        localTimestamps,
        cloudTimestamps
      );

      // T_solve (1726570050000) > T_remove (1726570000000) -> Question is SOLVED
      expect(result.mergedSolved).toContain("go:1");
      expect(result.mergedTimestamps["go:1"]).toBe(tReSolve);
      // Tombstone must NOT be retained
      expect(result.mergedRemovals["go:1"]).toBeUndefined();
    });

    test("repeated Solve -> Unsolve -> Solve -> Unsolve cycles maintain correct state", () => {
      let tSolve1 = 1000;
      let tUnsolve1 = 2000;
      let tSolve2 = 3000;
      let tUnsolve2 = 4000;

      // Cycle 1: Solve
      let r1 = mergeLwwElementSet(["q1"], [], {}, {}, { q1: tSolve1 }, {});
      expect(r1.mergedSolved).toEqual(["q1"]);

      // Cycle 2: Unsolve
      let r2 = mergeLwwElementSet([], ["q1"], { q1: tUnsolve1 }, {}, {}, { q1: tSolve1 });
      expect(r2.mergedSolved).toEqual([]);
      expect(r2.mergedRemovals["q1"]).toBe(tUnsolve1);

      // Cycle 3: Solve again
      let r3 = mergeLwwElementSet(["q1"], [], {}, { q1: tUnsolve1 }, { q1: tSolve2 }, {});
      expect(r3.mergedSolved).toEqual(["q1"]);
      expect(r3.mergedRemovals["q1"]).toBeUndefined();

      // Cycle 4: Unsolve again
      let r4 = mergeLwwElementSet([], ["q1"], { q1: tUnsolve2 }, {}, {}, { q1: tSolve2 });
      expect(r4.mergedSolved).toEqual([]);
      expect(r4.mergedRemovals["q1"]).toBe(tUnsolve2);
    });

    test("track isolation: Aptitude, DA, and CSE removals do not interfere", () => {
      const now = 1726570000000;
      const localData = {
        solved: [],
        solvedRemovals: { "go:1": now },
        solvedTimestamps: {},
        aptitudeSolved: ["apt:1"],
        aptitudeSolvedRemovals: {},
        aptitudeSolvedTimestamps: { "apt:1": now },
        daSolved: [],
        daSolvedRemovals: { "da:1": now },
        daSolvedTimestamps: {},
        bookmarks: [],
        bookmarkRemovals: [],
        aptitudeBookmarks: [],
        aptitudeBookmarkRemovals: [],
        daBookmarks: [],
        daBookmarkRemovals: [],
        notes: {},
        mockHistory: [],
        progress: {},
        aptitudeProgress: {},
        daProgress: {},
        streakFreeze: {},
      };

      const cloudData = {
        solved_questions: ["go:1"],
        aptitude_solved: ["apt:1"],
        da_solved: ["da:1"],
      };

      const merged = unionMergeData(localData, cloudData);

      // CSE go:1 was unsolved locally -> not in solved_questions
      expect(merged.solved_questions).not.toContain("go:1");
      expect(merged.solved_removals["go:1"]).toBe(now);

      // Aptitude apt:1 was solved -> in aptitude_solved
      expect(merged.aptitude_solved).toContain("apt:1");

      // DA da:1 was unsolved locally -> not in da_solved
      expect(merged.da_solved).not.toContain("da:1");
      expect(merged.da_solved_removals["da:1"]).toBe(now);
    });

    test("syncUserData preserves local unsolve in localStorage and writes removals to DB", async () => {
      const now = Date.now();
      localStorage.setItem("gate_qa_solved_questions", JSON.stringify([]));
      localStorage.setItem("gate_qa_solved_removals", JSON.stringify({ "go:42": now }));
      localStorage.setItem("gate_qa_solved_timestamps", JSON.stringify({}));

      const mockUpsert = vi.fn().mockResolvedValue({ error: null });
      const mockInsert = vi.fn().mockResolvedValue({ error: null });
      const mockSingle = vi.fn().mockResolvedValue({
        data: {
          user_id: "user-sync-test",
          solved_questions: ["go:42", "go:99"], // stale cloud has go:42
          solved_removals: {},
          solved_timestamps: {},
          bookmarks: [],
          notes: {},
        },
        error: null,
      });
      const mockEq = vi.fn().mockReturnValue({ single: mockSingle, maybeSingle: mockSingle });
      const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });

      const mockTrackerHandler = {
        select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ single: vi.fn().mockResolvedValue({ data: null, error: null }) }) }),
        upsert: vi.fn().mockResolvedValue({ error: null }),
      };

      const mockFrom = vi.fn((table) => {
        if (table === "user_progress") {
          return { select: mockSelect, upsert: mockUpsert };
        }
        if (table === "user_tracker") {
          return mockTrackerHandler;
        }
        if (table === "sync_log") {
          return { insert: mockInsert };
        }
        return {};
      });

      vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({ from: mockFrom });

      const result = await syncUserData("user-sync-test");
      expect(result.success).toBe(true);

      // Verify localStorage was written with unsolve preserved
      const localSolved = JSON.parse(localStorage.getItem("gate_qa_solved_questions"));
      expect(localSolved).not.toContain("go:42");
      expect(localSolved).toContain("go:99");

      const localRemovals = JSON.parse(localStorage.getItem("gate_qa_solved_removals"));
      expect(localRemovals["go:42"]).toBe(now);

      // Verify Supabase upsert payload contained solved_removals
      expect(mockUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: "user-sync-test",
          solved_questions: ["go:99"],
          solved_removals: expect.objectContaining({ "go:42": now }),
        })
      );
    });
  });

  // ── DEC-139: Supabase Log Ingestion & Sync Optimization (Option 2) ───────────

  describe("DEC-139: Supabase Log Ingestion & Sync Optimization", () => {
    function setupSupabaseMock({
      progressData = { bookmarks: [] },
      progressError = null,
      progressUpsertError = null,
      trackerData = { active_track: "cse", cse_theory: {} },
      trackerError = null,
      trackerUpsertError = null,
      syncLogInsert = vi.fn().mockResolvedValue({ error: null }),
    } = {}) {
      const mockProgressMaybeSingle = vi.fn().mockResolvedValue({
        data: progressData,
        error: progressError,
      });
      const mockProgressEq = vi.fn().mockReturnValue({
        maybeSingle: mockProgressMaybeSingle,
        single: mockProgressMaybeSingle,
      });
      const mockProgressSelect = vi.fn().mockReturnValue({ eq: mockProgressEq });
      const mockProgressUpsert = vi.fn().mockImplementation(async () => {
        if (typeof progressUpsertError === "function") {
          const err = progressUpsertError();
          return { error: err };
        }
        return { error: progressUpsertError };
      });

      const mockTrackerMaybeSingle = vi.fn().mockResolvedValue({
        data: trackerData,
        error: trackerError,
      });
      const mockTrackerEq = vi.fn().mockReturnValue({
        maybeSingle: mockTrackerMaybeSingle,
        single: mockTrackerMaybeSingle,
      });
      const mockTrackerSelect = vi.fn().mockReturnValue({ eq: mockTrackerEq });
      const mockTrackerUpsert = vi.fn().mockImplementation(async () => {
        if (typeof trackerUpsertError === "function") {
          return trackerUpsertError();
        }
        return { error: trackerUpsertError };
      });

      const mockFrom = vi.fn().mockImplementation((table) => {
        if (table === "user_progress") {
          return {
            select: mockProgressSelect,
            upsert: mockProgressUpsert,
          };
        }
        if (table === "user_tracker") {
          return {
            select: mockTrackerSelect,
            upsert: mockTrackerUpsert,
          };
        }
        if (table === "sync_log") {
          return { insert: syncLogInsert };
        }
        return {};
      });

      vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({ from: mockFrom });

      return {
        mockFrom,
        mockProgressSelect,
        mockProgressUpsert,
        mockTrackerSelect,
        mockTrackerUpsert,
        syncLogInsert,
      };
    }

    test("gateqa_sync_meta persists across simulated page reloads", () => {
      const t1 = "2026-09-26T10:00:00.000Z";
      const t2 = "2026-09-26T10:05:00.000Z";
      const t3 = "2026-09-26T10:10:00.000Z";
      const t4 = "2026-09-26T10:15:00.000Z";

      markLocalProgressUpdated(t1);
      markLocalTrackerUpdated(t2);
      markProgressSyncSuccess(t3);
      markTrackerSyncSuccess(t4);

      // Verify raw localStorage entry
      const raw = localStorage.getItem(SYNC_META_KEY);
      expect(raw).toBeDefined();
      const parsed = JSON.parse(raw);
      expect(parsed.lastLocalProgressUpdate).toBe(t1);
      expect(parsed.lastLocalTrackerUpdate).toBe(t2);
      expect(parsed.lastSuccessfulProgressSync).toBe(t3);
      expect(parsed.lastSuccessfulTrackerSync).toBe(t4);

      // Verify helper retrieval
      const meta = getSyncMeta();
      expect(meta).toEqual({
        lastLocalProgressUpdate: t1,
        lastLocalTrackerUpdate: t2,
        lastSuccessfulProgressSync: t3,
        lastSuccessfulTrackerSync: t4,
        lastKnownRemoteProgressSyncedAt: null,
        lastKnownRemoteProgressUserId: null,
        lastKnownRemoteTrackerSyncedAt: null,
        lastKnownRemoteTrackerUserId: null,
      });

      // Verify derived dirty state: t1 <= t3 (clean), t2 <= t4 (clean)
      const dirty = getDerivedDirtyState(meta);
      expect(dirty.progressDirty).toBe(false);
      expect(dirty.trackerDirty).toBe(false);
    });

    test("syncTrackerData() is NOT called when tracker timestamp ≤ lastSuccessfulTrackerSync", async () => {
      const syncTime = "2026-09-26T12:00:00.000Z";
      const trackerUpdateTime = "2026-09-26T12:00:00.000Z"; // equal -> clean
      const progressUpdateTime = "2026-09-26T12:05:00.000Z"; // newer -> dirty

      setSyncMeta({
        lastLocalProgressUpdate: progressUpdateTime,
        lastSuccessfulProgressSync: syncTime,
        lastLocalTrackerUpdate: trackerUpdateTime,
        lastSuccessfulTrackerSync: syncTime,
      });

      const { mockFrom } = setupSupabaseMock({
        progressData: { bookmarks: [] },
      });

      const result = await syncUserData("user-dec139-1", { shouldSampleSuccess: () => false });
      expect(result.success).toBe(true);
      expect(result.progressSkipped).toBe(false);
      expect(result.trackerSkipped).toBe(true);

      // Verify user_tracker table was never touched
      expect(mockFrom).not.toHaveBeenCalledWith("user_tracker");
      // user_progress was touched
      expect(mockFrom).toHaveBeenCalledWith("user_progress");
    });

    test("syncTrackerData() IS called when tracker timestamp > lastSuccessfulTrackerSync", async () => {
      const syncTime = "2026-09-26T12:00:00.000Z";
      const trackerUpdateTime = "2026-09-26T12:05:00.000Z"; // newer -> dirty
      const progressUpdateTime = "2026-09-26T12:00:00.000Z"; // equal -> clean

      setSyncMeta({
        lastLocalProgressUpdate: progressUpdateTime,
        lastSuccessfulProgressSync: syncTime,
        lastLocalTrackerUpdate: trackerUpdateTime,
        lastSuccessfulTrackerSync: syncTime,
      });

      const { mockFrom, mockTrackerUpsert } = setupSupabaseMock();

      const result = await syncUserData("user-dec139-2");
      expect(result.success).toBe(true);
      expect(result.progressSkipped).toBe(true);
      expect(result.trackerSkipped).toBe(false);

      // Verify user_progress was skipped
      expect(mockFrom).not.toHaveBeenCalledWith("user_progress");
      // user_tracker was called
      expect(mockFrom).toHaveBeenCalledWith("user_tracker");
      expect(mockTrackerUpsert).toHaveBeenCalled();
    });

    test("progress sync is skipped when progress timestamp ≤ lastSuccessfulProgressSync", async () => {
      const syncTime = "2026-09-26T12:00:00.000Z";
      setSyncMeta({
        lastLocalProgressUpdate: "2026-09-26T11:59:00.000Z", // older -> clean
        lastSuccessfulProgressSync: syncTime,
        lastLocalTrackerUpdate: "2026-09-26T11:59:00.000Z",  // older -> clean
        lastSuccessfulTrackerSync: syncTime,
      });

      const mockFrom = vi.fn();
      vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({ from: mockFrom });

      const result = await syncUserData("user-dec139-3");
      expect(result.success).toBe(true);
      expect(result.skipped).toBe(true);
      expect(result.progressSkipped).toBe(true);
      expect(result.trackerSkipped).toBe(true);
      expect(mockFrom).not.toHaveBeenCalled();
    });

    test("Phase 1: Read-only pull skips upsert when local progress is clean on mount with force: true", async () => {
      const syncTime = "2026-10-12T12:00:00.000Z";
      setSyncMeta({
        lastLocalProgressUpdate: "2026-10-12T11:59:00.000Z", // clean
        lastSuccessfulProgressSync: syncTime,
        lastLocalTrackerUpdate: "2026-10-12T11:59:00.000Z", // clean
        lastSuccessfulTrackerSync: syncTime,
      });

      const { mockFrom, mockProgressUpsert, mockTrackerUpsert } = setupSupabaseMock({
        progressData: { bookmarks: ["go:100"], solved_questions: ["go:200"] },
        trackerData: { active_track: "cse" },
      });

      // Force is true (simulating startup mount or manual sync)
      const result = await syncUserData("user-phase1-mount", { force: true });
      expect(result.success).toBe(true);

      // Cloud rows WERE fetched (Read-Only Pull)
      expect(mockFrom).toHaveBeenCalledWith("user_progress");
      expect(mockFrom).toHaveBeenCalledWith("user_tracker");

      // But upserts WERE SKIPPED because local progress and tracker were clean!
      expect(mockProgressUpsert).not.toHaveBeenCalled();
      expect(mockTrackerUpsert).not.toHaveBeenCalled();

      // Local storage received the pulled cloud data!
      expect(JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.bookmarks))).toEqual(["go:100"]);
      expect(JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.solved))).toEqual(["go:200"]);
    });

    test("Phase 1: Upsert runs when local progress is dirty", async () => {
      const syncTime = "2026-10-12T12:00:00.000Z";
      setSyncMeta({
        lastLocalProgressUpdate: "2026-10-12T12:05:00.000Z", // dirty!
        lastSuccessfulProgressSync: syncTime,
        lastLocalTrackerUpdate: "2026-10-12T11:59:00.000Z", // clean
        lastSuccessfulTrackerSync: syncTime,
      });

      const { mockFrom, mockProgressUpsert, mockTrackerUpsert } = setupSupabaseMock({
        progressData: { bookmarks: [] },
      });

      const result = await syncUserData("user-phase1-dirty");
      expect(result.success).toBe(true);

      // Progress was dirty -> upsert called
      expect(mockProgressUpsert).toHaveBeenCalled();
      // Tracker was clean -> tracker skipped
      expect(mockFrom).not.toHaveBeenCalledWith("user_tracker");
      expect(mockTrackerUpsert).not.toHaveBeenCalled();
    });

    test("sync_log insert fires on failure (using shouldSampleSuccess: () => false)", async () => {
      markLocalProgressUpdated(); // dirty
      const mockInsert = vi.fn().mockResolvedValue({ error: null });

      setupSupabaseMock({
        progressData: { bookmarks: [] },
        progressUpsertError: { code: "PGRST500", message: "Database error" },
        syncLogInsert: mockInsert,
      });

      const result = await syncUserData("user-dec139-4", { shouldSampleSuccess: () => false });
      expect(result.success).toBe(false);
      expect(mockInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: "user-dec139-4",
          action: "sync_failed",
          payload_snapshot: expect.objectContaining({
            stage: "upsert",
            errorCode: "PGRST500",
          }),
        })
      );
    });

    test("sync_log insert fires on success when sampled (using shouldSampleSuccess: () => true)", async () => {
      markLocalProgressUpdated();
      const mockInsert = vi.fn().mockResolvedValue({ error: null });

      setupSupabaseMock({
        progressData: { bookmarks: ["go:1"] },
        syncLogInsert: mockInsert,
      });

      const result = await syncUserData("user-dec139-5", { shouldSampleSuccess: () => true });
      expect(result.success).toBe(true);
      expect(mockInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: "user-dec139-5",
          action: "incremental_sync",
        })
      );
    });

    test("sync_log insert is skipped on success when not sampled (using shouldSampleSuccess: () => false)", async () => {
      markLocalProgressUpdated();
      const mockInsert = vi.fn().mockResolvedValue({ error: null });

      setupSupabaseMock({
        progressData: { bookmarks: ["go:1"] },
        syncLogInsert: mockInsert,
      });

      const result = await syncUserData("user-dec139-6", { shouldSampleSuccess: () => false });
      expect(result.success).toBe(true);
      expect(mockInsert).not.toHaveBeenCalled();
    });

    test("sync_log insert still fires on first-login-merge (always, regardless of sampler)", async () => {
      markLocalProgressUpdated();
      const mockInsert = vi.fn().mockResolvedValue({ error: null });

      setupSupabaseMock({
        progressData: null, // First-login merge: no cloud row exists
        syncLogInsert: mockInsert,
      });

      const result = await syncUserData("user-dec139-7", { shouldSampleSuccess: () => false });
      expect(result.success).toBe(true);
      expect(mockInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: "user-dec139-7",
          action: "first_login_merge",
        })
      );
    });

    test("lastSuccessfulProgressSync / lastSuccessfulTrackerSync update only after respective successful sync, not on attempt", async () => {
      // 1. Initial state: both null
      expect(getSyncMeta().lastSuccessfulProgressSync).toBeNull();
      expect(getSyncMeta().lastSuccessfulTrackerSync).toBeNull();

      // 2. Failed progress upsert -> must NOT update lastSuccessfulProgressSync
      markLocalProgressUpdated();
      let shouldProgressFail = true;

      setupSupabaseMock({
        progressData: { bookmarks: [] },
        progressUpsertError: () => (shouldProgressFail ? { message: "Fail" } : null),
        trackerUpsertError: { message: "Tracker Fail" },
      });

      await syncUserData("user-dec139-8");
      expect(getSyncMeta().lastSuccessfulProgressSync).toBeNull();

      // 3. Successful progress sync, failed tracker sync
      shouldProgressFail = false;
      markLocalTrackerUpdated(); // dirty tracker
      await syncUserData("user-dec139-8");

      expect(getSyncMeta().lastSuccessfulProgressSync).not.toBeNull();
      expect(getSyncMeta().lastSuccessfulTrackerSync).toBeNull(); // tracker still failed
    });
  });

  describe("MEDIUM-1 / DEC-323: Bounded sync_log payloads, check-violation guard, and tracker scalar clamping", () => {
    test("buildBoundedSyncLogEntry clamps oversized device_info, error, action, and payload_snapshot", () => {
      const hugeDevice = "Mozilla/5.0 " + "x".repeat(900);
      const hugeError = "E".repeat(900);
      const entry = buildBoundedSyncLogEntry({
        userId: "user-bounded-1",
        action: "a".repeat(120),
        deviceInfo: hugeDevice,
        payloadSnapshot: {
          stage: "upsert",
          error: hugeError,
          errorCode: "C".repeat(100),
          extra: "z".repeat(9000),
        },
      });

      expect(entry.action.length).toBe(SYNC_LOG_LIMITS.maxActionChars);
      expect(entry.device_info.length).toBe(SYNC_LOG_LIMITS.maxDeviceInfoChars);
      expect(entry.payload_snapshot).toEqual({
        stage: "upsert",
        truncated: true,
      });
      expect(measureJsonByteSize(entry.payload_snapshot)).toBeLessThanOrEqual(
        SYNC_LOG_LIMITS.maxSnapshotBytes
      );

      const moderateEntry = buildBoundedSyncLogEntry({
        userId: "user-bounded-2",
        action: "sync_failed",
        deviceInfo: hugeDevice,
        payloadSnapshot: {
          stage: "fetch",
          error: hugeError,
          errorCode: "PGRST500",
        },
      });
      expect(moderateEntry.payload_snapshot.error.length).toBe(SYNC_LOG_LIMITS.maxErrorChars);
      expect(moderateEntry.payload_snapshot.errorCode).toBe("PGRST500");
    });

    test("syncUserData skips Tier 2/3 fallback retries on Postgres 23514 check_violation", async () => {
      markLocalProgressUpdated();
      const mockUpsert = vi.fn().mockResolvedValue({
        error: { code: "23514", message: 'new row violates check constraint "user_progress_notes_size_check"' },
      });
      const mockInsert = vi.fn().mockResolvedValue({ error: null });
      const mockSingle = vi.fn().mockResolvedValue({ data: { bookmarks: [] }, error: null });
      const mockFrom = vi.fn((table) => {
        if (table === "user_progress") {
          return {
            select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ maybeSingle: mockSingle, single: mockSingle }) }),
            upsert: mockUpsert,
          };
        }
        if (table === "sync_log") {
          return { insert: mockInsert };
        }
        return {};
      });
      vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({ from: mockFrom });

      const result = await syncUserData("user-check-23514");
      expect(result.success).toBe(false);
      expect(result.error.code).toBe("23514");
      expect(mockUpsert).toHaveBeenCalledTimes(1);
      expect(mockInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "sync_failed",
          payload_snapshot: expect.objectContaining({
            stage: "upsert",
            errorCode: "23514",
          }),
        })
      );
    });

    test("syncTrackerData clamps invalid tracks, display modes, and oversized exam date strings", async () => {
      localStorage.setItem(
        LOCAL_STORAGE_KEYS.trackerPrefs,
        JSON.stringify({
          activeTrack: "invalid_track",
          countdownDisplayMode: "giant_mode",
          examDateCse: "2027-02-06-" + "x".repeat(80),
          examDateDa: "2027-02-07-" + "y".repeat(80),
          updatedAt: new Date().toISOString(),
        })
      );

      const mockTrackerUpsert = vi.fn().mockResolvedValue({ error: null });
      const mockSingle = vi.fn().mockResolvedValue({ data: null, error: null });
      const mockFrom = vi.fn((table) => {
        if (table === "user_tracker") {
          return {
            select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ maybeSingle: mockSingle, single: mockSingle }) }),
            upsert: mockTrackerUpsert,
          };
        }
        return {};
      });
      vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({ from: mockFrom });

      const result = await syncTrackerData("user-tracker-clamp");
      expect(result.success).toBe(true);
      expect(mockTrackerUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          active_track: "cse",
          countdown_display_mode: "hero",
          exam_date_cse: expect.stringMatching(/^2027-02-06-/),
          exam_date_da: expect.stringMatching(/^2027-02-07-/),
        })
      );
      const sentPayload = mockTrackerUpsert.mock.calls[0][0];
      expect(sentPayload.exam_date_cse.length).toBeLessThanOrEqual(32);
      expect(sentPayload.exam_date_da.length).toBeLessThanOrEqual(32);
    });
  });
});

describe("cloudSyncManager - Prototype-Key Guards (LOW / INFO-2)", () => {
  // `JSON.parse` creates an OWN `__proto__` data property, which is exactly the
  // shape a tampered workspace file or a hostile Supabase row produces.
  const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

  test("filters prototype keys out of merged note maps", () => {
    const notes = JSON.parse(
      '{"__proto__":{"text":"polluted"},"constructor":{"prototype":{"polluted":true}},"go:1":"Legit note"}'
    );

    const result = unionMergeData({ notes }, { notes: {} });

    expect(result.notes["go:1"]).toBe("Legit note");
    expect(Object.keys(result.notes)).toEqual(["go:1"]);
    expect(hasOwn(result.notes, "__proto__")).toBe(false);
    expect(hasOwn(result.notes, "constructor")).toBe(false);
    expect(Object.getPrototypeOf(result.notes)).toBe(Object.prototype);
    expect(({}).polluted).toBeUndefined();
  });

  test("extractTimestampMap drops prototype keys from object and legacy array shapes", () => {
    const parsed = JSON.parse('{"__proto__":1700000000000,"constructor":2,"go:1":1700000000000}');

    const map = extractTimestampMap(parsed);
    expect(Object.keys(map)).toEqual(["go:1"]);
    expect(map["go:1"]).toBe(1700000000000);
    expect(Object.getPrototypeOf(map)).toBe(Object.prototype);

    expect(Object.keys(extractTimestampMap(["__proto__", "go:2"]))).toEqual(["go:2"]);
  });

  test("extractQuestionIdArray ignores prototype-id entries", () => {
    expect(extractQuestionIdArray(["__proto__", "constructor", "go:1"])).toEqual(["go:1"]);
    expect(extractQuestionIdArray(JSON.parse('{"__proto__":"x","go:2":"y"}'))).toEqual(["go:2"]);
  });

  test("mergeLwwElementSet never writes prototype keys into removal/timestamp maps", () => {
    const removed = JSON.parse('{"__proto__":9000}');
    const solvedAt = JSON.parse('{"__proto__":9000}');

    const merged = mergeLwwElementSet(["__proto__", "go:1"], [], removed, {}, solvedAt, {});

    expect(merged.mergedSolved).toEqual(["go:1"]);
    expect(Object.keys(merged.mergedRemovals)).toEqual([]);
    expect(Object.keys(merged.mergedTimestamps)).toEqual(["go:1"]);
    expect(Object.getPrototypeOf(merged.mergedRemovals)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(merged.mergedTimestamps)).toBe(Object.prototype);
  });

  test("filters prototype keys out of merged progress records", () => {
    const standard = JSON.parse('{"__proto__":{"attempts":9},"go:1":{"attempts":2}}');

    const result = unionMergeData({ progress: {} }, { progress_records: { standard } });

    expect(Object.keys(result.progress_records.standard)).toEqual(["go:1"]);
    expect(Object.getPrototypeOf(result.progress_records.standard)).toBe(Object.prototype);
    expect(({}).polluted).toBeUndefined();
  });

  test("filters prototype keys out of Preparation Tracker merges", () => {
    const theory = JSON.parse('{"__proto__":{"isCompleted":true},"cse-ds":{"isCompleted":true,"completedAt":"2026-01-01T00:00:00Z"}}');
    const notes = JSON.parse('{"__proto__":{"text":"polluted"},"cse-ds":{"text":"legit","updatedAt":"2026-01-01T00:00:00Z"}}');
    const revisions = JSON.parse('{"__proto__":[]}');

    const mergedTheory = mergeTrackerTheory(theory, {});
    const mergedNotes = mergeTrackerNotes(notes, {});
    const mergedRevisions = mergeTrackerRevisionsSummary(revisions, {});

    expect(Object.keys(mergedTheory)).toEqual(["cse-ds"]);
    expect(Object.keys(mergedNotes)).toEqual(["cse-ds"]);
    expect(hasOwn(mergedRevisions, "__proto__")).toBe(false);
    for (const merged of [mergedTheory, mergedNotes, mergedRevisions]) {
      expect(Object.getPrototypeOf(merged)).toBe(Object.prototype);
    }
    expect(({}).polluted).toBeUndefined();
  });

  test("prevents cross-stream GA alias resurrection when removal epochs are stamped across standard and DA streams (CC-19/20/63)", () => {
    const removalTs = 5000;
    const olderSolveTs = 2000;

    // Device B (unsolved canonical + stamped tombstones across both standard & da for all group aliases)
    const localData = {
      solved: [],
      solvedRemovals: { "go:447020": removalTs, "ec:2024:s1:ga:q1": removalTs },
      solvedTimestamps: {},
      bookmarks: [],
      bookmarkRemovals: ["go:447020", "ec:2024:s1:ga:q1"],
      daSolved: [],
      daSolvedRemovals: { "go:447020": removalTs, "da:2024:s1:ga:q1": removalTs },
      daSolvedTimestamps: {},
      daBookmarks: [],
      daBookmarkRemovals: ["go:447020", "da:2024:s1:ga:q1"],
    };

    // Device A (stale remote holding an older DA solve + bookmark on the alias)
    const staleCloudData = {
      solved_questions: ["ec:2024:s1:ga:q1"],
      solved_timestamps: { "ec:2024:s1:ga:q1": olderSolveTs },
      bookmarks: ["ec:2024:s1:ga:q1"],
      da_solved: ["da:2024:s1:ga:q1"],
      da_solved_timestamps: { "da:2024:s1:ga:q1": olderSolveTs },
      da_bookmarks: ["da:2024:s1:ga:q1"],
      progress_records: {},
    };

    const merged = unionMergeData(localData, staleCloudData);

    expect(merged.solved_questions).toEqual([]);
    expect(merged.da_solved).toEqual([]);
    expect(merged.bookmarks).toEqual([]);
    expect(merged.da_bookmarks).toEqual([]);
    expect(merged.solved_removals["ec:2024:s1:ga:q1"]).toBe(removalTs);
    expect(merged.da_solved_removals["da:2024:s1:ga:q1"]).toBe(removalTs);
  });

  test("§5.5 DB verification: zero new Supabase migrations, 26-column user_progress ceiling, and standard+DA GA sync smoke test", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");

    // 1. Confirm supabase/migrations has zero GA schema migrations beyond DEC-328 baseline
    const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
    const migrationFiles = fs.readdirSync(migrationsDir).sort();
    expect(migrationFiles).toEqual([
      "20260801000000_baseline_core_schema.sql",
      "20260811000000_add_aptitude_progress_ids.sql",
      "20260814000000_add_da_progress_ids.sql",
      "20260814000100_fix_solved_questions_default.sql",
      "20260901_user_tracker.sql",
      "20260915000000_add_bookmark_removals.sql",
      "20260917000000_add_solved_removals.sql",
      "20261123091644_add_isro_progress_sync.sql",
      "20261201000000_bound_jsonb_and_prune_sync_log.sql",
      "20261201000200_harden_handle_new_auth_user.sql",
      "20261208000000_add_ugcnet_progress_sync.sql",
      "20261225000000_add_mock_history_removals.sql",
      "20261227000000_raise_user_progress_jsonb_bounds.sql",
    ]);

    // 2. Smoke test: solve EC GA, ME GA, and DA GA -> sync -> verify 32-column user_progress contract
    const ALLOWED_USER_PROGRESS_COLUMNS = new Set([
      "user_id",
      "bookmarks",
      "notes",
      "solved_questions",
      "mock_history",
      "mock_history_removals",
      "data_version",
      "last_synced_at",
      "progress_records",
      "aptitude_solved",
      "aptitude_bookmarks",
      "da_solved",
      "da_bookmarks",
      "bookmark_removals",
      "aptitude_bookmark_removals",
      "da_bookmark_removals",
      "solved_removals",
      "solved_timestamps",
      "aptitude_solved_removals",
      "aptitude_solved_timestamps",
      "da_solved_removals",
      "da_solved_timestamps",
      "isro_solved",
      "isro_solved_removals",
      "isro_solved_timestamps",
      "isro_bookmarks",
      "isro_bookmark_removals",
      "ugcnet_solved",
      "ugcnet_solved_removals",
      "ugcnet_solved_timestamps",
      "ugcnet_bookmarks",
      "ugcnet_bookmark_removals",
    ]);
    expect(ALLOWED_USER_PROGRESS_COLUMNS.size).toBe(32);

    localStorage.setItem("gate_qa_solved_questions", JSON.stringify(["ec:2024:s1:ga:q1", "me:2011:ga:q2"]));
    localStorage.setItem("gate_qa_solved_timestamps", JSON.stringify({ "ec:2024:s1:ga:q1": 1100, "me:2011:ga:q2": 1200 }));
    localStorage.setItem("gate_qa_da_solved_questions", JSON.stringify(["da:2024:s1:ga:q1"]));
    localStorage.setItem("gate_qa_da_solved_timestamps", JSON.stringify({ "da:2024:s1:ga:q1": 1300 }));
    localStorage.setItem("gateqa_all_gate_ga_enabled", "true");

    const mockUpsert = vi.fn().mockResolvedValue({ error: null });
    const mockSingle = vi.fn().mockResolvedValue({
      data: {
        user_id: "user-ga-phase7",
        solved_questions: ["go:100"],
        solved_timestamps: { "go:100": 900 },
        da_solved: [],
        progress_records: {},
      },
      error: null,
    });
    const mockEq = vi.fn().mockReturnValue({ single: mockSingle });
    const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });
    const mockTrackerHandler = {
      select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ single: vi.fn().mockResolvedValue({ data: null, error: null }) }) }),
      upsert: vi.fn().mockResolvedValue({ error: null }),
    };

    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({
      from: vi.fn((table) => {
        if (table === "user_progress") return { select: mockSelect, upsert: mockUpsert };
        if (table === "user_tracker") return mockTrackerHandler;
        if (table === "sync_log") return { insert: vi.fn().mockResolvedValue({ error: null }) };
        return {};
      }),
    });

    const syncResult = await syncUserData("user-ga-phase7");
    expect(syncResult.success).toBe(true);
    expect(mockUpsert).toHaveBeenCalledTimes(1); // Zero Tier 2/3 fallback retries

    const upsertedPayload = mockUpsert.mock.calls[0][0];
    Object.keys(upsertedPayload).forEach((col) => {
      expect(ALLOWED_USER_PROGRESS_COLUMNS.has(col)).toBe(true);
    });
    expect(upsertedPayload).not.toHaveProperty("ga_solved");
    expect(upsertedPayload).not.toHaveProperty("ga_all_branches");
    expect(upsertedPayload.solved_questions).toEqual(expect.arrayContaining(["go:100", "ec:2024:s1:ga:q1", "me:2011:ga:q2"]));
    expect(upsertedPayload.da_solved).toEqual(["da:2024:s1:ga:q1"]);
    expect(upsertedPayload.solved_timestamps["ec:2024:s1:ga:q1"]).toBe(1100);
    expect(upsertedPayload.da_solved_timestamps["da:2024:s1:ga:q1"]).toBe(1300);
  });

  test("DEC-353: merges UGC NET LWW solved sets, bookmark tombstones, and progress records cleanly", () => {
    const merged = unionMergeData(
      {
        solved: [],
        bookmarks: [],
        ugcnetSolved: ["ugcnet:544429", "ugcnet:335724"],
        ugcnetSolvedTimestamps: { "ugcnet:544429": 2000, "ugcnet:335724": 1500 },
        ugcnetSolvedRemovals: { "ugcnet:155026": 1800 },
        ugcnetBookmarks: ["ugcnet:544429"],
        ugcnetBookmarkRemovals: ["ugcnet:60751"],
        ugcnetProgress: {
          "ugcnet:544429": { attempts: 1, correct: true, lastSubmittedAt: "2026-12-08T10:00:00.000Z" },
        },
      },
      {
        ugcnet_solved: ["ugcnet:155026", "ugcnet:60751"],
        ugcnet_solved_timestamps: { "ugcnet:155026": 1200, "ugcnet:60751": 1900 },
        ugcnet_bookmarks: ["ugcnet:60751", "ugcnet:67821"],
        progress_records: {
          ugcnet: {
            "ugcnet:60751": { attempts: 1, correct: true, lastSubmittedAt: "2026-12-08T11:00:00.000Z" },
          },
        },
      }
    );

    expect(merged.ugcnet_solved).toEqual(expect.arrayContaining(["ugcnet:544429", "ugcnet:335724", "ugcnet:60751"]));
    expect(merged.ugcnet_solved).not.toContain("ugcnet:155026");
    expect(merged.ugcnet_bookmarks).toEqual(expect.arrayContaining(["ugcnet:544429", "ugcnet:67821"]));
    expect(merged.ugcnet_bookmarks).not.toContain("ugcnet:60751");
    expect(merged.progress_records.ugcnet).toHaveProperty("ugcnet:544429");
    expect(merged.progress_records.ugcnet).toHaveProperty("ugcnet:60751");
  });

  test("subtracts mock_history_removals tombstones across both local and cloud mock history", () => {
    const keep = {
      id: "2026-12-23T20:06:44.325Z:custom:61",
      submittedAt: "2026-12-23T20:06:44.325Z",
      kindTitle: "Custom Builder",
      score: 51,
    };
    const deletedLocal = {
      id: "2026-12-22T17:37:22.258Z:custom:61",
      submittedAt: "2026-12-22T17:37:22.258Z",
      kindTitle: "Custom Builder",
      score: 0,
    };
    const deletedCloud = {
      id: "2026-12-20T10:00:00.000Z:custom:10",
      submittedAt: "2026-12-20T10:00:00.000Z",
      kindTitle: "Custom Builder",
      score: 5,
    };

    const merged = unionMergeData(
      {
        solved: [],
        bookmarks: [],
        mockHistory: [keep, deletedCloud],
        mockHistoryRemovals: [deletedLocal.id],
      },
      {
        mock_history: [keep, deletedLocal],
        mock_history_removals: [deletedCloud.id],
      }
    );

    expect(merged.mock_history_removals).toEqual([deletedCloud.id, deletedLocal.id]);
    expect(merged.mock_history.map((m) => m.id)).toEqual([keep.id]);

    // Also respects embedded Tier 2/3 fallback inside progress_records
    const fallbackMerged = unionMergeData(
      {
        solved: [],
        bookmarks: [],
        mockHistory: [keep, deletedLocal],
        mockHistoryRemovals: [],
      },
      {
        mock_history: [deletedLocal],
        progress_records: {
          mock_history_removals: [deletedLocal.id],
        },
      }
    );
    expect(fallbackMerged.mock_history_removals).toEqual([deletedLocal.id]);
    expect(fallbackMerged.mock_history.map((m) => m.id)).toEqual([keep.id]);
  });

  test("DEC-466: last_synced_at probe skips full select(*) when remote timestamp is unchanged", async () => {
    const remoteTsIso = "2026-12-27T08:00:00.123Z";
    const remoteTsPg = "2026-12-27T08:00:00.123+00:00";

    setSyncMeta({
      lastLocalProgressUpdate: "2026-12-27T07:59:00.000Z",
      lastSuccessfulProgressSync: "2026-12-27T08:00:01.000Z",
      lastKnownRemoteProgressUserId: "user-probe",
      lastKnownRemoteProgressSyncedAt: remoteTsIso,
      lastLocalTrackerUpdate: "2026-12-27T07:59:00.000Z",
      lastSuccessfulTrackerSync: "2026-12-27T08:00:01.000Z",
      lastKnownRemoteTrackerUserId: "user-probe",
      lastKnownRemoteTrackerSyncedAt: remoteTsIso,
    });

    const selectCalls = [];
    const mockUpsert = vi.fn().mockResolvedValue({ error: null });
    const createTableMock = (table) => ({
      select: vi.fn((cols) => {
        selectCalls.push({ table, cols });
        return {
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: { last_synced_at: remoteTsPg },
              error: null,
            }),
          }),
        };
      }),
      upsert: mockUpsert,
    });

    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({
      from: vi.fn((table) => createTableMock(table)),
    });

    const result = await syncUserData("user-probe", { force: true });
    expect(result.success).toBe(true);
    expect(result.progressSkipped).toBe(true);
    expect(result.trackerSkipped).toBe(true);
    expect(selectCalls).toEqual([
      { table: "user_progress", cols: "last_synced_at" },
      { table: "user_tracker", cols: "last_synced_at" },
    ]);
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  test("DEC-466: last_synced_at probe falls through to select(*) when another device synced newer data", async () => {
    setSyncMeta({
      lastLocalProgressUpdate: "2026-12-27T07:59:00.000Z",
      lastSuccessfulProgressSync: "2026-12-27T08:00:01.000Z",
      lastKnownRemoteProgressUserId: "user-probe-2",
      lastKnownRemoteProgressSyncedAt: "2026-12-27T08:00:00.000Z",
      lastLocalTrackerUpdate: "2026-12-27T07:59:00.000Z",
      lastSuccessfulTrackerSync: "2026-12-27T08:00:01.000Z",
      lastKnownRemoteTrackerUserId: "user-probe-2",
      lastKnownRemoteTrackerSyncedAt: "2026-12-27T08:00:00.000Z",
    });

    const selectCalls = [];
    const mockUpsert = vi.fn().mockResolvedValue({ error: null });
    const newerTs = "2026-12-27T08:10:00.000+00:00";

    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({
      from: vi.fn((table) => ({
        select: vi.fn((cols) => {
          selectCalls.push({ table, cols });
          const payload =
            cols === "last_synced_at"
              ? { last_synced_at: table === "user_progress" ? newerTs : "2026-12-27T08:00:00.000+00:00" }
              : { user_id: "user-probe-2", solved_questions: ["go:999"], progress_records: {}, last_synced_at: newerTs };
          return {
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: payload, error: null }),
            }),
          };
        }),
        upsert: mockUpsert,
      })),
    });

    const result = await syncUserData("user-probe-2", { force: true });
    expect(result.success).toBe(true);
    expect(result.progressSkipped).toBe(false);
    expect(result.trackerSkipped).toBe(true);
    expect(selectCalls).toEqual([
      { table: "user_progress", cols: "last_synced_at" },
      { table: "user_progress", cols: "*" },
      { table: "user_tracker", cols: "last_synced_at" },
    ]);
    expect(mockUpsert).not.toHaveBeenCalled();
    expect(getSyncMeta().lastKnownRemoteProgressSyncedAt).toBe(newerTs);
    expect(JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.solved) || "[]")).toContain("go:999");
  });

  test("Issue 1: createPreMergeSnapshot caps retention to 1 backup and skips empty local storage", async () => {
    localStorage.clear();
    localStorage.setItem("gate_qa_backup_1700000000100", JSON.stringify({ timestamp: "2026-01-01", bookmarks: "[]" }));
    localStorage.setItem("gate_qa_backup_1700000000200", JSON.stringify({ timestamp: "2026-01-02", bookmarks: "[]" }));
    localStorage.setItem("gate_qa_backup_1700000000300", JSON.stringify({ timestamp: "2026-01-03", bookmarks: "[]" }));

    const mockUpsert = vi.fn().mockResolvedValue({ error: null });
    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn().mockResolvedValue({ data: { solved_questions: ["go:1"], progress_records: {} }, error: null }),
          })),
        })),
        upsert: mockUpsert,
      })),
    });

    // Empty local storage: should NOT create a new empty snapshot
    await syncUserData("user-empty-snap", { force: true });
    expect(Object.keys(localStorage).filter((k) => k.startsWith("gate_qa_backup_"))).toHaveLength(3);

    // Populated local storage: writes 1 new snapshot and prunes older ones down to 1 total
    localStorage.setItem(LOCAL_STORAGE_KEYS.solved, JSON.stringify(["go:1"]));
    markLocalProgressUpdated();
    await syncUserData("user-empty-snap", { force: true });
    const remaining = Object.keys(localStorage).filter((k) => k.startsWith("gate_qa_backup_"));
    expect(remaining).toHaveLength(1);
    expect(remaining[0]).not.toBe("gate_qa_backup_1700000000100");
    expect(remaining[0]).not.toBe("gate_qa_backup_1700000000200");
    expect(remaining[0]).not.toBe("gate_qa_backup_1700000000300");
  });

  test("Issue 1: hydrates merged cloud data into localStorage even when upsert fails with 23514", async () => {
    localStorage.clear();
    const syncEvents = [];
    const onSyncComplete = (event) => syncEvents.push(event.detail);
    window.addEventListener("gateqa:sync-complete", onSyncComplete);

    const mockInsert = vi.fn().mockResolvedValue({ error: null });
    const mockUpsert = vi.fn().mockResolvedValue({
      error: { code: "23514", message: 'violates check constraint "user_progress_progress_records_size_check"' },
    });

    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({
      from: vi.fn((table) => {
        if (table === "sync_log") {
          return { insert: mockInsert };
        }
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: {
                  user_id: "user-23514-hydrate",
                  solved_questions: ["go:100", "go:200"],
                  solved_timestamps: { "go:100": 1000, "go:200": 2000 },
                  bookmarks: ["go:100"],
                  progress_records: { standard: { "go:100": { attempts: 1 } } },
                },
                error: null,
              }),
            })),
          })),
          upsert: mockUpsert,
        };
      }),
    });

    const result = await syncUserData("user-23514-hydrate");
    window.removeEventListener("gateqa:sync-complete", onSyncComplete);

    expect(result.success).toBe(false);
    expect(result.error.code).toBe("23514");
    expect(result.hydratedLocally).toBe(true);
    expect(JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.solved) || "[]")).toEqual(["go:100", "go:200"]);
    expect(JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.bookmarks) || "[]")).toEqual(["go:100"]);
    expect(getSyncMeta().lastSuccessfulProgressSync).toBeNull();
    expect(syncEvents).toHaveLength(1);
    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ action: "sync_failed" }));
  });

  test("Issue 1: persists critical solved IDs and dispatches sync-complete when large progress blob hits persistent quota", async () => {
    localStorage.clear();
    const syncEvents = [];
    const onSyncComplete = (event) => syncEvents.push(event.detail);
    window.addEventListener("gateqa:sync-complete", onSyncComplete);

    const originalSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (key, value) {
      if (key === LOCAL_STORAGE_KEYS.progress) {
        const err = new Error("Quota exceeded");
        err.name = "QuotaExceededError";
        err.code = 22;
        throw err;
      }
      return originalSetItem.call(this, key, value);
    });

    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({
      from: vi.fn((table) => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: table === "user_progress"
                ? {
                    user_id: "user-partial-quota",
                    solved_questions: ["go:777"],
                    progress_records: { standard: { "go:777": { attempts: 1 } } },
                  }
                : null,
              error: null,
            }),
          })),
        })),
        upsert: vi.fn().mockResolvedValue({ error: null }),
        insert: vi.fn().mockResolvedValue({ error: null }),
      })),
    });

    const result = await syncUserData("user-partial-quota");
    window.removeEventListener("gateqa:sync-complete", onSyncComplete);

    expect(result.success).toBe(false);
    expect(result.reason).toBe("quota_exceeded");
    expect(result.partialWrite).toBe(true);
    expect(JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.solved) || "[]")).toEqual(["go:777"]);
    expect(syncEvents).toHaveLength(1);
    vi.restoreAllMocks();
  });

  test("mergeMockHistory resolves customTitle via customTitleUpdatedAt LWW including clearing", () => {
    const cloudOlder = {
      id: "attempt-rename-sync",
      submittedAt: "2027-01-02T05:34:00.000Z",
      kindId: "custom",
      kindTitle: "Custom Builder",
      correctQuestions: [{ questionUid: "cs:1" }, { questionUid: "cs:2" }],
      incorrectQuestions: [],
      customTitle: "Old Cloud Name",
      customTitleUpdatedAt: "2027-01-02T06:00:00.000Z",
    };
    const localNewer = {
      id: "attempt-rename-sync",
      submittedAt: "2027-01-02T05:34:00.000Z",
      kindId: "custom",
      kindTitle: "Custom Builder",
      correctQuestions: [{ questionUid: "cs:1" }],
      incorrectQuestions: [],
      customTitle: "New Local Name",
      customTitleUpdatedAt: "2027-01-02T07:00:00.000Z",
    };

    const mergedRename = mergeMockHistory([localNewer], [cloudOlder], []);
    expect(mergedRename).toHaveLength(1);
    // Richer question details preserved from cloud while newer local title wins
    expect(mergedRename[0].correctQuestions).toHaveLength(2);
    expect(mergedRename[0].customTitle).toBe("New Local Name");
    expect(mergedRename[0].customTitleUpdatedAt).toBe("2027-01-02T07:00:00.000Z");

    const localCleared = {
      ...localNewer,
      customTitleUpdatedAt: "2027-01-02T08:00:00.000Z",
    };
    delete localCleared.customTitle;

    const mergedClear = mergeMockHistory([localCleared], [cloudOlder], []);
    expect(mergedClear[0].customTitle).toBeUndefined();
    expect(mergedClear[0].customTitleUpdatedAt).toBe("2027-01-02T08:00:00.000Z");
  });
});

