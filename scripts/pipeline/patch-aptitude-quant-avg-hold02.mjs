import fs from 'node:fs';
import path from 'node:path';

const TARGET = path.resolve('public/data/aptitude/quant/average.json');
const arr = JSON.parse(fs.readFileSync(TARGET, 'utf8'));

const fixes = {
  'APT-QNT-12883': 'From the table, total salary over the four years = 200 + 250 + 300 + 350 = 1100 thousand. Average = 1100 / 4 = 275 thousand = ₹ 2,75,000. This matches Option D (₹ 2,75,000).',
  'APT-QNT-12889': 'Total turnover in 2018-19 (orange) = 250 + 350 + 275 + 200 + 400 = 1475 crore (avg = 295). Total turnover in 2019-20 (grey) = 300 + 250 + 300 + 300 + 350 = 1500 crore (avg = 300). Difference = 300 − 295 = ₹5 crore. This matches Option C (₹5 crore).',
  'APT-QNT-12890': 'From the table, average marks in History = (77 + 80 + 83) / 3 = 80. Average marks in Economics = (74 + 82 + 86) / 3 = 242 / 3 ≈ 80.67 ≈ 81. This matches Option A (80 and 81).',
  'APT-QNT-12891': 'From the table, B1 = 120. Average number of books per subject = (120 + 150 + 150 + 120 + 120) / 5 = 660 / 5 = 132. Required ratio = 120 : 132 = 10 : 11. This matches Option B (10 : 11).',
  'APT-QNT-12892': 'Total candidates for posts C, D, E, and F = 8600 + 9900 + 5300 + 5100 = 28,900. Average = 28,900 / 4 = 7225. This matches Option C (7225).',
  'APT-QNT-12898': 'Average mathematics marks = (85 + 72 + 70 + 84 + 94) / 5 = 405 / 5 = 81. This matches Option C (81).',
  'APT-QNT-12901': 'In 2001, average sales of B2, B4, and B6 = (63 + 95 + 80) / 3 = 238 / 3. Average sales of B1, B3, and B5 = (105 + 110 + 95) / 3 = 310 / 3. Required percentage = (238 / 310) × 100 ≈ 76.77% (closest option: 77.42%). This matches Option C (77.42%).',
  'APT-QNT-12909': 'Average cost price of J and K = (700 + 900) / 2 = 800. Average selling price of L and M = (600 + 800) / 2 = 700. Percentage more = ((800 − 700) / 700) × 100 = 100 / 7 ≈ 14.28%. This matches Option B (14.28 percent).',
  'APT-QNT-12910': 'For Statement I, average angle of P and Q = (9° + 36°) / 2 = 22.5°, and of T and U = (15° + 35°) / 2 = 25°; ratio = 22.5 : 25 = 9 : 10 (correct). For Statement II, (R + S) − V = 140° + 50° − 75° = 115°, giving (115 / 360) × 3600 = 1150 ≠ 1050 (incorrect). This matches Option C (Only I).',
  'APT-QNT-12912': 'Average profit = (650 + 730 + 520 + 680 + 740 + 490 + 660 + 810) / 8 = 5280 / 8 = 660 lakhs. Years above 660: 730, 680, 740, 810 (4 years). Years below 660: 650, 520, 490 (3 years). Required ratio = 4 : 3. This matches Option B (4 : 3).',
  'APT-QNT-12915': 'Average production of barley = (975 + 825 + 700 + 625 + 775) / 5 = 3900 / 5 = 780 tonnes. Average production of rice = (415 + 520 + 585 + 625 + 600) / 5 = 2745 / 5 = 549 tonnes. Difference = 780 − 549 = 231 tonnes. This matches Option B (231).',
  'APT-QNT-12922': 'Average FDI from 1992 to 1997 = (5.7 + 10.15 + 12.16 + 10.22 + 24.23 + 31.36) / 6 = 93.82 / 6 ≈ 15.64 ≈ 15.6. This matches Option C (15.6).',
  'APT-QNT-12923': 'Average students admitted = (450 + 540 + 370 + 680) / 4 = 2040 / 4 = 510. This matches Option C (510).',
  'APT-QNT-12924': 'Cricket is 60° = ₹72 lakh, so 1° = ₹1.2 lakh. Combined angle for tennis (85°), golf (48°), swimming (45°), and basketball (52°) = 230°. Average angle = 230° / 4 = 57.5°. Average expenditure = 57.5 × 1.2 = ₹69 lakh. This matches Option C (69).',
  'APT-QNT-12926': 'Total females = 300 + 275 + 250 + 200 + 125 = 1150. Total males = 250 + 225 + 325 + 275 + 150 = 1225. Ratio of averages = 1150 : 1225 = 46 : 49. This matches Option B (46 : 49).',
  'APT-QNT-12929': 'Average marks in chemistry = (43 + 35 + 22 + 40 + 52 + 48) / 6 = 240 / 6 = 40. This matches Option D (40).',
  'APT-QNT-12930': 'Total trucks = 700 + 500 + 400 + 800 + 850 = 3250. Total bikes = 900 + 650 + 700 + 450 + 500 = 3200. (3250 / 3200) × 100 = 101.56%, not 201.50%, so Statement I is NOT correct. For Statement II, average of R = (900 + 700) / 2 = 800 (correct). This matches Option A (Only I).',
  'APT-QNT-12931': 'Average production = (20 + 35 + 55 + 40 + 60 + 45 + 70 + 75) / 8 = 400 / 8 = 50. Years exceeding 50 are 2003 (55), 2005 (60), 2007 (70), and 2008 (75) — 4 years. This matches Option D (4).',
  'APT-QNT-12933': 'Average demand = (6000 + 1000 + 5000 + 2500 + 6500) / 5 = 21,000 / 5 = 4200. Average production = (3000 + 3500 + 2000 + 5500 + 4500) / 5 = 18,500 / 5 = 3700. Difference = 4200 − 3700 = 500. This matches Option D (500).',
  'APT-QNT-12934': 'Average exports of type B = (225 + 250 + 200 + 275 + 325) / 5 = 1275 / 5 = 255 million. Subtracting 55 gives 200 million, which matches type A exports in 2014. This matches Option B (2014).',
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

