/* SITHS Classroom Grades: course-average math. Pure functions, no Apps Script or browser calls, so the same file runs
 * in Apps Script (pushed as GradesMath) and in Node for tests (tests/classroom.test.mjs).
 *
 * What this relies on from the Classroom API reference (checked Dec 2026):
 *   - Course.gradebookSettings = { calculationType, displaySetting, gradeCategories[] }.
 *     calculationType: TOTAL_POINTS ("sum of grades divided by the sum of total points regardless of category")
 *                      or WEIGHTED_CATEGORIES ("weighted average by category").
 *     displaySetting:  SHOW_OVERALL_GRADE, HIDE_OVERALL_GRADE, SHOW_TEACHERS_ONLY.
 *   - GradeCategory = { id, name, weight, defaultGradeDenominator }; weight is an integer where 100% is 1,000,000
 *     (12.34% = 123400), only meaningful for WEIGHTED_CATEGORIES.
 *   - CourseWork.maxPoints: zero or unset means ungraded. CourseWork.gradeCategory is a GradeCategory object (has id),
 *     present only when the teacher picked a category.
 *   - StudentSubmission.assignedGrade: set when the teacher returns the work (draftGrade is teacher-only). Unset means
 *     no grade yet. Excused work has no grade in the API; a defensive `excused: true` check is kept anyway.
 *   - Classroom renormalizes category weights when a category has no assignments (developer guide "Grades" example:
 *     20/10/70 with no practice items becomes about 22/78).
 * Assumptions (not stated in the docs, chosen to match how Classroom appears to behave):
 *   - A category with assignments but no graded work is also left out and the other weights renormalized.
 *   - A category's average is points-based: earned points / possible points within the category.
 *   - Under WEIGHTED_CATEGORIES, work with no category (or a category not in the settings, or weight 0) is left out.
 *     If no category has graded work but uncategorized graded work exists, total points is used and flagged.
 *   - No gradebookSettings visible (older courses, or not returned to students): total points, flagged as assumed.
 */
var GradesMath = (function () {
  'use strict';

  function num(v) { return typeof v === 'number' && isFinite(v) ? v : (typeof v === 'string' && v.trim() !== '' && isFinite(+v) ? +v : null); }
  function round2(x) { return Math.round(x * 100) / 100; }

  /** True when the teacher has chosen not to show the overall grade to students. */
  function isOverallHidden(settings) {
    var d = settings && settings.displaySetting;
    return d === 'HIDE_OVERALL_GRADE' || d === 'SHOW_TEACHERS_ONLY';
  }

  /**
   * Graded items for one student in one course: [{ earned, possible, categoryId }].
   * courseWork: CourseWork[]; submissions: StudentSubmission[] (the student's own).
   */
  function gradedItems(courseWork, submissions) {
    var byId = {};
    (courseWork || []).forEach(function (w) {
      if (!w || w.id == null) return;
      if (w.state && w.state !== 'PUBLISHED') return;
      var max = num(w.maxPoints);
      if (max === null || max <= 0) return; // ungraded assignment
      byId[w.id] = { possible: max, categoryId: w.gradeCategory && w.gradeCategory.id != null ? String(w.gradeCategory.id) : null };
    });
    var seen = {}, items = [];
    (submissions || []).forEach(function (s) {
      if (!s || s.courseWorkId == null || seen[s.courseWorkId]) return;
      var w = byId[s.courseWorkId];
      if (!w) return;
      if (s.excused === true) return;
      var g = num(s.assignedGrade);
      if (g === null || g < 0) return; // not returned / not graded
      seen[s.courseWorkId] = true;
      items.push({ earned: g, possible: w.possible, categoryId: w.categoryId });
    });
    return items;
  }

  function totalPoints(items) {
    var e = 0, p = 0;
    items.forEach(function (it) { e += it.earned; p += it.possible; });
    return p > 0 ? (e / p) * 100 : null;
  }

  /**
   * One course's average for the signed-in student.
   * Returns { average: percent (2 decimals) or null, graded: items counted, method, hidden, note }.
   *   method: 'TOTAL_POINTS' | 'WEIGHTED_CATEGORIES' | 'TOTAL_POINTS_ASSUMED' (no settings visible)
   *           | 'TOTAL_POINTS_FALLBACK' (weighted, but no categorized graded work)
   */
  function courseAverage(settings, courseWork, submissions) {
    var items = gradedItems(courseWork, submissions);
    var hidden = isOverallHidden(settings);
    var calc = settings && settings.calculationType;
    var out = { average: null, graded: 0, method: 'TOTAL_POINTS', hidden: hidden, note: '' };

    if (calc === 'WEIGHTED_CATEGORIES') {
      var weights = {};
      (settings.gradeCategories || []).forEach(function (c) {
        var w = num(c && c.weight);
        if (c && c.id != null && w !== null && w > 0) weights[String(c.id)] = w / 1000000;
      });
      var cats = {};
      items.forEach(function (it) {
        if (it.categoryId === null || !weights[it.categoryId]) return;
        var c = cats[it.categoryId] || (cats[it.categoryId] = { e: 0, p: 0, n: 0 });
        c.e += it.earned; c.p += it.possible; c.n++;
      });
      var wsum = 0, acc = 0, n = 0;
      Object.keys(cats).forEach(function (id) {
        var c = cats[id];
        if (c.p <= 0) return;
        wsum += weights[id]; acc += weights[id] * (c.e / c.p); n += c.n;
      });
      if (wsum > 0) {
        out.method = 'WEIGHTED_CATEGORIES';
        out.average = round2((acc / wsum) * 100);
        out.graded = n;
        if (n < items.length) out.note = (items.length - n) + ' graded item(s) with no weighted category left out.';
        return out;
      }
      if (items.length) {
        out.method = 'TOTAL_POINTS_FALLBACK';
        out.note = 'Weighted by category, but no graded work has a category, so total points was used.';
      } else {
        out.method = 'WEIGHTED_CATEGORIES';
      }
    } else if (calc !== 'TOTAL_POINTS') {
      out.method = 'TOTAL_POINTS_ASSUMED';
    }
    var tp = totalPoints(items);
    out.average = tp === null ? null : round2(tp);
    out.graded = tp === null ? 0 : items.length;
    return out;
  }

  /** Plain mean of course averages (nulls skipped), 1 decimal, or null. */
  function overallAverage(averages) {
    var xs = (averages || []).filter(function (a) { return typeof a === 'number' && isFinite(a); });
    if (!xs.length) return null;
    var s = 0; xs.forEach(function (a) { s += a; });
    return Math.round((s / xs.length) * 10) / 10;
  }

  return { courseAverage: courseAverage, gradedItems: gradedItems, isOverallHidden: isOverallHidden, overallAverage: overallAverage };
})();

if (typeof module !== 'undefined') module.exports = GradesMath;
