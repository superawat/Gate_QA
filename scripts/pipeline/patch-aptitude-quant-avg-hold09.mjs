import fs from 'node:fs';
import path from 'node:path';

const targetPath = path.resolve('public/data/aptitude/quant/average.json');
const items = JSON.parse(fs.readFileSync(targetPath, 'utf8'));

const patches = {
  'APT-QNT-13471':
    'From the bar graph, exports (in crores of rupees) from 2013 to 2019 are:\n' +
    '9.9, 10.8, 7.8, 5.2, 6.5, 9.5, 11.4.\n' +
    'Total = 9.9 + 10.8 + 7.8 + 5.2 + 6.5 + 9.5 + 11.4 = 61.1.\n' +
    'Average = 61.1 / 7 ≈ 8.73.\n' +
    'Years above average (> 8.73) are 2013 (9.9), 2014 (10.8), 2018 (9.5), and 2019 (11.4), which is 4 years.\n' +
    'This matches Option C (4).',

  'APT-QNT-13472':
    'From the table (in thousands):\n' +
    'A-type: 840 + 900 + 760 + 800 = 3300 → Average = 3300 / 4 = 825.\n' +
    'C-type: 890 + 960 + 1000 + 1200 = 4050 → Average = 4050 / 4 = 1012.5.\n' +
    'Combined average of A and C = (825 + 1012.5) / 2 = 918.75.\n' +
    'B-type: 680 + 750 + 620 + 540 = 2590 → Average = 2590 / 4 = 647.5.\n' +
    'Difference = 918.75 − 647.5 = 271.25.\n' +
    'This matches Option B (271.25).',

  'APT-QNT-13474':
    'From the bar graph (in thousand tonnes):\n' +
    '2020 (blue): 30 + 25 + 50 + 55 = 160 → Average = 160 / 4 = 40.\n' +
    '2021 (orange): 40 + 50 + 45 + 50 = 185 → Average = 185 / 4 = 46.25.\n' +
    'Difference = 46.25 − 40 = 6.25.\n' +
    'This matches Option B (6.25).',

  'APT-QNT-13475':
    'From the table, Sohan’s marks in the three subjects are 84, 80, and 82.\n' +
    'Average = (84 + 80 + 82) / 3 = 246 / 3 = 82.\n' +
    'This matches Option A (82).',

  'APT-QNT-13479':
    'From the pie charts:\n' +
    'Appeared total = 1800. Central angles for A, B, C = 42° + 50° + 100° = 192°.\n' +
    'Total appeared (A, B, C) = (192 / 360) × 1800 = 960 → Average = 960 / 3 = 320.\n' +
    'Passed total = 800. Percentages for B, C, D = 30% + 25% + 15% = 70%.\n' +
    'Total passed (B, C, D) = 70% of 800 = 560 → Average = 560 / 3.\n' +
    'Required ratio = 320 : (560 / 3) = 960 : 560 = 12 : 7.\n' +
    'This matches Option D (12 :   7).',

  'APT-QNT-13484':
    'From the bar graph, passports issued in the 6 years are:\n' +
    '7000 + 9000 + 7500 + 9500 + 6500 + 8500 = 48000.\n' +
    'Average = 48000 / 6 = 8000.\n' +
    'This matches Option C (8000).',

  'APT-QNT-13490':
    'From the bar graph (in lakhs):\n' +
    'Model A in 2019, 2021, 2022: 5 + 5.5 + 4.5 = 15 → Average = 15 / 3 = 5 lakhs (500,000 cars).\n' +
    'Model B in 2020, 2021, 2022: 6 + 5 + 5.5 = 16.5 → Average = 16.5 / 3 = 5.5 lakhs (550,000 cars).\n' +
    'Difference = 550,000 − 500,000 = 50,000 cars.\n' +
    'This matches Option D (50,000 cars).',

  'APT-QNT-13493':
    'From the table, production of B-type refrigerators is:\n' +
    '2011: 1800, 2012: 1890, 2013: 1910, 2014: 1940, 2015: 1960.\n' +
    'Total = 1800 + 1890 + 1910 + 1940 + 1960 = 9500.\n' +
    'Average = 9500 / 5 = 1900.\n' +
    'Both 2012 (1890) and 2013 (1910) are at distance 10 from the average 1900, making them equally closest.\n' +
    'This matches Option A (Both 2012 and 2013).',

  'APT-QNT-13496':
    'From the bar graph (in crores):\n' +
    '2018–19 (orange): 250 + 350 + 275 + 200 + 400 = 1475 → Average = 1475 / 5 = 295.\n' +
    '2019–20 (grey): 300 + 250 + 300 + 300 + 350 = 1500 → Average = 1500 / 5 = 300.\n' +
    'Difference = 300 − 295 = ₹5 crore.\n' +
    'This matches Option A (₹5 crore).',

  'APT-QNT-13512':
    'From the bar graph, students present on Monday, Tuesday, and Wednesday are 25, 30, and 20.\n' +
    'Average = (25 + 30 + 20) / 3 = 75 / 3 = 25.\n' +
    'This matches Option D (25).',

  'APT-QNT-13513':
    'From the table, marks in Mathematics are 70, 85, 90, 95, and 75.\n' +
    'Total = 70 + 85 + 90 + 95 + 75 = 415.\n' +
    'Average = 415 / 5 = 83.\n' +
    'This matches Option A (83).',

  'APT-QNT-13516':
    'From the bar graph, cement production (in lakh tonnes) over the six years is:\n' +
    '35 + 40 + 45 + 35 + 35 + 47 = 237.\n' +
    'Average = 237 / 6 = 39.5.\n' +
    'This matches Option C (39.5).',

  'APT-QNT-13520':
    'From the table, sales (in thousands of rupees) are 45, 54, 57, 60, and 69.\n' +
    'Total = 45 + 54 + 57 + 60 + 69 = 285.\n' +
    'Average = 285 / 5 = 57, which equals the sales in 2017.\n' +
    'This matches Option C (2017).',

  'APT-QNT-13527':
    'From the table (in lakhs):\n' +
    'Brand B: 23 + 37 + 28 + 32 + 34 + 26 = 180 → Average = 180 / 6 = 30.\n' +
    'Brand D: 35 + 37 + 42 + 32 + 36 + 28 = 210 → Average = 210 / 6 = 35.\n' +
    'Difference = 35 − 30 = 5 lakhs.\n' +
    'This matches Option C (5 lakhs).',

  'APT-QNT-13532':
    'From the table:\n' +
    'Type A production: 157 + 194 + 271 + 290 = 912 → Average = 912 / 4 = 228.\n' +
    'Type C production: 255 (2015), 227 (2016), 213 (2017), 239 (2018).\n' +
    'Years where Type C is less than 228 are 2016 (227) and 2017 (213), which is 2 years.\n' +
    'This matches Option D (2).',

  'APT-QNT-13537':
    'From the table, profits are Groceries = ₹50,000 (weight 6), Cosmetics = ₹20,000 (weight 5), and Ladies’ dresses = ₹10,000 (weight 8).\n' +
    'Weighted average = (50,000 × 6 + 20,000 × 5 + 10,000 × 8) / (6 + 5 + 8)\n' +
    '= (300,000 + 100,000 + 80,000) / 19 = 480,000 / 19 ≈ ₹25,263.16.\n' +
    'This matches Option D (₹  25,263.16 (nearly)).',

  'APT-QNT-13552':
    'From the bar graph, for 2012, 2013, and 2014 (in lakh bottles):\n' +
    'Flavour A: 50 + 45 + 75 = 170 → Average = 170 / 3.\n' +
    'Flavour C: 65 + 70 + 80 = 215 → Average = 215 / 3.\n' +
    'Difference = (215 − 170) / 3 = 45 / 3 = 15 lakh bottles.\n' +
    'This matches Option D (15 lakh bottles).',

  'APT-QNT-13553':
    'From the pie chart, total qualified candidates = 68,000.\n' +
    'Districts A, C, F: 15% + 28% + 5% = 48% → Average = 16%.\n' +
    'Districts B, D, E: 25% + 18% + 9% = 52% → Average = 52/3%.\n' +
    'Difference = ((52 − 48) / 3)% of 68,000 = (4 / 300) × 68,000 = 2720 / 3 ≈ 906.67 ≈ 907.\n' +
    'This matches Option D (907).',

  'APT-QNT-13554':
    'From the pie charts:\n' +
    'Passed from P and Q = (18% + 24%) of 3300 = 42% of 3300 = 1386 → Average = 1386 / 2 = 693.\n' +
    'Enrolled from P and Q = (20% + 30%) of 5500 = 50% of 5500 = 2750.\n' +
    'Required percentage = (693 / 2750) × 100% = 25.2%.\n' +
    'This matches Option D (25.2%).',

  'APT-QNT-13555':
    'From the bar graph, production in 2002 and 2003 is 35 and 55 (sum = 90, average = 45).\n' +
    'Checking Option A: 2001 (20) and 2007 (70) have sum = 20 + 70 = 90, average = 45.\n' +
    'Thus, the average production in 2002 and 2003 equals that in 2001 and 2007.\n' +
    'This matches Option A (2001 and 2007).',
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
console.log(`Updated ${updated} items in quant/average.json. Remaining missing: ${remaining}`);
