import fs from 'node:fs';
import path from 'node:path';

const targetPath = path.resolve('public/data/aptitude/quant/average.json');
const items = JSON.parse(fs.readFileSync(targetPath, 'utf8'));

const patches = {
  'APT-QNT-13391':
    'From the table, subject B has maximum marks 80. The percentage of marks obtained by Manju, Rekha, and Abhi in subject B are 85%, 75%, and 65%, respectively.\n' +
    'Average percentage = (85 + 75 + 65) / 3 = 225 / 3 = 75%.\n' +
    'Average marks = 75% of 80 = (75 / 100) × 80 = 60.\n' +
    'This matches Option B (60).',

  'APT-QNT-13403':
    'From the table, Hindi has maximum marks 120. The percentage of marks obtained by the six students in Hindi are 90%, 90%, 80%, 100%, 100%, and 70%.\n' +
    'Sum of percentages = 90 + 90 + 80 + 100 + 100 + 70 = 530%.\n' +
    'Average percentage = 530% / 6.\n' +
    'Average marks = (530 / 600) × 120 = 530 / 5 = 106.\n' +
    'This matches Option B (106).',

  'APT-QNT-13411':
    'From the bar graph, Company A fertilizer production (in 10000 tonnes) is:\n' +
    '2008: 460, 2009: 580, 2010: 670.\n' +
    'Sum = 460 + 580 + 670 = 1710.\n' +
    'Average production = 1710 / 3 = 570.\n' +
    'This matches Option D (570).',

  'APT-QNT-13418':
    'From the table, the number of appearing candidates (A) in 2021 from the four states are:\n' +
    'Assam: 2900, Bihar: 4700, Kerala: 3400, Uttar Pradesh: 4800.\n' +
    'Sum = 2900 + 4700 + 3400 + 4800 = 15800.\n' +
    'Average = 15800 / 4 = 3950.\n' +
    'This matches Option D (3950).',

  'APT-QNT-13424':
    'From the graph, annual exports from company C are:\n' +
    '1995: 140, 1996: 158, 1997: 160, 1998: 166, 1999: 178.\n' +
    'Total exports = 140 + 158 + 160 + 166 + 178 = 802.\n' +
    'Average annual exports = 802 / 5 = 160.4.\n' +
    'Years with exports less than 160.4 are 1995 (140), 1996 (158), and 1997 (160), which is 3 years.\n' +
    'This matches Option D (3).',

  'APT-QNT-13430':
    'From the graph, wheat imports (in thousand tonnes) are:\n' +
    '2018: 36, 2019: 32, 2020: 34, 2021: 37, 2022: 35.\n' +
    'Total = 36 + 32 + 34 + 37 + 35 = 174.\n' +
    'Average = 174 / 5 = 34.8.\n' +
    'Below-average years (< 34.8): 2019 (32) and 2020 (34) → 2 years.\n' +
    'Above-average years (> 34.8): 2018 (36), 2021 (37), and 2022 (35) → 3 years.\n' +
    'Ratio = 2 : 3.\n' +
    'This matches Option C (2 : 3).',

  'APT-QNT-13431':
    'From the bar graph, bike production (in thousands) is:\n' +
    '2008: 35, 2009: 50, 2010: 70, 2011: 90, 2012: 40, 2013: 60, 2014: 30.\n' +
    'Total = 35 + 50 + 70 + 90 + 40 + 60 + 30 = 375.\n' +
    'Average = 375 / 7 ≈ 53.57.\n' +
    'Years with production more than 53.57 are 2010 (70), 2011 (90), and 2013 (60), which is 3 years.\n' +
    'This matches Option C (3 year).',

  'APT-QNT-13432':
    'From the chart, profits earned by ITC (in ₹ crore) are:\n' +
    'Q1: 1300, Q2: 1500, Q3: 1400, Q4: 1100.\n' +
    'Total profit = 1300 + 1500 + 1400 + 1100 = 5300.\n' +
    'Average profit = 5300 / 4 = ₹1325 crore.\n' +
    'This matches Option C (₹1325 crore).',

  'APT-QNT-13434':
    'Total workforce = 7200. From the pie chart, Sales has 20% of employees:\n' +
    'Number of Sales employees = 20% of 7200 = 1440.\n' +
    'Total salary for Sales = 1440 × 48,000 = ₹69,120,000 = ₹6.912 crore.\n' +
    'Since this represents 30% of the total salary budget:\n' +
    'Total salary budget = 6.912 / 0.30 = ₹23.04 crore.\n' +
    'This matches Option A (23.04).',

  'APT-QNT-13441':
    'From the bar graph:\n' +
    'Math marks: 35 + 25 + 50 + 50 = 160 → Average = 160 / 4 = 40.\n' +
    'English marks: 40 + 50 + 45 + 55 = 190 → Average = 190 / 4 = 47.5.\n' +
    'Difference = 47.5 − 40 = 7.50.\n' +
    'This matches Option B (7.50).',

  'APT-QNT-13442':
    'From the line chart:\n' +
    'Year C: Income = 600, Expenditure = 200 → Saving = 600 − 200 = 400.\n' +
    'Year D: Income = 400, Expenditure = 100 → Saving = 400 − 100 = 300.\n' +
    'Average income (C and D) = (600 + 400) / 2 = 500.\n' +
    'Average saving (C and D) = (400 + 300) / 2 = 350.\n' +
    'Difference = 500 − 350 = 150.\n' +
    'This matches Option C (150).',

  'APT-QNT-13449':
    'From the bar graph:\n' +
    '2004–2005 production for A, B, E: 110 + 160 + 300 = 570 → Average = 570 / 3 = 190.\n' +
    '2005–2006 production for C, D: 370 + 490 = 860 → Average = 860 / 2 = 430.\n' +
    'Required ratio = 190 : 430 = 19 : 43.\n' +
    'This matches Option D (19 : 43).',

  'APT-QNT-13458':
    'From the table:\n' +
    'Wheat production: 720 + 680 + 790 + 690 = 2880 → Average = 2880 / 4 = 720.\n' +
    'Pulses production: 410 + 380 + 320 + 250 = 1360 → Average = 1360 / 4 = 340.\n' +
    'Difference = 720 − 340 = 380.\n' +
    'This matches Option A (380).',

  'APT-QNT-13460':
    'Total production over the five years (in thousands) from the table:\n' +
    'Plant 1: 35 + 43 + 48 + 32 + 42 = 200 (Average = 40.0).\n' +
    'Plant 2: 25 + 44 + 39 + 40 + 44 = 192 (Average = 38.4).\n' +
    'Plant 3 (third column): 40 + 44 + 36 + 35 + 30 = 185 (Average = 37.0).\n' +
    'Plant 4: 45 + 40 + 30 + 48 + 42 = 205 (Average = 41.0).\n' +
    'Plant 4 had the maximum average production.\n' +
    'This matches Option B (Plant 4).',

  'APT-QNT-13462':
    'From the bar graph, production of table fans is:\n' +
    'Mon: 240, Tue: 510, Wed: 390, Thu: 150, Fri: 300, Sat: 450.\n' +
    'Total for the week = 240 + 510 + 390 + 150 + 300 + 450 = 2040 → Average = 2040 / 6 = 340.\n' +
    'Average for Friday and Saturday = (300 + 450) / 2 = 375.\n' +
    'Difference = 375 − 340 = 35.\n' +
    'This matches Option C (35).',

  'APT-QNT-13465':
    'From the bar graph, for the period 2019–2021:\n' +
    'Company O production: 15 + 18 + 31 = 64 → Average = 64 / 3.\n' +
    'Company M production: 21 + 33 + 19 = 73 → Average = 73 / 3.\n' +
    'Required ratio = (64 / 3) : (73 / 3) = 64 : 73.\n' +
    'This matches Option C (64 : 73).',

  'APT-QNT-13466':
    'From the line chart, the salaries of employees C, D, and E are:\n' +
    'C: 300, D: 200, E: 400.\n' +
    'Average salary = (300 + 200 + 400) / 3 = 900 / 3 = 300.\n' +
    'This matches Option B (300).',

  'APT-QNT-13467':
    'Total laptops sold = 11200. Using the pie chart percentages and Dell:HP ratios from the table:\n' +
    'Store A: 18% × 11200 = 2016; Dell = 2016 × 5/(5+4) = 2016 × 5/9 = 1120.\n' +
    'Store C: 20% × 11200 = 2240; Dell = 2240 × 1/(1+4) = 2240 × 1/5 = 448.\n' +
    'Store D: 12% × 11200 = 1344; Dell = 1344 × 11/(11+10) = 1344 × 11/21 = 704.\n' +
    'Store E: 14% × 11200 = 1568; Dell = 1568 × 4/(4+3) = 1568 × 4/7 = 896.\n' +
    'Total Dell laptops (A, C, D, E) = 1120 + 448 + 704 + 896 = 3168.\n' +
    'Average = 3168 / 4 = 792.\n' +
    'This matches Option C (792).',

  'APT-QNT-13469':
    'From the table, the marks scored in the 6 subjects are 98, 97, 93, 94, 92, and 93.\n' +
    'Sum = 98 + 97 + 93 + 94 + 92 + 93 = 567.\n' +
    'Average marks = 567 / 6 = 94.5.\n' +
    'This matches Option D (94.5).',

  'APT-QNT-13470':
    'From the bar graph:\n' +
    'Sales in 2000 for B1, B3, B6: 80 + 95 + 70 = 245 → Average = 245 / 3.\n' +
    'Sales in 2001 for B1, B2, B3: 105 + 65 + 110 = 280 → Average = 280 / 3.\n' +
    'Required percentage = (245 / 280) × 100% = (7 / 8) × 100% = 87.5%.\n' +
    'This matches Option B (87.5%).',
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
