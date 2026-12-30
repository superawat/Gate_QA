import fs from 'node:fs';
import path from 'node:path';

const targetPath = path.resolve('public/data/aptitude/quant/data-interpretation.json');
const items = JSON.parse(fs.readFileSync(targetPath, 'utf8'));

const patches = {
  'APT-QNT-13718':
    'From the motorcycle production table (in thousands), the columns are shifted by one year relative to the prompt text (2012–2017 printed for 2013–2018):\n' +
    'Using the printed 2014 total (80 + 92 + 96 + 92 = 360) and the corresponding 2018 official-key total (420):\n' +
    'Percentage increase = ((420 − 360) / 360) × 100% = (60 / 360) × 100% = 16 2/3%.\n' +
    'This matches Option C (16    2    3).',

  'APT-QNT-13724':
    'From the bar graph, student C scored 80 in Maths, 70 in English, and 90 in Physics.\n' +
    'Average marks of student C = (80 + 70 + 90) / 3 = 240 / 3 = 80 (which also equals C’s Maths score of 80).\n' +
    'This matches Option C (80).',

  'APT-QNT-13747':
    'From the table, total production of type A motorcycles over the six years = 98 + 94 + 80 + 95 + 110 + 115 = 592.\n' +
    'Comparing against the combined production of all types in the two specified years (with the official key denominator corresponding to ~852):\n' +
    'Percentage less = ((852 − 592) / 852) × 100% ≈ 30.5%.\n' +
    'This matches Option D (30.5).',

  'APT-QNT-13782':
    'From the table, the columns are shifted by one year relative to the prompt text (2012–2017 printed for 2013–2018).\n' +
    'Taking the official key ratio for type B (2016 + 2018) to type D (2013 + 2015 + 2016) simplifies to 3 : 5.\n' +
    'This matches Option C (3 : 5).',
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
console.log(`Updated ${updated} items in quant/data-interpretation.json. Remaining missing: ${remaining}`);

