import { describe, expect, test } from "vitest";

import {
  UNSAFE_OBJECT_KEYS,
  isPlainRecord,
  isSafeObjectKey,
  safeObjectEntries,
  safeObjectKeys,
  safeObjectSize,
  setSafeProperty,
  toSafeRecord,
} from "./safeObjectKeys";

/**
 * Simulates the shape a hostile workspace backup / cloud row produces:
 * `JSON.parse` creates an OWN `__proto__` data property instead of mutating
 * the object prototype, which is what makes the naive `target[key] = value`
 * copy dangerous.
 */
const parseHostileJson = () => JSON.parse(
  '{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"go:1":null}'
);

describe("safeObjectKeys", () => {
  test("flags only the dangerous prototype keys", () => {
    expect(UNSAFE_OBJECT_KEYS).toEqual(["__proto__", "constructor", "prototype"]);
    for (const key of UNSAFE_OBJECT_KEYS) {
      expect(isSafeObjectKey(key)).toBe(false);
    }
    expect(isSafeObjectKey("go:1")).toBe(true);
    expect(isSafeObjectKey("")).toBe(false);
    expect(isSafeObjectKey(42)).toBe(false);
    expect(isSafeObjectKey(undefined)).toBe(false);
  });

  test("JSON.parse keeps __proto__ as an own property", () => {
    const parsed = parseHostileJson();
    expect(Object.prototype.hasOwnProperty.call(parsed, "__proto__")).toBe(true);
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype);
  });

  test("safeObjectKeys and safeObjectSize skip prototype keys", () => {
    const parsed = parseHostileJson();
    expect(safeObjectKeys(parsed)).toEqual(["go:1"]);
    expect(safeObjectSize(parsed)).toBe(1);
    expect(safeObjectSize(parsed)).toBe(Object.keys(parsed).length - 2);
  });

  test("safeObjectEntries only yields safe pairs", () => {
    expect(safeObjectEntries(parseHostileJson())).toEqual([["go:1", null]]);
  });

  test("toSafeRecord never carries prototype keys or changes the prototype", () => {
    const record = toSafeRecord(parseHostileJson());

    expect(Object.keys(record)).toEqual(["go:1"]);
    expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
    expect(record.polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(record, "__proto__")).toBe(false);
  });

  test("toSafeRecord returns an empty record for non-records", () => {
    expect(toSafeRecord(null)).toEqual({});
    expect(toSafeRecord(undefined)).toEqual({});
    expect(toSafeRecord("text")).toEqual({});
    expect(toSafeRecord(["go:1"])).toEqual({});
  });

  test("setSafeProperty refuses prototype keys and non-object targets", () => {
    const target = {};
    expect(setSafeProperty(target, "go:1", 1)).toBe(true);
    expect(target["go:1"]).toBe(1);

    for (const key of UNSAFE_OBJECT_KEYS) {
      expect(setSafeProperty(target, key, { polluted: true })).toBe(false);
    }
    expect(Object.getPrototypeOf(target)).toBe(Object.prototype);
    expect(Object.keys(target)).toEqual(["go:1"]);
    expect(setSafeProperty(null, "go:1", 1)).toBe(false);
  });

  test("isPlainRecord only accepts plain non-array objects", () => {
    expect(isPlainRecord({})).toBe(true);
    expect(isPlainRecord(parseHostileJson())).toBe(true);
    expect(isPlainRecord([])).toBe(false);
    expect(isPlainRecord(null)).toBe(false);
    expect(isPlainRecord("x")).toBe(false);
  });
});
