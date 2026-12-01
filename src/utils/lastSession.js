import { sanitizeInternalRoute, sanitizeInternalSearch } from "./routes";

export const LAST_SESSION_STORAGE_KEY = "gateqa_last_session_v1";

const isBrowser = () => typeof window !== "undefined";

/**
 * Normalises a stored last-session payload.
 *
 * `route` and `exploreSearch` are the only navigable fields, and they can enter
 * the browser from two untrusted-by-default sources: an imported workspace
 * backup (`workspaceFile.importWorkspaceSnapshot`) or a hand-edited
 * `localStorage` entry. Both are passed through the internal-route validators so
 * a stored value can never become an off-site redirect or a `javascript:` URL.
 *
 * @returns a cleaned object, or `null` when the payload is not an object.
 */
export const sanitizeLastSession = (value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const session = { ...value };
  const route = sanitizeInternalRoute(session.route, "");
  const exploreSearch = sanitizeInternalSearch(session.exploreSearch, "");

  if (route) {
    session.route = route;
  } else {
    delete session.route;
  }

  if (exploreSearch) {
    session.exploreSearch = exploreSearch;
  } else {
    delete session.exploreSearch;
  }

  return session;
};

export const readLastSession = () => {
  if (!isBrowser()) {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(LAST_SESSION_STORAGE_KEY);
    if (!raw) {
      return null;
    }

    return sanitizeLastSession(JSON.parse(raw));
  } catch (error) {
    return null;
  }
};

export const writeLastSession = (payload = {}) => {
  if (!isBrowser()) {
    return;
  }

  try {
    const next = {
      v: 1,
      updatedAt: new Date().toISOString(),
      ...payload,
    };
    const route = sanitizeInternalRoute(next.route, "");
    const exploreSearch = sanitizeInternalSearch(next.exploreSearch, "");

    if (route) {
      next.route = route;
    } else {
      delete next.route;
    }

    if (exploreSearch) {
      next.exploreSearch = exploreSearch;
    } else {
      delete next.exploreSearch;
    }

    window.localStorage.setItem(LAST_SESSION_STORAGE_KEY, JSON.stringify(next));
  } catch (error) {
    // ignore storage failures
  }
};
