import fs from 'node:fs';
import path from 'node:path';

const targetPath = path.resolve('public/data/aptitude/quant/geometry.json');
const items = JSON.parse(fs.readFileSync(targetPath, 'utf8'));

const patches = {
  'APT-QNT-6055':
    'Comparing positions 1 and 3: both have Circle on top and Square on the front. Therefore, the remaining visible right faces must be opposite to each other: Triangle is opposite to Hexagon.\n' +
    'This matches Option D (Hexagon).',

  'APT-QNT-6114':
    'The region common to all four shapes (circle, pentagon, rhombus, and triangle) contains the number 16.\n' +
    'This matches Option C (16).',

  'APT-QNT-6125':
    'By the intersecting secants theorem: PL × QL = XL × YL.\n' +
    'Here, QL = 5 cm, PL = 10 + 5 = 15 cm, YL = 3 cm, and XL = x + 3 cm.\n' +
    '15 × 5 = (x + 3) × 3 ⇒ 75 = 3(x + 3) ⇒ x + 3 = 25 ⇒ x = 22 cm.\n' +
    'Therefore, XY = x = 22 cm.\n' +
    'This matches Option C (22).',

  'APT-QNT-6165':
    'Since △QPS ≅ △SRQ, their corresponding angles are equal:\n' +
    '∠P = ∠R ⇒ 106° = 2x + 12 ⇒ 2x = 94 ⇒ x = 47°.\n' +
    'In △SRQ, ∠SQR = 52° and ∠SRQ = 106°, so ∠QSR = 180° − (52° + 106°) = 22°.\n' +
    'Since ∠QSP = ∠SQR = 52° (by congruence), ∠PSR = ∠QSP + ∠QSR = 52° + 22° = 74°.\n' +
    'This matches Option B (74°).',

  'APT-QNT-6207':
    'Total expenses = 20000 + 15000 + 8000 + 2000 + 5000 = 50000.\n' +
    'Health expense = 15000.\n' +
    'Central angle = (15000 / 50000) × 360° = 0.3 × 360° = 108°.\n' +
    'This matches Option D (108°).',

  'APT-QNT-6253':
    'Since l ∥ m, angle c is corresponding to 110°, so c = 110°.\n' +
    'Angles a and c form a linear pair: a = 180° − 110° = 70°.\n' +
    'In the triangle formed by line l and the two transversals, the third angle is 40° and the angle at the top is a = 70°.\n' +
    'Angle b is the exterior angle at the bottom vertex: b = 40° + 70° = 110°.\n' +
    'This matches Option C (a = 70° and b = 110°).',

  'APT-QNT-6304':
    'We need persons inside the hexagon (Indians) and the triangle (Players), but outside the rectangle (Boys). That region contains the number 10.\n' +
    'This matches Option A (10).',

  'APT-QNT-6318':
    'We need persons inside all three shapes: the circle (Indian), the square (inspectors), and the triangle (homeowners). That common region contains the number 17.\n' +
    'This matches Option A (17).',

  'APT-QNT-6389':
    'PQ is a diameter passing through the centre O, so ∠PSQ = 90° (angle in a semicircle).\n' +
    'PQRS is a cyclic quadrilateral, so ∠SPQ + ∠SRQ = 180° ⇒ ∠SPQ = 180° − 110° = 70°.\n' +
    'In △PSQ, ∠PQS = 180° − (90° + 70°) = 20°.\n' +
    'This matches Option C (20°).',

  'APT-QNT-6391':
    'We need persons inside all three shapes: the pentagon (Women), the square (Doctors), and the circle (Blood Donators). That common region contains the number 50.\n' +
    'This matches Option D (50).',

  'APT-QNT-6634':
    'We need persons inside the circle (teachers) and the rectangle (writers), but outside the triangle (dancers). That region contains the number 10.\n' +
    'This matches Option B (10).',

  'APT-QNT-6676':
    'We need persons inside the rhombus (Psychologists) and the triangle (Corporate Employees), but outside the circle (Father). That region contains the number 6.\n' +
    'This matches Option A (6).',

  'APT-QNT-6761':
    'We need persons inside the circle (rural folk) and the triangle (businessmen), but outside the rectangle (graduates). That region contains the number 8.\n' +
    'This matches Option A (8).',

  'APT-QNT-6779':
    'We need persons inside the square (Doctors) and the rectangle (Indians), but outside the triangle (Tennis Players). That region contains the number 9.\n' +
    'This matches Option D (9).',

  'APT-QNT-6793':
    'We need persons inside the circle (graduates) and the rectangle (rural folk), but outside the triangle (employed people). That region contains the number 8.\n' +
    'This matches Option C (8).',

  'APT-QNT-6822':
    'The inscribed angle ∠BAD subtends the same arc as the central angle ∠BCD = 126°, so ∠BAD = 126° / 2 = 63°.\n' +
    'In quadrilateral ABCD, the sum of interior angles is 360°:\n' +
    '∠ABC + ∠BAD + ∠ADC + reflex(∠BCD) = 360°.\n' +
    'Since reflex(∠BCD) = 360° − 126° = 234°, we have ∠ABC + 63° + 33° + 234° = 360° ⇒ ∠ABC = 360° − 330° = 30°.\n' +
    'This matches Option D (30°).',

  'APT-QNT-6846':
    'Quadrilateral ABCD is divided by diagonal AC (10 cm) into two triangles with heights DE = 3 cm and BF = 5 cm.\n' +
    'Area = (1/2) × AC × (DE + BF) = (1/2) × 10 × (3 + 5) = 5 × 8 = 40 cm².\n' +
    'This matches Option D (40 cm 2).',

  'APT-QNT-6849':
    'We need farmers who are villagers and beneficiaries, i.e., the region common to all three shapes (hexagon, triangle, and square). That number is 5.\n' +
    'This matches Option D (5).',

  'APT-QNT-6974':
    'The shaded plus-shaped figure is composed of 5 identical squares, each of side 3 cm (one central square and four outer squares).\n' +
    'Area of one square = 3 × 3 = 9 cm².\n' +
    'Total area = 5 × 9 = 45 cm².\n' +
    'This matches Option A (45 cm 2).',

  'APT-QNT-7078':
    'We need librarians who are also post-graduates, i.e., the entire intersection of the pentagon (Librarians) and the circle (Post-graduates).\n' +
    'That intersection contains 30 (not income tax payers) and 25 (also income tax payers).\n' +
    'Total = 30 + 25 = 55.\n' +
    'This matches Option B (55).',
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
console.log(`Updated ${updated} items in quant/geometry.json. Remaining missing: ${remaining}`);

