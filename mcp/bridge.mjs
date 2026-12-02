// Local HTTP bridge between the MCP server (stdio, talks to Claude) and the dashboard page in a browser.
// The server serves dist/index.html on 127.0.0.1; the page long-polls /bridge/next for commands and posts
// results to /bridge/result. Only same-origin requests from that page are accepted:
//   - bound to 127.0.0.1, and the Host header must name it (blocks DNS rebinding);
//   - every /bridge call needs the X-SITHS-Bridge header, which cross-site pages can't send without a CORS
//     preflight that this server never approves; Origin / Sec-Fetch-Site are checked when present.
import http from 'node:http';
import fs from 'node:fs';
import { spawn } from 'node:child_process';

const LONG_POLL_MS = 25000;

export function createBridge({ port = 8765, htmlPath, openBrowser = defaultOpen, log = () => {} } = {}) {
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const origins = new Set([...hosts].map((h) => `http://${h}`));
  const queue = [];        // commands waiting for a page
  const pollers = [];      // pages waiting for a command: { res, timer }
  const pending = new Map(); // id -> { resolve, reject, timer }
  let lastSeen = 0, nextId = 1, lastOpen = 0, listening = false, listenError = null;
  const url = `http://127.0.0.1:${port}/`;

  const send = (res, code, body, type = 'application/json') => {
    res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body));
  };

  function dispatch() {
    while (queue.length && pollers.length) {
      const p = pollers.shift(); clearTimeout(p.timer);
      const cmd = queue.shift();
      send(p.res, 200, { id: cmd.id, method: cmd.method, args: cmd.args });
    }
  }

  const server = http.createServer((req, res) => {
    if (!hosts.has(req.headers.host || '')) return send(res, 421, { error: 'wrong host' });
    const path = (req.url || '/').split('?')[0];
    if (path === '/' || path === '/index.html') {
      if (req.method !== 'GET') return send(res, 405, { error: 'method' });
      let html;
      try { html = fs.readFileSync(htmlPath, 'utf8'); } catch {
        return send(res, 503, 'Dashboard not built yet. Run `npm run build` in the repo, then reload.', 'text/plain; charset=utf-8');
      }
      return send(res, 200, html, 'text/html; charset=utf-8');
    }
    if (!path.startsWith('/bridge/')) return send(res, 404, { error: 'not found' });
    const origin = req.headers.origin, site = req.headers['sec-fetch-site'];
    if (req.headers['x-siths-bridge'] !== '1' || (origin && !origins.has(origin)) || (site && site !== 'same-origin')) {
      return send(res, 403, { error: 'forbidden' });
    }
    lastSeen = Date.now();
    if (path === '/bridge/hello' && req.method === 'GET') return send(res, 200, { app: 'siths-mcp' });
    if (path === '/bridge/next' && req.method === 'GET') {
      const p = { res, timer: setTimeout(() => { const i = pollers.indexOf(p); if (i >= 0) pollers.splice(i, 1); send(res, 204); }, LONG_POLL_MS) };
      req.on('close', () => { const i = pollers.indexOf(p); if (i >= 0) { pollers.splice(i, 1); clearTimeout(p.timer); } });
      pollers.push(p); dispatch();
      return;
    }
    if (path === '/bridge/result' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c; if (body.length > 5e6) req.destroy(); });
      req.on('end', () => {
        let msg; try { msg = JSON.parse(body); } catch { return send(res, 400, { error: 'bad json' }); }
        const w = pending.get(msg.id);
        if (w) { pending.delete(msg.id); clearTimeout(w.timer); msg.ok ? w.resolve(msg.result) : w.reject(new Error(msg.error || 'Dashboard error')); }
        send(res, 200, { ok: true });
      });
      return;
    }
    send(res, 404, { error: 'not found' });
  });

  server.on('error', (e) => { listenError = e; log(`bridge: ${e.message}`); });
  const ready = new Promise((resolve) => server.listen(port, '127.0.0.1', () => { listening = true; log(`dashboard at ${url}`); resolve(); }).on('error', () => resolve()));

  // A page is connected while it has a poll waiting, or polled moments ago (between a result and its next poll).
  const connected = () => pollers.length > 0 || Date.now() - lastSeen < 5000;

  async function waitForPage(ms) {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (connected()) return true; await new Promise((r) => setTimeout(r, 250)); }
    return connected();
  }

  async function call(method, args = {}, { timeoutMs = 60000, autoOpen = true } = {}) {
    await ready;
    if (!listening) {
      throw new Error(`The dashboard bridge could not start on port ${port}${listenError ? ` (${listenError.code || listenError.message})` : ''}. ` +
        'Another copy of the SITHS MCP server may be running; close it or set SITHS_MCP_PORT.');
    }
    if (!connected()) {
      if (autoOpen && Date.now() - lastOpen > 60000) { lastOpen = Date.now(); try { openBrowser(url); } catch (e) { log(`open failed: ${e.message}`); } }
      if (!(await waitForPage(autoOpen ? 20000 : 1500))) throw new Error(`The dashboard isn't open. Open ${url} in a browser and keep that tab open, then try again.`);
    }
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        const qi = queue.findIndex((c) => c.id === id); if (qi >= 0) queue.splice(qi, 1);
        reject(new Error('The dashboard did not answer in time. Is the tab still open?'));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      queue.push({ id, method, args });
      dispatch();
    });
  }

  function close() {
    pollers.splice(0).forEach((p) => { clearTimeout(p.timer); try { send(p.res, 204); } catch {} });
    pending.forEach((w) => { clearTimeout(w.timer); w.reject(new Error('closed')); }); pending.clear();
    return new Promise((r) => server.close(() => r()));
  }

  return { url, call, connected, close, ready };
}

function defaultOpen(url) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true }).unref();
}
