/**
 * @vitest-environment node
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, test } from "vitest";

const SW_PATH = path.resolve(process.cwd(), "public/sw.js");

const loadServiceWorkerSandbox = () => {
  const source = fs.readFileSync(SW_PATH, "utf8");
  const listeners = new Map();
  const context = {
    self: {
      location: { origin: "https://gateqa.in" },
      registration: { scope: "https://gateqa.in/" },
      addEventListener: (name, fn) => listeners.set(name, fn),
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
    caches: {
      open: async () => ({ match: async () => null, put: async () => {}, addAll: async () => {} }),
      keys: async () => [],
      delete: async () => {},
    },
    URL,
    Response: { error: () => ({ ok: false }) },
    fetch: async () => ({ ok: false }),
  };

  vm.runInNewContext(`${source}\n;globalThis.__swExports = { SW_VERSION, shouldRuntimeCache };`, context);
  return context.__swExports;
};

describe("public/sw.js offline caching contract (Phase 6 / CC-70)", () => {
  test("preserves SW_VERSION = 'gateqa-sw-v2' to keep existing offline caches intact", () => {
    const { SW_VERSION } = loadServiceWorkerSandbox();
    expect(SW_VERSION).toBe("gateqa-sw-v2");
  });

  test("runtime-caches /data/ga/, /data/da/shards/, and /data/da/answers-by-question-uid-v1.json on same origin", () => {
    const { shouldRuntimeCache } = loadServiceWorkerSandbox();

    expect(shouldRuntimeCache(new URL("https://gateqa.in/data/ga/all-branches-search-index.json"))).toBe(true);
    expect(shouldRuntimeCache(new URL("https://gateqa.in/data/ga/ga-answers-v1.json"))).toBe(true);
    expect(shouldRuntimeCache(new URL("https://gateqa.in/data/da/shards/da-2024.json"))).toBe(true);
    expect(shouldRuntimeCache(new URL("https://gateqa.in/data/da/answers-by-question-uid-v1.json"))).toBe(true);
    expect(shouldRuntimeCache(new URL("https://gateqa.in/question-detail-shards/ec-2024-s1.json"))).toBe(true);

    // Never caches cross-origin requests
    expect(shouldRuntimeCache(new URL("https://evil.example/data/ga/all-branches-search-index.json"))).toBe(false);
  });
});

