# SITHS College Predictor — Design

Approved in chat 2026-12-01. Built for a CS-class hackathon.

## Intent
SITHS students (several at once) enter their record. The tool estimates admission probability
per college, buckets colleges into reach / target / safety, and finds scholarships that fit.
Starts as a local HTML page for review; later ported to Google Apps Script.

## Data
- **Naviance (scraped through the user's logged-in browser, gitignored `data/`)** — for 487 colleges with
  ≥2 SITHS applications: applied / accepted / enrolled per class year (2016–2026; 2027 = pending, excluded),
  accepted-student GPA / weighted GPA / SAT / ACT 25th–75th percentiles, all-applicant GPA average,
  individual test-reporting applicants `[gpa, sat1600, act, result, appType, testOptional]` (no year),
  and the college profile (acceptance rate, test ranges, location, size, costs by income, grad rate,
  majors, merit scholarships, admission-factor importance).
- **Niche** — overall grade from Niche list pages read in the user's browser, plus a page-by-page lookup for
  colleges the list missed (`data/niche_extra.tsv`).
- **US News** — rank from search, never from memory.

## Grading change (replaces the earlier flat +2)
Before 2025-26, each final course grade was rounded to a whole number (.5 down) and raised to the top of
its letter band (97–100→100, 93–96→96, 90–92→92, 87–89→89, 83–86→86, 80–82→82, 77–79→79, 73–76→76,
70–72→72, 65–69→69; F unchanged). The cumulative GPA is the average of those rounded course grades (Naviance
GPAs are continuous). All history sits on that scale. Students enter GPA per school year; years from 2025-26
on are converted with the expected rounded value, assuming course grades ~ Normal(average, 2.5) capped at 100.
Cumulative-only entries are converted for the share of grades 9–11 in 2025-26 or later.

## Model (per student × college, logit space)
1. **Base rate**: SITHS accepted / applied (classes ≤2026, recency-weighted), shrunk toward the national
   acceptance rate with a Beta prior (strength ≈ 10 pseudo-applications), then recalibrated with a fitted
   intercept + scale (Naviance counts unreported outcomes as denials). Years with admits > applications
   (CUNY) are dropped; under 20 clean applications left → national rate only, flagged in the UI.
2. **GPA term**: slope × (student GPA − center), center = the all-applicant SITHS GPA average for that
   college (accepted-quartile midpoint − 1 when missing). The slope is fitted on all pooled individual points
   and grows with selectivity; colleges with ≥15 decided points get a ridge-shrunk intercept/slope adjustment.
   Optional SAT/ACT term the same way.
3. **Adjustments (labelled heuristics, not fitted)**: rigor (APs vs SITHS caps 0/2(+1 AP Precalc)/4/4
   plus Multivariable Calc, SERP, college courses), ECs and clubs (tiered by level and leadership), in-state
   residency for publics and distance, first-gen, legacy, ED/EA. Each is scaled by the college's stated
   importance for that factor (Very Important / Important / Considered / Not Considered).
4. **Race/ethnicity is never used in admission odds** (illegal since SFFA v. Harvard, 2023). Demographics
   are used for scholarship matching only.
5. **Buckets**: reach < 25%, target 25–65%, safety > 65%; national rate < 15% is always a reach.
   Probabilities are clipped to [1%, 97%].
6. **Validation**: 5-fold cross-validation split by college (Brier, AUC, calibration bins) for the pooled
   model; within-college 5-fold on held-out applicants for the per-college adjustment. Results in the README.

## App
- `src/model.js` — pure JS, no modules or DOM, so it ports to Apps Script unchanged. Tested with `node --test`.
- `src/app.html` + `src/ui.js` — multi-student input (form + CSV import/export), results per student,
  filters (state, size, major area, cost), college suggestions per bucket.
- `scripts/build.mjs` — inlines `data/colleges.json` into `dist/index.html` (gitignored).
- Scholarships: Naviance merit scholarships per college (offline), plus a Claude API call with the
  web-search tool, using a key entered at runtime and kept only in the browser. The prompt contains
  profile attributes only, never names.
- Apps Script port comes after review.

## Non-goals
Not a guarantee; no student data stored server-side; no bypassing bot protection.
