/* Move students between the website (Netlify / local) and the Apps Script version.
 * Each copy keeps students in its own browser storage, so this carries them across in the link's #fragment
 * (never sent to a server): "Open in ..." packs every student as CSV; the other copy offers to import them.
 * Uses only window.SITHS (exportCsv / importCsv). Builds its DOM with textContent. */
(function () {
  'use strict';
  var WEB_URL = 'https://siths-college-odds.netlify.app/';
  var GAS_URL = 'https://script.google.com/macros/s/AKfycbxKfDe3rqQb79tee41MZX_184nLgMYL-LFE4LF-TgyDshQjh8UAMyPWb601Q9kz4GG1/exec';
  var KEY = 'students=';
  var inGas = typeof google !== 'undefined' && !!(google.script && google.script.url);
  if (!window.SITHS) return;

  function b64urlEncode(str) {
    var bytes = unescape(encodeURIComponent(str));
    return btoa(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64urlDecode(s) {
    s = String(s).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    return decodeURIComponent(escape(atob(s)));
  }
  function decodePayload(hash) {
    var h = String(hash || '').replace(/^#/, '');
    var i = h.indexOf(KEY);
    if (i < 0) return null;
    var raw = h.slice(i + KEY.length).split('&')[0];
    if (!raw || raw.length > 400000) return null;
    try {
      var o = JSON.parse(b64urlDecode(raw));
      if (!o || o.v !== 1 || typeof o.csv !== 'string' || o.csv.length > 300000) return null;
      return o;
    } catch (e) { return null; }
  }

  /* ---- outgoing: a link into the other copy ---- */
  function addLink() {
    var slot = document.getElementById('handoffSlot') || (document.getElementById('csvOut') || {}).parentNode;
    if (!slot) return;
    var a = document.createElement('a');
    a.className = 'handoff-link';
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = inGas ? 'Open on the website' : 'Open in Apps Script version';
    a.title = 'Opens the other version with your students carried over in the link (nothing is sent to a server).';
    var refresh = function () {
      var csv = '';
      try { csv = window.SITHS.exportCsv({}).csv || ''; } catch (e) { csv = ''; }
      a.href = (inGas ? WEB_URL : GAS_URL) + (csv ? '#' + KEY + b64urlEncode(JSON.stringify({ v: 1, csv: csv })) : '');
    };
    ['pointerdown', 'focus', 'click', 'contextmenu'].forEach(function (ev) { a.addEventListener(ev, refresh); });
    refresh();
    slot.appendChild(a);
  }

  /* ---- incoming: offer to import ---- */
  function clearHash() {
    try {
      if (inGas && google.script.history) google.script.history.replace(null, null, '');
      else if (window.history && history.replaceState) history.replaceState(null, '', location.pathname + location.search);
    } catch (e) { /* leave it */ }
  }
  function banner(payload) {
    var count = 0;
    try { count = (typeof parseStudentsCsv === 'function' ? parseStudentsCsv(payload.csv).students.length : 0); } catch (e) { count = 0; }
    var box = document.createElement('div');
    box.className = 'handoff-banner';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Import students');
    box.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:20;max-width:min(560px,calc(100vw - 32px));' +
      'background:var(--paper,#fff);color:var(--ink,#111);border:1px solid var(--line,#ccc);border-radius:12px;padding:14px 16px;box-shadow:0 8px 28px rgba(0,0,0,.22)';
    var p = document.createElement('p');
    p.style.margin = '0 0 10px';
    p.textContent = (count ? count + ' student' + (count === 1 ? '' : 's') : 'Students') +
      ' came over from the ' + (inGas ? 'website' : 'Apps Script version') + '. Import them here? Students with the same name will appear twice.';
    var yes = document.createElement('button'); yes.type = 'button'; yes.textContent = 'Import';
    yes.className = 'primary';
    var no = document.createElement('button'); no.type = 'button'; no.textContent = 'Dismiss';
    no.style.marginLeft = '8px';
    var msg = document.createElement('p'); msg.style.margin = '10px 0 0'; msg.setAttribute('role', 'status');
    yes.onclick = function () {
      try {
        var r = window.SITHS.importCsv({ csv: payload.csv });
        msg.textContent = 'Imported ' + r.imported + '.' + (r.unknownColleges && r.unknownColleges.length ? ' Not found: ' + r.unknownColleges.join(', ') + '.' : '');
        yes.disabled = true; no.textContent = 'Close';
      } catch (e) { msg.textContent = 'Could not import: ' + (e && e.message ? e.message : e); }
      clearHash();
    };
    no.onclick = function () { clearHash(); box.remove(); };
    box.appendChild(p); box.appendChild(yes); box.appendChild(no); box.appendChild(msg);
    document.body.appendChild(box);
  }
  function check(hash) { var payload = decodePayload(hash); if (payload) banner(payload); }

  addLink();
  if (inGas) google.script.url.getLocation(function (loc) { check(loc && loc.hash); });
  else check(location.hash);

})();
