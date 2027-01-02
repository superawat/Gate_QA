/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, test, vi } from "vitest";

import { APTITUDE_ENABLED_STORAGE_KEY } from "./aptitudePreference";
import {
  ALL_GATE_GA_ENABLED_CHANGE_EVENT,
  ALL_GATE_GA_ENABLED_STORAGE_KEY,
} from "./allGateGaPreference";
import { APTITUDE_USER_STATE_STORAGE_KEYS, USER_STATE_STORAGE_KEYS } from "./localStorageState";
import { LAST_SESSION_STORAGE_KEY } from "./lastSession";
import { MOCK_TEST_HISTORY_STORAGE_KEY } from "./mockTestHistory";
import {
  WORKSPACE_IMPORTED_EVENT,
  WORKSPACE_SCHEMA_VERSION,
  MAX_WORKSPACE_FILE_BYTES,
  buildWorkspaceSnapshot,
  detectWorkspaceFormat,
  getWorkspaceSummaryCounts,
  importWorkspaceSnapshot,
  readWorkspaceFile,
  saveWorkspaceCsv,
} from "./workspaceFile";

const USER_NOTES_STORAGE_KEY = "gate_qa_user_notes";
const DAILY_GOAL_STORAGE_KEY = "gateqa_daily_goal_v1";
const THEME_STORAGE_KEY = "gate_qa_theme";

const createMemoryStorage = () => {
  const values = new Map();
  return {
    getItem: vi.fn((key) => (values.has(key) ? values.get(key) : null)),
    setItem: vi.fn((key, value) => {
      values.set(key, String(value));
    }),
    removeItem: vi.fn((key) => {
      values.delete(key);
    }),
    clear: vi.fn(() => {
      values.clear();
    }),
  };
};

const writeJson = (storage, key, value) => {
  storage.setItem(key, JSON.stringify(value));
};

describe("workspaceFile", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  test("builds a normalized workspace snapshot", () => {
    const storage = createMemoryStorage();
    writeJson(storage, USER_STATE_STORAGE_KEYS.solved, ["GATE-1", "GATE-1", ""]);
    writeJson(storage, USER_STATE_STORAGE_KEYS.bookmarked, ["GATE-2"]);
    writeJson(storage, APTITUDE_USER_STATE_STORAGE_KEYS.solved, ["APT-1"]);
    writeJson(storage, USER_STATE_STORAGE_KEYS.progress, { streak: 4 });
    writeJson(storage, LAST_SESSION_STORAGE_KEY, { route: "/practice/question/GATE-1" });
    storage.setItem(THEME_STORAGE_KEY, "dark");
    storage.setItem(DAILY_GOAL_STORAGE_KEY, "7");

    const snapshot = buildWorkspaceSnapshot(storage);

    expect(snapshot.version).toBe(WORKSPACE_SCHEMA_VERSION);
    expect(snapshot.data.gate.solvedQuestions).toEqual(["GATE-1"]);
    expect(snapshot.data.gate.solvedRemovals).toEqual({});
    expect(snapshot.data.gate.solvedTimestamps).toEqual({});
    expect(snapshot.data.gate.bookmarkedQuestions).toEqual(["GATE-2"]);
    expect(snapshot.data.aptitude.solvedQuestions).toEqual(["APT-1"]);
    expect(snapshot.data.gate.progress).toEqual({ streak: 4 });
    expect(snapshot.data.sessions.lastSession).toEqual({ route: "/practice/question/GATE-1" });
    expect(snapshot.data.preferences.theme).toBe("dark");
    expect(snapshot.data.preferences.dailyGoal).toBe(7);
  });

  test("imports a workspace into known local storage keys", () => {
    const storage = createMemoryStorage();
    const importedEvents = [];
    window.addEventListener(WORKSPACE_IMPORTED_EVENT, (event) => importedEvents.push(event.detail));

    const result = importWorkspaceSnapshot({
      version: WORKSPACE_SCHEMA_VERSION,
      data: {
        gate: {
          solvedQuestions: ["GATE-1", "GATE-1"],
          solvedRemovals: { "GATE-OLD": 1000, "GATE-1": 500 }, // GATE-1 has old tombstone in file
          bookmarkedQuestions: ["GATE-2"],
          metadata: { solvedCount: 1 },
          progress: { streak: 5 },
        },
        aptitude: {
          solvedQuestions: ["APT-1"],
          bookmarkedQuestions: ["APT-2"],
          metadata: { solvedCount: 1 },
          progress: { streak: 2 },
        },
        sessions: {
          lastSession: { route: "/practice/question/GATE-1" },
          mockAttempt: { attemptId: "active" },
          scratchpadNotes: { "GATE-1": "Review later" },
        },
        mockHistory: [{ attemptId: "mock-1" }],
        preferences: {
          theme: "dark",
          aptitudeEnabled: true,
          dailyGoal: 9,
          streakFreeze: { available: 1 },
        },
      },
    }, storage);

    expect(result.ok).toBe(true);
    expect(result.summary).toEqual({
      gateSolved: 1,
      gateBookmarked: 1,
      aptitudeSolved: 1,
      aptitudeBookmarked: 1,
      mockHistory: 1,
    });
    expect(JSON.parse(storage.getItem(USER_STATE_STORAGE_KEYS.solved))).toEqual(["GATE-1"]);
    // GATE-1 tombstone was purged because GATE-1 is in solvedQuestions; GATE-OLD tombstone preserved
    expect(JSON.parse(storage.getItem("gate_qa_solved_removals"))).toEqual({ "GATE-OLD": 1000 });
    expect(JSON.parse(storage.getItem("gate_qa_solved_timestamps"))["GATE-1"]).toBeGreaterThan(0);
    expect(JSON.parse(storage.getItem(APTITUDE_USER_STATE_STORAGE_KEYS.bookmarked))).toEqual(["APT-2"]);
    expect(JSON.parse(storage.getItem(USER_NOTES_STORAGE_KEY))).toEqual({ "GATE-1": "Review later" });
    expect(JSON.parse(storage.getItem(MOCK_TEST_HISTORY_STORAGE_KEY))).toEqual([{ attemptId: "mock-1" }]);
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(storage.getItem(DAILY_GOAL_STORAGE_KEY)).toBe("9");
    expect(storage.getItem(APTITUDE_ENABLED_STORAGE_KEY)).toBe("true");
    expect(importedEvents).toHaveLength(1);
  });

  test("rejects invalid workspace payloads without writing", () => {
    const storage = createMemoryStorage();

    const result = importWorkspaceSnapshot({ version: WORKSPACE_SCHEMA_VERSION }, storage);

    expect(result.ok).toBe(false);
    expect(result.reason).toBe("invalid_workspace");
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  test("reads a selected workspace file", async () => {
    const payload = {
      version: WORKSPACE_SCHEMA_VERSION,
      data: {
        gate: { solvedQuestions: ["GATE-1"] },
      },
    };
    const file = new File([JSON.stringify(payload)], "gateqa-backup.json", {
      type: "application/json",
    });

    await expect(readWorkspaceFile(file)).resolves.toEqual(payload);
  });

  test("exports GATE, aptitude, and mock question history to CSV", () => {
    const storage = createMemoryStorage();
    writeJson(storage, USER_STATE_STORAGE_KEYS.progress, {
      "GATE-1": {
        status: "correct",
        attempts: 2,
        correctAttempts: 1,
        incorrectAttempts: 1,
        lastSubmittedAt: "2026-05-01T10:00:00.000Z",
        totalDurationMs: 90000,
      },
    });
    writeJson(storage, APTITUDE_USER_STATE_STORAGE_KEYS.progress, {
      "APT-1": {
        status: "incorrect",
        attempts: 1,
        lastSubmittedAt: "2026-05-02T10:00:00.000Z",
        totalDurationMs: 30000,
      },
    });
    writeJson(storage, MOCK_TEST_HISTORY_STORAGE_KEY, [{
      id: "mock-1",
      kindTitle: "Full Mock",
      selectedPaperLabel: "2026 Set 1",
      submittedAt: "2026-05-03T10:00:00.000Z",
      correctQuestions: [{ questionUid: "go:1", timeSpentSeconds: 45, scoreDelta: 2 }],
      incorrectQuestions: [{ questionUid: "go:2", timeSpentSeconds: 75, scoreDelta: -0.33 }],
      unansweredQuestions: [{ questionUid: "go:3", timeSpentSeconds: 0, scoreDelta: 0 }],
    }]);

    const result = saveWorkspaceCsv({ storage, win: null });

    expect(result.ok).toBe(true);
    expect(result.rowCount).toBe(5);
    expect(result.csvContent).toContain("GATE Practice,GATE-1,correct,2,1,1,2026-05-01T10:00:00.000Z,90");
    expect(result.csvContent).toContain("Aptitude Practice,APT-1,incorrect,1,0,1,2026-05-02T10:00:00.000Z,30");
    expect(result.csvContent).toContain("Mock Test,go:1,correct,1,1,0,2026-05-03T10:00:00.000Z,45,mock-1,Full Mock - 2026 Set 1,2");
    expect(result.csvContent).toContain("Mock Test,go:2,incorrect,1,0,1,2026-05-03T10:00:00.000Z,75,mock-1,Full Mock - 2026 Set 1,-0.33");
    expect(result.csvContent).toContain("Mock Test,go:3,unanswered,1,0,0,2026-05-03T10:00:00.000Z,0,mock-1,Full Mock - 2026 Set 1,0");
  });

  test("uses customTitle for mock test name in CSV export when present", () => {
    const storage = createMemoryStorage();
    writeJson(storage, MOCK_TEST_HISTORY_STORAGE_KEY, [
      {
        id: "mock-custom-1",
        submittedAt: "2027-01-02T05:34:00.000Z",
        kindId: "custom",
        kindTitle: "Custom Builder",
        customTitle: "DBMS Revision #1",
        correctQuestions: [{ questionUid: "go:10", scoreDelta: 2, timeSpentSeconds: 60 }],
      },
    ]);

    const result = saveWorkspaceCsv({ storage, win: null });
    expect(result.ok).toBe(true);
    expect(result.csvContent).toContain("Mock Test,go:10,correct,1,1,0,2027-01-02T05:34:00.000Z,60,mock-custom-1,DBMS Revision #1,2");
  });

  // ── LOW / INFO-2: prototype-key guard + import size cap ────────────────────
  test("ignores hostile __proto__/constructor keys from imported JSON", () => {
    const storage = createMemoryStorage();
    // Raw JSON so `JSON.parse` creates own `__proto__` data properties.
    const payload = [
      '{"version":"1.0.0","data":{',
      '"gate":{"solvedQuestions":["GATE-1"],',
      '"solvedRemovals":{"__proto__":1,"GATE-OLD":1000},',
      '"solvedTimestamps":{"__proto__":1},',
      '"metadata":{"__proto__":{"polluted":true}},',
      '"progress":{"__proto__":{"attempts":9},"GATE-1":{"attempts":1}}},',
      '"sessions":{"scratchpadNotes":{"__proto__":{"text":"polluted"}}},',
      '"preferences":{"streakFreeze":{"__proto__":{"available":1}}}',
      '}}',
    ].join("");

    const result = importWorkspaceSnapshot(payload, storage);

    expect(result.ok).toBe(true);
    expect(JSON.parse(storage.getItem("gate_qa_solved_removals"))).toEqual({ "GATE-OLD": 1000 });
    expect(Object.keys(JSON.parse(storage.getItem("gate_qa_solved_timestamps")))).toEqual(["GATE-1"]);
    expect(JSON.parse(storage.getItem(USER_STATE_STORAGE_KEYS.metadata))).toEqual({});
    expect(Object.keys(JSON.parse(storage.getItem(USER_STATE_STORAGE_KEYS.progress)))).toEqual(["GATE-1"]);
    expect(JSON.parse(storage.getItem(USER_NOTES_STORAGE_KEY))).toEqual({});
    expect(JSON.parse(storage.getItem("gateqa_streak_freeze_v1"))).toEqual({});
    expect(({}).polluted).toBeUndefined();
  });

  test("treats non-object workspace sections as empty instead of throwing", () => {
    const storage = createMemoryStorage();

    const result = importWorkspaceSnapshot({
      version: WORKSPACE_SCHEMA_VERSION,
      data: {
        gate: "not-an-object",
        aptitude: ["not", "an", "object"],
        sessions: null,
        preferences: 42,
        mockHistory: { not: "an array" },
      },
    }, storage);

    expect(result.ok).toBe(true);
    expect(JSON.parse(storage.getItem(USER_STATE_STORAGE_KEYS.solved))).toEqual([]);
    expect(JSON.parse(storage.getItem(MOCK_TEST_HISTORY_STORAGE_KEY))).toEqual([]);
  });

  test("rejects workspace files above the 10 MB import cap without reading them", async () => {
    const text = vi.fn(async () => "{}");
    const oversized = { name: "huge.json", size: MAX_WORKSPACE_FILE_BYTES + 1, text };

    await expect(readWorkspaceFile(oversized)).rejects.toThrow(/too large/i);
    expect(text).not.toHaveBeenCalled();
  });

  test("strips prototype keys inside mockHistory and mockAttempt during workspace import", () => {
    const storage = createMemoryStorage();
    const payload = [
      '{"version":"1.0.0","data":{',
      '"sessions":{"mockAttempt":{"__proto__":{"polluted":true},"attemptId":"a1"}},',
      '"mockHistory":[{"__proto__":{"polluted":true},"attemptId":"m1"},"bad-entry"]',
      "}}",
    ].join("");

    const result = importWorkspaceSnapshot(payload, storage);

    expect(result.ok).toBe(true);
    const importedHistory = JSON.parse(storage.getItem(MOCK_TEST_HISTORY_STORAGE_KEY));
    const importedAttempt = JSON.parse(storage.getItem("gateqa_mock_attempt_v1"));
    expect(importedHistory).toEqual([{ attemptId: "m1" }]);
    expect(importedAttempt).toEqual({ attemptId: "a1" });
    expect(({}).polluted).toBeUndefined();
  });

  test("exports and imports allGateGaEnabled preference cleanly while keeping Special Aptitude independent", () => {
    const storage = createMemoryStorage();
    storage.setItem(ALL_GATE_GA_ENABLED_STORAGE_KEY, "true");
    storage.setItem(APTITUDE_ENABLED_STORAGE_KEY, "false");

    const snapshot = buildWorkspaceSnapshot(storage);
    expect(snapshot.data.preferences.allGateGaEnabled).toBe("true");
    expect(snapshot.data.preferences.aptitudeEnabled).toBe("false");

    const targetStorage = createMemoryStorage();
    const events = [];
    const listener = (event) => events.push(event.detail);
    window.addEventListener(ALL_GATE_GA_ENABLED_CHANGE_EVENT, listener);

    const imported = importWorkspaceSnapshot({
      version: WORKSPACE_SCHEMA_VERSION,
      data: {
        preferences: {
          allGateGaEnabled: true,
          aptitudeEnabled: false,
        },
      },
    }, targetStorage);

    window.removeEventListener(ALL_GATE_GA_ENABLED_CHANGE_EVENT, listener);

    expect(imported.ok).toBe(true);
    expect(targetStorage.getItem(ALL_GATE_GA_ENABLED_STORAGE_KEY)).toBe("true");
    expect(targetStorage.getItem(APTITUDE_ENABLED_STORAGE_KEY)).toBe("false");
    expect(events).toEqual([{ enabled: true }]);
  });

  test("round-trips DA, ISRO, tracker, and branchPreferences without losing data", () => {
    const sourceStorage = createMemoryStorage();
    writeJson(sourceStorage, "gate_qa_da_solved_questions", ["da:2024:q1"]);
    writeJson(sourceStorage, "gate_qa_da_bookmarked_questions", ["da:2024:q2"]);
    writeJson(sourceStorage, "gateqa_da_progress_v1", { "da:2024:q1": { attempts: 1 } });
    writeJson(sourceStorage, "gate_qa_isro_solved_questions", ["isro:cs:2020:q1"]);
    writeJson(sourceStorage, "gate_qa_tracker_cse_v1", { theory: { os: { completed: true } } });
    writeJson(sourceStorage, "gateqa_selected_branches", ["cse", "da"]);
    sourceStorage.setItem("gateqa_active_branch", "da");
    sourceStorage.setItem("gateqa_branch_onboarding_completed", "true");

    const snapshot = buildWorkspaceSnapshot(sourceStorage);
    expect(snapshot.data.da.solvedQuestions).toEqual(["da:2024:q1"]);
    expect(snapshot.data.isro.solvedQuestions).toEqual(["isro:cs:2020:q1"]);
    expect(snapshot.data.tracker.cse).toEqual({ theory: { os: { completed: true } } });
    expect(snapshot.data.preferences.branchPreferences).toEqual({
      selectedBranches: ["cse", "da"],
      activeBranch: "da",
      hasCompletedOnboarding: true,
    });

    const targetStorage = createMemoryStorage();
    const result = importWorkspaceSnapshot(snapshot, targetStorage);

    expect(result.ok).toBe(true);
    expect(JSON.parse(targetStorage.getItem("gate_qa_da_solved_questions"))).toEqual(["da:2024:q1"]);
    expect(JSON.parse(targetStorage.getItem("gate_qa_isro_solved_questions"))).toEqual(["isro:cs:2020:q1"]);
    expect(JSON.parse(targetStorage.getItem("gate_qa_tracker_cse_v1"))).toEqual({ theory: { os: { completed: true } } });
    expect(JSON.parse(targetStorage.getItem("gateqa_selected_branches"))).toEqual(["cse", "da"]);
    expect(targetStorage.getItem("gateqa_active_branch")).toBe("da");
    expect(targetStorage.getItem("gateqa_branch_onboarding_completed")).toBe("true");
    const syncMeta = JSON.parse(targetStorage.getItem("gateqa_sync_meta"));
    expect(syncMeta.lastLocalProgressUpdate).toBeTruthy();
    expect(syncMeta.lastLocalTrackerUpdate).toBeTruthy();
  });

  test("converts legacy flat UserProfileHub backups safely and blocks forbidden keys", () => {
    const rawFlat = [
      "{",
      '"__proto__":{"polluted":true},',
      '"gate_qa_solved_questions":"[\\"go:1\\"]",',
      '"gate_qa_da_solved_questions":"[\\"da:1\\"]",',
      '"gateqa_progress_v1":"{\\"go:1\\":{\\"attempts\\":2}}",',
      '"gateqa_sync_meta":"{\\"lastSuccessfulProgressSync\\":\\"2026-01-01T00:00:00Z\\"}",',
      '"gate_qa_backup_123":"{\\"shouldSkip\\":true}",',
      '"sb-auth-token":"secret-token",',
      '"gateqa_unknown_key":"skip-me"',
      "}",
    ].join("");

    const parsed = JSON.parse(rawFlat);
    expect(detectWorkspaceFormat(parsed)).toBe("legacy_flat_backup");
    expect(getWorkspaceSummaryCounts(parsed)).toEqual({ solved: 2, bookmarked: 0 });

    const targetStorage = createMemoryStorage();
    const result = importWorkspaceSnapshot(rawFlat, targetStorage);

    expect(result.ok).toBe(true);
    expect(JSON.parse(targetStorage.getItem(USER_STATE_STORAGE_KEYS.solved))).toEqual(["go:1"]);
    expect(JSON.parse(targetStorage.getItem("gate_qa_da_solved_questions"))).toEqual(["da:1"]);
    expect(JSON.parse(targetStorage.getItem(USER_STATE_STORAGE_KEYS.progress))).toEqual({ "go:1": { attempts: 2 } });
    expect(targetStorage.getItem("gate_qa_backup_123")).toBeNull();
    expect(targetStorage.getItem("sb-auth-token")).toBeNull();
    expect(targetStorage.getItem("gateqa_unknown_key")).toBeNull();
    const syncMeta = JSON.parse(targetStorage.getItem("gateqa_sync_meta"));
    expect(syncMeta.lastSuccessfulProgressSync).toBeUndefined();
    expect(syncMeta.lastLocalProgressUpdate).toBeTruthy();
    expect(({}).polluted).toBeUndefined();
  });

  test("preserves existing DA/ISRO/tracker keys when importing an older v1 snapshot", () => {
    const targetStorage = createMemoryStorage();
    writeJson(targetStorage, "gate_qa_da_solved_questions", ["da:keep"]);
    writeJson(targetStorage, "gate_qa_isro_solved_questions", ["isro:keep"]);
    writeJson(targetStorage, "gate_qa_tracker_cse_v1", { theory: { db: { completed: true } } });

    const olderSnapshot = {
      version: WORKSPACE_SCHEMA_VERSION,
      data: {
        gate: { solvedQuestions: ["go:1"] },
        aptitude: { solvedQuestions: [] },
      },
    };

    const result = importWorkspaceSnapshot(olderSnapshot, targetStorage);
    expect(result.ok).toBe(true);
    expect(JSON.parse(targetStorage.getItem("gate_qa_da_solved_questions"))).toEqual(["da:keep"]);
    expect(JSON.parse(targetStorage.getItem("gate_qa_isro_solved_questions"))).toEqual(["isro:keep"]);
    expect(JSON.parse(targetStorage.getItem("gate_qa_tracker_cse_v1"))).toEqual({ theory: { db: { completed: true } } });
  });

  test("recovers from QuotaExceededError during import by pruning old sync backups", () => {
    const store = new Map([
      ["gate_qa_backup_100", "old-snapshot-1"],
      ["gate_qa_backup_200", "old-snapshot-2"],
      ["gateqa_index_cache_v13", "disposable-cache"],
    ]);
    let failedOnce = false;
    const storage = {
      get length() {
        return store.size;
      },
      key: (idx) => Array.from(store.keys())[idx] ?? null,
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      removeItem: (k) => {
        store.delete(k);
      },
      setItem: (k, v) => {
        if (k === USER_STATE_STORAGE_KEYS.progress && !failedOnce) {
          failedOnce = true;
          const err = new Error("Quota exceeded");
          err.name = "QuotaExceededError";
          err.code = 22;
          throw err;
        }
        store.set(k, String(v));
      },
    };

    const result = importWorkspaceSnapshot({
      version: WORKSPACE_SCHEMA_VERSION,
      data: {
        gate: {
          solvedQuestions: ["go:1"],
          progress: { "go:1": { attempts: 1 } },
        },
      },
    }, storage);

    expect(result.ok).toBe(true);
    expect(store.get("gateqa_index_cache_v13")).toBeUndefined();
    expect(store.get("gate_qa_backup_100")).toBeUndefined();
    expect(JSON.parse(store.get(USER_STATE_STORAGE_KEYS.progress))).toEqual({ "go:1": { attempts: 1 } });
  });
});
