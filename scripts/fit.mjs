// Fit the GPA / test slopes on all pooled Naviance applicant points, cross-validate, and write src/params.js.
// Usage: node scripts/fit.mjs data/colleges.json
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../src/model.js');
import { applyProfileFixes } from './fixes.mjs';

const file = process.argv[2] || 'data/colleges.json';
const colleges = applyProfileFixes(JSON.parse(fs.readFileSync(file, 'utf8')), console.log);
const params = M.fitParams(colleges);
const cv = M.validate(colleges, params);
const r = (x, d = 3) => x == null ? null : +x.toFixed(d);
const report = { n: cv.n, brier: r(cv.brier), auc: r(cv.auc), baseBrier: r(cv.baseBrier), baseAuc: r(cv.baseAuc) };
console.log('Fitted params:', params);
console.log('5-fold CV by college (base = SITHS rate only):', report);
console.log('Calibration (predicted vs observed, equal-count bins):');
for (const b of cv.calibration) console.log(`  n=${b.n}  predicted ${(b.predicted * 100).toFixed(1)}%  observed ${(b.observed * 100).toFixed(1)}%`);
report.calibration = cv.calibration.map((b) => [r(b.predicted), r(b.observed)]);
const va = M.validateAdj(colleges, params);
console.log('Per-college adjustment, within-college 5-fold on held-out applicants:', va);
report.perCollege = { n: va.n, pooledBrier: r(va.pooledBrier), adjustedBrier: r(va.adjustedBrier), pooledAuc: r(va.pooledAuc), adjustedAuc: r(va.adjustedAuc) };
fs.writeFileSync(new URL('../src/params.js', import.meta.url),
  '/* Written by scripts/fit.mjs from the pooled Naviance points. Only fitted coefficients live here — no student data. */\n' +
  `var FITTED_PARAMS = ${JSON.stringify({ slope0: r(params.slope0, 4), slopeSel: r(params.slopeSel, 4), slopeSat: r(params.slopeSat, 4), icpt: r(params.icpt, 4), scale: r(params.scale, 4), priorN: params.priorN })};\n` +
  `var FIT_REPORT = ${JSON.stringify(report)};\n`);
