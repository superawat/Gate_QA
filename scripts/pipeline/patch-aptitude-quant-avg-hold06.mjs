import fs from 'node:fs';
import path from 'node:path';

const TARGET = path.resolve('public/data/aptitude/quant/average.json');
const arr = JSON.parse(fs.readFileSync(TARGET, 'utf8'));

const fixes = {
  'APT-QNT-13184': 'Total pulses production over five years: X = 13+15+12+14+11 = 65; Y = 12+14+13+15+13 = 67; Z = 14+13+15+12+15 = 69. Country Z has the maximum average production. This matches Option B (Z).',
  'APT-QNT-13185': 'Average percentage in S1 and S2 = (31 + 7) / 2 = 19%. Average percentage in S6 and S8 = (11 + 15) / 2 = 13%. Required percentage = (19 / 13) × 100 ≈ 146.15%. This matches Option D (146.15 percent).',
  'APT-QNT-13190': 'Average exports over the five years = (825 + 1014 + 1240 + 1522 + 1650) / 5 = 6251 / 5 = Rs. 1,250.2 lakhs. This matches Option A (Rs.1,250.2 lakhs).',
  'APT-QNT-13197': 'Average production of Plant 1 = (35 + 43 + 48 + 32 + 42) / 5 = 200 / 5 = 40 thousand. Average production of Plant 2 = (25 + 44 + 39 + 40 + 44) / 5 = 192 / 5 = 38.4 thousand. Difference = 1.6 thousand = 1600. This matches Option A (1600).',
  'APT-QNT-13209': 'Average sales of A, C, and F in 2013 = (50 + 60 + 40) / 3 = 150 / 3. Average sales of A, B, and C in 2014 = (70 + 35 + 80) / 3 = 185 / 3. Required percentage = (150 / 185) × 100 ≈ 81.08%. This matches Option A (81.08%).',
  'APT-QNT-13210': 'Total production from 2019 to 2022: Delhi = 600 + 450 + 350 + 800 = 2200; Kolkata = 500 + 400 + 150 + 650 = 1700. Ratio of averages = 2200 : 1700 = 22 : 17. This matches Option D (22 : 17).',
  'APT-QNT-13211': 'Average demand = (150 + 145 + 160 + 165 + 155) / 5 = 775 / 5 = 155 thousand. Companies with production ≥ 155 are A (155), C (172), and D (175) — 3 companies. This matches Option D (3).',
  'APT-QNT-13212': 'Average score for Cavin = (96 + 99 + 94 + 87 + 94) / 5 = 470 / 5 = 94%. This matches Option B (Cavin).',
  'APT-QNT-13213': 'Average sugar imports over the 7 years = (5325 + 4521 + 6231 + 8542 + 7456 + 6523 + 5544) / 7 = 44,142 / 7 = 6306 thousand tonnes. This matches Option A (6306).',
  'APT-QNT-13221': 'From the histogram, players scoring 30.5 runs or less = 6 (10.5–20.5) + 10 (20.5–30.5) = 16. This matches Option D (16).',
  'APT-QNT-13224': 'Average wheat production in the five states = (60 + 80 + 62 + 50 + 48) / 5 = 300 / 5 = 60 tonnes. This matches Option A (60 tonnes).',
  'APT-QNT-13226': 'Average black tea in 2014, 2015, and 2018 = (100 + 80 + 120) / 3 = 100 million tonnes. Average green tea in 2016, 2017, and 2019 = (100 + 130 + 110) / 3 = 340 / 3 ≈ 113.33 million tonnes. Difference = 113.33 − 100 = 13.33 million tonnes less. This matches Option C (Less, 13.33).',
  'APT-QNT-13243': 'Average production of A (2016–2018) = (38,000 + 41,000 + 53,000) / 3 = 44,000. Average production of C (2016–2018) = (51,000 + 57,000 + 63,000) / 3 = 57,000. Difference = 57,000 − 44,000 = 13,000. This matches Option C (13,000).',
  'APT-QNT-13244': 'Trade balance (Exports − Imports) by year: 2016 = 5, 2017 = 5, 2018 = 10, 2019 = 12. Average = (5 + 5 + 10 + 12) / 4 = 32 / 4 = ₹8 crore. This matches Option C (8).',
  'APT-QNT-13245': 'Average production of wheat = (650 + 800 + 680 + 700 + 640) / 5 = 3470 / 5 = 694. Average production of maize = (200 + 240 + 220 + 260 + 300) / 5 = 1220 / 5 = 244. Difference = 694 − 244 = 450. This matches Option B (450).',
  'APT-QNT-13246': 'Average sales of dealer C over the six months = (95 + 104 + 100 + 99 + 100 + 102) / 6 = 600 / 6 = 100. Dealer B sold fewer than 100 computers in 4 months: January (92), February (96), March (94), and April (97). This matches Option B (4).',
  'APT-QNT-13248': 'Average wage in the first five months (Jan–May) = (9500 + 9400 + 9600 + 8000 + 8500) / 5 = 45,000 / 5 = ₹9,000. This matches Option B (9,000).',
  'APT-QNT-13253': 'Runs in the first 6 overs = 4 + 15 + 8 + 7 + 10 + 3 = 47. Total runs in 9 overs = 9 × 9 = 81, so overs 7, 8, and 9 sum to 81 − 47 = 34. Let runs in the 8th over be x; then 7th = x + 5 and 9th = x + 11. Thus, 3x + 16 = 34 → 3x = 18 → x = 6. This matches Option C (6).',
  'APT-QNT-13254': 'For Statement I, L(Y1) / M(Y1) = 60 / 25 = 240% ≠ 24% (incorrect). For Statement II, L(Y4) : M(Y4) = 15 : 50 = 3 : 10 ≠ 10 : 3 (incorrect). For Statement III, average of L in Y2 and Y3 = (40 + 20) / 2 = 30 (correct). Statements I and II are NOT correct. This matches Option D (I and II).',
  'APT-QNT-13256': 'From the pie chart, O = 80°, A = 90°, and AB = 70°. Average of A and AB = (90° + 70°) / 2 = 80°. Required ratio = 80° : 80° = 1 : 1. This matches Option B (1 : 1).',
};

let n = 0;
for (const q of arr) {
  if (fixes[q.uid]) {
    q.detailed_solution = fixes[q.uid];
    n++;
  }
}
fs.writeFileSync(TARGET, JSON.stringify(arr, null, 2) + '\n', 'utf8');
console.log(`Updated average.json: ${n} solved (remaining missing: ${arr.filter(q => !q.detailed_solution).length})`);

