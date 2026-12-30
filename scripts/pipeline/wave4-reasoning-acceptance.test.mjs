import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const REASONING_DIR = path.join(ROOT, "public/data/aptitude/reasoning");
const CHUNKS_DIR = path.join(ROOT, "data/solutions/chunks/aptitude");
const MANIFEST_PATH = path.join(ROOT, "data/solutions/chunks/manifest.json");

const SHARD_TARGETS = [
  { name: "inequality", file: "inequality.json", expectedCount: 1030 },
  { name: "analogy", file: "analogy.json", expectedCount: 1293 },
  { name: "series", file: "series.json", expectedCount: 1997 },
];

const ALLOWED_SCHEMA_KEYS = new Set([
  "uid",
  "questionHtml",
  "options",
  "answer",
  "type",
  "subject",
  "subtopic",
  "year",
  "_source",
  "detailed_solution",
]);

const FORBIDDEN_METADATA_KEYS = new Set([
  "status",
  "reviewer",
  "holds",
  "key_source",
  "notes",
  "hold_reason",
]);

const BOILERPLATE_MARKERS = [
  "Conceptual Framework & Principles",
  "constitutive laws",
  "physical principles, constitutive laws",
  "boundary conditions",
  "Analyzing boundary constraints",
  "Option MTA",
];

const CONTROL_CHAR_RE = /[\x08\x09\x0c\x0d]/;
const RAW_HTML_TAG_RE = /<\/?(?:script|style|iframe|mjx-container|div|span|p|br|table|tr|td|th|ul|ol|li|img|a|b|i|strong|em|h[1-6])\b[^>]*>/i;

const sourceTopic = (q) => (Array.isArray(q._source) ? q._source[0] : q._source)?.topic ?? "";
const hasImg = (q) =>
  /<img\b/i.test(String(q.questionHtml || "")) ||
  (Array.isArray(q.options) && q.options.some((opt) => /<img\b/i.test(String(opt || ""))));

const uidNum = (uid) => Number(String(uid || "").replace(/^APT-RSN-/, ""));

const WAVE4_BATCH_SPECS = [
  { num: 15, shard: "inequality", expectedCount: 55, match: (q) => sourceTopic(q) !== "Miscellaneous" },
  { num: 16, shard: "inequality", expectedCount: 195, match: (q) => sourceTopic(q) === "Miscellaneous" && !hasImg(q) },
  { num: 17, shard: "inequality", expectedCount: 35, match: (q) => sourceTopic(q) === "Miscellaneous" && hasImg(q) },
  { num: 18, shard: "analogy", expectedCount: 431, match: (q) => uidNum(q.uid) >= 1569 && uidNum(q.uid) <= 1999 },
  { num: 19, shard: "analogy", expectedCount: 431, match: (q) => uidNum(q.uid) >= 2000 && uidNum(q.uid) <= 2430 },
  { num: 20, shard: "analogy", expectedCount: 431, match: (q) => uidNum(q.uid) >= 2431 && uidNum(q.uid) <= 2861 },
  { num: 21, shard: "series", expectedCount: 480, match: (q) => !hasImg(q) && uidNum(q.uid) >= 4778 && uidNum(q.uid) <= 5278 },
  { num: 22, shard: "series", expectedCount: 480, match: (q) => !hasImg(q) && uidNum(q.uid) >= 5279 && uidNum(q.uid) <= 5775 },
  { num: 23, shard: "series", expectedCount: 480, match: (q) => !hasImg(q) && uidNum(q.uid) >= 5776 && uidNum(q.uid) <= 6275 },
  { num: 24, shard: "series", expectedCount: 480, match: (q) => !hasImg(q) && uidNum(q.uid) >= 6276 && uidNum(q.uid) <= 6774 },
  { num: 25, shard: "series", expectedCount: 77, match: (q) => hasImg(q) },
];

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stripCodeBlocks(text) {
  return text.replace(/```[\s\S]*?```/g, " ").replace(/`[^`]*`/g, " ");
}

function checkBalancedMathDelimiters(text) {
  const noCode = stripCodeBlocks(text);

  // Check $$ pairs (unescaped)
  const displayDelimiters = noCode.match(/(?<!\\)\$\$/g) || [];
  if (displayDelimiters.length % 2 !== 0) {
    return "unbalanced $$ delimiter";
  }

  // Strip $$...$$ blocks before counting single unescaped $
  const noDisplayMath = noCode.replace(/(?<!\\)\$\$[\s\S]*?(?<!\\)\$\$/g, " ");
  let singleDollars = 0;
  for (let i = 0; i < noDisplayMath.length; i += 1) {
    if (noDisplayMath[i] === "$" && (i === 0 || noDisplayMath[i - 1] !== "\\")) {
      singleDollars += 1;
    }
  }
  if (singleDollars % 2 !== 0) {
    return "unbalanced $ delimiter";
  }

  // Check \( and \) balance
  const tokens = noCode.match(/\\\(|\\\)/g) || [];
  let depth = 0;
  for (const tok of tokens) {
    depth += tok === "\\(" ? 1 : -1;
    if (depth < 0) return "unexpected \\) without matching \\(";
  }
  if (depth !== 0) {
    return "unclosed \\( delimiter";
  }

  return null;
}

function findRawAngleBracketsOutsideMathAndCode(text) {
  const stripped = stripCodeBlocks(text)
    .replace(/(?<!\\)\$\$[\s\S]*?(?<!\\)\$\$/g, " ")
    .replace(/(?<!\\)\$(?:\\[\s\S]|[^$\\])*(?<!\\)\$/g, " ")
    .replace(/\\\([\s\S]*?\\\)/g, " ");
  return stripped.match(/.{0,20}[<>].{0,20}/g) || [];
}

function loadPriorInequalitySolvedUids() {
  const prior = new Set();
  for (let batch = 1; batch <= 14; batch += 1) {
    const nn = String(batch).padStart(2, "0");
    const filePath = path.join(CHUNKS_DIR, `chunk-apt-wave4-reasoning-${nn}.json`);
    if (!fs.existsSync(filePath)) continue;
    const chunk = readJson(filePath);
    if (isPlainObject(chunk)) {
      for (const uid of Object.keys(chunk)) prior.add(uid);
    }
  }
  return prior;
}

describe("Special Aptitude Reasoning Wave 4 acceptance suite", () => {
  test("runtime shards are valid arrays with exact counts and zero leaked metadata keys", () => {
    for (const { file, expectedCount } of SHARD_TARGETS) {
      const shardPath = path.join(REASONING_DIR, file);
      expect(fs.existsSync(shardPath), `${file} must exist`).toBe(true);

      const rows = readJson(shardPath);
      expect(Array.isArray(rows), `${file} must be a JSON array`).toBe(true);
      expect(rows.length, `${file} question count`).toBe(expectedCount);

      const extraKeys = [];
      const forbiddenKeys = [];
      const badSolutionValues = [];

      for (const q of rows) {
        expect(isPlainObject(q), `${file} row must be an object`).toBe(true);
        for (const key of Object.keys(q)) {
          if (FORBIDDEN_METADATA_KEYS.has(key)) {
            forbiddenKeys.push(`${q.uid}:${key}`);
          }
          if (!ALLOWED_SCHEMA_KEYS.has(key)) {
            extraKeys.push(`${q.uid}:${key}`);
          }
        }
        if ("detailed_solution" in q) {
          if (typeof q.detailed_solution !== "string" || !q.detailed_solution.trim()) {
            badSolutionValues.push(q.uid);
          }
        }
      }

      expect(forbiddenKeys, `${file} forbidden metadata keys`).toEqual([]);
      expect(extraKeys, `${file} unexpected schema keys`).toEqual([]);
      expect(badSolutionValues, `${file} invalid non-string or empty detailed_solution`).toEqual([]);
    }
  });

  test("Wave 4 batches 15..25 chunk and holds files exist, are disjoint, and cover all 3,575 target items", () => {
    const shardData = Object.fromEntries(
      SHARD_TARGETS.map(({ name, file }) => {
        const rows = readJson(path.join(REASONING_DIR, file));
        return [name, new Map(rows.map((q) => [q.uid, q]))];
      })
    );

    const seenAcrossAllBatches = new Map();
    const shardCoverage = { inequality: 0, analogy: 0, series: 0 };

    for (const spec of WAVE4_BATCH_SPECS) {
      const nn = String(spec.num).padStart(2, "0");
      const chunkPath = path.join(CHUNKS_DIR, `chunk-apt-wave4-reasoning-${nn}.json`);
      const holdsPath = path.join(CHUNKS_DIR, `chunk-apt-wave4-reasoning-${nn}.holds.json`);

      expect(fs.existsSync(chunkPath), `missing chunk ${nn}`).toBe(true);
      expect(fs.existsSync(holdsPath), `missing holds ${nn}`).toBe(true);

      const solutions = readJson(chunkPath);
      const holds = readJson(holdsPath);
      expect(isPlainObject(solutions), `chunk ${nn} must be a plain object`).toBe(true);
      expect(isPlainObject(holds), `holds ${nn} must be a plain object`).toBe(true);

      const solUids = Object.keys(solutions);
      const holdUids = Object.keys(holds);

      const overlap = solUids.filter((uid) => uid in holds);
      expect(overlap, `chunk ${nn} UID overlap with its holds`).toEqual([]);

      const batchTotal = solUids.length + holdUids.length;
      expect(batchTotal, `batch ${nn} total item count`).toBe(spec.expectedCount);
      shardCoverage[spec.shard] += batchTotal;

      const targetMap = shardData[spec.shard];
      for (const uid of [...solUids, ...holdUids]) {
        expect(seenAcrossAllBatches.has(uid), `duplicate UID ${uid} across batches`).toBe(false);
        seenAcrossAllBatches.set(uid, nn);

        const q = targetMap.get(uid);
        expect(q, `UID ${uid} in batch ${nn} must exist in ${spec.shard}.json`).toBeDefined();
        expect(spec.match(q), `UID ${uid} in batch ${nn} violates partition predicate`).toBe(true);
      }

      for (const [uid, sol] of Object.entries(solutions)) {
        const q = targetMap.get(uid);
        expect(q.detailed_solution, `${uid} in ${spec.shard}.json must match chunk ${nn}`).toBe(sol);
      }
    }

    expect(shardCoverage).toEqual({ inequality: 285, analogy: 1293, series: 1997 });
    expect(seenAcrossAllBatches.size).toBe(3575);
  });

  test("every solved item across Wave 4 shards satisfies solution quality, key-alignment, and sanitizer safety", () => {
    const priorInequalityUids = loadPriorInequalitySolvedUids();
    const failures = [];

    for (const { name, file } of SHARD_TARGETS) {
      const rows = readJson(path.join(REASONING_DIR, file));
      for (const q of rows) {
        if (!("detailed_solution" in q)) continue;
        const sol = q.detailed_solution;
        if (typeof sol !== "string" || sol.trim().length < 25) {
          failures.push(`${name}:${q.uid}: detailed_solution missing or < 25 chars`);
          continue;
        }
        if (!sol.includes(`Option ${q.answer}`)) {
          failures.push(`${name}:${q.uid}: missing Option ${q.answer}`);
        }
        for (const marker of BOILERPLATE_MARKERS) {
          if (sol.includes(marker)) {
            failures.push(`${name}:${q.uid}: contains boilerplate marker "${marker}"`);
          }
        }
        if (CONTROL_CHAR_RE.test(sol)) {
          failures.push(`${name}:${q.uid}: contains ASCII control character`);
        }
        const noCode = stripCodeBlocks(sol);
        if (RAW_HTML_TAG_RE.test(noCode)) {
          failures.push(`${name}:${q.uid}: contains raw HTML tag`);
        }

        const isWave4Batch15To25Item = name !== "inequality" || !priorInequalityUids.has(q.uid);
        if (isWave4Batch15To25Item) {
          const delimErr = checkBalancedMathDelimiters(sol);
          if (delimErr) {
            failures.push(`${name}:${q.uid}: ${delimErr}`);
          }
          const angleHits = findRawAngleBracketsOutsideMathAndCode(sol);
          if (angleHits.length > 0) {
            failures.push(`${name}:${q.uid}: raw < or > outside math/code (${angleHits[0].trim()})`);
          }
        }
      }
    }

    expect(failures).toEqual([]);
  });

  test("every HOLD UID in batches 15..25 has a specific reason and no detailed_solution in runtime shards", () => {
    const shardMaps = Object.fromEntries(
      SHARD_TARGETS.map(({ name, file }) => {
        const rows = readJson(path.join(REASONING_DIR, file));
        return [name, new Map(rows.map((q) => [q.uid, q]))];
      })
    );

    const issues = [];
    for (const spec of WAVE4_BATCH_SPECS) {
      const nn = String(spec.num).padStart(2, "0");
      const holds = readJson(path.join(CHUNKS_DIR, `chunk-apt-wave4-reasoning-${nn}.holds.json`));
      const targetMap = shardMaps[spec.shard];

      for (const [uid, reason] of Object.entries(holds)) {
        if (typeof reason !== "string" || reason.trim().length < 10) {
          issues.push(`batch ${nn} ${uid}: HOLD reason missing or < 10 chars`);
        }
        const q = targetMap.get(uid);
        if (!q) {
          issues.push(`batch ${nn} ${uid}: missing from ${spec.shard}.json`);
          continue;
        }
        if (q.detailed_solution && String(q.detailed_solution).trim()) {
          issues.push(`batch ${nn} ${uid}: HOLD item must not have detailed_solution in ${spec.shard}.json`);
        }
        if ("detailed_solution" in q) {
          issues.push(`batch ${nn} ${uid}: HOLD item must omit detailed_solution key in ${spec.shard}.json`);
        }
      }
    }

    expect(issues).toEqual([]);
  });

  test("manifest.json records CHUNK-APT-WAVE4-REASONING-15..25 as COMPLETED with canonical HOLD ownership", () => {
    expect(fs.existsSync(MANIFEST_PATH)).toBe(true);
    const manifest = readJson(MANIFEST_PATH);
    expect(isPlainObject(manifest?.chunks)).toBe(true);

    for (const spec of WAVE4_BATCH_SPECS) {
      const nn = String(spec.num).padStart(2, "0");
      const chunkId = `CHUNK-APT-WAVE4-REASONING-${nn}`;
      const entry = manifest.chunks[chunkId];
      expect(entry, `${chunkId} missing from manifest.json`).toBeDefined();
      expect(entry.status).toBe("COMPLETED");
      expect(entry.branch).toBe("aptitude");
      expect(entry.subject).toBe("Reasoning");
      expect(entry.shard).toBe(`public/data/aptitude/reasoning/${spec.shard}.json`);
      expect(entry.file).toBe(`data/solutions/chunks/aptitude/chunk-apt-wave4-reasoning-${nn}.json`);
      expect(entry.holdsFile).toBe(`data/solutions/chunks/aptitude/chunk-apt-wave4-reasoning-${nn}.holds.json`);

      const solutions = readJson(path.join(ROOT, entry.file));
      const holds = readJson(path.join(ROOT, entry.holdsFile));
      const solUids = Object.keys(solutions);
      const holdUids = Object.keys(holds);

      expect(entry.acceptedCount).toBe(solUids.length);
      expect(entry.heldCount).toBe(holdUids.length);
      expect(Array.isArray(entry.uids)).toBe(true);
      expect(new Set(entry.uids).size).toBe(entry.uids.length);
      expect(entry.count).toBe(entry.uids.length);
      expect([solUids.length, solUids.length + holdUids.length]).toContain(entry.count);

      for (const uid of solUids) {
        expect(entry.uids).toContain(uid);
      }

      expect(Array.isArray(entry.holds)).toBe(true);
      expect(entry.holds.length).toBe(holdUids.length);
      const manifestHoldMap = new Map(entry.holds.map((h) => [h.uid, h.reason]));
      expect(manifestHoldMap.size).toBe(holdUids.length);
      for (const [uid, reason] of Object.entries(holds)) {
        expect(manifestHoldMap.get(uid)).toBe(reason);
      }
    }

    // Batches 12..14 HOLDs must be consolidated into Batch 15 with zero duplicate HOLD ownership
    for (const clearedBatch of [12, 13, 14]) {
      const chunkId = `CHUNK-APT-WAVE4-REASONING-${clearedBatch}`;
      const entry = manifest.chunks[chunkId];
      expect(entry, `${chunkId} must remain in manifest.json`).toBeDefined();
      expect(entry.heldCount).toBe(0);
      expect(entry.holds ?? []).toEqual([]);
    }

    const seenHoldUids = new Map();
    const duplicateHolds = [];
    for (let batch = 10; batch <= 25; batch += 1) {
      const chunkId = `CHUNK-APT-WAVE4-REASONING-${String(batch).padStart(2, "0")}`;
      const entry = manifest.chunks[chunkId];
      if (!entry || !Array.isArray(entry.holds)) continue;
      for (const h of entry.holds) {
        if (seenHoldUids.has(h.uid)) {
          duplicateHolds.push(`${h.uid} in ${seenHoldUids.get(h.uid)} and ${chunkId}`);
        } else {
          seenHoldUids.set(h.uid, chunkId);
        }
      }
    }
    expect(duplicateHolds).toEqual([]);
  });
});
