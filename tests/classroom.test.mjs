// Google Classroom grades: averaging math (apps-script/grades/grades-math.js) and the dashboard's fragment decoder
// (src/classroom-import.js). Made-up data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const G = require('../apps-script/grades/grades-math.js');
const CI = require('../src/classroom-import.js');
const { SITHS_COURSES } = require('../src/courses.js');

const work = (id, maxPoints, cat, extra) => Object.assign({ id, maxPoints, state: 'PUBLISHED' }, cat ? { gradeCategory: { id: cat } } : {}, extra || {});
const sub = (courseWorkId, assignedGrade, extra) => Object.assign({ courseWorkId, state: 'RETURNED' }, assignedGrade === undefined ? {} : { assignedGrade }, extra || {});

test('total points: earned / possible over all graded work', () => {
  const r = G.courseAverage({ calculationType: 'TOTAL_POINTS', displaySetting: 'SHOW_OVERALL_GRADE' },
    [work('a', 100), work('b', 50), work('c', 20)],
    [sub('a', 90), sub('b', 40), sub('c', 20)]);
  assert.equal(r.average, 88.24); // 150 / 170
  assert.equal(r.graded, 3);
  assert.equal(r.method, 'TOTAL_POINTS');
  assert.equal(r.hidden, false);
});

test('ungraded, excused, missing-maxPoints and draft work are skipped', () => {
  const r = G.courseAverage({ calculationType: 'TOTAL_POINTS' },
    [work('a', 100), work('b', 100), work('c', 0), work('d'), work('e', 100), work('f', 100, null, { state: 'DRAFT' }), work('g', 100)],
    [sub('a', 80), sub('b', undefined), sub('c', 5), sub('d', 5), sub('e', 0, { excused: true }), sub('f', 10), sub('g', null), sub('zz', 50)]);
  assert.equal(r.average, 80);
  assert.equal(r.graded, 1);
});

test('a returned zero counts', () => {
  const r = G.courseAverage({ calculationType: 'TOTAL_POINTS' }, [work('a', 100), work('b', 100)], [sub('a', 100), sub('b', 0)]);
  assert.equal(r.average, 50);
});

test('null when nothing is graded', () => {
  const r = G.courseAverage({ calculationType: 'TOTAL_POINTS' }, [work('a', 100)], [sub('a', undefined)]);
  assert.equal(r.average, null);
  assert.equal(r.graded, 0);
  assert.equal(G.courseAverage(null, [], []).average, null);
  assert.equal(G.courseAverage({ calculationType: 'WEIGHTED_CATEGORIES', gradeCategories: [{ id: 'x', weight: 1000000 }] }, [], []).average, null);
});

test('weighted categories: points within each category, weights in millionths', () => {
  const settings = { calculationType: 'WEIGHTED_CATEGORIES', gradeCategories: [
    { id: 'hw', name: 'Homework', weight: 200000 }, { id: 'quiz', name: 'Quizzes', weight: 300000 }, { id: 'test', name: 'Tests', weight: 500000 }] };
  const r = G.courseAverage(settings,
    [work('h1', 10, 'hw'), work('h2', 10, 'hw'), work('q1', 20, 'quiz'), work('t1', 100, 'test')],
    [sub('h1', 10), sub('h2', 8), sub('q1', 15), sub('t1', 90)]);
  // hw 18/20 = 90, quiz 75, test 90 -> .2*90 + .3*75 + .5*90 = 85.5
  assert.equal(r.average, 85.5);
  assert.equal(r.method, 'WEIGHTED_CATEGORIES');
  assert.equal(r.graded, 4);
});

test('weighted categories: a category with no graded work is left out and weights renormalized', () => {
  const settings = { calculationType: 'WEIGHTED_CATEGORIES', gradeCategories: [
    { id: 'hw', weight: 200000 }, { id: 'practice', weight: 100000 }, { id: 'quiz', weight: 700000 }] };
  const r = G.courseAverage(settings,
    [work('h1', 10, 'hw'), work('p1', 10, 'practice'), work('q1', 100, 'quiz')],
    [sub('h1', 10), sub('p1', undefined), sub('q1', 80)]);
  // (0.2*100 + 0.7*80) / 0.9 = 84.444...
  assert.equal(r.average, 84.44);
  assert.equal(r.graded, 2);
});

test('weighted categories: uncategorized work is left out, or used as total points when nothing is categorized', () => {
  const settings = { calculationType: 'WEIGHTED_CATEGORIES', gradeCategories: [{ id: 'test', weight: 1000000 }] };
  const r = G.courseAverage(settings, [work('t1', 100, 'test'), work('x', 100)], [sub('t1', 70), sub('x', 100)]);
  assert.equal(r.average, 70);
  assert.equal(r.graded, 1);
  assert.match(r.note, /left out/);
  const f = G.courseAverage(settings, [work('x', 100), work('y', 50)], [sub('x', 100), sub('y', 20)]);
  assert.equal(f.method, 'TOTAL_POINTS_FALLBACK');
  assert.equal(f.average, 80);
});

test('no gradebook settings: total points, flagged as assumed', () => {
  const r = G.courseAverage(undefined, [work('a', 10)], [sub('a', 9)]);
  assert.equal(r.method, 'TOTAL_POINTS_ASSUMED');
  assert.equal(r.average, 90);
});

test('hidden overall grade is flagged but still computed', () => {
  for (const d of ['HIDE_OVERALL_GRADE', 'SHOW_TEACHERS_ONLY']) {
    const r = G.courseAverage({ calculationType: 'TOTAL_POINTS', displaySetting: d }, [work('a', 10)], [sub('a', 9)]);
    assert.equal(r.hidden, true);
    assert.equal(r.average, 90);
  }
});

test('overall average skips classes without grades', () => {
  assert.equal(G.overallAverage([95, 90.55, null, undefined]), 92.8);
  assert.equal(G.overallAverage([null]), null);
});

/* ---------- fragment payload ---------- */
const sample = { year: '2026-27', average: 94.6, courses: [{ name: 'AP Calculus BC - Period 3', avg: 96.25 }, { name: 'Español & Física', avg: 93 }] };

test('payload round-trips through the fragment, from location.hash or getLocation().hash', () => {
  const frag = CI.encodeClassroomPayload(sample);
  assert.match(frag, /^classroom=[A-Za-z0-9_-]+$/);
  for (const h of ['#' + frag, frag, '#foo=1&' + frag]) {
    const r = CI.decodeClassroomPayload(h);
    assert.equal(r.ok, true, h);
    assert.equal(r.data.year, '2026-27');
    assert.equal(r.data.startYear, 2026);
    assert.equal(r.data.average, 94.6);
    assert.deepEqual(r.data.courses, [{ name: 'AP Calculus BC - Period 3', avg: 96.3 }, { name: 'Español & Física', avg: 93 }]);
  }
});

test('no classroom key -> null', () => {
  assert.equal(CI.decodeClassroomPayload(''), null);
  assert.equal(CI.decodeClassroomPayload('#'), null);
  assert.equal(CI.decodeClassroomPayload('#section=odds'), null);
  assert.equal(CI.decodeClassroomPayload(undefined), null);
});

const enc = (obj) => '#classroom=' + Buffer.from(JSON.stringify(obj)).toString('base64url');
const good = { v: 1, year: '2026-27', average: 90, courses: [{ name: 'Chemistry', avg: 90 }] };

test('validation rejects bad payloads', () => {
  const bad = [
    '#classroom=***', '#classroom=' + 'A'.repeat(9000), '#classroom=bm90IGpzb24',
    enc([1, 2]), enc({ ...good, v: 2 }), enc({ ...good, v: '1' }),
    enc({ ...good, year: '2026-28' }), enc({ ...good, year: '26-27' }), enc({ ...good, year: 2026 }),
    enc({ ...good, average: 111 }), enc({ ...good, average: -1 }), enc({ ...good, average: '95' }), enc({ ...good, average: null }),
    enc({ ...good, courses: 'x' }), enc({ ...good, courses: Array.from({ length: 21 }, () => ({ name: 'A', avg: 90 })) }),
    enc({ ...good, courses: [{ name: 'A', avg: 200 }] }), enc({ ...good, courses: [{ name: '   ', avg: 90 }] }),
    enc({ ...good, courses: [{ name: 5, avg: 90 }] }), enc({ ...good, courses: [null] }),
  ];
  for (const h of bad) {
    const r = CI.decodeClassroomPayload(h);
    assert.equal(r && r.ok, false, h.slice(0, 60));
    assert.equal(typeof r.error, 'string');
  }
});

test('validation accepts limits and cleans names', () => {
  const r = CI.decodeClassroomPayload(enc({ ...good, average: 110, extra: 'ignored',
    courses: Array.from({ length: 20 }, (_, i) => ({ name: '  <b>Class</b>\n' + 'x'.repeat(100) + i, avg: 0 })) }));
  assert.equal(r.ok, true);
  assert.equal(r.data.courses.length, 20);
  assert.equal(r.data.courses[0].name.length, 80);
  assert.ok(r.data.courses[0].name.startsWith('<b>Class</b> x')); // kept as text; the banner only uses textContent
  assert.equal(r.data.average, 110);
});

test('grade from graduation year and school year', () => {
  assert.equal(CI.schoolStartYear(new Date(2026, 11, 9)), 2026);
  assert.equal(CI.schoolStartYear(new Date(2027, 2, 1)), 2026);
  assert.equal(CI.schoolStartYear(new Date(2027, 6, 1)), 2027);
  assert.equal(CI.gradeFor(2027, 2026), 12);
  assert.equal(CI.gradeFor(2028, 2026), 11);
  assert.equal(CI.gradeFor(2030, 2026), 9);
  assert.equal(CI.gradeFor(2026, 2026), 12); // clamped
  assert.equal(CI.gradeFor(2031, 2026), 9);
});

test('course matching is conservative and grade-aware', () => {
  const m = CI.matchCourses(['AP Calculus BC - Period 3', 'ap physics c: e&m', 'Calc', 'AP English Literature and Composition (2026-27)',
    'Homeroom', 'AP Calculus BC', 'Chemistry'], SITHS_COURSES, 12);
  assert.deepEqual(m, [
    { classroom: 'AP Calculus BC - Period 3', course: 'AP Calculus BC' },
    { classroom: 'ap physics c: e&m', course: 'AP Physics C: E&M' },
    { classroom: 'AP English Literature and Composition (2026-27)', course: 'AP English Literature & Composition' },
  ]);
  // Not offered in 9th grade -> no match.
  assert.deepEqual(CI.matchCourses(['AP Calculus BC'], SITHS_COURSES, 9), []);
});

test('the grades page builds a fragment the dashboard accepts', async () => {
  const fs = await import('node:fs');
  const page = fs.readFileSync(new URL('../apps-script/grades/index.html', import.meta.url), 'utf8');
  const src = page.match(/function b64url\(str\) \{[\s\S]*?\n  \}/)[0];
  const b64url = new Function(src + '; return b64url;')();
  const payload = { v: 1, year: '2026-27', average: 91.2, courses: [{ name: 'Física – Period 2', avg: 91.2 }] };
  const r = CI.decodeClassroomPayload('#classroom=' + b64url(JSON.stringify(payload)));
  assert.equal(r.ok, true);
  assert.equal(r.data.courses[0].name, 'Física – Period 2');
  assert.ok(!/<\?|<\/script/i.test(fs.readFileSync(new URL('../src/classroom-import.js', import.meta.url), 'utf8')));
});
