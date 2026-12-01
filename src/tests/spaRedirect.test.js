/**
 * @vitest-environment jsdom
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, test, vi } from "vitest";

const scriptPath = path.join(process.cwd(), "public", "js", "spa-redirect.js");
const scriptSource = fs.readFileSync(scriptPath, "utf8");

function runSpaRedirect({ pathname = "/", search = "", hash = "", replaceState } = {}) {
  const replaceStateSpy = replaceState || vi.fn();
  const context = {
    window: {
      location: { pathname, search, hash },
      history: { replaceState: replaceStateSpy },
    },
  };
  vm.runInNewContext(scriptSource, context);
  return { replaceStateSpy };
}

describe("public/js/spa-redirect.js", () => {
  test("restores standard GitHub Pages SPA redirect paths and ~and~ query params", () => {
    const { replaceStateSpy } = runSpaRedirect({
      pathname: "/",
      search: "?/practice&subjects=os~and~page=2",
      hash: "#top",
    });

    expect(replaceStateSpy).toHaveBeenCalledTimes(1);
    expect(replaceStateSpy).toHaveBeenCalledWith(
      null,
      "",
      "/practice?subjects=os&page=2#top"
    );
  });

  test("preserves subpath base when hosted under a subdirectory", () => {
    const { replaceStateSpy } = runSpaRedirect({
      pathname: "/gateqa/",
      search: "?/mock&stage=setup",
      hash: "",
    });

    expect(replaceStateSpy).toHaveBeenCalledWith(null, "", "/gateqa/mock?stage=setup");
  });

  test("collapses protocol-relative ?//... and multi-slash ?///... paths to single leading slash", () => {
    const doubleSlash = runSpaRedirect({
      pathname: "/",
      search: "?//evil.com",
      hash: "",
    });
    expect(doubleSlash.replaceStateSpy).toHaveBeenCalledWith(null, "", "/evil.com");

    const tripleSlash = runSpaRedirect({
      pathname: "/",
      search: "?///evil.com/path&a=1~and~b=2",
      hash: "#frag",
    });
    expect(tripleSlash.replaceStateSpy).toHaveBeenCalledWith(
      null,
      "",
      "/evil.com/path?a=1&b=2#frag"
    );

    const slashOnly = runSpaRedirect({
      pathname: "/",
      search: "?//",
      hash: "",
    });
    expect(slashOnly.replaceStateSpy).toHaveBeenCalledWith(null, "", "/");
  });

  test("collapses leading backslashes (?/\\evil.com) to prevent scheme-relative resolution", () => {
    const { replaceStateSpy } = runSpaRedirect({
      pathname: "/",
      search: "?/\\evil.com",
      hash: "",
    });

    expect(replaceStateSpy).toHaveBeenCalledWith(null, "", "/evil.com");
  });

  test("ignores non-SPA query strings", () => {
    const { replaceStateSpy } = runSpaRedirect({
      pathname: "/",
      search: "?search=deadlock",
      hash: "",
    });

    expect(replaceStateSpy).not.toHaveBeenCalled();
  });

  test("swallows SecurityError or DOMException thrown by history.replaceState", () => {
    const throwingReplaceState = vi.fn(() => {
      throw new DOMException("SecurityError", "SecurityError");
    });

    expect(() =>
      runSpaRedirect({
        pathname: "/",
        search: "?//evil.com",
        replaceState: throwingReplaceState,
      })
    ).not.toThrow();
    expect(throwingReplaceState).toHaveBeenCalledTimes(1);
  });
});

