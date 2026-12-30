import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const sourcePath = path.join(root, "public/data/aptitude/quant/percentage.json");
const chunkPath = path.join(root, "data/solutions/chunks/aptitude/chunk-apt-wave1-quant-percentage-01.json");
const holdsPath = path.join(root, "data/solutions/chunks/aptitude/chunk-apt-wave1-quant-percentage-01.holds.json");
const manifestPath = path.join(root, "data/solutions/chunks/manifest.json");
const CHUNK_ID = "CHUNK-APT-WAVE1-QUANT-PERCENTAGE-01";
const CHUNK_DATE = "2026-12-29T00:00:00.000Z";

// Phase 6.5 Quant Wave 1 Batch 7 (Percentage topic): all 1,562
// questions in percentage.json. Solutions are authored slice-by-slice
// (pct-slice-01..17) and merged by
// generate-aptitude-quant-percentage-solutions.mjs into the chunk
// above (1,561 solved + 1 held). This script integrates the chunk
// texts into percentage.json as detailed_solution and registers the
// manifest entry (COMPLETED_WITH_HOLD). Key verification mirrors the
// merge generator (solution names the keyed option and reproduces its
// normalised text). Idempotent.

function norm(s) {
  return String(s || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#\d+;/g, " ")
    .replace(/\\n/g, " ")
    .replace(/\\r/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const all = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
const solutions = JSON.parse(fs.readFileSync(chunkPath, "utf8"));
const holdsObj = JSON.parse(fs.readFileSync(holdsPath, "utf8"));
const byUid = new Map(all.map((q) => [q.uid, q]));
const problems = [];

const solUids = Object.keys(solutions);
const holdUids = Object.keys(holdsObj);
if (solUids.length !== 1561) problems.push(`expected 1561 solutions, found ${solUids.length}`);
if (holdUids.length !== 1) problems.push(`expected 1 hold, found ${holdUids.length}`);
if (all.length !== 1562) problems.push(`expected 1562 shard questions, found ${all.length}`);

for (const uid of solUids) {
  if (uid in holdsObj) problems.push(`${uid}: in both chunk and holds`);
  const q = byUid.get(uid);
  if (!q) { problems.push(`${uid}: not in percentage.json`); continue; }
  if (q.type !== "MCQ" || typeof q.answer !== "string" || q.answer.length !== 1) {
    problems.push(`${uid}: unexpected answer type ${q.answer}`);
    continue;
  }
  const keyIdx = ["A", "B", "C", "D"].indexOf(q.answer);
  if (keyIdx === -1) { problems.push(`${uid}: invalid answer key ${q.answer}`); continue; }
  const keyText = norm(q.options[keyIdx]);
  if (!solutions[uid].includes(`Option ${q.answer} `)) problems.push(`${uid}: solution does not name Option ${q.answer}`);
  if (keyText && !norm(solutions[uid]).includes(keyText)) problems.push(`${uid}: solution does not reproduce keyed option`);
  if (q.detailed_solution && q.detailed_solution !== solutions[uid]) problems.push(`${uid}: existing shard solution differs from chunk`);
}
for (const [uid, reason] of Object.entries(holdsObj)) {
  const q = byUid.get(uid);
  if (!q) { problems.push(`${uid}: hold not in percentage.json`); continue; }
  if (typeof reason !== "string" || reason.trim().length < 10) problems.push(`${uid}: hold reason too short`);
  if (q.detailed_solution) problems.push(`${uid}: hold has a detailed_solution in shard`);
}
const shardUids = all.map((q) => q.uid);
const covered = new Set([...solUids, ...holdUids]);
for (const uid of shardUids) if (!covered.has(uid)) problems.push(`${uid}: shard item missing from chunk+holds`);
for (const uid of covered) if (!byUid.has(uid)) problems.push(`${uid}: chunk/hold UID not in shard`);

if (problems.length) {
  console.error(`Refusing to integrate; ${problems.length} issue(s):`);
  for (const p of problems.slice(0, 200)) console.error(`- ${p}`);
  process.exit(1);
}

for (const q of all) {
  if (solutions[q.uid]) q.detailed_solution = solutions[q.uid];
}
fs.writeFileSync(sourcePath, `${JSON.stringify(all, null, 2)}\n`, "utf8");

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const existing = manifest.chunks[CHUNK_ID];
manifest.chunks[CHUNK_ID] = {
  chunkId: CHUNK_ID,
  branch: "aptitude",
  subject: "Quant",
  file: "data/solutions/chunks/aptitude/chunk-apt-wave1-quant-percentage-01.json",
  count: shardUids.length,
  acceptedCount: solUids.length,
  heldCount: holdUids.length,
  status: "COMPLETED_WITH_HOLD",
  createdAt: existing?.createdAt ?? CHUNK_DATE,
  completedAt: existing?.completedAt ?? CHUNK_DATE,
  uids: shardUids,
};
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

console.log(`Integrated ${solUids.length} percentage solutions into percentage.json; manifest ${CHUNK_ID} COMPLETED_WITH_HOLD (${solUids.length} accepted, ${holdUids.length} held, count ${shardUids.length}).`);

