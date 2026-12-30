import fs from 'node:fs';
import path from 'node:path';

const targetPath = path.resolve('public/data/aptitude/reasoning/inequality.json');
const items = JSON.parse(fs.readFileSync(targetPath, 'utf8'));

const patches = {
  'APT-RSN-7793':
    'From the net, the opposite pairs are: 4 ↔ 1, 6 ↔ 2, and 5 ↔ 3.\n' +
    'Dice A shows 1, 4, 2 (1 and 4 are opposite — invalid).\n' +
    'Dice B shows 6, 1, 3 (valid).\n' +
    'Dice C shows 5, 1, 6 (valid).\n' +
    'Dice D shows 2, 3, 6 (6 and 2 are opposite — invalid).\n' +
    'Therefore, only B and C can be formed.\n' +
    'This matches Option D (Only B and C).',

  'APT-RSN-7806':
    'From the net, the opposite pairs are: 6 ↔ 1, 3 ↔ 5, and 2 ↔ 4.\n' +
    'Box A shows 6, 3, 4 (valid).\n' +
    'Box B shows 6, 4, 2 (2 and 4 are opposite — invalid).\n' +
    'Box C shows 3, 1, 2 (valid).\n' +
    'Box D shows 3, 5, 4 (3 and 5 are opposite — invalid).\n' +
    'Therefore, only A and C can be formed.\n' +
    'This matches Option C (Only A and C).',

  'APT-RSN-7905':
    'Counting rectangles across the four corner clusters plus the central connecting shape:\n' +
    'Each overlapping pair of small boxes/arms contributes rectangles of single and combined widths, yielding a total of 17 rectangles.\n' +
    'This matches Option C (17).',

  'APT-RSN-7971':
    'Counting triangles systematically in the figure (upper-half, lower-half, and combined triangles formed by the diagonals and dividing lines): there are 6 triangles in each symmetric half, giving 6 + 6 = 12 triangles in total.\n' +
    'This matches Option A (12).',

  'APT-RSN-8011':
    'From the 3-3 staggered net, the opposite pairs are: 2 ↔ 3, 6 ↔ 5, and 1 ↔ 4.\n' +
    'Dice A shows 6, 1, 3 (valid).\n' +
    'Dice B shows 5, 1, 6 (5 and 6 are opposite — invalid).\n' +
    'Dice C shows 2, 3, 6 (2 and 3 are opposite — invalid).\n' +
    'Dice D shows 1, 4, 2 (1 and 4 are opposite — invalid).\n' +
    'Therefore, only A can be formed.\n' +
    'This matches Option B (Only A).',

  'APT-RSN-8050':
    'In both positions of the dice, the common face L is on the front. The four adjacent faces visible around L are 7, F, 8, and 9.\n' +
    'So L is opposite to the unseen sixth face, while F is adjacent to L.\n' +
    'Since the first dice shows 7 adjacent to F, the remaining adjacent faces around F include 8 and L (Option A).\n' +
    'This matches Option A (8 and L).',

  'APT-RSN-8240':
    'Counting triangles in the nested horizontal arrowhead figure:\n' +
    'There are 3 base triangles sharing the left vertex, 2 inner nested triangles, 1 inverted central triangle, and 2 outer combined triangles, giving 8 triangles in total.\n' +
    'This matches Option A (8).',

  'APT-RSN-8337':
    'From the staggered net, the opposite pairs are: 1 ↔ 7, 2 ↔ 9, and 5 ↔ 8.\n' +
    'Cube A shows 2, 7, 8 (valid).\n' +
    'Cube B shows 9, 8, 2 (2 and 9 are opposite — invalid).\n' +
    'Cube C shows 1, 5, 7 (1 and 7 are opposite — invalid).\n' +
    'Cube D shows 2, 5, 7 (valid).\n' +
    'Therefore, only A and D can be formed.\n' +
    'This matches Option B (Only A and D).',

  'APT-RSN-8433':
    'From the net, the opposite pairs are: 3 ↔ 5, 2 ↔ 6, and 1 ↔ 4.\n' +
    'Dice A shows 1, 2, 3 (valid).\n' +
    'Dice B shows 6, 4, 5 (valid).\n' +
    'Dice C shows 4, 1, 6 (1 and 4 are opposite — invalid).\n' +
    'Dice D shows 2, 6, 3 (2 and 6 are opposite — invalid).\n' +
    'Therefore, only A and B can be formed.\n' +
    'This matches Option C (Only A and B).',

  'APT-RSN-8461':
    'From the net, the opposite pairs are: A ↔ C, T ↔ J, and F ↔ L.\n' +
    'Cube A shows A, T, F (valid).\n' +
    'Cube B shows F, T, C (valid).\n' +
    'Cube C shows C, A, J (A and C are opposite — invalid).\n' +
    'Cube D shows L, T, F (F and L are opposite — invalid).\n' +
    'Therefore, only A and B can be formed.\n' +
    'This matches Option A (Only A and B).',

  'APT-RSN-8495':
    'From the staggered net, the opposite pairs are: m ↔ o, a ↔ c, and d ↔ e.\n' +
    'Cube A shows m, c, e (valid).\n' +
    'Cube B shows o, e, m (m and o are opposite — invalid).\n' +
    'Cube C shows a, d, c (a and c are opposite — invalid).\n' +
    'Cube D shows m, d, c (valid).\n' +
    'Therefore, only A and D can be formed.\n' +
    'This matches Option A (Only A and D).',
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
console.log(`Updated ${updated} items in reasoning/inequality.json. Remaining missing: ${remaining}`);

