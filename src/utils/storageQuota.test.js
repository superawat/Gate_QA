/**
 * @vitest-environment jsdom
 */
import { describe, expect, test, vi } from "vitest";
import {
  DISPOSABLE_CACHE_KEYS,
  SYNC_BACKUP_PREFIX,
  clearDisposableQuestionCaches,
  getWorkspaceErrorMessage,
  listSyncBackupKeys,
  pruneSyncBackups,
  writeItemWithQuotaRecovery,
} from "./storageQuota";

function createQuotaStorage(initial = {}, { failUntilFree = 0 } = {}) {
  const store = new Map(Object.entries(initial));
  let quotaFailuresRemaining = failUntilFree;

  const makeQuotaError = () => {
    const err = new Error("Quota exceeded");
    err.name = "QuotaExceededError";
    err.code = 22;
    return err;
  };

  return {
    store,
    get length() {
      return store.size;
    },
    key: (index) => Array.from(store.keys())[index] ?? null,
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: vi.fn((key, value) => {
      if (quotaFailuresRemaining > 0) {
        quotaFailuresRemaining -= 1;
        throw makeQuotaError();
      }
      store.set(key, String(value));
    }),
    removeItem: vi.fn((key) => {
      store.delete(key);
    }),
  };
}

describe("storageQuota", () => {
  test("lists and prunes sync backup keys oldest-first", () => {
    const storage = createQuotaStorage({
      [`${SYNC_BACKUP_PREFIX}300`]: "new",
      [`${SYNC_BACKUP_PREFIX}100`]: "old",
      [`${SYNC_BACKUP_PREFIX}200`]: "mid",
      gate_qa_solved_questions: '["go:1"]',
    });

    expect(listSyncBackupKeys(storage)).toEqual([
      `${SYNC_BACKUP_PREFIX}100`,
      `${SYNC_BACKUP_PREFIX}200`,
      `${SYNC_BACKUP_PREFIX}300`,
    ]);

    const removed = pruneSyncBackups(storage, 1);
    expect(removed).toBe(2);
    expect(listSyncBackupKeys(storage)).toEqual([`${SYNC_BACKUP_PREFIX}300`]);
    expect(storage.getItem("gate_qa_solved_questions")).toBe('["go:1"]');
  });

  test("clears only disposable question caches and preserves progress keys", () => {
    const storage = createQuotaStorage({
      [DISPOSABLE_CACHE_KEYS[0]]: "old-cache",
      [DISPOSABLE_CACHE_KEYS[4]]: "index-cache",
      gate_qa_solved_questions: '["go:1"]',
      gateqa_progress_v1: '{"go:1":{}}',
    });

    const removed = clearDisposableQuestionCaches(storage);
    expect(removed).toBe(2);
    expect(storage.getItem(DISPOSABLE_CACHE_KEYS[0])).toBeNull();
    expect(storage.getItem(DISPOSABLE_CACHE_KEYS[4])).toBeNull();
    expect(storage.getItem("gate_qa_solved_questions")).toBe('["go:1"]');
    expect(storage.getItem("gateqa_progress_v1")).toBe('{"go:1":{}}');
  });

  test("retries quota failure after clearing disposable caches and keeping 1 backup", () => {
    const storage = createQuotaStorage(
      {
        [DISPOSABLE_CACHE_KEYS[4]]: "big-cache",
        [`${SYNC_BACKUP_PREFIX}100`]: "old-backup",
        [`${SYNC_BACKUP_PREFIX}200`]: "latest-backup",
      },
      { failUntilFree: 1 }
    );

    const result = writeItemWithQuotaRecovery(storage, "gateqa_progress_v1", '{"ok":true}');
    expect(result).toEqual({ ok: true, recovered: true });
    expect(storage.getItem("gateqa_progress_v1")).toBe('{"ok":true}');
    expect(storage.getItem(DISPOSABLE_CACHE_KEYS[4])).toBeNull();
    expect(listSyncBackupKeys(storage)).toEqual([`${SYNC_BACKUP_PREFIX}200`]);
  });

  test("drops remaining backup on second quota failure when allowed", () => {
    const storage = createQuotaStorage(
      {
        [`${SYNC_BACKUP_PREFIX}200`]: "latest-backup",
      },
      { failUntilFree: 2 }
    );

    const result = writeItemWithQuotaRecovery(storage, "gateqa_progress_v1", '{"ok":true}');
    expect(result).toEqual({ ok: true, recovered: true });
    expect(listSyncBackupKeys(storage)).toEqual([]);
    expect(storage.getItem("gateqa_progress_v1")).toBe('{"ok":true}');
  });

  test("returns quota_exceeded when storage stays full after cleanup", () => {
    const storage = createQuotaStorage(
      {
        [DISPOSABLE_CACHE_KEYS[4]]: "cache",
        [`${SYNC_BACKUP_PREFIX}200`]: "backup",
      },
      { failUntilFree: 5 }
    );

    const result = writeItemWithQuotaRecovery(storage, "gateqa_progress_v1", '{"ok":true}');
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("quota_exceeded");
    expect(listSyncBackupKeys(storage)).toEqual([]);
  });

  test("maps workspace error reasons to clear user-facing messages", () => {
    expect(getWorkspaceErrorMessage("quota_exceeded")).toMatch(/storage is full/i);
    expect(getWorkspaceErrorMessage("file_too_large")).toMatch(/10 MB/i);
    expect(getWorkspaceErrorMessage("storage_unavailable")).toMatch(/unavailable/i);
    expect(getWorkspaceErrorMessage("invalid_workspace", new Error("Workspace file is missing its data section."))).toMatch(/Unrecognised backup format/i);
    expect(getWorkspaceErrorMessage("invalid_workspace", new SyntaxError("Unexpected token"))).toMatch(/not valid JSON/i);
    expect(getWorkspaceErrorMessage("unsupported_format")).toMatch(/not supported/i);
    expect(getWorkspaceErrorMessage("unknown")).toBe("Workspace could not be opened.");
  });
});

