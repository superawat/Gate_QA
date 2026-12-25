import {
  APTITUDE_USER_STATE_STORAGE_KEYS,
  USER_STATE_STORAGE_KEYS,
  readStorageJson,
  writeStorageJson,
} from "./localStorageState";
import { APTITUDE_ENABLED_CHANGE_EVENT, APTITUDE_ENABLED_STORAGE_KEY } from "./aptitudePreference";
import {
  ALL_GATE_GA_ENABLED_CHANGE_EVENT,
  ALL_GATE_GA_ENABLED_STORAGE_KEY,
} from "./allGateGaPreference";
import { LAST_SESSION_STORAGE_KEY, sanitizeLastSession } from "./lastSession";
import { MOCK_TEST_HISTORY_REMOVALS_STORAGE_KEY, MOCK_TEST_HISTORY_STORAGE_KEY } from "./mockTestHistory";
import { isPlainRecord, safeObjectEntries, toSafeRecord } from "./safeObjectKeys";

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
  try {
    if (value === null || value === undefined || value === "") {
      storage?.removeItem?.(key);
    } else {
      storage?.setItem?.(key, String(value));
    }
    return { ok: true };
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

export const buildWorkspaceSnapshot = (storage = getDefaultStorage()) => ({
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
      solvedRemovals: readStorageJson("gate_qa_solved_removals", {}, storage),
      solvedTimestamps: readStorageJson("gate_qa_solved_timestamps", {}, storage),
      bookmarkedQuestions: compactStringArray(readStorageJson(USER_STATE_STORAGE_KEYS.bookmarked, [], storage)),
      bookmarkRemovals: compactStringArray(readStorageJson("gate_qa_bookmark_removals", [], storage)),
      metadata: readStorageJson(USER_STATE_STORAGE_KEYS.metadata, {}, storage),
      progress: readStorageJson(USER_STATE_STORAGE_KEYS.progress, {}, storage),
    },
    aptitude: {
      solvedQuestions: compactStringArray(readStorageJson(APTITUDE_USER_STATE_STORAGE_KEYS.solved, [], storage)),
      solvedRemovals: readStorageJson("gateqa-apt-solved-removals", {}, storage),
      solvedTimestamps: readStorageJson("gateqa-apt-solved-timestamps", {}, storage),
      bookmarkedQuestions: compactStringArray(readStorageJson(APTITUDE_USER_STATE_STORAGE_KEYS.bookmarked, [], storage)),
      bookmarkRemovals: compactStringArray(readStorageJson("gateqa-apt-bookmark-removals", [], storage)),
      metadata: readStorageJson(APTITUDE_USER_STATE_STORAGE_KEYS.metadata, {}, storage),
      progress: readStorageJson(APTITUDE_USER_STATE_STORAGE_KEYS.progress, {}, storage),
    },
    ugcnet: {
      solvedQuestions: compactStringArray(readStorageJson("gate_qa_ugcnet_solved_questions", [], storage)),
      solvedRemovals: readStorageJson("gate_qa_ugcnet_solved_removals", {}, storage),
      solvedTimestamps: readStorageJson("gate_qa_ugcnet_solved_timestamps", {}, storage),
      bookmarkedQuestions: compactStringArray(readStorageJson("gate_qa_ugcnet_bookmarked_questions", [], storage)),
      bookmarkRemovals: compactStringArray(readStorageJson("gate_qa_ugcnet_bookmark_removals", [], storage)),
      progress: readStorageJson("gateqa_ugcnet_progress_v1", {}, storage),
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
      ugcnetEnabled: readRaw(storage, "gateqa_include_ugcnet", ""),
      ugcnetPaper1Enabled: readRaw(storage, "gateqa_include_ugcnet_paper1", ""),
      dailyGoal: parseMaybeJson(readRaw(storage, DAILY_GOAL_STORAGE_KEY, null), null),
      streakFreeze: readStorageJson(STREAK_FREEZE_STORAGE_KEY, {}, storage),
    },
  },
});

const normalizeWorkspacePayload = (payload) => {
  if (typeof payload === "string" && payload.length > MAX_WORKSPACE_FILE_BYTES) {
    throw new Error("Workspace file is too large.");
  }
  const parsed = typeof payload === "string" ? JSON.parse(payload) : payload;
  if (!isPlainRecord(parsed)) {
    throw new Error("Workspace file is not a JSON object.");
  }
  if (!isPlainRecord(parsed.data)) {
    throw new Error("Workspace file is missing its data section.");
  }
  return parsed;
};

const writeWorkspaceJson = (storage, key, value) => (
  value === null || value === undefined
    ? { ok: true }
    : writeStorageJson(key, value, storage)
);

export const importWorkspaceSnapshot = (payload, storage = getDefaultStorage()) => {
  if (!storage) {
    return { ok: false, reason: "storage_unavailable" };
  }

  let workspace;
  try {
    workspace = normalizeWorkspacePayload(payload);
  } catch (error) {
    return { ok: false, reason: "invalid_workspace", error };
  }

  const data = workspace.data;
  const gate = isPlainRecord(data.gate) ? data.gate : {};
  const aptitude = isPlainRecord(data.aptitude) ? data.aptitude : {};
  const ugcnet = isPlainRecord(data.ugcnet) ? data.ugcnet : null;
  const sessions = isPlainRecord(data.sessions) ? data.sessions : {};
  const preferences = isPlainRecord(data.preferences) ? data.preferences : {};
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
  const gateSolved = compactStringArray(gate.solvedQuestions);
  const gateRemovals = toSafeRecord(gate.solvedRemovals);
  const gateTimestamps = toSafeRecord(gate.solvedTimestamps);
  gateSolved.forEach((id) => {
    delete gateRemovals[id];
    if (!gateTimestamps[id]) gateTimestamps[id] = now;
  });

  const aptSolved = compactStringArray(aptitude.solvedQuestions);
  const aptRemovals = toSafeRecord(aptitude.solvedRemovals);
  const aptTimestamps = toSafeRecord(aptitude.solvedTimestamps);
  aptSolved.forEach((id) => {
    delete aptRemovals[id];
    if (!aptTimestamps[id]) aptTimestamps[id] = now;
  });

  const writes = [
    writeStorageJson(USER_STATE_STORAGE_KEYS.solved, gateSolved, storage),
    writeWorkspaceJson(storage, "gate_qa_solved_removals", gateRemovals),
    writeWorkspaceJson(storage, "gate_qa_solved_timestamps", gateTimestamps),
    writeStorageJson(USER_STATE_STORAGE_KEYS.bookmarked, compactStringArray(gate.bookmarkedQuestions), storage),
    writeWorkspaceJson(storage, "gate_qa_bookmark_removals", compactStringArray(gate.bookmarkRemovals)),
    writeWorkspaceJson(storage, USER_STATE_STORAGE_KEYS.metadata, toSafeRecord(gate.metadata)),
    writeWorkspaceJson(storage, USER_STATE_STORAGE_KEYS.progress, toSafeRecord(gate.progress)),
    writeStorageJson(APTITUDE_USER_STATE_STORAGE_KEYS.solved, aptSolved, storage),
    writeWorkspaceJson(storage, "gateqa-apt-solved-removals", aptRemovals),
    writeWorkspaceJson(storage, "gateqa-apt-solved-timestamps", aptTimestamps),
    writeStorageJson(APTITUDE_USER_STATE_STORAGE_KEYS.bookmarked, compactStringArray(aptitude.bookmarkedQuestions), storage),
    writeWorkspaceJson(storage, "gateqa-apt-bookmark-removals", compactStringArray(aptitude.bookmarkRemovals)),
    writeWorkspaceJson(storage, APTITUDE_USER_STATE_STORAGE_KEYS.metadata, toSafeRecord(aptitude.metadata)),
    writeWorkspaceJson(storage, APTITUDE_USER_STATE_STORAGE_KEYS.progress, toSafeRecord(aptitude.progress)),
    writeWorkspaceJson(storage, USER_NOTES_STORAGE_KEY, toSafeRecord(sessions.scratchpadNotes)),
    writeWorkspaceJson(storage, MOCK_TEST_HISTORY_STORAGE_KEY, mockHistory),
    writeWorkspaceJson(storage, MOCK_TEST_HISTORY_REMOVALS_STORAGE_KEY, mockHistoryRemovals),
    writeWorkspaceJson(storage, LAST_SESSION_STORAGE_KEY, sanitizeLastSession(sessions.lastSession)),
    writeWorkspaceJson(storage, MOCK_ATTEMPT_STORAGE_KEY, safeMockAttempt),
    writeWorkspaceJson(storage, STREAK_FREEZE_STORAGE_KEY, toSafeRecord(preferences.streakFreeze)),
  ];

  if (ugcnet) {
    const ugcnetSolved = compactStringArray(ugcnet.solvedQuestions);
    const ugcnetRemovals = toSafeRecord(ugcnet.solvedRemovals);
    const ugcnetTimestamps = toSafeRecord(ugcnet.solvedTimestamps);
    ugcnetSolved.forEach((id) => {
      delete ugcnetRemovals[id];
      if (!ugcnetTimestamps[id]) ugcnetTimestamps[id] = now;
    });
    writes.push(
      writeWorkspaceJson(storage, "gate_qa_ugcnet_solved_questions", ugcnetSolved),
      writeWorkspaceJson(storage, "gate_qa_ugcnet_solved_removals", ugcnetRemovals),
      writeWorkspaceJson(storage, "gate_qa_ugcnet_solved_timestamps", ugcnetTimestamps),
      writeWorkspaceJson(storage, "gate_qa_ugcnet_bookmarked_questions", compactStringArray(ugcnet.bookmarkedQuestions)),
      writeWorkspaceJson(storage, "gate_qa_ugcnet_bookmark_removals", compactStringArray(ugcnet.bookmarkRemovals)),
      writeWorkspaceJson(storage, "gateqa_ugcnet_progress_v1", toSafeRecord(ugcnet.progress))
    );
  }

  if (typeof window !== "undefined" && window.sessionStorage && safeMockAttempt) {
    try {
      window.sessionStorage.setItem(MOCK_ATTEMPT_STORAGE_KEY, JSON.stringify(safeMockAttempt));
    } catch {}
  }

  if (preferences.theme === "light" || preferences.theme === "dark") {
    writes.push(writeRaw(storage, THEME_STORAGE_KEY, preferences.theme));
  }
  if (safeDailyGoal !== null && safeDailyGoal !== undefined) {
    writes.push(writePreferenceRaw(storage, DAILY_GOAL_STORAGE_KEY, safeDailyGoal));
  }
  if (preferences.aptitudeEnabled !== null && preferences.aptitudeEnabled !== undefined) {
    const enabled = preferences.aptitudeEnabled === true
      || preferences.aptitudeEnabled === "true"
      || preferences.aptitudeEnabled === "1";
    writes.push(writeRaw(storage, APTITUDE_ENABLED_STORAGE_KEY, String(enabled)));
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(APTITUDE_ENABLED_CHANGE_EVENT, {
        detail: { enabled },
      }));
    }
  }
  if (
    preferences.ugcnetEnabled !== null
    && preferences.ugcnetEnabled !== undefined
    && preferences.ugcnetEnabled !== ""
  ) {
    const enabled = preferences.ugcnetEnabled === true
      || preferences.ugcnetEnabled === "true"
      || preferences.ugcnetEnabled === "1";
    writes.push(writeRaw(storage, "gateqa_include_ugcnet", String(enabled)));
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("gateqa:ugcnet-enabled-change", {
        detail: { enabled },
      }));
    }
  }
  if (
    preferences.ugcnetPaper1Enabled !== null
    && preferences.ugcnetPaper1Enabled !== undefined
    && preferences.ugcnetPaper1Enabled !== ""
  ) {
    const enabled = preferences.ugcnetPaper1Enabled === true
      || preferences.ugcnetPaper1Enabled === "true"
      || preferences.ugcnetPaper1Enabled === "1";
    writes.push(writeRaw(storage, "gateqa_include_ugcnet_paper1", String(enabled)));
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("gateqa:ugcnet-paper1-change", {
        detail: { enabled },
      }));
    }
  }
  if (
    preferences.allGateGaEnabled !== null
    && preferences.allGateGaEnabled !== undefined
    && preferences.allGateGaEnabled !== ""
  ) {
    const enabled = preferences.allGateGaEnabled === true
      || preferences.allGateGaEnabled === "true"
      || preferences.allGateGaEnabled === "1";
    writes.push(writeRaw(storage, ALL_GATE_GA_ENABLED_STORAGE_KEY, String(enabled)));
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(ALL_GATE_GA_ENABLED_CHANGE_EVENT, {
        detail: { enabled },
      }));
    }
  }

  const failedWrite = writes.find((result) => !result.ok);
  if (failedWrite) {
    return { ok: false, reason: failedWrite.reason || "write_failed", error: failedWrite.error };
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(WORKSPACE_IMPORTED_EVENT, {
      detail: { importedAt: new Date().toISOString() },
    }));
  }

  return {
    ok: true,
    summary: {
      gateSolved: compactStringArray(gate.solvedQuestions).length,
      gateBookmarked: compactStringArray(gate.bookmarkedQuestions).length,
      aptitudeSolved: compactStringArray(aptitude.solvedQuestions).length,
      aptitudeBookmarked: compactStringArray(aptitude.bookmarkedQuestions).length,
      mockHistory: Array.isArray(mockHistory) ? mockHistory.length : 0,
    },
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
  const ugcnetProgress = readStorageJson("gateqa_ugcnet_progress_v1", {}, storage);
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
    throw new Error("No backup file selected.");
  }
  const declaredSize = Number(file.size);
  if (Number.isFinite(declaredSize) && declaredSize > MAX_WORKSPACE_FILE_BYTES) {
    throw new Error("Workspace file is too large.");
  }
  const text = await file.text();
  if (typeof text !== "string" || text.length > MAX_WORKSPACE_FILE_BYTES) {
    throw new Error("Workspace file is too large.");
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
