/**
 * SITHS College Odds — Google Apps Script web app.
 *
 * Serves the same dashboard as dist/index.html (student entries stay in each visitor's browser) and runs the
 * scholarship search on the server with the owner's Claude API key, so visitors never see or need a key.
 *
 * Build + deploy from the repo:  npm run build:gas  then  clasp push && clasp deploy  (inside dist/gas)
 *
 * Settings (Project Settings > Script properties; these override the build-time defaults):
 *   CLAUDE_API_KEY      the Claude API key (Secrets.gs from the local build is the fallback)
 *   DAILY_SEARCH_LIMIT  scholarship searches allowed per day for the whole app (default 30)
 */

var DEFAULT_DAILY_LIMIT = 30;
var CACHE_HOURS = 6;

function doGet() {
  return HtmlService.createTemplateFromFile('index').evaluate()
    .setTitle('SITHS College Odds')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/* JSON endpoint so the Netlify / local copies of the dashboard can use the server's key too:
 *   fetch(EXEC_URL, {method: 'POST', body: JSON.stringify({action: 'scholarships', student, collegeNames})})
 * (a plain text body avoids a CORS preflight). Same input cleaning, cache and daily cap as the page. */
function doPost(e) {
  var out;
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (req.action !== 'scholarships') throw new Error('Unknown action.');
    out = { ok: true, result: findScholarshipsForStudent(req.student, req.collegeNames) };
  } catch (err) {
    out = { ok: false, error: err && err.message ? err.message : String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/** Template helper: <?!= include('data_0') ?> */
function include(name) {
  // Callable from any visitor's browser, so only the data files are reachable this way.
  if (!/^data_(meta|\d+)$/.test(String(name))) throw new Error('Not found');
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

function apiKey_() {
  var k = PropertiesService.getScriptProperties().getProperty('CLAUDE_API_KEY');
  if (!k && typeof CLAUDE_API_KEY_DEFAULT !== 'undefined') k = CLAUDE_API_KEY_DEFAULT;
  return k || '';
}

/* Visitors can reach this without signing in, so only profile fields the dashboard really has go into the
 * prompt, each trimmed; anything else the browser sends is dropped. */
function cleanStudent_(s) {
  s = s || {};
  var str = function (v, n) { return v == null ? '' : String(v).slice(0, n || 120); };
  // Blank stays unknown: +null and +'' are 0, which would turn "prefer not to say" into "$0 income".
  var num = function (v, lo, hi) { if (v == null || v === '') return null; v = +v; return isFinite(v) && v >= lo && v <= hi ? v : null; };
  var gpa = {};
  Object.keys(s.gpaByYear || {}).slice(0, 4).forEach(function (k) {
    if (/^\d{4}-\d{2}$/.test(k)) { var v = num(s.gpaByYear[k], 50, 105); if (v !== null) gpa[k] = v; }
  });
  var levels = ['school', 'regional', 'state', 'national', 'international'];
  return {
    gradYear: num(s.gradYear, 2026, 2030) || 2027,
    gpaByYear: gpa,
    gpaCum: num(s.gpaCum, 50, 105),
    sat: num(s.sat, 400, 1600),
    act: num(s.act, 1, 36),
    major: str(s.major),
    state: /^[A-Z]{2}$/.test(String(s.state || '')) ? s.state : 'NY',
    borough: ['Staten Island', 'Brooklyn', 'Manhattan', 'Queens', 'Bronx', 'Outside NYC'].indexOf(s.borough) >= 0 ? s.borough : '',
    income: num(s.income, 0, 10000000),
    firstGen: !!s.firstGen,
    race: str(s.race), gender: str(s.gender), heritage: str(s.heritage),
    ecs: (s.ecs || []).slice(0, 25).map(function (e) {
      return { name: str(e && e.name), type: str(e && e.type, 20), role: str(e && e.role, 30),
        level: levels.indexOf(e && e.level) >= 0 ? e.level : 'school' };
    }).filter(function (e) { return e.name.trim(); }),
  };
}

function takeDailySlot_() {
  var props = PropertiesService.getScriptProperties();
  var limit = +(props.getProperty('DAILY_SEARCH_LIMIT') || DEFAULT_DAILY_LIMIT);
  var day = Utilities.formatDate(new Date(), 'America/New_York', 'yyyy-MM-dd');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var raw = props.getProperty('SEARCH_COUNT');
    var c = raw ? JSON.parse(raw) : {};
    var used = c.day === day ? c.n : 0;
    if (used >= limit) return false;
    props.setProperty('SEARCH_COUNT', JSON.stringify({ day: day, n: used + 1 }));
    return true;
  } finally { lock.releaseLock(); }
}

/** Called from the page: google.script.run.findScholarshipsForStudent(student, collegeNames) */
function findScholarshipsForStudent(student, collegeNames) {
  var key = apiKey_();
  if (!key) throw new Error('Scholarship search is not set up yet (no Claude API key on the server).');
  var s = cleanStudent_(student);
  var names = (collegeNames || []).slice(0, 15).map(function (n) { return String(n).slice(0, 120); });

  // Same profile within a few hours -> same answer, without spending another search.
  var cache = CacheService.getScriptCache();
  var ck = 'schol:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify([s, names])));
  var hit = cache.get(ck);
  if (hit) return JSON.parse(hit);

  if (!takeDailySlot_()) throw new Error('Today\'s scholarship searches for this site are used up. Try again tomorrow.');

  var messages = [{ role: 'user', content: scholarshipPrompt(s, names) }];
  var data = null;
  for (var turn = 0; turn < 4; turn++) {
    var res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'server-side-fallback-2026-07-01' },
      payload: JSON.stringify({
        model: CLAUDE_MODEL, max_tokens: 16000, fallbacks: 'default',
        tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 24 }],
        messages: messages,
      }),
    });
    var code = res.getResponseCode();
    try { data = JSON.parse(res.getContentText()); } catch (e) { data = null; }
    if (code !== 200) {
      var msg = data && data.error ? data.error.message : ('HTTP ' + code);
      if (code === 401) msg = 'The server\'s Claude API key was rejected.';
      if (code === 429) msg = 'The Claude API is rate limiting this site. Wait a minute and try again.';
      throw new Error(msg);
    }
    if (data.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: data.content }); continue; }
    break;
  }
  if (data.stop_reason === 'refusal') throw new Error('The request was declined. Try removing optional details and search again.');
  var text = (data.content || []).filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('');
  var items = extractScholarshipJson(text);
  var out = { items: items, summary: text.split('```')[0].replace(/\*\*/g, '').trim().slice(0, 2000),
    note: items.length ? '' : 'No scholarships could be read from the response.' };
  try { cache.put(ck, JSON.stringify(out), CACHE_HOURS * 3600); } catch (e) { /* over 100 KB: skip caching */ }
  return out;
}

/** Run once from the editor to check the key works (costs one tiny request). */
function testClaudeKey() {
  // Public functions can be called from any visitor's browser; this one only runs for the owner in the editor.
  var me = Session.getEffectiveUser().getEmail();
  if (!me || Session.getActiveUser().getEmail() !== me) throw new Error('Owner only.');
  var res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-api-key': apiKey_(), 'anthropic-version': '2023-06-01' },
    payload: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 20, messages: [{ role: 'user', content: 'Say OK.' }] }),
  });
  Logger.log(res.getResponseCode() + ' ' + res.getContentText().slice(0, 300));
}
