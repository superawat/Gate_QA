import fs from 'node:fs';
import path from 'node:path';

const CHUNK_DIR = path.resolve('data/solutions/chunks/aptitude');
const TARGET_FILE = path.resolve('public/data/aptitude/quant/data-interpretation.json');
const MANIFEST_FILE = path.resolve('data/solutions/chunks/manifest.json');
const CHUNK_ID = 'CHUNK-APT-WAVE1-QUANT-DATA-INTERPRETATION-01';

const merged = {};
const holds = {};

for (let i = 1; i <= 31; i++) {
  const nn = String(i).padStart(2, '0');
  const solPath = path.join(CHUNK_DIR, `di-slice-${nn}.json`);
  const holdPath = path.join(CHUNK_DIR, `di-slice-${nn}.holds.json`);

  if (!fs.existsSync(solPath)) {
    throw new Error(`Missing slice file: ${solPath}`);
  }
  const solData = JSON.parse(fs.readFileSync(solPath, 'utf8'));
  for (const [uid, entry] of Object.entries(solData)) {
    const html = typeof entry === 'string' ? entry : entry.solution_html;
    if (!html || typeof html !== 'string') {
      throw new Error(`Invalid solution entry for ${uid} in di-slice-${nn}.json`);
    }
    merged[uid] = html;
  }

  if (fs.existsSync(holdPath)) {
    const holdData = JSON.parse(fs.readFileSync(holdPath, 'utf8'));
    if (Array.isArray(holdData)) {
      for (const h of holdData) {
        if (h && h.uid) holds[h.uid] = h.reason || 'HOLD';
      }
    } else if (holdData && typeof holdData === 'object') {
      for (const [uid, reason] of Object.entries(holdData)) {
        holds[uid] = reason;
      }
    }
  }
}

const questions = JSON.parse(fs.readFileSync(TARGET_FILE, 'utf8'));
let integrated = 0;
let alreadyPresent = 0;
for (const q of questions) {
  if (merged[q.uid]) {
    if (q.detailed_solution === merged[q.uid]) {
      alreadyPresent++;
    } else {
      q.detailed_solution = merged[q.uid];
      integrated++;
    }
  }
}

fs.writeFileSync(TARGET_FILE, JSON.stringify(questions, null, 2) + '\n', 'utf8');

const manifest = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8'));
if (!manifest.chunks) manifest.chunks = {};
manifest.chunks[CHUNK_ID] = {
  id: CHUNK_ID,
  domain: 'aptitude',
  section: 'quant',
  topic: 'data-interpretation',
  status: 'COMPLETED',
  total_questions: questions.length,
  solved_count: Object.keys(merged).length,
  hold_count: Object.keys(holds).length,
  holds: Object.keys(holds),
  updated_at: new Date().toISOString(),
};
fs.writeFileSync(MANIFEST_FILE, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

console.log(
  `Merged ${Object.keys(merged).length} solved, ${Object.keys(holds).length} holds out of ${questions.length} questions (updated: ${integrated}, unchanged: ${alreadyPresent}).`
);

