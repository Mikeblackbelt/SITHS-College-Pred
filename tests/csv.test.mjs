import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../src/csv.js');

const HEAD = C.CSV_COLUMNS.join(',');

test('gradeKey maps grade to school year', () => {
  assert.equal(C.gradeKey(2027, 9), '2023-24');
  assert.equal(C.gradeKey(2027, 12), '2026-27');
});

test('badCsvRow: garbled row skipped, others parsed', () => {
  const text = [HEAD,
    'Ava,2027,95,96,94,,,1500,,NY,Staten Island,yes,60000,Engineering,"10:AP Physics 1; 11:AP Calculus BC","Robotics|founder|national|3","Cornell University|ED; Binghamton University|RD"',
    'Bad,20x7,95,,,,,,,,,,,,,,',
    'NoGpa,2027,,,,,,,,,,,,,,,',
    'Weird,2027,abc,,,,,,,,,,,,,,',
  ].join('\n');
  const { students, errors } = C.parseStudentsCsv(text);
  assert.equal(students.length, 1);
  assert.equal(errors.length, 3);
  const s = students[0];
  assert.equal(s.gpaByYear['2023-24'], 95);
  assert.equal(s.courses[1].name, 'AP Calculus BC');
  assert.equal(s.ecs[0].level, 'national');
  assert.deepEqual(s.collegeNames[0], { name: 'Cornell University', plan: 'ED' });
  assert.equal(s.firstGen, true);
});

test('roundTrip', () => {
  const text = [HEAD, 'Ben,2028,,,,,93.5,,33,NY,Brooklyn,,,"Computer Science","9:Algebra II; 10:AP Precalculus","Debate, Club|leader|state|2","NYU|EA"'].join('\n');
  const a = C.parseStudentsCsv(text).students;
  const b = C.parseStudentsCsv(C.studentsToCsv(a)).students;
  assert.deepEqual(b, a);
});

test('export neutralizes formula injection and import restores the text', () => {
  const s = [{ name: '=HYPERLINK("http://x","y")', gradYear: 2027, gpaCum: 95, gpaByYear: {}, courses: [], ecs: [], collegeNames: [] }];
  const csv = C.studentsToCsv(s);
  assert.ok(!/\n=|,=/.test(csv));
  assert.equal(C.parseStudentsCsv(csv).students[0].name, s[0].name);
});

test('ecs carry a type; old 4-field entries default to activity', () => {
  const text = [HEAD, 'C,2027,,,,,95,,,NY,,,,,,"Robotics|captain|state|3; ISEF|finalist|international||award; Paper|lead author|national||publication",'].join('\n');
  const s = C.parseStudentsCsv(text).students[0];
  assert.deepEqual(s.ecs.map(e => e.type), ['activity', 'award', 'publication']);
  assert.equal(s.ecs[1].role, 'finalist');
  assert.deepEqual(C.parseStudentsCsv(C.studentsToCsv([s])).students[0].ecs, s.ecs);
});

test('missing header', () => {
  assert.ok(C.parseStudentsCsv('a,b\n1,2').errors[0].includes('gradYear'));
});
