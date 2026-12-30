import fs from 'node:fs';
import path from 'node:path';

const TARGET = path.resolve('public/data/aptitude/quant/average.json');
const arr = JSON.parse(fs.readFileSync(TARGET, 'utf8'));

const fixes = {
  'APT-QNT-13282': 'Average central angle for A (90°), O (80°), and AB (70°) = (90° + 80° + 70°) / 3 = 80°. Blood group B is 120°. Required ratio = 80° : 120° = 2 : 3. This matches Option C (2 : 3).',
  'APT-QNT-13283': 'Cars sold by company C in 2018 = 76 thousand. Average cars sold by company A (2014–2018) = (52 + 61 + 72 + 52 + 63) / 5 = 300 / 5 = 60 thousand. Difference = (76 − 60) × 1000 = 16,000. This matches Option C (16,000).',
  'APT-QNT-13294': 'Total savings = 600 + 1600 + 1200 + 600 + 800 = 4800. Total expenditure = 200 + 800 + 600 + 400 + 2000 = 4000. Required percentage = (4800 / 4000) × 100 = 120%. This matches Option C (120 percent).',
  'APT-QNT-13295': 'Average boys in Commerce = (35 + 32 + 36 + 28 + 39) / 5 = 170 / 5 = 34. Average girls in Arts = (36 + 43 + 42 + 46 + 43) / 5 = 210 / 5 = 42. Difference = 42 − 34 = 8. This matches Option D (8).',
  'APT-QNT-13296': 'From the bar graph, average sales of all six branches in 2018 (orange bars) = (80 + 75 + 95 + 85 + 75 + 70) / 6 = 480 / 6 = 80 thousand. This matches Option C (80).',
  'APT-QNT-13297': 'Combined share of F (18%), I (24%), and J (6%) = 48% of 300 = 144 runs. Average runs = 144 / 3 = 48. This matches Option A (48).',
  'APT-QNT-13298': 'Maximum marks in Math = 150. Total Math marks of B, C, D, and F = (92% + 80% + 74% + 84%) × 1.5 = 330 × 1.5 = 495. Average = 495 / 4 = 123.75. This matches Option D (123.75).',
  'APT-QNT-13305': 'Deaths in April across all four cities (yellow bars) = 860 + 765 + 960 + 1148 = 3733. Average = 3733 / 4 = 933.25, which rounds up to the next integer 934. This matches Option B (934).',
  'APT-QNT-13306': 'Average number of girls in the six sections (blue bars) = (34 + 41 + 40 + 39 + 45 + 41) / 6 = 240 / 6 = 40. This matches Option B (40).',
  'APT-QNT-13307': 'For college D: total enrolled = 710 + 750 + 680 + 720 + 740 = 3600; total passed = 650 + 710 + 640 + 690 + 710 = 3400. Ratio of averages = 3600 : 3400 = 18 : 17. This matches Option B (18 : 17).',
  'APT-QNT-13318': 'Total computers manufactured (2010–2014): A = 240+300+1250+470+320 = 2580; B = 120+530+650+320+1070 = 2690; C = 270+490+430+1180+550 = 2920; D = 280+650+710+890+480 = 3010. Company A has the minimum average. This matches Option C (A).',
  'APT-QNT-13319': 'Average expenditure on fuel and transport (2015–2019) = (98 + 112 + 101 + 133 + 142) / 5 = 586 / 5 = 117.2 thousand = ₹1,17,200. This matches Option A (1,17,200).',
  'APT-QNT-13329': 'For Statement I, M bike : truck = 350 : 200 = 7 : 4 (correct). For Statement II, bike average = (600+350+400+150+200)/5 = 340 and truck average = (400+200+100+500+550)/5 = 350; difference = 10 (correct). Both statements are correct. This matches Option D (Both I and II).',
  'APT-QNT-13333': 'Average marks obtained = (70 + 60 + 40 + 50 + 80) / 5 = 300 / 5 = 60. This matches Option B (60).',
  'APT-QNT-13350': 'Production of Company A (2012–2014) = 25 + 50 + 40 = 115. Production of Company B (2012–2014) = 35 + 40 + 50 = 125. Ratio of averages = 115 : 125 = 23 : 25. This matches Option D (23 : 25).',
  'APT-QNT-13351': 'Average arrears = (5500 + 4500 + 4000 + 3000 + 1500) / 5 = 18,500 / 5 = ₹3,700. Employees receiving more than ₹3,700 are A (5500), B (4500), and C (4000) — 3 employees. This matches Option A (3).',
  'APT-QNT-13352': 'Each question was taken by 40 students. Total marks scored by the class = 20(1) + 15(2) + 20(5) + 12(10) = 20 + 30 + 100 + 120 = 270. Average marks = 270 / 40 = 6.75. This matches Option A (6.75).',
  'APT-QNT-13356': 'Average computers of type B sold in Jan, Feb, and Jun = (360 + 300 + 450) / 3 = 1110 / 3 = 370. Subtracting 20 gives 350, which matches type A computers sold in May. This matches Option D (May).',
  'APT-QNT-13373': 'Total selected candidates (2012–2017): M = 84+55+42+89+92+94 = 456; N = 34+56+66+72+86+92 = 406; O = 27+36+48+57+68+89 = 325; P = 23+56+67+87+89+93 = 415. School M has the maximum average selected. This matches Option D (M).',
  'APT-QNT-13389': 'Average number of youth across the five states = (12 + 8 + 11.5 + 10 + 9) / 5 = 50.5 / 5 = 10.1 lakhs. States above average are A (12) and C (11.5). This matches Option B (A,C).',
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

