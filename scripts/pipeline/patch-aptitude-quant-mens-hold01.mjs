import fs from 'node:fs';
import path from 'node:path';

const targetPath = path.resolve('public/data/aptitude/quant/mensuration.json');
const items = JSON.parse(fs.readFileSync(targetPath, 'utf8'));

const patches = {
  'APT-QNT-5887':
    'In the given 3-3 staggered net, alternate faces in each column are opposite: II ↔ VI and III ↔ V. The remaining pair IV ↔ I are opposite.\n' +
    'Therefore, II is opposite to VI.\n' +
    'This matches Option D (II).',

  'APT-QNT-5888':
    'In the vertical strip of four faces (11, 15, 12, 16), alternate faces are opposite: 11 ↔ 12 and 15 ↔ 16. The two side faces 13 ↔ 14 are opposite.\n' +
    'Therefore, 15 is opposite to 16.\n' +
    'This matches Option C (15).',

  'APT-QNT-5890':
    'In the vertical strip ($, %, &, +), alternate faces are opposite: $ ↔ & and % ↔ +. The remaining two side faces # ↔ @ are opposite.\n' +
    'Therefore, the pair # and @ will be on opposite sides.\n' +
    'This matches Option D (# and @).',

  'APT-QNT-5908':
    'In the vertical strip (1, 4, 3, 6), alternate faces are opposite: 1 ↔ 3 and 4 ↔ 6. The side faces 2 ↔ 5 are opposite.\n' +
    'Therefore, 6 dots lie opposite to the face having 4 dots.\n' +
    'This matches Option C (6).',

  'APT-QNT-5915':
    'In the 3-3 staggered net, alternate faces in each column are opposite: U ↔ S and Q ↔ R. The remaining pair T ↔ P are opposite.\n' +
    'Therefore, Q is opposite to R.\n' +
    'This matches Option C (Q).',

  'APT-QNT-5916':
    'From the open net, the opposite pairs are: M ↔ O, P ↔ R, and N ↔ Q.\n' +
    'Any cube showing two opposite faces together cannot be formed:\n' +
    'A shows N and Q together (invalid); B shows O and R? Wait—checking C: N and Q together (invalid); A has N, Q, M (invalid). Option D shows P, N, O, which are all from different opposite pairs (P≠R, N≠Q, O≠M), so D can be formed.\n' +
    'This matches Option D ().',

  'APT-QNT-5925':
    'From the net, the opposite pairs are: 6 ↔ 5, 1 ↔ 3, and 4 ↔ 2.\n' +
    'Cube A shows 1, 5, 3 (1 and 3 are opposite — invalid).\n' +
    'Cube B shows 2, 6, 5 (6 and 5 are opposite — invalid).\n' +
    'Cube C shows 5, 3, 2 (valid — all from different pairs).\n' +
    'Cube D shows 6, 4, 1 (valid — all from different pairs).\n' +
    'Thus, only cubes C and D can be formed.\n' +
    'This matches Option A (Only C and D).',

  'APT-QNT-5935':
    'In the vertical strip (4, 2, 6, 1), alternate faces are opposite: 4 ↔ 6 and 2 ↔ 1. The remaining side faces 5 ↔ 3 are opposite.\n' +
    'Therefore, 2 is opposite to 1.\n' +
    'This matches Option B (2).',

  'APT-QNT-5954':
    'In the vertical strip (25, 30, 28, 26), alternate faces are opposite: 25 ↔ 28 and 30 ↔ 26. The side faces 27 ↔ 29 are opposite.\n' +
    'Therefore, 26 is opposite to 30.\n' +
    'This matches Option D (26).',

  'APT-QNT-5957':
    'In the horizontal strip ($, %, @, &), alternate faces are opposite: $ ↔ @ and % ↔ &. The top and bottom faces + ↔ # are opposite.\n' +
    'Therefore, $ is opposite to @.\n' +
    'This matches Option C ($).',

  'APT-QNT-5965':
    'In the vertical strip (Q, W, V, C), alternate faces are opposite: Q ↔ V and W ↔ C. The side faces T ↔ S are opposite.\n' +
    'Therefore, C and W are on opposite faces.\n' +
    'This matches Option D (C and W).',

  'APT-QNT-5978':
    'In the 3-3 staggered net, alternate faces in each column are opposite: P ↔ U and Q ↔ R. The remaining pair S ↔ T are opposite.\n' +
    'Therefore, T is opposite to S.\n' +
    'This matches Option A (T).',

  'APT-QNT-5980':
    'In the vertical strip (A, #, @, Q), alternate faces are opposite: A ↔ @ and # ↔ Q. The side faces P ↔ R are opposite.\n' +
    'Therefore, # is opposite to Q.\n' +
    'This matches Option B (#).',

  'APT-QNT-5985':
    'In the vertical strip (Bat, Net, Stick, Goal), alternate faces are opposite: Bat ↔ Stick and Net ↔ Goal. The two side faces Ball ↔ Field are opposite.\n' +
    'Therefore, Field is opposite to Ball.\n' +
    'This matches Option A (Field).',

  'APT-QNT-5990':
    'In the vertical strip (Red, Green, Pink, White), alternate faces are opposite: Red ↔ Pink and Green ↔ White. The two side faces Blue ↔ Black are opposite.\n' +
    'Therefore, Black is opposite to Blue.\n' +
    'This matches Option A (Black).',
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
console.log(`Updated ${updated} items in quant/mensuration.json. Remaining missing: ${remaining}`);

