/* Scholarship search via the Claude API + server-side web search.
 * Raw HTTP on purpose: this file runs in a no-build browser page and is ported to Google Apps Script
 * (UrlFetchApp), neither of which can use the npm SDK.
 * Privacy: the prompt carries profile attributes only — never the student's name. */
var CLAUDE_MODEL = 'claude-opus-5-5';

function scholarshipPrompt(student, collegeNames, today, offline) {
  // Real (unadjusted) GPA: scholarship cutoffs use the transcript, not the inflation-matched number.
  var vals = Object.keys(student.gpaByYear || {}).map(function (k) { return +student.gpaByYear[k]; }).filter(isFinite);
  var g = vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length
    : (student.gpaCum != null && student.gpaCum !== '' ? +student.gpaCum : null);
  var band = g == null ? 'unknown' : (g >= 97 ? '97+' : g >= 94 ? '94-97' : g >= 90 ? '90-94' : 'below 90');
  var lines = [
    'High school: Staten Island Technical High School (NYC specialized STEM public high school), Staten Island, New York.',
    'Graduating class: ' + student.gradYear + '.',
    'Unweighted GPA band (100-point scale): ' + band + '.',
  ];
  if (student.sat) lines.push('SAT: ' + student.sat + '.');
  if (student.act) lines.push('ACT: ' + student.act + '.');
  if (student.major) lines.push('Intended major / interest: ' + student.major + '.');
  if (student.state && student.state !== 'NY') lines.push('Home state: ' + student.state + '.');
  if (student.borough) lines.push('NYC borough: ' + student.borough + '.');
  if (student.income != null && student.income !== '') lines.push('Approximate household income: $' + Math.round(+student.income / 1000) + 'k per year.');
  if (student.firstGen) lines.push('First-generation college student.');
  // Demographics are optional and only included when the student chose to share them.
  if (student.race) lines.push('Race/ethnicity (shared by student for scholarship matching): ' + student.race + '.');
  if (student.gender) lines.push('Gender (shared by student): ' + student.gender + '.');
  if (student.heritage) lines.push('Heritage / languages: ' + student.heritage + '.');
  var ecs = (student.ecs || []).filter(function (e) { return e && String(e.name || '').trim(); })
    .map(function (e) { return e.name + ' (' + (e.type || 'activity') + ', ' + (e.role || 'member') + ', ' + (e.level || 'school') + ' level)'; });
  if (ecs.length) lines.push('Activities, awards, publications and research: ' + ecs.join('; ') + '.');
  if (collegeNames && collegeNames.length) lines.push('Colleges on their list: ' + collegeNames.slice(0, 15).join('; ') + '.');

  return [
    'Find scholarships this student can apply to. Today is ' + (today || new Date().toISOString().slice(0, 10)) + '.',
    '',
    'Student profile:',
    lines.map(function (l) { return '- ' + l; }).join('\n'),
    '',
    offline
      ? 'You cannot browse the web. From what you know, list 10-15 well-established scholarships that recur every year and fit this student. Give an official URL only when you are confident it is correct; otherwise leave url out. Give deadlines as the usual month and write "confirm on site".'
      : 'Search the web and return 10-15 scholarships whose next deadline is after today (or that recur annually with a known next cycle).',
    'Mix: local (Staten Island / NYC / New York State), national merit and STEM awards, awards tied to the student\'s activities or background, and named merit scholarships at the listed colleges.',
    'Refer to the student as "the student" (no he/she) unless a gender is listed above.',
    offline
      ? 'Skip anything you are not sure exists. Do not invent amounts or deadlines; write "varies" or "see site" when unknown.'
      : 'Only include a scholarship if you found its official page in your search results; use that page\'s URL. Skip anything you cannot verify. Do not invent amounts or deadlines — write "varies" or "see site" when unknown.',
    '',
    'Reply with a short sentence, then a JSON array in a ```json fenced block, each item:',
    '{"name": str, "sponsor": str, "amount": str, "deadline": str, "eligibility": str, "url": str, "why": str (one line on why it fits this student)}',
  ].join('\n');
}

function extractScholarshipJson(text) {
  var m = String(text).match(/```json\s*([\s\S]*?)```/);
  var raw = m ? m[1] : null;
  if (!raw) { var a = text.indexOf('['), b = text.lastIndexOf(']'); if (a >= 0 && b > a) raw = text.slice(a, b + 1); }
  if (!raw) return [];
  try {
    var arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter(function (x) { return x && x.name; }) : [];
  } catch (e) { return []; }
}

/* Browser call. Returns { items, note } or throws an Error with a readable message. */
async function findScholarships(apiKey, student, collegeNames) {
  if (!apiKey) throw new Error('Add your Claude API key first (it stays in this browser).');
  var messages = [{ role: 'user', content: scholarshipPrompt(student, collegeNames) }];
  var data = null;
  for (var turn = 0; turn < 4; turn++) {
    var res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: CLAUDE_MODEL,
        max_tokens: 16000,
        fallbacks: 'default',
        tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 24 }],
        messages: messages,
      }),
    });
    data = await res.json().catch(function () { return null; });
    if (!res.ok) {
      var msg = data && data.error ? data.error.message : ('HTTP ' + res.status);
      if (res.status === 401) msg = 'The API key was rejected. Check it and try again.';
      if (res.status === 429) msg = 'Rate limited by the Claude API. Wait a minute and try again.';
      throw new Error(msg);
    }
    if (data.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: data.content }); continue; }
    break;
  }
  if (data.stop_reason === 'refusal') throw new Error('The request was declined. Try removing optional details and search again.');
  // Citations split one answer into several text blocks; join without separators so JSON strings stay intact.
  var text = (data.content || []).filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('');
  var items = extractScholarshipJson(text);
  // The prose before the JSON carries Claude's caveats (unconfirmed dates, eligibility to check); shown collapsed.
  var summary = text.split('```')[0].replace(/\*\*/g, '').trim().slice(0, 2000);
  return { items: items, summary: summary, note: items.length ? '' : 'No scholarships could be read from the response.' };
}

/* Default for the Netlify / local copies: the Apps Script web app runs the search with the owner's key, so students
 * never need one (the key never reaches the browser). Plain-text POST avoids a CORS preflight. */
var SCHOLARSHIP_SERVER = 'https://script.google.com/macros/s/AKfycbxKfDe3rqQb79tee41MZX_184nLgMYL-LFE4LF-TgyDshQjh8UAMyPWb601Q9kz4GG1/exec';
async function findScholarshipsViaServer(student, collegeNames) {
  var res = await fetch(SCHOLARSHIP_SERVER, { method: 'POST', body: JSON.stringify({ action: 'scholarships', student: student, collegeNames: collegeNames }) });
  var data = await res.json().catch(function () { return null; });
  if (!data) throw new Error('The scholarship server did not answer. Try again in a minute.');
  if (!data.ok) throw new Error(data.error || 'The scholarship search failed.');
  return data.result;
}

/* Hosted on claude.ai: ask Claude on the viewer's own account through the artifact `sample` capability.
 * It can't browse, so the prompt asks for well-established scholarships and flags dates to confirm. */
async function findScholarshipsSample(sample, student, collegeNames) {
  var r = await sample(scholarshipPrompt(student, collegeNames, null, true), { modelTier: 'default' });
  var text = (r && r.text) || '';
  var items = extractScholarshipJson(text);
  var summary = text.split('```')[0].replace(/\*\*/g, '').trim().slice(0, 2000);
  return { items: items, summary: summary, note: items.length ? '' : 'No scholarships could be read from the response.' };
}

if (typeof module !== 'undefined') module.exports = { scholarshipPrompt: scholarshipPrompt, extractScholarshipJson: extractScholarshipJson, findScholarships: findScholarships };
