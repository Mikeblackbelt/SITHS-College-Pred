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

  var state = store('sithsStudents') || [];
  var active = 0, compareMode = false;
  if (!state.length) state.push(blankStudent('Student 1'));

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
  var theme = store('sithsTheme'); if (theme) document.documentElement.setAttribute('data-theme', theme);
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
  $('#compareBtn').onclick = function () { setCompare(!compareMode); renderAll(); };
  function setCompare(on) { compareMode = on; $('#compareBtn').setAttribute('aria-pressed', on); $('#studentView').classList.toggle('hidden', on); $('#compareView').classList.toggle('hidden', !on); }

  $('#csvImportBtn').onclick = function () { $('#csvIn').click(); };
  $('#csvIn').onchange = function (e) {
    var f = e.target.files[0]; if (!f) return;
    f.text().then(function (text) {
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
      if (r.students.length > 0 && state.length > r.students.length && isBlank(state[0])) state.shift();
      active = Math.max(0, state.length - r.students.length);
      save(); renderAll();
      var msg = 'Imported ' + r.students.length + ' student' + (r.students.length === 1 ? '' : 's') + '.';
      if (r.errors.length) msg += '\n\n' + r.errors.join('\n');
      if (unknown.length) msg += '\n\nColleges not found in the data: ' + unknown.join(', ');
      showNotice(msg);
      e.target.value = '';
    });
  };
  function isBlank(s) { return !s.colleges.length && !s.gpaCum && !Object.keys(s.gpaByYear).length; }
  $('#csvOut').onclick = function () {
    var csv = studentsToCsv(state, function (u) { return byU[u] ? byU[u].n : u; });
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
    box.innerHTML = [9, 10, 11, 12].map(function (g) {
      var have = s.courses.filter(function (c) { return c.grade === g; });
      var aps = have.filter(function (c) { var d = SITHS_COURSES.find(function (x) { return x.name === c.name; }); return d && d.ap; }).length;
      var cap = apCapFor(g, s.courses);
      var list = SITHS_COURSES.filter(function (c) { return c.grades.indexOf(g) >= 0; }).map(function (c) {
        var on = have.some(function (h) { return h.name === c.name; });
        return '<label class="inline"><input type="checkbox" data-g="' + g + '" data-c="' + esc(c.name) + '"' + (on ? ' checked' : '') + '> ' + esc(c.name) + '</label>';
      }).join('');
      return '<div class="grade"><h4><span>' + g + 'th grade</span><span class="cap' + (aps > cap ? ' over' : '') + '">APs ' + aps + ' of ' + cap + ' allowed</span></h4><div class="courses">' + list + '</div></div>';
    }).join('');
    box.querySelectorAll('input[type=checkbox]').forEach(function (el) {
      el.onchange = function () {
        var g = +el.dataset.g, name = el.dataset.c, d = SITHS_COURSES.find(function (x) { return x.name === name; });
        s.courses = s.courses.filter(function (c) { return !(c.grade === g && c.name === name); });
        if (el.checked) s.courses.push({ grade: g, name: name, ap: !!d.ap, adv: !!d.adv });
        save(); renderCourses(); renderResults();
      };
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
    return '<li><div class="row"><div><div class="name">' + esc(c.n) + '<span class="chip ' + r.bucket + '">' + r.bucket + '</span>' + (plan && plan !== 'RD' ? ' <span class="muted">' + esc(plan) + '</span>' : '') + '</div>' +
      '<div class="meta">' + esc(collegeMeta(c, r)) + '</div></div>' +
      '<div class="meter" role="img" aria-label="' + Math.round(r.p * 100) + ' percent estimated chance"><span class="fill ' + r.bucket + '" style="width:' + (r.p * 100).toFixed(1) + '%"></span>' + tick + '</div>' +
      '<div class="pct">' + Math.round(r.p * 100) + '%</div></div>' +
      '<details class="why"><summary>Why this number</summary><p style="margin:.3rem 0">' + base + '</p>' + (why ? '<table>' + why + '</table>' : '') + '</details></li>';
  }

  function renderResults() {
    var s = cur(), box = $('#results'), stu = withGeo(s), norm = normalizeStudent(stu);
    var rows = s.colleges.map(function (u) { var c = byU[u]; return c ? { c: c, r: predict(stu, c, PARAMS, norm) } : null; }).filter(Boolean)
      .sort(function (a, b) { return a.r.p - b.r.p; });
    var counts = { reach: 0, target: 0, safety: 0 }; rows.forEach(function (x) { counts[x.r.bucket]++; });
    var warn = norm.warnings.length ? '<div class="warnings" role="status">' + norm.warnings.map(esc).join('<br>') + '</div>' : '';
    var gpaLine = norm.gpaHist !== null ? 'GPA on the pre-2025 scale used by past applicants: <strong>' + norm.gpaHist.toFixed(2) + '</strong>. ' + (norm.rigor === null ? 'Add courses to count rigor.' : 'Rigor ' + Math.round(norm.rigor * 100) + '/100 (' + norm.aps + ' of ' + norm.apCaps + ' possible APs, ' + norm.adv + ' advanced/college courses).') : '';
    box.innerHTML = '<h2>' + esc(s.name || 'Student') + '</h2>' + warn + '<p class="muted" style="margin-top:0">' + gpaLine + '</p>' +
      (rows.length ? '<div class="summary">' + ['reach', 'target', 'safety'].map(function (b) { return '<div><div class="k ' + b + '">' + counts[b] + '</div><div class="l">' + { reach: 'Reaches', target: 'Targets', safety: 'Safeties' }[b] + '</div></div>'; }).join('') + '</div>' +
        '<p class="legend">Bar = estimated chance. The black tick is the share of past SITHS applicants Naviance shows as admitted — it runs low because unreported outcomes count as rejections there, so bars usually sit to its right.</p>' +
        '<ul class="odds">' + rows.map(function (x) { return oddsRow(x.c, x.r, s); }).join('') + '</ul>'
        : '<p class="empty">Add GPA and a few colleges on the left to see estimates.</p>');
    renderSuggest();
    renderScholBox();
  }

  function renderSuggest() {
    var s = cur(), box = $('#suggestBox'), f = s.filters;
    var states = f.states ? f.states.split(/[\s,]+/).filter(Boolean).map(function (x) { return x.toUpperCase(); }) : [];
    var sug = suggest(withGeo(s), colleges.filter(function (c) { return collegeStats(c).nApplied >= 3 && s.colleges.indexOf(c.u) < 0; }), PARAMS,
      { states: states, maxNetCost: f.maxNetCost === '' ? null : +f.maxNetCost, maxMiles: f.maxMiles === '' ? null : +f.maxMiles, majorArea: f.majorArea || null, limit: 8 });
    var col = function (b, title) {
      return '<div><h3>' + title + '</h3>' + (sug[b].length ? '<ul class="sug">' + sug[b].map(function (x) {
        return '<li><span><strong>' + esc(x.c.n) + '</strong><br><span class="muted">' + Math.round(x.r.p * 100) + '% · ' + esc([x.c.p.city, x.c.p.st].filter(Boolean).join(', ')) +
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
    var found = scholCache[s.id];
    var foundHtml = found ? (found.error ? '<div class="warnings">' + esc(found.error) + '</div>' : found.loading ? '<p class="muted" role="status">Searching the web for scholarships… this can take a minute.</p>' :
      (found.summary ? '<details class="schol-notes"><summary>Notes from the search</summary><p class="muted" style="white-space:pre-line">' + esc(found.summary) + '</p></details>' : '') +
      (found.items.length ? '<ul class="schol">' + found.items.map(function (x) {
        var safeUrl = /^https?:\/\//i.test(x.url || '') ? x.url : '';
        return '<li><strong>' + (safeUrl ? '<a href="' + esc(safeUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(x.name) + '</a>' : esc(x.name)) + '</strong>' +
          (x.amount ? ' <span class="amt">' + esc(x.amount) + '</span>' : '') + '<br><span class="muted">' + esc([x.sponsor, x.deadline ? 'Deadline: ' + x.deadline : ''].filter(Boolean).join(' · ')) + '</span>' +
          (x.why ? '<br>' + esc(x.why) : '') + (x.eligibility ? '<br><span class="muted">' + esc(x.eligibility) + '</span>' : '') + '</li>';
      }).join('') + '</ul>' : '<p class="empty">' + esc(found.note || 'No results.') + '</p>')) : '';
    box.innerHTML = '<h2>Scholarships</h2>' +
      '<p class="muted" style="margin-top:0">Searches the web with Claude using this student\'s profile (no name is sent). Your API key is kept only in this browser.</p>' +
      '<div class="bar"><input id="apiKey" type="password" placeholder="Claude API key" value="' + esc(key) + '" style="flex:1;min-width:12rem" aria-label="Claude API key">' +
      '<button type="button" class="primary" id="findSchol">Find scholarships</button></div>' + foundHtml + meritHtml;
    $('#apiKey').onchange = function (e) { store('sithsClaudeKey', e.target.value.trim()); };
    $('#findSchol').onclick = function () {
      var k = $('#apiKey').value.trim(); store('sithsClaudeKey', k);
      var id = s.id; scholCache[id] = { loading: true }; renderScholBox();
      findScholarships(k, withGeo(s), s.colleges.map(function (u) { return byU[u] && byU[u].n; }).filter(Boolean))
        .then(function (r) { scholCache[id] = r; }, function (e) { scholCache[id] = { error: e.message }; })
        .then(function () { if (cur().id === id) renderScholBox(); });
    };
  }

  /* ---------- compare ---------- */
  function renderCompare() {
    var all = [];
    state.forEach(function (s) { s.colleges.forEach(function (u) { if (all.indexOf(u) < 0 && byU[u]) all.push(u); }); });
    all.sort(function (a, b) { return byU[a].n.localeCompare(byU[b].n); });
    var preds = state.map(function (s) { var stu = withGeo(s), n = normalizeStudent(stu); return function (u) { return predict(stu, byU[u], PARAMS, n); }; });
    $('#compare').innerHTML = '<h2>Compare students</h2>' + (all.length ? '<p class="muted">Every college on any student\'s list. Blank = not on that student\'s list.</p><div class="scroll"><table class="matrix"><thead><tr><th>College</th>' +
      state.map(function (s) { return '<th>' + esc(s.name) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      all.map(function (u) {
        return '<tr><td>' + esc(byU[u].n) + '</td>' + state.map(function (s, i) {
          if (s.colleges.indexOf(u) < 0) return '<td></td>';
          var r = preds[i](u); return '<td class="p">' + Math.round(r.p * 100) + '%<span class="chip ' + r.bucket + '">' + r.bucket + '</span></td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>' : '<p class="empty">No colleges on any list yet.</p>') +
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
})();
