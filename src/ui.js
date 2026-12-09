/* SITHS College Odds — page logic. Student data stays in this browser (localStorage). */
(function () {
  'use strict';
  var $ = function (s, el) { return (el || document).querySelector(s); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }

  var PARAMS = (typeof FITTED_PARAMS !== 'undefined' && FITTED_PARAMS) || DEFAULT_PARAMS;
  var RAW = typeof COLLEGES !== 'undefined' ? COLLEGES : [];
  var colleges = joinRankings(RAW, typeof NICHE !== 'undefined' ? NICHE : [], typeof USNEWS !== 'undefined' ? USNEWS : null);
  var byU = {}; colleges.forEach(function (c) { byU[c.u] = c; });
  var byName = {}; colleges.forEach(function (c) { byName[c.n.toLowerCase()] = c; });
  // Loose lookup for typed / imported names ("Binghamton University" -> "Binghamton University, State University of New York").
  var byLoose = {};
  colleges.forEach(function (c) { nameVariants(c.n).forEach(function (v) { var k = normName(v); (byLoose[k] = byLoose[k] || []).push(c); }); });
  function findCollege(name) {
    var s = String(name || '').trim(); if (!s) return null;
    if (byName[s.toLowerCase()]) return byName[s.toLowerCase()];
    var vs = nameVariants(s);
    for (var i = 0; i < vs.length; i++) {
      var hits = (byLoose[normName(vs[i])] || []).filter(function (c, j, a) { return a.indexOf(c) === j; });
      if (hits.length === 1) return hits[0];
    }
    return null;
  }
  var BOROUGHS = { 'Staten Island': [40.5795, -74.1502], 'Brooklyn': [40.6782, -73.9442], 'Manhattan': [40.7831, -73.9712], 'Queens': [40.7282, -73.7949], 'Bronx': [40.8448, -73.8648] };
  var INCOME = [['', 'Prefer not to say'], [25000, 'Under $30k'], [40000, '$30k–48k'], [60000, '$48k–75k'], [90000, '$75k–110k'], [150000, 'Over $110k']];
  var PART_LABEL = { base: 'SITHS history at this college', gpa: 'Your GPA vs. past SITHS applicants', test: 'Test score', rigor: 'Course rigor', ec: 'Activities, awards & publications', local: 'Residency', firstGen: 'First-generation', legacy: 'Legacy', plan: 'Early Decision / Early Action' };
  var THIS_YEAR = 2026;
  // Hosted as a claude.ai artifact: no direct API calls or downloads; use the viewer's capabilities instead.
  var HOSTED = !!(window.claude && typeof window.claude.use === 'function');
  // Served by the Google Apps Script web app: the server holds the Claude key and runs the search.
  var GAS = typeof google !== 'undefined' && !!(google.script && google.script.run);
  var hostedSample = null, hostedDownloads = null;
  if (HOSTED) {
    $('#themeBtn').classList.add('hidden'); // the claude.ai viewer sets the theme
    window.claude.use('sample').then(function (x) { hostedSample = x; renderScholBox(); }, function () {});
    window.claude.use('downloads').then(function (x) { hostedDownloads = x; $('#csvOut').classList.toggle('hidden', !x); }, function () {});
    $('#csvOut').classList.add('hidden');
  }

  var state = store('sithsStudents') || [];
  var active = 0, compareMode = false;
  if (!state.length) state.push(demoStudent());

  // A filled-in, fictional example so a first visit shows real output. Colleges that don't resolve are skipped.
  function demoStudent() {
    var s = blankStudent('Demo student (example)'); s.demo = true;
    s.gradYear = 2027; s.sat = 1500; s.state = 'NY'; s.borough = 'Staten Island'; s.income = ''; s.firstGen = false; s.major = 'Engineering';
    s.gpaByYear[gradeKey(2027, 9)] = 95.4; s.gpaByYear[gradeKey(2027, 10)] = 96.1; s.gpaByYear[gradeKey(2027, 11)] = 95.0;
    s.courses = [[9, 'Geometry'], [9, 'Computer Science & Engineering'], [10, 'Russian (regular track)'], [10, 'Algebra II'], [10, 'AP Physics 1'],
      [11, 'AP Precalculus'], [11, 'AP Chemistry'], [11, 'AP English Language & Composition'], [11, 'Science Engineering Research Program (SERP)'],
      [12, 'AP Calculus BC'], [12, 'AP Physics C: E&M'], [12, 'AP US Government & Politics'], [12, 'AP English Literature & Composition']]
      .map(function (x) { var d = courseInfo(x[1]); return d ? { grade: x[0], name: x[1], ap: !!d.ap, adv: !!d.adv } : null; }).filter(Boolean);
    s.ecs = [{ type: 'activity', name: 'Robotics Team', role: 'captain', level: 'state', years: 3 },
      { type: 'award', name: 'NYC Science and Engineering Fair', role: 'finalist', level: 'regional', years: 1 },
      { type: 'research', name: 'SERP project on harbor water quality', role: 'independent researcher', level: 'regional', years: 2 },
      { type: 'volunteer', name: 'Key Club', role: 'member', level: 'school', years: 2 }];
    [['Cornell University', 'ED'], ['Massachusetts Institute of Technology', 'EA'], ['New York University', 'RD'], ['Northeastern University', 'EA'],
      ['Cooper Union for the Advancement of Science and Art', 'RD'], ['Case Western Reserve University', 'RD'],
      ['Rutgers University - New Brunswick', 'RD'], ['Binghamton University', 'EA'], ['Stony Brook University', 'EA'], ['University at Buffalo', 'EA']]
      .forEach(function (x) { var c = findCollege(x[0]); if (c && s.colleges.indexOf(c.u) < 0) { s.colleges.push(c.u); s.plans[c.u] = x[1]; } });
    return s;
  }

  function blankStudent(name) {
    return { id: Math.random().toString(36).slice(2), name: name, gradYear: 2027, gpaByYear: {}, gpaCum: null, sat: null, act: null,
      courses: [], ecs: [], state: 'NY', borough: 'Staten Island', income: '', firstGen: false, major: '', race: '', gender: '', heritage: '',
      legacy: [], colleges: [], plans: {}, filters: { states: '', maxNetCost: '', maxMiles: '', majorArea: '' } };
  }
  function save() { store('sithsStudents', state); }
  function cur() { return state[active]; }
  function withGeo(s) { var b = BOROUGHS[s.borough]; var o = Object.assign({}, s); if (b && (s.state || 'NY') === 'NY') { o.lat = b[0]; o.lon = b[1]; } o.income = s.income === '' ? null : +s.income; return o; }

  /* ---------- header & roster ---------- */
  $('#dataStatus').textContent = RAW.length ? (RAW.length + ' colleges · ' + (typeof FIT_REPORT !== 'undefined' && FIT_REPORT ? 'calibrated on ' + FIT_REPORT.n.toLocaleString() + ' past SITHS applicants who reported test scores' : 'default model weights')) : '';
  if (!RAW.length) { $('#noData').classList.remove('hidden'); }
  var theme = !HOSTED && store('sithsTheme'); if (theme) document.documentElement.setAttribute('data-theme', theme);
  $('#themeBtn').onclick = function () {
    var dark = document.documentElement.getAttribute('data-theme') === 'dark' || (!document.documentElement.getAttribute('data-theme') && matchMedia('(prefers-color-scheme: dark)').matches);
    var t = dark ? 'light' : 'dark'; document.documentElement.setAttribute('data-theme', t); store('sithsTheme', t);
  };

  $('#collegeNames').innerHTML = colleges.map(function (c) { return '<option value="' + esc(c.n) + '">'; }).join('');
  var areas = {}; colleges.forEach(function (c) { (c.p && c.p.majors || []).forEach(function (m) { areas[m] = 1; }); });
  $('#majorAreas').innerHTML = Object.keys(areas).sort().map(function (a) { return '<option value="' + esc(a) + '">'; }).join('');

  function renderTabs() {
    $('#tabs').innerHTML = state.map(function (s, i) {
      return '<button class="tab" role="tab" aria-selected="' + (i === active && !compareMode) + '" data-i="' + i + '">' + esc(s.name || ('Student ' + (i + 1))) + '</button>';
    }).join('');
    $('#tabs').querySelectorAll('.tab').forEach(function (b) { b.onclick = function () { active = +b.dataset.i; setCompare(false); renderAll(); }; });
  }
  $('#addStudent').onclick = function () { state.push(blankStudent('Student ' + (state.length + 1))); active = state.length - 1; save(); setCompare(false); renderAll(); };
  $('#addDemo').onclick = function () { state.push(demoStudent()); active = state.length - 1; save(); setCompare(false); renderAll(); };
  $('#compareBtn').onclick = function () { setCompare(!compareMode); renderAll(); };
  function setCompare(on) { compareMode = on; $('#compareBtn').setAttribute('aria-pressed', on); $('#studentView').classList.toggle('hidden', on); $('#compareView').classList.toggle('hidden', !on); }

  $('#csvImportBtn').onclick = function () { $('#csvIn').click(); };
  function importCsvText(text) {
    var r = parseStudentsCsv(text), unknown = [];
    r.students.forEach(function (s) {
      var st = Object.assign(blankStudent(s.name), s);
      st.colleges = []; st.plans = {};
      (s.collegeNames || []).forEach(function (cn) {
        var c = findCollege(cn.name);
        if (c) { st.colleges.push(c.u); st.plans[c.u] = cn.plan; } else unknown.push(cn.name);
      });
      delete st.collegeNames;
      state.push(st);
    });
    if (r.students.length > 0 && state.length > r.students.length && (isBlank(state[0]) || (state.length - r.students.length === 1 && state[0].demo))) state.shift();
    active = Math.max(0, state.length - r.students.length);
    save(); renderAll();
    return { imported: r.students.length, errors: r.errors, unknownColleges: unknown };
  }
  $('#csvIn').onchange = function (e) {
    var f = e.target.files[0]; if (!f) return;
    f.text().then(function (text) {
      var r = importCsvText(text);
      var msg = 'Imported ' + r.imported + ' student' + (r.imported === 1 ? '' : 's') + '.';
      if (r.errors.length) msg += '\n\n' + r.errors.join('\n');
      if (r.unknownColleges.length) msg += '\n\nColleges not found in the data: ' + r.unknownColleges.join(', ');
      showNotice(msg);
      e.target.value = '';
    });
  };
  function isBlank(s) { return !s.colleges.length && !s.gpaCum && !Object.keys(s.gpaByYear).length; }
  $('#csvOut').onclick = function () {
    var csv = studentsToCsv(state, function (u) { return byU[u] ? byU[u].n : u; });
    if (HOSTED) {
      if (hostedDownloads) hostedDownloads.save({ filename: 'siths_students.csv', data: csv }).catch(function (e) { if (e && e.code !== 'declined') showNotice('Could not save the file: ' + (e.message || e.code)); });
      return;
    }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'siths_students.csv'; a.click(); URL.revokeObjectURL(a.href);
  };
  function showNotice(msg) {
    var n = document.createElement('div'); n.className = 'warnings'; n.setAttribute('role', 'status');
    n.style.cssText = 'position:fixed;right:16px;bottom:16px;max-width:420px;white-space:pre-wrap;z-index:9;box-shadow:0 4px 16px rgba(0,0,0,.18)';
    n.textContent = msg;
    var x = document.createElement('button'); x.textContent = 'Dismiss'; x.style.cssText = 'display:block;margin-top:.5rem';
    x.onclick = function () { n.remove(); }; n.appendChild(x); document.body.appendChild(n);
  }

  /* ---------- form ---------- */
  function yearKey(gy, grade) { return gradeKey(gy, grade); }
  function renderForm() {
    var s = cur(), f = $('#form');
    var yrs = [9, 10, 11, 12].map(function (g) {
      var k = yearKey(s.gradYear, g), v = s.gpaByYear[k];
      return '<label>' + g + 'th (' + k + ')<input type="number" step="0.01" min="50" max="105" data-gpa="' + k + '" value="' + (v == null ? '' : esc(v)) + '"></label>';
    }).join('');
    var gyOpts = [2026, 2027, 2028, 2029, 2030].map(function (y) { return '<option' + (y === s.gradYear ? ' selected' : '') + '>' + y + '</option>'; }).join('');
    var incOpts = INCOME.map(function (o) { return '<option value="' + o[0] + '"' + (String(o[0]) === String(s.income) ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
    var borOpts = Object.keys(BOROUGHS).concat(['Outside NYC']).map(function (b) { return '<option' + (b === s.borough ? ' selected' : '') + '>' + b + '</option>'; }).join('');

    f.innerHTML =
      '<details class="sec" open><summary>Grades &amp; tests</summary>' +
        '<div class="grid"><label>Name (stays on this device)<input data-k="name" value="' + esc(s.name) + '"></label>' +
        '<label>Graduating class<select data-k="gradYear" data-num="1">' + gyOpts + '</select></label></div>' +
        '<p class="muted" style="margin:.6rem 0 0">Unweighted GPA for each year so far (100-point scale). Leave future years blank.</p>' +
        '<div class="grid">' + yrs + '</div>' +
        '<div class="grid"><label>Or cumulative GPA<input type="number" step="0.01" min="50" max="105" data-k="gpaCum" data-num="1" value="' + (s.gpaCum == null ? '' : esc(s.gpaCum)) + '"></label>' +
        '<label>SAT (optional)<input type="number" min="400" max="1600" step="10" data-k="sat" data-num="1" value="' + (s.sat || '') + '"></label>' +
        '<label>ACT (optional)<input type="number" min="1" max="36" data-k="act" data-num="1" value="' + (s.act || '') + '"></label></div>' +
      '</details>' +
      '<details class="sec"><summary>Courses</summary><div id="courseBox"></div></details>' +
      '<details class="sec"><summary>Activities, awards &amp; publications</summary><div id="ecBox"></div>' +
        '<div class="bar"><button type="button" data-add="activity">Add activity</button><button type="button" data-add="award">Add award</button>' +
        '<button type="button" data-add="publication">Add publication</button><button type="button" data-add="research">Add research</button></div>' +
        '<p class="muted">Level is the highest place you competed or had reach. Change the type on any entry for sports, jobs or volunteering.</p></details>' +
      '<details class="sec"><summary>About you</summary><div class="grid">' +
        '<label>Home state<input data-k="state" maxlength="2" value="' + esc(s.state) + '"></label>' +
        '<label>Borough<select data-k="borough">' + borOpts + '</select></label>' +
        '<label>Household income<select data-k="income">' + incOpts + '</select></label>' +
        '<label>Intended major area<input list="majorAreas" data-k="major" value="' + esc(s.major) + '"></label></div>' +
        '<label class="inline" style="margin-top:.6rem"><input type="checkbox" data-k="firstGen"' + (s.firstGen ? ' checked' : '') + '> First in my family to go to college</label>' +
        '<h3>For scholarship matching only</h3><p class="muted" style="margin-top:0">Optional. These never change admission odds — race-conscious admissions ended in 2023.</p><div class="grid">' +
        '<label>Race / ethnicity<input data-k="race" value="' + esc(s.race) + '"></label>' +
        '<label>Gender<input data-k="gender" value="' + esc(s.gender) + '"></label>' +
        '<label>Heritage / languages<input data-k="heritage" value="' + esc(s.heritage) + '"></label></div>' +
      '</details>' +
      '<details class="sec" open><summary>My college list</summary>' +
        '<div class="bar" style="margin:.5rem 0"><input id="colPick" list="collegeNames" placeholder="Search a college" style="flex:1"><button type="button" id="colAdd">Add</button></div>' +
        '<div id="colBox"></div><p class="muted">Tick "Legacy" if a parent or sibling attended. ED / EA only help where you actually apply early.</p>' +
      '</details>';

    f.querySelectorAll('[data-k]').forEach(function (el) {
      el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', function () {
        var k = el.dataset.k, v = el.type === 'checkbox' ? el.checked : el.value;
        if (el.dataset.num) v = v === '' ? null : +v;
        if (k === 'state') v = String(v).toUpperCase();
        if (k === 'gradYear' && v !== s.gradYear) {
          // Re-key per-year GPAs by grade so 9th stays 9th under the new class year.
          var moved = {};
          [9, 10, 11, 12].forEach(function (g) { var old = yearKey(s.gradYear, g); if (s.gpaByYear[old] != null) moved[yearKey(v, g)] = s.gpaByYear[old]; });
          s.gpaByYear = moved;
        }
        s[k] = v; save();
        if (k === 'gradYear') { renderForm(); }
        if (k === 'name') renderTabs();
        renderResults();
      });
    });
    f.querySelectorAll('[data-gpa]').forEach(function (el) {
      el.addEventListener('input', function () { if (el.value === '') delete s.gpaByYear[el.dataset.gpa]; else s.gpaByYear[el.dataset.gpa] = +el.value; save(); renderResults(); });
    });
    f.querySelectorAll('[data-add]').forEach(function (b) {
      b.onclick = function () {
        var t = b.dataset.add;
        s.ecs.push({ type: t, name: '', role: EC_TYPES[t].roles[0], level: 'school', years: 1 });
        save(); renderEcs();
        var cards = $('#ecBox').querySelectorAll('.ec-card'); var last = cards[cards.length - 1];
        if (last) $('[data-f=name]', last).focus();
      };
    });
    $('#colAdd').onclick = addCollege;
    $('#colPick').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addCollege(); } });
    renderCourses(); renderEcs(); renderCols();
  }

  function renderCourses() {
    var s = cur(), box = $('#courseBox');
    var issues = scheduleIssues(s.courses);
    var issueHtml = issues.length ? '<div class="warnings" role="status">' + issues.map(esc).join('<br>') + '</div>' : '';
    box.innerHTML = issueHtml + '<p class="muted" style="margin:.2rem 0 0">Required courses are filled in for you. Pick one where asked, then tick electives.</p>' +
      [9, 10, 11, 12].map(function (g) {
        var R = requiredFor(g), always = R.always || [], picks = R.pick || [];
        var have = s.courses.filter(function (c) { return c.grade === g; }).map(function (c) { return c.name; });
        var taking = have.concat(always.filter(function (n) { return have.indexOf(n) < 0; }));
        var aps = taking.filter(function (n) { var d = courseInfo(n); return d && d.ap; }).length;
        var cap = apCapFor(g, s.courses);
        var inPick = {}; picks.forEach(function (p) { p.options.forEach(function (o) { inPick[o] = 1; }); });
        var req = always.length ? '<div class="req" aria-label="Required in ' + g + 'th grade">' + always.map(function (n) { return '<span>' + esc(n) + '</span>'; }).join('') + '</div>' : '';
        var pickHtml = picks.map(function (p) {
          var multi = (p.max || 1) > 1;
          return '<fieldset class="pick"><legend>' + esc(p.label) + (multi ? '' : ' (pick one)') + '</legend>' + p.options.map(function (o) {
            return '<label class="inline"><input type="' + (multi ? 'checkbox' : 'radio') + '" name="pk-' + g + '-' + p.key + '" data-g="' + g + '" data-c="' + esc(o) + '" data-pick="' + p.key + '"' +
              (have.indexOf(o) >= 0 ? ' checked' : '') + '> ' + esc(o) + '</label>';
          }).join('') + '</fieldset>';
        }).join('');
        var list = SITHS_COURSES.filter(function (c) { return c.grades.indexOf(g) >= 0 && always.indexOf(c.name) < 0 && !inPick[c.name]; }).map(function (c) {
          return '<label class="inline"><input type="checkbox" data-g="' + g + '" data-c="' + esc(c.name) + '"' + (have.indexOf(c.name) >= 0 ? ' checked' : '') + '> ' + esc(c.name) + '</label>';
        }).join('');
        return '<div class="grade"><h4><span>' + g + 'th grade</span><span class="cap' + (aps > cap ? ' over' : '') + '">APs ' + aps + ' of ' + cap + ' allowed</span></h4>' +
          req + pickHtml + '<div class="courses-h">' + (g >= 11 ? 'Electives (anything else you take)' : 'Electives') + '</div><div class="courses">' + list + '</div>' +
          (have.length ? '<button type="button" class="ghost" data-clear="' + g + '">Clear ' + g + 'th grade</button>' : '') + '</div>';
      }).join('');
    box.querySelectorAll('input[data-c]').forEach(function (el) {
      el.onchange = function () {
        var g = +el.dataset.g, name = el.dataset.c, d = courseInfo(name);
        var drop = [name];
        if (el.type === 'radio') { var p = requiredFor(g).pick.filter(function (x) { return x.key === el.dataset.pick; })[0]; drop = p.options; }
        s.courses = s.courses.filter(function (c) { return !(c.grade === g && drop.indexOf(c.name) >= 0); });
        if (el.checked) s.courses.push({ grade: g, name: name, ap: !!d.ap, adv: !!d.adv });
        save(); renderCourses(); renderResults();
      };
    });
    box.querySelectorAll('[data-clear]').forEach(function (b) {
      b.onclick = function () { var g = +b.dataset.clear; s.courses = s.courses.filter(function (c) { return c.grade !== g; }); save(); renderCourses(); renderResults(); };
    });
  }

  var EC_UI = {
    activity: { name: 'Activity or club', ph: 'e.g. Robotics Team', role: 'Role', level: 'Highest level' },
    sport: { name: 'Sport', ph: 'e.g. Varsity Track (PSAL)', role: 'Role', level: 'Highest level' },
    award: { name: 'Award or honor', ph: 'e.g. Regeneron STS Scholar', role: 'Placement', level: 'Level' },
    publication: { name: 'Title or outlet', ph: 'e.g. Paper in J. of Emerging Investigators', role: 'Authorship', level: 'Where it appeared' },
    research: { name: 'Lab or project', ph: 'e.g. SERP project at CSI lab', role: 'Role', level: 'Highest level reached' },
    work: { name: 'Job or internship', ph: 'e.g. Summer intern, Staten Island Hospital', role: 'Role', level: 'Scope' },
    volunteer: { name: 'Organization', ph: 'e.g. Key Club food drive', role: 'Role', level: 'Scope' },
  };
  var LEVEL_LABEL = { school: 'School', regional: 'Regional', state: 'State', national: 'National', international: 'International' };
  var PUB_LEVEL_LABEL = { school: 'School publication', regional: 'Local / regional outlet', state: 'State-level outlet', national: 'National outlet or peer-reviewed journal', international: 'International journal or conference' };
  function cap1(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function renderEcs() {
    var s = cur(), box = $('#ecBox');
    var opts = function (pairs, v) { return pairs.map(function (p) { return '<option value="' + esc(p[0]) + '"' + (p[0] === v ? ' selected' : '') + '>' + esc(p[1]) + '</option>'; }).join(''); };
    box.innerHTML = s.ecs.length ? s.ecs.map(function (e, i) {
      var type = EC_TYPES[e.type] ? e.type : 'activity', T = EC_TYPES[type], U = EC_UI[type];
      var levels = type === 'publication' ? PUB_LEVEL_LABEL : LEVEL_LABEL;
      return '<div class="ec-card" data-i="' + i + '">' +
        '<div class="ec-top"><select data-f="type" aria-label="Type">' + opts(Object.keys(EC_TYPES).map(function (k) { return [k, EC_TYPES[k].label]; }), type) + '</select>' +
        '<button type="button" class="ghost" data-del="' + i + '" aria-label="Remove ' + esc(e.name || T.label) + '">Remove</button></div>' +
        '<label>' + U.name + '<input data-f="name" placeholder="' + esc(U.ph) + '" value="' + esc(e.name) + '"></label>' +
        '<div class="ec-fields">' +
          '<label>' + U.role + '<select data-f="role">' + opts(T.roles.map(function (r) { return [r, cap1(r)]; }), e.role) + '</select></label>' +
          '<label>' + U.level + '<select data-f="level">' + opts(Object.keys(levels).map(function (k) { return [k, levels[k]]; }), e.level) + '</select></label>' +
          (T.oneTime ? '' : '<label>Years<input data-f="years" type="number" min="1" max="4" value="' + esc(e.years || 1) + '"></label>') +
        '</div></div>';
    }).join('') : '<p class="muted">Nothing added yet.</p>';
    box.querySelectorAll('.ec-card').forEach(function (card) {
      var e = s.ecs[+card.dataset.i];
      card.querySelectorAll('[data-f]').forEach(function (el) {
        el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', function () {
          var f = el.dataset.f;
          e[f] = f === 'years' ? +el.value : el.value;
          if (f === 'type') { var roles = EC_TYPES[e.type].roles; if (roles.indexOf(e.role) < 0) e.role = roles[0]; save(); renderEcs(); }
          else save();
          renderResults();
        });
      });
    });
    box.querySelectorAll('[data-del]').forEach(function (b) { b.onclick = function () { s.ecs.splice(+b.dataset.del, 1); save(); renderEcs(); renderResults(); }; });
  }

  function addCollege(name) {
    var s = cur(), v = typeof name === 'string' ? name : $('#colPick').value.trim(), c = findCollege(v);
    if (!c) { if (typeof name !== 'string') showNotice('"' + v + '" is not in the SITHS Naviance data. Pick a name from the list.'); return; }
    if (s.colleges.indexOf(c.u) < 0) s.colleges.push(c.u);
    if (typeof name !== 'string') $('#colPick').value = '';
    save(); renderCols(); renderResults();
  }
  function renderCols() {
    var s = cur(), box = $('#colBox');
    box.innerHTML = s.colleges.length ? s.colleges.map(function (u) {
      var c = byU[u]; if (!c) return '';
      var plan = s.plans[u] || 'RD';
      return '<div class="col-row" data-u="' + esc(u) + '"><span>' + esc(c.n) + ' <label class="inline" style="display:inline-flex;font-size:.82rem"><input type="checkbox" data-leg' + (s.legacy.indexOf(u) >= 0 ? ' checked' : '') + '> Legacy</label></span>' +
        '<select aria-label="Application plan">' + ['RD', 'EA', 'REA', 'ED', 'ED2'].map(function (p) { return '<option' + (p === plan ? ' selected' : '') + '>' + p + '</option>'; }).join('') + '</select>' +
        '<button type="button" class="ghost" aria-label="Remove college">Remove</button></div>';
    }).join('') : '<p class="muted">Add colleges to see your odds, or use the suggestions on the right.</p>';
    box.querySelectorAll('.col-row').forEach(function (row) {
      var u = row.dataset.u;
      $('select', row).onchange = function (e) { s.plans[u] = e.target.value; save(); renderResults(); };
      $('[data-leg]', row).onchange = function (e) { s.legacy = s.legacy.filter(function (x) { return x !== u; }); if (e.target.checked) s.legacy.push(u); save(); renderResults(); };
      $('button', row).onclick = function () { s.colleges = s.colleges.filter(function (x) { return x !== u; }); delete s.plans[u]; save(); renderCols(); renderResults(); };
    });
  }

  /* ---------- results ---------- */
  function pp(r, key) {
    var z = 0; for (var k in r.parts) z += r.parts[k];
    var without = 1 / (1 + Math.exp(-(z - r.parts[key])));
    return r.p - Math.min(0.97, Math.max(0.01, without));
  }
  function collegeMeta(c, r) {
    var st = r.stats, bits = [];
    bits.push([c.p.city, c.p.st].filter(Boolean).join(', '));
    if (st.nationalRate !== null) bits.push(Math.round(st.nationalRate * 100) + '% admit overall');
    if (st.unreliable) bits.push('SITHS counts inconsistent');
    else if (st.nApplied) bits.push('SITHS ' + st.nAccepted + ' of ' + st.nApplied + ' admitted');
    if (c.niche) bits.push('Niche ' + c.niche.grade.replace(' minus', '−'));
    if (c.usnews) bits.push('US News #' + c.usnews.rank + (c.usnews.list === 'liberalArts' ? ' LAC' : ''));
    if (r.miles != null) bits.push(Math.round(r.miles) + ' mi');
    return bits.filter(Boolean).join(' · ');
  }
  function oddsRow(c, r, s) {
    var tick = r.stats.sithsRate !== null ? '<span class="tick" style="left:calc(' + (r.stats.sithsRate * 100).toFixed(1) + '% - 1px)" title="SITHS historical admit rate"></span>' : '';
    var why = Object.keys(PART_LABEL).filter(function (k) { return k !== 'base' && Math.abs(r.parts[k]) > 1e-6; }).map(function (k) {
      var d = pp(r, k) * 100; return '<tr><td>' + PART_LABEL[k] + '</td><td class="d">' + (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(0) + ' pts</td></tr>';
    }).join('');
    var base = r.stats.unreliable ? 'Naviance shows more SITHS admits than applications here (common for CUNY, which uses one application for several campuses), so this starts from the college\'s overall admit rate' + (r.stats.nationalRate !== null ? ' of ' + Math.round(r.stats.nationalRate * 100) + '%' : '') + ' and is less certain than other rows.'
      : r.stats.nApplied ? 'Starting point: ' + Math.round(1 / (1 + Math.exp(-r.parts.base)) * 100) + '% (' + (r.stats.nationalRate !== null ? 'SITHS history blended with the national rate' : 'SITHS history; Naviance has no national rate for this program') + ', adjusted for outcomes Naviance never recorded).' : 'No SITHS history — starting from the national rate.';
    var plan = (s.plans || {})[c.u];
    return '<li><div class="row"><div><div class="name">' + esc(c.n) + '<span class="chip ' + r.bucket + '">' + r.bucket + '</span>' + (plan && plan !== 'RD' ? ' <span class="plan">' + esc(plan) + '</span>' : '') + '</div>' +
      '<div class="meta">' + collegeMeta(c, r).split(' · ').map(function (b) { return '<span>' + esc(b) + '</span>'; }).join('') + '</div></div>' +
      '<div class="meter" role="img" aria-label="' + Math.round(r.p * 100) + ' percent estimated chance"><span class="fill ' + r.bucket + '" style="width:' + (r.p * 100).toFixed(1) + '%"></span>' + tick + '</div>' +
      '<div class="pct">' + Math.round(r.p * 100) + '<span class="pc">%</span></div></div>' +
      '<details class="why"><summary>Why this number</summary><p style="margin:.3rem 0">' + base + '</p>' + (why ? '<table>' + why + '</table>' : '') + '</details></li>';
  }

  function renderResults() {
    var s = cur(), box = $('#results'), stu = withGeo(s), norm = normalizeStudent(stu);
    var rows = s.colleges.map(function (u) { var c = byU[u]; return c ? { c: c, r: predict(stu, c, PARAMS, norm) } : null; }).filter(Boolean)
      .sort(function (a, b) { return a.r.p - b.r.p; });
    var counts = { reach: 0, target: 0, safety: 0 }; rows.forEach(function (x) { counts[x.r.bucket]++; });
    var warn = norm.warnings.length ? '<div class="warnings" role="status">' + norm.warnings.map(esc).join('<br>') + '</div>' : '';
    var gpaLine = norm.gpaHist !== null ? 'GPA on the pre-2025 scale used by past applicants: <strong>' + norm.gpaHist.toFixed(2) + '</strong>. ' + (norm.rigor === null ? 'Add courses to count rigor.' : 'Rigor ' + Math.round(norm.rigor * 100) + '/100 (' + norm.aps + ' of ' + norm.apCaps + ' possible APs, ' + norm.adv + ' advanced/college courses).') : '';
    box.innerHTML = '<h2 class="who">' + esc(s.name || 'Student') + '</h2>' + warn + '<p class="muted" style="margin-top:0">' + gpaLine + '</p>' +
      (rows.length ? '<div class="summary">' + ['reach', 'target', 'safety'].map(function (b) { return '<div class="cnt ' + b + '"><span class="sw" aria-hidden="true"></span><div class="k ' + b + '">' + counts[b] + '</div><div class="l">' + { reach: 'Reaches', target: 'Targets', safety: 'Safeties' }[b] + '</div></div>'; }).join('') + '</div>' +
        '<h3>Chance of at least one admit</h3>' + tierHtml(tierChances(rows.map(function (x) { return { c: x.c, p: x.r.p }; }))) +
        '<p class="legend">' + esc(TIER_NOTE) + '</p>' +
        '<p class="legend">Bar = estimated chance. The tick is the share of past SITHS applicants Naviance shows as admitted — it runs low because unreported outcomes count as rejections there, so bars usually sit to its right.</p>' +
        '<ul class="odds">' + rows.map(function (x) { return oddsRow(x.c, x.r, s); }).join('') + '</ul>'
        : '<p class="empty">Add GPA and a few colleges on the left to see estimates.</p>');
    renderGuidance(stu, rows);
    renderSuggest();
    renderScholBox();
  }

  /* ---------- guidance & targets (src/guidance.js) ---------- */
  function renderGuidance(stu, rows) {
    var box = $('#guidanceBox'); if (!box || typeof collegeGuidance !== 'function') return;
    var items = collegeGuidance(stu, rows, PARAMS);
    var t = improvementTargets(stu, rows, PARAMS);
    var icon = { warn: '!', info: 'i', good: '✓' };
    var html = '<h2>College guidance</h2><ul class="guide">' + items.map(function (g) {
      return '<li class="g-' + esc(g.level) + '"><span class="gi" aria-hidden="true">' + (icon[g.level] || 'i') + '</span><span>' + esc(g.text) + '</span></li>';
    }).join('') + '</ul>';
    if (t.senior) {
      html += '<p class="muted">Senior year: your grades through 11th are what colleges weigh most now. Focus on finishing applications well and keeping senior grades steady.</p>';
    } else if (t.grade >= 9) {
      var gr = function (a) { return a.map(function (g) { return g + 'th'; }).join(' and '); };
      html += '<h3>Targets to improve before you apply</h3>';
      if (t.gpa.length) html += '<table class="targets"><thead><tr><th scope="col">College</th><th scope="col">Now</th><th scope="col">Average needed (' + esc(gr(t.gpa[0].grades)) + ')</th></tr></thead><tbody>' +
        t.gpa.map(function (x) { return '<tr><th scope="row">' + esc(x.college) + '</th><td>' + Math.round(x.now * 100) + '%</td><td>' + (x.average === null ? 'Not enough from grades alone' : esc(x.average.toFixed(1)) + ' to make it ' + esc(x.label) + ' (' + Math.round(x.goal * 100) + '%)') + '</td></tr>'; }).join('') + '</tbody></table>';
      if (t.sat.length) html += '<p><strong>SAT:</strong> ' + t.sat.map(function (x) { return esc(x.college) + ' ' + x.sat; }).join('; ') + (t.sat.length === 1 ? ' would move it' : ' would move each') + ' up a bucket (other things equal).</p>';
      if (t.rigor.length) html += '<p><strong>Course rigor:</strong> ' + t.rigor.map(function (r) { return r.open + ' more AP' + (r.open === 1 ? '' : 's') + ' allowed in ' + r.grade + 'th (cap ' + r.cap + ')'; }).join('; ') + '.</p>';
      if (t.activities.length) html += '<ul class="guide">' + t.activities.map(function (a) { return '<li class="g-info"><span class="gi" aria-hidden="true">i</span><span>' + esc(a) + '</span></li>'; }).join('') + '</ul>';
      html += '<p class="legend">Averages are on the current grading scale for the grades you have left before applying, holding everything else the same. Estimates, not promises.</p>';
    }
    box.innerHTML = html;
  }

  function renderSuggest() {
    var s = cur(), box = $('#suggestBox'), f = s.filters;
    var states = f.states ? f.states.split(/[\s,]+/).filter(Boolean).map(function (x) { return x.toUpperCase(); }) : [];
    var sug = suggest(withGeo(s), colleges.filter(function (c) { return collegeStats(c).nApplied >= 3 && s.colleges.indexOf(c.u) < 0; }), PARAMS,
      { states: states, maxNetCost: f.maxNetCost === '' ? null : +f.maxNetCost, maxMiles: f.maxMiles === '' ? null : +f.maxMiles, majorArea: f.majorArea || null, limit: 8 });
    var col = function (b, title) {
      return '<div class="sugcol"><h3 class="tier-h ' + b + '"><span class="sw" aria-hidden="true"></span>' + title + '</h3>' + (sug[b].length ? '<ul class="sug">' + sug[b].map(function (x) {
        return '<li><span><strong>' + esc(x.c.n) + '</strong><span class="muted sub">' + Math.round(x.r.p * 100) + '% · ' + esc([x.c.p.city, x.c.p.st].filter(Boolean).join(', ')) +
          (x.cost ? ' · ~$' + Math.round(x.cost / 1000) + 'k/yr' : '') + '</span></span><button type="button" class="add" data-n="' + esc(x.c.n) + '">Add</button></li>';
      }).join('') + '</ul>' : '<p class="empty">Nothing matches these filters.</p>') + '</div>';
    };
    box.innerHTML = '<h2>Suggested colleges</h2><div class="filters">' +
      '<label>States<input data-flt="states" placeholder="NY, NJ, PA" value="' + esc(f.states) + '" style="width:9rem"></label>' +
      '<label>Max net cost / yr<input data-flt="maxNetCost" type="number" step="1000" placeholder="any" value="' + esc(f.maxNetCost) + '"></label>' +
      '<label>Max miles from home<input data-flt="maxMiles" type="number" step="50" placeholder="any" value="' + esc(f.maxMiles) + '"></label>' +
      '<label>Major area<input data-flt="majorArea" list="majorAreas" placeholder="any" value="' + esc(f.majorArea) + '"></label></div>' +
      '<p class="muted" style="margin-top:0">From colleges at least 3 SITHS students applied to. Net cost uses your income band when you set one.</p>' +
      '<div class="cols3">' + col('reach', 'Reaches') + col('target', 'Targets') + col('safety', 'Safeties') + '</div>';
    box.querySelectorAll('[data-flt]').forEach(function (el) {
      el.addEventListener('change', function () { f[el.dataset.flt] = el.value; save(); renderSuggest(); });
    });
    box.querySelectorAll('button[data-n]').forEach(function (b) { b.onclick = function () { addCollege(b.dataset.n); }; });
  }

  /* ---------- scholarships ---------- */
  var scholCache = {};
  function renderScholBox() {
    var s = cur(), box = $('#scholBox');
    var key = store('sithsClaudeKey') || '';
    var merit = [];
    s.colleges.forEach(function (u) { var c = byU[u]; ((c && c.p && c.p.schol) || []).forEach(function (x) { merit.push({ c: c, x: x }); }); });
    var meritHtml = merit.length ? '<h3>Merit scholarships at your colleges (from Naviance)</h3><ul class="schol">' + merit.map(function (m) {
      var x = m.x, amt = x[1] || x[2] ? '$' + (x[1] ? Math.round(x[1]).toLocaleString() : '') + (x[2] && x[2] !== x[1] ? '–$' + Math.round(x[2]).toLocaleString() : '') : '';
      return '<li><strong>' + esc(x[0]) + '</strong> · ' + esc(m.c.n) + (amt ? ' <span class="amt">' + esc(amt) + '</span>' : '') + (x[3] ? ' <span class="muted">GPA ' + esc(x[3]) + '+</span>' : '') + '</li>';
    }).join('') + '</ul>' : '';
    var found = scholCache[s.id] || (s.scholarships && s.scholarships.items ? s.scholarships : null);
    var foundHtml = found ? (found.error ? '<div class="warnings">' + esc(found.error) + '</div>' : found.loading ? '<p class="muted" role="status">Searching the web for scholarships… this can take a minute.</p>' :
      (found.summary ? '<details class="schol-notes"><summary>Notes from the search</summary><p class="muted" style="white-space:pre-line">' + esc(found.summary) + '</p></details>' : '') +
      (found.items.length ? '<ul class="schol">' + found.items.map(function (x) {
        var safeUrl = /^https?:\/\//i.test(x.url || '') ? x.url : '';
        return '<li><strong>' + (safeUrl ? '<a href="' + esc(safeUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(x.name) + '</a>' : esc(x.name)) + '</strong>' +
          (x.amount ? ' <span class="amt">' + esc(x.amount) + '</span>' : '') + '<br><span class="muted">' + esc([x.sponsor, x.deadline ? 'Deadline: ' + x.deadline : ''].filter(Boolean).join(' · ')) + '</span>' +
          (x.why ? '<br>' + esc(x.why) : '') + (x.eligibility ? '<br><span class="muted">' + esc(x.eligibility) + '</span>' : '') + '</li>';
      }).join('') + '</ul>' : '<p class="empty">' + esc(found.note || 'No results.') + '</p>')) : '';
    var names = s.colleges.map(function (u) { return byU[u] && byU[u].n; }).filter(Boolean);
    var run = function (promise) {
      var id = s.id; scholCache[id] = { loading: true }; renderScholBox();
      promise.then(function (r) { scholCache[id] = r; }, function (e) { scholCache[id] = { error: sampleError(e) }; })
        .then(function () { if (cur().id === id) renderScholBox(); });
    };
    if (GAS) {
      box.innerHTML = '<h2>Scholarships</h2><p class="muted" style="margin-top:0">Searches the web with Claude using this student\'s profile (no name is sent). Takes about a minute and a half.</p>' +
        '<div class="bar"><button type="button" class="primary" id="findSchol">Find scholarships</button></div>' + foundHtml + meritHtml;
      $('#findSchol').onclick = function () {
        run(new Promise(function (resolve, reject) {
          google.script.run.withSuccessHandler(resolve).withFailureHandler(function (e) { reject(new Error(e && e.message ? e.message : String(e))); })
            .findScholarshipsForStudent(JSON.parse(JSON.stringify(withGeo(s))), names);
        }));
      };
      return;
    }
    if (HOSTED) {
      // On claude.ai the page can't reach the API directly; Claude answers on the viewer's own account instead.
      box.innerHTML = '<h2>Scholarships</h2>' + (hostedSample ?
        '<p class="muted" style="margin-top:0">Asks Claude, on your Claude account, using this student\'s profile (no name is sent). It can\'t browse from here, so it lists long-running scholarships; check each official page for this year\'s dates.</p>' +
        '<div class="bar"><button type="button" class="primary" id="findSchol">Ask Claude for scholarships</button></div>' :
        '<p class="muted" style="margin-top:0">Scholarship search isn\'t available in this view.</p>') + foundHtml + meritHtml;
      if (hostedSample) $('#findSchol').onclick = function () { run(findScholarshipsSample(hostedSample, withGeo(s), names)); };
      return;
    }
    box.innerHTML = '<h2>Scholarships</h2>' +
      '<p class="muted" style="margin-top:0">Searches the web with Claude using this student\'s profile (no name is sent). Takes about a minute and a half.</p>' +
      '<div class="bar"><button type="button" class="primary" id="findSchol">Find scholarships</button></div>' +
      '<details class="ownkey"><summary>Use my own Claude API key instead</summary><div class="bar"><input id="apiKey" type="password" placeholder="Claude API key (optional)" value="' + esc(key) + '" style="flex:1;min-width:12rem" aria-label="Your own Claude API key"></div>' +
      '<p class="muted">Only needed if the shared daily limit is used up. It stays in this browser.</p></details>' + foundHtml + meritHtml;
    $('#apiKey').onchange = function (e) { store('sithsClaudeKey', e.target.value.trim()); };
    $('#findSchol').onclick = function () {
      var k = $('#apiKey').value.trim(); store('sithsClaudeKey', k);
      run(k ? findScholarships(k, withGeo(s), names) : findScholarshipsViaServer(JSON.parse(JSON.stringify(withGeo(s))), names));
    };
  }
  function sampleError(e) {
    var c = e && e.code;
    if (c === 'not_granted') return 'Claude wasn\'t allowed for this page. Allow it from the artifact\'s permissions to search.';
    if (c === 'rate_limited') return 'Too many requests right now. Wait a minute and try again.';
    if (c === 'cancelled') return 'Search stopped.';
    return (e && e.message) || String(e);
  }

  /* ---------- compare ---------- */
  function pctAtLeast(p) { return p >= 0.995 ? 'over 99%' : p < 0.005 ? 'under 1%' : Math.round(p * 100) + '%'; }
  function tierHtml(t) {
    return '<div class="tiers" aria-label="Chance of at least one admit">' + t.map(function (x) {
      return '<div><div class="tk">' + (x.p === null ? '—' : pctAtLeast(x.p)) + '</div><div class="l">' + esc(x.label) +
        '<br>' + (x.n ? x.n + ' on list' : 'none on list') + '</div></div>';
    }).join('') + '</div>';
  }
  var TIER_NOTE = 'Chance of at least one admit among the colleges on the list in each group (U.S. News national ranks), treating each decision as independent. Real decisions are linked, so these run high.';

  function renderCompare() {
    var all = [];
    state.forEach(function (s) { s.colleges.forEach(function (u) { if (all.indexOf(u) < 0 && byU[u]) all.push(u); }); });
    all.sort(function (a, b) { return byU[a].n.localeCompare(byU[b].n); });
    var preds = state.map(function (s) { var stu = withGeo(s), n = normalizeStudent(stu); return function (u) { return predict(stu, byU[u], PARAMS, n); }; });
    var tiers = state.map(function (s, i) { return tierChances(s.colleges.filter(function (u) { return byU[u]; }).map(function (u) { return { c: byU[u], p: preds[i](u).p }; })); });
    $('#compare').innerHTML = '<h2>Compare students</h2>' + (all.length ?
      '<p class="muted">Every college on any student\'s list, with each student\'s estimate. Faded = not on that student\'s list (shown for comparison; uses RD).</p>' +
      '<div class="scroll"><table class="matrix"><thead><tr><th class="cn">College</th>' +
      state.map(function (s) { return '<th>' + esc(s.name) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      all.map(function (u) {
        return '<tr><th scope="row" class="cn">' + esc(byU[u].n) + '</th>' + state.map(function (s, i) {
          var r = preds[i](u), on = s.colleges.indexOf(u) >= 0;
          return '<td class="p' + (on ? '' : ' off') + '"' + (on ? '' : ' title="Not on ' + esc(s.name) + '\'s list"') + '>' + Math.round(r.p * 100) + '%<span class="chip ' + r.bucket + '">' + r.bucket + '</span></td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody><tbody class="tier-rows"><tr><th colspan="' + (state.length + 1) + '">Chance of at least one admit, from each student\'s own list</th></tr>' +
      TIERS.map(function (t, k) {
        return '<tr><th scope="row" class="cn">' + esc(t.label) + '</th>' + tiers.map(function (ts) { var x = ts[k];
          return '<td class="p">' + (x.p === null ? '<span class="muted">none on list</span>' : pctAtLeast(x.p) + ' <span class="muted">of ' + x.n + '</span>') + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div><p class="legend">' + esc(TIER_NOTE) + '</p>'
      : '<p class="empty">No colleges on any list yet. Add colleges to a student, or use the suggestions.</p>') +
      '<div class="bar" style="margin-top:1rem"><button type="button" id="delStudent">Remove ' + esc(cur().name) + '</button></div>';
    $('#delStudent').onclick = function () {
      if (state.length === 1) { state[0] = blankStudent('Student 1'); } else { state.splice(active, 1); active = 0; }
      save(); renderAll();
    };
  }

  function renderAll() {
    renderTabs();
    if (compareMode) { renderCompare(); return; }
    renderForm(); renderResults();
  }
  renderAll();

  /* ---------- automation API (used by the MCP bridge, also callable from devtools as window.SITHS) ----------
   * Every method takes one plain object and returns plain JSON, or throws an Error with a readable message.
   * Students are addressed by name (case-insensitive) or 1-based tab number; omitted = the student on screen. */
  function fail(msg) { throw new Error(msg); }
  function pickStudent(ref) {
    if (ref === undefined || ref === null || ref === '') return cur();
    if (typeof ref === 'number' || /^\d+$/.test(String(ref))) { var i = +ref - 1; if (state[i]) return state[i]; fail('No student number ' + ref + '. There are ' + state.length + '.'); }
    var lc = String(ref).trim().toLowerCase();
    var hit = state.filter(function (x) { return String(x.name || '').toLowerCase() === lc; });
    if (hit.length === 1) return hit[0];
    if (hit.length > 1) fail('More than one student is named "' + ref + '"; use the tab number instead.');
    fail('No student named "' + ref + '". Students: ' + state.map(function (x, j) { return (j + 1) + '. ' + x.name; }).join(', '));
  }
  function focusStudent(s) { var i = state.indexOf(s); if (i >= 0) { active = i; setCompare(false); } }
  function gpaByGrade(s) { var o = {}; [9, 10, 11, 12].forEach(function (g) { var v = s.gpaByYear[yearKey(s.gradYear, g)]; if (v != null) o[g] = v; }); return o; }
  function incomeBand(v) {
    if (v === null || v === '' || v === undefined) return '';
    v = +v; if (!isFinite(v)) fail('income must be a number of dollars per year.');
    return v < 30000 ? 25000 : v < 48000 ? 40000 : v < 75000 ? 60000 : v < 110000 ? 90000 : 150000;
  }
  var NUM_FIELDS = { gpaCum: [50, 105], sat: [400, 1600], act: [1, 36] };
  function applyProfile(s, f) {
    f = f || {};
    if (f.name !== undefined) s.name = String(f.name).slice(0, 60) || s.name;
    if (f.gradYear !== undefined) {
      var gy = +f.gradYear; if (!(gy >= 2026 && gy <= 2030)) fail('gradYear must be 2026-2030.');
      var moved = {}; [9, 10, 11, 12].forEach(function (g) { var old = yearKey(s.gradYear, g); if (s.gpaByYear[old] != null) moved[yearKey(gy, g)] = s.gpaByYear[old]; });
      s.gpaByYear = moved; s.gradYear = gy;
    }
    Object.keys(NUM_FIELDS).forEach(function (k) {
      if (f[k] === undefined) return;
      if (f[k] === null || f[k] === '') { s[k] = null; return; }
      var v = +f[k], r = NUM_FIELDS[k]; if (!(v >= r[0] && v <= r[1])) fail(k + ' must be between ' + r[0] + ' and ' + r[1] + '.'); s[k] = v;
    });
    if (f.gpaByGrade) Object.keys(f.gpaByGrade).forEach(function (g) {
      if ([9, 10, 11, 12].indexOf(+g) < 0) fail('gpaByGrade keys are grades 9-12.');
      var k = yearKey(s.gradYear, +g), v = f.gpaByGrade[g];
      if (v === null || v === '') delete s.gpaByYear[k];
      else { v = +v; if (!(v >= 50 && v <= 105)) fail('GPA must be on the 100-point scale.'); s.gpaByYear[k] = v; }
    });
    if (f.state !== undefined) { var st = String(f.state || 'NY').toUpperCase(); if (!/^[A-Z]{2}$/.test(st)) fail('state is a 2-letter code.'); s.state = st; }
    if (f.borough !== undefined) { var bs = Object.keys(BOROUGHS).concat(['Outside NYC']); if (bs.indexOf(f.borough) < 0) fail('borough must be one of: ' + bs.join(', ')); s.borough = f.borough; }
    if (f.income !== undefined) s.income = incomeBand(f.income);
    if (f.firstGen !== undefined) s.firstGen = !!f.firstGen;
    ['major', 'race', 'gender', 'heritage'].forEach(function (k) { if (f[k] !== undefined) s[k] = String(f[k] || '').slice(0, 120); });
    if (f.filters) ['states', 'maxNetCost', 'maxMiles', 'majorArea'].forEach(function (k) { if (f.filters[k] !== undefined) s.filters[k] = f.filters[k] == null ? '' : String(f.filters[k]); });
  }
  function catalogMatch(name, grade) {
    var n = String(name || '').trim(), lc = n.toLowerCase();
    var exact = SITHS_COURSES.filter(function (c) { return c.name.toLowerCase() === lc; });
    if (exact.length) return exact[0];
    var pool = SITHS_COURSES.filter(function (c) { return grade == null || c.grades.indexOf(grade) >= 0; });
    var sub = pool.filter(function (c) { return c.name.toLowerCase().indexOf(lc) >= 0; });
    if (sub.length === 1) return sub[0];
    fail('Course "' + n + '" ' + (sub.length ? 'matches several: ' + sub.map(function (c) { return c.name; }).join('; ') : 'is not in the SITHS course guide' + (grade ? ' for grade ' + grade : '')) + '. Use get_course_catalog for exact names.');
  }
  function scheduleView(s) {
    var all = withRequiredCourses(s.courses), out = {};
    [9, 10, 11, 12].forEach(function (g) {
      var list = all.filter(function (c) { return c.grade === g; });
      if (!list.length) return;
      out[g] = { courses: list.map(function (c) { return c.name + (c.required ? ' (required)' : ''); }),
        aps: list.filter(function (c) { var d = courseInfo(c.name); return d && d.ap; }).length, apCap: apCapFor(g, s.courses) };
    });
    return { byGrade: out, issues: scheduleIssues(s.courses) };
  }
  function studentView(s) {
    var n = normalizeStudent(withGeo(s));
    return { number: state.indexOf(s) + 1, name: s.name, gradYear: s.gradYear, gpaByGrade: gpaByGrade(s), gpaCum: s.gpaCum, sat: s.sat, act: s.act,
      gpaOnOldScale: n.gpaHist === null ? null : +n.gpaHist.toFixed(2), rigor: n.rigor === null ? null : Math.round(n.rigor * 100),
      state: s.state, borough: s.borough, income: s.income === '' ? null : s.income, firstGen: s.firstGen, major: s.major,
      race: s.race, gender: s.gender, heritage: s.heritage, schedule: scheduleView(s), activities: s.ecs,
      colleges: s.colleges.map(function (u) { return { name: byU[u] ? byU[u].n : u, plan: s.plans[u] || 'RD', legacy: s.legacy.indexOf(u) >= 0 }; }),
      filters: s.filters, warnings: n.warnings };
  }
  function collegeBrief(c, r) {
    var st = r ? r.stats : collegeStats(c);
    var o = { name: c.n, location: [c.p.city, c.p.st].filter(Boolean).join(', '),
      overallAdmitRate: st.nationalRate === null ? null : Math.round(st.nationalRate * 100) + '%',
      sithsHistory: st.unreliable ? 'inconsistent Naviance counts' : st.nApplied ? st.nAccepted + ' of ' + st.nApplied + ' admitted' : 'none',
      niche: c.niche ? c.niche.grade : null, usNews: c.usnews ? '#' + c.usnews.rank + (c.usnews.list === 'liberalArts' ? ' liberal arts' : ' national') : null };
    if (r) { o.chance = Math.round(r.p * 100) + '%'; o.bucket = r.bucket; }
    return o;
  }
  function predictRows(s) {
    var stu = withGeo(s), norm = normalizeStudent(stu);
    return s.colleges.map(function (u) { var c = byU[u]; if (!c) return null; var r = predict(stu, c, PARAMS, norm);
      var o = collegeBrief(c, r); o.plan = s.plans[u] || 'RD';
      o.breakdown = {}; Object.keys(PART_LABEL).forEach(function (k) { if (k !== 'base' && Math.abs(r.parts[k]) > 1e-6) var d = Math.round(pp(r, k) * 100); o.breakdown[PART_LABEL[k]] = (d > 0 ? '+' : '') + d + ' pts'; });
      o._p = r.p; return o;
    }).filter(Boolean).sort(function (a, b) { return b._p - a._p; }).map(function (o) { delete o._p; return o; });
  }
  function done(s) { save(); if (s) focusStudent(s); renderAll(); }

  var API = {
    listStudents: function () {
      return { active: active + 1, students: state.map(function (s, i) { return { number: i + 1, name: s.name, gradYear: s.gradYear, colleges: s.colleges.length, courses: s.courses.length, activities: s.ecs.length }; }) };
    },
    getStudent: function (a) { var s = pickStudent(a.student); return studentView(s); },
    addStudent: function (a) {
      var s = blankStudent(a.name || ('Student ' + (state.length + 1)));
      applyProfile(s, a);
      if (state.length === 1 && (state[0].demo || (isBlank(state[0]) && !state[0].courses.length && !state[0].ecs.length))) state[0] = s; else state.push(s);
      done(s); return studentView(s);
    },
    updateStudent: function (a) { var s = pickStudent(a.student); applyProfile(s, a); done(s); return studentView(s); },
    removeStudent: function (a) {
      var s = pickStudent(a.student), i = state.indexOf(s);
      if (state.length === 1) state[0] = blankStudent('Student 1'); else state.splice(i, 1);
      active = 0; done(); return { removed: s.name, remaining: state.map(function (x) { return x.name; }) };
    },
    show: function (a) {
      if (a.view === 'compare') { setCompare(true); renderAll(); return { showing: 'compare' }; }
      var s = pickStudent(a.student); focusStudent(s); renderAll(); return { showing: s.name };
    },
    courseCatalog: function (a) {
      var gs = a.grade ? [+a.grade] : [9, 10, 11, 12];
      var out = {};
      gs.forEach(function (g) {
        var R = requiredFor(g);
        out[g] = { required: R.always || [], pickOne: (R.pick || []).map(function (p) { return { label: p.label, options: p.options, atLeastOne: (p.max || 1) > 1 }; }),
          cannotCombine: R.never || [], apCap: g === 9 ? 0 : g === 10 ? '2 (3 with AP Precalculus after Algebra II in 9th)' : 4,
          electives: SITHS_COURSES.filter(function (c) { return c.grades.indexOf(g) >= 0; }).map(function (c) { return c.name + (c.ap ? ' [AP]' : c.adv ? ' [advanced]' : ''); }) };
      });
      return out;
    },
    setCourses: function (a) {
      var s = pickStudent(a.student), mode = a.mode || 'add', list = a.courses || [];
      var resolved = list.map(function (x) { var g = +x.grade; if ([9, 10, 11, 12].indexOf(g) < 0) fail('Each course needs a grade 9-12.'); var d = catalogMatch(x.name, g); return { grade: g, name: d.name, ap: !!d.ap, adv: !!d.adv }; });
      if (mode === 'replace') { var gs = {}; resolved.forEach(function (c) { gs[c.grade] = 1; }); if (a.grades) a.grades.forEach(function (g) { gs[g] = 1; }); s.courses = s.courses.filter(function (c) { return !gs[c.grade]; }); }
      resolved.forEach(function (c) {
        s.courses = s.courses.filter(function (x) { return !(x.grade === c.grade && x.name === c.name); });
        if (mode !== 'remove') s.courses.push(c);
      });
      done(s); return scheduleView(s);
    },
    checkSchedule: function (a) { return scheduleView(pickStudent(a.student)); },
    setActivities: function (a) {
      var s = pickStudent(a.student), mode = a.mode || 'add';
      var items = (a.activities || []).map(function (e) {
        var type = e.type || 'activity'; if (!EC_TYPES[type]) fail('type must be one of: ' + Object.keys(EC_TYPES).join(', '));
        var roles = EC_TYPES[type].roles, role = e.role || roles[0]; if (roles.indexOf(role) < 0) fail('role for ' + type + ' must be one of: ' + roles.join(', '));
        var level = e.level || 'school'; if (!LEVEL_LABEL[level]) fail('level must be one of: ' + Object.keys(LEVEL_LABEL).join(', '));
        if (!String(e.name || '').trim()) fail('Each activity needs a name.');
        return { type: type, name: String(e.name).trim().slice(0, 120), role: role, level: level, years: Math.max(1, Math.min(4, +e.years || 1)) };
      });
      if (mode === 'replace') s.ecs = items;
      else if (mode === 'remove') { var names = items.map(function (e) { return e.name.toLowerCase(); }); s.ecs = s.ecs.filter(function (e) { return names.indexOf(String(e.name).toLowerCase()) < 0; }); }
      else s.ecs = s.ecs.concat(items);
      done(s); return { activities: s.ecs, activityScore: Math.round(ecScore(s.ecs) * 100) };
    },
    searchColleges: function (a) {
      var q = String(a.query || '').trim(); if (!q) fail('query is required.');
      var exact = findCollege(q), key = normName(q, true), words = q.toLowerCase().split(/\s+/);
      var hits = colleges.filter(function (c) { var n = c.n.toLowerCase(); return c === exact || normName(c.n, true).indexOf(key) >= 0 || words.every(function (w) { return n.indexOf(w) >= 0; }); });
      hits.sort(function (x, y) { return (y === exact) - (x === exact) || collegeStats(y).nApplied - collegeStats(x).nApplied; });
      return hits.slice(0, Math.min(25, a.limit || 10)).map(function (c) { return collegeBrief(c); });
    },
    setColleges: function (a) {
      var s = pickStudent(a.student), mode = a.mode || 'add', notFound = [];
      var found = (a.colleges || []).map(function (x) { var c = findCollege(x.name); if (!c) { notFound.push(x.name); return null; } return { c: c, x: x }; }).filter(Boolean);
      if (mode === 'replace') { s.colleges = []; s.plans = {}; s.legacy = []; }
      found.forEach(function (f) {
        var u = f.c.u;
        if (mode === 'remove') { s.colleges = s.colleges.filter(function (v) { return v !== u; }); delete s.plans[u]; s.legacy = s.legacy.filter(function (v) { return v !== u; }); return; }
        if (s.colleges.indexOf(u) < 0) s.colleges.push(u);
        if (f.x.plan) { var p = String(f.x.plan).toUpperCase(); if (['RD', 'EA', 'REA', 'ED', 'ED2'].indexOf(p) < 0) fail('plan must be RD, EA, REA, ED or ED2.'); s.plans[u] = p; }
        if (f.x.legacy !== undefined) { s.legacy = s.legacy.filter(function (v) { return v !== u; }); if (f.x.legacy) s.legacy.push(u); }
      });
      done(s);
      var out = { colleges: s.colleges.map(function (u) { return byU[u] ? byU[u].n : u; }) };
      if (notFound.length) out.notFound = notFound.map(function (n) { return { name: n, didYouMean: API.searchColleges({ query: n.split(/[\s,]+/).filter(function (w) { return w.length > 3; }).slice(0, 2).join(' ') || n, limit: 3 }).map(function (c) { return c.name; }) }; });
      return out;
    },
    predictions: function (a) { var s = pickStudent(a.student); focusStudent(s); renderAll(); var v = studentView(s); var stu = withGeo(s), nm = normalizeStudent(stu);
      var tiers = tierChances(s.colleges.filter(function (u) { return byU[u]; }).map(function (u) { return { c: byU[u], p: predict(stu, byU[u], PARAMS, nm).p }; }))
        .map(function (x) { return { group: x.label, collegesOnList: x.n, chanceOfAtLeastOne: x.p === null ? null : pctAtLeast(x.p) }; });
      return { student: s.name, gpaOnOldScale: v.gpaOnOldScale, rigor: v.rigor, warnings: v.warnings, colleges: predictRows(s), atLeastOne: tiers, atLeastOneNote: TIER_NOTE }; },
    suggestColleges: function (a) {
      var s = pickStudent(a.student);
      if (a.filters) applyProfile(s, { filters: a.filters });
      done(s);
      var f = s.filters, states = f.states ? f.states.split(/[\s,]+/).filter(Boolean).map(function (x) { return x.toUpperCase(); }) : [];
      var sug = suggest(withGeo(s), colleges.filter(function (c) { return collegeStats(c).nApplied >= 3 && s.colleges.indexOf(c.u) < 0; }), PARAMS,
        { states: states, maxNetCost: f.maxNetCost === '' ? null : +f.maxNetCost, maxMiles: f.maxMiles === '' ? null : +f.maxMiles, majorArea: f.majorArea || null, limit: a.limit || 8 });
      var map = function (x) { var o = collegeBrief(x.c, x.r); if (x.cost) o.netCostPerYear = '$' + Math.round(x.cost / 1000) + 'k'; if (x.r.miles != null) o.miles = Math.round(x.r.miles); return o; };
      return { filters: f, reach: sug.reach.map(map), target: sug.target.map(map), safety: sug.safety.map(map) };
    },
    compareStudents: function () {
      setCompare(true); renderAll();
      return state.map(function (s) { return { student: s.name, colleges: predictRows(s).map(function (r) { return r.name + ': ' + r.chance + ' ' + r.bucket; }) }; });
    },
    scholarshipProfile: function (a) {
      var s = pickStudent(a.student);
      return { student: s.name, note: 'The prompt carries profile attributes only, never the name. Search with your own web tools, then call show_scholarships.',
        prompt: scholarshipPrompt(withGeo(s), s.colleges.map(function (u) { return byU[u] && byU[u].n; }).filter(Boolean)) };
    },
    showScholarships: function (a) {
      var s = pickStudent(a.student);
      var items = (a.scholarships || []).filter(function (x) { return x && x.name; }).slice(0, 40).map(function (x) {
        var o = {}; ['name', 'sponsor', 'amount', 'deadline', 'eligibility', 'url', 'why'].forEach(function (k) { if (x[k] != null) o[k] = String(x[k]).slice(0, 600); });
        if (o.url && !/^https?:\/\//i.test(o.url)) delete o.url; return o;
      });
      s.scholarships = { items: items, summary: a.notes ? String(a.notes).slice(0, 2000) : '', note: items.length ? '' : 'No scholarships were added.' };
      delete scholCache[s.id];
      done(s); return { student: s.name, shown: items.length };
    },
    exportCsv: function () { return { csv: studentsToCsv(state, function (u) { return byU[u] ? byU[u].n : u; }) }; },
    importCsv: function (a) { if (!a.csv) fail('csv text is required.'); return importCsvText(String(a.csv)); },
  };
  window.SITHS = API;
})();
