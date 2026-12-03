// Build: data/*.json -> data/bundle.js (for src/app.html during development)
//                        dist/index.html (one self-contained file to share privately).
// Both outputs contain scraped Naviance data and are gitignored.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyProfileFixes } from './fixes.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const readJson = (p, dflt) => { try { return JSON.parse(rd(p)); } catch { return dflt; } };

const colleges = readJson('data/colleges.json', null);
if (!colleges) { console.error('Missing data/colleges.json — run scripts/prepare.mjs on the Naviance export first.'); process.exit(1); }
applyProfileFixes(colleges, console.log);
const niche = readJson('data/niche.json', []);
// Niche grades looked up page-by-page for colleges the list scrape missed: "<uuid prefix>\t<grade>\t<Niche name>".
try {
  for (const line of rd('data/niche_extra.tsv').split(/\r?\n/)) {
    const [prefix, grade] = line.split('\t');
    const c = prefix && grade && colleges.find((x) => x.u.startsWith(prefix));
    if (c) niche.push({ n: c.n, st: c.p.st, grade, rank: null });
  }
} catch { /* optional file */ }
const usnews = readJson('data/usnews.json', null);

// JSON inside <script>: escape "<" so a "</script>" in any string can't break out.
const js = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
const bundle = `var COLLEGES=${js(colleges)};\nvar NICHE=${js(niche)};\nvar USNEWS=${js(usnews)};\n`;
fs.writeFileSync(path.join(root, 'data/bundle.js'), bundle);

let html = rd('src/app.html');
html = html.replace('<script src="../data/bundle.js"></script>', () => `<script>${bundle}</script>`);
for (const f of ['params.js', 'courses.js', 'model.js', 'csv.js', 'scholarships.js', 'ui.js', 'bridge.js']) {
  html = html.replace(`<script src="${f}"></script>`, () => `<script>\n${rd('src/' + f)}\n</script>`);
}
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/index.html'), html);
console.log(`Built dist/index.html (${(html.length / 1e6).toFixed(2)} MB): ${colleges.length} colleges, ${niche.length} Niche rows, US News ${usnews ? 'yes' : 'no'}.`);

// Hosted copy for a private claude.ai artifact: page content only (the host adds doctype/head/body),
// with the college data in a separate data.js beside it. Also gitignored (under dist/).
{
  const scripts = ['params.js', 'courses.js', 'model.js', 'csv.js', 'scholarships.js', 'ui.js', 'bridge.js'];
  let page = rd('src/app.html');
  const head = page.slice(page.indexOf('<title>'), page.indexOf('</head>'));
  let body = page.slice(page.indexOf('<body>') + 6, page.indexOf('</body>'));
  body = body.replace('<script src="../data/bundle.js"></script>', '<script src="data.js"></script>');
  for (const f of scripts) body = body.replace(`<script src="${f}"></script>`, () => `<script>\n${rd('src/' + f)}\n</script>`);
  fs.mkdirSync(path.join(root, 'dist/host'), { recursive: true });
  fs.writeFileSync(path.join(root, 'dist/host/index.html'), head.replace(/<link rel="preconnect"[^>]*>\n?/, '') + body);
  fs.writeFileSync(path.join(root, 'dist/host/data.js'), bundle);
  console.log('Built dist/host/ (page + data.js) for hosting as a private artifact.');
}

// Netlify copy: the single-file page, served behind the shared-password edge function.
fs.mkdirSync(path.join(root, 'dist/netlify'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/netlify/index.html'), html);
