/* College guidance and improvement targets, computed from the same model the odds use.
 * Plain JS (browser, Node, Apps Script); needs model.js, courses.js and csv.js loaded first.
 * Nothing here leaves the browser. */

function currentGrade(gradYear, today) {
  var d = today || new Date();
  var start = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1; // school year starts in July
  var g = 12 - ((+gradYear || 2027) - (start + 1));
  return g < 9 ? 8 : g > 12 ? 13 : g; // 8 = not started yet, 13 = graduated
}

function guidanceRequire_(name) {
  if (typeof require === 'function') { try { return require(name); } catch (e) { return {}; } }
  return {};
}
var G_MODEL = typeof predict === 'function' ? { predict: predict, normalizeStudent: normalizeStudent, collegeStats: collegeStats, apCapFor: apCapFor, ecScore: ecScore, satEquivalent: satEquivalent }
  : guidanceRequire_('./model.js');
var G_KEY = typeof gradeKey === 'function' ? gradeKey : guidanceRequire_('./csv.js').gradeKey;
var G_COURSES = typeof SITHS_COURSES !== 'undefined' ? { SITHS_COURSES: SITHS_COURSES, withRequiredCourses: withRequiredCourses }
  : guidanceRequire_('./courses.js');

function pctText(p) { return p >= 0.995 ? 'over 99%' : p < 0.005 ? 'under 1%' : Math.round(p * 100) + '%'; }

/* Smallest value in [lo, hi] (step) at which f(value) >= target, or null. f must rise with value. */
function solveUp_(f, lo, hi, step, target) {
  if (f(hi) < target) return null;
  if (f(lo) >= target) return lo;
  var a = lo, b = hi;
  while (b - a > step) { var m = (a + b) / 2; if (f(m) >= target) b = m; else a = m; }
  return Math.ceil(b / step) * step;
}

/* Grades a college will see: 9-11 for regular applicants. Returns the grades not yet entered among them. */
function remainingGrades_(student, grade) {
  var out = [];
  for (var g = Math.max(9, grade); g <= 11; g++) {
    var k = G_KEY(student.gradYear, g);
    if (!student.gpaByYear || student.gpaByYear[k] == null || student.gpaByYear[k] === '' || g === grade) out.push(g);
  }
  return out;
}

/* results: [{c, r}] from predict() for the colleges on the list. */
/* Early Action is offered where past SITHS applicants applied EA (Naviance profiles only flag ED). */
// A few Naviance records are mislabeled (e.g. 2 "EA" of 400 at NYU, which has no EA), so require real volume.
function planShare_(c, re) { var pts = c.pts || [], n = 0; pts.forEach(function (p) { if (re.test(String(p[4] || ''))) n++; }); return { n: n, share: pts.length ? n / pts.length : 0 }; }
function offersEA(c) { var s = planShare_(c, /^(EA|EA2|REA)$/i); return s.n >= 5 && s.share >= 0.1; }
function offersED(c) { var s = planShare_(c, /^ED2?$/i); return !!(c.p && c.p.ed) || (s.n >= 3 && s.share >= 0.03); }

function collegeGuidance(student, results, params, today) {
  var items = [];
  var M = G_MODEL;
  var n = { reach: 0, target: 0, safety: 0 };
  results.forEach(function (x) { n[x.r.bucket]++; });
  var strongSafeties = results.filter(function (x) { return x.r.p >= 0.8; }).length;
  if (!results.length) {
    items.push({ kind: 'list', level: 'info', text: 'Add colleges to get guidance on balance, early plans and test scores. The suggestions panel is a good place to start.' });
    return items;
  }
  // Balance
  if (strongSafeties < 2) items.push({ kind: 'list', level: 'warn', text: 'Add ' + (strongSafeties ? 'one more safety' : 'two safeties') + ': colleges where your estimate is 80% or higher and you would be happy to go. Most counselors suggest at least two.' });
  if (n.target < 3) items.push({ kind: 'list', level: n.target ? 'info' : 'warn', text: 'Aim for 3-5 targets (25-65%). You have ' + n.target + '.' });
  if (n.reach > 6) items.push({ kind: 'list', level: 'info', text: n.reach + ' reaches is a lot of essays for long odds. Consider trimming to the ones you would pick first.' });
  if (n.reach && !n.target && !n.safety) items.push({ kind: 'list', level: 'warn', text: 'Every college on the list is a reach. Add targets and safeties before anything else.' });
  // Early plans
  var plans = student.plans || {};
  var eds = results.filter(function (x) { var p = String(plans[x.c.u] || 'RD').toUpperCase(); return p === 'ED' || p === 'ED2'; });
  var edFirst = results.filter(function (x) { return String(plans[x.c.u] || 'RD').toUpperCase() === 'ED'; });
  if (edFirst.length > 1) items.push({ kind: 'plan', level: 'warn', text: 'You can apply Early Decision to only one college in the first round (it is binding). You have ' + edFirst.length + ' marked ED.' });
  if (!eds.length) {
    var best = null;
    results.forEach(function (x) {
      if (!offersED(x.c)) return;
      var s2 = Object.assign({}, student, { plans: Object.assign({}, plans) }); s2.plans[x.c.u] = 'ED';
      var gain = M.predict(s2, x.c, params).p - x.r.p;
      if (!best || gain > best.gain) best = { x: x, gain: gain, p: x.r.p + gain };
    });
    if (best && best.gain >= 0.05) items.push({ kind: 'plan', level: 'info', text: 'If ' + best.x.c.n + ' is your clear first choice, applying Early Decision there would raise your estimate from ' + pctText(best.x.r.p) + ' to about ' + pctText(best.p) + '. ED is binding, so only do it if you would go and the cost works.' });
  }
  var rdWithEa = results.filter(function (x) { return String(plans[x.c.u] || 'RD').toUpperCase() === 'RD' && offersEA(x.c); });
  if (rdWithEa.length) items.push({ kind: 'plan', level: 'info', text: 'Past SITHS students applied Early Action to ' + rdWithEa.map(function (x) { return x.c.n; }).join('; ') + '. If it is still offered, applying early is non-binding and SITHS EA applicants had about 1.9× the odds of RD applicants.' });
  // Test scores
  var sat = M.satEquivalent(student);
  if (sat) {
    var withhold = results.filter(function (x) { return x.c.p && x.c.p.to && sat < x.r.stats.satCenter - 30; });
    var send = results.filter(function (x) { return sat >= x.r.stats.satCenter - 30; });
    if (withhold.length) items.push({ kind: 'test', level: 'info', text: 'Your score is below what past SITHS applicants usually sent to ' + withhold.map(function (x) { return x.c.n; }).join('; ') + '. These are test-optional, so consider applying without it.' });
    if (send.length) items.push({ kind: 'test', level: 'good', text: 'Send your score to ' + send.length + ' college' + (send.length === 1 ? '' : 's') + ' where it is at or above the usual SITHS applicant.' });
    var required = results.filter(function (x) { return x.c.p && x.c.p.to === false; });
    if (required.length) items.push({ kind: 'test', level: 'info', text: 'Test scores are required at: ' + required.map(function (x) { return x.c.n; }).join('; ') + '.' });
  } else {
    var req2 = results.filter(function (x) { return x.c.p && x.c.p.to === false; });
    if (req2.length) items.push({ kind: 'test', level: 'warn', text: 'These colleges require the SAT or ACT, and no score is entered: ' + req2.map(function (x) { return x.c.n; }).join('; ') + '.' });
  }
  return items;
}

/* Targets for students who still have grades to earn before applying. */
function improvementTargets(student, results, params, today) {
  var M = G_MODEL, grade = currentGrade(student.gradYear, today);
  var out = { grade: grade, senior: grade >= 12, gpa: [], sat: [], rigor: [], activities: [] };
  if (out.senior) return out;
  var remain = remainingGrades_(student, Math.max(9, grade));
  var lists = results.filter(function (x) { return x.r.p < 0.65; }).sort(function (a, b) { return b.r.p - a.r.p; }).slice(0, 6);
  var withGpa = function (x, avg) {
    var s2 = Object.assign({}, student, { gpaByYear: Object.assign({}, student.gpaByYear || {}) });
    remain.forEach(function (g) { s2.gpaByYear[G_KEY(student.gradYear, g)] = avg; });
    return M.predict(s2, x.c, params).p;
  };
  if (remain.length) lists.forEach(function (x) {
    var goal = x.r.p < 0.25 ? 0.25 : 0.65, label = x.r.p < 0.25 ? 'a target' : 'a safety';
    var need = solveUp_(function (v) { return withGpa(x, v); }, 85, 100, 0.1, goal);
    out.gpa.push({ college: x.c.n, now: x.r.p, goal: goal, label: label, average: need, grades: remain });
  });
  var sat = M.satEquivalent(student) || 0;
  lists.forEach(function (x) {
    var goal = x.r.p < 0.25 ? 0.25 : 0.65;
    var f = function (v) { return M.predict(Object.assign({}, student, { sat: v, act: null }), x.c, params).p; };
    var need = solveUp_(f, Math.max(1000, sat), 1600, 10, goal);
    if (need && need > sat) out.sat.push({ college: x.c.n, now: x.r.p, goal: goal, sat: need });
  });
  // Rigor: APs still open under the SITHS caps in grades not finished yet
  var all = G_COURSES.withRequiredCourses ? G_COURSES.withRequiredCourses(student.courses || []) : (student.courses || []);
  for (var g = Math.max(10, grade); g <= 12; g++) {
    var cap = M.apCapFor(g, student.courses || []);
    var have = all.filter(function (c) { return c.grade === g && (c.ap || /^AP /.test(c.name)); }).length;
    if (have < cap) out.rigor.push({ grade: g, open: cap - have, cap: cap });
  }
  var ec = M.ecScore(student.ecs || []);
  if (ec < 0.45) out.activities.push('Go deeper in one or two activities: a leadership role, or competing at the regional or state level, counts more than adding new clubs.');
  if (!(student.ecs || []).some(function (e) { return e && (e.type === 'research' || /SERP|research/i.test(e.name || '')); })) out.activities.push('SITHS students often stand out with research (SERP or a summer lab program). It shows up in essays and recommendations.');
  if (!(student.ecs || []).some(function (e) { return e && e.type === 'award'; })) out.activities.push('Enter a competition in your area (science fair, math or coding contests). Even regional finalist placements add weight.');
  return out;
}

if (typeof module !== 'undefined') module.exports = { offersEA: offersEA, offersED: offersED, currentGrade: currentGrade, collegeGuidance: collegeGuidance, improvementTargets: improvementTargets };
