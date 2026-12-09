// Build the "SITHS Classroom Grades" Apps Script web app (apps-script/grades/) into dist/gas-grades (gitignored).
// Push it with clasp from that folder. No data, no secrets: it only reads the visiting student's own Classroom.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const out = path.join(root, 'dist/gas-grades');
fs.mkdirSync(out, { recursive: true });
// Clear old generated files but keep .clasp.json (the link to the Apps Script project).
for (const f of fs.readdirSync(out)) if (f !== '.clasp.json') fs.rmSync(path.join(out, f), { recursive: true, force: true });
const write = (f, s) => fs.writeFileSync(path.join(out, f), s);

const manifest = JSON.parse(rd('apps-script/grades/appsscript.json'));
if (manifest.webapp?.executeAs !== 'USER_ACCESSING') throw new Error('The grades app must run as the visiting user (USER_ACCESSING).');

write('Code.js', rd('apps-script/grades/Code.gs'));
write('GradesMath.js', rd('apps-script/grades/grades-math.js'));
write('index.html', rd('apps-script/grades/index.html'));
write('appsscript.json', JSON.stringify(manifest, null, 2) + '\n');

console.log(`Built dist/gas-grades: Code.js, GradesMath.js, index.html, appsscript.json (scopes: ${manifest.oauthScopes.join(', ')}).`);
