// Validate the Naviance export (downloaded from the browser) and write data/colleges.json.
// Usage: node scripts/prepare.mjs path/to/siths_naviance.json
import fs from 'node:fs';

const src = process.argv[2];
if (!src) { console.error('Usage: node scripts/prepare.mjs <siths_naviance.json>'); process.exit(1); }
const rows = JSON.parse(fs.readFileSync(src, 'utf8'));
if (!Array.isArray(rows)) throw new Error('Expected an array of college records');
const ok = rows.filter((r) => r && r.u && r.n && r.y && r.p);
const bad = rows.length - ok.length;
// Drop anything that is not college-level aggregate data (defensive: no per-user fields allowed).
for (const r of ok) { delete r.userInfo; }
const pts = ok.reduce((s, r) => s + (r.pts ? r.pts.length : 0), 0);
const apps = ok.reduce((s, r) => s + Object.entries(r.y).filter(([k]) => +k < 2027).reduce((a, [, v]) => a + (v[0] || 0), 0), 0);
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync('data/colleges.json', JSON.stringify(ok));
console.log(`data/colleges.json: ${ok.length} colleges (${bad} malformed dropped), ${apps} past applications, ${pts} individual points.`);
