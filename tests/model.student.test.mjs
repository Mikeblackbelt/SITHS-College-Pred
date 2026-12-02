import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../src/model.js');

test('oldScaleGrade: whole-number rounding (.5 down), then top of the letter band', () => {
  const cases = [[96.6, 100], [96.5, 96], [100, 100], [92.6, 96], [92.5, 92], [89.6, 92], [89.5, 89], [86.6, 89],
    [86.5, 86], [82.6, 86], [80, 82], [77, 79], [74, 76], [70, 72], [65, 69], [64.4, 64]];
  for (const [x, want] of cases) assert.equal(M.oldScaleGrade(x), want, `oldScaleGrade(${x})`);
});

test('oldScaleAverage: increasing, about +2 for a typical SITHS average, near 100 at the top', () => {
  let prev = 0;
  for (let g = 85; g <= 100; g += 0.5) { const v = M.oldScaleAverage(g); assert.ok(v >= prev - 1e-9); prev = v; }
  const d94 = M.oldScaleAverage(94) - 94;
  assert.ok(d94 > 1.3 && d94 < 2.7, `shift at 94 was ${d94}`);
  assert.ok(M.oldScaleAverage(99) > 99 && M.oldScaleAverage(99) <= 100);
});

test('perYear: only years from 2025-26 on are converted', () => {
  const r = M.normalizeStudent({ gradYear: 2027, gpaByYear: { '2024-25': 95, '2025-26': 93 }, courses: [] });
  assert.ok(Math.abs(r.gpaHist - (95 + M.oldScaleAverage(93)) / 2) < 1e-9);
});

test('cumulativeOnly: converted for the share of grades 9-11 in 2025-26 or later', () => {
  const r = M.normalizeStudent({ gradYear: 2027, gpaCum: 94, courses: [] });
  assert.ok(Math.abs(r.gpaHist - (94 * 2 + M.oldScaleAverage(94)) / 3) < 1e-9);
  assert.equal(M.normalizeStudent({ gradYear: 2026, gpaCum: 94, courses: [] }).gpaHist, 94);
  assert.ok(Math.abs(M.normalizeStudent({ gradYear: 2029, gpaCum: 94, courses: [] }).gpaHist - M.oldScaleAverage(94)) < 1e-9);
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
