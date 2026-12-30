import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const REASONING_DIR = path.join(ROOT, "public/data/aptitude/reasoning");
const CHUNKS_DIR = path.join(ROOT, "data/solutions/chunks/aptitude");
const MANIFEST_PATH = path.join(ROOT, "data/solutions/chunks/manifest.json");

const SHARD_TARGETS = [
  { name: "inequality", file: "inequality.json", expectedCount: 1030 },
  { name: "analogy", file: "analogy.json", expectedCount: 1293 },
  { name: "series", file: "series.json", expectedCount: 1997 },
];

const BOILERPLATE_MARKERS = [
  "Conceptual Framework & Principles",
  "constitutive laws",
  "physical principles, constitutive laws",
  "boundary conditions",
  "Analyzing boundary constraints",
  "Option MTA",
];

const CONTROL_CHAR_RE = /[\x08\x09\x0c\x0d]/;
const RAW_HTML_TAG_RE =
  /<\/?(?:script|style|iframe|mjx-container|div|span|p|br|table|tr|td|th|ul|ol|li|img|a|b|i|strong|em|h[1-6])\b[^>]*>/i;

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

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function stripCodeBlocks(text) {
  return text.replace(/```[\s\S]*?```/g, " ").replace(/`[^`]*`/g, " ");
}

function checkBalancedMathDelimiters(text) {
  const noCode = stripCodeBlocks(text);
  const displayDelimiters = noCode.match(/(?<!\\)\$\$/g) || [];
  if (displayDelimiters.length % 2 !== 0) {
    return "unbalanced $$ delimiter";
  }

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

function compareUid(a, b) {
  return a.localeCompare(b, "en");
}

function main() {
  const problems = [];

  // 1. Load runtime shards
  const shards = {};
  const shardMaps = {};
  for (const { name, file, expectedCount } of SHARD_TARGETS) {
    const shardPath = path.join(REASONING_DIR, file);
    if (!fs.existsSync(shardPath)) {
      problems.push(`missing shard: ${shardPath}`);
      continue;
    }
    const rows = readJson(shardPath);
    if (!Array.isArray(rows) || rows.length !== expectedCount) {
      problems.push(`${file}: expected ${expectedCount} rows, found ${Array.isArray(rows) ? rows.length : typeof rows}`);
      continue;
    }
    shards[name] = { path: shardPath, rows };
    shardMaps[name] = new Map(rows.map((q) => [q.uid, q]));
  }

  // 2. Load chunks & holds 15..25 and validate coverage + collision guard
  const seenAcrossAllBatches = new Map();
  const shardCoverage = { inequality: 0, analogy: 0, series: 0 };
  const batchPayloads = [];

  for (const spec of WAVE4_BATCH_SPECS) {
    const nn = String(spec.num).padStart(2, "0");
    const chunkRel = `data/solutions/chunks/aptitude/chunk-apt-wave4-reasoning-${nn}.json`;
    const holdsRel = `data/solutions/chunks/aptitude/chunk-apt-wave4-reasoning-${nn}.holds.json`;
    const chunkPath = path.join(ROOT, chunkRel);
    const holdsPath = path.join(ROOT, holdsRel);

    if (!fs.existsSync(chunkPath)) {
      problems.push(`missing chunk file: ${chunkRel}`);
      continue;
    }
    if (!fs.existsSync(holdsPath)) {
      problems.push(`missing holds file: ${holdsRel}`);
      continue;
    }

    const solutions = readJson(chunkPath);
    const holds = readJson(holdsPath);
    if (!isPlainObject(solutions)) {
      problems.push(`${chunkRel}: must be a plain JSON object`);
      continue;
    }
    if (!isPlainObject(holds)) {
      problems.push(`${holdsRel}: must be a plain JSON object`);
      continue;
    }

    const solUids = Object.keys(solutions).sort(compareUid);
    const holdUids = Object.keys(holds).sort(compareUid);

    for (const uid of solUids) {
      if (uid in holds) {
        problems.push(`batch ${nn}: UID ${uid} present in both chunk and holds`);
      }
    }

    const batchTotal = solUids.length + holdUids.length;
    if (batchTotal !== spec.expectedCount) {
      problems.push(`batch ${nn}: expected ${spec.expectedCount} items, found ${batchTotal} (${solUids.length} + ${holdUids.length})`);
    }
    shardCoverage[spec.shard] += batchTotal;

    const targetMap = shardMaps[spec.shard];
    if (!targetMap) continue;

    for (const uid of [...solUids, ...holdUids]) {
      if (seenAcrossAllBatches.has(uid)) {
        problems.push(`duplicate UID ${uid} across batch ${seenAcrossAllBatches.get(uid)} and batch ${nn}`);
      } else {
        seenAcrossAllBatches.set(uid, nn);
      }

      const q = targetMap.get(uid);
      if (!q) {
        problems.push(`batch ${nn}: UID ${uid} missing from ${spec.shard}.json`);
        continue;
      }
      if (!spec.match(q)) {
        problems.push(`batch ${nn}: UID ${uid} violates partition predicate for ${spec.shard}.json`);
      }
    }

    // Validate solutions & collision guard
    for (const uid of solUids) {
      const sol = solutions[uid];
      const q = targetMap.get(uid);
      if (!q) continue;

      if (typeof sol !== "string" || sol.trim().length < 25) {
        problems.push(`batch ${nn} ${uid}: detailed_solution missing or < 25 chars`);
        continue;
      }
      if (!sol.includes(`Option ${q.answer}`)) {
        problems.push(`batch ${nn} ${uid}: missing "Option ${q.answer}"`);
      }
      for (const marker of BOILERPLATE_MARKERS) {
        if (sol.includes(marker)) {
          problems.push(`batch ${nn} ${uid}: contains boilerplate marker "${marker}"`);
        }
      }
      if (CONTROL_CHAR_RE.test(sol)) {
        problems.push(`batch ${nn} ${uid}: contains ASCII control character`);
      }
      const noCode = stripCodeBlocks(sol);
      if (RAW_HTML_TAG_RE.test(noCode)) {
        problems.push(`batch ${nn} ${uid}: contains raw HTML tag`);
      }
      const delimErr = checkBalancedMathDelimiters(sol);
      if (delimErr) {
        problems.push(`batch ${nn} ${uid}: ${delimErr}`);
      }
      const angleHits = findRawAngleBracketsOutsideMathAndCode(sol);
      if (angleHits.length > 0) {
        problems.push(`batch ${nn} ${uid}: raw < or > outside math/code (${angleHits[0].trim()})`);
      }

      if (typeof q.detailed_solution === "string" && q.detailed_solution.trim() && q.detailed_solution !== sol) {
        problems.push(`COLLISION batch ${nn} ${uid}: ${spec.shard}.json already has a different non-empty detailed_solution`);
      }
    }

    // Validate holds & HOLD non-contamination guard
    for (const uid of holdUids) {
      const reason = holds[uid];
      if (typeof reason !== "string" || reason.trim().length < 10) {
        problems.push(`batch ${nn} ${uid}: HOLD reason missing or < 10 chars`);
      }
      const q = targetMap.get(uid);
      if (!q) continue;
      if ("detailed_solution" in q) {
        problems.push(`HOLD CONTAMINATION batch ${nn} ${uid}: ${spec.shard}.json already has detailed_solution on HOLD UID`);
      }
    }

    batchPayloads.push({
      spec,
      nn,
      chunkId: `CHUNK-APT-WAVE4-REASONING-${nn}`,
      shardRel: `public/data/aptitude/reasoning/${spec.shard}.json`,
      chunkRel,
      holdsRel,
      solutions,
      holds,
      solUids,
      holdUids,
    });
  }

  if (
    shardCoverage.inequality !== 285 ||
    shardCoverage.analogy !== 1293 ||
    shardCoverage.series !== 1997
  ) {
    problems.push(
      `unexpected shard coverage: inequality=${shardCoverage.inequality} (exp 285), analogy=${shardCoverage.analogy} (exp 1293), series=${shardCoverage.series} (exp 1997)`
    );
  }
  if (seenAcrossAllBatches.size !== 3575) {
    problems.push(`expected 3575 unique covered UIDs across batches 15..25, found ${seenAcrossAllBatches.size}`);
  }

  if (!fs.existsSync(MANIFEST_PATH)) {
    problems.push(`missing manifest: ${MANIFEST_PATH}`);
  }

  if (problems.length > 0) {
    console.error(`Refusing to integrate; ${problems.length} issue(s):`);
    for (const p of problems.slice(0, 100)) {
      console.error(`- ${p}`);
    }
    process.exit(1);
  }

  // 3. Inject ONLY detailed_solution into runtime shards
  const shardStats = {};
  for (const { name } of SHARD_TARGETS) {
    shardStats[name] = { injected: 0, alreadyPresent: 0 };
  }

  for (const batch of batchPayloads) {
    const targetMap = shardMaps[batch.spec.shard];
    const stats = shardStats[batch.spec.shard];
    for (const uid of batch.solUids) {
      const q = targetMap.get(uid);
      const sol = batch.solutions[uid];
      if (q.detailed_solution === sol) {
        stats.alreadyPresent += 1;
      } else {
        q.detailed_solution = sol;
        stats.injected += 1;
      }
    }
  }

  const changedShards = [];
  for (const { name, file } of SHARD_TARGETS) {
    const { path: shardPath, rows } = shards[name];
    const nextText = `${JSON.stringify(rows, null, 2)}\n`;
    const prevText = fs.readFileSync(shardPath, "utf8");
    if (nextText !== prevText) {
      fs.writeFileSync(shardPath, nextText, "utf8");
      changedShards.push(file);
    }
  }

  // 4. Update data/solutions/chunks/manifest.json
  const manifestRaw = fs.readFileSync(MANIFEST_PATH, "utf8");
  const manifest = JSON.parse(manifestRaw);
  if (!isPlainObject(manifest.chunks)) {
    throw new Error("manifest.chunks is missing or not an object");
  }

  const nowIso = new Date().toISOString();
  let manifestChanged = false;

  // Ensure Batches 12..14 have heldCount: 0 and holds: []
  for (const clearedBatch of [12, 13, 14]) {
    const chunkId = `CHUNK-APT-WAVE4-REASONING-${clearedBatch}`;
    const entry = manifest.chunks[chunkId];
    if (!entry) {
      throw new Error(`Expected ${chunkId} in manifest.json`);
    }
    const prevHeld = entry.heldCount;
    const prevHolds = JSON.stringify(entry.holds ?? null);
    if (prevHeld !== 0 || prevHolds !== "[]") {
      entry.heldCount = 0;
      entry.holds = [];
      manifestChanged = true;
    }
  }

  for (const batch of batchPayloads) {
    const existing = manifest.chunks[batch.chunkId];
    const holdList = batch.holdUids.map((uid) => ({ uid, reason: batch.holds[uid] }));
    const nextCore = {
      chunkId: batch.chunkId,
      branch: "aptitude",
      subject: "Reasoning",
      shard: batch.shardRel,
      file: batch.chunkRel,
      holdsFile: batch.holdsRel,
      count: batch.solUids.length,
      acceptedCount: batch.solUids.length,
      heldCount: holdList.length,
      status: "COMPLETED",
      uids: batch.solUids,
      holds: holdList,
    };

    const existingCore = existing
      ? {
          chunkId: existing.chunkId,
          branch: existing.branch,
          subject: existing.subject,
          shard: existing.shard,
          file: existing.file,
          holdsFile: existing.holdsFile,
          count: existing.count,
          acceptedCount: existing.acceptedCount,
          heldCount: existing.heldCount,
          status: existing.status,
          uids: existing.uids,
          holds: existing.holds,
        }
      : null;

    const entryChanged = JSON.stringify(existingCore) !== JSON.stringify(nextCore);
    if (entryChanged || !existing?.completedAt || !existing?.createdAt) {
      manifestChanged = true;
    }

    manifest.chunks[batch.chunkId] = {
      chunkId: nextCore.chunkId,
      branch: nextCore.branch,
      subject: nextCore.subject,
      shard: nextCore.shard,
      file: nextCore.file,
      holdsFile: nextCore.holdsFile,
      count: nextCore.count,
      acceptedCount: nextCore.acceptedCount,
      heldCount: nextCore.heldCount,
      createdAt: existing?.createdAt ?? nowIso,
      status: nextCore.status,
      completedAt: entryChanged || !existing?.completedAt ? nowIso : existing.completedAt,
      uids: nextCore.uids,
      holds: nextCore.holds,
    };
  }

  if (manifestChanged || changedShards.length > 0) {
    manifest.lastUpdated = nowIso;
    const nextManifestText = `${JSON.stringify(manifest, null, 2)}\n`;
    if (nextManifestText !== manifestRaw) {
      fs.writeFileSync(MANIFEST_PATH, nextManifestText, "utf8");
      manifestChanged = true;
    }
  }

  const totalSolvedBatches15To25 = batchPayloads.reduce((acc, b) => acc + b.solUids.length, 0);
  const totalHoldsBatches15To25 = batchPayloads.reduce((acc, b) => acc + b.holdUids.length, 0);

  console.log(
    JSON.stringify(
      {
        status: "OK",
        batchesCovered: batchPayloads.length,
        totalCovered: totalSolvedBatches15To25 + totalHoldsBatches15To25,
        totalSolvedBatches15To25,
        totalHoldsBatches15To25,
        shardStats,
        changedShards,
        manifestChanged,
      },
      null,
      2
    )
  );
}

main();
