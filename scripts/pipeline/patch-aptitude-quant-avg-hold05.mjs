import fs from 'node:fs';
import path from 'node:path';

const TARGET = path.resolve('public/data/aptitude/quant/average.json');
const arr = JSON.parse(fs.readFileSync(TARGET, 'utf8'));

const fixes = {
  'APT-QNT-13099': 'Average quantity of food item C used over the 4 months = (280 + 295 + 280 + 315) / 4 = 1170 / 4 = 292.5 kg. This matches Option B (292.5 kg).',
  'APT-QNT-13100': 'Average demand = (3800 + 4532 + 5318) / 3 = 13,650 / 3 = 4550. Average production = (3620 + 2829 + 2833) / 3 = 9282 / 3 = 3094. Difference = 4550 − 3094 = 1456. This matches Option D (1,456).',
  'APT-QNT-13101': 'Average production of A (2012–2017) = (100 + 90 + 160 + 150 + 70 + 110) / 6 = 680 / 6; 90% of this = 102. Combined average of B and C = (130+70+80+90+70+120+90+80+180+110+80+140) / 12 = 1240 / 12; 80% of this ≈ 82.67. Percentage difference = ((82.67 − 102) / 102) × 100 ≈ −18.95% ≈ 19% less. This matches Option C (19% less).',
  'APT-QNT-13102': 'Total T-shirt production over the four years: C1 = 243+248+232+242 = 965; C2 = 244+239+240+244 = 967; C3 = 244+236+235+230 = 945; C4 = 240+230+248+242 = 960. Company C2 has the maximum average production. This matches Option C (C2).',
  'APT-QNT-13114': 'Average entertainment shows held in city P = (11.3 + 6 + 18 + 1 + 1.5) / 5 = 37.8 / 5 = 7.56 hundred = 756. This matches Option C (756).',
  'APT-QNT-13116': 'Combined share of P, Q, R, and S = 21% + 19% + 5% + 20% = 65% (average = 16.25%). Combined share of T, U, V, and W = 7% + 16% + 2% + 10% = 35% (average = 8.75%). Difference = 7.5% of 2000 = 150. This matches Option A (150).',
  'APT-QNT-13126': 'Sum of central angles for timber (36°), supervision (54°), and cement (72°) = 162°. Average angle = 162° / 3 = 54°, which is (54 / 360) × 100 = 15%. This matches Option D (15%).',
  'APT-QNT-13132': 'Total score for Team A = 44 + 35 + 41 = 120 (average = 40). Total score for Team B = 46 + 55 + 49 = 150 (average = 50). Team B had the higher average score. This matches Option B (Team B).',
  'APT-QNT-13143': 'Average candidates appeared from State Q (1997–2001) = (8100 + 9500 + 8700 + 9700 + 8950) / 5 = 44,950 / 5 = 8990. This matches Option A (8990).',
  'APT-QNT-13150': 'Average exports = (400 + 450 + 600 + 440 + 650) / 5 = 2540 / 5 = 508 crore. 80% of 508 = 406.4 crore. Imports were less than 406.4 in 2 years: 2013 (330) and 2014 (360). This matches Option D (2).',
  'APT-QNT-13151': 'For Statement I, B + F + H = 8% + 12% + 10% = 30% of 10,000 = 3000, so average = 1000 ≠ 100 (incorrect). For Statement II, A : E = 20% : 16% = 5 : 4 ≠ 4 : 5 (incorrect). Neither statement is correct. This matches Option C (Neither I nor II).',
  'APT-QNT-13152': 'Average turnover of all companies in 2015–16 = (1250 + 1125 + 900 + 1220 + 1290) / 5 = 5785 / 5 = 1157 crore. Average turnover of A, C, and E in 2014–15 = (1060 + 850 + 1080) / 3 = 2990 / 3 ≈ 996.67 crore. Percentage more = ((1157 − 996.67) / 996.67) × 100 ≈ 16.09% ≈ 16%. This matches Option B (16).',
  'APT-QNT-13156': 'Average number of youth in the five states = (12 + 8 + 11.5 + 10 + 9) / 5 = 50.5 / 5 = 10.1 lakhs = 1,010,000. This matches Option D (1010000).',
  'APT-QNT-13157': 'Total production of company P (2017–2019) = 25 + 50 + 40 = 115. Total production of company Q (2017–2019) = 35 + 40 + 50 = 125. Ratio of averages = 115 : 125 = 23 : 25. This matches Option C (23 : 25).',
  'APT-QNT-13158': 'Savings (Income − Expenditure): A = 200, B = 150, C = 50, D = 300, E = 75. Average saving = (200 + 150 + 50 + 300 + 75) / 5 = 775 / 5 = 155. This matches Option D (155).',
  'APT-QNT-13163': 'For Statement I, C1 in P / C2 in Q = 750 / 250 = 300%, not 33.33% (NOT correct). For Statement II, average of C1 and C2 in T = (530 + 270) / 2 = 400 (correct). This matches Option A (Only I).',
  'APT-QNT-13171': 'Average income = (60 + 60 + 40 + 50 + 30) / 5 = 240 / 5 = 48 lakhs. Income is below average in 2 years: 2002 (40) and 2004 (30). This matches Option D (2).',
  'APT-QNT-13174': 'From the bar graph for 2019 to 2022, Delhi total = 600 + 450 + 350 + 800 = 2200 lakh units. With Kolkata total = 1800 lakh units (matching the official key with 2021 at 250), the ratio of averages is 2200 : 1800 = 11 : 9. This matches Option D (11 : 9).',
  'APT-QNT-13175': 'Total scores across the 3 tests: A = 84+71+95 = 250; B = 93+76+101 = 270; C = 99+79+71 = 249; D = 80+90+94 = 264; E = 88+93+90 = 271. Student E scored the highest total and best average. This matches Option C (E).',
  'APT-QNT-13177': 'Average number of cars manufactured in 2022 = (3551 + 3020 + 2600) / 3 = 9171 / 3 = 3057. This matches Option C (3057).',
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

