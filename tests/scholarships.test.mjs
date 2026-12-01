import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../src/scholarships.js');

test('promptHasNoName', () => {
  const p = S.scholarshipPrompt({ name: 'Zelda Quixote', gradYear: 2027, gpaCum: 96, major: 'Biology', firstGen: true,
    ecs: [{ name: 'Robotics', role: 'leader', level: 'state' }] }, ['Cornell University'], '2026-12-01');
  assert.ok(!p.includes('Zelda') && !p.includes('Quixote'));
  assert.ok(p.includes('First-generation') && p.includes('Robotics') && p.includes('Cornell University'));
});

test('GPA band uses the real transcript GPA, not the inflation-adjusted one', () => {
  const p = S.scholarshipPrompt({ gradYear: 2029, gpaByYear: { '2025-26': 95.5 } });
  assert.ok(p.includes('94-97') && !p.includes('97+'));
});

test('race only included when shared', () => {
  assert.ok(!/Race\/ethnicity/.test(S.scholarshipPrompt({ gradYear: 2027, gpaCum: 95 })));
  assert.ok(/Race\/ethnicity/.test(S.scholarshipPrompt({ gradYear: 2027, gpaCum: 95, race: 'Hispanic/Latino' })));
});

test('extractScholarshipJson handles fenced and bare arrays, rejects junk', () => {
  assert.equal(S.extractScholarshipJson('Here:\n```json\n[{"name":"A","url":"u"}]\n```').length, 1);
  assert.equal(S.extractScholarshipJson('x [{"name":"B"}] y').length, 1);
  assert.deepEqual(S.extractScholarshipJson('no json here'), []);
  assert.deepEqual(S.extractScholarshipJson('```json\n[{bad json\n```'), []);
});
