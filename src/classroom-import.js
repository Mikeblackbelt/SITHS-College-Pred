/* Google Classroom import, page side. The separate "SITHS Classroom Grades" Apps Script app (apps-script/grades/) opens
 * the dashboard with  #classroom=<base64url of JSON {v:1, year:'2026-27', average:94.6, courses:[{name, avg}]}>.
 * The data rides in the URL fragment, which browsers never send to a server. This file reads it, validates it strictly,
 * and shows a small banner asking which student and grade it belongs to before anything is saved (window.SITHS).
 * Plain JS. The pure helpers are exported for Node tests (tests/classroom.test.mjs). */
var SITHSClassroom = (function () {
  'use strict';

  var MAX_FRAGMENT = 8000, MAX_COURSES = 20, MAX_NAME = 80;

  function isNum(v, lo, hi) { return typeof v === 'number' && isFinite(v) && v >= lo && v <= hi; }
  function cleanName(s) { return String(s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim(); }

  function b64urlToUtf8(s) {
    var b = s.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
    while (b.length % 4) b += '=';
    var bin = atob(b), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }
  function utf8ToB64url(str) {
    var bytes = new TextEncoder().encode(str), bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  /** The raw classroom= value from a fragment ("#a=1&classroom=..." or "classroom=..."), or null if absent. */
  function fragmentValue(hash) {
    var h = String(hash || '').replace(/^#/, '');
    if (!h) return null;
    var parts = h.split('&');
    for (var i = 0; i < parts.length; i++) if (parts[i].indexOf('classroom=') === 0) return parts[i].slice(10);
    return null;
  }

  /**
   * Decode and validate a fragment. Returns null when there is no classroom= key, else
   * { ok: true, data: { year, startYear, average, courses: [{ name, avg }] } } or { ok: false, error }.
   */
  function decodeClassroomPayload(hash) {
    var raw = fragmentValue(hash);
    if (raw === null) return null;
    var bad = function (why) { return { ok: false, error: why }; };
    if (raw.length > MAX_FRAGMENT) return bad('The Classroom link is too long.');
    try { raw = decodeURIComponent(raw); } catch (e) { return bad('The Classroom link is damaged.'); }
    if (!/^[A-Za-z0-9_-]+={0,2}$/.test(raw)) return bad('The Classroom link is damaged.');
    var obj;
    try { obj = JSON.parse(b64urlToUtf8(raw)); } catch (e) { return bad('The Classroom link is damaged.'); }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return bad('The Classroom link has no data.');
    if (obj.v !== 1) return bad('This Classroom link comes from a different version of the grades app.');
    var m = typeof obj.year === 'string' && /^(\d{4})-(\d{2})$/.exec(obj.year);
    var startYear = m ? +m[1] : NaN;
    if (!m || startYear < 2000 || startYear > 2100 || +m[2] !== (startYear + 1) % 100) return bad('The school year in the Classroom link is not valid.');
    if (!isNum(obj.average, 0, 110)) return bad('The average in the Classroom link is not a valid grade.');
    if (!Array.isArray(obj.courses) || obj.courses.length > MAX_COURSES) return bad('The class list in the Classroom link is not valid.');
    var courses = [];
    for (var i = 0; i < obj.courses.length; i++) {
      var c = obj.courses[i];
      if (!c || typeof c !== 'object' || typeof c.name !== 'string' || !isNum(c.avg, 0, 110)) return bad('A class in the Classroom link is not valid.');
      var name = cleanName(c.name);
      if (!name) return bad('A class in the Classroom link has no name.');
      courses.push({ name: name, avg: Math.round(c.avg * 10) / 10 });
    }
    return { ok: true, data: { year: obj.year, startYear: startYear, average: Math.round(obj.average * 10) / 10, courses: courses } };
  }

  /** Inverse of the decoder (the grades page builds the same string). */
  function encodeClassroomPayload(data) {
    return 'classroom=' + utf8ToB64url(JSON.stringify({ v: 1, year: data.year, average: data.average,
      courses: (data.courses || []).slice(0, MAX_COURSES).map(function (c) { return { name: cleanName(c.name), avg: c.avg }; }) }));
  }

  /** School year starting in July: Dec 2026 -> 2026, Mar 2027 -> 2026. */
  function schoolStartYear(date) { var d = date || new Date(); return d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1; }
  /** Grade in the school year starting startYear for a class graduating in gradYear, clamped to 9-12. */
  function gradeFor(gradYear, startYear) { var g = 12 - (gradYear - (startYear + 1)); return Math.max(9, Math.min(12, g)); }

  /* Conservative course matching: the Classroom name, or the name minus a trailing period / section / year tag,
   * must equal a catalog name (case, punctuation and "&"/"and" ignored) offered in that grade, and match only one. */
  function norm(s) { return String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim(); }
  function stripTags(s) {
    var t = String(s || ''), prev;
    do {
      prev = t;
      t = t.replace(/\s*\([^()]*\)\s*$/, '')
        .replace(/\s+[-–—|]\s+.*$/, '')
        .replace(/\s*\b(20\d\d\s*[-\/]\s*(20)?\d\d|20\d\d)\s*$/i, '')
        .replace(/\s*\b(period|pd|per|section|sec|p)\.?\s*\d{1,2}[a-z]?\s*$/i, '')
        .replace(/\s*\b(fall|spring|term\s*\d|semester\s*\d|s[12])\s*$/i, '')
        .trim();
    } while (t !== prev && t);
    return t;
  }
  function matchCourses(names, catalog, grade) {
    var out = [], used = {};
    (names || []).forEach(function (n) {
      var keys = [norm(n), norm(stripTags(n))].filter(Boolean);
      var hits = (catalog || []).filter(function (c) {
        return (!grade || (c.grades || []).indexOf(grade) >= 0) && keys.indexOf(norm(c.name)) >= 0;
      });
      if (hits.length === 1 && !used[hits[0].name]) { used[hits[0].name] = 1; out.push({ classroom: n, course: hits[0].name }); }
    });
    return out;
  }

  return { decodeClassroomPayload: decodeClassroomPayload, encodeClassroomPayload: encodeClassroomPayload, fragmentValue: fragmentValue,
    schoolStartYear: schoolStartYear, gradeFor: gradeFor, matchCourses: matchCourses, stripTags: stripTags };
})();

if (typeof module !== 'undefined') module.exports = SITHSClassroom;

/* ---------- page side ---------- */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  var C = SITHSClassroom;
  var inGas = typeof google !== 'undefined' && google.script && google.script.url;
  var banner = null;

  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') e.textContent = attrs[k]; else if (k === 'className') e.className = attrs[k]; else e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (k) { if (k) e.appendChild(typeof k === 'string' ? document.createTextNode(k) : k); });
    return e;
  }
  function addStyle() {
    if (document.getElementById('cr-style')) return;
    var css = '.cr-banner{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9999;width:min(560px,calc(100% - 24px));' +
      'box-sizing:border-box;padding:14px 16px;border-radius:12px;border:1px solid #c9ced6;background:#fff;color:#1d232b;' +
      'box-shadow:0 8px 28px rgba(0,0,0,.18);font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}' +
      '.cr-banner h2{font-size:15px;margin:0 0 6px}.cr-banner p{margin:4px 0}.cr-muted{color:#5b6573;font-size:13px}' +
      '.cr-row{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;margin:10px 0}.cr-row label{display:flex;gap:6px;align-items:center}' +
      '.cr-banner select{font:inherit;padding:3px 6px;border-radius:6px;border:1px solid #c9ced6;background:inherit;color:inherit}' +
      '.cr-banner fieldset{border:1px solid #dde1e6;border-radius:8px;margin:8px 0;padding:6px 10px}.cr-banner legend{font-size:13px;padding:0 4px}' +
      '.cr-banner fieldset label{display:block;margin:3px 0}' +
      '.cr-btns{display:flex;gap:8px;justify-content:flex-end;margin-top:10px}' +
      '.cr-banner button{font:inherit;padding:6px 12px;border-radius:8px;border:1px solid #c9ced6;background:#f4f6f8;color:inherit;cursor:pointer}' +
      '.cr-banner button.cr-primary{background:#1f5fbf;border-color:#1f5fbf;color:#fff}' +
      '.cr-banner button:focus-visible,.cr-banner select:focus-visible,.cr-banner input:focus-visible{outline:2px solid #1f5fbf;outline-offset:2px}' +
      '.cr-err{color:#a32020}.cr-ok{color:#1d6b35}' +
      '@media (prefers-color-scheme:dark){.cr-banner{background:#1d232b;color:#e8ebef;border-color:#3a4350}.cr-muted{color:#a4adba}' +
      '.cr-banner select{border-color:#3a4350}.cr-banner fieldset{border-color:#3a4350}.cr-banner button{background:#2a323d;border-color:#3a4350}' +
      '.cr-banner button.cr-primary{background:#4b8ef0;border-color:#4b8ef0;color:#0b1220}.cr-err{color:#ff8a8a}.cr-ok{color:#7fd69a}}';
    var s = el('style', { id: 'cr-style' }); s.textContent = css; document.head.appendChild(s);
  }

  function clearHash() {
    try {
      if (inGas) { if (google.script.history && google.script.history.replace) google.script.history.replace(null, {}, ''); }
      else if (/classroom=/.test(location.hash) && window.history && history.replaceState) history.replaceState(null, '', location.pathname + location.search);
    } catch (e) { /* leave the fragment; it is harmless */ }
  }
  function close() { if (banner && banner.parentNode) banner.parentNode.removeChild(banner); banner = null; }

  function show(res) {
    close(); addStyle();
    banner = el('section', { className: 'cr-banner', role: 'region', 'aria-label': 'Google Classroom grades', 'aria-live': 'polite' });
    if (!res.ok) {
      banner.appendChild(el('h2', { text: 'Google Classroom link not used' }));
      banner.appendChild(el('p', { className: 'cr-err', text: res.error }));
      var ok = el('button', { type: 'button', text: 'Dismiss' });
      ok.addEventListener('click', function () { clearHash(); close(); });
      banner.appendChild(el('div', { className: 'cr-btns' }, [ok]));
      document.body.appendChild(banner); ok.focus();
      return;
    }
    var d = res.data, API = window.SITHS, list;
    try { list = API.listStudents(); } catch (e) { list = { active: 1, students: [] }; }
    var students = list.students || [];

    banner.appendChild(el('h2', { text: 'Grades from Google Classroom' }));
    banner.appendChild(el('p', { text: 'Average so far in ' + d.year + ': ' + d.average.toFixed(1) + ' across ' + d.courses.length +
      ' class' + (d.courses.length === 1 ? '' : 'es') + ' (from returned assignments only).' }));
    if (d.courses.length) banner.appendChild(el('p', { className: 'cr-muted', text: d.courses.map(function (c) { return c.name + ' ' + c.avg.toFixed(1); }).join(' · ') }));

    var stuSel = el('select', { 'aria-label': 'Student' });
    students.forEach(function (s) { var o = el('option', { value: String(s.number), text: s.name || ('Student ' + s.number) }); if (s.number === list.active) o.selected = true; stuSel.appendChild(o); });
    var grSel = el('select', { 'aria-label': 'Grade' });
    [9, 10, 11, 12].forEach(function (g) { grSel.appendChild(el('option', { value: String(g), text: g + 'th grade' })); });
    banner.appendChild(el('div', { className: 'cr-row' }, [el('label', {}, ['Student', stuSel]), el('label', {}, ['For', grSel])]));

    var courseBox = el('div'), msg = el('p', { 'aria-live': 'assertive' });
    var useBtn = el('button', { type: 'button', className: 'cr-primary' }), dismiss = el('button', { type: 'button', text: 'Dismiss' });
    banner.appendChild(courseBox); banner.appendChild(msg);
    banner.appendChild(el('div', { className: 'cr-btns' }, [dismiss, useBtn]));

    function student() { var n = +stuSel.value; for (var i = 0; i < students.length; i++) if (students[i].number === n) return students[i]; return null; }
    function grade() { return +grSel.value; }
    function setDefaultGrade() { var s = student(); grSel.value = String(s ? C.gradeFor(s.gradYear, d.startYear) : 12); }
    function refresh() {
      useBtn.textContent = 'Use as ' + grade() + 'th-grade average';
      courseBox.textContent = '';
      var matches = typeof SITHS_COURSES !== 'undefined' ? C.matchCourses(d.courses.map(function (c) { return c.name; }), SITHS_COURSES, grade()) : [];
      if (!matches.length) return;
      var fs = el('fieldset', {}, [el('legend', { text: 'Also add these SITHS courses to ' + grade() + 'th grade (optional)' })]);
      matches.forEach(function (m) {
        var cb = el('input', { type: 'checkbox', value: m.course });
        fs.appendChild(el('label', {}, [cb, m.course + (m.course !== m.classroom ? ' (from “' + m.classroom + '”)' : '')]));
      });
      courseBox.appendChild(fs);
    }
    stuSel.addEventListener('change', function () { setDefaultGrade(); refresh(); });
    grSel.addEventListener('change', refresh);
    dismiss.addEventListener('click', function () { clearHash(); close(); });
    useBtn.addEventListener('click', function () {
      var s = student(), g = grade(), gp = {};
      if (!s) { msg.className = 'cr-err'; msg.textContent = 'Pick a student first.'; return; }
      gp[g] = d.average;
      try {
        API.updateStudent({ student: s.number, gpaByGrade: gp });
      } catch (e) {
        msg.className = 'cr-err'; msg.textContent = 'Not saved: ' + (e && e.message ? e.message : 'something went wrong.');
        return;
      }
      var text = 'Saved ' + d.average.toFixed(1) + ' as the ' + g + 'th-grade average for ' + (s.name || 'this student'), courseErr = '';
      var picked = [].slice.call(courseBox.querySelectorAll('input[type=checkbox]:checked')).map(function (cb) { return { grade: g, name: cb.value }; });
      if (picked.length) {
        try { API.setCourses({ student: s.number, courses: picked, mode: 'add' }); text += ' and added ' + picked.length + ' course' + (picked.length === 1 ? '' : 's'); }
        catch (e) { courseErr = ' The courses were not added: ' + (e && e.message ? e.message : 'something went wrong.'); }
      }
      clearHash();
      msg.className = courseErr ? 'cr-err' : 'cr-ok';
      msg.textContent = text + '.' + courseErr;
      useBtn.disabled = true; stuSel.disabled = true; grSel.disabled = true;
      courseBox.querySelectorAll('input').forEach(function (cb) { cb.disabled = true; });
      dismiss.textContent = 'Close';
      dismiss.focus();
    });

    setDefaultGrade(); refresh();
    document.body.appendChild(banner);
    useBtn.focus();
  }

  function handle(hash) {
    var res = C.decodeClassroomPayload(hash);
    if (res) show(res);
  }
  function whenReady(fn, tries) {
    tries = tries || 0;
    if (window.SITHS && document.body) return fn();
    if (tries < 50) setTimeout(function () { whenReady(fn, tries + 1); }, 100);
  }
  function start() {
    whenReady(function () {
      if (inGas) google.script.url.getLocation(function (loc) { handle(loc && loc.hash); });
      else {
        handle(location.hash);
        window.addEventListener('hashchange', function () { whenReady(function () { handle(location.hash); }); });
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
