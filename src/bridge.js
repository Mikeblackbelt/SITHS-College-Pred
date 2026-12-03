/* MCP bridge, page side. When the dashboard is served by `npm run mcp` (mcp/server.mjs), this long-polls the
 * local server for tool calls from Claude, runs them against window.SITHS and posts the results back.
 * Opened as a file or from any other server, /bridge/hello isn't there and this does nothing. */
(function () {
  'use strict';
  if (!/^https?:$/.test(location.protocol) || !window.SITHS || !window.fetch) return;
  if (window.claude && typeof window.claude.use === 'function') return; // hosted on claude.ai: no local bridge
  if (typeof google !== 'undefined' && google.script) return; // Apps Script web app: no local bridge
  var H = { 'X-SITHS-Bridge': '1' };
  var badge = document.getElementById('mcpStatus');
  var LABEL = { listStudents: 'read the student list', getStudent: 'read a student', addStudent: 'added a student', updateStudent: 'updated a student',
    removeStudent: 'removed a student', show: 'switched the view', courseCatalog: 'read the course guide', setCourses: 'changed courses',
    checkSchedule: 'checked a schedule', setActivities: 'changed activities', searchColleges: 'searched colleges', setColleges: 'changed a college list',
    predictions: 'read the odds', suggestColleges: 'ran suggestions', compareStudents: 'compared students', scholarshipProfile: 'read a scholarship profile',
    showScholarships: 'added scholarships', exportCsv: 'exported CSV', importCsv: 'imported CSV' };
  function status(text, off) {
    if (!badge) return;
    badge.textContent = text; badge.classList.remove('hidden'); badge.classList.toggle('off', !!off);
    badge.classList.remove('mcp-flash'); void badge.offsetWidth; if (!off) badge.classList.add('mcp-flash');
  }
  function post(id, body) {
    body.id = id;
    return fetch('/bridge/result', { method: 'POST', headers: { 'X-SITHS-Bridge': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }
  function run(cmd) {
    var fn = Object.prototype.hasOwnProperty.call(window.SITHS, cmd.method) ? window.SITHS[cmd.method] : null;
    return Promise.resolve().then(function () {
      if (!fn) throw new Error('Unknown dashboard method: ' + cmd.method);
      return fn(cmd.args || {});
    }).then(function (result) {
      status('Claude ' + (LABEL[cmd.method] || cmd.method));
      return post(cmd.id, { ok: true, result: result === undefined ? null : result });
    }, function (e) {
      return post(cmd.id, { ok: false, error: e && e.message ? e.message : String(e) });
    });
  }
  var fails = 0;
  function loop() {
    fetch('/bridge/next', { headers: H, cache: 'no-store' }).then(function (r) {
      if (r.status === 204) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (cmd) {
      if (fails) status('Claude connected');
      fails = 0;
      return cmd ? run(cmd) : null;
    }).then(loop, function () {
      fails++; status('Claude disconnected', true);
      setTimeout(loop, Math.min(10000, 1000 * fails));
    });
  }
  fetch('/bridge/hello', { headers: H, cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (h) {
    if (!h || h.app !== 'siths-mcp') return;
    status('Claude connected');
    loop();
  }, function () {});
})();
