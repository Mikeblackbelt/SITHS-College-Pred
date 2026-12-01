import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../src/model.js');

// Synthetic colleges only — never real scraped data in tests.
function college(over = {}) {
  return Object.assign({
    u: 'x', n: 'Test U',
    y: { 2022: [20, 10, 1], 2023: [20, 10, 2], 2024: [20, 10, 1], 2027: [30, 0, 0] },
    acc: { gpa: [94, 97], sat: [1400, 1520] },
    all: { gpaAvg: 94.5, gpaCount: 55 },
    pts: [],
    p: { rate: 40, st: 'PA', control: 'Private nonprofit', factors: [['Very Important', ['Rigor of Secondary School Record', 'Academic GPA']], ['Important', ['Extracurricular Activities']]] },
  }, over);
}
const student = (over = {}) => Object.assign({ gradYear: 2026, gpaCum: 95, state: 'NY', courses: [], ecs: [] }, over);

test('excludes pending class year from the SITHS rate', () => {
  const s = M.collegeStats(college());
  assert.equal(s.nApplied, 60);
  assert.ok(Math.abs(s.sithsRate - 0.5) < 1e-9);
});

test('higherGpaHigherP', () => {
  const c = college();
  const a = M.predict(student({ gpaCum: 92 }), c).p;
  const b = M.predict(student({ gpaCum: 98 }), c).p;
  assert.ok(b > a);
});

test('selectiveAlwaysReach: national rate under 15% is a reach', () => {
  const c = college({ p: { rate: 8, factors: [] }, y: { 2024: [10, 9, 0] } });
  const r = M.predict(student({ gpaCum: 99 }), c);
  assert.equal(r.bucket, 'reach');
});

test('sparseCollege: no quartiles, no points, 2 apps -> finite p', () => {
  const c = college({ y: { 2024: [2, 1, 0] }, acc: { gpa: null, sat: null }, all: { gpaAvg: null, gpaCount: 0 } });
  const r = M.predict(student(), c);
  assert.ok(Number.isFinite(r.p) && r.p >= 0.01 && r.p <= 0.97);
});

test('noNationalRate: never NaN', () => {
  const c = college({ p: { factors: [] } });
  const r = M.predict(student(), c);
  assert.ok(Number.isFinite(r.p));
  const empty = college({ p: {}, y: {}, acc: {}, all: {} });
  assert.ok(Number.isFinite(M.predict(student(), empty).p));
});

test('raceIgnored: race/ethnicity never changes admission odds', () => {
  const c = college({ p: Object.assign({}, college().p, { factors: [['Very Important', ['Racial/Ethnic Status']]] }) });
  const a = M.predict(student({ race: 'Hispanic/Latino' }), c).p;
  const b = M.predict(student({ race: 'White' }), c).p;
  const d = M.predict(student(), c).p;
  assert.equal(a, b); assert.equal(a, d);
});

test('factorWeighting: EC importance scales the EC shift', () => {
  const ecs = [{ name: 'Robotics', role: 'founder', level: 'national', years: 3 }, { name: 'Math Team', role: 'leader', level: 'state', years: 4 }];
  const mk = imp => college({ p: { rate: 20, factors: [[imp, ['Extracurricular Activities']]] } });
  const vi = M.predict(student({ ecs }), mk('Very Important')).parts.ec;
  const co = M.predict(student({ ecs }), mk('Considered')).parts.ec;
  assert.ok(vi > co && co > 0);
});

test('ED boosts odds over RD', () => {
  const c = college({ p: { rate: 20, factors: [] } });
  assert.ok(M.predict(student({ plans: { x: 'ED' } }), c).p > M.predict(student(), c).p);
});

test('per-college adjustment steepens the GPA effect where the college\'s own points demand it', () => {
  // Synthetic: admits only at GPA >= 97 -> much steeper than a mild pooled slope.
  const pts = [];
  for (let g = 92; g <= 99.5; g += 0.25) pts.push([g, 0, 0, g >= 97 ? 'accepted' : 'denied', 'RD', null]);
  const c = college({ pts, p: { rate: 8, factors: [] } });
  const params = { slope0: 0.1, slopeSel: 0, slopeSat: 0, icpt: 0, scale: 1, priorN: 10 };
  const adj = M.collegeAdj(c, params);
  assert.ok(adj.b > 0 && adj.n >= 15);
  const lo = M.predict(student({ gpaCum: 94 }), c, params).p, hi = M.predict(student({ gpaCum: 98.5 }), c, params).p;
  assert.ok(hi - lo > 0.3);
  const v = M.validateAdj([c], params);
  assert.ok(v.adjustedBrier < v.pooledBrier);
});

test('fitParams recovers a positive GPA slope on synthetic points', () => {
  // points: higher gpa -> accepted
  const pts = [];
  for (let g = 88; g <= 100; g += 0.5) pts.push([g, 0, 0, g >= 95 ? 'accepted' : 'denied', 'RD', null]);
  const cs = [college({ pts }), college({ pts, p: { rate: 15, factors: [] } })];
  const params = M.fitParams(cs);
  assert.ok(params.slope0 > 0);
  const v = M.validate(cs, params);
  assert.ok(v.auc > 0.8 && v.n > 0);
});
