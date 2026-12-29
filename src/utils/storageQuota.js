import { isQuotaExceededError } from "./localStorageState";

export const SYNC_BACKUP_PREFIX = "gate_qa_backup_";

export const DISPOSABLE_CACHE_KEYS = Object.freeze([
  "gateqa_init_cache_v1",
  "gateqa_init_cache_v2",
  "gateqa_init_cache_v3",
  "gateqa_init_cache_v7",
  "gateqa_index_cache_v13",
  "gateqa_full_bank_cache_v13",
]);

/**
 * Lists sync backup keys (`gate_qa_backup_*`) sorted oldest-first.
 */
export function listSyncBackupKeys(storage) {
  if (!storage) {
    return [];
  }

  const keys = [];
  if (typeof storage.length === "number" && typeof storage.key === "function") {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && key.startsWith(SYNC_BACKUP_PREFIX)) {
        keys.push(key);
      }
    }
  } else if (typeof Object.keys === "function") {
    keys.push(...Object.keys(storage).filter((key) => key.startsWith(SYNC_BACKUP_PREFIX)));
  }

  return Array.from(new Set(keys)).sort((a, b) => {
    const numA = Number(a.slice(SYNC_BACKUP_PREFIX.length));
    const numB = Number(b.slice(SYNC_BACKUP_PREFIX.length));
    if (Number.isFinite(numA) && Number.isFinite(numB)) {
      return numA - numB;
    }
    return a.localeCompare(b);
  });
}

/**
 * Removes oldest `gate_qa_backup_*` snapshots until at most `keepCount` remain.
 */
export function pruneSyncBackups(storage, keepCount = 1) {
  if (!storage || typeof storage.removeItem !== "function") {
    return 0;
  }

  const safeKeep = Math.max(0, Math.floor(Number(keepCount) || 0));
  const keys = listSyncBackupKeys(storage);
  let removed = 0;

  while (keys.length > safeKeep) {
    const oldestKey = keys.shift();
    try {
      storage.removeItem(oldestKey);
      removed += 1;
    } catch {
      break;
    }
  }

  return removed;
}

/**
 * Removes disposable re-fetchable question bank cache entries.
 * Never touches user progress, notes, mock history, tracker state, or auth keys.
 */
export function clearDisposableQuestionCaches(storage) {
  if (!storage || typeof storage.removeItem !== "function") {
    return 0;
  }

  let removed = 0;
  for (const key of DISPOSABLE_CACHE_KEYS) {
    try {
      if (typeof storage.getItem === "function" && storage.getItem(key) === null) {
        continue;
      }
      storage.removeItem(key);
      removed += 1;
    } catch {
      // Ignore individual key errors so cleanup continues.
    }
  }

  return removed;
}

/**
 * Writes a string value to Web Storage, recovering from QuotaExceededError by
 * clearing disposable question caches and pruning old `gate_qa_backup_*` snapshots.
 */
export function writeItemWithQuotaRecovery(
  storage,
  key,
  serializedValue,
  { allowDropAllBackups = true } = {}
) {
  if (!storage || typeof storage.setItem !== "function") {
    return { ok: false, reason: "storage_unavailable", recovered: false };
  }

  const value = String(serializedValue);

  try {
    storage.setItem(key, value);
    return { ok: true, recovered: false };
  } catch (firstError) {
    if (!isQuotaExceededError(firstError)) {
      return { ok: false, reason: "write_failed", error: firstError, recovered: false };
    }

    clearDisposableQuestionCaches(storage);
    pruneSyncBackups(storage, 1);

    try {
      storage.setItem(key, value);
      return { ok: true, recovered: true };
    } catch (secondError) {
      if (!isQuotaExceededError(secondError) || !allowDropAllBackups) {
        return {
          ok: false,
          reason: isQuotaExceededError(secondError) ? "quota_exceeded" : "write_failed",
          error: secondError,
          recovered: false,
        };
      }

      pruneSyncBackups(storage, 0);

      try {
        storage.setItem(key, value);
        return { ok: true, recovered: true };
      } catch (thirdError) {
        return {
          ok: false,
          reason: isQuotaExceededError(thirdError) ? "quota_exceeded" : "write_failed",
          error: thirdError,
          recovered: false,
        };
      }
    }
  }
}

/**
 * Maps workspace/storage failure codes into concise, human-readable messages.
 */
export function getWorkspaceErrorMessage(reason, error = null) {
  const errorMsg = typeof error?.message === "string" ? error.message.trim() : "";

  if (reason === "quota_exceeded" || isQuotaExceededError(error)) {
    return "Browser storage is full. Clear old site data and try importing again.";
  }

  if (reason === "file_too_large" || /too large/i.test(errorMsg)) {
    return "Backup file is too large (max 10 MB).";
  }

  if (reason === "storage_unavailable") {
    return "Browser storage is unavailable. Disable private mode restrictions and try again.";
  }

  if (reason === "invalid_workspace") {
    if (/not a json object|missing its data section|unrecognised|unrecognized/i.test(errorMsg)) {
      return "Unrecognised backup format. Choose a valid GateQA JSON backup file.";
    }
    if (/json|unexpected token|unexpected end/i.test(errorMsg)) {
      return "Backup file is corrupted or not valid JSON.";
    }
    return errorMsg || "Invalid backup file. Choose a valid GateQA JSON backup.";
  }

  if (reason === "unsupported_format") {
    return "This older backup format is not supported by this importer.";
  }

  if (reason === "write_failed") {
    return "Could not save backup data to browser storage.";
  }

  if (error?.name === "SyntaxError" || /unexpected token|json/i.test(errorMsg)) {
    return "Backup file is corrupted or not valid JSON.";
  }

  if (/missing its data section|not a json object/i.test(errorMsg)) {
    return "Unrecognised backup format. Choose a valid GateQA JSON backup file.";
  }

  return "Workspace could not be opened.";
}
