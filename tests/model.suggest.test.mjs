import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../src/model.js');

function college(u, st, rate, sithsAcc, extra = {}) {
  return Object.assign({ u, n: u, y: { 2024: [20, sithsAcc, 0] }, acc: { gpa: [94, 97] }, all: { gpaAvg: 94.5, gpaCount: 20 }, pts: [],
    p: { rate, st, control: 'Private nonprofit', majors: ['Engineering'], net: [[0, 30000, 20000], [30001, 48000, 22000], [110001, null, 50000]], factors: [] } }, extra);
}
const cs = [
  college('A', 'NY', 80, 18), college('B', 'NY', 50, 10), college('C', 'PA', 10, 2),
  college('D', 'MA', 30, 6), college('E', 'NY', 60, 14), college('F', 'CA', 70, 15),
];
const stu = { gradYear: 2026, gpaCum: 95, state: 'NY', courses: [], ecs: [] };

test('bucketsNonOverlapping', () => {
  const s = M.suggest(stu, cs, null, {});
  const ids = [].concat(s.reach, s.target, s.safety).map(x => x.c.u);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(s.reach.some(x => x.c.u === 'C'));
});

test('service academies are never auto-suggested', () => {
  const s = M.suggest(stu, cs.concat([college('W', 'NY', 12, 5, { n: 'United States Military Academy' })]), null, {});
  assert.ok(![].concat(s.reach, s.target, s.safety).some(x => x.c.u === 'W'));
});

test('filtersByState', () => {
  const s = M.suggest(stu, cs, null, { states: ['NY'] });
  for (const b of ['reach', 'target', 'safety']) for (const x of s[b]) assert.equal(x.c.p.st, 'NY');
});

test('filtersByNetCostForIncomeBand', () => {
  const rich = M.suggest(Object.assign({}, stu, { income: 150000 }), cs, null, { maxNetCost: 30000 });
  assert.equal(rich.reach.length + rich.target.length + rich.safety.length, 0);
  const low = M.suggest(Object.assign({}, stu, { income: 25000 }), cs, null, { maxNetCost: 30000 });
  assert.equal(low.reach.length + low.target.length + low.safety.length, cs.length);
});

test('unknown income is not priced as $0', () => {
  const s = M.suggest(Object.assign({}, stu, { income: null }), cs, null, { maxNetCost: 30000 });
  assert.equal(s.reach.length + s.target.length + s.safety.length, 0);
  const s2 = M.suggest(Object.assign({}, stu, { income: '' }), cs, null, { maxNetCost: 30000 });
  assert.equal(s2.reach.length + s2.target.length + s2.safety.length, 0);
});

test('ranksJoin: "Miami University" never gets University of Miami\'s rank when both exist', () => {
  const c = [college('M1', 'OH', 30, 5, { n: 'Miami University' }), college('M2', 'FL', 19, 4, { n: 'University of Miami' })];
  M.joinRankings(c, [], { national: [{ name: 'University of Miami', rank: 46 }, { name: 'Miami University--Oxford', rank: 130 }], liberalArts: [] });
  assert.equal(c[0].usnews, undefined);
  assert.equal(c[1].usnews.rank, 46);
});

test('ranksJoin: SUNY / CUNY suffix variants match', () => {
  const c = [college('B', 'NY', 37, 10, { n: 'Binghamton University, State University of New York' }), college('Z', 'NY', 49, 10, { n: 'Bernard M. Baruch College - CUNY' })];
  M.joinRankings(c, [{ n: 'Binghamton University', grade: 'A', rank: 80, st: 'NY' }, { n: 'CUNY Bernard M. Baruch College', grade: 'A', rank: 90, st: 'NY' }],
    { national: [{ name: 'Binghamton University--SUNY', rank: 71 }], liberalArts: [] });
  assert.equal(c[0].niche.rank, 80); assert.equal(c[0].usnews.rank, 71); assert.equal(c[1].niche.rank, 90);
});

test('years with more admits than applications are dropped and the college is flagged', () => {
  const s = M.collegeStats(college('X', 'NY', 49, 0, { y: { 2023: [10, 25, 0], 2024: [10, 4, 0] } }));
  assert.equal(s.nApplied, 10); assert.equal(s.nAccepted, 4);
  assert.equal(s.unreliable, true); assert.equal(s.sithsRate, null);
  // Fallback row: starts from the plain national rate, no calibration boost.
  const flagged = college('F', 'NY', 64, 0, { y: { 2023: [10, 25, 0] }, all: { gpaAvg: 95, gpaCount: 10 } });
  const r = M.predict({ gradYear: 2026, gpaCum: 95, courses: [], ecs: [] }, flagged, { slope0: 0.1, slopeSel: 0, slopeSat: 0, icpt: 1.5, scale: 1.5, priorN: 10 });
  assert.ok(Math.abs(r.p - 0.64) < 0.01);
  const ok = M.collegeStats(college('Z', 'NY', 49, 0, { y: { 2023: [100, 40, 0], 2024: [100, 120, 0] } }));
  assert.equal(ok.unreliable, false); assert.equal(ok.nApplied, 100);
});

test('ranksJoin: name normalization handles punctuation, "The", reordering, St./Saint', () => {
  assert.equal(M.normName('University of California - Los Angeles'), M.normName('University of California, Los Angeles'));
  assert.equal(M.normName('Bernard M. Baruch College - CUNY'), M.normName('CUNY Bernard M. Baruch College'));
  assert.equal(M.normName('Cooper Union, The'), M.normName('The Cooper Union'));
  assert.equal(M.normName("St. John's University"), M.normName("Saint John's University"));
  const c = [college('X', 'CA', 9, 1, { n: 'University of California - Los Angeles' })];
  M.joinRankings(c, [{ n: 'University of California, Los Angeles', grade: 'A+', rank: 17, st: 'CA' }],
    { national: [{ name: 'University of California, Los Angeles', rank: 17 }], liberalArts: [] });
  assert.equal(c[0].niche.grade, 'A+');
  assert.equal(c[0].usnews.rank, 17);
});

test('tierChances: at least one admit per tier, independent decisions', () => {
  const c = (n, rank, list = 'national') => ({ n, usnews: rank ? { rank, list } : null });
  const res = [
    { c: c('Cornell University', 12), p: 0.2 },
    { c: c('Stanford University', 4), p: 0.1 },
    { c: c('Binghamton University', 70), p: 0.9 },
    { c: c('Williams College', 1, 'liberalArts'), p: 0.3 },
  ];
  const t = Object.fromEntries(M.tierChances(res).map((x) => [x.key, x]));
  assert.equal(t.t20.n, 2);
  assert.ok(Math.abs(t.t20.p - (1 - 0.8 * 0.9)) < 1e-12);
  assert.ok(Math.abs(t.t100.p - (1 - 0.8 * 0.9 * 0.1)) < 1e-12);
  assert.equal(t.ivyPlus.n, 2);
  assert.equal(M.tierChances([{ c: c('Binghamton University', 70), p: 0.9 }]).find((x) => x.key === 't20').p, null);
});
