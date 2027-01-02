/**
 * cloudSyncManager.js
 * -------------------
 * The Heart of GateQA Data Safety (Union-Merge Engine).
 *
 * Guarantees:
 *  1. Zero Data Loss: Local data is NEVER deleted or overwritten.
 *  2. Pre-Merge Snapshot: A complete JSON snapshot of localStorage is backed up
 *     locally before any cloud sync starts.
 *  3. Additive-Only Union-Merge Algorithm:
 *      - Bookmarks: Deduplicated union set (Set.union(local, cloud)).
 *      - Personal Notes: If a note exists on both sides, the LONGER note wins
 *        (preserves more student effort). If length is equal, NEWER timestamp wins.
 *      - Solved Questions: Deduplicated union of canonical question IDs.
 *      - Mock Test History: Deduplicated chronologically by testId + start timestamp.
 *  4. Cloud Update: Saves merged result back to Supabase `user_progress` table
 *     and logs action in `sync_log` table.
 *  5. Local Refresh: Writes merged state back to localStorage so the UI is 100% in sync.
 */

import { supabase } from "../services/supabase";
import { clearSyncQueue } from "./syncQueue";
import { mergeSyncedRevisionSummary, summarizeRevisionEvents } from "./trackerRevisionSummary";
import { readMockTestHistory } from "./mockTestHistory";
import { isSafeObjectKey, safeObjectEntries, safeObjectKeys, setSafeProperty } from "./safeObjectKeys";
import { pruneSyncBackups, writeItemWithQuotaRecovery } from "./storageQuota";

const MAX_SYNC_BACKUPS = 1;

export const SYNC_META_KEY = "gateqa_sync_meta";

export const LOCAL_STORAGE_KEYS = {
  solved: "gate_qa_solved_questions",
  solvedRemovals: "gate_qa_solved_removals",
  solvedTimestamps: "gate_qa_solved_timestamps",
  bookmarks: "gate_qa_bookmarked_questions",
  bookmarkRemovals: "gate_qa_bookmark_removals",
  aptitudeSolved: "gateqa-apt-solved-questions",
  aptitudeSolvedRemovals: "gateqa-apt-solved-removals",
  aptitudeSolvedTimestamps: "gateqa-apt-solved-timestamps",
  aptitudeBookmarks: "gateqa-apt-bookmarked-questions",
  aptitudeBookmarkRemovals: "gateqa-apt-bookmark-removals",
  notes: "gate_qa_user_notes",
  mockHistory: "gateqa_mock_history_v1",
  mockHistoryRemovals: "gateqa_mock_history_removals_v1",
  progress: "gateqa_progress_v1",
  aptitudeProgress: "gateqa_apt_progress_v1",
  daSolved: "gate_qa_da_solved_questions",
  daSolvedRemovals: "gate_qa_da_solved_removals",
  daSolvedTimestamps: "gate_qa_da_solved_timestamps",
  daBookmarks: "gate_qa_da_bookmarked_questions",
  daBookmarkRemovals: "gate_qa_da_bookmark_removals",
  daProgress: "gateqa_da_progress_v1",
  isroSolved: "gate_qa_isro_solved_questions",
  isroSolvedRemovals: "gate_qa_isro_solved_removals",
  isroSolvedTimestamps: "gate_qa_isro_solved_timestamps",
  isroBookmarks: "gate_qa_isro_bookmarked_questions",
  isroBookmarkRemovals: "gate_qa_isro_bookmark_removals",
  isroProgress: "gateqa_isro_progress_v1",
  ugcnetSolved: "gate_qa_ugcnet_solved_questions",
  ugcnetSolvedRemovals: "gate_qa_ugcnet_solved_removals",
  ugcnetSolvedTimestamps: "gate_qa_ugcnet_solved_timestamps",
  ugcnetBookmarks: "gate_qa_ugcnet_bookmarked_questions",
  ugcnetBookmarkRemovals: "gate_qa_ugcnet_bookmark_removals",
  ugcnetProgress: "gateqa_ugcnet_progress_v1",
  trackerCse: "gate_qa_tracker_cse_v1",
  trackerDa: "gate_qa_tracker_da_v1",
  trackerPrefs: "gate_qa_tracker_prefs_v1",
  streakFreeze: "gateqa_streak_freeze_v1",
  syncMeta: SYNC_META_KEY,
};

/**
 * Reads persistent sync metadata from localStorage.
 */
export function getSyncMeta() {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(SYNC_META_KEY) : null;
    if (!raw) {
      return {
        lastLocalProgressUpdate: null,
        lastLocalTrackerUpdate: null,
        lastSuccessfulProgressSync: null,
        lastSuccessfulTrackerSync: null,
        lastKnownRemoteProgressSyncedAt: null,
        lastKnownRemoteProgressUserId: null,
        lastKnownRemoteTrackerSyncedAt: null,
        lastKnownRemoteTrackerUserId: null,
      };
    }
    const parsed = JSON.parse(raw);
    return {
      lastLocalProgressUpdate: parsed?.lastLocalProgressUpdate || null,
      lastLocalTrackerUpdate: parsed?.lastLocalTrackerUpdate || null,
      lastSuccessfulProgressSync: parsed?.lastSuccessfulProgressSync || null,
      lastSuccessfulTrackerSync: parsed?.lastSuccessfulTrackerSync || null,
      lastKnownRemoteProgressSyncedAt: parsed?.lastKnownRemoteProgressSyncedAt || null,
      lastKnownRemoteProgressUserId: parsed?.lastKnownRemoteProgressUserId || null,
      lastKnownRemoteTrackerSyncedAt: parsed?.lastKnownRemoteTrackerSyncedAt || null,
      lastKnownRemoteTrackerUserId: parsed?.lastKnownRemoteTrackerUserId || null,
    };
  } catch {
    return {
      lastLocalProgressUpdate: null,
      lastLocalTrackerUpdate: null,
      lastSuccessfulProgressSync: null,
      lastSuccessfulTrackerSync: null,
      lastKnownRemoteProgressSyncedAt: null,
      lastKnownRemoteProgressUserId: null,
      lastKnownRemoteTrackerSyncedAt: null,
      lastKnownRemoteTrackerUserId: null,
    };
  }
}

/**
 * Updates persistent sync metadata in localStorage.
 */
export function setSyncMeta(partialMeta) {
  try {
    if (typeof localStorage === "undefined") return getSyncMeta();
    const current = getSyncMeta();
    const updated = {
      ...current,
      ...partialMeta,
    };
    localStorage.setItem(SYNC_META_KEY, JSON.stringify(updated));
    return updated;
  } catch (err) {
    console.warn("[CloudSync] Failed to persist sync metadata:", err);
    return getSyncMeta();
  }
}

export function markLocalProgressUpdated(timestamp = new Date().toISOString()) {
  return setSyncMeta({ lastLocalProgressUpdate: timestamp });
}

export function markLocalTrackerUpdated(timestamp = new Date().toISOString()) {
  return setSyncMeta({ lastLocalTrackerUpdate: timestamp });
}

export function markProgressSyncSuccess(timestamp = new Date().toISOString(), remoteMeta = null) {
  const patch = { lastSuccessfulProgressSync: timestamp };
  if (remoteMeta && remoteMeta.userId && remoteMeta.lastSyncedAt) {
    patch.lastKnownRemoteProgressUserId = remoteMeta.userId;
    patch.lastKnownRemoteProgressSyncedAt = remoteMeta.lastSyncedAt;
  }
  return setSyncMeta(patch);
}

export function markTrackerSyncSuccess(timestamp = new Date().toISOString(), remoteMeta = null) {
  const patch = { lastSuccessfulTrackerSync: timestamp };
  if (remoteMeta && remoteMeta.userId && remoteMeta.lastSyncedAt) {
    patch.lastKnownRemoteTrackerUserId = remoteMeta.userId;
    patch.lastKnownRemoteTrackerSyncedAt = remoteMeta.lastSyncedAt;
  }
  return setSyncMeta(patch);
}

function timestampsMatch(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const msA = Date.parse(a);
  const msB = Date.parse(b);
  return Number.isFinite(msA) && Number.isFinite(msB) && msA === msB;
}

async function probeRemoteLastSyncedAt(table, userId) {
  try {
    const query = supabase
      .from(table)
      .select("last_synced_at")
      .eq("user_id", userId);
    const { data, error } = typeof query.maybeSingle === "function"
      ? await query.maybeSingle()
      : await query.single();
    if (error) {
      return { ok: false, row: null, lastSyncedAt: null };
    }
    return {
      ok: true,
      row: data || null,
      lastSyncedAt: data?.last_synced_at || null,
    };
  } catch {
    return { ok: false, row: null, lastSyncedAt: null };
  }
}

export function isTimestampNewer(updateTs, syncTs) {
  if (!updateTs) return false;
  if (!syncTs) return true;
  return new Date(updateTs).getTime() > new Date(syncTs).getTime();
}

export function isProgressDirty(meta = getSyncMeta()) {
  if (!meta.lastSuccessfulProgressSync) return true;
  return isTimestampNewer(meta.lastLocalProgressUpdate, meta.lastSuccessfulProgressSync);
}

export function isTrackerDirty(meta = getSyncMeta()) {
  if (!meta.lastSuccessfulTrackerSync) return true;
  return isTimestampNewer(meta.lastLocalTrackerUpdate, meta.lastSuccessfulTrackerSync);
}

export function getDerivedDirtyState(meta = getSyncMeta()) {
  return {
    progressDirty: isProgressDirty(meta),
    trackerDirty: isTrackerDirty(meta),
  };
}

export const defaultSyncLogSampler = () => Math.random() < 0.01;

export const SYNC_LOG_LIMITS = {
  maxActionChars: 64,
  maxDeviceInfoChars: 512,
  maxErrorChars: 500,
  maxSnapshotBytes: 8192,
};

export const TRACKER_SCALAR_LIMITS = {
  maxExamDateChars: 32,
  allowedTracks: new Set(["cse", "da"]),
  allowedCountdownModes: new Set(["hero", "compact", "hidden"]),
};

function truncateText(value, maxChars, fallback = "") {
  if (typeof value !== "string") {
    return value == null ? fallback : String(value).slice(0, maxChars);
  }
  return value.length > maxChars ? value.slice(0, maxChars) : value;
}

/**
 * Estimates UTF-8 byte length of a JSON-serializable value.
 */
export function measureJsonByteSize(value) {
  const serialized = JSON.stringify(value ?? null);
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(serialized).length;
  }
  return serialized.length;
}

/**
 * Builds a sync_log insert payload bounded to database CHECK constraint limits.
 */
export function buildBoundedSyncLogEntry({
  userId,
  action,
  payloadSnapshot = null,
  deviceInfo,
} = {}) {
  const rawDevice =
    deviceInfo !== undefined
      ? deviceInfo
      : typeof navigator !== "undefined"
        ? navigator.userAgent
        : "web";

  let boundedSnapshot = null;
  if (payloadSnapshot && typeof payloadSnapshot === "object" && !Array.isArray(payloadSnapshot)) {
    boundedSnapshot = { ...payloadSnapshot };
    if (typeof boundedSnapshot.error === "string") {
      boundedSnapshot.error = truncateText(boundedSnapshot.error, SYNC_LOG_LIMITS.maxErrorChars);
    }
    if (typeof boundedSnapshot.errorCode === "string") {
      boundedSnapshot.errorCode = truncateText(
        boundedSnapshot.errorCode,
        SYNC_LOG_LIMITS.maxActionChars
      );
    }
    if (measureJsonByteSize(boundedSnapshot) > SYNC_LOG_LIMITS.maxSnapshotBytes) {
      boundedSnapshot = {
        ...(typeof boundedSnapshot.stage === "string"
          ? { stage: truncateText(boundedSnapshot.stage, SYNC_LOG_LIMITS.maxActionChars) }
          : {}),
        ...(boundedSnapshot.summaryVersion != null
          ? { summaryVersion: boundedSnapshot.summaryVersion }
          : {}),
        truncated: true,
      };
    }
  }

  return {
    user_id: userId,
    action: truncateText(action || "unknown", SYNC_LOG_LIMITS.maxActionChars, "unknown"),
    payload_snapshot: boundedSnapshot,
    device_info: truncateText(rawDevice || "web", SYNC_LOG_LIMITS.maxDeviceInfoChars, "web"),
  };
}

function normalizeTrackerScalarPrefs(prefs = {}) {
  const activeTrack = TRACKER_SCALAR_LIMITS.allowedTracks.has(prefs.activeTrack)
    ? prefs.activeTrack
    : "cse";
  const countdownDisplayMode = TRACKER_SCALAR_LIMITS.allowedCountdownModes.has(
    prefs.countdownDisplayMode
  )
    ? prefs.countdownDisplayMode
    : "hero";
  return {
    active_track: activeTrack,
    exam_date_cse: truncateText(
      prefs.examDateCse || "2027-02-06",
      TRACKER_SCALAR_LIMITS.maxExamDateChars,
      "2027-02-06"
    ),
    exam_date_da: truncateText(
      prefs.examDateDa || "2027-02-07",
      TRACKER_SCALAR_LIMITS.maxExamDateChars,
      "2027-02-07"
    ),
    countdown_display_mode: countdownDisplayMode,
    show_countdown_widget: Boolean(
      prefs.showCountdownWidget !== undefined ? prefs.showCountdownWidget : true
    ),
  };
}

function hasLocalStudyData(snapshot) {
  return Object.entries(snapshot).some(([key, value]) => {
    if (key === "timestamp" || key === "syncMeta" || value == null) {
      return false;
    }
    const trimmed = String(value).trim();
    return Boolean(trimmed && trimmed !== "[]" && trimmed !== "{}");
  });
}

/**
 * Creates a timestamped local snapshot backup in localStorage before syncing.
 */
function createPreMergeSnapshot() {
  try {
    const snapshot = {
      timestamp: new Date().toISOString(),
      solved: localStorage.getItem(LOCAL_STORAGE_KEYS.solved),
      solvedRemovals: localStorage.getItem(LOCAL_STORAGE_KEYS.solvedRemovals),
      solvedTimestamps: localStorage.getItem(LOCAL_STORAGE_KEYS.solvedTimestamps),
      bookmarks: localStorage.getItem(LOCAL_STORAGE_KEYS.bookmarks),
      bookmarkRemovals: localStorage.getItem(LOCAL_STORAGE_KEYS.bookmarkRemovals),
      aptitudeSolved: localStorage.getItem(LOCAL_STORAGE_KEYS.aptitudeSolved),
      aptitudeSolvedRemovals: localStorage.getItem(LOCAL_STORAGE_KEYS.aptitudeSolvedRemovals),
      aptitudeSolvedTimestamps: localStorage.getItem(LOCAL_STORAGE_KEYS.aptitudeSolvedTimestamps),
      aptitudeBookmarks: localStorage.getItem(LOCAL_STORAGE_KEYS.aptitudeBookmarks),
      aptitudeBookmarkRemovals: localStorage.getItem(LOCAL_STORAGE_KEYS.aptitudeBookmarkRemovals),
      notes: localStorage.getItem(LOCAL_STORAGE_KEYS.notes),
      mockHistory: localStorage.getItem(LOCAL_STORAGE_KEYS.mockHistory),
      mockHistoryRemovals: localStorage.getItem(LOCAL_STORAGE_KEYS.mockHistoryRemovals),
      progress: localStorage.getItem(LOCAL_STORAGE_KEYS.progress),
      aptitudeProgress: localStorage.getItem(LOCAL_STORAGE_KEYS.aptitudeProgress),
      daSolved: localStorage.getItem(LOCAL_STORAGE_KEYS.daSolved),
      daSolvedRemovals: localStorage.getItem(LOCAL_STORAGE_KEYS.daSolvedRemovals),
      daSolvedTimestamps: localStorage.getItem(LOCAL_STORAGE_KEYS.daSolvedTimestamps),
      daBookmarks: localStorage.getItem(LOCAL_STORAGE_KEYS.daBookmarks),
      daBookmarkRemovals: localStorage.getItem(LOCAL_STORAGE_KEYS.daBookmarkRemovals),
      daProgress: localStorage.getItem(LOCAL_STORAGE_KEYS.daProgress),
      trackerCse: localStorage.getItem(LOCAL_STORAGE_KEYS.trackerCse),
      trackerDa: localStorage.getItem(LOCAL_STORAGE_KEYS.trackerDa),
      trackerPrefs: localStorage.getItem(LOCAL_STORAGE_KEYS.trackerPrefs),
      streakFreeze: localStorage.getItem(LOCAL_STORAGE_KEYS.streakFreeze),
      syncMeta: localStorage.getItem(LOCAL_STORAGE_KEYS.syncMeta),
    };
    if (!hasLocalStudyData(snapshot)) {
      return;
    }

    const serialized = JSON.stringify(snapshot);
    const backupKey = `gate_qa_backup_${Date.now()}`;
    // Keep at most 1 pre-merge snapshot so power users (~1.6 MB live) never exhaust 5 MB localStorage quotas.
    const writeResult = writeItemWithQuotaRecovery(localStorage, backupKey, serialized, {
      allowDropAllBackups: serialized.length <= 2_500_000,
    });
    if (!writeResult.ok) {
      console.warn("[CloudSync] Pre-merge snapshot skipped:", writeResult.reason || writeResult.error);
      return;
    }

    cleanOldSnapshots();
  } catch (err) {
    console.warn("[CloudSync] Pre-merge snapshot warning:", err);
  }
}

function cleanOldSnapshots() {
  try {
    pruneSyncBackups(localStorage, MAX_SYNC_BACKUPS);
  } catch {}
}

/**
 * Persists merged cloud/local progress to localStorage safely.
 * Small critical ID/tombstone/timestamp keys are written before large blobs
 * so solved/bookmark state recovers even when a browser hits tight storage quotas.
 */
function persistMergedProgressLocally(merged) {
  const criticalEntries = [
    [LOCAL_STORAGE_KEYS.solved, merged.solved_questions],
    [LOCAL_STORAGE_KEYS.solvedRemovals, merged.solved_removals || {}],
    [LOCAL_STORAGE_KEYS.solvedTimestamps, merged.solved_timestamps || {}],
    [LOCAL_STORAGE_KEYS.bookmarks, merged.bookmarks],
    [LOCAL_STORAGE_KEYS.bookmarkRemovals, merged.bookmark_removals || []],
    [LOCAL_STORAGE_KEYS.aptitudeSolved, merged.aptitude_solved],
    [LOCAL_STORAGE_KEYS.aptitudeSolvedRemovals, merged.aptitude_solved_removals || {}],
    [LOCAL_STORAGE_KEYS.aptitudeSolvedTimestamps, merged.aptitude_solved_timestamps || {}],
    [LOCAL_STORAGE_KEYS.aptitudeBookmarks, merged.aptitude_bookmarks],
    [LOCAL_STORAGE_KEYS.aptitudeBookmarkRemovals, merged.aptitude_bookmark_removals || []],
    [LOCAL_STORAGE_KEYS.daSolved, merged.da_solved],
    [LOCAL_STORAGE_KEYS.daSolvedRemovals, merged.da_solved_removals || {}],
    [LOCAL_STORAGE_KEYS.daSolvedTimestamps, merged.da_solved_timestamps || {}],
    [LOCAL_STORAGE_KEYS.daBookmarks, merged.da_bookmarks],
    [LOCAL_STORAGE_KEYS.daBookmarkRemovals, merged.da_bookmark_removals || []],
    [LOCAL_STORAGE_KEYS.isroSolved, merged.isro_solved],
    [LOCAL_STORAGE_KEYS.isroSolvedRemovals, merged.isro_solved_removals || {}],
    [LOCAL_STORAGE_KEYS.isroSolvedTimestamps, merged.isro_solved_timestamps || {}],
    [LOCAL_STORAGE_KEYS.isroBookmarks, merged.isro_bookmarks],
    [LOCAL_STORAGE_KEYS.isroBookmarkRemovals, merged.isro_bookmark_removals || []],
    [LOCAL_STORAGE_KEYS.ugcnetSolved, merged.ugcnet_solved],
    [LOCAL_STORAGE_KEYS.ugcnetSolvedRemovals, merged.ugcnet_solved_removals || {}],
    [LOCAL_STORAGE_KEYS.ugcnetSolvedTimestamps, merged.ugcnet_solved_timestamps || {}],
    [LOCAL_STORAGE_KEYS.ugcnetBookmarks, merged.ugcnet_bookmarks],
    [LOCAL_STORAGE_KEYS.ugcnetBookmarkRemovals, merged.ugcnet_bookmark_removals || []],
    [LOCAL_STORAGE_KEYS.mockHistoryRemovals, merged.mock_history_removals || []],
  ];

  const secondaryEntries = [
    [LOCAL_STORAGE_KEYS.notes, merged.notes],
    ...(merged.streakFreeze ? [[LOCAL_STORAGE_KEYS.streakFreeze, merged.streakFreeze]] : []),
    [LOCAL_STORAGE_KEYS.mockHistory, merged.mock_history],
    [LOCAL_STORAGE_KEYS.progress, merged.progress_records.standard],
    [LOCAL_STORAGE_KEYS.aptitudeProgress, merged.progress_records.aptitude],
    [LOCAL_STORAGE_KEYS.daProgress, merged.progress_records.da || {}],
    [LOCAL_STORAGE_KEYS.isroProgress, merged.progress_records.isro || {}],
    [LOCAL_STORAGE_KEYS.ugcnetProgress, merged.progress_records.ugcnet || {}],
  ];

  let criticalOk = true;
  let firstFailure = null;
  let mockHistoryWritten = false;

  for (const [key, value] of criticalEntries) {
    const result = writeItemWithQuotaRecovery(localStorage, key, JSON.stringify(value));
    if (!result.ok) {
      criticalOk = false;
      if (!firstFailure) {
        firstFailure = { key, ...result };
      }
    }
  }

  for (const [key, value] of secondaryEntries) {
    const result = writeItemWithQuotaRecovery(localStorage, key, JSON.stringify(value));
    if (result.ok) {
      if (key === LOCAL_STORAGE_KEYS.mockHistory) {
        mockHistoryWritten = true;
      }
    } else if (!firstFailure) {
      firstFailure = { key, ...result };
    }
  }

  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    if (criticalOk) {
      window.dispatchEvent(new CustomEvent("gateqa:sync-complete", { detail: merged }));
    }
    if (mockHistoryWritten) {
      window.dispatchEvent(new CustomEvent("gateqa:mock-history-updated", { detail: { history: merged.mock_history } }));
    }
  }

  return {
    ok: !firstFailure,
    partialWrite: Boolean(firstFailure && criticalOk),
    firstFailure,
  };
}

/**
 * Reads local user study data from localStorage.
 */
function readLocalData() {
  let solved = [];
  let solvedRemovals = {};
  let solvedTimestamps = {};
  let bookmarks = [];
  let bookmarkRemovals = [];
  let aptitudeSolved = [];
  let aptitudeSolvedRemovals = {};
  let aptitudeSolvedTimestamps = {};
  let aptitudeBookmarks = [];
  let aptitudeBookmarkRemovals = [];
  let notes = {};
  let mockHistory = [];
  let mockHistoryRemovals = [];
  let progress = {};
  let aptitudeProgress = {};
  let daSolved = [];
  let daSolvedRemovals = {};
  let daSolvedTimestamps = {};
  let daBookmarks = [];
  let daBookmarkRemovals = [];
  let daProgress = {};
  let isroSolved = [];
  let isroSolvedRemovals = {};
  let isroSolvedTimestamps = {};
  let isroBookmarks = [];
  let isroBookmarkRemovals = [];
  let isroProgress = {};
  let ugcnetSolved = [];
  let ugcnetSolvedRemovals = {};
  let ugcnetSolvedTimestamps = {};
  let ugcnetBookmarks = [];
  let ugcnetBookmarkRemovals = [];
  let ugcnetProgress = {};
  let streakFreeze = {};

  try {
    const rawSolved = localStorage.getItem(LOCAL_STORAGE_KEYS.solved);
    solved = rawSolved ? JSON.parse(rawSolved) : [];
  } catch {}

  try {
    const rawSolvedRemovals = localStorage.getItem(LOCAL_STORAGE_KEYS.solvedRemovals);
    solvedRemovals = extractTimestampMap(rawSolvedRemovals);
  } catch {}

  try {
    const rawSolvedTimestamps = localStorage.getItem(LOCAL_STORAGE_KEYS.solvedTimestamps);
    solvedTimestamps = extractTimestampMap(rawSolvedTimestamps);
  } catch {}

  try {
    const rawAptitudeSolved = localStorage.getItem(LOCAL_STORAGE_KEYS.aptitudeSolved);
    aptitudeSolved = rawAptitudeSolved ? JSON.parse(rawAptitudeSolved) : [];
  } catch {}

  try {
    const rawAptSolvedRemovals = localStorage.getItem(LOCAL_STORAGE_KEYS.aptitudeSolvedRemovals);
    aptitudeSolvedRemovals = extractTimestampMap(rawAptSolvedRemovals);
  } catch {}

  try {
    const rawAptSolvedTimestamps = localStorage.getItem(LOCAL_STORAGE_KEYS.aptitudeSolvedTimestamps);
    aptitudeSolvedTimestamps = extractTimestampMap(rawAptSolvedTimestamps);
  } catch {}

  try { daSolved = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.daSolved) || "[]"); } catch {}
  try {
    const rawDaSolvedRemovals = localStorage.getItem(LOCAL_STORAGE_KEYS.daSolvedRemovals);
    daSolvedRemovals = extractTimestampMap(rawDaSolvedRemovals);
  } catch {}
  try {
    const rawDaSolvedTimestamps = localStorage.getItem(LOCAL_STORAGE_KEYS.daSolvedTimestamps);
    daSolvedTimestamps = extractTimestampMap(rawDaSolvedTimestamps);
  } catch {}

  try { daBookmarks = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.daBookmarks) || "[]"); } catch {}
  try { daBookmarkRemovals = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.daBookmarkRemovals) || "[]"); } catch {}
  try { daProgress = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.daProgress) || "{}"); } catch {}

  try { isroSolved = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.isroSolved) || "[]"); } catch {}
  try {
    const rawIsroSolvedRemovals = localStorage.getItem(LOCAL_STORAGE_KEYS.isroSolvedRemovals);
    isroSolvedRemovals = extractTimestampMap(rawIsroSolvedRemovals);
  } catch {}
  try {
    const rawIsroSolvedTimestamps = localStorage.getItem(LOCAL_STORAGE_KEYS.isroSolvedTimestamps);
    isroSolvedTimestamps = extractTimestampMap(rawIsroSolvedTimestamps);
  } catch {}
  try { isroBookmarks = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.isroBookmarks) || "[]"); } catch {}
  try { isroBookmarkRemovals = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.isroBookmarkRemovals) || "[]"); } catch {}
  try { isroProgress = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.isroProgress) || "{}"); } catch {}

  try { ugcnetSolved = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.ugcnetSolved) || "[]"); } catch {}
  try {
    const rawUgcnetSolvedRemovals = localStorage.getItem(LOCAL_STORAGE_KEYS.ugcnetSolvedRemovals);
    ugcnetSolvedRemovals = extractTimestampMap(rawUgcnetSolvedRemovals);
  } catch {}
  try {
    const rawUgcnetSolvedTimestamps = localStorage.getItem(LOCAL_STORAGE_KEYS.ugcnetSolvedTimestamps);
    ugcnetSolvedTimestamps = extractTimestampMap(rawUgcnetSolvedTimestamps);
  } catch {}
  try { ugcnetBookmarks = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.ugcnetBookmarks) || "[]"); } catch {}
  try { ugcnetBookmarkRemovals = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.ugcnetBookmarkRemovals) || "[]"); } catch {}
  try { ugcnetProgress = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.ugcnetProgress) || "{}"); } catch {}

  try {
    const rawAptitudeBookmarks = localStorage.getItem(LOCAL_STORAGE_KEYS.aptitudeBookmarks);
    aptitudeBookmarks = rawAptitudeBookmarks ? JSON.parse(rawAptitudeBookmarks) : [];
  } catch {}

  try {
    const rawAptitudeBookmarkRemovals = localStorage.getItem(LOCAL_STORAGE_KEYS.aptitudeBookmarkRemovals);
    aptitudeBookmarkRemovals = rawAptitudeBookmarkRemovals ? JSON.parse(rawAptitudeBookmarkRemovals) : [];
  } catch {}

  try {
    const rawBookmarks = localStorage.getItem(LOCAL_STORAGE_KEYS.bookmarks);
    bookmarks = rawBookmarks ? JSON.parse(rawBookmarks) : [];
  } catch {}

  try {
    const rawBookmarkRemovals = localStorage.getItem(LOCAL_STORAGE_KEYS.bookmarkRemovals);
    bookmarkRemovals = rawBookmarkRemovals ? JSON.parse(rawBookmarkRemovals) : [];
  } catch {}

  try {
    const rawNotes = localStorage.getItem(LOCAL_STORAGE_KEYS.notes);
    notes = rawNotes ? JSON.parse(rawNotes) : {};
  } catch {}

  try {
    mockHistory = readMockTestHistory(localStorage);
  } catch {
    try {
      const rawMock = localStorage.getItem(LOCAL_STORAGE_KEYS.mockHistory);
      mockHistory = rawMock ? JSON.parse(rawMock) : [];
    } catch {}
  }

  try {
    const rawMockRemovals = localStorage.getItem(LOCAL_STORAGE_KEYS.mockHistoryRemovals);
    mockHistoryRemovals = rawMockRemovals ? JSON.parse(rawMockRemovals) : [];
  } catch {}

  try {
    const rawProgress = localStorage.getItem(LOCAL_STORAGE_KEYS.progress);
    progress = rawProgress ? JSON.parse(rawProgress) : {};
  } catch {}

  try {
    const rawAptitudeProgress = localStorage.getItem(LOCAL_STORAGE_KEYS.aptitudeProgress);
    aptitudeProgress = rawAptitudeProgress ? JSON.parse(rawAptitudeProgress) : {};
  } catch {}

  try {
    const rawStreakFreeze = localStorage.getItem(LOCAL_STORAGE_KEYS.streakFreeze);
    streakFreeze = rawStreakFreeze ? JSON.parse(rawStreakFreeze) : {};
  } catch {}

  return {
    solved,
    solvedRemovals,
    solvedTimestamps,
    bookmarks,
    bookmarkRemovals,
    aptitudeSolved,
    aptitudeSolvedRemovals,
    aptitudeSolvedTimestamps,
    aptitudeBookmarks,
    aptitudeBookmarkRemovals,
    notes,
    mockHistory,
    mockHistoryRemovals,
    progress,
    aptitudeProgress,
    daSolved,
    daSolvedRemovals,
    daSolvedTimestamps,
    daBookmarks,
    daBookmarkRemovals,
    daProgress,
    isroSolved,
    isroSolvedRemovals,
    isroSolvedTimestamps,
    isroBookmarks,
    isroBookmarkRemovals,
    isroProgress,
    ugcnetSolved,
    ugcnetSolvedRemovals,
    ugcnetSolvedTimestamps,
    ugcnetBookmarks,
    ugcnetBookmarkRemovals,
    ugcnetProgress,
    streakFreeze,
  };
}

/**
 * Normalizes solved/bookmarked question data from all supported historical
 * shapes. Older cloud rows may contain attempt maps, while the login bug
 * persisted arrays as numeric-keyed objects.
 */
export function extractQuestionIdArray(rawInput) {
  if (!rawInput) {
    return [];
  }

  const toId = (value) => {
    if (typeof value !== "string" && typeof value !== "number") {
      return "";
    }
    return String(value).trim();
  };

  const collectIds = (candidates) => Array.from(new Set(
    candidates.map(toId).filter((id) => Boolean(id) && isSafeObjectKey(id))
  ));

  if (Array.isArray(rawInput)) {
    return collectIds(rawInput);
  }

  if (typeof rawInput === "object") {
    const keys = safeObjectKeys(rawInput);
    if (keys.length === 0) {
      return [];
    }

    const isNumericIndexed = keys.every((key) => /^\d+$/.test(key));
    const candidates = isNumericIndexed ? keys.map((key) => rawInput[key]) : keys;
    return collectIds(candidates);
  }

  return [];
}

/**
 * Merges two personal note maps using the Longest Note Wins policy.
 */
function mergeNotes(localNotes = {}, cloudNotes = {}) {
  const allKeys = new Set(
    [
      ...safeObjectKeys(localNotes),
      ...safeObjectKeys(cloudNotes),
    ].filter(isSafeObjectKey)
  );
  const merged = {};

  for (const uid of allKeys) {
    const localNote = localNotes[uid];
    const cloudNote = cloudNotes[uid];

    if (!localNote) {
      merged[uid] = cloudNote;
      continue;
    }
    if (!cloudNote) {
      merged[uid] = localNote;
      continue;
    }

    const localText = typeof localNote === "string" ? localNote : localNote.text || "";
    const cloudText = typeof cloudNote === "string" ? cloudNote : cloudNote.text || "";

    if (localText.length !== cloudText.length) {
      merged[uid] = localText.length > cloudText.length ? localNote : cloudNote;
    } else {
      const localTime = new Date(localNote.updatedAt || 0).getTime();
      const cloudTime = new Date(cloudNote.updatedAt || 0).getTime();
      merged[uid] = localTime >= cloudTime ? localNote : cloudNote;
    }
  }

  return merged;
}

/**
 * Merges solved/bookmarked IDs additively and always returns the canonical
 * string-array storage format.
 */
export function mergeSolvedQuestionIds(localSolvedRaw, cloudSolvedRaw) {
  const localIds = extractQuestionIdArray(localSolvedRaw);
  const cloudIds = extractQuestionIdArray(cloudSolvedRaw);
  return Array.from(new Set([...localIds, ...cloudIds])).sort();
}

/**
 * Normalizes question timestamp or removal maps from supported shapes { [uid]: epochMs }.
 * Resilient against stringified objects or legacy arrays.
 */
export function extractTimestampMap(rawInput) {
  if (!rawInput) {
    return {};
  }
  let parsed = rawInput;
  if (typeof rawInput === "string") {
    try {
      parsed = JSON.parse(rawInput);
    } catch {
      return {};
    }
  }
  if (!parsed || typeof parsed !== "object") {
    return {};
  }
  if (Array.isArray(parsed)) {
    const result = {};
    parsed.forEach((id) => {
      if (typeof id === "string" && id.trim()) {
        setSafeProperty(result, id.trim(), 1);
      }
    });
    return result;
  }
  const result = {};
  for (const [key, val] of safeObjectEntries(parsed)) {
    if (typeof key !== "string" || !key.trim()) continue;
    const num = Number(val);
    if (!Number.isNaN(num) && num > 0) {
      setSafeProperty(result, key.trim(), num);
    }
  }
  return result;
}

/**
 * Merges solved questions using a Last-Write-Wins Element-Set (LWW-Element-Set) CRDT.
 *
 * Prevents "Permanent Tombstone Trap" and guarantees that explicit unsolve actions
 * persist permanently without resurrection, while allowing infinite Solve -> Unsolve -> Solve cycles.
 *
 * Membership rule:
 *   q in MergedSolved <=> T_solve(q) > T_remove(q)
 *
 * NOTE: Questions unsolved before LWW deployment (no timestamps) will be
 * resurrected once on next sync. This is the expected migration behavior (Option B) —
 * only post-deployment unsolves carry LWW timestamps.
 */
export function mergeLwwElementSet(
  localSolvedRaw,
  cloudSolvedRaw,
  localRemovalsRaw,
  cloudRemovalsRaw,
  localTimestampsRaw,
  cloudTimestampsRaw
) {
  const localSolvedIds = extractQuestionIdArray(localSolvedRaw);
  const cloudSolvedIds = extractQuestionIdArray(cloudSolvedRaw);
  const localRemovals = extractTimestampMap(localRemovalsRaw);
  const cloudRemovals = extractTimestampMap(cloudRemovalsRaw);
  const localTimestamps = extractTimestampMap(localTimestampsRaw);
  const cloudTimestamps = extractTimestampMap(cloudTimestampsRaw);

  const localSolvedSet = new Set(localSolvedIds);
  const cloudSolvedSet = new Set(cloudSolvedIds);

  const allUids = new Set([
    ...localSolvedIds.filter(isSafeObjectKey),
    ...cloudSolvedIds.filter(isSafeObjectKey),
    ...safeObjectKeys(localRemovals),
    ...safeObjectKeys(cloudRemovals),
    ...safeObjectKeys(localTimestamps),
    ...safeObjectKeys(cloudTimestamps),
  ]);

  const mergedSolved = [];
  const mergedRemovals = {};
  const mergedTimestamps = {};

  for (const uid of allUids) {
    const localSolveTime = localTimestamps[uid] || (localSolvedSet.has(uid) ? 1 : 0);
    const cloudSolveTime = cloudTimestamps[uid] || (cloudSolvedSet.has(uid) ? 1 : 0);
    const tSolve = Math.max(localSolveTime, cloudSolveTime);

    const localRemoveTime = localRemovals[uid] || 0;
    const cloudRemoveTime = cloudRemovals[uid] || 0;
    const tRemove = Math.max(localRemoveTime, cloudRemoveTime);

    if (tSolve > tRemove) {
      mergedSolved.push(uid);
      setSafeProperty(mergedTimestamps, uid, tSolve);
    } else {
      if (tRemove > 0) {
        setSafeProperty(mergedRemovals, uid, tRemove);
      }
    }
  }

  mergedSolved.sort();

  return {
    mergedSolved,
    mergedRemovals,
    mergedTimestamps,
  };
}

/**
 * Merges streak freeze state additively (union of consumed dates, max earned, capped available reserve).
 */
export function mergeStreakFreeze(localFreeze = {}, cloudFreeze = {}) {
  const local = localFreeze && typeof localFreeze === "object" ? localFreeze : {};
  const cloud = cloudFreeze && typeof cloudFreeze === "object" ? cloudFreeze : {};

  const localConsumed = Array.isArray(local.consumedDates) ? local.consumedDates : [];
  const cloudConsumed = Array.isArray(cloud.consumedDates) ? cloud.consumedDates : [];
  const consumedDates = Array.from(new Set([...localConsumed, ...cloudConsumed]))
    .filter((d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();

  const earnedCount = Math.max(
    Number(local.earnedCount) || 0,
    Number(cloud.earnedCount) || 0,
    consumedDates.length
  );

  const available = Math.min(
    1,
    Math.max(0, Math.max(Number(local.available) || 0, Number(cloud.available) || 0))
  );

  return {
    available,
    earnedCount,
    consumedDates,
  };
}

export function getMockAttemptIdentityKey(item) {
  if (!item || typeof item !== "object") return "";
  const directId = String(item.id || item.testId || "").trim();
  if (directId) return directId;

  const timestamp = String(item.submittedAt || item.startedAt || item.createdAt || "").trim();
  const kind = String(item.kindTitle || item.kindId || item.subject || "").trim();
  const count = item.questionCount != null ? String(item.questionCount) : "";
  if (timestamp || kind) {
    return `${kind}_${timestamp}_${count}`.trim();
  }
  return "";
}

/**
 * Merges mock test history (deduplicates by attempt identity and sorts chronologically).
 */
export function mergeMockHistory(localHistory = [], cloudHistory = [], removals = []) {
  const removalSet = new Set(extractQuestionIdArray(removals));
  const map = new Map();

  const isRemoved = (item) => {
    if (removalSet.size === 0) return false;
    const key = getMockAttemptIdentityKey(item);
    const id = String(item?.id || "").trim();
    const testId = String(item?.testId || "").trim();
    return Boolean(
      (key && removalSet.has(key))
      || (id && removalSet.has(id))
      || (testId && removalSet.has(testId))
    );
  };

  const addTest = (item) => {
    if (!item || typeof item !== "object") return;
    if (isRemoved(item)) return;
    const key = getMockAttemptIdentityKey(item);
    if (!key) return;

    if (!map.has(key)) {
      map.set(key, item);
    } else {
      // If already present, prefer the entry with richer question details
      // and resolve customTitle / customTitleUpdatedAt via last-write-wins.
      const existing = map.get(key);
      const existingDetailCount = (Array.isArray(existing.correctQuestions) ? existing.correctQuestions.length : 0)
        + (Array.isArray(existing.incorrectQuestions) ? existing.incorrectQuestions.length : 0);
      const itemDetailCount = (Array.isArray(item.correctQuestions) ? item.correctQuestions.length : 0)
        + (Array.isArray(item.incorrectQuestions) ? item.incorrectQuestions.length : 0);
      const winner = itemDetailCount > existingDetailCount ? item : existing;
      const parseTitleTs = (val) => {
        const ms = Date.parse(String(val || ""));
        return Number.isFinite(ms) ? ms : 0;
      };
      const existingTitleTs = parseTitleTs(existing.customTitleUpdatedAt);
      const itemTitleTs = parseTitleTs(item.customTitleUpdatedAt);
      const merged = { ...winner };

      if (itemTitleTs > existingTitleTs) {
        const nextTitle = String(item.customTitle || "").trim();
        if (nextTitle) merged.customTitle = nextTitle;
        else delete merged.customTitle;
        merged.customTitleUpdatedAt = item.customTitleUpdatedAt;
      } else if (existingTitleTs > itemTitleTs) {
        const nextTitle = String(existing.customTitle || "").trim();
        if (nextTitle) merged.customTitle = nextTitle;
        else delete merged.customTitle;
        merged.customTitleUpdatedAt = existing.customTitleUpdatedAt;
      } else {
        const fallbackTitle = String(winner.customTitle || existing.customTitle || item.customTitle || "").trim();
        if (fallbackTitle) merged.customTitle = fallbackTitle;
        else delete merged.customTitle;
        const fallbackTs = winner.customTitleUpdatedAt || existing.customTitleUpdatedAt || item.customTitleUpdatedAt;
        if (fallbackTs) merged.customTitleUpdatedAt = fallbackTs;
      }

      map.set(key, merged);
    }
  };

  (cloudHistory || []).forEach(addTest);
  (localHistory || []).forEach(addTest);

  return Array.from(map.values())
    .sort((a, b) => {
      const timeA = new Date(a.submittedAt || a.startedAt || a.createdAt || 0).getTime() || 0;
      const timeB = new Date(b.submittedAt || b.startedAt || b.createdAt || 0).getTime() || 0;
      return timeA - timeB;
    })
    .slice(0, 50);
}

const progressAttemptKey = (attempt = {}) => [
  attempt.submittedAt || "",
  Boolean(attempt.correct),
  Number(attempt.durationMs || 0),
  attempt.type || "",
].join("|");

function mergeProgressEntry(localEntry = {}, cloudEntry = {}) {
  const localHistory = Array.isArray(localEntry.history) ? localEntry.history : [];
  const cloudHistory = Array.isArray(cloudEntry.history) ? cloudEntry.history : [];
  const historyMap = new Map();

  [...cloudHistory, ...localHistory].forEach((attempt) => {
    if (attempt?.submittedAt) {
      historyMap.set(progressAttemptKey(attempt), attempt);
    }
  });

  const history = Array.from(historyMap.values()).sort((a, b) => (
    new Date(a.submittedAt || 0).getTime() - new Date(b.submittedAt || 0).getTime()
  ));
  const localLast = String(localEntry.lastSubmittedAt || "");
  const cloudLast = String(cloudEntry.lastSubmittedAt || "");
  const latest = localLast >= cloudLast ? localEntry : cloudEntry;
  const firstSubmittedAt = [localEntry.firstSubmittedAt, cloudEntry.firstSubmittedAt]
    .filter(Boolean)
    .sort()[0] || latest.firstSubmittedAt || "";

  return {
    ...cloudEntry,
    ...localEntry,
    ...latest,
    attempts: Math.max(Number(localEntry.attempts || 0), Number(cloudEntry.attempts || 0), history.length),
    correctAttempts: Math.max(Number(localEntry.correctAttempts || 0), Number(cloudEntry.correctAttempts || 0)),
    incorrectAttempts: Math.max(Number(localEntry.incorrectAttempts || 0), Number(cloudEntry.incorrectAttempts || 0)),
    firstSubmittedAt,
    lastSubmittedAt: latest.lastSubmittedAt || firstSubmittedAt,
    history,
  };
}

function mergeProgressRecords(localProgress = {}, cloudProgress = {}) {
  const allKeys = new Set(
    [
      ...safeObjectKeys(localProgress),
      ...safeObjectKeys(cloudProgress),
    ].filter(isSafeObjectKey)
  );
  const merged = {};
  allKeys.forEach((key) => {
    merged[key] = mergeProgressEntry(localProgress[key] || {}, cloudProgress[key] || {});
  });
  return merged;
}

function normalizeCloudProgress(cloudProgress) {
  const hasNamedNamespaces = Boolean(cloudProgress && (
    cloudProgress.standard
    || cloudProgress.aptitude
    || cloudProgress.da
    || cloudProgress.isro
    || cloudProgress.ugcnet
    || cloudProgress.streak_freeze
  ));
  const hasEmbeddedIsroState = Boolean(cloudProgress && (
    cloudProgress.isro_solved
    || cloudProgress.isro_solved_removals
    || cloudProgress.isro_solved_timestamps
    || cloudProgress.isro_bookmarks
    || cloudProgress.isro_bookmark_removals
    || cloudProgress.ugcnet_solved
    || cloudProgress.ugcnet_solved_removals
    || cloudProgress.ugcnet_solved_timestamps
    || cloudProgress.ugcnet_bookmarks
    || cloudProgress.ugcnet_bookmark_removals
  ));

  if (hasNamedNamespaces || hasEmbeddedIsroState) {
    return {
      standard: cloudProgress.standard || {},
      aptitude: cloudProgress.aptitude || {},
      da: cloudProgress.da || {},
      isro: cloudProgress.isro || {},
      ugcnet: cloudProgress.ugcnet || {},
      streak_freeze: cloudProgress.streak_freeze || {},
      aptitude_solved: extractQuestionIdArray(cloudProgress.aptitude_solved || cloudProgress.aptitude?.solved),
      aptitude_bookmarks: extractQuestionIdArray(cloudProgress.aptitude_bookmarks || cloudProgress.aptitude?.bookmarks),
      da_solved: extractQuestionIdArray(cloudProgress.da_solved || cloudProgress.da?.solved),
      da_bookmarks: extractQuestionIdArray(cloudProgress.da_bookmarks || cloudProgress.da?.bookmarks),
      isro_solved: extractQuestionIdArray(cloudProgress.isro_solved || cloudProgress.isro?.solved),
      isro_bookmarks: extractQuestionIdArray(cloudProgress.isro_bookmarks || cloudProgress.isro?.bookmarks),
      ugcnet_solved: extractQuestionIdArray(cloudProgress.ugcnet_solved || cloudProgress.ugcnet?.solved),
      ugcnet_bookmarks: extractQuestionIdArray(cloudProgress.ugcnet_bookmarks || cloudProgress.ugcnet?.bookmarks),
    };
  }
  // Older rows have no namespace; treat a flat object as standard progress.
  return {
    standard: cloudProgress || {},
    aptitude: {},
    da: {},
    isro: {},
    ugcnet: {},
    streak_freeze: {},
    aptitude_solved: [],
    aptitude_bookmarks: [],
    da_solved: [],
    da_bookmarks: [],
    isro_solved: [],
    isro_bookmarks: [],
    ugcnet_solved: [],
    ugcnet_bookmarks: [],
  };
}

/**
 * The Additive-Only Union Merge Engine.
 *
 * DEC-111: Bookmark removals (unbookmarks) are now tracked explicitly as tombstone sets.
 * The merge subtracts the union of all bookmark_removals from the union of all bookmarks,
 * ensuring an explicit unbookmark is never overwritten by a stale cloud bookmark entry.
 *
 * Re-bookmarking a question is handled in FilterContext: the ID is removed from the local
 * bookmark_removals array before writing to localStorage, so the next sync will not subtract it.
 */
export function unionMergeData(localData, cloudData) {
  // ── Bookmark Removals (tombstone sets) — union-merged, additive ──────────────
  // A removal is permanent once recorded; union ensures we never lose a tombstone.
  const mergedBookmarkRemovals = Array.from(new Set([
    ...extractQuestionIdArray(localData.bookmarkRemovals),
    ...extractQuestionIdArray(cloudData.bookmark_removals),
  ]));
  const mergedAptitudeBookmarkRemovals = Array.from(new Set([
    ...extractQuestionIdArray(localData.aptitudeBookmarkRemovals),
    ...extractQuestionIdArray(cloudData.aptitude_bookmark_removals),
  ]));
  const mergedDaBookmarkRemovals = Array.from(new Set([
    ...extractQuestionIdArray(localData.daBookmarkRemovals),
    ...extractQuestionIdArray(cloudData.da_bookmark_removals),
  ]));
  const mergedIsroBookmarkRemovals = Array.from(new Set([
    ...extractQuestionIdArray(localData.isroBookmarkRemovals),
    ...extractQuestionIdArray(cloudData.isro_bookmark_removals || cloudData.progress_records?.isro_bookmark_removals),
  ]));
  const mergedUgcnetBookmarkRemovals = Array.from(new Set([
    ...extractQuestionIdArray(localData.ugcnetBookmarkRemovals),
    ...extractQuestionIdArray(cloudData.ugcnet_bookmark_removals || cloudData.progress_records?.ugcnet_bookmark_removals),
  ]));

  // ── Bookmarks — union MINUS removals ─────────────────────────────────────────
  // First compute the raw union (unchanged additive behaviour for all normal IDs),
  // then subtract the removal tombstones so explicitly unbookmarked IDs are excluded.
  const bookmarkRemovalSet = new Set(mergedBookmarkRemovals);
  const mergedBookmarks = Array.from(new Set([
    ...extractQuestionIdArray(localData.bookmarks),
    ...extractQuestionIdArray(cloudData.bookmarks),
  ])).filter(id => !bookmarkRemovalSet.has(id));

  const mergedNotes = mergeNotes(localData.notes, cloudData.notes);

  // ── Solved Questions: LWW-Element-Set CRDT ──────────────────────────────────
  // CSE / IT Solved Questions
  const cseLww = mergeLwwElementSet(
    localData.solved,
    cloudData.solved_questions,
    localData.solvedRemovals,
    cloudData.solved_removals || cloudData.progress_records?.solved_removals,
    localData.solvedTimestamps,
    cloudData.solved_timestamps || cloudData.progress_records?.solved_timestamps
  );
  const mergedSolved = cseLww.mergedSolved;
  const mergedSolvedRemovals = cseLww.mergedRemovals;
  const mergedSolvedTimestamps = cseLww.mergedTimestamps;

  const cloudProgress = normalizeCloudProgress(cloudData.progress_records);
  const cloudAptitudeSolvedIds = [
    ...extractQuestionIdArray(cloudData.aptitude_solved),
    ...extractQuestionIdArray(cloudProgress.aptitude_solved),
  ];
  const cloudAptitudeBookmarkIds = [
    ...extractQuestionIdArray(cloudData.aptitude_bookmarks),
    ...extractQuestionIdArray(cloudProgress.aptitude_bookmarks),
  ];

  // General Aptitude Solved Questions
  const aptitudeLww = mergeLwwElementSet(
    localData.aptitudeSolved,
    cloudAptitudeSolvedIds,
    localData.aptitudeSolvedRemovals,
    cloudData.aptitude_solved_removals || cloudData.progress_records?.aptitude_solved_removals,
    localData.aptitudeSolvedTimestamps,
    cloudData.aptitude_solved_timestamps || cloudData.progress_records?.aptitude_solved_timestamps
  );
  const mergedAptitudeSolved = aptitudeLww.mergedSolved;
  const mergedAptitudeSolvedRemovals = aptitudeLww.mergedRemovals;
  const mergedAptitudeSolvedTimestamps = aptitudeLww.mergedTimestamps;

  // Aptitude bookmarks — subtract aptitude removal tombstones
  const aptitudeBookmarkRemovalSet = new Set(mergedAptitudeBookmarkRemovals);
  const mergedAptitudeBookmarks = Array.from(new Set([
    ...extractQuestionIdArray(localData.aptitudeBookmarks),
    ...extractQuestionIdArray(cloudAptitudeBookmarkIds),
  ])).filter(id => !aptitudeBookmarkRemovalSet.has(id));

  const mergedMockHistoryRemovals = Array.from(new Set([
    ...extractQuestionIdArray(localData.mockHistoryRemovals),
    ...extractQuestionIdArray(cloudData.mock_history_removals || cloudData.progress_records?.mock_history_removals),
  ])).sort().slice(-1000);

  const mergedMockHistory = mergeMockHistory(
    localData.mockHistory,
    cloudData.mock_history,
    mergedMockHistoryRemovals
  );
  const mergedProgress = mergeProgressRecords(localData.progress, cloudProgress.standard);
  const mergedAptitudeProgress = mergeProgressRecords(
    localData.aptitudeProgress,
    cloudProgress.aptitude
  );
  const cloudDaSolvedIds = [
    ...extractQuestionIdArray(cloudData.da_solved),
    ...extractQuestionIdArray(cloudProgress.da_solved),
  ];
  const cloudDaBookmarkIds = [
    ...extractQuestionIdArray(cloudData.da_bookmarks),
    ...extractQuestionIdArray(cloudProgress.da_bookmarks),
  ];

  // GATE DA Solved Questions
  const daLww = mergeLwwElementSet(
    localData.daSolved,
    cloudDaSolvedIds,
    localData.daSolvedRemovals,
    cloudData.da_solved_removals || cloudData.progress_records?.da_solved_removals,
    localData.daSolvedTimestamps,
    cloudData.da_solved_timestamps || cloudData.progress_records?.da_solved_timestamps
  );
  const mergedDaSolved = daLww.mergedSolved;
  const mergedDaSolvedRemovals = daLww.mergedRemovals;
  const mergedDaSolvedTimestamps = daLww.mergedTimestamps;

  // DA bookmarks — subtract DA removal tombstones
  const daBookmarkRemovalSet = new Set(mergedDaBookmarkRemovals);
  const mergedDaBookmarks = Array.from(new Set([
    ...extractQuestionIdArray(localData.daBookmarks),
    ...extractQuestionIdArray(cloudDaBookmarkIds),
  ])).filter(id => !daBookmarkRemovalSet.has(id));

  const cloudIsroSolvedIds = [
    ...extractQuestionIdArray(cloudData.isro_solved),
    ...extractQuestionIdArray(cloudProgress.isro_solved),
  ];
  const cloudIsroBookmarkIds = [
    ...extractQuestionIdArray(cloudData.isro_bookmarks),
    ...extractQuestionIdArray(cloudProgress.isro_bookmarks),
  ];

  // ISRO solved questions use the same LWW solve/unsolve set as other tracks.
  const isroLww = mergeLwwElementSet(
    localData.isroSolved,
    cloudIsroSolvedIds,
    localData.isroSolvedRemovals,
    cloudData.isro_solved_removals || cloudData.progress_records?.isro_solved_removals,
    localData.isroSolvedTimestamps,
    cloudData.isro_solved_timestamps || cloudData.progress_records?.isro_solved_timestamps
  );
  const mergedIsroSolved = isroLww.mergedSolved;
  const mergedIsroSolvedRemovals = isroLww.mergedRemovals;
  const mergedIsroSolvedTimestamps = isroLww.mergedTimestamps;

  // ISRO bookmarks are a union with explicit unbookmark tombstones subtracted.
  const isroBookmarkRemovalSet = new Set(mergedIsroBookmarkRemovals);
  const mergedIsroBookmarks = Array.from(new Set([
    ...extractQuestionIdArray(localData.isroBookmarks),
    ...extractQuestionIdArray(cloudIsroBookmarkIds),
  ])).filter(id => !isroBookmarkRemovalSet.has(id));

  const cloudDaProgress = cloudData.progress_records?.da || cloudProgress.da || {};
  const mergedDaProgress = mergeProgressRecords(localData.daProgress, cloudDaProgress);
  const mergedIsroProgress = mergeProgressRecords(localData.isroProgress, cloudProgress.isro);

  const cloudUgcnetSolvedIds = [
    ...extractQuestionIdArray(cloudData.ugcnet_solved),
    ...extractQuestionIdArray(cloudProgress.ugcnet_solved),
  ];
  const cloudUgcnetBookmarkIds = [
    ...extractQuestionIdArray(cloudData.ugcnet_bookmarks),
    ...extractQuestionIdArray(cloudProgress.ugcnet_bookmarks),
  ];

  const ugcnetLww = mergeLwwElementSet(
    localData.ugcnetSolved,
    cloudUgcnetSolvedIds,
    localData.ugcnetSolvedRemovals,
    cloudData.ugcnet_solved_removals || cloudData.progress_records?.ugcnet_solved_removals,
    localData.ugcnetSolvedTimestamps,
    cloudData.ugcnet_solved_timestamps || cloudData.progress_records?.ugcnet_solved_timestamps
  );
  const mergedUgcnetSolved = ugcnetLww.mergedSolved;
  const mergedUgcnetSolvedRemovals = ugcnetLww.mergedRemovals;
  const mergedUgcnetSolvedTimestamps = ugcnetLww.mergedTimestamps;

  const ugcnetBookmarkRemovalSet = new Set(mergedUgcnetBookmarkRemovals);
  const mergedUgcnetBookmarks = Array.from(new Set([
    ...extractQuestionIdArray(localData.ugcnetBookmarks),
    ...extractQuestionIdArray(cloudUgcnetBookmarkIds),
  ])).filter(id => !ugcnetBookmarkRemovalSet.has(id));

  const mergedUgcnetProgress = mergeProgressRecords(localData.ugcnetProgress, cloudProgress.ugcnet);

  const mergedStreakFreeze = mergeStreakFreeze(
    localData.streakFreeze,
    cloudProgress.streak_freeze || cloudData.streak_freeze
  );

  const progressRecords = {
    standard: mergedProgress,
    aptitude: mergedAptitudeProgress,
    da: mergedDaProgress,
    isro: mergedIsroProgress,
    ugcnet: mergedUgcnetProgress,
    streak_freeze: mergedStreakFreeze,
  };

  return {
    bookmarks: mergedBookmarks,
    bookmark_removals: mergedBookmarkRemovals,
    notes: mergedNotes,
    solved_questions: mergedSolved,
    solved_removals: mergedSolvedRemovals,
    solved_timestamps: mergedSolvedTimestamps,
    aptitude_solved: mergedAptitudeSolved,
    aptitude_solved_removals: mergedAptitudeSolvedRemovals,
    aptitude_solved_timestamps: mergedAptitudeSolvedTimestamps,
    aptitude_bookmarks: mergedAptitudeBookmarks,
    aptitude_bookmark_removals: mergedAptitudeBookmarkRemovals,
    da_solved: mergedDaSolved,
    da_solved_removals: mergedDaSolvedRemovals,
    da_solved_timestamps: mergedDaSolvedTimestamps,
    da_bookmarks: mergedDaBookmarks,
    da_bookmark_removals: mergedDaBookmarkRemovals,
    isro_solved: mergedIsroSolved,
    isro_solved_removals: mergedIsroSolvedRemovals,
    isro_solved_timestamps: mergedIsroSolvedTimestamps,
    isro_bookmarks: mergedIsroBookmarks,
    isro_bookmark_removals: mergedIsroBookmarkRemovals,
    ugcnet_solved: mergedUgcnetSolved,
    ugcnet_solved_removals: mergedUgcnetSolvedRemovals,
    ugcnet_solved_timestamps: mergedUgcnetSolvedTimestamps,
    ugcnet_bookmarks: mergedUgcnetBookmarks,
    ugcnet_bookmark_removals: mergedUgcnetBookmarkRemovals,
    mock_history: mergedMockHistory,
    mock_history_removals: mergedMockHistoryRemovals,
    progress_records: progressRecords,
    streakFreeze: mergedStreakFreeze,
  };
}

/**
 * Main Entry Point: Synchronizes local student progress with Supabase.
 *
 * @param {string} userId - The Supabase user UUID.
 * @returns {Promise<{ success: boolean, data?: any, error?: any }>}
 */
export async function syncUserData(userId, options = {}) {
  if (!supabase || !userId) {
    return { success: false, reason: "Supabase or User ID missing" };
  }

  const {
    force = false,
    forcePush = false,
    shouldSampleSuccess = defaultSyncLogSampler,
  } = options;

  const meta = getSyncMeta();
  const progressDirty = force || isProgressDirty(meta);
  const trackerDirty = force || isTrackerDirty(meta);

  if (!progressDirty && !trackerDirty) {
    return {
      success: true,
      skipped: true,
      reason: "No local changes pending sync",
      progressSkipped: true,
      trackerSkipped: true,
    };
  }

  let merged = null;
  let progressSkipped = !progressDirty;

  if (progressDirty) {
    try {
      const isLocalProgressDirty = isProgressDirty(meta);
      const canProbeProgress =
        !isLocalProgressDirty &&
        !forcePush &&
        meta.lastKnownRemoteProgressUserId === userId &&
        Boolean(meta.lastKnownRemoteProgressSyncedAt);

      if (canProbeProgress) {
        const probe = await probeRemoteLastSyncedAt("user_progress", userId);
        if (probe.ok && probe.lastSyncedAt && timestampsMatch(probe.lastSyncedAt, meta.lastKnownRemoteProgressSyncedAt)) {
          progressSkipped = true;
          markProgressSyncSuccess(new Date().toISOString(), {
            userId,
            lastSyncedAt: probe.lastSyncedAt,
          });
        }
      }

      if (!progressSkipped) {
      // 1. Take a local pre-merge backup snapshot first
      createPreMergeSnapshot();

      // 2. Read local data from browser storage
      const localData = readLocalData();

      // 3. Fetch user's existing progress record from Supabase
      // Using maybeSingle() returns { data: null, error: null } if row does not exist, avoiding HTTP 406 (PGRST116)
      const progressQuery = supabase
        .from("user_progress")
        .select("*")
        .eq("user_id", userId);
      const { data: cloudRow, error: fetchErr } = typeof progressQuery.maybeSingle === "function"
        ? await progressQuery.maybeSingle()
        : await progressQuery.single();

      if (fetchErr && fetchErr.code !== "PGRST116") {
        // PGRST116 is "Row not found" — expected for new users (preserved for fallback compatibility)
        console.error("[CloudSync] Fetch cloud error:", fetchErr);
        try {
          await supabase.from("sync_log").insert(
            buildBoundedSyncLogEntry({
              userId,
              action: "sync_failed",
              payloadSnapshot: {
                stage: "fetch",
                error: fetchErr.message || String(fetchErr),
                errorCode: fetchErr.code || null,
              },
            })
          );
        } catch {}
        return { success: false, error: fetchErr };
      }

      const cloudData = cloudRow || {
        bookmarks: [],
        notes: {},
        solved_questions: [],
        solved_removals: {},
        solved_timestamps: {},
        aptitude_solved: [],
        aptitude_solved_removals: {},
        aptitude_solved_timestamps: {},
        aptitude_bookmarks: [],
        da_solved: [],
        da_solved_removals: {},
        da_solved_timestamps: {},
        da_bookmarks: [],
        isro_solved: [],
        isro_solved_removals: {},
        isro_solved_timestamps: {},
        isro_bookmarks: [],
        isro_bookmark_removals: [],
        ugcnet_solved: [],
        ugcnet_solved_removals: {},
        ugcnet_solved_timestamps: {},
        ugcnet_bookmarks: [],
        ugcnet_bookmark_removals: [],
        mock_history: [],
        mock_history_removals: [],
        progress_records: { standard: {}, aptitude: {}, da: {}, isro: {}, ugcnet: {} },
      };

      // 4. Run the Additive Union-Merge Algorithm (with LWW-Element-Set for Solved)
      merged = unionMergeData(localData, cloudData);

      // 5. Save the merged data back to Supabase
      // Phase 1 (Task 1.2): Read-Only Pull Optimization
      // If cloudRow exists and local progress is clean, skip the upsert (POST).
      // The cloud already has all our data; local storage only needed to pull new items from other devices!
      const shouldUpsertProgress = !cloudRow || isLocalProgressDirty || Boolean(forcePush);
      const nextProgressSyncedAt = new Date().toISOString();

      if (shouldUpsertProgress) {
        // Tier 1: Full payload matching live supabase/db-schema contract (including solved & bookmark removals)
        const upsertPayload = {
          user_id: userId,
          bookmarks: merged.bookmarks,
          bookmark_removals: merged.bookmark_removals,
          notes: merged.notes,
          solved_questions: merged.solved_questions,
          solved_removals: merged.solved_removals,
          solved_timestamps: merged.solved_timestamps,
          aptitude_solved: merged.aptitude_solved,
          aptitude_solved_removals: merged.aptitude_solved_removals,
          aptitude_solved_timestamps: merged.aptitude_solved_timestamps,
          aptitude_bookmarks: merged.aptitude_bookmarks,
          aptitude_bookmark_removals: merged.aptitude_bookmark_removals,
          da_solved: merged.da_solved,
          da_solved_removals: merged.da_solved_removals,
          da_solved_timestamps: merged.da_solved_timestamps,
          da_bookmarks: merged.da_bookmarks,
          da_bookmark_removals: merged.da_bookmark_removals,
          isro_solved: merged.isro_solved,
          isro_solved_removals: merged.isro_solved_removals,
          isro_solved_timestamps: merged.isro_solved_timestamps,
          isro_bookmarks: merged.isro_bookmarks,
          isro_bookmark_removals: merged.isro_bookmark_removals,
          ugcnet_solved: merged.ugcnet_solved,
          ugcnet_solved_removals: merged.ugcnet_solved_removals,
          ugcnet_solved_timestamps: merged.ugcnet_solved_timestamps,
          ugcnet_bookmarks: merged.ugcnet_bookmarks,
          ugcnet_bookmark_removals: merged.ugcnet_bookmark_removals,
          mock_history: merged.mock_history,
          mock_history_removals: merged.mock_history_removals,
          progress_records: merged.progress_records,
          data_version: 1,
          last_synced_at: nextProgressSyncedAt,
        };

        let { error: upsertErr } = await supabase.from("user_progress").upsert(upsertPayload);

        // Resilient fallback: Tier 2 (only for legacy missing-column errors, never CHECK constraint violations 23514)
        if (upsertErr && upsertErr.code !== "23514") {
          console.warn("[CloudSync] Initial upsert error, attempting Tier 2 fallback (preserving Aptitude columns):", upsertErr);
          const fallbackPayload = {
            user_id: userId,
            bookmarks: merged.bookmarks,
            bookmark_removals: merged.bookmark_removals,
            notes: merged.notes,
            solved_questions: merged.solved_questions,
            solved_removals: merged.solved_removals,
            solved_timestamps: merged.solved_timestamps,
            aptitude_solved: merged.aptitude_solved,
            aptitude_solved_removals: merged.aptitude_solved_removals,
            aptitude_solved_timestamps: merged.aptitude_solved_timestamps,
            aptitude_bookmarks: merged.aptitude_bookmarks,
            aptitude_bookmark_removals: merged.aptitude_bookmark_removals,
            mock_history: merged.mock_history,
            progress_records: {
              ...merged.progress_records,
              da_solved: merged.da_solved,
              da_solved_removals: merged.da_solved_removals,
              da_solved_timestamps: merged.da_solved_timestamps,
              da_bookmarks: merged.da_bookmarks,
              da_bookmark_removals: merged.da_bookmark_removals,
              isro_solved: merged.isro_solved,
              isro_solved_removals: merged.isro_solved_removals,
              isro_solved_timestamps: merged.isro_solved_timestamps,
              isro_bookmarks: merged.isro_bookmarks,
              isro_bookmark_removals: merged.isro_bookmark_removals,
              ugcnet_solved: merged.ugcnet_solved,
              ugcnet_solved_removals: merged.ugcnet_solved_removals,
              ugcnet_solved_timestamps: merged.ugcnet_solved_timestamps,
              ugcnet_bookmarks: merged.ugcnet_bookmarks,
              ugcnet_bookmark_removals: merged.ugcnet_bookmark_removals,
              mock_history_removals: merged.mock_history_removals,
            },
            data_version: 1,
            last_synced_at: new Date().toISOString(),
          };
          const fallbackResult = await supabase.from("user_progress").upsert(fallbackPayload);
          upsertErr = fallbackResult.error;

          // Resilient fallback: Tier 3 (if even aptitude columns or new removals are missing on a minimal legacy schema, embed all in progress_records)
          if (upsertErr && upsertErr.code !== "23514") {
            console.warn("[CloudSync] Tier 2 upsert error, attempting Tier 3 core baseline fallback:", upsertErr);
            const coreBaselinePayload = {
              user_id: userId,
              bookmarks: merged.bookmarks,
              notes: merged.notes,
              solved_questions: merged.solved_questions,
              mock_history: merged.mock_history,
              progress_records: {
                ...merged.progress_records,
                solved_removals: merged.solved_removals,
                solved_timestamps: merged.solved_timestamps,
                aptitude_solved: merged.aptitude_solved,
                aptitude_solved_removals: merged.aptitude_solved_removals,
                aptitude_solved_timestamps: merged.aptitude_solved_timestamps,
                aptitude_bookmarks: merged.aptitude_bookmarks,
                aptitude_bookmark_removals: merged.aptitude_bookmark_removals,
                da_solved: merged.da_solved,
                da_solved_removals: merged.da_solved_removals,
                da_solved_timestamps: merged.da_solved_timestamps,
                da_bookmarks: merged.da_bookmarks,
                da_bookmark_removals: merged.da_bookmark_removals,
                isro_solved: merged.isro_solved,
                isro_solved_removals: merged.isro_solved_removals,
                isro_solved_timestamps: merged.isro_solved_timestamps,
                isro_bookmarks: merged.isro_bookmarks,
                isro_bookmark_removals: merged.isro_bookmark_removals,
                ugcnet_solved: merged.ugcnet_solved,
                ugcnet_solved_removals: merged.ugcnet_solved_removals,
                ugcnet_solved_timestamps: merged.ugcnet_solved_timestamps,
                ugcnet_bookmarks: merged.ugcnet_bookmarks,
                ugcnet_bookmark_removals: merged.ugcnet_bookmark_removals,
                mock_history_removals: merged.mock_history_removals,
              },
              data_version: 1,
              last_synced_at: new Date().toISOString(),
            };
            const coreResult = await supabase.from("user_progress").upsert(coreBaselinePayload);
            upsertErr = coreResult.error;
          }
        }

        if (upsertErr) {
          console.error("[CloudSync] Upsert error:", upsertErr);
          try {
            await supabase.from("sync_log").insert(
              buildBoundedSyncLogEntry({
                userId,
                action: "sync_failed",
                payloadSnapshot: {
                  stage: "upsert",
                  error: upsertErr.message || String(upsertErr),
                  errorCode: upsertErr.code || null,
                },
              })
            );
          } catch {}

          // Still hydrate localStorage with the additive/LWW merged cloud data when a remote row exists,
          // so cleared browsers recover immediately even if the cloud writeback is blocked (e.g. 23514 or offline).
          // Do NOT mark sync success or clear the offline queue.
          let hydratedLocally = false;
          let partialWrite = false;
          if (cloudRow) {
            const hydrateResult = persistMergedProgressLocally(merged);
            hydratedLocally = hydrateResult.ok || hydrateResult.partialWrite;
            partialWrite = hydrateResult.partialWrite;
            if (!hydrateResult.ok) {
              console.warn("[CloudSync] Local hydration after upsert error was incomplete:", hydrateResult.firstFailure);
            }
          }
          return {
            success: false,
            error: upsertErr,
            hydratedLocally,
            ...(partialWrite ? { partialWrite: true } : {}),
          };
        }

        // Progress sync succeeded: update lastSuccessfulProgressSync
        markProgressSyncSuccess(new Date().toISOString(), {
          userId,
          lastSyncedAt: nextProgressSyncedAt,
        });

        // 6. Record audit log in `sync_log` table
        // First login merge: ALWAYS insert (100%)
        // Routine incremental: Sampled (~1% or per shouldSampleSuccess)
        const isFirstLogin = !cloudRow;
        const shouldLog = isFirstLogin || (typeof shouldSampleSuccess === "function" ? shouldSampleSuccess() : false);
        if (shouldLog) {
          try {
            await supabase.from("sync_log").insert(
              buildBoundedSyncLogEntry({
                userId,
                action: isFirstLogin ? "first_login_merge" : "incremental_sync",
                payloadSnapshot: {
                  summaryVersion:        1,
                  solvedCount:           (merged.solved_questions || []).length,
                  bookmarkCount:         (merged.bookmarks || []).length,
                  notesCount:            Object.keys(merged.notes || {}).length,
                  mockCount:             (merged.mock_history || []).length,
                  standardProgressCount: Object.keys(merged.progress_records?.standard || {}).length,
                  aptitudeProgressCount: Object.keys(merged.progress_records?.aptitude || {}).length,
                  daProgressCount:       Object.keys(merged.progress_records?.da || {}).length,
                  isroProgressCount:     Object.keys(merged.progress_records?.isro || {}).length,
                  ugcnetProgressCount:   Object.keys(merged.progress_records?.ugcnet || {}).length,
                },
              })
            );
          } catch (logErr) {
            console.warn("[CloudSync] Audit log insert warning:", logErr);
          }
        }
      } else {
        // Read-only pull succeeded: update lastSuccessfulProgressSync without writing to DB
        markProgressSyncSuccess(new Date().toISOString(), cloudRow?.last_synced_at
          ? { userId, lastSyncedAt: cloudRow.last_synced_at }
          : null);
      }


      // 7. Update local localStorage with merged data (critical IDs first, quota-safe recovery)
      const persistResult = persistMergedProgressLocally(merged);
      if (!persistResult.ok) {
        console.warn("[CloudSync] Failed to persist merged progress locally:", persistResult.firstFailure);
        return {
          success: false,
          error: persistResult.firstFailure?.error || new Error("Failed to save synced progress locally."),
          reason: persistResult.firstFailure?.reason || "write_failed",
          partialWrite: persistResult.partialWrite,
        };
      }

      // 8. Flush offline queue
      clearSyncQueue();
      } // end if (!progressSkipped)
    } catch (err) {
      console.error("[CloudSync] Unexpected error during sync:", err);
      return { success: false, error: err };
    }
  }

  // 9. Sync Preparation Tracker Data (only if tracker is dirty)
  let trackerResult = null;
  if (trackerDirty) {
    try {
      trackerResult = await syncTrackerData(userId, options);
    } catch (trackerSyncErr) {
      console.warn("[CloudSync] Tracker sync non-fatal error:", trackerSyncErr);
    }
  }

  const trackerSuccess = trackerResult ? trackerResult.success : true;
  return {
    success: trackerSuccess,
    data: merged,
    progressSkipped,
    trackerSkipped: !trackerDirty || Boolean(trackerResult?.skipped),
    trackerResult,
  };
}

/**
 * Returns the last-mutation timestamp of a theory record in epoch milliseconds.
 * Records written before `updatedAt` existed fall back to `completedAt` (and then to 0).
 */
export function getTheoryRecordTimestamp(record) {
  const raw = record?.updatedAt || record?.completedAt;
  const time = raw ? new Date(raw).getTime() : 0;
  return Number.isFinite(time) ? time : 0;
}

/**
 * Merges theory status records with per-node Last-Write-Wins.
 *
 * Theory completion is reversible, so the merge must never re-apply a remote `true` over a newer
 * local `false` (that is what made unchecks/resets snap back to 100% after a refresh).
 * Ties are resolved in favour of the local record; missing local timestamps therefore keep the
 * user's on-device state instead of discarding it.
 */
export function mergeTrackerTheory(localTheory = {}, cloudTheory = {}) {
  const local = localTheory && typeof localTheory === "object" ? localTheory : {};
  const cloud = cloudTheory && typeof cloudTheory === "object" ? cloudTheory : {};
  const allTopicIds = new Set([
    ...safeObjectKeys(local),
    ...safeObjectKeys(cloud),
  ].filter(isSafeObjectKey));
  const merged = {};

  for (const topicId of allTopicIds) {
    const l = local[topicId];
    const c = cloud[topicId];

    if (!l) {
      merged[topicId] = c;
      continue;
    }
    if (!c) {
      merged[topicId] = l;
      continue;
    }

    const localTime = getTheoryRecordTimestamp(l);
    const cloudTime = getTheoryRecordTimestamp(c);
    merged[topicId] = localTime >= cloudTime ? l : c;
  }

  return merged;
}

/**
 * Merges topic notes using Last-Write-Wins (LWW) with tombstones.
 */
export function mergeTrackerNotes(localNotes = {}, cloudNotes = {}) {
  const local = localNotes && typeof localNotes === "object" ? localNotes : {};
  const cloud = cloudNotes && typeof cloudNotes === "object" ? cloudNotes : {};
  const allTopicIds = new Set([
    ...safeObjectKeys(local),
    ...safeObjectKeys(cloud),
  ].filter(isSafeObjectKey));
  const merged = {};

  for (const topicId of allTopicIds) {
    const l = local[topicId];
    const c = cloud[topicId];

    if (l && c) {
      const lTime = new Date(l.updatedAt || 0).getTime();
      const cTime = new Date(c.updatedAt || 0).getTime();
      merged[topicId] = lTime >= cTime ? l : c;
    } else {
      merged[topicId] = l || c;
    }
  }

  return merged;
}

/**
 * Merges bounded revision summaries with local revision history.
 */
export function mergeTrackerRevisionsSummary(localRevisions = {}, cloudRevisionsSummary = {}) {
  const local = localRevisions && typeof localRevisions === "object" ? localRevisions : {};
  const cloud = cloudRevisionsSummary && typeof cloudRevisionsSummary === "object" ? cloudRevisionsSummary : {};
  const allTopicIds = new Set([
    ...safeObjectKeys(local),
    ...safeObjectKeys(cloud),
  ].filter(isSafeObjectKey));
  const mergedCloudSummaries = {};

  for (const topicId of allTopicIds) {
    const localEvents = Array.isArray(local[topicId]) ? local[topicId] : [];
    const cloudSummary = cloud[topicId] || null;
    mergedCloudSummaries[topicId] = mergeSyncedRevisionSummary(localEvents, cloudSummary);
  }

  return mergedCloudSummaries;
}

/**
 * Merges tracker preferences using Last-Write-Wins.
 */
export function mergeTrackerPreferences(localPrefs = {}, cloudPrefs = {}) {
  const lTime = new Date(localPrefs?.updatedAt || 0).getTime();
  const cTime = new Date(cloudPrefs?.updated_at || cloudPrefs?.updatedAt || 0).getTime();

  if (cTime > lTime) {
    return {
      activeTrack: cloudPrefs.active_track || localPrefs.activeTrack || "cse",
      examDateCse: cloudPrefs.exam_date_cse || localPrefs.examDateCse || "2027-02-06",
      examDateDa: cloudPrefs.exam_date_da || localPrefs.examDateDa || "2027-02-07",
      countdownDisplayMode: cloudPrefs.countdown_display_mode || localPrefs.countdownDisplayMode || "hero",
      showCountdownWidget: cloudPrefs.show_countdown_widget !== undefined ? cloudPrefs.show_countdown_widget : (localPrefs.showCountdownWidget !== undefined ? localPrefs.showCountdownWidget : true),
      updatedAt: cloudPrefs.updated_at || new Date().toISOString(),
    };
  }

  return localPrefs;
}

/**
 * Synchronizes local Preparation Tracker data (CSE + DA) with Supabase user_tracker table.
 *
 * @param {string} userId - The Supabase user UUID.
 * @returns {Promise<{ success: boolean, data?: any, error?: any }>}
 */
export async function syncTrackerData(userId, options = {}) {
  if (!supabase || !userId) {
    return { success: false, reason: "Supabase or User ID missing" };
  }

  const { forcePush = false } = options;
  const syncMeta = getSyncMeta();
  const isLocalTrackerDirty = isTrackerDirty(syncMeta);

  try {
    if (
      !isLocalTrackerDirty &&
      !forcePush &&
      syncMeta.lastKnownRemoteTrackerUserId === userId &&
      Boolean(syncMeta.lastKnownRemoteTrackerSyncedAt)
    ) {
      const probe = await probeRemoteLastSyncedAt("user_tracker", userId);
      if (probe.ok && probe.lastSyncedAt && timestampsMatch(probe.lastSyncedAt, syncMeta.lastKnownRemoteTrackerSyncedAt)) {
        markTrackerSyncSuccess(new Date().toISOString(), {
          userId,
          lastSyncedAt: probe.lastSyncedAt,
        });
        return { success: true, skipped: true };
      }
    }
    let localCse = { theory: {}, revisions: {}, notes: {}, dataVersion: 1, updatedAt: new Date().toISOString() };
    let localDa = { theory: {}, revisions: {}, notes: {}, dataVersion: 1, updatedAt: new Date().toISOString() };
    let localPrefs = {
      activeTrack: "cse",
      examDateCse: "2027-02-06",
      examDateDa: "2027-02-07",
      countdownDisplayMode: "hero",
      showCountdownWidget: true,
      updatedAt: new Date().toISOString(),
    };

    try {
      const rawCse = localStorage.getItem(LOCAL_STORAGE_KEYS.trackerCse);
      if (rawCse) localCse = JSON.parse(rawCse);
    } catch {}

    try {
      const rawDa = localStorage.getItem(LOCAL_STORAGE_KEYS.trackerDa);
      if (rawDa) localDa = JSON.parse(rawDa);
    } catch {}

    try {
      const rawPrefs = localStorage.getItem(LOCAL_STORAGE_KEYS.trackerPrefs);
      if (rawPrefs) localPrefs = JSON.parse(rawPrefs);
    } catch {}

    // Fetch remote user_tracker row
    // Using maybeSingle() returns { data: null, error: null } if row does not exist, avoiding HTTP 406 (PGRST116)
    const trackerQuery = supabase
      .from("user_tracker")
      .select("*")
      .eq("user_id", userId);
    const { data: cloudRow, error: fetchErr } = typeof trackerQuery.maybeSingle === "function"
      ? await trackerQuery.maybeSingle()
      : await trackerQuery.single();

    if (fetchErr && fetchErr.code !== "PGRST116") {
      // If table doesn't exist yet or connection fails, log warning and exit gracefully
      console.warn("[CloudSync] user_tracker fetch error:", fetchErr);
      return { success: false, error: fetchErr };
    }

    const cloudData = cloudRow || {
      active_track: localPrefs.activeTrack,
      exam_date_cse: localPrefs.examDateCse,
      exam_date_da: localPrefs.examDateDa,
      countdown_display_mode: localPrefs.countdownDisplayMode,
      show_countdown_widget: localPrefs.showCountdownWidget,
      cse_theory: {},
      cse_revisions: {},
      cse_notes: {},
      da_theory: {},
      da_revisions: {},
      da_notes: {},
      updated_at: new Date(0).toISOString(),
    };

    // 1. Merge Theory
    const mergedCseTheory = mergeTrackerTheory(localCse.theory, cloudData.cse_theory);
    const mergedDaTheory = mergeTrackerTheory(localDa.theory, cloudData.da_theory);

    // 2. Merge Notes (LWW + tombstones)
    const mergedCseNotes = mergeTrackerNotes(localCse.notes, cloudData.cse_notes);
    const mergedDaNotes = mergeTrackerNotes(localDa.notes, cloudData.da_notes);

    // 3. Merge Bounded Revision Summaries
    const mergedCseRevisionsSummary = mergeTrackerRevisionsSummary(localCse.revisions, cloudData.cse_revisions);
    const mergedDaRevisionsSummary = mergeTrackerRevisionsSummary(localDa.revisions, cloudData.da_revisions);

    // 4. Merge Preferences
    const mergedPrefs = mergeTrackerPreferences(localPrefs, cloudData);

    // Write merged state to localStorage
    const nextLocalCse = {
      ...localCse,
      theory: mergedCseTheory,
      notes: mergedCseNotes,
      updatedAt: new Date().toISOString(),
    };
    const nextLocalDa = {
      ...localDa,
      theory: mergedDaTheory,
      notes: mergedDaNotes,
      updatedAt: new Date().toISOString(),
    };

    localStorage.setItem(LOCAL_STORAGE_KEYS.trackerCse, JSON.stringify(nextLocalCse));
    localStorage.setItem(LOCAL_STORAGE_KEYS.trackerDa, JSON.stringify(nextLocalDa));
    localStorage.setItem(LOCAL_STORAGE_KEYS.trackerPrefs, JSON.stringify(mergedPrefs));

    // Upsert merged summary back to Supabase
    // Phase 1 (Task 1.2 & 1.3): Read-Only Pull Optimization for Tracker
    const shouldUpsertTracker = !cloudRow || isLocalTrackerDirty || Boolean(forcePush);
    const nextTrackerSyncedAt = new Date().toISOString();

    let upsertErr = null;
    let trackerUpsertPayload = cloudData;

    if (shouldUpsertTracker) {
      trackerUpsertPayload = {
        user_id: userId,
        ...normalizeTrackerScalarPrefs(mergedPrefs),
        cse_theory: mergedCseTheory,
        cse_revisions: mergedCseRevisionsSummary,
        cse_notes: mergedCseNotes,
        da_theory: mergedDaTheory,
        da_revisions: mergedDaRevisionsSummary,
        da_notes: mergedDaNotes,
        data_version: 1,
        last_synced_at: nextTrackerSyncedAt,
      };

      const res = await supabase.from("user_tracker").upsert(trackerUpsertPayload);
      upsertErr = res.error;
      if (upsertErr) {
        console.warn("[CloudSync] user_tracker upsert warning:", upsertErr);
      } else {
        markTrackerSyncSuccess(new Date().toISOString(), {
          userId,
          lastSyncedAt: nextTrackerSyncedAt,
        });
      }
    } else {
      // Read-only pull: remote tracker row already ingested into localStorage
      markTrackerSyncSuccess(new Date().toISOString(), cloudRow?.last_synced_at
        ? { userId, lastSyncedAt: cloudRow.last_synced_at }
        : null);
    }

    return { success: !upsertErr, data: shouldUpsertTracker ? trackerUpsertPayload : cloudData };
  } catch (trackerErr) {
    console.error("[CloudSync] Unexpected error during tracker sync:", trackerErr);
    return { success: false, error: trackerErr };
  }
}

/**
 * Manual sync helper triggered from UserProfileHub or manual sync buttons.
 * Syncs user progress and user tracker data with forced push semantics.
 */
export async function manualSyncWithCloud(userId, options = {}) {
  if (!userId) {
    return { success: true, message: "Guest mode: local progress safely stored." };
  }
  const [progressResult, trackerResult] = await Promise.all([
    syncUserData(userId, { force: true, forcePush: true, ...options }),
    syncTrackerData(userId, { force: true, forcePush: true, ...options }),
  ]);
  const success = Boolean(progressResult?.success && trackerResult?.success);
  return {
    success,
    progress: progressResult,
    tracker: trackerResult,
  };
}

