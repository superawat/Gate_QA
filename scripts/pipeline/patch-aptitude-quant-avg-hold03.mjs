import fs from 'node:fs';
import path from 'node:path';

const TARGET = path.resolve('public/data/aptitude/quant/average.json');
const arr = JSON.parse(fs.readFileSync(TARGET, 'utf8'));

const fixes = {
  'APT-QNT-12939': 'Average sales of C, D, and E in 2021 = (99 + 74 + 101) / 3 = 274 / 3. Average sales of A, B, and C in 2020 = (117 + 113 + 83) / 3 = 313 / 3. Required percentage = (274 / 313) × 100 ≈ 87.54% (87.53%). This matches Option C (87.53%).',
  'APT-QNT-12949': 'Total students = 1 + 3 + 2 + 8 + 5 + 4 + 1 = 24. Weighted sum of marks = 1(125) + 3(130) + 2(135) + 8(140) + 5(145) + 4(150) + 1(160) = 3390. Average marks = 3390 / 24 = 141.25. Students scoring less than 141.25 are 1 + 3 + 2 + 8 = 14. This matches Option C (14).',
  'APT-QNT-12958': 'Average FDI over 1992–1995 = (5.7 + 10.15 + 12.16 + 10.22) / 4 = 38.23 / 4 = 9.5575, which rounds to 10. This matches Option C (10).',
  'APT-QNT-12959': 'Average interest per year (2015–2019) = (23.5 + 30 + 40 + 35 + 45) / 5 = 173.5 / 5 = ₹34.7 lakh. This matches Option A (₹34.7 lakh).',
  'APT-QNT-12960': 'Average scooters manufactured by company X (2016–2021) = (128 + 110 + 102 + 80 + 109 + 170) / 6 = 699 / 6 = 116.5 thousand = 116,500. This matches Option C (116500).',
  'APT-QNT-12961': 'Combined share of C3 (8%), C5 (5%), and C7 (3%) = 16% of 30,000 = 4,800. Average population = 4,800 / 3 = 1,600. This matches Option C (1600).',
  'APT-QNT-12967': 'Average number of M2 machines per store = (12 + 8 + 8 + 14) / 4 = 42 / 4 = 10.5. Stores with more than 10.5 M2 machines are S1 (12) and S4 (14). This matches Option D (S1 and S4).',
  'APT-QNT-12976': 'Average production of flavour X in 2017 and 2018 = (20 + 20) / 2 = 20 thousand packs. Average production of flavour Y in 2019 and 2020 = (32 + 20) / 2 = 26 thousand packs. Difference = (26 − 20) × 1000 = 6000 packs. This matches Option A (6000 packs).',
  'APT-QNT-12980': 'From the histogram, total students = 1 + 3 + 2 + 8 + 5 + 4 + 1 = 24, and the weighted sum = 3390, giving an average of 3390 / 24 = 141.25. Students scoring more than 141.25 are 5 (145) + 4 (150) + 1 (160) = 10. This matches Option C (10).',
  'APT-QNT-12981': 'Average production in 2005–2006 = (250 + 340 + 370 + 490 + 430) / 5 = 376 thousand; 60% = 225.6 thousand. Average production in 2006–2007 = (390 + 200 + 450 + 240 + 360) / 5 = 328 thousand; 70% = 229.6 thousand. Difference = 229.6 − 225.6 = 4 thousand = 4000. This matches Option C (4000).',
  'APT-QNT-12982': 'Average daily earning of Worker C = (220 + 230 + 215 + 225) / 4 = 890 / 4 = 222.5. This matches Option A (222.5).',
  'APT-QNT-12983': 'Average units sold: Product A = (80 + 105 + 103) / 3 = 96; Product B = (80 + 70 + 90) / 3 = 80; Product C = (155 + 145 + 120) / 3 = 140. Product B had the lowest average. This matches Option C (B).',
  'APT-QNT-12988': 'Type A car production (× line) = 100 + 125 + 200 + 250 + 300 + 400 = 1375 thousand, so average = 1375 / 6 ≈ 229.17 thousand. Production exceeds the average in 3 years: 2019 (250), 2020 (300), and 2021 (400). This matches Option A (3).',
  'APT-QNT-12989': 'Average engineers recruited by company B = (90 + 118 + 98 + 106 + 112 + 118) / 6 = 642 / 6 = 107. Company D recruited fewer than 107 engineers in 3 years: 2014 (105), 2015 (97), and 2016 (100). This matches Option A (3).',
  'APT-QNT-12990': 'Total SIM cards per state (in lakhs): Bihar = 20+15+25 = 60; UP = 25+20+15 = 60; Delhi = 15+10+20 = 45; Punjab = 10+25+5 = 40. Overall average = (60 + 60 + 45 + 40) / 4 = 205 / 4 = 51.25 lakhs. This matches Option B (51.25).',
  'APT-QNT-12994': 'Average production of all flavors in 2012 = (50 + 50 + 65) / 3 = 55. Average of flavor A (2012–2014) = (50 + 45 + 75) / 3 = 170 / 3. Average of flavor C (2012–2014) = (65 + 70 + 80) / 3 = 215 / 3. Difference = (215 − 170) / 3 = 15. Required ratio = 55 : 15 = 11 : 3. This matches Option C (11 : 3).',
  'APT-QNT-13008': 'From the bar graph, the number of girls across all 5 classes is Class 5 = 30, Class 6 = 35, Class 7 = 20, Class 8 = 25, and Class 9 = 40. Overall average = (30 + 35 + 20 + 25 + 40) / 5 = 150 / 5 = 30. This matches Option C (30).',
  'APT-QNT-13010': 'Average consumption of tea in state A (2014–2019) = (112 + 122 + 124 + 132 + 135 + 153) / 6 = 778 / 6 ≈ 129.67. Among the options, B in 2014 (130) is closest. This matches Option B (B in 2014).',
  'APT-QNT-13016': 'Average sales of cycles across all four companies in 2018 = (25 + 30 + 55 + 70) / 4 = 180 / 4 = 45 thousand = 45,000. This matches Option A (45,000).',
  'APT-QNT-13025': 'Average number of employees in organizations Y, Z, and T in 2013 = (160 + 212 + 126) / 3 = 498 / 3 = 166. This matches Option B (166).',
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

