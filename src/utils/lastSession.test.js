/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, test } from "vitest";

import {
  LAST_SESSION_STORAGE_KEY,
  readLastSession,
  sanitizeLastSession,
  writeLastSession,
} from "./lastSession";

const writeRaw = (value) => {
  window.localStorage.setItem(
    LAST_SESSION_STORAGE_KEY,
    typeof value === "string" ? value : JSON.stringify(value)
  );
};

describe("lastSession", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  test("returns null when nothing is stored", () => {
    expect(readLastSession()).toBeNull();
  });

  test("round-trips a valid session", () => {
    writeLastSession({
      route: "/practice/question/go%3A1?page=2",
      exploreSearch: "?subjects=os",
      label: "Question go:1",
    });

    expect(readLastSession()).toMatchObject({
      route: "/practice/question/go%3A1?page=2",
      exploreSearch: "?subjects=os",
      label: "Question go:1",
    });
  });

  test("drops an unsafe route when writing", () => {
    writeLastSession({ route: "//evil.example/phish", label: "Resume" });

    const stored = JSON.parse(window.localStorage.getItem(LAST_SESSION_STORAGE_KEY));
    expect(stored.route).toBeUndefined();
    expect(stored.label).toBe("Resume");
  });

  test.each([
    "//evil.example",
    "https://evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
    "/practice\r\n//evil.example",
  ])("strips a poisoned route read from storage: %s", (route) => {
    writeRaw({ v: 1, route, label: "Resume", timestamp: 123 });

    const session = readLastSession();
    expect(session).not.toBeNull();
    expect(session.route).toBeUndefined();
    expect(session.label).toBe("Resume");
  });

  test("keeps non-navigable fields for a poisoned session", () => {
    writeRaw({ route: "//evil.example", resultPage: 3, mode: "ordered" });

    expect(readLastSession()).toEqual({ resultPage: 3, mode: "ordered" });
  });

  test("normalises exploreSearch and drops control characters", () => {
    writeRaw({ route: "/practice", exploreSearch: "page=2" });
    expect(readLastSession().exploreSearch).toBe("?page=2");

    writeRaw({ route: "/practice", exploreSearch: "?q=a\r\nSet-Cookie:%20x" });
    expect(readLastSession().exploreSearch).toBeUndefined();
  });

  test("recovers from malformed JSON and non-object payloads", () => {
    writeRaw("{not-json");
    expect(readLastSession()).toBeNull();

    writeRaw([]);
    expect(readLastSession()).toBeNull();

    writeRaw('"a string"');
    expect(readLastSession()).toBeNull();
  });
});

describe("sanitizeLastSession", () => {
  test("returns null for non-object input", () => {
    expect(sanitizeLastSession(null)).toBeNull();
    expect(sanitizeLastSession("route")).toBeNull();
    expect(sanitizeLastSession(123)).toBeNull();
    expect(sanitizeLastSession(["/practice"])).toBeNull();
  });

  test("does not mutate the input object", () => {
    const input = { route: "//evil.example", exploreSearch: "page=2" };
    const output = sanitizeLastSession(input);

    expect(input.route).toBe("//evil.example");
    expect(output).toEqual({ exploreSearch: "?page=2" });
  });
});
