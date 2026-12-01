import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../src/model.js');

test('perYear: years from 2025-26 on get +2', () => {
  const r = M.normalizeStudent({ gradYear: 2027, gpaByYear: { '2024-25': 95, '2025-26': 93 }, courses: [] });
  assert.equal(r.gpaHist, 95);
});

test('cumulativeOnly: prorated shift by share of non-inflated years (9-11)', () => {
  const r = M.normalizeStudent({ gradYear: 2027, gpaCum: 94, courses: [] });
  assert.ok(Math.abs(r.gpaHist - (94 + 2 / 3)) < 1e-9);
  const r2 = M.normalizeStudent({ gradYear: 2026, gpaCum: 94, courses: [] });
  assert.equal(r2.gpaHist, 94);
  const r3 = M.normalizeStudent({ gradYear: 2029, gpaCum: 94, courses: [] });
  assert.equal(r3.gpaHist, 96);
});

test('apOverCap: rigor capped and warning issued', () => {
  const courses = [
    { name: 'AP Physics 1', grade: 10, ap: true },
    { name: 'AP World History A 3 & 4', grade: 10, ap: true },
    { name: 'AP Computer Science Principles', grade: 10, ap: true },
  ];
  const r = M.normalizeStudent({ gradYear: 2028, gpaCum: 95, courses });
  assert.ok(r.rigor <= 1);
  assert.ok(r.warnings.some(w => /cap/i.test(w)));
});

test('precalcBonus: AP Precalc in 10th after Algebra II raises the 10th-grade cap to 3', () => {
  const base = [{ name: 'AP Physics 1', grade: 10, ap: true }, { name: 'AP World History A 3 & 4', grade: 10, ap: true }];
  assert.equal(M.apCapFor(10, base), 2);
  const withPre = base.concat([{ name: 'Algebra II', grade: 9 }, { name: 'AP Precalculus', grade: 10, ap: true }]);
  assert.equal(M.apCapFor(10, withPre), 3);
  assert.equal(M.apCapFor(9, withPre), 0);
  assert.equal(M.apCapFor(11, withPre), 4);
});

test('noCourses: rigor is unknown (null), not zero', () => {
  assert.equal(M.normalizeStudent({ gradYear: 2027, gpaCum: 95, courses: [] }).rigor, null);
});

test('more APs and advanced courses raise rigor', () => {
  const lo = M.normalizeStudent({ gradYear: 2027, gpaCum: 95, courses: [{ name: 'AP US History', grade: 11, ap: true }] });
  const hi = M.normalizeStudent({ gradYear: 2027, gpaCum: 95, courses: [
    { name: 'AP US History', grade: 11, ap: true }, { name: 'AP Calculus BC', grade: 11, ap: true },
    { name: 'AP Chemistry', grade: 11, ap: true }, { name: 'AP English Language & Composition', grade: 11, ap: true },
    { name: 'Science Engineering Research Program (SERP)', grade: 11, adv: true }] });
  assert.ok(hi.rigor > lo.rigor);
});
