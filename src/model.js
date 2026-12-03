/* SITHS College Predictor — scoring model.
 * Plain JS, no modules or DOM, so the same file runs in the browser, in Node tests and in Google Apps Script.
 *
 * GPA scale: before 2025-26, SITHS raised every final course grade to the top of its letter band
 * (rounded to a whole number first: 96.6+ -> 100, 92.6+ -> 96, 89.6+ -> 92, 86.6+ -> 89, ...). Every historical
 * application used only those years, so students' grades from 2025-26 onward are converted through the same table.
 * Students enter yearly averages, so the conversion takes the expected rounded value with course grades spread
 * around the average (COURSE_SPREAD). Roughly +2 for a typical SITHS student, more near 97+, less near 93.
 */
var FIRST_DEFLATED_YEAR = 2025;      // school year 2025-26
var COURSE_SPREAD = 2.5;             // assumed SD of course grades around a student's yearly average
// [lowest whole-number grade in band, value it was raised to]
var OLD_BANDS = [[97, 100], [93, 96], [90, 92], [87, 89], [83, 86], [80, 82], [77, 79], [73, 76], [70, 72], [65, 69]];
var PENDING_CLASS = 2027;            // class years >= this have no outcomes yet
var SI_HOME = { lat: 40.5795, lon: -74.1502 }; // Staten Island

var IMPORTANCE = { 'very important': 1, 'important': 0.6, 'considered': 0.3, 'not considered': 0 };
var MAX_SHIFT = { rigor: 0.6, ec: 0.8, local: 0.5, firstGen: 0.3, legacy: 0.4, ED: 0.5, EA: 0.15 };
var DEFAULT_PARAMS = { slope0: 0.35, slopeSel: 0.3, slopeSat: 0.4, priorN: 10 };

var ACT_TO_SAT = { 36: 1590, 35: 1540, 34: 1500, 33: 1460, 32: 1430, 31: 1400, 30: 1370, 29: 1340, 28: 1310,
  27: 1280, 26: 1240, 25: 1210, 24: 1180, 23: 1140, 22: 1110, 21: 1080, 20: 1040, 19: 1010, 18: 970,
  17: 930, 16: 890, 15: 850, 14: 800, 13: 760, 12: 710 };

function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
function logit(p) { p = clamp(p, 1e-4, 1 - 1e-4); return Math.log(p / (1 - p)); }
function sigmoid(z) { return 1 / (1 + Math.exp(-z)); }
function num(x) { return typeof x === 'number' && isFinite(x) ? x : null; }

/* ---------- student ---------- */

function schoolYearStart(key) { var m = String(key).match(/(\d{4})/); return m ? +m[1] : null; }

/* One final course grade -> what the pre-2025-26 system would have recorded. */
function oldScaleGrade(x) {
  var r = Math.ceil(x - 0.5); // whole number, .5 rounds down (96.5 -> 96, 96.6 -> 97)
  for (var i = 0; i < OLD_BANDS.length; i++) if (r >= OLD_BANDS[i][0]) return OLD_BANDS[i][1];
  return r; // F grades were left as they were
}

/* A yearly average on the current scale -> expected average on the old scale, with course grades
 * ~ Normal(avg, COURSE_SPREAD) capped at 100. */
function oldScaleAverage(avg) {
  var sd = COURSE_SPREAD, total = 0, wsum = 0;
  for (var z = -4; z <= 4.0001; z += 0.05) {
    var w = Math.exp(-z * z / 2);
    total += w * oldScaleGrade(Math.min(100, avg + z * sd)); wsum += w;
  }
  return total / wsum;
}

function apCapFor(grade, courses) {
  if (grade <= 9) return 0;
  if (grade === 10) {
    var precalc10 = courses.some(function (c) { return /AP Precalc/i.test(c.name) && c.grade === 10; });
    var alg2Before = courses.some(function (c) { return /Algebra II/i.test(c.name) && c.grade < 10; });
    return precalc10 && alg2Before ? 3 : 2;
  }
  return 4;
}

function isAP(c) { return c.ap === true || (c.ap === undefined && /^AP /i.test(c.name) && !/1 & 2/.test(c.name)); }
function isAdv(c) { return c.adv === true || /Multivariable|SERP|College Now|Future Ready|College Level|college credit/i.test(c.name); }

function normalizeStudent(s) {
  var warnings = [];
  // Required courses (Russian, English, APUSH, ...) are implied for every grade with an entry.
  var courses = (typeof withRequiredCourses === 'function' ? withRequiredCourses
    : typeof require === 'function' ? require('./courses.js').withRequiredCourses : function (x) { return x || []; })(s.courses);
  // GPA on historical (inflated) scale
  var gpaHist = null;
  var years = s.gpaByYear ? Object.keys(s.gpaByYear).filter(function (k) { return num(+s.gpaByYear[k]) !== null && s.gpaByYear[k] !== ''; }) : [];
  if (years.length) {
    var sum = 0;
    years.forEach(function (k) {
      var g = +s.gpaByYear[k], y = schoolYearStart(k);
      sum += y !== null && y >= FIRST_DEFLATED_YEAR ? oldScaleAverage(g) : g;
    });
    gpaHist = sum / years.length;
  } else if (num(+s.gpaCum) !== null && s.gpaCum !== '' && s.gpaCum != null) {
    // GPA at application covers grades 9-11: school years starting gradYear-4 .. gradYear-2.
    // Pre-2025-26 years are already on the old scale; later years are converted.
    var g9 = (+s.gradYear || 2027) - 4, deflated = 0;
    for (var y = g9; y <= g9 + 2; y++) if (y >= FIRST_DEFLATED_YEAR) deflated++;
    gpaHist = (+s.gpaCum * (3 - deflated) + oldScaleAverage(+s.gpaCum) * deflated) / 3;
  } else {
    warnings.push('No GPA entered');
  }
  if (gpaHist !== null && (gpaHist < 50 || gpaHist > 105)) warnings.push('GPA looks off the 100-point scale');

  // Rigor: APs vs SITHS per-grade caps, plus advanced electives / college courses
  var grades = {};
  courses.forEach(function (c) { if (c.grade >= 9 && c.grade <= 12) grades[c.grade] = true; });
  var aps = 0, caps = 0;
  Object.keys(grades).map(Number).forEach(function (g) {
    var cap = apCapFor(g, courses);
    var n = courses.filter(function (c) { return c.grade === g && isAP(c); }).length;
    if (n > cap) warnings.push('Grade ' + g + ': ' + n + ' APs exceeds the SITHS cap of ' + cap);
    aps += Math.min(n, cap); caps += cap;
  });
  var apRatio = caps > 0 ? aps / caps : 0.5;
  var adv = courses.filter(isAdv).length;
  // No courses entered -> rigor unknown (null), treated as neutral rather than as "no APs".
  var rigor = courses.length ? clamp(0.7 * apRatio + Math.min(0.3, 0.1 * adv), 0, 1) : null;
  return { gpaHist: gpaHist, rigor: rigor, aps: aps, apCaps: caps, adv: adv, warnings: warnings };
}

/* Activities, awards, publications, research, etc. One item = { type, name, role, level, years }.
 * Ongoing types score level × role × years. Awards and publications are one-time: level × placement
 * (or authorship), weighted like three years of an activity. */
var EC_LEVEL = { school: 1, regional: 2, city: 2, state: 3, national: 5, international: 6 };
var EC_ROLE = { member: 1, participant: 1, officer: 1.3, leader: 1.5, captain: 1.5, president: 1.6, founder: 1.7,
  // research / work
  assistant: 1, intern: 1.1, 'independent researcher': 1.5,
  // awards (placement)
  'honorable mention': 1, semifinalist: 1.1, finalist: 1.3, winner: 1.6,
  // publications (authorship)
  'co-author': 1.1, 'lead author': 1.5 };
var EC_TYPES = {
  activity: { label: 'Activity / club', roles: ['member', 'officer', 'leader', 'captain', 'president', 'founder'] },
  sport: { label: 'Sport', roles: ['member', 'captain'] },
  award: { label: 'Award / honor', roles: ['participant', 'honorable mention', 'semifinalist', 'finalist', 'winner'], oneTime: true },
  publication: { label: 'Publication', roles: ['co-author', 'lead author'], oneTime: true },
  research: { label: 'Research', roles: ['assistant', 'independent researcher'] },
  work: { label: 'Work / internship', roles: ['member', 'intern', 'leader'] },
  volunteer: { label: 'Volunteering', roles: ['member', 'leader', 'founder'] },
};
function ecPoints(e) {
  var type = EC_TYPES[e.type] ? e.type : 'activity';
  var lv = EC_LEVEL[String(e.level || 'school').toLowerCase()] || 1;
  var rl = EC_ROLE[String(e.role || 'member').toLowerCase()] || 1;
  var yrs = EC_TYPES[type].oneTime ? 3 : clamp(+e.years || 1, 1, 4);
  return lv * rl * yrs / 4;
}
function ecScore(ecs) {
  var total = 0;
  (ecs || []).forEach(function (e) { if (e && String(e.name || '').trim()) total += ecPoints(e); });
  return 1 - Math.exp(-total / 6); // 0..1, ~0.5 for a typical involved student
}

function satEquivalent(s) {
  var sat = num(+s.sat) || 0;
  var act = num(+s.act) || 0;
  var fromAct = act ? (ACT_TO_SAT[Math.round(act)] || 0) : 0;
  return Math.max(sat, fromAct) || null;
}

/* ---------- college ---------- */

function importanceOf(c, re, dflt) {
  var f = (c.p && c.p.factors) || [];
  for (var i = 0; i < f.length; i++) {
    var names = f[i][1] || [];
    for (var j = 0; j < names.length; j++) if (re.test(names[j])) return IMPORTANCE[String(f[i][0]).toLowerCase()] || 0;
  }
  return dflt;
}

function collegeStats(c) {
  var app = 0, acc = 0, appW = 0, accW = 0, skipped = 0;
  var y = c.y || {};
  Object.keys(y).forEach(function (k) {
    if (+k >= PENDING_CLASS) return;
    var v = y[k], w = +k >= 2023 ? 1.5 : 1;
    var a = v[0] || 0, s = v[1] || 0;
    // Some colleges (notably CUNY, which takes one application for many campuses) log more admits than
    // applications. Those years can't give a rate, so they are left out.
    if (s > a) { skipped += a; return; }
    app += a; acc += s; appW += w * a; accW += w * s;
  });
  var nat = c.p && num(c.p.rate) !== null ? c.p.rate / 100 : null;
  var sithsRate = app > 0 ? acc / app : null;
  var gq = c.acc && c.acc.gpa, sq = c.acc && c.acc.sat;
  var center = (c.all && num(c.all.gpaAvg) !== null && (c.all.gpaCount || 0) >= 3) ? c.all.gpaAvg
    : (gq && num(gq[0]) !== null ? (gq[0] + gq[1]) / 2 - 1 : 93.5);
  var sats = (c.pts || []).map(function (p) { return p[1]; }).filter(function (v) { return v > 0; });
  var satCenter = sats.length >= 3 ? sats.reduce(function (a, b) { return a + b; }, 0) / sats.length
    : (sq && num(sq[0]) !== null ? (sq[0] + sq[1]) / 2 - 40 : 1450);
  // Unreliable = inconsistent years were dropped and too little clean history is left to trust.
  var unreliable = skipped > 0 && app < 20;
  return { nApplied: app, nAccepted: acc, appW: appW, accW: accW, sithsRate: unreliable ? null : sithsRate, nationalRate: nat,
    center: center, satCenter: satCenter, unreliable: unreliable };
}

function baseRate(st, priorN) {
  var priorMean = st.nationalRate !== null ? st.nationalRate : 0.5;
  var n = st.nationalRate !== null ? priorN : 4;
  if (st.unreliable) return priorMean; // SITHS history inconsistent: start from the national rate alone
  return (st.accW + n * priorMean) / (st.appW + n);
}

function selectivity(st) {
  var r = st.nationalRate !== null ? st.nationalRate : (st.sithsRate !== null ? st.sithsRate : 0.5);
  return clamp(1 - r, 0, 1);
}

function milesBetween(a, b) {
  var R = 3958.8, toR = Math.PI / 180;
  var dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;
  var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.sqrt(h));
}

/* ---------- prediction ---------- */

function predict(student, c, params, norm) {
  params = params || DEFAULT_PARAMS;
  norm = norm || normalizeStudent(student);
  var st = collegeStats(c);
  var sel = selectivity(st);
  var parts = {};
  // Fallback rows (inconsistent SITHS counts) start from the plain national rate: the calibration and
  // per-college adjustment were fitted on SITHS-history starting rates and don't apply.
  var nt = natTerms(st);
  parts.base = st.unreliable ? logit(baseRate(st, params.priorN || 10))
    : (params.icpt || 0) + (params.scale == null ? 1 : params.scale) * logit(baseRate(st, params.priorN || 10)) +
      (params.natW || 0) * nt.lnat + (params.noNat || 0) * nt.noNat;
  var adj = st.unreliable ? { a: 0, b: 0, n: 0 } : collegeAdj(c, params);
  parts.base += adj.a;
  parts.gpa = norm.gpaHist !== null ? (params.slope0 + params.slopeSel * sel + adj.b) * (norm.gpaHist - st.center) : 0;

  var sat = satEquivalent(student);
  parts.test = 0;
  if (sat) {
    parts.test = params.slopeSat * (sat - st.satCenter) / 100;
    if (parts.test < 0 && c.p && c.p.to) parts.test = 0; // test-optional: student would not submit
  }

  // Labelled heuristic adjustments, scaled by the college's stated factor importance and by selectivity
  // (soft factors barely move admits at an 85% school).
  var soft = clamp(sel, 0.2, 1);
  parts.rigor = norm.rigor === null ? 0 : MAX_SHIFT.rigor * importanceOf(c, /rigor/i, 0.6) * (norm.rigor - 0.5) * 2 * soft;
  var hasEcs = student.ecs && student.ecs.some(function (e) { return e && String(e.name || '').trim(); });
  parts.ec = hasEcs ? MAX_SHIFT.ec * importanceOf(c, /extracurricular/i, 0.3) * (ecScore(student.ecs) - 0.5) * 2 * soft : 0;

  // Locality: SITHS history is all NYC residents, so NY in-state status is already in the base rate.
  parts.local = 0;
  var stState = String(student.state || 'NY').toUpperCase();
  var isPublic = c.p && /public/i.test(c.p.control || '');
  if (isPublic && stState !== 'NY') {
    var impRes = importanceOf(c, /state residency/i, 0.6);
    if (c.p.st === stState) parts.local = MAX_SHIFT.local * impRes;
    else if (c.p.st === 'NY') parts.local = -MAX_SHIFT.local * impRes;
  }

  parts.firstGen = student.firstGen ? MAX_SHIFT.firstGen * importanceOf(c, /first generation/i, 0.3) * soft : 0;
  var legacy = (student.legacy || []).indexOf(c.u) >= 0;
  parts.legacy = legacy ? MAX_SHIFT.legacy * importanceOf(c, /alumni/i, 0.3) * soft : 0;
  var plan = String((student.plans || {})[c.u] || 'RD').toUpperCase();
  var pg = planGroup(plan);
  if (params.planED != null) parts.plan = pg === 'early' ? params.planED : (pg === 'ea' ? params.planEA : 0); // fitted on SITHS applicants
  else parts.plan = pg === 'early' ? MAX_SHIFT.ED * soft : (pg === 'ea' ? MAX_SHIFT.EA * soft : 0);
  // NOTE: race/ethnicity is intentionally never used here (SFFA v. Harvard, 2023).

  var z = 0; for (var k in parts) z += parts[k];
  var p = clamp(sigmoid(z), 0.01, 0.97);
  var bucket = (st.nationalRate !== null && st.nationalRate < 0.15) || p < 0.25 ? 'reach' : (p <= 0.65 ? 'target' : 'safety');
  var home = (num(student.lat) !== null && num(student.lon) !== null) ? { lat: student.lat, lon: student.lon } : SI_HOME;
  var miles = c.p && num(c.p.lat) !== null && num(c.p.lon) !== null ? milesBetween(home, { lat: c.p.lat, lon: c.p.lon }) : null;
  return { p: p, bucket: bucket, parts: parts, stats: st, miles: miles };
}

/* ---------- fitting & validation on pooled individual points ---------- */

function outcomeOf(res) {
  if (/accepted$/i.test(res)) return 1;     // accepted, waitlistedAccepted
  if (/denied$|unknown$/i.test(res)) return 0; // denied, waitlistedDenied, and waitlisted with no recorded admit
  return null;
}

/* Application plan groups. ED, ED2 and REA (restrictive early) share one effect: REA alone has too few SITHS
 * applicants to fit. Rolling / priority / other deadlines are fitted only so they don't bias the RD baseline. */
function planGroup(plan) {
  var p = String(plan || 'RD').toUpperCase();
  if (p === 'ED' || p === 'ED2' || p === 'REA') return 'early';
  if (p === 'EA' || p === 'EA2') return 'ea';
  if (p === 'ROLL' || p === 'OTH' || p === 'PRI') return 'other';
  return 'rd';
}
/* The college's overall admit rate gets its own weight on top of the SITHS-history blend. */
function natTerms(st) {
  return st.nationalRate !== null ? { lnat: logit(st.nationalRate), noNat: 0 } : { lnat: 0, noNat: 1 };
}

function pointRows(colleges, priorN) {
  var rows = [];
  colleges.forEach(function (c) {
    if (!c.pts || !c.pts.length) return;
    var st = collegeStats(c);
    if (st.unreliable) return; // offset would be a national rate, not SITHS history: keep out of the fit
    var off = logit(baseRate(st, priorN)), sel = selectivity(st);
    var nat = natTerms(st);
    c.pts.forEach(function (p) {
      var yv = outcomeOf(p[3]);
      if (yv === null || !(p[0] > 50)) return;
      var sat = p[1] > 0 ? p[1] : (p[2] > 0 ? ACT_TO_SAT[Math.round(p[2])] || 0 : 0);
      var pl = planGroup(p[4]);
      rows.push({ off: off, xg: p[0] - st.center, sel: sel, xs: sat ? (sat - st.satCenter) / 100 : 0, y: yv, c: c.u,
        ed: pl === 'early' ? 1 : 0, ea: pl === 'ea' ? 1 : 0, oth: pl === 'other' ? 1 : 0, lnat: nat.lnat, noNat: nat.noNat });
    });
  });
  return rows;
}

/* Logistic fit of logit p = icpt + scale*off + slope0*xg + slopeSel*xg*sel + slopeSat*xs
 *   + planED*early + planEA*ea + planOther*other + natW*logit(national rate) + noNat*[no national rate]
 * (Newton, small ridge toward the defaults). icpt/scale recalibrate the SITHS starting rate, which counts unreported
 * outcomes as denials; the plan terms are measured against RD applicants to the same college. */
function rowX(r) { return [r.xg, r.xg * r.sel, r.xs, 1, r.off, r.ed || 0, r.ea || 0, r.oth || 0, r.lnat || 0, r.noNat || 0]; }
function fitRows(rows, priorN) {
  var d0 = [DEFAULT_PARAMS.slope0, DEFAULT_PARAMS.slopeSel, DEFAULT_PARAMS.slopeSat, 0, 1, 0, 0, 0, 0, 0];
  var w = d0.slice(), lam = 1, K = d0.length;
  for (var it = 0; it < 60; it++) {
    var g = [], H = [];
    for (var a = 0; a < K; a++) { g[a] = lam * (w[a] - d0[a]); H[a] = []; for (var b = 0; b < K; b++) H[a][b] = a === b ? lam : 0; }
    rows.forEach(function (r) {
      var x = rowX(r);
      var z = 0; for (var i = 0; i < K; i++) z += w[i] * x[i];
      var pr = sigmoid(z), s = pr * (1 - pr);
      for (var i2 = 0; i2 < K; i2++) { g[i2] += (pr - r.y) * x[i2]; for (var j = 0; j < K; j++) H[i2][j] += s * x[i2] * x[j]; }
    });
    var step = solveLinear(H, g), size = 0;
    for (var k = 0; k < K; k++) { w[k] -= step[k]; size += Math.abs(step[k]); }
    if (size < 1e-7) break;
  }
  return { slope0: w[0], slopeSel: w[1], slopeSat: w[2], icpt: w[3], scale: w[4],
    planED: w[5], planEA: w[6], planOther: w[7], natW: w[8], noNat: w[9], priorN: priorN };
}

function solveLinear(A, b) {
  var n = b.length, M = A.map(function (r, i) { return r.concat([b[i]]); });
  for (var i = 0; i < n; i++) {
    var piv = i; for (var k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[piv][i])) piv = k;
    var t = M[i]; M[i] = M[piv]; M[piv] = t;
    for (var k2 = 0; k2 < n; k2++) if (k2 !== i) {
      var f = M[k2][i] / M[i][i];
      for (var j = i; j <= n; j++) M[k2][j] -= f * M[i][j];
    }
  }
  return M.map(function (r, i) { return r[n] / r[i]; });
}

/* ---------- per-college adjustment (shrunk toward the pooled model) ----------
 * For a college with enough decided SITHS points, fit z = z_pooled + a + b*xg by ridge-penalized Newton.
 * The penalties keep small samples close to the pooled model. */
var ADJ_MIN_POINTS = 15, ADJ_LAMBDA = { a: 3, b: 30 };

function fitAdjRows(rows, w) {
  var a = 0, b = 0;
  for (var it = 0; it < 40; it++) {
    var ga = ADJ_LAMBDA.a * a, gb = ADJ_LAMBDA.b * b, haa = ADJ_LAMBDA.a, hab = 0, hbb = ADJ_LAMBDA.b;
    rows.forEach(function (r) {
      var p = sigmoid(logit(rowP(r, w)) + a + b * r.xg), s = p * (1 - p);
      ga += p - r.y; gb += (p - r.y) * r.xg; haa += s; hab += s * r.xg; hbb += s * r.xg * r.xg;
    });
    var det = haa * hbb - hab * hab; if (!(det > 0)) break;
    var da = (hbb * ga - hab * gb) / det, db = (haa * gb - hab * ga) / det;
    a -= da; b -= db;
    if (Math.abs(da) + Math.abs(db) < 1e-8) break;
  }
  return { a: a, b: b, n: rows.length };
}

function collegeAdj(c, params) {
  if (c._adj && c._adjFor === params) return c._adj;
  var rows = pointRows([c], params.priorN || DEFAULT_PARAMS.priorN);
  var pos = rows.filter(function (r) { return r.y === 1; }).length;
  var adj = rows.length >= ADJ_MIN_POINTS && pos > 0 && pos < rows.length ? fitAdjRows(rows, params) : { a: 0, b: 0, n: rows.length };
  try { Object.defineProperty(c, '_adj', { value: adj, writable: true, configurable: true, enumerable: false });
        Object.defineProperty(c, '_adjFor', { value: params, writable: true, configurable: true, enumerable: false }); } catch (e) { /* frozen object: skip cache */ }
  return adj;
}

/* Within-college 5-fold check of the per-college adjustment on held-out applicants. */
function validateAdj(colleges, params) {
  var pooled = [], adjusted = [], ys = [];
  colleges.forEach(function (c) {
    var rows = pointRows([c], params.priorN || DEFAULT_PARAMS.priorN);
    if (rows.length < ADJ_MIN_POINTS) return;
    for (var f = 0; f < 5; f++) {
      var tr = rows.filter(function (r, i) { return i % 5 !== f; }), te = rows.filter(function (r, i) { return i % 5 === f; });
      var pos = tr.filter(function (r) { return r.y === 1; }).length;
      var adj = tr.length >= ADJ_MIN_POINTS && pos > 0 && pos < tr.length ? fitAdjRows(tr, params) : { a: 0, b: 0 };
      te.forEach(function (r) {
        var p0 = rowP(r, params);
        pooled.push(p0); adjusted.push(sigmoid(logit(p0) + adj.a + adj.b * r.xg)); ys.push(r.y);
      });
    }
  });
  var brier = function (arr) { return arr.reduce(function (s, p, i) { return s + (p - ys[i]) * (p - ys[i]); }, 0) / Math.max(1, arr.length); };
  return { n: ys.length, pooledBrier: brier(pooled), adjustedBrier: brier(adjusted), pooledAuc: auc(pooled, ys), adjustedAuc: auc(adjusted, ys) };
}

function fitParams(colleges, priorN) {
  priorN = priorN || DEFAULT_PARAMS.priorN;
  return fitRows(pointRows(colleges, priorN), priorN);
}

function rowP(r, w) {
  var ic = w.icpt || 0, sc = w.scale == null ? 1 : w.scale;
  return sigmoid(ic + sc * r.off + w.slope0 * r.xg + w.slopeSel * r.xg * r.sel + w.slopeSat * r.xs +
    (w.planED || 0) * (r.ed || 0) + (w.planEA || 0) * (r.ea || 0) + (w.planOther || 0) * (r.oth || 0) +
    (w.natW || 0) * (r.lnat || 0) + (w.noNat || 0) * (r.noNat || 0));
}

function auc(ps, ys) {
  var pos = [], neg = [];
  ps.forEach(function (p, i) { (ys[i] ? pos : neg).push(p); });
  if (!pos.length || !neg.length) return null;
  var wins = 0;
  pos.forEach(function (a) { neg.forEach(function (b) { wins += a > b ? 1 : (a === b ? 0.5 : 0); }); });
  return wins / (pos.length * neg.length);
}

/* 5-fold cross-validation, folds split by college so no college is in both train and test. */
function validate(colleges, params) {
  var priorN = (params && params.priorN) || DEFAULT_PARAMS.priorN;
  var rows = pointRows(colleges, priorN);
  var ids = []; rows.forEach(function (r) { if (ids.indexOf(r.c) < 0) ids.push(r.c); });
  var ps = [], ys = [], base = [];
  for (var f = 0; f < 5; f++) {
    var test = rows.filter(function (r) { return ids.indexOf(r.c) % 5 === f; });
    if (!test.length) continue;
    var train = rows.filter(function (r) { return ids.indexOf(r.c) % 5 !== f; });
    var w = train.length ? fitRows(train, priorN) : (params || DEFAULT_PARAMS);
    test.forEach(function (r) { ps.push(rowP(r, w)); ys.push(r.y); base.push(sigmoid(r.off)); });
  }
  var brier = function (arr) { return arr.reduce(function (s, p, i) { return s + (p - ys[i]) * (p - ys[i]); }, 0) / Math.max(1, arr.length); };
  // Calibration: five equal-count bins of predicted probability -> mean predicted vs observed admit rate.
  var order = ps.map(function (p, i) { return i; }).sort(function (a, b) { return ps[a] - ps[b]; });
  var bins = [];
  for (var b = 0; b < 5; b++) {
    var idx = order.slice(Math.floor(b * order.length / 5), Math.floor((b + 1) * order.length / 5));
    if (!idx.length) continue;
    var mp = idx.reduce(function (s, i) { return s + ps[i]; }, 0) / idx.length;
    var mo = idx.reduce(function (s, i) { return s + ys[i]; }, 0) / idx.length;
    bins.push({ n: idx.length, predicted: mp, observed: mo });
  }
  return { n: ps.length, brier: brier(ps), auc: auc(ps, ys), baseBrier: brier(base), baseAuc: auc(base, ys), calibration: bins };
}

/* ---------- rankings join & suggestions ---------- */

var NAME_STOP = { the: 1, of: 1, at: 1, and: 1, in: 1 };
function normName(s, keepOrder) {
  var t = String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/\bst\.?(?=\s)/g, 'saint')
    .replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/)
    .filter(function (w) { return w && !NAME_STOP[w]; });
  var uniq = []; t.forEach(function (w) { if (uniq.indexOf(w) < 0) uniq.push(w); });
  return keepOrder ? uniq.join(' ') : uniq.sort().join(' ');
}

var NICHE_SCORE = { 'A+': 12, 'A': 11, 'A minus': 10, 'B+': 9, 'B': 8, 'B minus': 7, 'C+': 6, 'C': 5, 'C minus': 4, 'D+': 3, 'D': 2 };

/* Match by exact word order first; fall back to the order-insensitive key only when that key is unambiguous
 * on both sides (so "Miami University" never picks up "University of Miami"'s rank). */
// Name variants: the full name, plus one with system suffixes ("State University of New York", "--SUNY", "CUNY",
// "Main Campus") removed, so "Binghamton University, State University of New York" meets "Binghamton University--SUNY".
function nameVariants(n) {
  var s = String(n || '');
  var stripped = s.replace(/,?\s*(the\s+)?state university of new york\b/ig, ' ').replace(/\b(the\s+)?city university of new york\b/ig, ' ')
    .replace(/[-–—,\s]*\b(SUNY|CUNY)\b[-–—,\s]*/g, ' ').replace(/[-–—,\s]*\bmain campus\b/ig, ' ').trim();
  return stripped && stripped !== s ? [s, stripped] : [s];
}

function joinRankings(colleges, niche, usnews) {
  function index(rows, nameOf) {
    var ord = {}, srt = {};
    rows.forEach(function (r) {
      nameVariants(nameOf(r)).forEach(function (v) {
        var a = normName(v, true), b = normName(v);
        if ((ord[a] = ord[a] || []).indexOf(r) < 0) ord[a].push(r);
        if ((srt[b] = srt[b] || []).indexOf(r) < 0) srt[b].push(r);
      });
    });
    return { ord: ord, srt: srt };
  }
  var collegeSorted = {};
  colleges.forEach(function (c) { nameVariants(c.n).forEach(function (v) { var k = normName(v); collegeSorted[k] = (collegeSorted[k] || 0) + 1; }); });
  function lookup(idx, c, stateOk) {
    var vs = nameVariants(c.n), i, a, b, k;
    for (i = 0; i < vs.length; i++) { a = (idx.ord[normName(vs[i], true)] || []).filter(stateOk); if (a.length === 1) return a[0]; }
    for (i = 0; i < vs.length; i++) {
      k = normName(vs[i]); b = (idx.srt[k] || []).filter(stateOk);
      if (b.length === 1 && collegeSorted[k] === 1) return b[0];
    }
    return null;
  }
  var nIdx = index(niche || [], function (r) { return r.n; });
  var uRows = [];
  ['national', 'liberalArts'].forEach(function (list) { ((usnews || {})[list] || []).forEach(function (r) { uRows.push({ name: r.name, rank: r.rank, list: list }); }); });
  var uIdx = index(uRows, function (r) { return r.name; });
  colleges.forEach(function (c) {
    var st = c.p && c.p.st;
    var hit = lookup(nIdx, c, function (r) { return st && r.st ? r.st === st : true; });
    if (hit) c.niche = { grade: hit.grade, rank: hit.rank };
    var u = lookup(uIdx, c, function () { return true; });
    if (u) c.usnews = { list: u.list, rank: u.rank };
  });
  return colleges;
}

function quality(c) {
  var q = 0;
  if (c.niche && NICHE_SCORE[c.niche.grade]) q = NICHE_SCORE[c.niche.grade];
  if (c.usnews) q = Math.max(q, 12.5 - c.usnews.rank / 25);
  if (!q && c.p && num(c.p.grad6) !== null) q = c.p.grad6 / 10;
  return q;
}

function netCostFor(c, income) {
  var net = (c.p && c.p.net) || [];
  if (num(income) !== null) {
    for (var i = 0; i < net.length; i++) {
      var lo = net[i][0] || 0, hi = net[i][1];
      if (income >= lo && (hi === null || hi === undefined || income <= hi)) return net[i][2];
    }
  }
  // Unknown income: use the highest-income band's net price (closest to sticker), else out-of-state tuition.
  if (net.length) return net[net.length - 1][2];
  return c.p ? (c.p.tuitOut || null) : null;
}

var SERVICE_ACADEMY = /\b(Military|Naval|Air Force|Coast Guard|Merchant Marine) Academy\b/i;

function suggest(student, colleges, params, filters) {
  filters = filters || {};
  var norm = normalizeStudent(student);
  var out = { reach: [], target: [], safety: [] };
  colleges.forEach(function (c) {
    var p = c.p || {};
    if (SERVICE_ACADEMY.test(c.n)) return; // need a congressional nomination — never auto-suggested
    if (filters.states && filters.states.length && filters.states.indexOf(p.st) < 0) return;
    if (filters.sizes && filters.sizes.length && filters.sizes.indexOf(p.size) < 0) return;
    if (filters.majorArea && !(p.majors || []).some(function (m) { return String(m).toLowerCase().indexOf(String(filters.majorArea).toLowerCase()) >= 0; })) return;
    var cost = netCostFor(c, student.income == null || student.income === '' ? null : num(+student.income));
    if (num(filters.maxNetCost) !== null && cost !== null && cost > filters.maxNetCost) return;
    var r = predict(student, c, params, norm);
    if (num(filters.maxMiles) !== null && r.miles !== null && r.miles > filters.maxMiles) return;
    // Rank: college quality + odds + a nudge toward colleges SITHS students actually apply to.
    var pop = Math.log(1 + r.stats.nApplied) / Math.LN10;
    out[r.bucket].push({ c: c, r: r, cost: cost, score: quality(c) + 10 * r.p + 1.5 * pop });
  });
  var lim = filters.limit || 8;
  ['reach', 'target', 'safety'].forEach(function (b) {
    out[b].sort(function (x, y) { return y.score - x.score; });
    out[b] = out[b].slice(0, lim);
  });
  return out;
}

/* ---------- tier odds ----------
 * Chance of at least one admit among the colleges on a list in each tier, treating decisions as independent:
 * 1 - product(1 - p). Real decisions are correlated (the same profile is read everywhere), so this runs high. */
var IVY_PLUS = ['Harvard University', 'Yale University', 'Princeton University', 'Columbia University', 'University of Pennsylvania',
  'Brown University', 'Dartmouth College', 'Cornell University', 'Stanford University', 'Massachusetts Institute of Technology'];
var TIERS = [
  { key: 't20', label: 'Top 20', test: function (c) { return !!(c.usnews && c.usnews.list === 'national' && c.usnews.rank <= 20); } },
  { key: 't50', label: 'Top 50', test: function (c) { return !!(c.usnews && c.usnews.list === 'national' && c.usnews.rank <= 50); } },
  { key: 't100', label: 'Top 100', test: function (c) { return !!(c.usnews && c.usnews.list === 'national' && c.usnews.rank <= 100); } },
  { key: 'ivyPlus', label: 'Ivy+ (Ivies, Stanford, MIT)', test: function (c) { return IVY_PLUS.indexOf(c.n) >= 0; } },
];
function tierChances(results) {
  return TIERS.map(function (t) {
    var miss = 1, n = 0;
    (results || []).forEach(function (x) { if (x && x.c && t.test(x.c)) { miss *= 1 - x.p; n++; } });
    return { key: t.key, label: t.label, n: n, p: n ? 1 - miss : null };
  });
}

if (typeof module !== 'undefined') module.exports = {
  tierChances: tierChances, TIERS: TIERS, IVY_PLUS: IVY_PLUS,
  normName: normName, nameVariants: nameVariants, joinRankings: joinRankings, suggest: suggest, netCostFor: netCostFor, quality: quality,
  oldScaleGrade: oldScaleGrade, oldScaleAverage: oldScaleAverage, DEFAULT_PARAMS: DEFAULT_PARAMS, IMPORTANCE: IMPORTANCE,
  normalizeStudent: normalizeStudent, apCapFor: apCapFor, ecScore: ecScore, ecPoints: ecPoints, EC_TYPES: EC_TYPES, satEquivalent: satEquivalent,
  collegeStats: collegeStats, predict: predict, planGroup: planGroup, fitParams: fitParams, validate: validate, validateAdj: validateAdj, collegeAdj: collegeAdj, milesBetween: milesBetween,
};
