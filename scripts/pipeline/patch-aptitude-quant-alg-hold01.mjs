import fs from 'node:fs';
import path from 'node:path';

const targetPath = path.resolve('public/data/aptitude/quant/algebra.json');
const items = JSON.parse(fs.readFileSync(targetPath, 'utf8'));

const patches = {
  'APT-QNT-7264':
    'In both positions of the dice, the common face J is on top. The remaining visible faces at corresponding positions are opposite to each other:\n' +
    'Left face T (first dice) is opposite to left face X (second dice).\n' +
    'Right face E is opposite to right face I.\n' +
    'Therefore, T is opposite to X.\n' +
    'This matches Option D (T).',

  'APT-QNT-7272':
    'The equation is 28 _ 4 _ 3 _ 9 _ 42 _ 12.\n' +
    'Testing Option C (÷, ×, +, =, −):\n' +
    '28 ÷ 4 × 3 + 9 = 42 − 12\n' +
    'LHS = 7 × 3 + 9 = 21 + 9 = 30.\n' +
    'RHS = 42 − 12 = 30.\n' +
    'Since LHS = RHS, Option C balances the equation.\n' +
    'This matches Option C (÷, × , +, =, -).',

  'APT-QNT-7317':
    'In both positions of the dice, the common face R is on the right side. The remaining visible faces at corresponding positions are opposite to each other:\n' +
    'Top face V is opposite to top face E.\n' +
    'Left face C is opposite to left face X.\n' +
    'Therefore, X is opposite to C.\n' +
    'This matches Option A (X).',

  'APT-QNT-7377':
    'In both positions of the dice, the common face X is on top. The remaining visible faces at corresponding positions are opposite to each other:\n' +
    'Left face T is opposite to left face M.\n' +
    'Right face S is opposite to right face R.\n' +
    'Therefore, S is opposite to R.\n' +
    'This matches Option A (S).',

  'APT-QNT-7485':
    'In both positions of the dice, the common face A is on the front. The four adjacent faces visible are I, E, Y, and R.\n' +
    'The only remaining letter not adjacent to A is P, so P must be opposite to A.\n' +
    'This matches Option B (A).',

  'APT-QNT-7548':
    'In both positions of the dice, the common face V is on the right side. The four adjacent faces visible are Z, X, Y, and W.\n' +
    'The only remaining letter not adjacent to V is U, so V is opposite to U.\n' +
    'This matches Option D (V).',

  'APT-QNT-7587':
    'In both positions of the dice, the common face X is on top. The remaining visible faces at corresponding positions are opposite to each other:\n' +
    'Right face XI (first dice) is opposite to right face XIV (second dice).\n' +
    'Left face XIII is opposite to left face IX.\n' +
    'Therefore, XI is opposite to XIV.\n' +
    'This matches Option A (XI).',

  'APT-QNT-7603':
    'In both positions of the dice, the common face W is on the right side. The four adjacent faces visible are U, V, Y, and Z.\n' +
    'The only remaining letter not adjacent to W is X, so W is opposite to X.\n' +
    'This matches Option A (W).',
};

let updated = 0;
for (const item of items) {
  const sol = patches[item.uid];
  if (sol) {
    item.detailed_solution = sol;
    updated++;
  }
}

const expected = Object.keys(patches).length;
if (updated !== expected) {
  throw new Error(`Expected ${expected} updates, got ${updated}`);
}

fs.writeFileSync(targetPath, JSON.stringify(items, null, 2) + '\n', 'utf8');
const remaining = items.filter((x) => !x.detailed_solution).length;
console.log(`Updated ${updated} items in quant/algebra.json. Remaining missing: ${remaining}`);

