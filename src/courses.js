/* SITHS course catalog (2026-27 Course & Elective Guide).
 * ap: counts toward the per-grade AP cap.  adv: advanced non-AP course that adds rigor.
 * AP World 1 & 2 (grade 9) does NOT count as an AP: the exam is taken at the end of 10th grade,
 * so it counts in 10th as "AP World History A 3 & 4". */
var SITHS_COURSES = [
  // Science
  { name: 'Chemistry / Lab', grades: [9] },
  { name: 'Physics / Lab', grades: [10] },
  { name: 'Physics in Medicine', grades: [10] },
  { name: 'Medical Lab Tech', grades: [10] },
  { name: 'Biology / Lab', grades: [11] },
  { name: 'AP Biology', grades: [11, 12], ap: true },
  { name: 'AP Chemistry', grades: [11, 12], ap: true },
  { name: 'AP Physics 1', grades: [10], ap: true },
  { name: 'AP Physics 2', grades: [11, 12], ap: true },
  { name: 'AP Physics C: E&M', grades: [12], ap: true },
  { name: 'AP Environmental Science', grades: [11, 12], ap: true },
  { name: 'AP Psychology', grades: [11, 12], ap: true },
  { name: 'Forensic Science (college credit)', grades: [11, 12], adv: true },
  { name: 'Human Anatomy & Physiology', grades: [11, 12] },
  { name: 'Applied Physics', grades: [11, 12] },
  { name: 'Science Engineering Research Program (SERP)', grades: [10, 11, 12], adv: true },
  // CTE
  { name: 'Intro to STEM Engineering & Robotics', grades: [9] },
  { name: 'Introduction to Technology & Careers', grades: [9] },
  { name: 'Intro to AV Engineering & TV Studio', grades: [9] },
  { name: 'Computer Science & Engineering', grades: [9] },
  { name: 'C.A.D. / Civil Engineering & Architecture', grades: [10] },
  { name: 'AP Computer Science Principles', grades: [10, 11, 12], ap: true },
  { name: 'Electronics & Green Technology', grades: [10, 11, 12] },
  { name: 'Adv. AV Engineering & TV Studio 1', grades: [10, 11, 12] },
  { name: 'Advanced A/V 2 / 3', grades: [11, 12] },
  { name: 'Design & Fabrication', grades: [10, 11, 12] },
  { name: 'Adv. C.A.D. & Engineering', grades: [11, 12] },
  { name: 'Adv. C.A.D. - Fundamentals of Engineering', grades: [11, 12] },
  { name: 'Adv. C.A.D. - Graphic Design', grades: [11, 12] },
  { name: 'Advanced Computer Applications & Web Development', grades: [11, 12], adv: true },
  { name: 'AP Cybersecurity', grades: [11, 12], ap: true },
  { name: 'Career Financial Mgmt & Entrepreneurship (college credit)', grades: [11, 12] },
  // Math
  { name: 'Algebra I', grades: [9] },
  { name: 'Geometry', grades: [9, 10] },
  { name: 'Algebra II', grades: [9, 10, 11] },
  { name: 'AP Precalculus', grades: [10, 11, 12], ap: true },
  { name: 'Senior Calculus', grades: [12] },
  { name: 'AP Calculus AB', grades: [11, 12], ap: true },
  { name: 'AP Calculus BC', grades: [11, 12], ap: true },
  { name: 'AP Statistics', grades: [12], ap: true },
  { name: 'Multivariable Calculus', grades: [12], adv: true },
  { name: 'Math Team', grades: [9, 10, 11, 12] },
  // English
  { name: 'English 1 & 2', grades: [9] },
  { name: 'English 3 & 4', grades: [10] },
  { name: 'English 5 & 6', grades: [11] },
  { name: 'AP English Language & Composition', grades: [11], ap: true },
  { name: 'AP English Literature & Composition', grades: [12], ap: true },
  { name: 'Creative Writing (college credit)', grades: [12], adv: true },
  { name: 'Dramatic Literature', grades: [12] },
  { name: 'Publications', grades: [12] },
  { name: 'Public Speaking', grades: [12] },
  // Social studies
  { name: 'AP World History 1 & 2 (9th, exam in 10th)', grades: [9] },
  { name: 'AP World History A 3 & 4', grades: [10], ap: true },
  { name: 'AP US History', grades: [11], ap: true },
  { name: 'AP US Government & Politics', grades: [12], ap: true },
  { name: 'AP Macroeconomics', grades: [12], ap: true },
  { name: 'Participation in Government & Economics', grades: [12] },
  { name: 'College Now: Behavioral & Social Science', grades: [11, 12], adv: true },
  // Russian
  { name: 'Russian (regular track)', grades: [9, 10, 11] },
  { name: 'Russian Accelerated / Advanced Heritage', grades: [10, 11] },
  { name: 'College Level Russian (SUNY Albany / Stony Brook)', grades: [11, 12], adv: true },
  { name: 'Russian for Business', grades: [12] },
  // Arts
  { name: 'Wind Ensemble / Jazz Ensemble (audition)', grades: [9, 10, 11, 12] },
  { name: 'Band / Strings / Chamber', grades: [9, 10, 11, 12] },
  { name: 'Theater Production', grades: [11, 12] },
  // College Now / Future Ready (CUNY) — each counts as a college course
  { name: 'CUNY College Now course (KCC/CSI)', grades: [10, 11, 12], adv: true },
  { name: 'CSI Future Ready: CSC 126 Intro to CS (C++)', grades: [10, 11, 12], adv: true },
  { name: 'CSI Future Ready: CSC 140 Python Problem Solving', grades: [11, 12], adv: true },
  { name: 'CSI Future Ready: CSC 225 Web Dev', grades: [11, 12], adv: true },
  { name: 'CSI Future Ready: CSC 227 Game Programming', grades: [11, 12], adv: true },
];

/* Required courses by grade.
 * always: everyone takes these; they're implied for any grade where the student has entered a course.
 * pick:   choose exactly one (or at least one when min/max say so).
 * never:  pairs that can't be taken together in that grade. */
var SITHS_REQUIREMENTS = {
  9: {
    always: ['Russian (regular track)', 'English 1 & 2', 'Chemistry / Lab', 'AP World History 1 & 2 (9th, exam in 10th)'],
    pick: [
      { key: 'math', label: 'Math', options: ['Algebra I', 'Geometry', 'Algebra II'] },
      { key: 'intro', label: 'Intro CS or Intro AV (1 semester)', options: ['Computer Science & Engineering', 'Intro to AV Engineering & TV Studio'] },
    ],
  },
  10: {
    always: ['English 3 & 4', 'AP World History A 3 & 4'],
    pick: [
      { key: 'russian', label: 'Russian (basic or heritage advanced)', options: ['Russian (regular track)', 'Russian Accelerated / Advanced Heritage'] },
      { key: 'math', label: 'Math', options: ['Geometry', 'Algebra II', 'AP Precalculus'] },
      { key: 'physics', label: 'Physics', options: ['Physics / Lab', 'AP Physics 1'] },
    ],
    never: [['AP Physics 1', 'AP Computer Science Principles']],
  },
  11: { always: ['AP US History'] },
  12: {
    pick: [{ key: 'gov', label: 'Government (at least one)', min: 1, max: 3,
      options: ['AP US Government & Politics', 'AP Macroeconomics', 'Participation in Government & Economics'] }],
  },
};
var MATH_NEXT = { 'Algebra I': 'Geometry', 'Geometry': 'Algebra II', 'Algebra II': 'AP Precalculus' };

function courseInfo(name) {
  for (var i = 0; i < SITHS_COURSES.length; i++) if (SITHS_COURSES[i].name === name) return SITHS_COURSES[i];
  return null;
}
function requiredFor(grade) { return SITHS_REQUIREMENTS[grade] || { always: [], pick: [] }; }

/* Entered courses plus the always-required ones for every grade that has at least one entry. */
function withRequiredCourses(courses) {
  var out = (courses || []).slice(), seen = {};
  out.forEach(function (c) { seen[c.grade + '|' + c.name] = true; });
  [9, 10, 11, 12].forEach(function (g) {
    if (!out.some(function (c) { return c.grade === g; })) return;
    (requiredFor(g).always || []).forEach(function (n) {
      if (seen[g + '|' + n]) return;
      var d = courseInfo(n) || {};
      out.push({ grade: g, name: n, ap: !!d.ap, adv: !!d.adv, required: true });
      seen[g + '|' + n] = true;
    });
  });
  return out;
}

/* Plain-language problems with a schedule. Only grades with at least one entered course are checked. */
function scheduleIssues(courses) {
  var issues = [], ord = { 9: '9th', 10: '10th', 11: '11th', 12: '12th' };
  courses = courses || [];
  var inGrade = function (g) { return courses.filter(function (c) { return c.grade === g; }).map(function (c) { return c.name; }); };
  var list = function (a) { return a.length < 3 ? a.join(' or ') : a.slice(0, -1).join(', ') + ' or ' + a[a.length - 1]; };
  [9, 10, 11, 12].forEach(function (g) {
    var have = inGrade(g);
    if (!have.length) return;
    have.forEach(function (n) {
      var d = courseInfo(n);
      if (!d) issues.push(ord[g] + ' grade: "' + n + '" is not in the SITHS course guide.');
      else if (d.grades.indexOf(g) < 0) issues.push(ord[g] + ' grade: ' + n + ' is offered only in grade ' + d.grades.join('/') + '.');
    });
    var R = requiredFor(g);
    (R.pick || []).forEach(function (p) {
      var n = p.options.filter(function (o) { return have.indexOf(o) >= 0; }).length, min = p.min || 1, max = p.max || 1;
      if (n < min) issues.push(ord[g] + ' grade: pick ' + (max > 1 ? 'at least one of ' : '') + list(p.options) + '.');
      else if (n > max) issues.push(ord[g] + ' grade: take only one of ' + list(p.options) + '.');
    });
    (R.never || []).forEach(function (pair) {
      if (have.indexOf(pair[0]) >= 0 && have.indexOf(pair[1]) >= 0) issues.push(ord[g] + ' grade: ' + pair[0] + ' and ' + pair[1] + ' can\'t both be taken.');
    });
  });
  var m9 = inGrade(9).filter(function (n) { return MATH_NEXT[n]; })[0];
  var m10 = inGrade(10).filter(function (n) { return /^(Geometry|Algebra II|AP Precalculus)$/.test(n); })[0];
  if (m9 && m10 && MATH_NEXT[m9] !== m10) issues.push('10th-grade math follows 9th: after ' + m9 + ' comes ' + MATH_NEXT[m9] + '.');
  return issues;
}

if (typeof module !== 'undefined') module.exports = { SITHS_COURSES: SITHS_COURSES, SITHS_REQUIREMENTS: SITHS_REQUIREMENTS,
  courseInfo: courseInfo, requiredFor: requiredFor, withRequiredCourses: withRequiredCourses, scheduleIssues: scheduleIssues };
