import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const sourcePath = path.join(root, "public/data/aptitude/quant/average.json");
const chunkPath = path.join(root, "data/solutions/chunks/aptitude/chunk-apt-wave1-quant-average-01.json");
const holdsPath = path.join(root, "data/solutions/chunks/aptitude/chunk-apt-wave1-quant-average-01.holds.json");
const manifestPath = path.join(root, "data/solutions/chunks/manifest.json");
const CHUNK_ID = "CHUNK-APT-WAVE1-QUANT-AVERAGE-01";
const CHUNK_DATE = "2026-12-18T00:00:00.000Z";

// Phase 6.5 Quant Wave 1 (Average topic): all 802 questions in average.json.
// Solutions are authored slice-by-slice (avg-slice-01..08) and merged by
// generate-aptitude-quant-average-solutions.mjs into the chunk above
// (609 solved + 193 held). This script integrates the chunk texts into
// average.json as detailed_solution and registers the manifest entry
// (COMPLETED_WITH_HOLD, mirroring CHUNK-APT-WAVE1-QUANT-NUMBER-SYSTEM-01).
// Key verification mirrors the merge generator (numeric value after LaTeX
// cleaning, or keyed text for non-numeric keys) because Average solutions
// end with the derived value rather than naming the option letter.
// Idempotent.

function stripCommas(s) {
  let out = String(s);
  for (let i = 0; i < 3; i++) out = out.replace(/(\d)\s*,\s*(\d)/g, "$1$2");
  return out;
}

function keyCands(html) {
  const h = String(html || "");
  const mfrac = h.match(/<mfrac[^>]*>([\s\S]*?)<\/mfrac>/);
  let frac = null;
  if (mfrac) {
    const nums = [...mfrac[1].matchAll(/<mn>([^<]*)<\/mn>/g)].map((m) => parseFloat(m[1]));
    if (nums.length >= 2) frac = nums[0] / nums[1];
  }
  let t = stripCommas(h.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ")).replace(/\s+/g, " ").trim();
  const nums = t.match(/-?[\d,]+(?:\.\d+)?/g);
  if (!nums) return frac !== null ? [frac] : [];
  const first = parseFloat(nums[0].replace(/,/g, ""));
  if (frac !== null) return [first + frac, frac, first];
  return [first];
}

function solNumbers(sol) {
  const s = stripCommas(String(sol)
    .replace(/\\text\{([^}]*)\}/g, "$1")
    .replace(/\\frac\{([\d.]+)\}\{([\d.]+)\}/g, (m, a, b) => " " + (+a / +b) + " ")
    .replace(/\\[a-zA-Z]+/g, " ")
    .replace(/[{}*$]/g, " "));
  return (s.match(/-?[\d]+(?:\.\d+)?/g) || []).map(Number);
}

function normText(s) {
  return String(s || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\\text\{([^}]*)\}/g, "$1")
    .replace(/\\[a-zA-Z]+/g, " ")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase();
}

const all = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
const solutions = JSON.parse(fs.readFileSync(chunkPath, "utf8"));
const holdsObj = JSON.parse(fs.readFileSync(holdsPath, "utf8"));
const byUid = new Map(all.map((q) => [q.uid, q]));
const problems = [];

const solUids = Object.keys(solutions);
const holdUids = Object.keys(holdsObj);
if (solUids.length !== 609) problems.push(`expected 609 solutions, found ${solUids.length}`);
if (holdUids.length !== 193) problems.push(`expected 193 holds, found ${holdUids.length}`);
if (all.length !== 802) problems.push(`expected 802 shard questions, found ${all.length}`);

for (const uid of solUids) {
  if (uid in holdsObj) problems.push(`${uid}: in both chunk and holds`);
  const q = byUid.get(uid);
  if (!q) { problems.push(`${uid}: not in average.json`); continue; }
  if (q.type !== "MCQ" || typeof q.answer !== "string" || q.answer.length !== 1) {
    problems.push(`${uid}: unexpected answer type ${q.answer}`);
    continue;
  }
  const keyHtml = q.options[q.answer.charCodeAt(0) - 65];
  const cands = keyCands(keyHtml);
  const nums = solNumbers(solutions[uid]);
  const numericHit = cands.some((c) => nums.some((n) => Math.abs(n - c) < 0.1));
  const textHit = normText(keyHtml).length >= 4 && normText(solutions[uid]).includes(normText(keyHtml));
  if (!numericHit && !textHit) problems.push(`${uid}: solution does not reproduce keyed option`);
  if (q.detailed_solution && q.detailed_solution !== solutions[uid]) problems.push(`${uid}: existing shard solution differs from chunk`);
}
for (const [uid, reason] of Object.entries(holdsObj)) {
  const q = byUid.get(uid);
  if (!q) { problems.push(`${uid}: hold not in average.json`); continue; }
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
  file: "data/solutions/chunks/aptitude/chunk-apt-wave1-quant-average-01.json",
  count: shardUids.length,
  acceptedCount: solUids.length,
  heldCount: holdUids.length,
  status: "COMPLETED_WITH_HOLD",
  createdAt: existing?.createdAt ?? CHUNK_DATE,
  completedAt: existing?.completedAt ?? CHUNK_DATE,
  uids: shardUids,
};
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

console.log(`Integrated ${solUids.length} average solutions into average.json; manifest ${CHUNK_ID} COMPLETED_WITH_HOLD (${solUids.length} accepted, ${holdUids.length} held, count ${shardUids.length}).`);
