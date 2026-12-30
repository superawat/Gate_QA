import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = process.cwd();
const SHARD_PATH = path.join(ROOT, 'public/data/aptitude/quant/linear-circular-race.json');
const CHUNK_PATH = path.join(ROOT, 'data/solutions/chunks/aptitude/chunk-apt-wave1-quant-linear-circular-race-01.json');
const MANIFEST_PATH = path.join(ROOT, 'data/solutions/chunks/manifest.json');
const CHUNK_ID = 'CHUNK-APT-WAVE1-QUANT-LINEAR-CIRCULAR-RACE-01';

const shard = JSON.parse(fs.readFileSync(SHARD_PATH, 'utf8'));
const solutions = JSON.parse(fs.readFileSync(CHUNK_PATH, 'utf8'));
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

let updated = 0;
let total = 0;
const uids = [];
for (const q of shard) {
  const sol = solutions[q.uid];
  if (typeof sol === 'string' && sol.length > 0) {
    if (q.detailed_solution !== sol) {
      q.detailed_solution = sol;
      updated++;
    }
    total++;
    uids.push(q.uid);
  }
}

const shardPayload = JSON.stringify(shard, null, 2) + '\n';
fs.writeFileSync(SHARD_PATH, shardPayload, 'utf8');
const shardHash = crypto.createHash('sha256').update(shardPayload).digest('hex').toUpperCase();

const now = new Date().toISOString();
manifest.chunks[CHUNK_ID] = {
  chunkId: CHUNK_ID,
  branch: 'aptitude',
  subject: 'quant',
  file: 'data/solutions/chunks/aptitude/chunk-apt-wave1-quant-linear-circular-race-01.json',
  count: shard.length,
  acceptedCount: total,
  heldCount: shard.length - total,
  status: total === shard.length ? 'COMPLETED' : 'COMPLETED_WITH_HOLD',
  createdAt: manifest.chunks[CHUNK_ID]?.createdAt || now,
  completedAt: now,
  uids,
};
fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

console.log(`Integrated ${updated} newly updated solutions (${total} total) into ${SHARD_PATH}`);
console.log(`Shard SHA-256: ${shardHash}`);
console.log(`Manifest updated: ${CHUNK_ID} -> ${manifest.chunks[CHUNK_ID].status}`);

