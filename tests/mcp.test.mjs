import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBridge } from '../mcp/bridge.mjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const H = { 'X-SITHS-Bridge': '1' };
const randPort = () => 20000 + Math.floor(Math.random() * 20000);

// A stand-in for the dashboard tab: polls for commands and answers them with `handler`.
function fakePage(base, handler) {
  let stop = false;
  (async () => {
    while (!stop) {
      const r = await fetch(base + 'bridge/next', { headers: H }).catch(() => null);
      if (!r || r.status === 204) continue;
      const cmd = await r.json();
      let body;
      try { body = { id: cmd.id, ok: true, result: await handler(cmd.method, cmd.args) }; } catch (e) { body = { id: cmd.id, ok: false, error: e.message }; }
      await fetch(base + 'bridge/result', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    }
  })();
  return () => { stop = true; };
}

test('bridge: serves the page, rejects foreign hosts, origins and header-less calls', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'siths-'));
  const html = path.join(dir, 'index.html'); fs.writeFileSync(html, '<p>dash</p>');
  const port = randPort();
  const b = createBridge({ port, htmlPath: html, openBrowser: () => {} });
  await b.ready;
  try {
    assert.equal(await (await fetch(b.url)).text(), '<p>dash</p>');
    assert.equal((await fetch(b.url + 'bridge/hello')).status, 403); // no header
    assert.equal((await fetch(b.url + 'bridge/hello', { headers: { ...H, Origin: 'https://evil.example' } })).status, 403);
    assert.equal((await fetch(b.url + 'bridge/hello', { headers: { ...H, 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
    assert.equal((await fetch(`http://localhost:${port}/bridge/hello`, { headers: H })).status, 200);
    // DNS rebinding: right IP, wrong Host header
    const http = await import('node:http');
    const code = await new Promise((res) => http.get({ host: '127.0.0.1', port, path: '/', headers: { Host: 'evil.example' } }, (r) => { r.resume(); res(r.statusCode); }));
    assert.equal(code, 421);
  } finally { await b.close(); }
});

test('bridge: calls round-trip through a page; errors come back as errors; no page = clear message', async () => {
  const port = randPort();
  const b = createBridge({ port, htmlPath: 'missing.html', openBrowser: () => {} });
  await b.ready;
  await assert.rejects(b.call('listStudents', {}, { autoOpen: false }), /isn't open/);
  const stop = fakePage(b.url, async (m, a) => { if (m === 'boom') throw new Error('nope'); return { m, a }; });
  try {
    assert.deepEqual(await b.call('echo', { x: 1 }), { m: 'echo', a: { x: 1 } });
    await assert.rejects(b.call('boom'), /nope/);
    const many = await Promise.all([1, 2, 3].map((i) => b.call('echo', { i })));
    assert.deepEqual(many.map((r) => r.a.i), [1, 2, 3]);
  } finally { stop(); await b.close(); }
});

test('MCP server: lists tools and forwards a call to the page', { timeout: 30000 }, async () => {
  const port = randPort();
  const transport = new StdioClientTransport({
    command: process.execPath, args: [path.join(root, 'mcp', 'server.mjs')],
    env: { ...process.env, SITHS_MCP_PORT: String(port), SITHS_MCP_NO_OPEN: '1' }, stderr: 'ignore',
  });
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(transport);
  const base = `http://127.0.0.1:${port}/`;
  const seen = [];
  const stop = fakePage(base, async (m, a) => { seen.push([m, a]); return { students: [{ number: 1, name: 'Sample A' }] }; });
  try {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const n of ['list_students', 'set_courses', 'get_predictions', 'show_scholarships', 'get_course_catalog']) assert.ok(names.includes(n), n);
    assert.equal(tools.find((t) => t.name === 'remove_student').annotations.destructiveHint, true);
    const r = await client.callTool({ name: 'update_student', arguments: { student: 'Sample A', sat: 1500, gpaByGrade: { 9: 95 } } });
    assert.ok(!r.isError, r.content[0].text);
    assert.deepEqual(seen[0], ['updateStudent', { student: 'Sample A', sat: 1500, gpaByGrade: { 9: 95 } }]);
    const bad = await client.callTool({ name: 'update_student', arguments: { sat: 2000 } });
    assert.ok(bad.isError); // schema rejects before reaching the page
    assert.equal(seen.length, 1);
  } finally { stop(); await client.close(); }
});
