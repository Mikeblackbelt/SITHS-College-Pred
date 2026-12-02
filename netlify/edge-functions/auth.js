// Shared-password gate for the hosted dashboard (Netlify's own password protection is a paid feature).
// The page embeds the scraped Naviance data, so every request needs the password in SITE_PASSWORD
// (set with `netlify env:set SITE_PASSWORD ...`). Any username works. Fails closed if the variable is missing.
const enc = new TextEncoder();

async function sameSecret(a, b) {
  // Compare digests so the check takes the same time whatever the input.
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', enc.encode(s))));
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < u.length; i++) diff |= u[i] ^ v[i];
  return diff === 0;
}

function denied(status, msg) {
  const headers = { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' };
  if (status === 401) headers['WWW-Authenticate'] = 'Basic realm="SITHS College Odds", charset="UTF-8"';
  return new Response(msg, { status, headers });
}

export default async (request, context) => {
  const secret = Netlify.env.get('SITE_PASSWORD');
  if (!secret) return denied(503, 'This site is not configured yet.');
  const auth = request.headers.get('authorization') || '';
  let pass = '';
  if (auth.startsWith('Basic ')) {
    try { const raw = atob(auth.slice(6)); pass = raw.slice(raw.indexOf(':') + 1); } catch { pass = ''; }
  }
  if (!pass || !(await sameSecret(pass, secret))) return denied(401, 'Password required.');
  const res = await context.next();
  const out = new Response(res.body, res);
  out.headers.set('Cache-Control', 'private, no-store');
  out.headers.set('X-Robots-Tag', 'noindex, nofollow');
  out.headers.set('X-Content-Type-Options', 'nosniff');
  out.headers.set('Referrer-Policy', 'no-referrer');
  return out;
};

export const config = { path: '/*' };
