#!/usr/bin/env node
// SITHS College Odds — MCP server. Lets Claude (Claude Code, Claude Desktop, any MCP client) drive the
// dashboard: add students, set grades, courses, activities and college lists, read odds and suggestions,
// and put scholarships on the page. Every tool runs inside the open dashboard tab, so changes show up live
// and the page stays the one source of truth (student data lives in that browser's localStorage).
//
//   npm run build            # once, builds dist/index.html
//   npm run mcp              # or let your MCP client start it (see .mcp.json / README)
//
// stdout is the MCP channel; logs go to stderr.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { createBridge } from './bridge.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = +(process.env.SITHS_MCP_PORT || 8765);
const bridge = createBridge({
  port,
  htmlPath: path.join(root, 'dist', 'index.html'),
  log: (m) => process.stderr.write(`[siths-mcp] ${m}\n`),
  ...(process.env.SITHS_MCP_NO_OPEN ? { openBrowser: () => {} } : {}),
});

const server = new McpServer({ name: 'siths-college-odds', version: '1.0.0' }, {
  instructions:
    'Controls the SITHS College Odds dashboard open in the user\'s browser (it opens automatically on first use). ' +
    'Students are addressed by name or 1-based tab number; omit `student` to use the one on screen. ' +
    'GPAs are unweighted on the 100-point scale, entered per grade (9-12) or as a cumulative GPA. ' +
    'Use get_course_catalog for exact course names and the required-course rules before set_courses. ' +
    'Odds are estimates calibrated on past SITHS applicants; race is never used for odds. ' +
    'For scholarships: get_scholarship_profile, search the web yourself, then show_scholarships with verified results only.',
});

const studentRef = z.union([z.string(), z.number().int().positive()]).optional()
  .describe('Student name or 1-based tab number. Omit for the student shown in the dashboard.');
const profile = {
  name: z.string().max(60).optional().describe('Display name (stays in the browser).'),
  gradYear: z.number().int().min(2026).max(2030).optional().describe('Graduating class year.'),
  gpaByGrade: z.record(z.string().regex(/^(9|10|11|12)$/), z.number().min(50).max(105).nullable()).optional()
    .describe('Unweighted yearly averages by grade, e.g. {"9": 95.2, "10": 96.1}. null clears a year.'),
  gpaCum: z.number().min(50).max(105).nullable().optional().describe('Cumulative unweighted GPA, used only when no yearly GPAs are set.'),
  sat: z.number().int().min(400).max(1600).nullable().optional(),
  act: z.number().int().min(1).max(36).nullable().optional(),
  state: z.string().length(2).optional().describe('Home state code; NY for NYC students.'),
  borough: z.enum(['Staten Island', 'Brooklyn', 'Manhattan', 'Queens', 'Bronx', 'Outside NYC']).optional(),
  income: z.number().min(0).nullable().optional().describe('Household income in dollars per year (snapped to the page\'s bands). null = prefer not to say.'),
  firstGen: z.boolean().optional().describe('First in the family to attend college.'),
  major: z.string().max(120).optional().describe('Intended major area, e.g. "Engineering".'),
  race: z.string().max(120).optional().describe('Optional, scholarship matching only; never used for odds.'),
  gender: z.string().max(120).optional().describe('Optional, scholarship matching only.'),
  heritage: z.string().max(120).optional().describe('Optional heritage / languages, scholarship matching only.'),
};
const filters = z.object({
  states: z.string().optional().describe('Comma-separated state codes, e.g. "NY, NJ". Empty = any.'),
  maxNetCost: z.number().nullable().optional().describe('Max net cost per year in dollars.'),
  maxMiles: z.number().nullable().optional().describe('Max miles from home.'),
  majorArea: z.string().nullable().optional().describe('Major area the college must offer.'),
}).optional();
const mode = (what) => z.enum(['add', 'remove', 'replace']).optional().describe(`add (default) keeps existing ${what}; remove deletes the listed ones; replace swaps the whole list.`);

const READ = { readOnlyHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

function tool(name, title, description, inputSchema, method, annotations, timeoutMs) {
  server.registerTool(name, { title, description, inputSchema, annotations }, async (args) => {
    try {
      const result = await bridge.call(method, args || {}, timeoutMs ? { timeoutMs } : undefined);
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    } catch (e) {
      return { isError: true, content: [{ type: 'text', text: e.message }] };
    }
  });
}

tool('list_students', 'List students', 'List the students in the dashboard and which one is on screen.', {}, 'listStudents', READ);
tool('get_student', 'Get student', 'Full profile of one student: GPAs, tests, schedule with required courses and any schedule problems, activities, colleges and filters.',
  { student: studentRef }, 'getStudent', READ);
tool('add_student', 'Add student', 'Add a new student tab (replaces the empty starter tab if that is all there is) and show it.', profile, 'addStudent', WRITE);
tool('update_student', 'Update student', 'Change any profile field of a student. Only the fields you pass are changed.',
  { student: studentRef, ...profile }, 'updateStudent', WRITE);
tool('remove_student', 'Remove student', 'Delete a student tab and all its entries from the dashboard. Cannot be undone; confirm with the user first.',
  { student: z.union([z.string(), z.number().int().positive()]).describe('Student name or 1-based tab number.') }, 'removeStudent',
  { readOnlyHint: false, destructiveHint: true, openWorldHint: false });
tool('show', 'Show in dashboard', 'Bring a student, or the side-by-side comparison of all students, onto the screen.',
  { student: studentRef, view: z.enum(['student', 'compare']).optional() }, 'show', WRITE);

tool('get_course_catalog', 'Course catalog', 'SITHS courses by grade with required courses, pick-one groups, combinations that are not allowed and the AP cap per grade.',
  { grade: z.number().int().min(9).max(12).optional() }, 'courseCatalog', READ);
tool('set_courses', 'Set courses', 'Add, remove or replace a student\'s courses. Required courses (Russian, English, Chemistry, AP World, APUSH) are filled in automatically for any grade with an entry. ' +
  'Returns the schedule by grade, AP counts vs caps, and any rule problems (missing pick-one choices, AP Physics 1 with AP CSP, math out of sequence).',
  { student: studentRef, courses: z.array(z.object({ grade: z.number().int().min(9).max(12), name: z.string().describe('Course name (exact or a unique part of it).') })),
    mode: mode('courses'), grades: z.array(z.number().int().min(9).max(12)).optional().describe('With mode=replace: grades to clear even if no course for them is listed.') },
  'setCourses', WRITE);
tool('check_schedule', 'Check schedule', 'Check a student\'s courses against the SITHS requirements and AP caps.', { student: studentRef }, 'checkSchedule', READ);
tool('set_activities', 'Set activities', 'Add, remove (by name) or replace activities, sports, awards, publications, research, work and volunteering.',
  { student: studentRef, mode: mode('activities'),
    activities: z.array(z.object({
      type: z.enum(['activity', 'sport', 'award', 'publication', 'research', 'work', 'volunteer']).optional(),
      name: z.string().min(1).max(120),
      role: z.string().optional().describe('activity: member/officer/leader/president/founder; sport: member/captain; award: participant/honorable mention/semifinalist/finalist/winner; publication: co-author/lead author; research: assistant/independent researcher; work: member/intern/leader; volunteer: member/leader/founder.'),
      level: z.enum(['school', 'regional', 'state', 'national', 'international']).optional(),
      years: z.number().int().min(1).max(4).optional().describe('Years involved (ignored for awards and publications).'),
    })) },
  'setActivities', WRITE);

tool('search_colleges', 'Search colleges', 'Find colleges in the SITHS Naviance data by name, with overall admit rate, SITHS history, Niche grade and U.S. News rank.',
  { query: z.string().min(1), limit: z.number().int().min(1).max(25).optional() }, 'searchColleges', READ);
tool('set_colleges', 'Set college list', 'Add, remove or replace colleges on a student\'s list, with application plan and legacy. Names not found come back with suggestions.',
  { student: studentRef, mode: mode('colleges'),
    colleges: z.array(z.object({ name: z.string().min(1), plan: z.enum(['RD', 'EA', 'REA', 'ED', 'ED2']).optional(), legacy: z.boolean().optional() })) },
  'setColleges', WRITE);
tool('get_predictions', 'Get admission odds', 'Estimated admission chance, reach/target/safety bucket and the factor breakdown for every college on a student\'s list. Also shows that student on screen.',
  { student: studentRef }, 'predictions', READ);
tool('suggest_colleges', 'Suggest colleges', 'Reach, target and safety suggestions for a student, optionally with new filters (saved to the student and shown in the dashboard).',
  { student: studentRef, filters, limit: z.number().int().min(1).max(20).optional() }, 'suggestColleges', WRITE);
tool('compare_students', 'Compare students', 'Odds for every student\'s colleges side by side; switches the dashboard to the comparison view.', {}, 'compareStudents', READ);

tool('get_scholarship_profile', 'Scholarship profile', 'An anonymized profile prompt (no name) for finding scholarships for a student. Search the web with it, then call show_scholarships.',
  { student: studentRef }, 'scholarshipProfile', READ);
tool('show_scholarships', 'Show scholarships', 'Put a scholarship list on a student\'s dashboard (replaces the previous list). Include only scholarships whose official page you found.',
  { student: studentRef, notes: z.string().max(2000).optional().describe('Caveats to show above the list, e.g. dates to confirm.'),
    scholarships: z.array(z.object({ name: z.string(), sponsor: z.string().optional(), amount: z.string().optional(), deadline: z.string().optional(),
      eligibility: z.string().optional(), url: z.string().url().optional(), why: z.string().optional() })).max(40) },
  'showScholarships', WRITE);

tool('export_csv', 'Export CSV', 'All students as CSV text (same format as the dashboard\'s Export button).', {}, 'exportCsv', READ);
tool('import_csv', 'Import CSV', 'Add students from CSV text in the dashboard\'s format (see examples/sample_students.csv).',
  { csv: z.string().min(1) }, 'importCsv', { readOnlyHint: false, destructiveHint: false, openWorldHint: false });

await server.connect(new StdioServerTransport());
process.stderr.write(`[siths-mcp] ready; dashboard at ${bridge.url}\n`);
const shutdown = () => { bridge.close().finally(() => process.exit(0)); };
process.stdin.on('close', shutdown);
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
