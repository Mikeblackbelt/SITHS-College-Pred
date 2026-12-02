# SITHS College Predictor

Admission-odds estimates for Staten Island Technical High School students, calibrated on past SITHS
applicants from Naviance. Several students at once, reach / target / safety suggestions, and a Claude-powered
scholarship search. Built for a CS-class hackathon. A temporary HTML page now; a Google Apps Script port follows review.

> Estimates, not promises. The data is SITHS's own history plus public rankings, and the model is simple on purpose.

## What it uses

| Source | What | Where |
|---|---|---|
| Naviance (scraped from a logged-in student session) | SITHS applied / accepted / enrolled per class year, accepted-student GPA & test quartiles, individual test-reporting applicants, college profiles (admit rate, cost by income, majors, merit scholarships, admission-factor importance) | `data/colleges.json` — **gitignored** |
| Niche | Overall grade and rank (2027 Best Colleges list) | `data/niche.json` — gitignored |
| U.S. News | 2027 National Universities and Liberal Arts ranks, from secondary sources | `data/usnews.json` — gitignored |
| SITHS 2026-27 Course Guide | Course catalog and AP placement by grade | `src/courses.js` |

The repo is public; the scraped data never is. `data/` and `dist/` are in `.gitignore`.

## How a number is made

All of it is in `src/model.js` (plain JS, runs unchanged in the browser, Node and Apps Script).

1. **Grading change.** Before 2025-26, every final course grade was rounded to a whole number (.5 down) and raised to the
   top of its letter band: 97–100 → 100, 93–96 → 96, 90–92 → 92, 87–89 → 89, 83–86 → 86, 80–82 → 82, 77–79 → 79,
   73–76 → 76, 70–72 → 72, 65–69 → 69. Every past application used only those years, so history stays on that scale and
   a student's 2025-26-and-later yearly averages are converted through the same table. Because only yearly averages are
   entered, the conversion assumes course grades spread about ±2.5 points around the average (93 → 94.3, 95 → 96.4,
   97 → 98.1). With only a cumulative GPA, the conversion is applied to the share of grades 9–11 in 2025-26 or later.
2. **Starting point.** SITHS's own admit rate at that college (recent classes weighted 1.5×; the class of 2027 is
   excluded because decisions are pending), blended with the college's national rate so small samples don't swing wildly.
   Naviance's applied-minus-admitted count treats unreported outcomes as rejections, so the starting rate is recalibrated
   with a fitted intercept and scale. Years where Naviance shows more admits than applications (CUNY uses one application
   for many campuses) are dropped; if too little clean history is left, the row starts from the national rate and says so.
3. **GPA and tests.** Distance from the average SITHS applicant to that college, with a slope fitted on every
   test-reporting SITHS applicant pooled across colleges and steeper at more selective schools. Colleges with 15+ decided
   individual applicants get their own small adjustment to the starting rate and GPA slope, shrunk toward the pooled model.
   A test score below the usual range is ignored at test-optional colleges, since the student wouldn't send it.
4. **Labelled adjustments** (heuristics, not fitted), each scaled by how important the college says the factor is
   and by selectivity: course rigor (APs taken vs. the SITHS caps 0 / 2 (+1 for AP Precalc after Algebra II) / 4 / 4,
   plus Multivariable Calc, SERP and college courses), activities, sports, research, work and volunteering
   (level × role × years), awards (level × placement) and publications (venue × authorship), residency (only for students
   outside NY — NYC residency is already in SITHS history), first-generation, legacy, ED / EA.
5. **Race and ethnicity are never used for odds** (race-conscious admissions ended with *SFFA v. Harvard*, 2023).
   They're optional and used only to match scholarships.
6. **Buckets:** reach under 25%, target 25–65%, safety over 65%. A college admitting under 15% overall is always a reach.

`npm run fit` refits the slopes and reports 5-fold cross-validation (folds split by college) against the
SITHS-rate-only baseline; results are written to `src/params.js` and shown in the page header.

## Current data and accuracy (Dec 2026 scrape)

- 480 colleges with 2+ SITHS applications; 43,373 past applications (classes 2016–2026); 8,890 individual
  test-reporting applicants used to fit the slopes.
- 5-fold cross-validation by college on 8,859 test-reporting applicants (a waitlist with no recorded outcome counts as
  not admitted): **Brier 0.109** against 0.141 for SITHS's raw admit rate at each college alone. (AUC is 0.92 vs 0.90,
  but most of that comes from colleges differing in selectivity, so the Brier gain is the more honest number.)
- Calibration by fifths of predicted probability (predicted → actually admitted): 3% → 6%, 18% → 18%, 53% → 46%,
  87% → 90%, 97% → 98%.
- Per-college adjustments, checked on held-out applicants within each college: Brier 0.110 → 0.106.
- Caveat: everything is fitted on applicants who reported a test score, who skew stronger than the average applicant,
  and Naviance gives their points without class years.
- Niche grades for 214 of the 224 colleges with 10+ SITHS applicants; U.S. News ranks for 134.

## Run it

```bash
npm test                 # unit tests (synthetic data only)
npm run fit              # fit slopes on data/colleges.json -> src/params.js
npm run build            # data/*.json -> data/bundle.js + dist/index.html (single file)
```

Open `dist/index.html`, or serve the repo root (`python -m http.server`) and open `src/app.html`.

Student entries stay in the browser's local storage. CSV import/export columns:
`name, gradYear, gpa_9, gpa_10, gpa_11, gpa_12, gpaCum, sat, act, state, borough, firstGen, income, major, courses, ecs, colleges`
(see `src/csv.js` for the list formats, and `examples/sample_students.csv`).

## Scholarships

The page calls the Claude API (`claude-opus-5-5` with the web-search tool) straight from the browser using a key
the user pastes in; the key stays in that browser's local storage. The prompt carries profile attributes only — never
the student's name. Results list only scholarships whose official page was found. Merit scholarships Naviance lists
for each college on the student's list are shown too, offline.

## Limits worth knowing

- Naviance shows individual points only for applicants who reported a test score, and without class years, so the
  slope is fitted on that subset.
- Rigor, activities and the other adjustments are judgment calls with documented sizes, not learned from data.
- U.S. News ranks below #100 (national) and #49 (liberal arts) come from one secondary source.
- Odds for lower GPAs at the most selective colleges run high. At Cornell the model gives a 93–95 student about 5–7%,
  while about 1 in 107 SITHS test-reporters below 96 was admitted. They stay in the reach bucket either way.
- The black tick on each bar (Naviance's raw SITHS admit share) runs low, because Naviance counts unreported outcomes
  as rejections.
- Scholarship searches take about 1–1.5 minutes and cost a few API calls with up to 24 web searches each. Results include deadlines Claude could not confirm for the next cycle; check each official page.
