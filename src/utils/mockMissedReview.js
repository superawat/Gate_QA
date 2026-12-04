export const MOCK_MISSED_REVIEW_KEY = "gateqa_mock_missed_review_v1";
export const ACTIVE_SESSION_STORAGE_KEY = "gateqa_active_session_v1";
const MAX_REVIEW_AGE_MS = 15 * 60 * 1000;

export const normalizeMissedUidList = (uids = []) => {
  const seen = new Set();
  const ordered = [];
  (Array.isArray(uids) ? uids : []).forEach((rawUid) => {
    const uid = String(rawUid || "").trim();
    if (!uid || seen.has(uid)) return;
    seen.add(uid);
    ordered.push(uid);
  });
  return ordered;
};

/**
 * Persists a missed-question review queue across the isolated /mock -> /practice
 * route boundary and pre-seeds SessionContext's active session storage.
 */
export const writeMockMissedReviewQueue = (
  uids = [],
  storage = typeof window !== "undefined" ? window.sessionStorage : null
) => {
  const ordered = normalizeMissedUidList(uids);
  if (ordered.length === 0) {
    return "";
  }

  if (storage && typeof storage.setItem === "function") {
    try {
      storage.setItem(
        MOCK_MISSED_REVIEW_KEY,
        JSON.stringify({
          uids: ordered,
          initialUid: ordered[0],
          createdAt: Date.now(),
        })
      );
      storage.setItem(
        ACTIVE_SESSION_STORAGE_KEY,
        JSON.stringify({
          mode: "review",
          queue: ordered,
          sourceUids: ordered,
          currentIndex: 0,
        })
      );
    } catch {
      // Ignore storage quota/access errors; SolvePage still opens the first UID
    }
  }

  return ordered[0];
};

const readValidPendingPayload = (
  storage = typeof window !== "undefined" ? window.sessionStorage : null
) => {
  if (!storage || typeof storage.getItem !== "function") {
    return null;
  }
  try {
    const raw = storage.getItem(MOCK_MISSED_REVIEW_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const uids = normalizeMissedUidList(parsed?.uids);
    const createdAt = Number(parsed?.createdAt || 0);
    if (uids.length === 0 || (createdAt > 0 && Date.now() - createdAt > MAX_REVIEW_AGE_MS)) {
      storage.removeItem?.(MOCK_MISSED_REVIEW_KEY);
      return null;
    }
    return { uids, createdAt };
  } catch {
    return null;
  }
};

export const hasPendingMockMissedReview = (
  currentUid = "",
  storage = typeof window !== "undefined" ? window.sessionStorage : null
) => {
  const payload = readValidPendingPayload(storage);
  if (!payload) return false;
  const target = String(currentUid || "").trim();
  return !target || payload.uids.includes(target);
};

export const consumeMockMissedReviewQueue = (
  currentUid = "",
  storage = typeof window !== "undefined" ? window.sessionStorage : null
) => {
  const payload = readValidPendingPayload(storage);
  if (!payload) return null;
  const target = String(currentUid || "").trim();
  if (target && !payload.uids.includes(target)) {
    return null;
  }
  try {
    storage?.removeItem?.(MOCK_MISSED_REVIEW_KEY);
  } catch {
    // Ignore storage removal errors
  }
  return payload.uids;
};

