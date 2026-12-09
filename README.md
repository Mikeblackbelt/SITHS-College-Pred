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
   The college's overall admit rate also gets its own fitted weight on top of the SITHS-history blend.
4. **Application plan, fitted on SITHS applicants.** Compared with RD applicants to the same college, ED / ED2 / REA
   applicants had about 3.0× the odds of admission and EA applicants about 1.9× (REA has too few SITHS applicants to fit
   alone, so it shares the ED estimate).
5. **Labelled adjustments** (heuristics, not fitted), each scaled by how important the college says the factor is
   and by selectivity: course rigor (APs taken vs. the SITHS caps 0 / 2 (+1 for AP Precalc after Algebra II) / 4 / 4,
   plus Multivariable Calc, SERP and college courses), activities, sports, research, work and volunteering
   (level × role × years), awards (level × placement) and publications (venue × authorship), residency (only for students
   outside NY — NYC residency is already in SITHS history), first-generation, legacy.
6. **Race and ethnicity are never used for odds** (race-conscious admissions ended with *SFFA v. Harvard*, 2023).
   They're optional and used only to match scholarships.
7. **Buckets:** reach under 25%, target 25–65%, safety over 65%. A college admitting under 15% overall is always a reach.

`npm run fit` refits the slopes and reports 5-fold cross-validation (folds split by college) against the
SITHS-rate-only baseline; results are written to `src/params.js` and shown in the page header.

## Current data and accuracy (Dec 2026 scrape)

- 480 colleges with 2+ SITHS applications; 43,373 past applications (classes 2016–2026); 8,890 individual
  test-reporting applicants used to fit the slopes.
- 5-fold cross-validation by college on 8,859 test-reporting applicants (a waitlist with no recorded outcome counts as
  not admitted): **Brier 0.105** against 0.141 for SITHS's raw admit rate at each college alone (0.109 before the plan
  and overall-rate terms were added). AUC is 0.93 vs 0.90, but most of that comes from colleges differing in
  selectivity, so the Brier gain is the more honest number.
- Calibration by fifths of predicted probability (predicted → actually admitted): 4% → 5%, 18% → 17%, 51% → 46%,
  89% → 91%, 98% → 97%.
- Per-college adjustments, checked on held-out applicants within each college: Brier 0.105 → 0.104.
- Tried and not kept (no held-out gain): separate GPA slope below the college's average, SAT × selectivity, SAT
  penalty only at test-required colleges, GPA × SAT, heavier recency weights, isotonic recalibration.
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

## Hosting (Netlify)

The live copy is a public Netlify site: https://siths-college-odds.netlify.app. Netlify serves the single-file build
(it embeds the college data); nothing is built there because the data stays out of git, and an `X-Robots-Tag` header
keeps it out of search results. To update it:

```bash
npm run build && netlify deploy --prod
```

## Google Apps Script version

`apps-script/Code.gs` serves the same dashboard as a web app and runs the scholarship search on the server with the
owner's Claude key, so visitors don't need one. Anyone with the link can use it without signing in; to bound spending,
searches are capped site-wide (15 a day by default, `DAILY_SEARCH_LIMIT` in Script properties) and a repeat search for
the same profile within 6 hours reuses the saved answer. The key comes from the `CLAUDE_API_KEY` Script property, or
from `apps-script.local.json` (gitignored) at build time.

```bash
npm run build:gas                 # dist/gas: page, data split into include files, server code
cd dist/gas && clasp push --force && clasp redeploy <deploymentId>
```

First deploy: `clasp create --type webapp --rootDir .` inside `dist/gas` (then copy `apps-script/appsscript.json` back,
since create overwrites it), `clasp push`, `clasp deploy`, and run `testClaudeKey` once in the editor to authorize.

## Google Classroom grades

A second, separate Apps Script web app, "SITHS Classroom Grades" (`apps-script/grades/`), lets a student pull their
current yearly average from Google Classroom instead of typing it. It runs as the student who opens it (they sign in with
Google), never as the owner, and asks for two read-only scopes only:

- `classroom.courses.readonly`: their active classes and each class's grading settings
- `classroom.coursework.me.readonly`: published assignments and their own returned grades

For each active class it averages the returned grades the way the class is set up in Classroom: total points (points
earned / points possible), or weighted by category (each category's points average times its weight; categories with
nothing graded yet are left out and the other weights scaled up). Ungraded assignments, work without a grade and
excused work are skipped. Classes whose teacher hides the overall grade are flagged. The math is in
`apps-script/grades/grades-math.js` with its assumptions written at the top. The page shows each class, an average of the
ticked classes (untick homeroom, lunch and the like), and that it is "so far this year" from returned assignments only.

The grades go straight to the student's browser; nothing is stored or logged on the server. The "Open in SITHS College
Odds" buttons pass the average in the URL fragment (`#classroom=...`, after the `#`), which browsers never send to any
server. `src/classroom-import.js` on the dashboard reads it, checks it, and asks which student and grade it belongs to
before saving. Matching SITHS courses can be added too if the student ticks them.

```bash
npm run build:gas-grades          # dist/gas-grades: Code.js, GradesMath.js, index.html, appsscript.json
cd dist/gas-grades && clasp push --force && clasp redeploy <deploymentId>
```

First deploy: `clasp create --type webapp --title "SITHS Classroom Grades" --rootDir .` inside `dist/gas-grades`, then
`npm run build:gas-grades` again (create overwrites `appsscript.json`), `clasp push --force`, `clasp deploy`.

School Google Workspace accounts (NYC DOE accounts included) may block apps the school hasn't approved, especially
unverified ones that ask for Classroom access. If students see "access blocked" or a similar error, the school's Google
admin would have to allow the app. Students can always type their average into the dashboard by hand.

## Google Sheets

A Google Sheet with a bound script (`apps-script/sheets/`) runs the same model for a whole roster at once. The menu
**SITHS College Odds** has:

- **Set up sheets**: adds a `Students` sheet with the CSV import columns (bold, frozen header, notes on the list
  columns) and two made-up example rows, plus empty `Results` and `Guidance` sheets. Existing student rows are kept.
- **Calculate odds**: rewrites `Results`: one row per student and college (matched name, plan, chance, reach / target /
  safety coloured, SITHS admitted of applied, overall admit rate, U.S. News rank) and, to the right, each student's
  chance of at least one admit in the Top 20 / Top 50 / Top 100 / Ivy+, the college names that didn't match (fix the
  spelling and run it again) and any skipped rows.
- **Guidance**: list balance, early plans and test-score advice for each student, and for non-seniors the average
  needed in the remaining grades, SAT needed, open AP slots and activity suggestions.
- **Find scholarships for selected row**: runs the web search for the student on the selected `Students` row and
  writes the results to `Scholarships` (about 1.5 minutes). The search runs on the dashboard's Apps Script server with
  the owner's key, daily cap and cache, so there is no key in the sheet. Only profile fields are sent, never the name.
- **Open the web dashboard**: links to the website and the Apps Script version.

`=SITHS_CHANCE(gpa, college, [sat], [plan], [gradYear])` gives one chance (0-1; format the cell as %) for a cumulative
GPA at a college, or a message if the name isn't found. Rows use the CSV rules: `gpa_9`..`gpa_12` per grade (or
`gpaCum`), `courses` as `10:AP Physics 1; ...`, `ecs` as `name|role|level|years|type; ...`, `colleges` as
`Cornell University|ED; ...`. Optional extra columns `race`, `gender` and `heritage` are used for scholarship matching only.

```bash
npm run build:gas-sheets          # dist/gas-sheets: Code.js, model files, college data split into data_*.js
cd dist/gas-sheets && clasp push --force
```

First time: `clasp create --type sheets --title "SITHS College Odds (Sheet)" --rootDir .` inside `dist/gas-sheets`
(it makes a new spreadsheet in your Drive), then `node scripts/build-gas-sheets.mjs` again (create overwrites
`appsscript.json`; the build also writes the file order into `.clasp.json` so the data and model load before
`Code.js`), then `clasp push --force`. Open the spreadsheet and reload it once; the menu appears after a few seconds.
The first menu click asks for authorization: choose your account, then **Advanced → Go to SITHS College Odds (Sheet)
(unsafe) → Allow** (the script is unverified). It asks to edit this spreadsheet only, show menus and dialogs, and
connect to an external service (the scholarship server).

## Course requirements

`src/courses.js` holds the SITHS requirements. Required courses are filled in for any grade with an entry, and count
toward APs and rigor. The Courses section and `check_schedule` flag anything missing or not allowed.

| Grade | Always | Pick |
|---|---|---|
| 9 | Russian, English 1 & 2, Chemistry / Lab, AP World 1 & 2 (no exam) | one math (Algebra I, Geometry, Algebra II); one semester of Intro CS or Intro AV |
| 10 | English 3 & 4, AP World A 3 & 4 (exam) | Russian (basic or heritage advanced); math (Geometry, Algebra II or AP Precalculus, following 9th grade); Physics / Lab or AP Physics 1 (AP Physics 1 rules out AP CSP). CSP and CAD optional |
| 11 | AP US History | anything else |
| 12 | | at least one of AP US Government, AP Macroeconomics, Participation in Government |

## Control it from Claude (MCP)

`mcp/server.mjs` is an MCP server that drives the dashboard open in your browser, so Claude's edits show up live.

```bash
npm install && npm run build
```

- **Claude Code:** the repo's `.mcp.json` registers it as `siths-dashboard`; approve it when Claude Code asks.
- **Claude Desktop / other clients:** add `{"command": "node", "args": ["<repo>/mcp/server.mjs"]}` to the client's MCP config.

On the first tool call it opens `http://127.0.0.1:8765` (set `SITHS_MCP_PORT` to change it). Keep that tab open; the
header shows "Claude connected" and what Claude last did. Student data stays in that browser's local storage, as before.

Tools: `list_students`, `get_student`, `add_student`, `update_student`, `remove_student`, `show`, `get_course_catalog`,
`set_courses`, `check_schedule`, `set_activities`, `search_colleges`, `set_colleges`, `get_predictions`,
`suggest_colleges`, `compare_students`, `get_scholarship_profile`, `show_scholarships`, `export_csv`, `import_csv`.
For scholarships without an API key, Claude takes the anonymized profile from `get_scholarship_profile`, searches with
its own web tools and puts verified results on the page with `show_scholarships`.

The bridge listens only on 127.0.0.1 and accepts calls only from the page it serves (Host, Origin and a custom header are
checked), so other websites can't drive it. The same calls are available in the browser console as `window.SITHS`.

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
