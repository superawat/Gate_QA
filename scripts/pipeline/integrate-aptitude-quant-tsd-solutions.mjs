import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sourcePath = path.join(root, 'public/data/aptitude/quant/time-speed-and-distance.json');
const chunkPath = path.join(root, 'data/solutions/chunks/aptitude/chunk-apt-wave1-quant-time-speed-distance-01.json');
const holdsPath = path.join(root, 'data/solutions/chunks/aptitude/chunk-apt-wave1-quant-time-speed-distance-01.holds.json');
const manifestPath = path.join(root, 'data/solutions/chunks/manifest.json');
const CHUNK_ID = 'CHUNK-APT-WAVE1-QUANT-TIME-SPEED-DISTANCE-01';
const CHUNK_DATE = '2026-12-29T00:00:00.000Z';

const all = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
const solutions = JSON.parse(fs.readFileSync(chunkPath, 'utf8'));
const holdsObj = JSON.parse(fs.readFileSync(holdsPath, 'utf8'));

let updated = 0;
for (const q of all) {
  if (solutions[q.uid] !== undefined) {
    if (q.detailed_solution !== solutions[q.uid]) {
      q.detailed_solution = solutions[q.uid];
      updated++;
    }
  }
}

const outJson = JSON.stringify(all, null, 2) + '\n';
fs.writeFileSync(sourcePath, outJson, 'utf8');
const sha = crypto.createHash('sha256').update(outJson).digest('hex').toUpperCase();

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const existing = manifest.chunks[CHUNK_ID];
const shardUids = all.map((q) => q.uid);
const status = Object.keys(holdsObj).length > 0 ? 'COMPLETED_WITH_HOLD' : 'COMPLETED';
manifest.chunks[CHUNK_ID] = {
  chunkId: CHUNK_ID,
  branch: 'aptitude',
  subject: 'Quant',
  file: 'data/solutions/chunks/aptitude/chunk-apt-wave1-quant-time-speed-distance-01.json',
  count: shardUids.length,
  acceptedCount: Object.keys(solutions).length,
  heldCount: Object.keys(holdsObj).length,
  status,
  createdAt: existing?.createdAt ?? CHUNK_DATE,
  completedAt: existing?.completedAt ?? CHUNK_DATE,
  uids: shardUids,
};
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

console.log(`Integrated ${updated} newly updated solutions (${Object.keys(solutions).length} total) into ${sourcePath}`);
console.log(`Shard SHA-256: ${sha}`);
console.log(`Manifest updated: ${CHUNK_ID} -> ${status}`);

