// Google Sheets version (apps-script/sheets/Code.gs): the pure helpers, loaded the way Apps Script loads them,
// with the model files as globals in one shared scope. All data here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const plain = (x) => JSON.parse(JSON.stringify(x)); // values from the vm context belong to another realm
const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const MODEL_FILES = ['src/params.js', 'src/courses.js', 'src/model.js', 'src/csv.js', 'src/guidance.js'];

const college = (u, n, y, rate, extra = {}) => ({ u, n, y, p: Object.assign({ rate, to: true, ed: false, st: 'NY', control: 'Private' }, extra), pts: [] });
const DATA = {
  COLLEGES: [
    college('cor', 'Cornell University', { 2022: [120, 14], 2023: [110, 12] }, 8, { ed: true }),
    college('bing', 'Binghamton University, State University of New York', { 2022: [150, 90], 2023: [140, 85] }, 42, { control: 'Public' }),
    college('sb', 'Stony Brook University', { 2022: [160, 100], 2023: [150, 95] }, 48, { control: 'Public' }),
    college('mu', 'Miami University', { 2022: [10, 8] }, 80, { st: 'OH', control: 'Public' }),
    college('um', 'University of Miami', { 2022: [20, 6] }, 19, { st: 'FL' }),
    college('ex', 'Example College', { 2022: [5, 2] }, 30, { st: 'PA' }),
  ],
  NICHE: [],
  USNEWS: { national: [{ name: 'Cornell University', rank: 12 }, { name: 'Binghamton University--SUNY', rank: 70 }, { name: 'Stony Brook University--SUNY', rank: 58 }],
    liberalArts: [{ name: 'Example College', rank: 5 }] },
};

function load(order = MODEL_FILES) {
  const ctx = vm.createContext({});
  vm.runInContext(`var COLLEGES = ${JSON.stringify(DATA.COLLEGES)}; var NICHE = []; var USNEWS = ${JSON.stringify(DATA.USNEWS)};`, ctx);
  for (const f of order) vm.runInContext(read(f), ctx, { filename: f });
  const before = Object.fromEntries(Object.keys(ctx).map((k) => [k, ctx[k]]));
  vm.runInContext(read('apps-script/sheets/Code.gs'), ctx, { filename: 'Code.gs' });
  return { ctx, before };
}

const { ctx: G, before } = load();
const HEADER = ['name', 'gradYear', 'gpa_9', 'gpa_10', 'gpa_11', 'gpa_12', 'gpaCum', 'sat', 'act', 'state', 'borough',
  'firstGen', 'income', 'major', 'courses', 'ecs', 'colleges'];
const row = (o) => HEADER.map((h) => (o[h] === undefined ? '' : o[h]));
const today = new Date(2026, 11, 9);

test('Code.gs adds only sh-prefixed helpers and leaves every model global alone', () => {
  for (const [k, v] of Object.entries(before)) assert.equal(G[k], v, `global ${k} was replaced`);
  const added = Object.keys(G).filter((k) => !(k in before));
  const allowed = /^(sh|SH_)|^(onOpen|setUpSheets|calculateOdds|writeGuidance|menuFindScholarships|menuCheckScholarships|runScholarshipJobs|checkScholarshipJob|openDashboards|SITHS_CHANCE|addExampleStudents|menuStudentForm|sidebarData|sidebarLoadSelected|sidebarSaveStudent)$/;
  for (const k of added) assert.match(k, allowed, `unexpected global ${k}`);
  assert.deepEqual(Array.from(G.CSV_COLUMNS), HEADER);
});

test('a Students row becomes a student with the CSV import rules (numbers, booleans, list syntax)', () => {
  const r = G.shRowToStudent_(HEADER, row({
    name: 'Test Student', gradYear: 2028, gpa_9: 95, gpa_10: 96.5, firstGen: true, income: 60000, sat: 1480,
    courses: '10:AP Physics 1; 11:AP Calculus BC', ecs: 'Robotics|captain|state|3; Science fair|finalist|regional||award',
    colleges: 'Cornell University|ed; Binghamton University',
  }), 4);
  assert.deepEqual(plain(r.errors), []);
  const s = r.student;
  assert.equal(s.name, 'Test Student');
  assert.equal(s.gradYear, 2028);
  assert.deepEqual({ ...s.gpaByYear }, { [G.gradeKey(2028, 9)]: 95, [G.gradeKey(2028, 10)]: 96.5 });
  assert.equal(G.gradeKey(2028, 9), '2024-25');
  assert.equal(s.firstGen, true);
  assert.equal(s.sat, 1480);
  assert.equal(s.courses.length, 2);
  assert.equal(s.courses[1].grade, 11);
  assert.equal(s.ecs[1].type, 'award');
  assert.deepEqual(plain(s.collegeNames.map((c) => c.plan)), ['ED', 'RD']);
});

test('row errors carry the sheet row number; a blank name gets a row label; blank rows are skipped', () => {
  const bad = G.shRowToStudent_(HEADER, row({ name: 'X', gradYear: 'soon', gpaCum: 95 }), 7);
  assert.equal(bad.student, null);
  assert.match(bad.errors[0], /^Row 7: gradYear/);
  const noName = G.shRowToStudent_(HEADER, row({ gradYear: 2027, gpaCum: 94 }), 5);
  assert.equal(noName.label, 'Row 5');
  const idx = G.shBuildIndex_(G.COLLEGES);
  const entries = G.shComputeEntries_(HEADER, [row({ name: 'A', gradYear: 2027, gpaCum: 94 }), row({}), row({ name: 'B', gradYear: 2027, gpaCum: 93 })], idx, G.shParams_());
  assert.deepEqual(plain(entries.map((e) => e.row)), [2, 4]);
});

test('typed college names match loosely, like the dashboard, and ambiguous ones do not', () => {
  const idx = G.shBuildIndex_(G.COLLEGES);
  const find = (n) => (G.shFindCollege_(idx, n) || {}).u || null;
  assert.equal(find('CORNELL UNIVERSITY'), 'cor');
  assert.equal(find('  Binghamton University '), 'bing');
  assert.equal(find('Binghamton University--SUNY'), 'bing');
  assert.equal(find('Stony Brook'), null);
  assert.equal(find('University of Miami'), 'um');
  assert.equal(find('Miami University'), 'mu');
  assert.equal(find('Miami, University of'), null, 'same loose key as two colleges');
  assert.equal(find('constructor'), null);
  assert.equal(find(''), null);
});

test('Results: one row per student x college with chances in 0-1, buckets, plans and a tier block', () => {
  const idx = G.shIndex_(true);
  const entries = G.shComputeEntries_(HEADER, [
    row({ name: 'Senior One', gradYear: 2027, gpaCum: 96, sat: 1500, colleges: 'Cornell University|ED; Binghamton University|RD; Example College; Nowhere U' }),
    row({ name: 'Junior Two', gradYear: 2028, gpa_9: 93, gpa_10: 94, colleges: 'Stony Brook University' }),
    row({ name: 'Broken', gradYear: 1999, gpaCum: 95 }),
  ], idx, G.shParams_());
  const { main, tiers } = G.shResultsTables_(entries);
  assert.deepEqual(Array.from(main[0]), Array.from(G.SH_RESULT_HEADER));
  assert.equal(main.length, 1 + 3 + 1);
  for (const r of main) assert.equal(r.length, main[0].length);
  for (const r of tiers) assert.equal(r.length, tiers[0].length);
  for (const r of main.slice(1)) {
    assert.ok(r[3] > 0 && r[3] < 1, 'chance in 0-1');
    assert.ok(['reach', 'target', 'safety'].includes(r[4]));
    assert.match(String(r[5]), /^\d+ of \d+|none on record/);
  }
  const cornell = main.find((r) => r[1] === 'Cornell University');
  assert.equal(cornell[2], 'ED');
  assert.equal(cornell[4], 'reach', 'under 15% overall admit rate is always a reach');
  assert.equal(cornell[6], 0.08);
  assert.equal(cornell[7], 12);
  assert.equal(main.find((r) => r[1] === 'Example College')[7], '5 (liberal arts)');
  // ED raises the chance over RD for the same student
  const s = entries[0].student;
  const rd = G.predict({ ...s, plans: { cor: 'RD' } }, idx.byU.cor, G.shParams_()).p;
  assert.ok(cornell[3] > rd);
  // Tier block: Ivy+ is Cornell alone; Top 100 adds Binghamton (rank 70)
  const t1 = tiers[1];
  assert.equal(t1[0], 'Senior One');
  assert.ok(Math.abs(t1[4] - cornell[3]) < 1e-12);
  const bing = main.find((r) => r[1].startsWith('Binghamton'))[3];
  assert.ok(Math.abs(t1[3] - (1 - (1 - cornell[3]) * (1 - bing))) < 1e-12);
  assert.equal(t1[5], 'Nowhere U');
  // Junior: no Top 20 college on the list -> blank, not 0
  assert.equal(tiers[2][1], '');
  assert.ok(tiers[2][3] > 0);
  // Skipped row: listed with its error
  assert.equal(tiers[3][0], 'Broken');
  assert.match(tiers[3][6], /Row 4: gradYear/);
});

test('unmatched names are reported in the summary with their row', () => {
  const entries = G.shComputeEntries_(HEADER, [row({ name: 'A', gradYear: 2027, gpaCum: 95, colleges: 'Cornel University; Cornell University' })], G.shIndex_(true), G.shParams_());
  assert.deepEqual(plain(entries[0].unmatched), ['Cornel University']);
  assert.match(G.shSummary_(entries), /Not found, check spelling: Cornel University \(row 2\)/);
});

test('Guidance rows: list advice for everyone, targets for non-seniors only', () => {
  const entries = G.shComputeEntries_(HEADER, [
    row({ name: 'Senior One', gradYear: 2027, gpaCum: 95, sat: 1450, colleges: 'Cornell University|ED; Cornell University|ED' }),
    row({ name: 'Soph Three', gradYear: 2029, gpa_9: 94, courses: '10:AP Physics 1', colleges: 'Cornell University; Binghamton University; Nowhere U' }),
  ], G.shIndex_(true), G.shParams_());
  const senior = G.shGuidanceRows_(entries[0], G.shParams_(), today);
  const soph = G.shGuidanceRows_(entries[1], G.shParams_(), today);
  for (const r of senior.concat(soph)) assert.equal(r.length, G.SH_GUIDANCE_HEADER.length);
  assert.ok(senior.some((r) => /Senior year/.test(r[3])));
  assert.ok(senior.some((r) => r[1] === 'College list'));
  const topics = new Set(soph.map((r) => r[1]));
  assert.ok(topics.has('GPA needed'), [...topics].join(','));
  assert.ok(topics.has('Open AP slots'));
  assert.ok(topics.has('Activities'));
  assert.ok(soph.some((r) => /Not found \(check spelling\): Nowhere U/.test(r[3])));
});

test('scholarship payload carries profile fields only, never the name', () => {
  const r = G.shRowToStudent_([...HEADER, 'gender'], [...row({ name: 'Zelda Q Private', gradYear: 2027, gpa_10: 95, gpa_11: 96, borough: 'Brooklyn',
    income: 50000, ecs: 'Zelda Q Private Robotics|captain|state|3', colleges: 'Cornell University' }), 'female'], 2);
  const p = G.shScholarshipPayload_(r.student, ['Cornell University']);
  assert.equal(p.action, 'scholarships');
  assert.deepEqual(Object.keys(p.student).sort(), ['act', 'borough', 'ecs', 'firstGen', 'gender', 'gpaByYear', 'gpaCum', 'gradYear', 'heritage',
    'income', 'major', 'race', 'sat', 'state'].sort());
  assert.equal(p.student.gender, 'female');
  assert.equal(p.student.borough, 'Brooklyn');
  assert.equal(p.student.sat, null);
  assert.equal(p.student.income, 50000);
  assert.deepEqual(Object.keys(p.student.ecs[0]).sort(), ['level', 'name', 'role', 'type', 'years']);
  // The name column itself never goes along (an activity the student named after themself is their own text).
  const noEcs = G.shScholarshipPayload_({ ...r.student, ecs: [] }, []);
  assert.ok(!JSON.stringify(noEcs).includes('Zelda'));
  assert.ok(!('name' in p.student));
});

test('scholarship replies: errors are readable, text is neutralized, only http(s) links become HYPERLINK', () => {
  assert.throws(() => G.shParseScholarshipReply_(500, '<html>oops</html>'), /unexpected reply \(HTTP 500\)/);
  assert.throws(() => G.shParseScholarshipReply_(200, '{"ok":false,"error":"Today\'s searches are used up."}'), /used up/);
  const out = G.shParseScholarshipReply_(200, JSON.stringify({ ok: true, result: { items: [
    { name: '=IMPORTXML("http://x")', sponsor: '+Sponsor', amount: '$5,000', deadline: 'March 1', eligibility: 'NY seniors', url: 'https://example.org/a"b', why: '@fits' },
    { name: 'Bad link', url: 'javascript:alert(1)' },
    { name: 'Quote label', url: 'https://example.org/ok' },
    { nope: 1 },
  ], summary: 's', note: '' } }));
  assert.equal(out.items.length, 3);
  const rows = G.shScholarshipRows_('-Student', out.items, '2026-12-09', '');
  for (const r of rows) assert.equal(r.length, G.SH_SCHOL_HEADER.length);
  assert.equal(rows[0][0], "'-Student");
  assert.equal(rows[0][1], '\'=IMPORTXML("http://x")');
  assert.equal(rows[0][2], "'+Sponsor");
  assert.equal(rows[0][7], "'@fits");
  assert.equal(rows[0][6], 'https://example.org/a"b', 'URL with a quote is not turned into a formula');
  assert.equal(rows[1][6], 'javascript:alert(1)');
  assert.equal(rows[2][6], '=HYPERLINK("https://example.org/ok","Official page")');
  assert.equal(G.shHyperlink_('https://example.org/x', 'Say "hi"'), '=HYPERLINK("https://example.org/x","Say ""hi""")');
  const empty = G.shScholarshipRows_('A', [], '2026-12-09', 'No scholarships could be read from the response.');
  assert.equal(empty.length, 1);
  assert.equal(empty[0][1], 'No scholarships could be read from the response.');
});

test('SITHS_CHANCE: a chance for a found college, a message otherwise', () => {
  const p = G.SITHS_CHANCE(95, 'Binghamton University', 1450, 'RD', 2027);
  assert.ok(p > 0 && p < 1);
  assert.ok(G.SITHS_CHANCE(95, 'Cornell University', '', 'ED', 2027) > G.SITHS_CHANCE(95, 'Cornell University', '', 'RD', 2027));
  assert.ok(G.SITHS_CHANCE(98, 'Stony Brook University', '', '', '') > G.SITHS_CHANCE(90, 'Stony Brook University', '', '', ''));
  assert.equal(G.SITHS_CHANCE(95, 'Nowhere U'), 'College not found: Nowhere U');
  assert.match(G.SITHS_CHANCE(95, 'Cornell University', '', 'XX'), /^Plan must be one of/);
  assert.match(G.SITHS_CHANCE(4.0, 'Cornell University'), /100-point scale/);
  assert.equal(G.SITHS_CHANCE('', 'Cornell University'), '');
  const grid = G.SITHS_CHANCE([[94], [97]], 'Cornell University');
  assert.equal(grid.length, 2);
  assert.ok(grid[1][0] > grid[0][0]);
});

test('guidance still works when guidance.js loads before model.js (Apps Script file order)', () => {
  const { ctx } = load(['src/guidance.js', 'src/params.js', 'src/courses.js', 'src/model.js', 'src/csv.js']);
  assert.equal(typeof ctx.G_MODEL.predict, 'undefined');
  const entries = ctx.shComputeEntries_(HEADER, [row({ name: 'A', gradYear: 2029, gpa_9: 94, colleges: 'Cornell University' })], ctx.shIndex_(true), ctx.shParams_());
  const rows = ctx.shGuidanceRows_(entries[0], ctx.shParams_(), today);
  assert.equal(typeof ctx.G_MODEL.predict, 'function');
  assert.ok(rows.some((r) => r[1] === 'GPA needed'));
});

test('readable headers map back to the CSV keys, and old key headers still work', () => {
  const labels = Array.from(G.shHeaderLabels_());
  assert.equal(labels[1], 'Class of');
  assert.deepEqual(labels.map((h) => G.shHeaderKey_(h)), HEADER);
  assert.equal(G.shHeaderKey_('  grade 9 AVG '), 'gpa_9');
  assert.equal(G.shHeaderKey_('gradyear'), 'gradYear');
  assert.equal(G.shHeaderKey_('race'), 'race');
  const r = G.shRowToStudent_(labels, row({ name: 'Label Row', gradYear: 2028, gpa_9: 94, colleges: 'Cornell University|EA' }), 3);
  assert.deepEqual(plain(r.errors), []);
  assert.equal(r.student.collegeNames[0].plan, 'EA');
  // a row in CSV order lands under the sheet's columns, wherever they are
  assert.deepEqual(plain(G.shAlignRow_(['N', 2027], ['Notes', 'Class of', 'name'])), ['', 2027, 'N']);
});

test('example students: one per grade, years follow the school year, all parse with valid SITHS courses', () => {
  const ex = G.shExampleRows_(today);
  assert.deepEqual(plain(ex.map((r) => r[1])), [2027, 2028, 2029, 2030]);
  assert.deepEqual(plain(G.shExampleRows_(new Date(2027, 7, 1)).map((r) => r[1])), [2028, 2029, 2030, 2031]);
  ex.forEach((r, i) => {
    assert.equal(r.length, HEADER.length);
    const p = G.shRowToStudent_(HEADER, r, i + 2);
    assert.deepEqual(plain(p.errors), [], r[0]);
    assert.match(p.label, /^EXAMPLE /);
    const issues = plain(G.scheduleIssues(p.student.courses));
    assert.deepEqual(issues.filter((x) => /not in the SITHS course guide|offered only/.test(x)), [], r[0]);
  });
});

test('the student form becomes a row and back without losing anything, and cannot inject separators or formulas', () => {
  const form = {
    name: 'Form | Student; one', gradYear: 2028, gpa: { 9: '95', 10: 96.5, 11: '', 12: '' }, gpaCum: '', sat: '1450', act: '',
    state: 'nj', borough: 'Brooklyn', firstGen: true, income: '52000', major: 'Physics',
    courses: [{ grade: 10, name: 'AP Physics 1' }, { grade: 10, name: 'AP Physics 1' }, { grade: 13, name: 'Nope' }, { grade: 11, name: 'AP US History' }],
    ecs: [{ type: 'award', name: 'Science; fair', role: 'finalist', level: 'state', years: 3 }, { type: 'sport', name: 'Track', role: 'boss', level: 'mars', years: 9 }, { name: '  ' }],
    colleges: [{ name: 'Cornell University', plan: 'ed' }, { name: 'Weird|U', plan: 'xx' }],
  };
  const r = G.shFormToRow_(form);
  assert.equal(r.length, HEADER.length);
  assert.equal(r[0], 'Form | Student; one', 'the name is not a list, so it keeps its characters');
  assert.equal(r[9], 'NJ');
  assert.equal(r[11], 'yes');
  assert.equal(r[14], '10:AP Physics 1; 11:AP US History');
  assert.equal(r[15], 'Science, fair|finalist|state||award; Track|member|school|4|sport');
  assert.equal(r[16], 'Cornell University|ED; Weird,U|RD');
  const p = G.shRowToStudent_(HEADER, r, 9);
  assert.deepEqual(plain(p.errors), []);
  const back = plain(G.shStudentToForm_(p.student, r[0]));
  assert.equal(back.gradYear, 2028);
  assert.deepEqual(back.gpa, { 9: 95, 10: 96.5, 11: '', 12: '' });
  assert.equal(back.sat, 1450);
  assert.equal(back.firstGen, true);
  assert.deepEqual(back.courses, [{ grade: 10, name: 'AP Physics 1' }, { grade: 11, name: 'AP US History' }]);
  assert.deepEqual(back.ecs[1], { type: 'sport', name: 'Track', role: 'member', level: 'school', years: 4 });
  assert.deepEqual(G.shFormToRow_(back).slice(1), r.slice(1), 'round trip is stable');
  // text that starts like a formula is neutralized when written to a cell
  assert.equal(G.shSafe_(G.shFormToRow_({ name: '=HYPERLINK("x")', gradYear: 2027, gpaCum: 90 })[0]), '\'=HYPERLINK("x")');
});

test('the sidebar catalog lists colleges, SITHS courses, activity types and the four classes', () => {
  const c = plain(G.shSidebarCatalog_(G.COLLEGES, today));
  assert.deepEqual(c.classes.map((x) => x.grade), [12, 11, 10, 9]);
  assert.equal(c.classes[0].label, 'Class of 2027 (seniors)');
  assert.ok(c.colleges.includes('Cornell University'));
  assert.ok(c.courses.some((x) => x.name === 'AP Physics 1' && x.ap));
  assert.deepEqual(c.requirements[10].never, [['AP Physics 1', 'AP Computer Science Principles']]);
  assert.ok(c.ecTypes.award.oneTime);
  assert.deepEqual(c.plans, ['RD', 'ED', 'ED2', 'EA', 'EA2', 'REA', 'ROLL']);
});
