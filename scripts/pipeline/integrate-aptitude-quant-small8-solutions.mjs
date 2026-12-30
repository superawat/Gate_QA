import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = process.cwd();
const MANIFEST_PATH = path.join(ROOT, 'data/solutions/chunks/manifest.json');
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

const TOPICS = [
  { slug: 'boat-and-stream', chunkId: 'CHUNK-APT-WAVE1-QUANT-BOAT-STREAM-01', file: 'chunk-apt-wave1-quant-boat-stream-01.json' },
  { slug: 'partnership', chunkId: 'CHUNK-APT-WAVE1-QUANT-PARTNERSHIP-01', file: 'chunk-apt-wave1-quant-partnership-01.json' },
  { slug: 'coordinate-geometry', chunkId: 'CHUNK-APT-WAVE1-QUANT-COORDINATE-GEOMETRY-01', file: 'chunk-apt-wave1-quant-coordinate-geometry-01.json' },
  { slug: 'compound-interest', chunkId: 'CHUNK-APT-WAVE1-QUANT-COMPOUND-INTEREST-01', file: 'chunk-apt-wave1-quant-compound-interest-01.json' },
  { slug: 'pipe-and-cistern', chunkId: 'CHUNK-APT-WAVE1-QUANT-PIPE-CISTERN-01', file: 'chunk-apt-wave1-quant-pipe-cistern-01.json' },
  { slug: 'probability', chunkId: 'CHUNK-APT-WAVE1-QUANT-PROBABILITY-01', file: 'chunk-apt-wave1-quant-probability-01.json' },
  { slug: 'discount', chunkId: 'CHUNK-APT-WAVE1-QUANT-DISCOUNT-01', file: 'chunk-apt-wave1-quant-discount-01.json' },
  { slug: 'installment', chunkId: 'CHUNK-APT-WAVE1-QUANT-INSTALLMENT-01', file: 'chunk-apt-wave1-quant-installment-01.json' },
];

const now = new Date().toISOString();
let grandTotal = 0;

for (const t of TOPICS) {
  const shardPath = path.join(ROOT, 'public/data/aptitude/quant', `${t.slug}.json`);
  const chunkPath = path.join(ROOT, 'data/solutions/chunks/aptitude', t.file);
  const shard = JSON.parse(fs.readFileSync(shardPath, 'utf8'));
  const solutions = JSON.parse(fs.readFileSync(chunkPath, 'utf8'));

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
  const payload = JSON.stringify(shard, null, 2) + '\n';
  fs.writeFileSync(shardPath, payload, 'utf8');
  const hash = crypto.createHash('sha256').update(payload).digest('hex').toUpperCase();

  manifest.chunks[t.chunkId] = {
    chunkId: t.chunkId,
    branch: 'aptitude',
    subject: 'quant',
    file: `data/solutions/chunks/aptitude/${t.file}`,
    count: shard.length,
    acceptedCount: total,
    heldCount: shard.length - total,
    status: total === shard.length ? 'COMPLETED' : 'COMPLETED_WITH_HOLD',
    createdAt: manifest.chunks[t.chunkId]?.createdAt || now,
    completedAt: now,
    uids,
  };
  grandTotal += total;
  console.log(`${t.slug}: integrated ${updated} new (${total}/${shard.length}) | Shard SHA-256: ${hash}`);
}

fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`Total integrated across 8 topics: ${grandTotal}`);

