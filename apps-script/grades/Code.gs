/**
 * SITHS Classroom Grades: a small Apps Script web app that reads the signed-in student's own Google Classroom grades
 * and hands a yearly average to SITHS College Odds in the URL fragment.
 *
 * Runs as the person visiting (executeAs USER_ACCESSING, access ANYONE), so every Classroom call is made with that
 * student's own read-only permission:
 *   classroom.courses.readonly          list their courses and the gradebook settings
 *   classroom.coursework.me.readonly    read published course work and their own submissions / returned grades
 * Uses the Classroom advanced service (no UrlFetchApp, so no external-request scope).
 *
 * Privacy: grades go straight back to the student's browser. Nothing is stored (no PropertiesService, no CacheService)
 * and nothing about grades is logged.
 *
 * Build + deploy from the repo:  npm run build:gas-grades  then  clasp push --force && clasp deploy  (inside dist/gas-grades)
 */

var SOFT_DEADLINE_MS = 4 * 60 * 1000; // stop reading new classes well before the 6-minute limit
var PAGE_SIZE = 100;

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('SITHS Classroom Grades')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/** Follow nextPageToken until done. fetchPage(token) returns the API response; key is the list field. */
function listAll_(fetchPage, key, maxPages) {
  var out = [], token, pages = 0;
  do {
    var res = fetchPage(token) || {};
    out = out.concat(res[key] || []);
    token = res.nextPageToken;
    pages++;
  } while (token && pages < (maxPages || 50));
  return out;
}

/**
 * Called from the page with google.script.run. Returns
 *   { courses: [{ id, name, section, average, graded, method, hidden, note, error }], partial }
 * for the student's ACTIVE courses. average is a percent or null when nothing graded is visible.
 */
function getGrades() {
  var start = Date.now();
  var courses = listAll_(function (token) {
    return Classroom.Courses.list({ studentId: 'me', courseStates: ['ACTIVE'], pageSize: PAGE_SIZE, pageToken: token });
  }, 'courses', 10);

  var out = [], partial = false;
  courses.forEach(function (c) {
    var row = { id: String(c.id), name: String(c.name || 'Untitled class'), section: String(c.section || ''),
      average: null, graded: 0, method: '', hidden: false, note: '', error: '' };
    if (Date.now() - start > SOFT_DEADLINE_MS) {
      partial = true; row.error = 'Not read (ran out of time). Reload to try again.'; out.push(row); return;
    }
    try {
      var work = listAll_(function (token) {
        return Classroom.Courses.CourseWork.list(c.id, { pageSize: PAGE_SIZE, pageToken: token });
      }, 'courseWork');
      // "-" = the student's submissions for all course work in the course, in one paged call.
      var subs = listAll_(function (token) {
        return Classroom.Courses.CourseWork.StudentSubmissions.list(c.id, '-', { userId: 'me', pageSize: PAGE_SIZE, pageToken: token });
      }, 'studentSubmissions');
      var r = GradesMath.courseAverage(c.gradebookSettings || null, work, subs);
      row.average = r.average; row.graded = r.graded; row.method = r.method; row.hidden = r.hidden; row.note = r.note;
    } catch (e) {
      // The message is about access, not grades; still, nothing is logged.
      row.error = 'Could not read this class.';
      row.hidden = GradesMath.isOverallHidden(c.gradebookSettings);
    }
    out.push(row);
  });
  out.sort(function (a, b) { return a.name.localeCompare(b.name); });
  return { courses: out, partial: partial };
}
