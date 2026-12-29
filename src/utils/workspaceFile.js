import {
  APTITUDE_USER_STATE_STORAGE_KEYS,
  USER_STATE_STORAGE_KEYS,
  readStorageJson,
} from "./localStorageState";
import { APTITUDE_ENABLED_CHANGE_EVENT, APTITUDE_ENABLED_STORAGE_KEY } from "./aptitudePreference";
import {
  ALL_GATE_GA_ENABLED_CHANGE_EVENT,
  ALL_GATE_GA_ENABLED_STORAGE_KEY,
} from "./allGateGaPreference";
import {
  ACTIVE_BRANCH_STORAGE_KEY,
  BRANCH_ONBOARDING_KEY,
  BRANCH_PREFERENCE_EVENT,
  BRANCH_PREFERENCE_STORAGE_KEY,
  MAX_ALLOWED_BRANCHES,
} from "./branchPreference";
import { LAST_SESSION_STORAGE_KEY, sanitizeLastSession } from "./lastSession";
import { MOCK_TEST_HISTORY_REMOVALS_STORAGE_KEY, MOCK_TEST_HISTORY_STORAGE_KEY } from "./mockTestHistory";
import { isPlainRecord, isSafeObjectKey, safeObjectEntries, safeObjectKeys, toSafeRecord } from "./safeObjectKeys";
import { writeItemWithQuotaRecovery } from "./storageQuota";

export const WORKSPACE_SCHEMA_VERSION = "1.0.0";
export const WORKSPACE_FILE_EXTENSION = ".json";
export const WORKSPACE_MIME_TYPE = "application/json";
export const WORKSPACE_IMPORTED_EVENT = "gateqa:workspace-imported";
export const MAX_WORKSPACE_FILE_BYTES = 10 * 1024 * 1024;

const USER_NOTES_STORAGE_KEY = "gate_qa_user_notes";
const STREAK_FREEZE_STORAGE_KEY = "gateqa_streak_freeze_v1";
const DAILY_GOAL_STORAGE_KEY = "gateqa_daily_goal_v1";
const THEME_STORAGE_KEY = "gate_qa_theme";
const MOCK_ATTEMPT_STORAGE_KEY = "gateqa_mock_attempt_v1";
const SYNC_META_STORAGE_KEY = "gateqa_sync_meta";
const UGCNET_ENABLED_STORAGE_KEY = "gateqa_include_ugcnet";
const UGCNET_PAPER1_STORAGE_KEY = "gateqa_include_ugcnet_paper1";

const DA_STORAGE_KEYS = Object.freeze({
  solved: "gate_qa_da_solved_questions",
  solvedRemovals: "gate_qa_da_solved_removals",
  solvedTimestamps: "gate_qa_da_solved_timestamps",
  bookmarked: "gate_qa_da_bookmarked_questions",
  bookmarkRemovals: "gate_qa_da_bookmark_removals",
  progress: "gateqa_da_progress_v1",
});

const ISRO_STORAGE_KEYS = Object.freeze({
  solved: "gate_qa_isro_solved_questions",
  solvedRemovals: "gate_qa_isro_solved_removals",
  solvedTimestamps: "gate_qa_isro_solved_timestamps",
  bookmarked: "gate_qa_isro_bookmarked_questions",
  bookmarkRemovals: "gate_qa_isro_bookmark_removals",
  progress: "gateqa_isro_progress_v1",
});

const UGCNET_STORAGE_KEYS = Object.freeze({
  solved: "gate_qa_ugcnet_solved_questions",
  solvedRemovals: "gate_qa_ugcnet_solved_removals",
  solvedTimestamps: "gate_qa_ugcnet_solved_timestamps",
  bookmarked: "gate_qa_ugcnet_bookmarked_questions",
  bookmarkRemovals: "gate_qa_ugcnet_bookmark_removals",
  progress: "gateqa_ugcnet_progress_v1",
});

const TRACKER_STORAGE_KEYS = Object.freeze({
  cse: "gate_qa_tracker_cse_v1",
  da: "gate_qa_tracker_da_v1",
  prefs: "gate_qa_tracker_prefs_v1",
});

// Explicit allowlist for converting legacy flat UserProfileHub backups.
// Deliberately excludes `gateqa_sync_meta`, `gate_qa_backup_*`, and auth/session keys (DEC-328).
const ALLOWED_FLAT_BACKUP_KEYS = new Set([
  USER_STATE_STORAGE_KEYS.solved,
  USER_STATE_STORAGE_KEYS.solvedRemovals,
  USER_STATE_STORAGE_KEYS.solvedTimestamps,
  USER_STATE_STORAGE_KEYS.bookmarked,
  USER_STATE_STORAGE_KEYS.bookmarkRemovals,
  USER_STATE_STORAGE_KEYS.metadata,
  USER_STATE_STORAGE_KEYS.progress,
  APTITUDE_USER_STATE_STORAGE_KEYS.solved,
  APTITUDE_USER_STATE_STORAGE_KEYS.solvedRemovals,
  APTITUDE_USER_STATE_STORAGE_KEYS.solvedTimestamps,
  APTITUDE_USER_STATE_STORAGE_KEYS.bookmarked,
  APTITUDE_USER_STATE_STORAGE_KEYS.bookmarkRemovals,
  APTITUDE_USER_STATE_STORAGE_KEYS.metadata,
  APTITUDE_USER_STATE_STORAGE_KEYS.progress,
  DA_STORAGE_KEYS.solved,
  DA_STORAGE_KEYS.solvedRemovals,
  DA_STORAGE_KEYS.solvedTimestamps,
  DA_STORAGE_KEYS.bookmarked,
  DA_STORAGE_KEYS.bookmarkRemovals,
  DA_STORAGE_KEYS.progress,
  ISRO_STORAGE_KEYS.solved,
  ISRO_STORAGE_KEYS.solvedRemovals,
  ISRO_STORAGE_KEYS.solvedTimestamps,
  ISRO_STORAGE_KEYS.bookmarked,
  ISRO_STORAGE_KEYS.bookmarkRemovals,
  ISRO_STORAGE_KEYS.progress,
  UGCNET_STORAGE_KEYS.solved,
  UGCNET_STORAGE_KEYS.solvedRemovals,
  UGCNET_STORAGE_KEYS.solvedTimestamps,
  UGCNET_STORAGE_KEYS.bookmarked,
  UGCNET_STORAGE_KEYS.bookmarkRemovals,
  UGCNET_STORAGE_KEYS.progress,
  TRACKER_STORAGE_KEYS.cse,
  TRACKER_STORAGE_KEYS.da,
  TRACKER_STORAGE_KEYS.prefs,
  LAST_SESSION_STORAGE_KEY,
  MOCK_ATTEMPT_STORAGE_KEY,
  USER_NOTES_STORAGE_KEY,
  MOCK_TEST_HISTORY_STORAGE_KEY,
  MOCK_TEST_HISTORY_REMOVALS_STORAGE_KEY,
  THEME_STORAGE_KEY,
  APTITUDE_ENABLED_STORAGE_KEY,
  ALL_GATE_GA_ENABLED_STORAGE_KEY,
  UGCNET_ENABLED_STORAGE_KEY,
  UGCNET_PAPER1_STORAGE_KEY,
  DAILY_GOAL_STORAGE_KEY,
  STREAK_FREEZE_STORAGE_KEY,
  BRANCH_PREFERENCE_STORAGE_KEY,
  ACTIVE_BRANCH_STORAGE_KEY,
  BRANCH_ONBOARDING_KEY,
]);

const todayStamp = () => new Date().toISOString().slice(0, 10);

const getDefaultStorage = () => {
  if (typeof window === "undefined") {
    return null;
  }
  return window.localStorage || null;
};

const readRaw = (storage, key, fallback = null) => {
  try {
    const value = storage?.getItem?.(key);
    return value === null || value === undefined ? fallback : value;
  } catch {
    return fallback;
  }
};

const writeRaw = (storage, key, value) => {
  if (!storage) {
    return { ok: false, reason: "storage_unavailable" };
  }
  try {
    if (value === null || value === undefined || value === "") {
      storage.removeItem?.(key);
      return { ok: true };
    }
    return writeItemWithQuotaRecovery(storage, key, String(value));
  } catch (error) {
    return { ok: false, reason: "write_failed", error };
  }
};

const writePreferenceRaw = (storage, key, value) => {
  const serialized = typeof value === "string"
    ? value
    : value === null || value === undefined
      ? value
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);
  return writeRaw(storage, key, serialized);
};

const parseMaybeJson = (value, fallback) => {
  if (value === null || value === undefined || value === "") {
    return fallback;
  }
  try {
    return typeof value === "string" ? JSON.parse(value) : value;
  } catch {
    return fallback;
  }
};

const compactStringArray = (value) => (
  Array.isArray(value)
    ? Array.from(new Set(value.map((entry) => String(entry || "").trim()).filter(Boolean)))
    : []
);

const hasAnyKey = (record, keys) => keys.some((key) => Object.prototype.hasOwnProperty.call(record, key));

const readMockAttemptState = (storage) => {
  const fromStorage = readStorageJson(MOCK_ATTEMPT_STORAGE_KEY, null, storage);
  if (fromStorage) {
    return fromStorage;
  }
  if (typeof window !== "undefined" && window.sessionStorage) {
    try {
      const raw = window.sessionStorage.getItem(MOCK_ATTEMPT_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }
  return null;
};

const createCodedError = (message, code) => {
  const error = new Error(message);
  error.code = code;
  return error;
};

const parseBooleanPreference = (value) => (
  value === true || value === "true" || value === "1"
);

const readBranchPreferenceSnapshot = (storage) => {
  const selectedRaw = readRaw(storage, BRANCH_PREFERENCE_STORAGE_KEY, null);
  const activeRaw = readRaw(storage, ACTIVE_BRANCH_STORAGE_KEY, null);
  const onboardingRaw = readRaw(storage, BRANCH_ONBOARDING_KEY, null);

  if (selectedRaw === null && activeRaw === null && onboardingRaw === null) {
    return null;
  }

  const parsedSelected = parseMaybeJson(selectedRaw, []);
  return {
    selectedBranches: compactStringArray(parsedSelected).slice(0, MAX_ALLOWED_BRANCHES),
    activeBranch: activeRaw ? String(activeRaw).trim() : "",
    hasCompletedOnboarding: onboardingRaw === null ? null : parseBooleanPreference(onboardingRaw),
  };
};

const markWorkspaceSyncDirty = (storage, { progress = true, tracker = false } = {}) => {
  if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") {
    return;
  }
  try {
    const existing = toSafeRecord(parseMaybeJson(readRaw(storage, SYNC_META_STORAGE_KEY, null), {}));
    const nowIso = new Date().toISOString();
    const next = {
      ...existing,
      ...(progress ? { lastLocalProgressUpdate: nowIso } : {}),
      ...(tracker ? { lastLocalTrackerUpdate: nowIso } : {}),
    };
    writeItemWithQuotaRecovery(storage, SYNC_META_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Non-fatal; local import has already succeeded.
  }
};

export const buildWorkspaceSnapshot = (storage = getDefaultStorage()) => {
  const branchPreferences = readBranchPreferenceSnapshot(storage);
  const trackerCse = readStorageJson(TRACKER_STORAGE_KEYS.cse, null, storage);
  const trackerDa = readStorageJson(TRACKER_STORAGE_KEYS.da, null, storage);
  const trackerPrefs = readStorageJson(TRACKER_STORAGE_KEYS.prefs, null, storage);

  return {
    $schema: "https://gateqa.app/schemas/workspace-v1.json",
    version: WORKSPACE_SCHEMA_VERSION,
    timestamp: new Date().toISOString(),
    meta: {
      client: "GateQA Web Client",
      platform: "PWA Offline",
    },
    data: {
      gate: {
        solvedQuestions: compactStringArray(readStorageJson(USER_STATE_STORAGE_KEYS.solved, [], storage)),
        solvedRemovals: readStorageJson(USER_STATE_STORAGE_KEYS.solvedRemovals, {}, storage),
        solvedTimestamps: readStorageJson(USER_STATE_STORAGE_KEYS.solvedTimestamps, {}, storage),
        bookmarkedQuestions: compactStringArray(readStorageJson(USER_STATE_STORAGE_KEYS.bookmarked, [], storage)),
        bookmarkRemovals: compactStringArray(readStorageJson(USER_STATE_STORAGE_KEYS.bookmarkRemovals, [], storage)),
        metadata: readStorageJson(USER_STATE_STORAGE_KEYS.metadata, {}, storage),
        progress: readStorageJson(USER_STATE_STORAGE_KEYS.progress, {}, storage),
      },
      aptitude: {
        solvedQuestions: compactStringArray(readStorageJson(APTITUDE_USER_STATE_STORAGE_KEYS.solved, [], storage)),
        solvedRemovals: readStorageJson(APTITUDE_USER_STATE_STORAGE_KEYS.solvedRemovals, {}, storage),
        solvedTimestamps: readStorageJson(APTITUDE_USER_STATE_STORAGE_KEYS.solvedTimestamps, {}, storage),
        bookmarkedQuestions: compactStringArray(readStorageJson(APTITUDE_USER_STATE_STORAGE_KEYS.bookmarked, [], storage)),
        bookmarkRemovals: compactStringArray(readStorageJson(APTITUDE_USER_STATE_STORAGE_KEYS.bookmarkRemovals, [], storage)),
        metadata: readStorageJson(APTITUDE_USER_STATE_STORAGE_KEYS.metadata, {}, storage),
        progress: readStorageJson(APTITUDE_USER_STATE_STORAGE_KEYS.progress, {}, storage),
      },
      da: {
        solvedQuestions: compactStringArray(readStorageJson(DA_STORAGE_KEYS.solved, [], storage)),
        solvedRemovals: readStorageJson(DA_STORAGE_KEYS.solvedRemovals, {}, storage),
        solvedTimestamps: readStorageJson(DA_STORAGE_KEYS.solvedTimestamps, {}, storage),
        bookmarkedQuestions: compactStringArray(readStorageJson(DA_STORAGE_KEYS.bookmarked, [], storage)),
        bookmarkRemovals: compactStringArray(readStorageJson(DA_STORAGE_KEYS.bookmarkRemovals, [], storage)),
        progress: readStorageJson(DA_STORAGE_KEYS.progress, {}, storage),
      },
      isro: {
        solvedQuestions: compactStringArray(readStorageJson(ISRO_STORAGE_KEYS.solved, [], storage)),
        solvedRemovals: readStorageJson(ISRO_STORAGE_KEYS.solvedRemovals, {}, storage),
        solvedTimestamps: readStorageJson(ISRO_STORAGE_KEYS.solvedTimestamps, {}, storage),
        bookmarkedQuestions: compactStringArray(readStorageJson(ISRO_STORAGE_KEYS.bookmarked, [], storage)),
        bookmarkRemovals: compactStringArray(readStorageJson(ISRO_STORAGE_KEYS.bookmarkRemovals, [], storage)),
        progress: readStorageJson(ISRO_STORAGE_KEYS.progress, {}, storage),
      },
      ugcnet: {
        solvedQuestions: compactStringArray(readStorageJson(UGCNET_STORAGE_KEYS.solved, [], storage)),
        solvedRemovals: readStorageJson(UGCNET_STORAGE_KEYS.solvedRemovals, {}, storage),
        solvedTimestamps: readStorageJson(UGCNET_STORAGE_KEYS.solvedTimestamps, {}, storage),
        bookmarkedQuestions: compactStringArray(readStorageJson(UGCNET_STORAGE_KEYS.bookmarked, [], storage)),
        bookmarkRemovals: compactStringArray(readStorageJson(UGCNET_STORAGE_KEYS.bookmarkRemovals, [], storage)),
        progress: readStorageJson(UGCNET_STORAGE_KEYS.progress, {}, storage),
      },
      tracker: {
        cse: isPlainRecord(trackerCse) ? trackerCse : null,
        da: isPlainRecord(trackerDa) ? trackerDa : null,
        prefs: isPlainRecord(trackerPrefs) ? trackerPrefs : null,
      },
      sessions: {
        lastSession: sanitizeLastSession(readStorageJson(LAST_SESSION_STORAGE_KEY, null, storage)),
        mockAttempt: readMockAttemptState(storage),
        scratchpadNotes: readStorageJson(USER_NOTES_STORAGE_KEY, {}, storage),
      },
      mockHistory: readStorageJson(MOCK_TEST_HISTORY_STORAGE_KEY, [], storage),
      mockHistoryRemovals: compactStringArray(readStorageJson(MOCK_TEST_HISTORY_REMOVALS_STORAGE_KEY, [], storage)),
      preferences: {
        theme: readRaw(storage, THEME_STORAGE_KEY, ""),
        aptitudeEnabled: readRaw(storage, APTITUDE_ENABLED_STORAGE_KEY, ""),
        allGateGaEnabled: readRaw(storage, ALL_GATE_GA_ENABLED_STORAGE_KEY, ""),
        ugcnetEnabled: readRaw(storage, UGCNET_ENABLED_STORAGE_KEY, ""),
        ugcnetPaper1Enabled: readRaw(storage, UGCNET_PAPER1_STORAGE_KEY, ""),
        dailyGoal: parseMaybeJson(readRaw(storage, DAILY_GOAL_STORAGE_KEY, null), null),
        streakFreeze: readStorageJson(STREAK_FREEZE_STORAGE_KEY, {}, storage),
        ...(branchPreferences ? { branchPreferences } : {}),
      },
    },
  };
};

/**
 * Identifies which supported backup schema a parsed JSON payload matches.
 */
export const detectWorkspaceFormat = (parsed) => {
  if (!isPlainRecord(parsed)) {
    return "unknown";
  }
  if (isPlainRecord(parsed.data)) {
    return "v1_workspace";
  }
  if (isPlainRecord(parsed.entities)) {
    return "legacy_entities";
  }

  const hasLegacyProgressArrays = (
    Array.isArray(parsed.solvedQuestions)
    || Array.isArray(parsed.bookmarkedQuestions)
    || Array.isArray(parsed.gate_qa_solved_questions)
    || Array.isArray(parsed.gate_qa_bookmarked_questions)
  );
  const safeKeys = safeObjectKeys(parsed);
  const allowedKeys = safeKeys.filter((key) => ALLOWED_FLAT_BACKUP_KEYS.has(key));

  // Distinguish full flat localStorage dumps (from UserProfileHub) from simple progress-only JSONs.
  const hasNonLegacyFlatKey = allowedKeys.some(
    (key) => key !== USER_STATE_STORAGE_KEYS.solved && key !== USER_STATE_STORAGE_KEYS.bookmarked
  );
  if (hasNonLegacyFlatKey) {
    return "legacy_flat_backup";
  }
  if (hasLegacyProgressArrays) {
    return "legacy_progress";
  }
  if (allowedKeys.length > 0) {
    return "legacy_flat_backup";
  }
  return "unknown";
};

/**
 * Converts a legacy flat localStorage backup dump (exported by older UserProfileHub)
 * into the canonical v1 workspace payload, copying strictly allowlisted safe keys.
 */
export const convertFlatBackupToWorkspace = (parsed) => {
  const safeFlat = {};
  for (const [key, value] of safeObjectEntries(parsed)) {
    if (!isSafeObjectKey(key) || !ALLOWED_FLAT_BACKUP_KEYS.has(key)) {
      continue;
    }
    safeFlat[key] = value;
  }

  const readJsonField = (key, fallback) => parseMaybeJson(safeFlat[key], fallback);
  const readRawField = (key, fallback = "") => (
    safeFlat[key] === null || safeFlat[key] === undefined ? fallback : safeFlat[key]
  );

  const data = {
    gate: {
      solvedQuestions: compactStringArray(readJsonField(USER_STATE_STORAGE_KEYS.solved, [])),
      solvedRemovals: toSafeRecord(readJsonField(USER_STATE_STORAGE_KEYS.solvedRemovals, {})),
      solvedTimestamps: toSafeRecord(readJsonField(USER_STATE_STORAGE_KEYS.solvedTimestamps, {})),
      bookmarkedQuestions: compactStringArray(readJsonField(USER_STATE_STORAGE_KEYS.bookmarked, [])),
      bookmarkRemovals: compactStringArray(readJsonField(USER_STATE_STORAGE_KEYS.bookmarkRemovals, [])),
      metadata: toSafeRecord(readJsonField(USER_STATE_STORAGE_KEYS.metadata, {})),
      progress: toSafeRecord(readJsonField(USER_STATE_STORAGE_KEYS.progress, {})),
    },
    aptitude: {
      solvedQuestions: compactStringArray(readJsonField(APTITUDE_USER_STATE_STORAGE_KEYS.solved, [])),
      solvedRemovals: toSafeRecord(readJsonField(APTITUDE_USER_STATE_STORAGE_KEYS.solvedRemovals, {})),
      solvedTimestamps: toSafeRecord(readJsonField(APTITUDE_USER_STATE_STORAGE_KEYS.solvedTimestamps, {})),
      bookmarkedQuestions: compactStringArray(readJsonField(APTITUDE_USER_STATE_STORAGE_KEYS.bookmarked, [])),
      bookmarkRemovals: compactStringArray(readJsonField(APTITUDE_USER_STATE_STORAGE_KEYS.bookmarkRemovals, [])),
      metadata: toSafeRecord(readJsonField(APTITUDE_USER_STATE_STORAGE_KEYS.metadata, {})),
      progress: toSafeRecord(readJsonField(APTITUDE_USER_STATE_STORAGE_KEYS.progress, {})),
    },
    sessions: {
      lastSession: sanitizeLastSession(readJsonField(LAST_SESSION_STORAGE_KEY, null)),
      mockAttempt: isPlainRecord(readJsonField(MOCK_ATTEMPT_STORAGE_KEY, null))
        ? toSafeRecord(readJsonField(MOCK_ATTEMPT_STORAGE_KEY, null))
        : null,
      scratchpadNotes: toSafeRecord(readJsonField(USER_NOTES_STORAGE_KEY, {})),
    },
    mockHistory: Array.isArray(readJsonField(MOCK_TEST_HISTORY_STORAGE_KEY, []))
      ? readJsonField(MOCK_TEST_HISTORY_STORAGE_KEY, [])
      : [],
    mockHistoryRemovals: compactStringArray(readJsonField(MOCK_TEST_HISTORY_REMOVALS_STORAGE_KEY, [])),
    preferences: {
      theme: readRawField(THEME_STORAGE_KEY, ""),
      aptitudeEnabled: readRawField(APTITUDE_ENABLED_STORAGE_KEY, ""),
      allGateGaEnabled: readRawField(ALL_GATE_GA_ENABLED_STORAGE_KEY, ""),
      ugcnetEnabled: readRawField(UGCNET_ENABLED_STORAGE_KEY, ""),
      ugcnetPaper1Enabled: readRawField(UGCNET_PAPER1_STORAGE_KEY, ""),
      dailyGoal: readJsonField(DAILY_GOAL_STORAGE_KEY, null),
      streakFreeze: toSafeRecord(readJsonField(STREAK_FREEZE_STORAGE_KEY, {})),
    },
  };

  if (hasAnyKey(safeFlat, Object.values(DA_STORAGE_KEYS))) {
    data.da = {
      solvedQuestions: compactStringArray(readJsonField(DA_STORAGE_KEYS.solved, [])),
      solvedRemovals: toSafeRecord(readJsonField(DA_STORAGE_KEYS.solvedRemovals, {})),
      solvedTimestamps: toSafeRecord(readJsonField(DA_STORAGE_KEYS.solvedTimestamps, {})),
      bookmarkedQuestions: compactStringArray(readJsonField(DA_STORAGE_KEYS.bookmarked, [])),
      bookmarkRemovals: compactStringArray(readJsonField(DA_STORAGE_KEYS.bookmarkRemovals, [])),
      progress: toSafeRecord(readJsonField(DA_STORAGE_KEYS.progress, {})),
    };
  }

  if (hasAnyKey(safeFlat, Object.values(ISRO_STORAGE_KEYS))) {
    data.isro = {
      solvedQuestions: compactStringArray(readJsonField(ISRO_STORAGE_KEYS.solved, [])),
      solvedRemovals: toSafeRecord(readJsonField(ISRO_STORAGE_KEYS.solvedRemovals, {})),
      solvedTimestamps: toSafeRecord(readJsonField(ISRO_STORAGE_KEYS.solvedTimestamps, {})),
      bookmarkedQuestions: compactStringArray(readJsonField(ISRO_STORAGE_KEYS.bookmarked, [])),
      bookmarkRemovals: compactStringArray(readJsonField(ISRO_STORAGE_KEYS.bookmarkRemovals, [])),
      progress: toSafeRecord(readJsonField(ISRO_STORAGE_KEYS.progress, {})),
    };
  }

  if (hasAnyKey(safeFlat, Object.values(UGCNET_STORAGE_KEYS))) {
    data.ugcnet = {
      solvedQuestions: compactStringArray(readJsonField(UGCNET_STORAGE_KEYS.solved, [])),
      solvedRemovals: toSafeRecord(readJsonField(UGCNET_STORAGE_KEYS.solvedRemovals, {})),
      solvedTimestamps: toSafeRecord(readJsonField(UGCNET_STORAGE_KEYS.solvedTimestamps, {})),
      bookmarkedQuestions: compactStringArray(readJsonField(UGCNET_STORAGE_KEYS.bookmarked, [])),
      bookmarkRemovals: compactStringArray(readJsonField(UGCNET_STORAGE_KEYS.bookmarkRemovals, [])),
      progress: toSafeRecord(readJsonField(UGCNET_STORAGE_KEYS.progress, {})),
    };
  }

  if (hasAnyKey(safeFlat, Object.values(TRACKER_STORAGE_KEYS))) {
    const cse = readJsonField(TRACKER_STORAGE_KEYS.cse, null);
    const da = readJsonField(TRACKER_STORAGE_KEYS.da, null);
    const prefs = readJsonField(TRACKER_STORAGE_KEYS.prefs, null);
    data.tracker = {
      cse: isPlainRecord(cse) ? toSafeRecord(cse) : null,
      da: isPlainRecord(da) ? toSafeRecord(da) : null,
      prefs: isPlainRecord(prefs) ? toSafeRecord(prefs) : null,
    };
  }

  if (hasAnyKey(safeFlat, [BRANCH_PREFERENCE_STORAGE_KEY, ACTIVE_BRANCH_STORAGE_KEY, BRANCH_ONBOARDING_KEY])) {
    const parsedSelected = readJsonField(BRANCH_PREFERENCE_STORAGE_KEY, []);
    const activeRaw = readRawField(ACTIVE_BRANCH_STORAGE_KEY, "");
    const onboardingRaw = readRawField(BRANCH_ONBOARDING_KEY, null);
    data.preferences.branchPreferences = {
      selectedBranches: compactStringArray(parsedSelected).slice(0, MAX_ALLOWED_BRANCHES),
      activeBranch: activeRaw ? String(activeRaw).trim() : "",
      hasCompletedOnboarding: onboardingRaw === null ? null : parseBooleanPreference(onboardingRaw),
    };
  }

  return {
    $schema: "https://gateqa.app/schemas/workspace-v1.json",
    version: WORKSPACE_SCHEMA_VERSION,
    timestamp: new Date().toISOString(),
    meta: {
      client: "GateQA Web Client",
      platform: "PWA Offline",
      migratedFrom: "flat-backup",
    },
    data,
  };
};

/**
 * Counts solved and bookmarked question IDs across any supported backup payload format.
 */
export const getWorkspaceSummaryCounts = (parsed) => {
  const format = detectWorkspaceFormat(parsed);

  if (format === "v1_workspace" || format === "legacy_flat_backup") {
    const normalized = format === "legacy_flat_backup"
      ? convertFlatBackupToWorkspace(parsed)
      : parsed;
    const data = isPlainRecord(normalized.data) ? normalized.data : {};
    const sections = [data.gate, data.aptitude, data.da, data.isro, data.ugcnet].filter(isPlainRecord);
    const solved = new Set();
    const bookmarked = new Set();

    sections.forEach((section) => {
      compactStringArray(section.solvedQuestions).forEach((id) => solved.add(id));
      compactStringArray(section.bookmarkedQuestions).forEach((id) => bookmarked.add(id));
    });

    return { solved: solved.size, bookmarked: bookmarked.size };
  }

  if (format === "legacy_entities") {
    const records = Array.isArray(parsed.entities?.userState?.records)
      ? parsed.entities.userState.records
      : [];
    return {
      solved: records.filter((record) => record?.isSolved).length,
      bookmarked: records.filter((record) => record?.isBookmarked).length,
    };
  }

  if (format === "legacy_progress") {
    return {
      solved: compactStringArray(parsed.solvedQuestions || parsed.gate_qa_solved_questions).length,
      bookmarked: compactStringArray(parsed.bookmarkedQuestions || parsed.gate_qa_bookmarked_questions).length,
    };
  }

  return { solved: 0, bookmarked: 0 };
};

const normalizeWorkspacePayload = (payload) => {
  if (typeof payload === "string" && payload.length > MAX_WORKSPACE_FILE_BYTES) {
    throw createCodedError("Workspace file is too large.", "file_too_large");
  }
  const parsed = typeof payload === "string" ? JSON.parse(payload) : payload;
  if (!isPlainRecord(parsed)) {
    throw createCodedError("Workspace file is not a JSON object.", "invalid_workspace");
  }

  const format = detectWorkspaceFormat(parsed);
  if (format === "v1_workspace") {
    return parsed;
  }
  if (format === "legacy_flat_backup") {
    return convertFlatBackupToWorkspace(parsed);
  }
  if (format === "legacy_entities") {
    throw createCodedError("This older backup format is not supported by this importer.", "unsupported_format");
  }
  throw createCodedError("Workspace file is missing its data section.", "invalid_workspace");
};

const writeWorkspaceJson = (storage, key, value) => (
  value === null || value === undefined
    ? { ok: true }
    : writeItemWithQuotaRecovery(storage, key, JSON.stringify(value))
);

const buildTrackState = (section, now) => {
  const solved = compactStringArray(section.solvedQuestions);
  const removals = toSafeRecord(section.solvedRemovals);
  const timestamps = toSafeRecord(section.solvedTimestamps);
  solved.forEach((id) => {
    delete removals[id];
    if (!timestamps[id]) {
      timestamps[id] = now;
    }
  });
  return {
    solved,
    removals,
    timestamps,
    bookmarked: compactStringArray(section.bookmarkedQuestions),
    bookmarkRemovals: compactStringArray(section.bookmarkRemovals),
    metadata: isPlainRecord(section.metadata) ? toSafeRecord(section.metadata) : null,
    progress: isPlainRecord(section.progress) ? toSafeRecord(section.progress) : {},
  };
};

export const importWorkspaceSnapshot = (payload, storage = getDefaultStorage()) => {
  if (!storage) {
    return { ok: false, reason: "storage_unavailable" };
  }

  let workspace;
  try {
    workspace = normalizeWorkspacePayload(payload);
  } catch (error) {
    return {
      ok: false,
      reason: error?.code || "invalid_workspace",
      error,
    };
  }

  const data = workspace.data;
  const gateSection = isPlainRecord(data.gate) ? data.gate : {};
  const aptitudeSection = isPlainRecord(data.aptitude) ? data.aptitude : {};
  const daSection = isPlainRecord(data.da) ? data.da : null;
  const isroSection = isPlainRecord(data.isro) ? data.isro : null;
  const ugcnetSection = isPlainRecord(data.ugcnet) ? data.ugcnet : null;
  const trackerSection = isPlainRecord(data.tracker) ? data.tracker : null;
  const sessions = isPlainRecord(data.sessions) ? data.sessions : {};
  const preferences = isPlainRecord(data.preferences) ? data.preferences : {};
  const branchPreferences = isPlainRecord(preferences.branchPreferences)
    ? preferences.branchPreferences
    : null;

  const mockHistoryRemovals = compactStringArray(data.mockHistoryRemovals);
  const mockHistoryRemovalSet = new Set(mockHistoryRemovals);
  const mockHistory = Array.isArray(data.mockHistory)
    ? data.mockHistory
        .filter(isPlainRecord)
        .map((entry) => toSafeRecord(entry))
        .filter((entry) => {
          const entryId = String(entry.id || entry.testId || entry.submittedAt || "").trim();
          return !entryId || !mockHistoryRemovalSet.has(entryId);
        })
    : [];
  const safeMockAttempt = isPlainRecord(sessions.mockAttempt)
    ? toSafeRecord(sessions.mockAttempt)
    : null;
  const safeDailyGoal = isPlainRecord(preferences.dailyGoal)
    ? toSafeRecord(preferences.dailyGoal)
    : preferences.dailyGoal;

  const now = Date.now();
  const gateState = buildTrackState(gateSection, now);
  const aptState = buildTrackState(aptitudeSection, now);
  const daState = daSection ? buildTrackState(daSection, now) : null;
  const isroState = isroSection ? buildTrackState(isroSection, now) : null;
  const ugcnetState = ugcnetSection ? buildTrackState(ugcnetSection, now) : null;

  // Write small critical ID/tombstone/timestamp keys first, large blobs last.
  const criticalWrites = [
    writeWorkspaceJson(storage, USER_STATE_STORAGE_KEYS.solved, gateState.solved),
    writeWorkspaceJson(storage, USER_STATE_STORAGE_KEYS.solvedRemovals, gateState.removals),
    writeWorkspaceJson(storage, USER_STATE_STORAGE_KEYS.solvedTimestamps, gateState.timestamps),
    writeWorkspaceJson(storage, USER_STATE_STORAGE_KEYS.bookmarked, gateState.bookmarked),
    writeWorkspaceJson(storage, USER_STATE_STORAGE_KEYS.bookmarkRemovals, gateState.bookmarkRemovals),
    writeWorkspaceJson(storage, USER_STATE_STORAGE_KEYS.metadata, toSafeRecord(gateSection.metadata)),
    writeWorkspaceJson(storage, APTITUDE_USER_STATE_STORAGE_KEYS.solved, aptState.solved),
    writeWorkspaceJson(storage, APTITUDE_USER_STATE_STORAGE_KEYS.solvedRemovals, aptState.removals),
    writeWorkspaceJson(storage, APTITUDE_USER_STATE_STORAGE_KEYS.solvedTimestamps, aptState.timestamps),
    writeWorkspaceJson(storage, APTITUDE_USER_STATE_STORAGE_KEYS.bookmarked, aptState.bookmarked),
    writeWorkspaceJson(storage, APTITUDE_USER_STATE_STORAGE_KEYS.bookmarkRemovals, aptState.bookmarkRemovals),
    writeWorkspaceJson(storage, APTITUDE_USER_STATE_STORAGE_KEYS.metadata, toSafeRecord(aptitudeSection.metadata)),
    writeWorkspaceJson(storage, MOCK_TEST_HISTORY_REMOVALS_STORAGE_KEY, mockHistoryRemovals),
  ];

  if (daState) {
    criticalWrites.push(
      writeWorkspaceJson(storage, DA_STORAGE_KEYS.solved, daState.solved),
      writeWorkspaceJson(storage, DA_STORAGE_KEYS.solvedRemovals, daState.removals),
      writeWorkspaceJson(storage, DA_STORAGE_KEYS.solvedTimestamps, daState.timestamps),
      writeWorkspaceJson(storage, DA_STORAGE_KEYS.bookmarked, daState.bookmarked),
      writeWorkspaceJson(storage, DA_STORAGE_KEYS.bookmarkRemovals, daState.bookmarkRemovals)
    );
  }

  if (isroState) {
    criticalWrites.push(
      writeWorkspaceJson(storage, ISRO_STORAGE_KEYS.solved, isroState.solved),
      writeWorkspaceJson(storage, ISRO_STORAGE_KEYS.solvedRemovals, isroState.removals),
      writeWorkspaceJson(storage, ISRO_STORAGE_KEYS.solvedTimestamps, isroState.timestamps),
      writeWorkspaceJson(storage, ISRO_STORAGE_KEYS.bookmarked, isroState.bookmarked),
      writeWorkspaceJson(storage, ISRO_STORAGE_KEYS.bookmarkRemovals, isroState.bookmarkRemovals)
    );
  }

  if (ugcnetState) {
    criticalWrites.push(
      writeWorkspaceJson(storage, UGCNET_STORAGE_KEYS.solved, ugcnetState.solved),
      writeWorkspaceJson(storage, UGCNET_STORAGE_KEYS.solvedRemovals, ugcnetState.removals),
      writeWorkspaceJson(storage, UGCNET_STORAGE_KEYS.solvedTimestamps, ugcnetState.timestamps),
      writeWorkspaceJson(storage, UGCNET_STORAGE_KEYS.bookmarked, ugcnetState.bookmarked),
      writeWorkspaceJson(storage, UGCNET_STORAGE_KEYS.bookmarkRemovals, ugcnetState.bookmarkRemovals)
    );
  }

  const secondaryWrites = [
    writeWorkspaceJson(storage, USER_NOTES_STORAGE_KEY, toSafeRecord(sessions.scratchpadNotes)),
    writeWorkspaceJson(storage, LAST_SESSION_STORAGE_KEY, sanitizeLastSession(sessions.lastSession)),
    writeWorkspaceJson(storage, STREAK_FREEZE_STORAGE_KEY, toSafeRecord(preferences.streakFreeze)),
    writeWorkspaceJson(storage, MOCK_TEST_HISTORY_STORAGE_KEY, mockHistory),
    writeWorkspaceJson(storage, MOCK_ATTEMPT_STORAGE_KEY, safeMockAttempt),
    writeWorkspaceJson(storage, USER_STATE_STORAGE_KEYS.progress, gateState.progress),
    writeWorkspaceJson(storage, APTITUDE_USER_STATE_STORAGE_KEYS.progress, aptState.progress),
  ];

  if (daState) {
    secondaryWrites.push(writeWorkspaceJson(storage, DA_STORAGE_KEYS.progress, daState.progress));
  }
  if (isroState) {
    secondaryWrites.push(writeWorkspaceJson(storage, ISRO_STORAGE_KEYS.progress, isroState.progress));
  }
  if (ugcnetState) {
    secondaryWrites.push(writeWorkspaceJson(storage, UGCNET_STORAGE_KEYS.progress, ugcnetState.progress));
  }

  let trackerImported = false;
  if (trackerSection) {
    if (isPlainRecord(trackerSection.cse)) {
      secondaryWrites.push(writeWorkspaceJson(storage, TRACKER_STORAGE_KEYS.cse, toSafeRecord(trackerSection.cse)));
      trackerImported = true;
    }
    if (isPlainRecord(trackerSection.da)) {
      secondaryWrites.push(writeWorkspaceJson(storage, TRACKER_STORAGE_KEYS.da, toSafeRecord(trackerSection.da)));
      trackerImported = true;
    }
    if (isPlainRecord(trackerSection.prefs)) {
      secondaryWrites.push(writeWorkspaceJson(storage, TRACKER_STORAGE_KEYS.prefs, toSafeRecord(trackerSection.prefs)));
      trackerImported = true;
    }
  }

  let branchPrefsUpdated = false;
  if (branchPreferences) {
    const selectedBranches = compactStringArray(branchPreferences.selectedBranches).slice(0, MAX_ALLOWED_BRANCHES);
    if (selectedBranches.length > 0) {
      secondaryWrites.push(writeWorkspaceJson(storage, BRANCH_PREFERENCE_STORAGE_KEY, selectedBranches));
      branchPrefsUpdated = true;
    }
    if (typeof branchPreferences.activeBranch === "string" && branchPreferences.activeBranch.trim()) {
      secondaryWrites.push(writeRaw(storage, ACTIVE_BRANCH_STORAGE_KEY, branchPreferences.activeBranch.trim()));
      branchPrefsUpdated = true;
    }
    if (
      branchPreferences.hasCompletedOnboarding !== null
      && branchPreferences.hasCompletedOnboarding !== undefined
      && branchPreferences.hasCompletedOnboarding !== ""
    ) {
      secondaryWrites.push(
        writeRaw(storage, BRANCH_ONBOARDING_KEY, String(parseBooleanPreference(branchPreferences.hasCompletedOnboarding)))
      );
      branchPrefsUpdated = true;
    }
  }

  const preferenceEvents = [];
  if (preferences.theme === "light" || preferences.theme === "dark") {
    secondaryWrites.push(writeRaw(storage, THEME_STORAGE_KEY, preferences.theme));
  }
  if (safeDailyGoal !== null && safeDailyGoal !== undefined) {
    secondaryWrites.push(writePreferenceRaw(storage, DAILY_GOAL_STORAGE_KEY, safeDailyGoal));
  }
  if (preferences.aptitudeEnabled !== null && preferences.aptitudeEnabled !== undefined) {
    const enabled = parseBooleanPreference(preferences.aptitudeEnabled);
    secondaryWrites.push(writeRaw(storage, APTITUDE_ENABLED_STORAGE_KEY, String(enabled)));
    preferenceEvents.push([APTITUDE_ENABLED_CHANGE_EVENT, { enabled }]);
  }
  if (
    preferences.ugcnetEnabled !== null
    && preferences.ugcnetEnabled !== undefined
    && preferences.ugcnetEnabled !== ""
  ) {
    const enabled = parseBooleanPreference(preferences.ugcnetEnabled);
    secondaryWrites.push(writeRaw(storage, UGCNET_ENABLED_STORAGE_KEY, String(enabled)));
    preferenceEvents.push(["gateqa:ugcnet-enabled-change", { enabled }]);
  }
  if (
    preferences.ugcnetPaper1Enabled !== null
    && preferences.ugcnetPaper1Enabled !== undefined
    && preferences.ugcnetPaper1Enabled !== ""
  ) {
    const enabled = parseBooleanPreference(preferences.ugcnetPaper1Enabled);
    secondaryWrites.push(writeRaw(storage, UGCNET_PAPER1_STORAGE_KEY, String(enabled)));
    preferenceEvents.push(["gateqa:ugcnet-paper1-change", { enabled }]);
  }
  if (
    preferences.allGateGaEnabled !== null
    && preferences.allGateGaEnabled !== undefined
    && preferences.allGateGaEnabled !== ""
  ) {
    const enabled = parseBooleanPreference(preferences.allGateGaEnabled);
    secondaryWrites.push(writeRaw(storage, ALL_GATE_GA_ENABLED_STORAGE_KEY, String(enabled)));
    preferenceEvents.push([ALL_GATE_GA_ENABLED_CHANGE_EVENT, { enabled }]);
  }

  const failedWrite = [...criticalWrites, ...secondaryWrites].find((result) => !result.ok);
  if (failedWrite) {
    return { ok: false, reason: failedWrite.reason || "write_failed", error: failedWrite.error };
  }

  if (typeof window !== "undefined" && window.sessionStorage && safeMockAttempt) {
    try {
      window.sessionStorage.setItem(MOCK_ATTEMPT_STORAGE_KEY, JSON.stringify(safeMockAttempt));
    } catch {}
  }

  markWorkspaceSyncDirty(storage, { progress: true, tracker: trackerImported });

  if (typeof window !== "undefined") {
    preferenceEvents.forEach(([eventName, detail]) => {
      window.dispatchEvent(new CustomEvent(eventName, { detail }));
    });
    if (branchPrefsUpdated) {
      window.dispatchEvent(new CustomEvent(BRANCH_PREFERENCE_EVENT));
    }
    window.dispatchEvent(new CustomEvent(WORKSPACE_IMPORTED_EVENT, {
      detail: { importedAt: new Date().toISOString() },
    }));
  }

  const summary = {
    gateSolved: gateState.solved.length,
    gateBookmarked: gateState.bookmarked.length,
    aptitudeSolved: aptState.solved.length,
    aptitudeBookmarked: aptState.bookmarked.length,
    mockHistory: mockHistory.length,
  };
  if (daState && (daState.solved.length > 0 || daState.bookmarked.length > 0)) {
    summary.daSolved = daState.solved.length;
    summary.daBookmarked = daState.bookmarked.length;
  }
  if (isroState && (isroState.solved.length > 0 || isroState.bookmarked.length > 0)) {
    summary.isroSolved = isroState.solved.length;
    summary.isroBookmarked = isroState.bookmarked.length;
  }
  if (ugcnetState && (ugcnetState.solved.length > 0 || ugcnetState.bookmarked.length > 0)) {
    summary.ugcnetSolved = ugcnetState.solved.length;
    summary.ugcnetBookmarked = ugcnetState.bookmarked.length;
  }

  return {
    ok: true,
    summary,
  };
};

const downloadTextFile = (text, filename, documentRef = typeof document !== "undefined" ? document : null) => {
  if (!documentRef) {
    return;
  }
  const blob = new Blob([text], { type: WORKSPACE_MIME_TYPE });
  const url = URL.createObjectURL(blob);
  const anchor = documentRef.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  documentRef.body.appendChild(anchor);
  anchor.click();
  documentRef.body.removeChild(anchor);
  URL.revokeObjectURL(url);
};

const csvEscape = (value) => {
  const str = String(value ?? "").replace(/"/g, '""');
  return str.includes(",") || str.includes("\n") || str.includes('"') ? `"${str}"` : str;
};

const buildProgressCsvRows = ({ source, progress = {} }) => (
  safeObjectEntries(progress).flatMap(([key, entry]) => {
    if (!isPlainRecord(entry)) return [];
    const durationSec = entry.totalDurationMs ? Math.round(entry.totalDurationMs / 1000) : 0;
    return [[
      source,
      key,
      entry.status || "attempted",
      entry.attempts || 1,
      entry.correctAttempts ?? (entry.status === "correct" ? 1 : 0),
      entry.incorrectAttempts ?? (entry.status === "incorrect" ? 1 : 0),
      entry.lastSubmittedAt || "",
      durationSec,
      "",
      "",
      "",
    ]];
  })
);

const buildMockQuestionCsvRows = (mockHistory = []) => (
  (Array.isArray(mockHistory) ? mockHistory : []).flatMap((attempt) => {
    if (!attempt || typeof attempt !== "object") return [];
    const mockTitle = [
      attempt.kindTitle || "Mock Test",
      attempt.selectedPaperLabel || "",
    ].filter(Boolean).join(" - ");
    const groups = [
      ["correct", attempt.correctQuestions || []],
      ["incorrect", attempt.incorrectQuestions || []],
      ["unanswered", attempt.unansweredQuestions || []],
      ["bonus", attempt.bonusQuestions || []],
    ];

    return groups.flatMap(([status, questions]) => (
      (Array.isArray(questions) ? questions : []).flatMap((question) => {
        if (!question || typeof question !== "object") return [];
        const questionUid = String(question.questionUid || "").trim();
        if (!questionUid) return [];
        return [[
          "Mock Test",
          questionUid,
          status,
          1,
          status === "correct" || status === "bonus" ? 1 : 0,
          status === "incorrect" ? 1 : 0,
          attempt.submittedAt || "",
          Number.isFinite(Number(question.timeSpentSeconds)) ? Math.round(Number(question.timeSpentSeconds)) : 0,
          attempt.id || "",
          mockTitle,
          question.scoreDelta ?? "",
        ]];
      })
    ));
  })
);

export const saveWorkspaceFile = async ({
  storage = getDefaultStorage(),
  win = typeof window !== "undefined" ? window : null,
  suggestedName = `gateqa-backup-${todayStamp()}${WORKSPACE_FILE_EXTENSION}`,
} = {}) => {
  const snapshot = buildWorkspaceSnapshot(storage);
  const text = JSON.stringify(snapshot, null, 2);

  try {
    storage?.setItem?.("gateqa_last_backup_time", String(Date.now()));
  } catch (e) {}

  if (win && typeof win.showSaveFilePicker === "function") {
    const handle = await win.showSaveFilePicker({
      suggestedName,
      types: [{
        description: "GateQA Progress Backup",
        accept: { [WORKSPACE_MIME_TYPE]: [WORKSPACE_FILE_EXTENSION] },
      }],
    });
    const writable = await handle.createWritable();
    await writable.write(text);
    await writable.close();
    return { ok: true, method: "native", handle, snapshot };
  }

  downloadTextFile(text, suggestedName, win?.document);
  return { ok: true, method: "download", snapshot };
};

export const saveWorkspaceCsv = ({
  storage = getDefaultStorage(),
  win = typeof window !== "undefined" ? window : null,
  suggestedName = `gateqa-progress-${todayStamp()}.csv`,
} = {}) => {
  const gateProgress = readStorageJson(USER_STATE_STORAGE_KEYS.progress, {}, storage);
  const aptitudeProgress = readStorageJson(APTITUDE_USER_STATE_STORAGE_KEYS.progress, {}, storage);
  const ugcnetProgress = readStorageJson(UGCNET_STORAGE_KEYS.progress, {}, storage);
  const mockHistory = readStorageJson(MOCK_TEST_HISTORY_STORAGE_KEY, [], storage);
  const rows = [
    [
      "Source",
      "Question ID",
      "Status",
      "Attempts",
      "Correct Attempts",
      "Incorrect Attempts",
      "Last Submitted",
      "Time Spent (seconds)",
      "Mock ID",
      "Mock Title",
      "Score Delta",
    ],
    ...buildProgressCsvRows({ source: "GATE Practice", progress: gateProgress }),
    ...buildProgressCsvRows({ source: "Aptitude Practice", progress: aptitudeProgress }),
    ...buildProgressCsvRows({ source: "UGC NET Practice", progress: ugcnetProgress }),
    ...buildMockQuestionCsvRows(mockHistory),
  ];

  const csvContent = rows
    .map(row => row.map(csvEscape).join(","))
    .join("\n");

  if (win?.document) {
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = win.document.createElement("a");
    anchor.href = url;
    anchor.download = suggestedName;
    win.document.body.appendChild(anchor);
    anchor.click();
    win.document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }

  try {
    storage?.setItem?.("gateqa_last_backup_time", String(Date.now()));
  } catch (e) {}

  return { ok: true, rowCount: rows.length - 1, csvContent };
};

export const readWorkspaceFile = async (file) => {
  if (!file || typeof file.text !== "function") {
    throw createCodedError("No backup file selected.", "invalid_workspace");
  }
  const declaredSize = Number(file.size);
  if (Number.isFinite(declaredSize) && declaredSize > MAX_WORKSPACE_FILE_BYTES) {
    throw createCodedError("Workspace file is too large.", "file_too_large");
  }
  const text = await file.text();
  if (typeof text !== "string" || text.length > MAX_WORKSPACE_FILE_BYTES) {
    throw createCodedError("Workspace file is too large.", "file_too_large");
  }
  return normalizeWorkspacePayload(text);
};

export const openWorkspaceFile = async ({
  storage = getDefaultStorage(),
  win = typeof window !== "undefined" ? window : null,
} = {}) => {
  if (!win || typeof win.showOpenFilePicker !== "function") {
    return { ok: false, reason: "native_picker_unavailable" };
  }

  const [handle] = await win.showOpenFilePicker({
    multiple: false,
    types: [{
      description: "GateQA Progress Backup",
      accept: { [WORKSPACE_MIME_TYPE]: [WORKSPACE_FILE_EXTENSION] },
    }],
  });
  const file = await handle.getFile();
  const workspace = await readWorkspaceFile(file);
  return importWorkspaceSnapshot(workspace, storage);
};
