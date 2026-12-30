import fs from 'node:fs';
import path from 'node:path';

const TARGET = path.resolve('public/data/aptitude/quant/average.json');
const arr = JSON.parse(fs.readFileSync(TARGET, 'utf8'));

const fixes = {
  'APT-QNT-12802': 'From the bar graph, total export of diamonds over the 7 years = 7.2 + 8.5 + 9.8 + 10.9 + 11.8 + 11.5 + 12.4 = 72.1 crores. Average = 72.1 / 7 = 10.3 crores. This matches Option B (10.3).',
  'APT-QNT-12803': 'Average vehicles manufactured by B from 2011 to 2014 = (270 + 250 + 289 + 310) / 4 = 1119 / 4 = 279.75 thousand. Since this is a 24% increase over A in 2009, vehicles manufactured by A in 2009 = 279.75 / 1.24 ≈ 225.6 thousand. This matches Option D (225.6).',
  'APT-QNT-12805': 'Average exports of type B cars = (225 + 250 + 200 + 275 + 325) / 5 = 1275 / 5 = 255 million. Adding 20 million gives 275 million. From the bar graph, exports of type A cars equal 275 million in 2016. This matches Option C (2016).',
  'APT-QNT-12809': 'Total exports over the 5 years = 400 + 420 + 550 + 480 + 620 = 2470 crores. Total imports = 350 + 380 + 420 + 450 + 580 = 2180 crores. Since both averages divide by 5, the ratio of averages equals 2470 : 2180 = 247 : 218. This matches Option D (247 : 218).',
  'APT-QNT-12810': 'Using central angles directly: average of G and H = (13° + 73°) / 2 = 43°. Average of D and I = (17° + 53°) / 2 = 35°. Percentage more = ((43 − 35) / 35) × 100 = 800 / 35 ≈ 22.86%. This matches Option D (22.86 percent).',
  'APT-QNT-12811': 'From the pie chart, blood group O = 80°, A = 90°, and AB = 70°. Average of A and AB = (90° + 70°) / 2 = 80°. Required ratio = 80° : 80° = 1 : 1. This matches Option B (1 : 1).',
  'APT-QNT-12817': 'From the table, wheat production from 2015 to 2019 = 2500 + 4218 + 3482 + 4500 + 3300 = 18,000 tonnes. Average = 18,000 / 5 = 3600 tonnes. This matches Option A (3600).',
  'APT-QNT-12826': 'Average sales of A, C, and F in 2021 = (80 + 95 + 70) / 3 = 245 / 3. Average sales of A, B, and C in 2022 = (105 + 65 + 110) / 3 = 280 / 3. Required percentage = (245 / 280) × 100 = 87.5%. This matches Option A (87.5%).',
  'APT-QNT-12828': 'Average revenue from product A = (98 + 94 + 80 + 95 + 110 + 115) / 6 = 592 / 6 ≈ 98.67 crores. Revenue from product D exceeds 98.67 in 2 years: 2013 (102) and 2017 (102). This matches Option D (2).',
  'APT-QNT-12837': 'Average for institute F in 2015, 2017, and 2018 = (230 + 220 + 210) / 3 = 220. Average for all six institutes in 2014 = (110 + 120 + 140 + 125 + 150 + 165) / 6 = 810 / 6 = 135. Difference = 220 − 135 = 85. This matches Option D (85).',
  'APT-QNT-12838': 'Total passed candidates across the 5 institutions = 12 + 20 + 8 + 26 + 18 = 84 hundred = 8400. Average per institution = 8400 / 5 = 1680. This matches Option D (1680).',
  'APT-QNT-12840': 'Average cars passed from 6 am to 11 am = (70 + 105 + 130 + 115 + 95) / 5 = 515 / 5 = 103. Hours exceeding 103 are 7–8 am (105), 8–9 am (130), and 9–10 am (115). This matches Option D (7-8am,8-9am,9-10am).',
  'APT-QNT-12847': 'Average production of company B (2012–2017) = (130 + 80 + 70 + 90 + 180 + 80) / 6 = 630 / 6 = 105 lakh. Combined average of A (2012, 2014, 2015) and C (2014, 2016, 2017) = (100 + 160 + 150 + 120 + 110 + 140) / 6 = 780 / 6 = 130 lakh. Difference = 130 − 105 = 25 lakh. This matches Option B (25).',
  'APT-QNT-12848': 'Total school salary over the 5 years = 132 + 148 + 166 + 178 + 196 = 820 thousand. Average = 820 / 5 = 164 thousand = ₹1,64,000. This matches Option A (₹1,64,000).',
  'APT-QNT-12857': 'Combined percentage for Surat (18%), Botad (13%), and Bhavanagar (23%) = 54%. Average percentage = 54% / 3 = 18%. Average passengers = 18% of 8,000 = 1,440. This matches Option D (1440).',
  'APT-QNT-12860': 'For Statement I, average marks of P in S1 and S2 = (60 + 80) / 2 = 70 (correct). For Statement II, ratio of Q’s marks in S3 to S4 = 130 : 70 = 13 : 7 (correct). Both statements are correct. This matches Option B (Both I and II).',
  'APT-QNT-12865': 'Average for A (2010, 2012, 2014, 2015) = (260 + 224 + 266 + 348) / 4 = 1098 / 4 = 274.5. Average for B = (307 + 250 + 310 + 416) / 4 = 1283 / 4 = 320.75. Difference = 320.75 − 274.5 = 46.25. This matches Option D (46.25).',
  'APT-QNT-12875': 'Average export = (47000 + 59000 + 99000 + 20000 + 85000) / 5 = 310000 / 5 = 62000 million kg. Minimum export = 20000 million kg. Percentage less = ((62000 − 20000) / 62000) × 100 ≈ 67.74%. This matches Option A (67.74%).',
  'APT-QNT-12876': 'From the bar graph, book sales are: Mon = 100, Tue = 200, Wed = 500, Thur = 800, Fri = 450, Sat = 600. Average = 2650 / 6 ≈ 441.67. Only 2 days (Mon and Tue) are below the average. This matches Option A (2).',
  'APT-QNT-12882': 'Average number of engineers = (20 + 55 + 25 + 65 + 85 + 98) / 6 = 348 / 6 = 58. Countries above average: Australia (65), USA (85), India (98) → 3. Countries below average: Bhutan (20), Japan (55), Nepal (25) → 3. Ratio = 3 : 3 = 1 : 1. This matches Option A (1 1).',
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

