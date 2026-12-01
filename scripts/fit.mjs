// Fit the GPA / test slopes on all pooled Naviance applicant points, cross-validate, and write src/params.js.
// Usage: node scripts/fit.mjs data/colleges.json
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../src/model.js');

const file = process.argv[2] || 'data/colleges.json';
const colleges = JSON.parse(fs.readFileSync(file, 'utf8'));
const params = M.fitParams(colleges);
const cv = M.validate(colleges, params);
const r = (x, d = 3) => x == null ? null : +x.toFixed(d);
const report = { n: cv.n, brier: r(cv.brier), auc: r(cv.auc), baseBrier: r(cv.baseBrier), baseAuc: r(cv.baseAuc) };
console.log('Fitted params:', params);
console.log('5-fold CV by college (base = SITHS rate only):', report);
fs.writeFileSync(new URL('../src/params.js', import.meta.url),
  '/* Written by scripts/fit.mjs from the pooled Naviance points. Only fitted coefficients live here — no student data. */\n' +
  `var FITTED_PARAMS = ${JSON.stringify({ slope0: r(params.slope0, 4), slopeSel: r(params.slopeSel, 4), slopeSat: r(params.slopeSat, 4), priorN: params.priorN })};\n` +
  `var FIT_REPORT = ${JSON.stringify(report)};\n`);
