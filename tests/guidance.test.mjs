import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../src/model.js');
const G = require('../src/guidance.js');

const college = (u, n, y, rate, extra = {}) => ({ u, n, y, p: Object.assign({ rate, to: true, ed: false }, extra), pts: extra.pts || [] });
const C = [
  college('a', 'Reach U', { 2022: [100, 8], 2023: [100, 8] }, 6, { ed: true }),
  college('b', 'Middle U', { 2022: [100, 40], 2023: [100, 40] }, 35, { pts: Array.from({ length: 10 }, (_, i) => [95, 1450, 0, 'accepted', i < 6 ? 'EA' : 'RD', null]) }),
  college('c', 'Safe U', { 2022: [100, 90], 2023: [100, 90] }, 70),
];
const today = new Date(2026, 11, 9);
const P = M.DEFAULT_PARAMS;
const run = (student) => C.map((c) => ({ c, r: M.predict(student, c, P) }));

test('EA needs real volume, not a stray mislabeled record', () => {
  const few = { pts: [[95, 1400, 0, 'accepted', 'EA', null]].concat(Array.from({ length: 99 }, () => [95, 1400, 0, 'denied', 'RD', null])) };
  assert.equal(G.offersEA(few), false);
  assert.equal(G.offersEA({ pts: Array.from({ length: 20 }, (_, i) => [95, 1400, 0, 'accepted', i < 8 ? 'EA' : 'RD', null]) }), true);
});

test('currentGrade follows the July school-year start', () => {
  assert.equal(G.currentGrade(2027, today), 12);
  assert.equal(G.currentGrade(2028, today), 11);
  assert.equal(G.currentGrade(2030, today), 9);
  assert.equal(G.currentGrade(2027, new Date(2026, 5, 1)), 11);
});

test('guidance flags balance, early plans, EA evidence and ED binding rule', () => {
  const s = { gradYear: 2027, gpaCum: 95, sat: 1450, courses: [], ecs: [], plans: {}, state: 'NY' };
  const items = G.collegeGuidance(s, run(s), P, today);
  const text = items.map((i) => i.text).join('\n');
  assert.match(text, /Past SITHS students applied Early Action to Middle U/);
  assert.match(text, /3-5 targets/);
  const two = Object.assign({}, s, { plans: { a: 'ED', b: 'ED' } });
  assert.match(G.collegeGuidance(two, run(two), P, today).map((i) => i.text).join('\n'), /only one college/);
  assert.match(G.collegeGuidance(s, [], P, today)[0].text, /Add colleges/);
});

test('seniors get no improvement targets; juniors get GPA/SAT/AP targets that actually reach the goal', () => {
  const senior = { gradYear: 2027, gpaByYear: { '2023-24': 94 }, sat: 1400, courses: [], ecs: [], plans: {} };
  assert.equal(G.improvementTargets(senior, run(senior), P, today).senior, true);
  const junior = { gradYear: 2028, gpaByYear: { '2024-25': 93, '2025-26': 93 }, sat: 1350, courses: [], ecs: [], plans: {} };
  const t = G.improvementTargets(junior, run(junior), P, today);
  assert.equal(t.senior, false);
  assert.deepEqual(t.gpa[0].grades, [11]);
  for (const g of t.gpa) {
    if (g.average === null) continue;
    const c = C.find((x) => x.n === g.college);
    const s2 = Object.assign({}, junior, { gpaByYear: Object.assign({}, junior.gpaByYear, { '2026-27': g.average }) });
    assert.ok(M.predict(s2, c, P).p >= g.goal - 1e-9, g.college);
  }
  assert.ok(t.rigor.some((r) => r.grade === 11 && r.open === 4));
  assert.ok(t.activities.length >= 1);
});
