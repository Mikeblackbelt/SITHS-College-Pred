// Build: data/*.json -> data/bundle.js (for src/app.html during development)
//                        dist/index.html (one self-contained file to share privately).
// Both outputs contain scraped Naviance data and are gitignored.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const readJson = (p, dflt) => { try { return JSON.parse(rd(p)); } catch { return dflt; } };

const colleges = readJson('data/colleges.json', null);
if (!colleges) { console.error('Missing data/colleges.json — run scripts/prepare.mjs on the Naviance export first.'); process.exit(1); }
const niche = readJson('data/niche.json', []);
const usnews = readJson('data/usnews.json', null);

// JSON inside <script>: escape "<" so a "</script>" in any string can't break out.
const js = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
const bundle = `var COLLEGES=${js(colleges)};\nvar NICHE=${js(niche)};\nvar USNEWS=${js(usnews)};\n`;
fs.writeFileSync(path.join(root, 'data/bundle.js'), bundle);

let html = rd('src/app.html');
html = html.replace('<script src="../data/bundle.js"></script>', () => `<script>${bundle}</script>`);
for (const f of ['params.js', 'courses.js', 'model.js', 'csv.js', 'scholarships.js', 'ui.js']) {
  html = html.replace(`<script src="${f}"></script>`, () => `<script>\n${rd('src/' + f)}\n</script>`);
}
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/index.html'), html);
console.log(`Built dist/index.html (${(html.length / 1e6).toFixed(2)} MB): ${colleges.length} colleges, ${niche.length} Niche rows, US News ${usnews ? 'yes' : 'no'}.`);
