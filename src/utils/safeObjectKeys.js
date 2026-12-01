/**
 * safeObjectKeys.js
 * -----------------
 * Prototype-key guards for untrusted JSON objects (workspace backups, cloud
 * sync rows, and localStorage values).
 *
 * `JSON.parse('{"__proto__":{"isAdmin":true}}')` creates an OWN `__proto__`
 * data property. Copying such a key into a plain object with `target[key] =
 * value` invokes the inherited `Object.prototype.__proto__` setter, which
 * replaces the target's prototype instead of creating an own property. That
 * makes every later `target.foo` lookup fall through to attacker-controlled
 * data. Anything that copies dynamic keys out of parsed JSON must filter
 * through this module first.
 *
 * See `[LOW / INFO-2]` in `plan/dec_26/1st_dec_security.md`.
 */

export const UNSAFE_OBJECT_KEYS = Object.freeze(["__proto__", "constructor", "prototype"]);

const UNSAFE_KEY_SET = new Set(UNSAFE_OBJECT_KEYS);

/** True when `key` is a non-empty string that is safe to copy onto a plain object. */
export const isSafeObjectKey = (key) => (
  typeof key === "string" && key.length > 0 && !UNSAFE_KEY_SET.has(key)
);

/** True for plain non-array objects (the only shape we copy dynamic keys from). */
export const isPlainRecord = (value) => (
  Boolean(value) && typeof value === "object" && !Array.isArray(value)
);

/** Own keys of `source` excluding prototype-polluting keys. */
export const safeObjectKeys = (source) => (
  isPlainRecord(source) ? Object.keys(source).filter(isSafeObjectKey) : []
);

/** Own [key, value] pairs of `source` excluding prototype-polluting keys. */
export const safeObjectEntries = (source) => (
  safeObjectKeys(source).map((key) => [key, source[key]])
);

/** Shallow copy of `source` that can never carry `__proto__` / `constructor` / `prototype`. */
export const toSafeRecord = (source) => {
  const result = {};
  for (const [key, value] of safeObjectEntries(source)) {
    result[key] = value;
  }
  return result;
};

/** Assigns a dynamic key only when both the target and key are safe. Returns `true` on write. */
export const setSafeProperty = (target, key, value) => {
  if (!isPlainRecord(target) || !isSafeObjectKey(key)) {
    return false;
  }
  target[key] = value;
  return true;
};

/** Number of copyable own keys in `source` (ignores unsafe keys and non-objects). */
export const safeObjectSize = (source) => safeObjectKeys(source).length;
