// Tidewater Supply sample app - dependency-free server (Node 18+).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PAGES = path.join(ROOT, 'pages');
const STATIC = path.join(ROOT, 'static');

const USER = process.env.SAMPLE_APP_USER || 'demo';
const PASSWORD = process.env.SAMPLE_APP_PASSWORD;
const PORT = process.env.PORT ? Number(process.env.PORT) : 4310;

if (!PASSWORD) {
  console.error('SAMPLE_APP_PASSWORD is not set. Refusing to start.');
  console.error('Example: SAMPLE_APP_PASSWORD=choose-something node server.mjs');
  process.exit(1);
}
if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) {
  console.error('PORT must be an integer between 0 and 65535.');
  process.exit(1);
}

const ROUTES = {
  '/': { file: 'dashboard.html', status: 200 },
  '/orders': { file: 'orders.html', status: 200 },
  '/orders/1042': { file: 'order-detail.html', status: 200 },
  '/customers': { file: 'customers.html', status: 200 },
  '/settings': { file: 'settings.html', status: 200 },
  '/admin': { file: 'forbidden.html', status: 403 },
};

const TYPES = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const sessions = new Set();

const sha = (s) => createHash('sha256').update(String(s)).digest();
const same = (a, b) => timingSafeEqual(sha(a), sha(b));

function baseHeaders(extra = {}) {
  return {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy':
      "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:",
    ...extra,
  };
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, baseHeaders(headers));
  res.end(body);
}

function redirect(res, location, headers = {}) {
  res.writeHead(302, baseHeaders({ Location: location, ...headers }));
  res.end();
}

function getSid(req) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === 'sid') return part.slice(i + 1).trim();
  }
  return null;
}

const isAuthed = (req) => sessions.has(getSid(req));

async function renderPage(res, file, status, replacements = {}) {
  let html = await readFile(path.join(PAGES, file), 'utf8');
  for (const [k, v] of Object.entries(replacements)) html = html.replace(k, v);
  send(res, status, html, { 'Content-Type': 'text/html; charset=utf-8' });
}

async function serveStatic(res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname.slice('/static/'.length));
  } catch {
    return send(res, 400, 'Bad request');
  }
  if (rel.includes('\0')) return send(res, 400, 'Bad request');
  const full = path.resolve(STATIC, rel);
  const type = TYPES[path.extname(full)];
  if (!full.startsWith(STATIC + path.sep) || !type) return send(res, 404, 'Not found');
  try {
    send(res, 200, await readFile(full), { 'Content-Type': type });
  } catch {
    send(res, 404, 'Not found');
  }
}

function readBody(req, limit = 10000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  let pathname = url.pathname;
  if (pathname.length > 1 && pathname.endsWith('/')) pathname = pathname.slice(0, -1);
  const method = req.method;

  if (pathname.startsWith('/static/')) {
    if (method !== 'GET' && method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return serveStatic(res, pathname);
  }
  if (pathname === '/favicon.ico') return send(res, 204, '');

  if (pathname === '/login') {
    if (method === 'POST') {
      let params;
      try {
        params = new URLSearchParams(await readBody(req));
      } catch {
        return send(res, 413, 'Too large');
      }
      const ok = same(params.get('username') || '', USER) & same(params.get('password') || '', PASSWORD);
      if (ok) {
        const sid = randomBytes(24).toString('hex');
        sessions.add(sid);
        return redirect(res, '/', { 'Set-Cookie': `sid=${sid}; HttpOnly; Path=/; SameSite=Lax` });
      }
      return renderPage(res, 'login.html', 401, {
        '<!--ERROR-->': '<div class="notice notice-err">Invalid username or password.</div>',
      });
    }
    if (method !== 'GET' && method !== 'HEAD') return send(res, 405, 'Method not allowed');
    if (isAuthed(req)) return redirect(res, '/');
    return renderPage(res, 'login.html', 200);
  }

  if (pathname === '/logout') {
    sessions.delete(getSid(req));
    return redirect(res, '/login', { 'Set-Cookie': 'sid=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax' });
  }

  if (!isAuthed(req)) return redirect(res, '/login');
  if (method !== 'GET' && method !== 'HEAD') return send(res, 405, 'Method not allowed');

  const route = Object.hasOwn(ROUTES, pathname) ? ROUTES[pathname] : null;
  if (!route) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' });
  return renderPage(res, route.file, route.status);
}

const server = http.createServer((req, res) => {
  handle(req, res).catch(() => {
    if (!res.headersSent) send(res, 500, 'Server error');
    else res.end();
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Tidewater Supply sample app ready at http://127.0.0.1:${server.address().port}/`);
});
