// Corrects colleges whose Naviance profile belongs to a different school (see scripts/profile-fixes.json).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const fixes = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'profile-fixes.json'), 'utf8'));

export function applyProfileFixes(colleges, log = () => {}) {
  let n = 0;
  for (const c of colleges) {
    const f = fixes[c.n];
    if (!f || !c.p) continue;
    for (const k of f.clear || []) c.p[k] = null;
    Object.assign(c.p, f.set || {});
    c.p.fixed = f.why;
    n++;
  }
  const missing = Object.keys(fixes).filter((k) => !k.startsWith('_') && !colleges.some((c) => c.n === k));
  if (missing.length) log(`profile fixes: not found in data: ${missing.join(', ')}`);
  log(`profile fixes applied to ${n} colleges`);
  return colleges;
}
