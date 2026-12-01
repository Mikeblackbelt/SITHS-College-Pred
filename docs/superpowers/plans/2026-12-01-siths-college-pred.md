# SITHS College Predictor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local HTML page that, for several SITHS students at once, estimates per-college admission odds from scraped Naviance history, buckets reach/target/safety, and finds scholarships.

**Architecture:** `src/model.js` is pure ES5-compatible JS (no modules, no DOM) holding all scoring logic, so it ports to Apps Script unchanged. `src/ui.js` + `src/app.html` render input/results. `scripts/build.mjs` inlines gitignored `data/*.json` into gitignored `dist/index.html`.

**Tech Stack:** Vanilla JS, Node 20+ `node --test`, no npm dependencies.

**Spec:** `docs/superpowers/specs/2026-12-01-siths-college-pred-design.md`

## Global Constraints
- Historical GPA scale = inflated; student years ≥ 2025-26 get `+2` (`INFLATION_PTS = 2`).
- Class year 2027+ excluded from history (pending outcomes).
- Race/ethnicity never enters `predict()`; used only in `scholarshipPrompt()`.
- Buckets: reach `< 0.25`, target `0.25–0.65`, safety `> 0.65`; national rate `< 15` ⇒ always reach. Clip p to `[0.01, 0.97]`.
- AP caps per grade: 9 → 0, 10 → 2 (3 if AP Precalc and Algebra II done before 10th), 11 → 4, 12 → 4.
- No real student data in tests or committed files; `data/` and `dist/` stay gitignored.
- Claude API key entered at runtime, stored only in `localStorage`; prompts never include names.

## Review Focus
1. Student with only cumulative GPA (no per-year) → prorated inflation shift, no crash. (Task 1 test `cumulativeOnly`.)
2. College with no accepted quartiles and no points (e.g. 2 apps) → falls back to national rate + all-applicant avg; p still finite. (Task 2 test `sparseCollege`.)
3. College with `p.rate` missing → prior uses SITHS rate alone with wider shrink, never NaN. (Task 2 test `noNationalRate`.)
4. More APs entered than the cap for a grade → rigor capped at 1.0 and a warning returned. (Task 1 test `apOverCap`.)
5. CSV row with blank/garbled fields → row skipped with an error message, other students still scored. (Task 4 test `badCsvRow`.)

---

### Task 1: Student normalization (GPA scale + rigor)

**Files:** Create `src/model.js`, `tests/model.student.test.mjs`

**Interfaces — Produces:**
- `normalizeStudent(s) -> { gpaHist:number, rigor:number(0..1), warnings:string[] }`
  where `s = { gradYear, gpaByYear?:{ '2023-24':95.1, ... }, gpaCum?, courses:[{name, grade, ap:boolean}], ... }`
- `apCapFor(grade:number, courses) -> number`
- Exported via `if (typeof module!=='undefined') module.exports = {...}`.

- [ ] Tests: `perYear` — years 2024-25:95, 2025-26:93 → gpaHist 95.0 (mean of 95 and 95); `cumulativeOnly` — gradYear 2027, gpaCum 94 → 94 + 2×(1/3) ≈ 94.67 (one of 9–11 years is ≥2025-26); `apOverCap` — 3 non-Precalc APs in grade 10 → rigor ≤ 1, warning contains "cap"; `precalcBonus` — grade 10 with AP Precalc + Algebra II earlier → cap 3.
- [ ] Run `node --test tests/` → FAIL.
- [ ] Implement. Rigor = Σ APs / Σ caps over completed grades (0.7 weight) + advanced electives (Multivariable Calc, SERP, college/dual-enrollment courses; 0.1 each, capped at 0.3).
- [ ] Run → PASS. Commit.

### Task 2: College prediction

**Files:** Modify `src/model.js`; Create `tests/model.predict.test.mjs`, `scripts/fit.mjs`

**Interfaces — Consumes:** `normalizeStudent`. **Produces:**
- `collegeStats(c) -> { sithsRate, nApplied, center, nationalRate }` (c = scraped record)
- `predict(student, c, params) -> { p:number, bucket:'reach'|'target'|'safety', parts:{base, gpa, test, rigor, ec, local, firstGen, legacy, plan} }`
- `DEFAULT_PARAMS = { slope0, slopeSel, priorN: 10, ... }` — slope values written by `scripts/fit.mjs` into `src/params.js` (committed: only fitted coefficients, no data).
- `fitParams(colleges) -> params` and `validate(colleges, params) -> { brier, auc, n }`.

- [ ] Tests (synthetic colleges only): `higherGpaHigherP`; `selectiveAlwaysReach` (rate 8 ⇒ reach even at p 0.3); `sparseCollege`; `noNationalRate`; `raceIgnored` (changing `student.race` leaves p identical); `factorWeighting` (EC "Very Important" moves logit more than "Considered").
- [ ] Run → FAIL. Implement: logit(base) from Beta-shrunk SITHS rate (recency weights: class ≥2023 ×1.5); GPA term `slope(rate) × (gpaHist − center)`; test term analogous vs SAT quartiles; adjustments scaled by importance map `{Very Important:1, Important:0.6, Considered:0.3, Not Considered:0}` with max logit shifts rigor 0.6, ec 0.8, local 0.5, firstGen 0.3, legacy 0.4, ED 0.5 / EA 0.15.
- [ ] `scripts/fit.mjs data/colleges.json` fits slope by logistic regression on pooled points (gpa − center, outcome accepted=1, denied/waitlistedDenied=0, unknowns dropped), prints Brier/AUC, writes `src/params.js`.
- [ ] Run → PASS. Commit.

### Task 3: Suggestions + Niche/US News join

**Files:** Modify `src/model.js`; Create `tests/model.suggest.test.mjs`; data in `data/rankings.json` (gitignored)

**Produces:** `suggest(student, colleges, params, filters) -> { reach:[], target:[], safety:[] }` each sorted by p × fit score, top 8 per bucket; filters `{ states?, maxNetCost?, sizes?, majorArea? }`. Rankings joined by normalized name → `c.niche`, `c.usnews`.

- [ ] Tests: `filtersByState`, `bucketsNonOverlapping`, `ranksJoin` (name normalization "University, The" / punctuation).
- [ ] Implement, PASS, commit.

### Task 4: UI page + build

**Files:** Create `src/app.html`, `src/ui.js`, `src/csv.js`, `scripts/build.mjs`, `tests/csv.test.mjs`, `README.md`, `data/sample_students.csv` → actually `examples/sample_students.csv` (synthetic, committed)

**Produces:** `parseStudentsCsv(text) -> { students, errors }`; page with student tabs, add/remove student, per-year GPA, course picker from SITHS catalog (`src/courses.js`), EC list (name, role, level: school/regional/state/national/intl, years), demographics, location (zip/borough, state), college list search with per-college plan (RD/EA/ED), results table with p, bucket, parts breakdown, suggestions.
- [ ] Test `badCsvRow`, `roundTrip`. Implement. `node scripts/build.mjs` → `dist/index.html`; open in Chrome, enter 2 synthetic students, screenshot. Commit.

### Task 5: Scholarships

**Files:** Create `src/scholarships.js`; Modify `src/ui.js`

**Produces:** `scholarshipPrompt(student) -> string` (attributes only: grad year, state/borough, GPA band, intended major, ECs, demographics the student opted to share, first-gen, income band; no name); `findScholarships(apiKey, student) -> Promise<[{name, amount, deadline, url, why}]>` via `fetch('https://api.anthropic.com/v1/messages')` with `anthropic-dangerous-direct-browser-access: true`, model per claude-api skill, web_search tool, JSON output. Also lists Naviance merit scholarships of the student's target colleges.
- [ ] Test `promptHasNoName`. Implement. Manual check with user's key. Commit.

### Task 6: Apps Script port (after user review — not in this round)
