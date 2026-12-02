/* Student CSV import/export. Plain JS (browser, Node, Apps Script).
 * Columns:
 *   name, gradYear, gpa_9, gpa_10, gpa_11, gpa_12, gpaCum, sat, act, state, borough, firstGen, income, major,
 *   courses   "10:AP Physics 1; 11:AP Calculus BC"
 *   ecs       "Robotics|founder|national|3; Math Team|leader|state|4; ISEF|finalist|international||award"
 *             name|role|level|years|type — type is activity (default), sport, award, publication, research,
 *             work or volunteer; for awards "role" is the placement, for publications the authorship.
 *   colleges  "Cornell University|ED; Binghamton University|RD"
 */
var CSV_COLUMNS = ['name', 'gradYear', 'gpa_9', 'gpa_10', 'gpa_11', 'gpa_12', 'gpaCum', 'sat', 'act', 'state', 'borough',
  'firstGen', 'income', 'major', 'courses', 'ecs', 'colleges'];

function csvSplitRows(text) {
  var rows = [], row = [], cell = '', q = false;
  for (var i = 0; i < text.length; i++) {
    var ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
}

function gradeKey(gradYear, grade) { var start = gradYear - (13 - grade); return start + '-' + String(start + 1).slice(2); }
function optNum(v) { var s = String(v == null ? '' : v).trim(); if (!s) return null; var n = +s; return isFinite(n) ? n : NaN; }

function parseStudentsCsv(text) {
  var rows = csvSplitRows(String(text || '').replace(/^﻿/, ''));
  var students = [], errors = [];
  if (!rows.length) return { students: students, errors: ['The file is empty.'] };
  var head = rows[0].map(function (h) { return h.trim(); });
  if (head.indexOf('gradYear') < 0) return { students: students, errors: ['Missing header row with a gradYear column.'] };
  rows.slice(1).forEach(function (r, idx) {
    var line = idx + 2, o = {};
    head.forEach(function (h, i) { o[h] = (r[i] || '').trim().replace(/^'(?=[=+\-@\t\r])/, ''); });
    var gy = optNum(o.gradYear);
    if (!gy || isNaN(gy) || gy < 2020 || gy > 2040) { errors.push('Row ' + line + ': gradYear "' + o.gradYear + '" is not a year — row skipped.'); return; }
    var s = { name: o.name || ('Student ' + line), gradYear: gy, gpaByYear: {}, courses: [], ecs: [], collegeNames: [] };
    var bad = [];
    [9, 10, 11, 12].forEach(function (g) {
      var v = optNum(o['gpa_' + g]);
      if (v === null) return;
      if (isNaN(v) || v < 50 || v > 105) bad.push('gpa_' + g); else s.gpaByYear[gradeKey(gy, g)] = v;
    });
    var cum = optNum(o.gpaCum);
    if (cum !== null) { if (isNaN(cum) || cum < 50 || cum > 105) bad.push('gpaCum'); else s.gpaCum = cum; }
    ['sat', 'act', 'income'].forEach(function (k) { var v = optNum(o[k]); if (v === null) return; if (isNaN(v)) bad.push(k); else s[k] = v; });
    if (bad.length) { errors.push('Row ' + line + ': unreadable ' + bad.join(', ') + ' — row skipped.'); return; }
    if (!Object.keys(s.gpaByYear).length && s.gpaCum == null) { errors.push('Row ' + line + ': no GPA — row skipped.'); return; }
    s.state = (o.state || 'NY').toUpperCase(); s.borough = o.borough || '';
    s.firstGen = /^(1|y|yes|true)$/i.test(o.firstGen || ''); s.major = o.major || '';
    (o.courses || '').split(';').forEach(function (t) {
      var m = t.trim().match(/^(\d{1,2})\s*:\s*(.+)$/); if (m) s.courses.push({ grade: +m[1], name: m[2].trim() });
    });
    (o.ecs || '').split(';').forEach(function (t) {
      var p = t.split('|').map(function (x) { return x.trim(); }); if (!p[0]) return;
      var type = (p[4] || 'activity').toLowerCase();
      s.ecs.push({ type: type, name: p[0], role: p[1] || (type === 'award' ? 'participant' : type === 'publication' ? 'co-author' : 'member'),
        level: p[2] || 'school', years: +p[3] || 1 });
    });
    (o.colleges || '').split(';').forEach(function (t) {
      var p = t.split('|').map(function (x) { return x.trim(); }); if (p[0]) s.collegeNames.push({ name: p[0], plan: (p[1] || 'RD').toUpperCase() });
    });
    students.push(s);
  });
  return { students: students, errors: errors };
}

function csvCell(v) {
  var s = String(v == null ? '' : v);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR) for non-numeric text.
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function studentsToCsv(students, nameOf) {
  var lines = [CSV_COLUMNS.join(',')];
  students.forEach(function (s) {
    var g = {}; [9, 10, 11, 12].forEach(function (gr) { var k = gradeKey(s.gradYear, gr); g[gr] = s.gpaByYear && s.gpaByYear[k] != null ? s.gpaByYear[k] : ''; });
    var cols = (s.collegeNames || []).map(function (c) { return c.name + '|' + c.plan; });
    if (nameOf && s.colleges) cols = s.colleges.map(function (u) { return nameOf(u) + '|' + ((s.plans || {})[u] || 'RD'); });
    lines.push([s.name, s.gradYear, g[9], g[10], g[11], g[12], s.gpaCum == null ? '' : s.gpaCum, s.sat || '', s.act || '', s.state || 'NY', s.borough || '',
      s.firstGen ? 'yes' : '', s.income == null ? '' : s.income, s.major || '',
      (s.courses || []).map(function (c) { return c.grade + ':' + c.name; }).join('; '),
      (s.ecs || []).filter(function (e) { return e && String(e.name || '').trim(); })
        .map(function (e) { return [e.name, e.role, e.level, e.years, e.type || 'activity'].join('|'); }).join('; '),
      cols.join('; ')].map(csvCell).join(','));
  });
  return lines.join('\n');
}

if (typeof module !== 'undefined') module.exports = { parseStudentsCsv: parseStudentsCsv, studentsToCsv: studentsToCsv, gradeKey: gradeKey, CSV_COLUMNS: CSV_COLUMNS };
