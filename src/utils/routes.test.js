import { describe, expect, test } from "vitest";

import {
  getLegacyRedirectTarget,
  sanitizeInternalRoute,
  sanitizeInternalSearch,
  splitInternalRoute,
} from "./routes";

describe("routes", () => {
  test("treats legacy aptitude mode as the unified practice route", () => {
    expect(getLegacyRedirectTarget({
      pathname: "/",
      search: "?mode=aptitude&q=APT-ENG-0001",
    })).toEqual({
      pathname: "/practice",
      search: "",
      kind: "practice",
    });
  });

  test("routes legacy APT question links without standalone aptitude mode", () => {
    expect(getLegacyRedirectTarget({
      pathname: "/",
      search: "?question=APT-QNT-0001",
    })).toEqual({
      pathname: "/practice/question/APT-QNT-0001",
      search: "",
      kind: "question",
    });
  });
});

describe("sanitizeInternalRoute", () => {
  test.each([
    "/practice?subjects=os&page=2",
    "/practice/question/go%3A1",
    "/mock?stage=setup",
    "/",
  ])("accepts internal route %s", (route) => {
    expect(sanitizeInternalRoute(route)).toBe(route);
  });

  test.each([
    ["https://evil.example/phish", "absolute URL"],
    ["http://evil.example", "absolute URL"],
    ["//evil.example", "protocol-relative URL"],
    ["///evil.example", "multi-slash protocol-relative URL"],
    ["/\\evil.example", "backslash normalization"],
    ["/%5Cevil.example", "encoded backslash normalization"],
    ["/%5cevil.example", "lower-case encoded backslash"],
    ["/practice\n//evil.example", "newline injection"],
    ["javascript:alert(1)", "script URL"],
    ["/javascript:alert(1)", "scheme hidden after leading slash"],
    ["practice", "relative path"],
    ["", "empty value"],
    ["   ", "whitespace only"],
  ])("rejects %s (%s)", (route) => {
    expect(sanitizeInternalRoute(route, "/practice")).toBe("/practice");
  });

  test("rejects non-string input and oversized routes", () => {
    expect(sanitizeInternalRoute(null, "/practice")).toBe("/practice");
    expect(sanitizeInternalRoute(undefined, "/practice")).toBe("/practice");
    expect(sanitizeInternalRoute({ route: "/practice" }, "/practice")).toBe("/practice");
    expect(sanitizeInternalRoute(`/practice?q=${"a".repeat(4000)}`, "/practice")).toBe("/practice");
  });
});

describe("splitInternalRoute", () => {
  test("splits pathname and search", () => {
    expect(splitInternalRoute("/practice/question/go%3A1?page=3")).toEqual({
      pathname: "/practice/question/go%3A1",
      search: "?page=3",
    });
  });

  test("drops the hash fragment", () => {
    expect(splitInternalRoute("/practice?page=2#top")).toEqual({
      pathname: "/practice",
      search: "?page=2",
    });
  });

  test("returns empty parts for unsafe input", () => {
    expect(splitInternalRoute("//evil.example")).toEqual({ pathname: "", search: "" });
    expect(splitInternalRoute(undefined)).toEqual({ pathname: "", search: "" });
  });
});

describe("sanitizeInternalSearch", () => {
  test("keeps a valid search string and normalises a missing leading ?", () => {
    expect(sanitizeInternalSearch("?page=2")).toBe("?page=2");
    expect(sanitizeInternalSearch("page=2")).toBe("?page=2");
  });

  test("rejects control characters", () => {
    expect(sanitizeInternalSearch("?q=a\r\nSet-Cookie:%20x", "")).toBe("");
  });
});

describe("getLegacyRedirectTarget resume hardening", () => {
  test("uses a valid stored route", () => {
    expect(getLegacyRedirectTarget({
      pathname: "/",
      search: "?mode=resume",
      resumeRoute: "/practice/question/go%3A1?page=2",
    })).toEqual({
      pathname: "/practice/question/go%3A1",
      search: "?page=2",
      kind: "resume",
    });
  });

  test.each([
    "//evil.example",
    "https://evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
  ])("falls back to practice for unsafe resumeRoute %s", (resumeRoute) => {
    expect(getLegacyRedirectTarget({
      pathname: "/",
      search: "?mode=resume&subjects=os",
      resumeRoute,
    })).toEqual({
      pathname: "/practice",
      search: "?subjects=os",
      kind: "resume",
    });
  });
});
