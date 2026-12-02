import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../src/courses.js');
const M = require('../src/model.js');

const c = (grade, name) => ({ grade, name });
const full9 = [c(9, 'Algebra I'), c(9, 'Computer Science & Engineering')];
const full10 = [c(10, 'Russian (regular track)'), c(10, 'Geometry'), c(10, 'Physics / Lab')];

test('every required and pick-one course exists in the catalog for that grade', () => {
  for (const [g, r] of Object.entries(C.SITHS_REQUIREMENTS)) {
    const names = (r.always || []).concat(...(r.pick || []).map((p) => p.options), ...(r.never || []));
    for (const n of names) {
      const d = C.courseInfo(n);
      assert.ok(d, `${n} missing from catalog`);
      assert.ok(d.grades.includes(+g), `${n} not offered in grade ${g}`);
    }
  }
});

test('blank schedule raises no issues; a started grade lists its missing picks', () => {
  assert.deepEqual(C.scheduleIssues([]), []);
  const issues = C.scheduleIssues([c(9, 'Algebra I')]);
  assert.equal(issues.length, 1);
  assert.match(issues[0], /Computer Science & Engineering or Intro to AV/);
  assert.deepEqual(C.scheduleIssues(full9.concat(full10)), []);
});

test('freshman picks exactly one math; seniors need at least one government course', () => {
  assert.ok(C.scheduleIssues(full9.concat([c(9, 'Geometry')])).some((s) => /only one of Algebra I/.test(s)));
  assert.ok(C.scheduleIssues([c(12, 'AP Statistics')]).some((s) => /at least one of AP US Government/.test(s)));
  assert.deepEqual(C.scheduleIssues([c(12, 'AP US Government & Politics'), c(12, 'AP Macroeconomics')]), []);
});

test('sophomores: AP Physics 1 rules out AP CSP; physics is one or the other', () => {
  const apPhys = full9.concat([c(10, 'Russian (regular track)'), c(10, 'Geometry'), c(10, 'AP Physics 1')]);
  assert.deepEqual(C.scheduleIssues(apPhys), []);
  assert.ok(C.scheduleIssues(apPhys.concat([c(10, 'AP Computer Science Principles')])).some((s) => /can't both/.test(s)));
  assert.deepEqual(C.scheduleIssues(full9.concat(full10, [c(10, 'AP Computer Science Principles')])), []);
  assert.ok(C.scheduleIssues(full9.concat(full10, [c(10, 'AP Physics 1')])).some((s) => /only one of Physics/.test(s)));
});

test('10th-grade math follows 9th-grade math', () => {
  const bad = full9.concat([c(10, 'Russian (regular track)'), c(10, 'Algebra II'), c(10, 'Physics / Lab')]);
  assert.ok(C.scheduleIssues(bad).some((s) => /after Algebra I comes Geometry/.test(s)));
});

test('wrong-grade and unknown courses are flagged', () => {
  const issues = C.scheduleIssues([c(9, 'AP US History'), c(9, 'Underwater Basket Weaving')]);
  assert.ok(issues.some((s) => /offered only in grade 11/.test(s)));
  assert.ok(issues.some((s) => /not in the SITHS course guide/.test(s)));
});

test('required courses are implied for started grades and count toward APs', () => {
  const out = C.withRequiredCourses([c(11, 'AP Chemistry')]);
  assert.ok(out.some((x) => x.grade === 11 && x.name === 'AP US History' && x.ap));
  assert.ok(!out.some((x) => x.grade === 9));
  const r = M.normalizeStudent({ gradYear: 2028, gpaCum: 95, courses: [{ grade: 11, name: 'AP Chemistry', ap: true }] });
  assert.equal(r.aps, 2); // AP Chemistry + implied APUSH
  assert.equal(M.normalizeStudent({ gradYear: 2028, gpaCum: 95, courses: [] }).rigor, null);
});
