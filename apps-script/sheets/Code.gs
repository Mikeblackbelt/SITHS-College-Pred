/**
 * SITHS College Odds (Sheet) - Google Sheets version of the college-admission-odds tool for
 * Staten Island Technical High School students.
 *
 * One row per student on the "Students" sheet (same columns as the dashboard's CSV import). The menu
 * "SITHS College Odds" fills "Results" (chance per college, buckets, chance of at least one admit per tier),
 * "Guidance" (list balance, early plans, test scores, improvement targets) and "Scholarships" (a web search run
 * by the dashboard server with the owner's key, so no key lives in this sheet and no student name is sent).
 * =SITHS_CHANCE(gpa, college, [sat], [plan], [gradYear]) gives one chance in a cell.
 *
 * The model (model.js, courses.js, csv.js, guidance.js, params.js) and the college data are separate files in
 * this project, built by scripts/build-gas-sheets.mjs. This file must load after them (see filePushOrder),
 * but nothing at its top level calls them, so a different order only matters for guidance.js (fixed below).
 *
 * INSTALL: npm run build:gas-sheets, then clasp push from dist/gas-sheets. Reload the spreadsheet; the
 * first menu click asks for authorization (Advanced > Go to ... (unsafe) > Allow).
 */

// --- CONFIGURATION ---
var SH_STUDENTS = 'Students';
var SH_RESULTS = 'Results';
var SH_GUIDANCE = 'Guidance';
var SH_SCHOLARSHIPS = 'Scholarships';
var SH_NETLIFY_URL = 'https://siths-college-odds.netlify.app/';
var SH_SCHOLARSHIP_URL = 'https://script.google.com/macros/s/AKfycbxKfDe3rqQb79tee41MZX_184nLgMYL-LFE4LF-TgyDshQjh8UAMyPWb601Q9kz4GG1/exec';
var SH_BUCKET_COLORS = { reach: '#f4cccc', target: '#fff2cc', safety: '#d9ead3' };
var SH_LEVEL_COLORS = { warn: '#fce5cd', good: '#d9ead3' };
var SH_RESULT_HEADER = ['Student', 'College', 'Plan', 'Chance', 'Bucket', 'SITHS admitted of applied', 'Overall admit rate', 'U.S. News rank'];
var SH_TIER_HEADER = ['Student', 'Top 20', 'Top 50', 'Top 100', 'Ivy+', 'Colleges not found', 'Notes'];
var SH_TIER_COL = SH_RESULT_HEADER.length + 2; // one blank column between the two tables
var SH_GUIDANCE_HEADER = ['Student', 'Topic', 'Level', 'Advice'];
var SH_SCHOL_HEADER = ['Student', 'Scholarship', 'Sponsor', 'Amount', 'Deadline', 'Eligibility', 'Link', 'Why it fits', 'Searched'];
var SH_PLANS = ['RD', 'ED', 'ED2', 'EA', 'EA2', 'REA', 'ROLL'];
var SH_BOROUGHS = ['Staten Island', 'Brooklyn', 'Manhattan', 'Queens', 'Bronx', 'Outside NYC'];
var SH_LEVELS = ['school', 'regional', 'city', 'state', 'national', 'international'];
// Readable headers for the Students sheet. The CSV keys (gradYear, gpa_9, ...) are still accepted as headers, so
// a sheet set up before, or a CSV pasted in, keeps working.
var SH_COLUMN_LABELS = {
  name: 'Name', gradYear: 'Class of', gpa_9: 'Grade 9 avg', gpa_10: 'Grade 10 avg', gpa_11: 'Grade 11 avg',
  gpa_12: 'Grade 12 avg', gpaCum: 'Overall avg', sat: 'SAT', act: 'ACT', state: 'State', borough: 'Borough',
  firstGen: 'First-gen', income: 'Family income', major: 'Intended major', courses: 'Courses', ecs: 'Activities',
  colleges: 'Colleges',
};
var SH_HEADER_NOTES = {
  name: 'Any label you like. It stays in this sheet and is never sent anywhere.',
  gradYear: 'Graduating class, e.g. 2027 for this year\'s seniors.',
  gpa_9: 'Yearly average for each grade, 100-point scale. Leave future years blank, or fill Overall avg instead.',
  gpaCum: 'Optional: one overall average instead of the yearly ones.',
  firstGen: 'Tick if no parent finished a four-year degree.',
  income: 'Yearly family income in dollars (optional, used for scholarships).',
  courses: 'grade:course, separated by ;  e.g. 10:AP Physics 1; 11:AP Calculus BC. Easier: SITHS College Odds > Add or edit a student.',
  ecs: 'name|role|level|years|type, separated by ;  type: activity, sport, award, publication, research, work, volunteer',
  colleges: 'College name|plan, separated by ;  plan: RD, ED, ED2, EA, EA2, REA. Names are matched loosely.',
};
var SH_EXAMPLE_PREFIX = 'EXAMPLE ';

// --- MENU SETUP ---
function onOpen() {
  // A new or old-style Students sheet is set up on open, so the columns and examples are there without a click.
  try { shAutoSetUp_(SpreadsheetApp.getActiveSpreadsheet()); } catch (e) { /* the menu still works */ }
  SpreadsheetApp.getUi().createMenu('SITHS College Odds')
    .addItem('Add or edit a student', 'menuStudentForm')
    .addItem('Calculate odds', 'calculateOdds')
    .addItem('Guidance', 'writeGuidance')
    .addItem('Find scholarships for selected row', 'menuFindScholarships')
    .addItem('Check scholarship search', 'menuCheckScholarships')
    .addSeparator()
    .addItem('Set up sheets', 'setUpSheets')
    .addItem('Add example students', 'addExampleStudents')
    .addItem('Open the web dashboard', 'openDashboards')
    .addToUi();
}

/* Set up when the Students sheet is missing, empty, or still has the CSV keys as its header. */
function shAutoSetUp_(ss) {
  var sh = ss.getSheetByName(SH_STUDENTS);
  if (sh && sh.getLastRow() > 0) {
    var head = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(function (h) { return String(h).trim(); });
    if (head.indexOf('gradYear') < 0) return; // already readable headers (or something else the user made)
  }
  setUpSheets();
}

// --- MENU ACTIONS ---

function setUpSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SH_STUDENTS) || ss.insertSheet(SH_STUDENTS, 0);
  var labels = shHeaderLabels_();
  var added = 0;
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, labels.length).setValues([labels]);
  } else {
    var head = sh.getRange(1, 1, 1, Math.max(labels.length, sh.getLastColumn())).getValues()[0];
    var keys = head.map(shHeaderKey_);
    if (keys.indexOf('gradYear') < 0) {
      if (head.some(function (v) { return String(v).trim() !== ''; })) sh.insertRowBefore(1); // keep what is there
      sh.getRange(1, 1, 1, labels.length).setValues([labels]);
    } else {
      // Known columns get their readable label in place; data and any extra columns stay where they are.
      var relabeled = head.map(function (h, i) { return SH_COLUMN_LABELS[keys[i]] || h; });
      sh.getRange(1, 1, 1, relabeled.length).setValues([relabeled]);
    }
  }
  if (sh.getLastRow() === 1) added = shAppendExamples_(sh);
  shFormatStudents_(sh);
  [SH_RESULTS, SH_GUIDANCE].forEach(function (n) { if (!ss.getSheetByName(n)) ss.insertSheet(n); });
  ss.setActiveSheet(sh);
  SpreadsheetApp.flush();
  ss.toast(added ? 'Added ' + added + ' made-up example students. Add your own with "Add or edit a student", then use Calculate odds.'
    : 'Sheets are ready. Existing student rows were kept.', 'SITHS College Odds', 8);
}

function addExampleStudents() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SH_STUDENTS);
  if (!sh || sh.getLastRow() === 0) { setUpSheets(); return; }
  var n = shAppendExamples_(sh);
  shFormatStudents_(sh);
  ss.setActiveSheet(sh);
  ss.toast(n ? 'Added ' + n + ' made-up example students.' : 'The example students are already there.', 'SITHS College Odds', 6);
}

/* Append the example students that are not on the sheet yet (matched by name). Returns how many were added. */
function shAppendExamples_(sh) {
  var lastCol = Math.max(sh.getLastColumn(), CSV_COLUMNS.length);
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  var nameCol = header.map(shHeaderKey_).indexOf('name');
  var have = {};
  if (nameCol >= 0 && sh.getLastRow() > 1) {
    sh.getRange(2, nameCol + 1, sh.getLastRow() - 1, 1).getValues().forEach(function (r) { have[String(r[0]).trim()] = true; });
  }
  var rows = shExampleRows_(new Date()).filter(function (r) { return !have[r[0]]; }).map(function (r) { return shAlignRow_(r, header); });
  if (!rows.length) return 0;
  var start = sh.getLastRow() + 1;
  shEnsureSize_(sh, start + rows.length - 1, rows[0].length);
  var range = sh.getRange(start, 1, rows.length, rows[0].length);
  range.setValues(rows);
  range.setBackground('#f3f3f3').setFontStyle('italic');
  sh.getRange(start, 1).setNote('Made-up example students. Replace them with real students or delete the rows.');
  return rows.length;
}

/* Header style, notes, column widths and input checks (dropdowns, number ranges, a checkbox) on the Students sheet. */
function shFormatStudents_(sh) {
  var lastCol = sh.getLastColumn();
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  var keys = header.map(shHeaderKey_);
  sh.getRange(1, 1, 1, lastCol).setFontWeight('bold').setBackground('#cfe2f3').setVerticalAlignment('middle').setWrap(true);
  sh.setFrozenRows(1);
  if (keys.indexOf('name') === 0) sh.setFrozenColumns(1);
  var n = Math.max(sh.getMaxRows() - 1, 1);
  var col = function (k) { var i = keys.indexOf(k); return i < 0 ? null : sh.getRange(2, i + 1, n, 1); };
  var dv = function () { return SpreadsheetApp.newDataValidation().setAllowInvalid(false); };
  var num = function (k, lo, hi, help) { var r = col(k); if (r) r.setDataValidation(dv().requireNumberBetween(lo, hi).setHelpText(help).build()); };
  keys.forEach(function (k, i) {
    var note = SH_HEADER_NOTES[k] || (/^gpa_1[012]$/.test(k) ? SH_HEADER_NOTES.gpa_9 : '');
    if (note) sh.getRange(1, i + 1).setNote(note);
    var w = { name: 170, courses: 320, ecs: 320, colleges: 320, major: 170, borough: 115, income: 105 }[k] || (k ? 85 : 0);
    if (w) sh.setColumnWidth(i + 1, w);
  });
  var years = shClassYears_(new Date()).map(function (x) { return x.year; });
  var gy = col('gradYear');
  if (gy) gy.setDataValidation(dv().requireNumberBetween(2020, 2040).setHelpText('Graduating class, e.g. ' + years[0] + ' for this year\'s seniors.').build());
  ['gpa_9', 'gpa_10', 'gpa_11', 'gpa_12', 'gpaCum'].forEach(function (k) { num(k, 50, 105, 'Average on the 100-point scale (50-105). Leave blank if there is none yet.'); });
  num('sat', 400, 1600, 'SAT total, 400-1600.');
  num('act', 1, 36, 'ACT composite, 1-36.');
  num('income', 0, 100000000, 'Yearly family income in dollars.');
  var b = col('borough');
  if (b) b.setDataValidation(dv().requireValueInList(SH_BOROUGHS, true).build());
  var fg = col('firstGen');
  if (fg) {
    // A yes/no dropdown, not a checkbox: checkboxes put FALSE in every empty row, which would read as student rows.
    var used = Math.max(sh.getLastRow() - 1, 0);
    if (used) {
      var cells = sh.getRange(2, keys.indexOf('firstGen') + 1, used, 1);
      cells.setValues(cells.getValues().map(function (r) {
        var v = r[0], s = String(v).trim();
        return [v === true || /^(1|y|yes|true)$/i.test(s) ? 'yes' : v === false || /^(0|n|no|false)$/i.test(s) ? 'no' : s];
      }));
    }
    fg.setDataValidation(dv().requireValueInList(['yes', 'no'], true).build());
  }
  ['courses', 'ecs', 'colleges'].forEach(function (k) { var r = col(k); if (r) r.setWrap(true); });
}

function calculateOdds() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var data = shReadStudents_(ss);
  if (!data) return;
  var entries = shComputeEntries_(data.header, data.rows, shIndex_(true), shParams_());
  var table = shResultsTables_(entries);
  var sh = ss.getSheetByName(SH_RESULTS) || ss.insertSheet(SH_RESULTS);
  sh.clear();
  sh.setConditionalFormatRules([]);
  var main = table.main, tiers = table.tiers;
  shEnsureSize_(sh, Math.max(main.length, tiers.length), SH_TIER_COL + tiers[0].length - 1);
  sh.getRange(1, 1, main.length, main[0].length).setValues(main);
  sh.getRange(1, SH_TIER_COL, tiers.length, tiers[0].length).setValues(tiers);
  sh.getRange(1, 1, 1, main[0].length).setFontWeight('bold').setBackground('#cfe2f3');
  sh.getRange(1, SH_TIER_COL, 1, tiers[0].length).setFontWeight('bold').setBackground('#d9d2e9');
  sh.setFrozenRows(1);
  if (main.length > 1) {
    sh.getRange(2, 4, main.length - 1, 1).setNumberFormat('0%');
    sh.getRange(2, 7, main.length - 1, 1).setNumberFormat('0%');
    var bucketRange = sh.getRange(2, 5, main.length - 1, 1);
    sh.setConditionalFormatRules(Object.keys(SH_BUCKET_COLORS).map(function (b) {
      return SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(b).setBackground(SH_BUCKET_COLORS[b]).setRanges([bucketRange]).build();
    }));
  }
  if (tiers.length > 1) sh.getRange(2, SH_TIER_COL + 1, tiers.length - 1, 4).setNumberFormat('0%');
  sh.autoResizeColumns(1, SH_TIER_COL + tiers[0].length - 1);
  SpreadsheetApp.flush();
  ss.toast(shSummary_(entries), 'Odds calculated', 10);
}

function writeGuidance() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var data = shReadStudents_(ss);
  if (!data) return;
  var params = shParams_();
  var entries = shComputeEntries_(data.header, data.rows, shIndex_(true), params);
  var rows = [SH_GUIDANCE_HEADER];
  entries.forEach(function (e) { rows = rows.concat(shGuidanceRows_(e, params, new Date())); });
  var sh = ss.getSheetByName(SH_GUIDANCE) || ss.insertSheet(SH_GUIDANCE);
  sh.clear();
  sh.setConditionalFormatRules([]);
  shEnsureSize_(sh, rows.length, rows[0].length);
  sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
  sh.getRange(1, 1, 1, rows[0].length).setFontWeight('bold').setBackground('#cfe2f3');
  sh.setFrozenRows(1);
  if (rows.length > 1) {
    var levelRange = sh.getRange(2, 3, rows.length - 1, 1);
    sh.setConditionalFormatRules(Object.keys(SH_LEVEL_COLORS).map(function (k) {
      return SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(k).setBackground(SH_LEVEL_COLORS[k]).setRanges([levelRange]).build();
    }));
    sh.getRange(2, 4, rows.length - 1, 1).setWrap(true);
  }
  sh.setColumnWidth(1, 200); sh.setColumnWidth(2, 130); sh.setColumnWidth(3, 60); sh.setColumnWidth(4, 700);
  SpreadsheetApp.flush();
  ss.toast('Wrote ' + (rows.length - 1) + ' guidance rows for ' + entries.filter(function (e) { return e.student; }).length + ' students.', 'Guidance', 6);
}

/* Scholarship search in two steps, so nothing waits on one long request:
 *   1. The menu saves a job (document properties) and schedules a one-off background trigger. It returns at once.
 *   2. The trigger (runScholarshipJobs, up to 6 minutes) calls the dashboard server and writes the results.
 * A small dialog checks every few seconds; it can be closed and "Check scholarship search" asked later. */
var SH_JOB_PREFIX = 'scholJob:';
var SH_JOB_HANDLER = 'runScholarshipJobs';

function menuFindScholarships() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getActiveSheet();
  var ui = SpreadsheetApp.getUi();
  if (sh.getName() !== SH_STUDENTS) { ui.alert('Click a student row on the "' + SH_STUDENTS + '" sheet first.'); return; }
  var row = sh.getActiveRange().getRow();
  if (row < 2 || row > sh.getLastRow()) { ui.alert('Click a student row (not the header) on the "' + SH_STUDENTS + '" sheet first.'); return; }
  var job;
  try { job = shStartScholarshipJob_(ss, row); } catch (err) { ui.alert(String(err && err.message || err)); return; }
  shShowJobProgress_(job.id, job.label);
}

/* Step 1: build the payload now (so later edits to the row don't matter), save the job, schedule the trigger. */
function shStartScholarshipJob_(ss, row) {
  var sh = ss.getSheetByName(SH_STUDENTS);
  var lastCol = sh.getLastColumn();
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  var values = sh.getRange(row, 1, 1, lastCol).getValues()[0];
  var e = shComputeEntries_(header, [values], shIndex_(true), shParams_(), row)[0];
  if (!e || !e.student) throw new Error(e && e.errors.length ? e.errors.join(' ') : 'That row has no student.');
  var job = { id: Utilities.getUuid().slice(0, 8), label: e.label, status: 'queued', created: Date.now(),
    payload: shScholarshipPayload_(e.student, e.results.map(function (x) { return x.c.n; })) };
  var props = PropertiesService.getDocumentProperties();
  props.setProperty(SH_JOB_PREFIX + job.id, JSON.stringify(job));
  props.setProperty('scholLatest', job.id);
  var when = Utilities.formatDate(new Date(), 'America/New_York', 'yyyy-MM-dd HH:mm');
  shReplaceScholarshipRows_(ss, e.label, [shScholarshipRows_(e.label, [], when, 'Searching... results appear here in about 2 minutes.')[0]]);
  shEnsureJobTrigger_();
  SpreadsheetApp.flush();
  return job;
}

function shEnsureJobTrigger_() {
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === SH_JOB_HANDLER; });
  if (!has) ScriptApp.newTrigger(SH_JOB_HANDLER).timeBased().after(1000).create();
}

function shJobs_(props) {
  var all = props.getProperties(), jobs = [];
  Object.keys(all).forEach(function (k) {
    if (k.indexOf(SH_JOB_PREFIX) !== 0) return;
    try { jobs.push(JSON.parse(all[k])); } catch (e) { props.deleteProperty(k); }
  });
  return jobs.sort(function (a, b) { return a.created - b.created; });
}

/** Step 2, run by the background trigger (must stay public). Runs every queued search, then removes its trigger. */
function runScholarshipJobs() {
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(5000)) return; // another run is already working through the queue
  var props = PropertiesService.getDocumentProperties();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  try {
    var started = Date.now();
    shJobs_(props).forEach(function (job) {
      if (job.status === 'done' || job.status === 'error') {
        if (Date.now() - job.created > 24 * 3600 * 1000) props.deleteProperty(SH_JOB_PREFIX + job.id); // tidy old jobs
        return;
      }
      if (Date.now() - started > 4 * 60 * 1000) return; // leave the rest for the next run
      job.status = 'running'; job.startedAt = Date.now();
      props.setProperty(SH_JOB_PREFIX + job.id, JSON.stringify(job));
      try {
        var res = UrlFetchApp.fetch(SH_SCHOLARSHIP_URL, {
          method: 'post', contentType: 'text/plain', payload: JSON.stringify(job.payload),
          followRedirects: true, muteHttpExceptions: true,
        });
        var out = shParseScholarshipReply_(res.getResponseCode(), res.getContentText());
        var when = Utilities.formatDate(new Date(), 'America/New_York', 'yyyy-MM-dd');
        shReplaceScholarshipRows_(ss, job.label, shScholarshipRows_(job.label, out.items, when, out.note));
        job.status = 'done';
        job.message = out.items.length ? 'Found ' + out.items.length + ' scholarship' + (out.items.length === 1 ? '' : 's') + ' for ' + job.label + '. See the Scholarships sheet.' : (out.note || 'No scholarships found.');
      } catch (err) {
        job.status = 'error';
        job.message = 'The search failed: ' + String(err && err.message || err).slice(0, 300);
        var when2 = Utilities.formatDate(new Date(), 'America/New_York', 'yyyy-MM-dd');
        shReplaceScholarshipRows_(ss, job.label, [shScholarshipRows_(job.label, [], when2, job.message)[0]]);
      }
      delete job.payload; // nothing personal kept once finished
      props.setProperty(SH_JOB_PREFIX + job.id, JSON.stringify(job));
      SpreadsheetApp.flush();
    });
    var pending = shJobs_(props).some(function (j) { return j.status === 'queued'; });
    ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === SH_JOB_HANDLER) ScriptApp.deleteTrigger(t); });
    if (pending) ScriptApp.newTrigger(SH_JOB_HANDLER).timeBased().after(1000).create();
  } finally { lock.releaseLock(); }
}

/** Polled by the progress dialog (must stay public). */
function checkScholarshipJob(id) {
  var props = PropertiesService.getDocumentProperties();
  var raw = props.getProperty(SH_JOB_PREFIX + String(id || props.getProperty('scholLatest') || ''));
  if (!raw) return { status: 'missing', message: 'No scholarship search found. Run "Find scholarships for selected row".' };
  var job = JSON.parse(raw);
  // Self-heal: a job still queued after 3 minutes with no trigger gets a new one.
  if (job.status === 'queued' && Date.now() - job.created > 3 * 60 * 1000) shEnsureJobTrigger_();
  var waited = Math.round((Date.now() - job.created) / 1000);
  return { status: job.status, label: job.label, waited: waited,
    message: job.message || (job.status === 'running' ? 'Searching the web for ' + job.label + '...' : 'Waiting for Google to start the search...') };
}

function menuCheckScholarships() {
  var r = checkScholarshipJob('');
  SpreadsheetApp.getUi().alert('Scholarship search', (r.label ? r.label + ': ' : '') + r.message, SpreadsheetApp.getUi().ButtonSet.OK);
}

/* Dialog that polls checkScholarshipJob every 8 seconds; closing it doesn't stop the search. */
function shShowJobProgress_(id, label) {
  var html = HtmlService.createHtmlOutput(
    '<style>body{font-family:Arial,sans-serif;margin:0;padding:18px;box-sizing:border-box;font-size:14px;color:#333}' +
    '.spinner{width:30px;height:30px;border:4px solid #e0e0e0;border-top:4px solid #1a73e8;border-radius:50%;animation:spin .8s linear infinite;margin:0 auto 12px}' +
    '@keyframes spin{to{transform:rotate(360deg)}}@media (prefers-reduced-motion:reduce){.spinner{animation:none}}' +
    '#msg{text-align:center}.done{color:#1e8e3e;font-weight:600}.error{color:#d93025;font-weight:600}.small{color:#666;font-size:12px;text-align:center;margin-top:10px}</style>' +
    '<div class="spinner" id="sp"></div><div id="msg"></div><div class="small">You can close this. The search keeps running and results land in the Scholarships sheet. ' +
    'To check later: SITHS College Odds menu, Check scholarship search.</div>' +
    '<script>var ID=' + JSON.stringify(String(id)) + ';var m=document.getElementById("msg");m.innerText=' + JSON.stringify('Started a search for ' + label + '. No name is sent.') + ';' +
    'function stop(cls,t){document.getElementById("sp").style.display="none";m.className=cls;m.innerText=t;}' +
    'function poll(){google.script.run.withSuccessHandler(function(r){' +
    'if(r.status==="done"){stop("done",r.message);setTimeout(function(){google.script.host.close();},4000);return;}' +
    'if(r.status==="error"||r.status==="missing"){stop("error",r.message);return;}' +
    'm.innerText=r.message+" ("+r.waited+" s)";if(r.waited<480)setTimeout(poll,8000);else stop("error","Still not finished after 8 minutes. Check again later from the menu.");})' +
    '.withFailureHandler(function(e){setTimeout(poll,15000);}).checkScholarshipJob(ID);}setTimeout(poll,4000);</script>'
  ).setWidth(380).setHeight(210);
  SpreadsheetApp.getUi().showModalDialog(html, 'Finding scholarships...');
}

function openDashboards() {
  var html = HtmlService.createHtmlOutput(
    '<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.7">' +
    '<p>The full dashboard: what-if sliders, suggestions, charts.</p>' +
    '<p><a href="' + SH_NETLIFY_URL + '" target="_blank" rel="noopener">SITHS College Odds (website)</a><br>' +
    '<a href="' + SH_SCHOLARSHIP_URL + '" target="_blank" rel="noopener">SITHS College Odds (Google Apps Script version)</a></p>' +
    '<p style="color:#666;font-size:12px">Student entries on the website stay in your browser.</p></div>'
  ).setWidth(380).setHeight(190);
  SpreadsheetApp.getUi().showModalDialog(html, 'Open the web dashboard');
}

// --- STUDENT FORM (sidebar) ---
// The form writes one Students row. Everything stays in this spreadsheet; nothing is sent anywhere.

function menuStudentForm() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss.getSheetByName(SH_STUDENTS) || ss.getSheetByName(SH_STUDENTS).getLastRow() === 0) setUpSheets();
  var html = HtmlService.createHtmlOutputFromFile('Sidebar').setTitle('Add or edit a student');
  SpreadsheetApp.getUi().showSidebar(html);
}

/** Lists for the form, plus the selected student if a student row is selected (called by the sidebar). */
function sidebarData() {
  var out = shSidebarCatalog_(shIndex_(false).list, new Date());
  var sel = sidebarLoadSelected();
  out.selected = sel && sel.form ? sel : null;
  return out;
}

/** The student on the selected row of the Students sheet, as form values (called by the sidebar). */
function sidebarLoadSelected() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getActiveSheet();
  if (!sh || sh.getName() !== SH_STUDENTS) return { error: 'Click a student row on the "' + SH_STUDENTS + '" sheet first.' };
  var row = sh.getActiveRange().getRow();
  if (row < 2 || row > sh.getLastRow()) return { error: 'Click a student row (not the header) first.' };
  var lastCol = sh.getLastColumn();
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  var values = sh.getRange(row, 1, 1, lastCol).getValues()[0];
  var p = shRowToStudent_(header, values, row);
  if (!p.student) return { error: p.errors.join(' ') || 'Row ' + row + ' has no student.' };
  var nameAt = header.map(shHeaderKey_).indexOf('name');
  var name = nameAt >= 0 ? String(values[nameAt] == null ? '' : values[nameAt]).trim() : '';
  return { row: row, name: name, form: shStudentToForm_(p.student, name) };
}

/** Save the form as a new row (target null) or over target.row, after checking it with the CSV rules. */
function sidebarSaveStudent(form, target) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SH_STUDENTS);
  if (!sh || sh.getLastRow() === 0) { setUpSheets(); sh = ss.getSheetByName(SH_STUDENTS); }
  var lock = LockService.getDocumentLock();
  lock.waitLock(10000);
  try {
    var lastCol = Math.max(sh.getLastColumn(), 1);
    var header = sh.getRange(1, 1, 1, lastCol).getValues()[0];
    var keys = header.map(shHeaderKey_);
    var missing = CSV_COLUMNS.filter(function (k) { return keys.indexOf(k) < 0; });
    if (missing.length) { // add any missing standard column at the end, so nothing from the form is lost
      sh.getRange(1, lastCol + 1, 1, missing.length).setValues([missing.map(function (k) { return SH_COLUMN_LABELS[k] || k; })]);
      lastCol += missing.length;
      header = header.concat(missing.map(function (k) { return SH_COLUMN_LABELS[k] || k; }));
      keys = keys.concat(missing);
    }
    var rowVals = shFormToRow_(form);
    var row;
    if (target && target.row) {
      row = Math.round(+target.row);
      var nameAt = keys.indexOf('name');
      var now = row >= 2 && row <= sh.getLastRow() && nameAt >= 0 ? String(sh.getRange(row, nameAt + 1).getValue()).trim() : null;
      if (now === null || now !== String(target.name == null ? '' : target.name).trim()) {
        throw new Error('Row ' + target.row + ' changed since it was loaded. Select the student again and click "Load selected row", or save as new.');
      }
    } else {
      row = sh.getLastRow() + 1;
    }
    var p = shRowToStudent_(CSV_COLUMNS, rowVals, row);
    if (!p.student) throw new Error(p.errors.join(' ').replace(/ — row skipped\./g, '.') || 'Check the form.');
    var old = row <= sh.getLastRow() ? sh.getRange(row, 1, 1, lastCol).getValues()[0] : header.map(function () { return ''; });
    var cells = keys.map(function (k, i) {
      var j = CSV_COLUMNS.indexOf(k);
      return j < 0 ? old[i] : shSafe_(rowVals[j]); // extra columns (race, notes, ...) are kept as they were
    });
    shEnsureSize_(sh, row, lastCol);
    var range = sh.getRange(row, 1, 1, lastCol);
    range.setValues([cells]);
    range.setBackground(null).setFontStyle('normal');
    SpreadsheetApp.flush();
    var notes = [];
    var m = shResolveColleges_(p.student, shIndex_(false));
    if (m.unmatched.length) notes.push('Not in the college list (check spelling): ' + m.unmatched.join('; ') + '.');
    notes = notes.concat(scheduleIssues(p.student.courses || []));
    return { row: row, name: String(rowVals[0]), label: p.label, notes: notes };
  } finally { lock.releaseLock(); }
}

// --- CUSTOM FUNCTION ---

/**
 * Chance of admission (0 to 1) for a SITHS student with this cumulative GPA, using the same model as the dashboard.
 *
 * @param {number} gpa Cumulative GPA on the 100-point scale (grades 9-11). A range works too.
 * @param {string} college College name, matched loosely ("Binghamton University" works).
 * @param {number} [sat] SAT score (optional).
 * @param {string} [plan] RD (default), ED, ED2, EA, EA2 or REA.
 * @param {number} [gradYear] Graduating class (default: this school year's seniors).
 * @return {number} The chance from 0 to 1 (format the cell as %), or a message if the college is not found.
 * @customfunction
 */
function SITHS_CHANCE(gpa, college, sat, plan, gradYear) {
  if (Array.isArray(gpa)) return gpa.map(function (r) { return r.map(function (g) { return SITHS_CHANCE(g, college, sat, plan, gradYear); }); });
  if (Array.isArray(college)) return college.map(function (r) { return r.map(function (c) { return SITHS_CHANCE(gpa, c, sat, plan, gradYear); }); });
  return shChanceOne_(shIndex_(false), shParams_(), gpa, college, sat, plan, gradYear, new Date());
}

// --- PURE HELPERS (no Apps Script services; tested in Node) ---

var SH_INDEX_ = null;   // name index over COLLEGES, built on first use in each execution
var SH_JOINED_ = false; // U.S. News / Niche joined onto COLLEGES

function shParams_() {
  return (typeof FITTED_PARAMS !== 'undefined' && FITTED_PARAMS) || DEFAULT_PARAMS;
}

/* guidance.js reads model functions into globals when it loads. If it loaded before model.js, fill them now. */
function shFixGuidanceGlobals_() {
  if (typeof G_MODEL !== 'undefined' && (!G_MODEL || typeof G_MODEL.predict !== 'function')) {
    G_MODEL = { predict: predict, normalizeStudent: normalizeStudent, collegeStats: collegeStats, apCapFor: apCapFor, ecScore: ecScore, satEquivalent: satEquivalent };
  }
  if (typeof G_KEY !== 'function') G_KEY = gradeKey; // declared by guidance.js, undefined if it loaded first
  if (typeof G_COURSES !== 'undefined' && (!G_COURSES || typeof G_COURSES.withRequiredCourses !== 'function')) {
    G_COURSES = { SITHS_COURSES: SITHS_COURSES, withRequiredCourses: withRequiredCourses };
  }
}

/* The college list with a name index. withRankings joins U.S. News / Niche (Results needs the ranks; the custom
 * function doesn't, so it skips that work). */
function shIndex_(withRankings) {
  shFixGuidanceGlobals_();
  var raw = typeof COLLEGES !== 'undefined' ? COLLEGES : [];
  if (withRankings && !SH_JOINED_) {
    joinRankings(raw, typeof NICHE !== 'undefined' ? NICHE : [], typeof USNEWS !== 'undefined' ? USNEWS : null);
    SH_JOINED_ = true;
  }
  if (!SH_INDEX_ || SH_INDEX_.list !== raw || SH_INDEX_.size !== raw.length) SH_INDEX_ = shBuildIndex_(raw);
  return SH_INDEX_;
}

/* Same lookup tables as the dashboard (src/ui.js). */
function shBuildIndex_(colleges) {
  var byName = {}, byLoose = {}, byU = {};
  colleges.forEach(function (c) {
    byU[c.u] = c;
    byName[String(c.n).toLowerCase()] = c;
    nameVariants(c.n).forEach(function (v) { var k = normName(v); (byLoose[k] = byLoose[k] || []).push(c); });
  });
  return { list: colleges, size: colleges.length, byName: byName, byLoose: byLoose, byU: byU };
}

/* Exact (case-insensitive) name first, then a unique hit on the loose key of any name variant. Same as findCollege() in ui.js. */
function shFindCollege_(idx, name) {
  var s = String(name == null ? '' : name).trim();
  if (!s) return null;
  if (Object.prototype.hasOwnProperty.call(idx.byName, s.toLowerCase())) return idx.byName[s.toLowerCase()];
  var vs = nameVariants(s);
  for (var i = 0; i < vs.length; i++) {
    var k = normName(vs[i]);
    var hits = (Object.prototype.hasOwnProperty.call(idx.byLoose, k) ? idx.byLoose[k] : []).filter(function (c, j, a) { return a.indexOf(c) === j; });
    if (hits.length === 1) return hits[0];
  }
  return null;
}

/* Text for a cell: setValues would run anything starting with = + - @ as a formula. */
function shSafe_(v) {
  if (v == null) return '';
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  var s = String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, 5000);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

/* =HYPERLINK for http(s) URLs only; anything else becomes plain text. */
function shHyperlink_(url, label) {
  var u = String(url == null ? '' : url).trim();
  if (!/^https?:\/\/[^\s"<>\\]+$/i.test(u) || u.length > 1500) return shSafe_(u);
  var l = String(label == null || label === '' ? u : label).replace(/[\u0000-\u001F]+/g, ' ').slice(0, 100);
  return '=HYPERLINK("' + u.replace(/"/g, '""') + '","' + l.replace(/"/g, '""') + '")';
}

function shCsvQuote_(v) {
  var s = v == null ? '' : String(v);
  return '"' + s.replace(/"/g, '""') + '"';
}

/* A header cell -> its CSV key: the key itself (any case) or its readable label; anything else is returned trimmed. */
function shHeaderKey_(h) {
  var s = String(h == null ? '' : h).trim(), low = s.toLowerCase();
  for (var i = 0; i < CSV_COLUMNS.length; i++) {
    var k = CSV_COLUMNS[i];
    if (low === k.toLowerCase() || low === String(SH_COLUMN_LABELS[k] || '').toLowerCase()) return k;
  }
  return s;
}

function shHeaderLabels_() { return CSV_COLUMNS.map(function (k) { return SH_COLUMN_LABELS[k] || k; }); }

/* The four classes in school now, seniors first. The school year starts in July (as in guidance.js). */
function shClassYears_(today) {
  var d = today || new Date();
  var senior = d.getMonth() >= 6 ? d.getFullYear() + 1 : d.getFullYear();
  var names = ['seniors', 'juniors', 'sophomores', 'freshmen'];
  return names.map(function (n, i) { return { year: senior + i, grade: 12 - i, label: 'Class of ' + (senior + i) + ' (' + n + ')' }; });
}

/* Made-up example students, one per grade, in CSV_COLUMNS order. Years follow the current school year. */
function shExampleRows_(today) {
  var y = shClassYears_(today).map(function (c) { return c.year; });
  return [
    [SH_EXAMPLE_PREFIX + 'A (senior, made up)', y[0], 95.2, 96.1, 94.8, '', '', 1510, '', 'NY', 'Staten Island', 'no', 90000, 'Engineering',
      '9:Geometry; 9:Computer Science & Engineering; 10:Algebra II; 10:AP Physics 1; 10:AP World History A 3 & 4; 10:Russian Accelerated / Advanced Heritage; 11:AP US History; 11:AP Calculus BC; 11:AP Chemistry',
      'Robotics Team|captain|state|3|activity; NYC Science and Engineering Fair|finalist|regional||award; Microplastics in Staten Island waterways|assistant|regional|2|research; Hospital volunteer|member|school|2|volunteer',
      'Cornell University|ED; Binghamton University|RD; Stony Brook University|RD; Rensselaer Polytechnic Institute|EA'],
    [SH_EXAMPLE_PREFIX + 'B (junior, made up)', y[1], 92.5, 93.0, '', '', '', '', '', 'NY', 'Brooklyn', 'yes', 40000, 'Biology',
      '9:Algebra I; 9:Intro to AV Engineering & TV Studio; 10:Geometry; 10:Russian (regular track); 10:Physics / Lab; 10:AP World History A 3 & 4; 10:AP Computer Science Principles; 11:AP US History; 11:AP Biology',
      'Key Club|officer|school|2|activity; Track|member|regional|2|sport; Op-ed in the school newspaper|lead author|school||publication',
      'Hunter College|RD; Macaulay Honors College|RD; Binghamton University|EA'],
    [SH_EXAMPLE_PREFIX + 'C (sophomore, made up)', y[2], 94.0, '', '', '', '', '', '', 'NY', 'Staten Island', 'no', '', 'Computer Science',
      '9:Geometry; 9:Computer Science & Engineering; 10:Algebra II; 10:Physics / Lab; 10:AP Computer Science Principles; 10:AP World History A 3 & 4; 10:Russian (regular track)',
      'Math Team|member|city|1|activity; Coding club|founder|school|1|activity',
      'New York University|RD; Stony Brook University|EA; Rutgers University-New Brunswick|EA'],
    [SH_EXAMPLE_PREFIX + 'D (freshman, made up)', y[3], 93.5, '', '', '', '', '', '', 'NY', 'Queens', 'no', '', '',
      '9:Algebra II; 9:Intro to AV Engineering & TV Studio',
      'Debate|member|school|1|activity',
      'Columbia University|RD; Fordham University|EA'],
  ];
}

/* A row in CSV_COLUMNS order -> cells under the sheet's header (readable labels or keys). Unknown columns get ''. */
function shAlignRow_(row, header) {
  return (header || CSV_COLUMNS).map(function (h) { var i = CSV_COLUMNS.indexOf(shHeaderKey_(h)); return i >= 0 ? row[i] : ''; });
}

/* Text from the form: no control characters, trimmed, capped. inList also drops ; and | (the list separators). */
function shFormText_(v, max, inList) {
  var s = String(v == null ? '' : v).replace(/[\u0000-\u001F\u007F]+/g, ' ');
  if (inList) s = s.replace(/[;|]+/g, ',');
  return s.replace(/\s+/g, ' ').trim().slice(0, max || 120);
}

function shFormNum_(v) {
  if (v === '' || v == null) return '';
  var n = +v;
  return isFinite(n) ? n : String(v).slice(0, 20); // left as text so the CSV rules report it
}

/* The sidebar form -> a row in CSV_COLUMNS order (the same text the sheet holds). */
function shFormToRow_(f) {
  f = f || {};
  var gpa = f.gpa || {};
  var courses = (Array.isArray(f.courses) ? f.courses : []).filter(function (c) {
    return c && [9, 10, 11, 12].indexOf(+c.grade) >= 0 && shFormText_(c.name, 100, true);
  }).slice(0, 80).map(function (c) { return +c.grade + ':' + shFormText_(c.name, 100, true); });
  var seen = {};
  courses = courses.filter(function (c) { if (seen[c]) return false; seen[c] = true; return true; });
  var ecs = (Array.isArray(f.ecs) ? f.ecs : []).filter(function (e) { return e && shFormText_(e.name, 100, true); }).slice(0, 30).map(function (e) {
    var type = EC_TYPES[e.type] ? e.type : 'activity';
    var role = EC_TYPES[type].roles.indexOf(e.role) >= 0 ? e.role : EC_TYPES[type].roles[0];
    var level = SH_LEVELS.indexOf(e.level) >= 0 ? e.level : 'school';
    var years = EC_TYPES[type].oneTime ? '' : Math.min(4, Math.max(1, Math.round(+e.years) || 1));
    return [shFormText_(e.name, 100, true), role, level, years, type].join('|');
  });
  var cols = (Array.isArray(f.colleges) ? f.colleges : []).filter(function (c) { return c && shFormText_(c.name, 120, true); }).slice(0, 40).map(function (c) {
    var plan = String(c.plan || 'RD').toUpperCase();
    return shFormText_(c.name, 120, true) + '|' + (SH_PLANS.indexOf(plan) >= 0 ? plan : 'RD');
  });
  return [shFormText_(f.name, 80), shFormNum_(f.gradYear), shFormNum_(gpa[9]), shFormNum_(gpa[10]), shFormNum_(gpa[11]), shFormNum_(gpa[12]),
    shFormNum_(f.gpaCum), shFormNum_(f.sat), shFormNum_(f.act), shFormText_(f.state || 'NY', 2).toUpperCase(),
    SH_BOROUGHS.indexOf(f.borough) >= 0 ? f.borough : '', f.firstGen ? 'yes' : 'no', shFormNum_(f.income), shFormText_(f.major, 80),
    courses.join('; '), ecs.join('; '), cols.join('; ')];
}

/* A parsed student (shRowToStudent_) -> the sidebar form. */
function shStudentToForm_(s, name) {
  var gpa = {};
  [9, 10, 11, 12].forEach(function (g) { var v = (s.gpaByYear || {})[gradeKey(s.gradYear, g)]; gpa[g] = v == null ? '' : v; });
  var blank = function (v) { return v == null ? '' : v; };
  return {
    name: name || '', gradYear: s.gradYear, gpa: gpa, gpaCum: blank(s.gpaCum), sat: blank(s.sat), act: blank(s.act),
    state: s.state || 'NY', borough: s.borough || '', firstGen: !!s.firstGen, income: blank(s.income), major: s.major || '',
    courses: (s.courses || []).map(function (c) { return { grade: c.grade, name: c.name }; }),
    ecs: (s.ecs || []).map(function (e) { return { type: e.type, name: e.name, role: e.role, level: e.level, years: e.years }; }),
    colleges: (s.collegeNames || []).map(function (c) { return { name: c.name, plan: c.plan }; }),
  };
}

/* Everything the sidebar needs to draw its lists. */
function shSidebarCatalog_(colleges, today) {
  var majors = {};
  colleges.forEach(function (c) { (c.p && c.p.majors || []).forEach(function (m) { majors[m] = 1; }); });
  var ec = {};
  Object.keys(EC_TYPES).forEach(function (k) { ec[k] = { label: EC_TYPES[k].label, roles: EC_TYPES[k].roles.slice(), oneTime: !!EC_TYPES[k].oneTime }; });
  return {
    colleges: colleges.map(function (c) { return String(c.n); }).sort(function (a, b) { return a.localeCompare(b); }),
    majors: Object.keys(majors).sort().slice(0, 300),
    courses: SITHS_COURSES.map(function (c) { return { name: c.name, grades: c.grades.slice(), ap: !!c.ap, adv: !!c.adv }; }),
    requirements: JSON.parse(JSON.stringify(SITHS_REQUIREMENTS)),
    ecTypes: ec, levels: SH_LEVELS.slice(), plans: SH_PLANS.slice(), boroughs: SH_BOROUGHS.slice(),
    classes: shClassYears_(today),
  };
}

/* One Students row -> a student, through the CSV import (src/csv.js) so the rules match the dashboard exactly.
 * Extra optional columns race, gender and heritage are kept for scholarship matching. */
function shRowToStudent_(header, row, sheetRow) {
  var head = header.map(shHeaderKey_);
  var text = head.map(shCsvQuote_).join(',') + '\n' + head.map(function (h, i) { return shCsvQuote_(row[i]); }).join(',');
  var parsed = parseStudentsCsv(text);
  var errors = parsed.errors.map(function (e) { return String(e).replace(/^Row 2:/, 'Row ' + sheetRow + ':'); });
  var s = parsed.students[0] || null;
  var nameAt = head.indexOf('name');
  var given = nameAt >= 0 ? String(row[nameAt] == null ? '' : row[nameAt]).trim() : '';
  var label = given || ('Row ' + sheetRow);
  if (s) {
    s.name = label;
    ['race', 'gender', 'heritage'].forEach(function (k) {
      var i = head.indexOf(k); if (i >= 0 && row[i] != null && String(row[i]).trim()) s[k] = String(row[i]).trim();
    });
  }
  return { student: s, errors: errors, label: label };
}

/* Match the typed college names; plans are keyed by the college id, as predict() and guidance expect. */
function shResolveColleges_(student, idx) {
  var list = [], plans = {}, unmatched = [];
  (student.collegeNames || []).forEach(function (x) {
    var c = shFindCollege_(idx, x.name);
    if (!c) { if (unmatched.indexOf(x.name) < 0) unmatched.push(x.name); return; }
    if (list.indexOf(c) >= 0) return; // listed twice: keep the first plan
    list.push(c);
    plans[c.u] = SH_PLANS.indexOf(String(x.plan).toUpperCase()) >= 0 ? String(x.plan).toUpperCase() : 'RD';
  });
  student.colleges = list.map(function (c) { return c.u; });
  student.plans = plans;
  return { list: list, unmatched: unmatched };
}

/* header: the Students header row; rows: the data rows (sheet row firstRow, firstRow+1, ...). */
function shComputeEntries_(header, rows, idx, params, firstRow) {
  var start = firstRow || 2, out = [];
  rows.forEach(function (row, i) {
    var sheetRow = start + i;
    if (!row.some(function (v) { return v !== '' && v != null && String(v).trim() !== ''; })) return; // blank row
    var p = shRowToStudent_(header, row, sheetRow);
    var e = { row: sheetRow, label: p.label, student: p.student, errors: p.errors, results: [], tiers: [], unmatched: [], warnings: [] };
    if (p.student) {
      var m = shResolveColleges_(p.student, idx);
      var norm = normalizeStudent(p.student);
      e.unmatched = m.unmatched;
      e.warnings = norm.warnings;
      e.results = m.list.map(function (c) { var r = predict(p.student, c, params, norm); return { c: c, r: r, p: r.p }; });
      e.tiers = tierChances(e.results);
    }
    out.push(e);
  });
  return out;
}

function shUsnewsCell_(c) {
  if (!c.usnews) return '';
  return c.usnews.list === 'national' ? c.usnews.rank : c.usnews.rank + ' (liberal arts)';
}

/* Two rectangular tables: one row per student x college, and one row per student with the tier odds and notes. */
function shResultsTables_(entries) {
  var main = [SH_RESULT_HEADER.slice()], tiers = [SH_TIER_HEADER.slice()];
  entries.forEach(function (e) {
    var label = shSafe_(e.label);
    e.results.forEach(function (x) {
      var st = x.r.stats;
      var siths = st.nApplied ? st.nAccepted + ' of ' + st.nApplied + (st.unreliable ? ' (counts inconsistent)' : '') : 'none on record';
      main.push([label, shSafe_(x.c.n), (e.student.plans || {})[x.c.u] || 'RD', x.r.p, x.r.bucket, siths,
        st.nationalRate == null ? '' : st.nationalRate, shUsnewsCell_(x.c)]);
    });
    var notes = e.errors.slice();
    if (e.student && !e.results.length && !e.unmatched.length) notes.push('No colleges listed.');
    notes = notes.concat(e.warnings || []);
    var t = {}; (e.tiers || []).forEach(function (x) { t[x.key] = x.p == null ? '' : x.p; });
    tiers.push([label, e.student ? t.t20 : '', e.student ? t.t50 : '', e.student ? t.t100 : '', e.student ? t.ivyPlus : '',
      shSafe_(e.unmatched.join('; ')), shSafe_(notes.join(' '))].map(function (v) { return v == null ? '' : v; }));
  });
  return { main: main, tiers: tiers };
}

function shSummary_(entries) {
  var ok = entries.filter(function (e) { return e.student; });
  var nRes = ok.reduce(function (a, e) { return a + e.results.length; }, 0);
  var parts = [ok.length + ' student' + (ok.length === 1 ? '' : 's') + ', ' + nRes + ' college result' + (nRes === 1 ? '' : 's') + '.'];
  var skipped = entries.length - ok.length;
  if (skipped) parts.push(skipped + ' row' + (skipped === 1 ? '' : 's') + ' skipped (see Notes).');
  var miss = [];
  entries.forEach(function (e) { e.unmatched.forEach(function (n) { miss.push(n + ' (row ' + e.row + ')'); }); });
  if (miss.length) parts.push('Not found, check spelling: ' + miss.slice(0, 8).join('; ') + (miss.length > 8 ? '; ...' : '') + '.');
  return parts.join(' ');
}

function shPct_(p) { return p >= 0.995 ? 'over 99%' : p < 0.005 ? 'under 1%' : Math.round(p * 100) + '%'; }

var SH_TOPIC = { list: 'College list', plan: 'Early plans', test: 'Test scores' };

/* Readable Guidance rows: [Student, Topic, Level, Advice]. */
function shGuidanceRows_(e, params, today) {
  var label = shSafe_(e.label), rows = [];
  var add = function (topic, level, text) { rows.push([label, topic, level, shSafe_(text)]); };
  if (!e.student) { e.errors.forEach(function (x) { add('Row skipped', 'warn', x); }); return rows; }
  if (e.unmatched.length) add('College list', 'warn', 'Not found (check spelling): ' + e.unmatched.join('; ') + '.');
  collegeGuidance(e.student, e.results, params, today).forEach(function (g) { add(SH_TOPIC[g.kind] || g.kind, g.level, g.text); });
  var t = improvementTargets(e.student, e.results, params, today);
  if (t.senior) { add('Targets', 'info', 'Senior year: the grades colleges see are set, so there are no GPA or SAT targets.'); return rows; }
  var gradesText = function (gs) { return (gs.length === 1 ? 'grade ' : 'grades ') + gs.join(', '); };
  t.gpa.forEach(function (x) {
    add('GPA needed', 'info', x.average == null
      ? 'Even a 100 average in ' + gradesText(x.grades) + ' would not make ' + x.college + ' ' + x.label + ' (now ' + shPct_(x.now) + ').'
      : 'An average of ' + x.average.toFixed(1) + ' in ' + gradesText(x.grades) + ' would make ' + x.college + ' ' + x.label + ' (now ' + shPct_(x.now) + ').');
  });
  t.sat.forEach(function (x) {
    add('SAT needed', 'info', 'An SAT of ' + x.sat + ' would make ' + x.college + (x.goal < 0.5 ? ' a target' : ' a safety') + ' (now ' + shPct_(x.now) + ').');
  });
  t.rigor.forEach(function (x) {
    add('Open AP slots', 'info', 'Grade ' + x.grade + ': ' + x.open + ' more AP' + (x.open === 1 ? '' : 's') + ' allowed (SITHS cap ' + x.cap + ').');
  });
  t.activities.forEach(function (text) { add('Activities', 'info', text); });
  return rows;
}

/* The profile fields the dashboard sends, built field by field so the name (or anything else) never goes along. */
function shScholarshipPayload_(s, collegeNames) {
  var n = function (v) { return v == null || v === '' || !isFinite(+v) ? null : +v; };
  var gpa = {};
  Object.keys(s.gpaByYear || {}).forEach(function (k) { if (/^\d{4}-\d{2}$/.test(k) && n(s.gpaByYear[k]) !== null) gpa[k] = +s.gpaByYear[k]; });
  var student = {
    gradYear: +s.gradYear,
    gpaByYear: gpa,
    gpaCum: n(s.gpaCum),
    sat: n(s.sat),
    act: n(s.act),
    state: String(s.state || 'NY').toUpperCase(),
    borough: SH_BOROUGHS.indexOf(s.borough) >= 0 ? s.borough : '',
    income: n(s.income),
    firstGen: !!s.firstGen,
    major: String(s.major || ''),
    race: String(s.race || ''),
    gender: String(s.gender || ''),
    heritage: String(s.heritage || ''),
    ecs: (s.ecs || []).filter(function (x) { return x && String(x.name || '').trim(); }).map(function (x) {
      return { type: String(x.type || 'activity'), name: String(x.name), role: String(x.role || ''), level: String(x.level || 'school'), years: +x.years || 1 };
    }),
  };
  return { action: 'scholarships', student: student, collegeNames: (collegeNames || []).slice(0, 15).map(String) };
}

/* The dashboard endpoint's reply -> { items, summary, note }. Throws a readable error. */
function shParseScholarshipReply_(code, text) {
  var data = null;
  try { data = JSON.parse(text); } catch (e) { data = null; }
  if (!data || typeof data !== 'object') throw new Error('The dashboard server sent an unexpected reply (HTTP ' + code + '). Try again later.');
  if (!data.ok) throw new Error(String(data.error || 'The scholarship search failed.').slice(0, 300));
  var r = data.result || {};
  var items = (Array.isArray(r.items) ? r.items : []).filter(function (x) { return x && typeof x === 'object' && x.name; }).slice(0, 40);
  return { items: items, summary: String(r.summary || ''), note: String(r.note || '') };
}

/* Returned text is data: every cell goes through shSafe_, the URL only through shHyperlink_. */
function shScholarshipRows_(label, items, when, note) {
  var who = shSafe_(label);
  if (!items.length) return [[who, shSafe_(note || 'No scholarships found.'), '', '', '', '', '', '', when]];
  return items.map(function (x) {
    var t = function (v) { return shSafe_(v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)); };
    return [who, t(x.name), t(x.sponsor), t(x.amount), t(x.deadline), t(x.eligibility), shHyperlink_(x.url, 'Official page'), t(x.why), when];
  });
}

/* Custom function core. Returns a chance 0-1, '' for a blank row, or a message. */
function shChanceOne_(idx, params, gpa, college, sat, plan, gradYear, today) {
  if (gpa === '' || gpa == null) return '';
  if (college === '' || college == null) return '';
  var g = +gpa;
  if (!isFinite(g) || g < 50 || g > 105) return 'GPA must be on the 100-point scale (50-105)';
  var c = shFindCollege_(idx, college);
  if (!c) return 'College not found: ' + String(college).slice(0, 80);
  var p = String(plan == null || plan === '' ? 'RD' : plan).trim().toUpperCase();
  if (SH_PLANS.indexOf(p) < 0) return 'Plan must be one of ' + SH_PLANS.join(', ');
  var s = sat === '' || sat == null ? null : +sat;
  if (s !== null && (!isFinite(s) || s < 400 || s > 1600)) return 'SAT must be 400-1600';
  var d = today || new Date();
  var gy = gradYear === '' || gradYear == null ? (d.getMonth() >= 6 ? d.getFullYear() + 1 : d.getFullYear()) : Math.round(+gradYear);
  if (!(gy >= 2020 && gy <= 2040)) return 'gradYear must be a year like 2027';
  var plans = {}; plans[c.u] = p;
  var student = { gradYear: gy, gpaCum: g, sat: s, courses: [], ecs: [], plans: plans, colleges: [c.u], state: 'NY' };
  return predict(student, c, params).p;
}

// --- SHEET I/O HELPERS ---

function shReadStudents_(ss) {
  var sh = ss.getSheetByName(SH_STUDENTS);
  if (!sh || sh.getLastRow() < 2) {
    SpreadsheetApp.getUi().alert('No students yet. Use "Set up sheets" from the SITHS College Odds menu, then fill in the Students sheet.');
    return null;
  }
  var values = sh.getDataRange().getValues();
  var header = values[0];
  if (header.map(shHeaderKey_).indexOf('gradYear') < 0) {
    SpreadsheetApp.getUi().alert('The Students sheet needs its header row (with a "Class of" column). Use "Set up sheets" to add it.');
    return null;
  }
  return { header: header, rows: values.slice(1) };
}

/* Replace this student's earlier rows on the Scholarships sheet with the new ones. */
function shReplaceScholarshipRows_(ss, label, rows) {
  var sh = ss.getSheetByName(SH_SCHOLARSHIPS) || ss.insertSheet(SH_SCHOLARSHIPS);
  var w = SH_SCHOL_HEADER.length;
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, w).setValues([SH_SCHOL_HEADER]).setFontWeight('bold').setBackground('#cfe2f3');
    sh.setFrozenRows(1);
  }
  var last = sh.getLastRow();
  if (last >= 2) {
    var names = sh.getRange(2, 1, last - 1, 1).getValues();
    var target = String(label);
    for (var i = names.length - 1; i >= 0; i--) {
      if (String(names[i][0]) !== target) continue;
      var end = i;
      while (i - 1 >= 0 && String(names[i - 1][0]) === target) i--;
      sh.deleteRows(i + 2, end - i + 1);
    }
  }
  var start = sh.getLastRow() + 1;
  shEnsureSize_(sh, start + rows.length - 1, w);
  // Plain-text format so deadlines and amounts are not turned into dates or numbers; the Link column keeps formulas.
  sh.getRange(start, 1, rows.length, 6).setNumberFormat('@');
  sh.getRange(start, 8, rows.length, 2).setNumberFormat('@');
  sh.getRange(start, 1, rows.length, w).setValues(rows);
  sh.getRange(start, 6, rows.length, 1).setWrap(true);
  sh.getRange(start, 8, rows.length, 1).setWrap(true);
  sh.setColumnWidth(2, 240); sh.setColumnWidth(6, 300); sh.setColumnWidth(8, 300);
}

/* Grow the sheet's grid when a write would go past it (a new sheet has 1000 rows and 26 columns). */
function shEnsureSize_(sh, rows, cols) {
  var r = sh.getMaxRows(), c = sh.getMaxColumns();
  if (rows > r) sh.insertRowsAfter(r, rows - r);
  if (cols > c) sh.insertColumnsAfter(c, cols - c);
}
