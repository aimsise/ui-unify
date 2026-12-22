// Harbor Desk sample app - a single-page app with a dependency-free server (Node 18+).
// Every address answers with the same document; the screens are drawn in the browser.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const USER = process.env.SPA_APP_USER || 'demo';
const PASSWORD = process.env.SPA_APP_PASSWORD;
const PORT = process.env.PORT ? Number(process.env.PORT) : 4320;
const DELAY = process.env.SPA_APP_DELAY ? Number(process.env.SPA_APP_DELAY) : 350;

if (!PASSWORD) {
  console.error('SPA_APP_PASSWORD is not set. Refusing to start.');
  console.error('Example: SPA_APP_PASSWORD=choose-something node server.mjs');
  process.exit(1);
}

const TYPES = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const tokens = new Set();
const sha = (s) => createHash('sha256').update(String(s)).digest();
const same = (a, b) => timingSafeEqual(sha(a), sha(b));
const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};

const PROJECTS = [
  ['Pier 4 resurfacing', 'active', 'Mara Oyelaran', 72],
  ['Crane 2 overhaul', 'active', 'Tom Reyes', 40],
  ['Night lighting', 'paused', 'Ines Falk', 15],
  ['Gate software', 'active', 'Kofi Mensah', 88],
  ['Customs lane B', 'done', 'Mara Oyelaran', 100],
  ['Fuel dock audit', 'active', 'Ines Falk', 55],
  ['Tide gauge network', 'paused', 'Tom Reyes', 30],
  ['Berth 9 dredging', 'active', 'Kofi Mensah', 63],
  ['Harbor master app', 'done', 'Ines Falk', 100],
  ['Fender replacement', 'active', 'Tom Reyes', 22],
  ['Signage refresh', 'paused', 'Mara Oyelaran', 5],
  ['Cold store wiring', 'active', 'Kofi Mensah', 47],
].map(([name, status, owner, progress], index) => ({ id: index + 1, name, status, owner, progress }));
const TEAM = ['Mara Oyelaran', 'Tom Reyes', 'Ines Falk', 'Kofi Mensah', 'Dana Whitlock', 'Yusuf Arslan'].map((name, index) => ({
  name,
  role: ['Harbor engineer', 'Crane lead', 'Electrical', 'Software', 'Planning', 'Safety'][index],
  open: [4, 2, 3, 5, 1, 0][index],
}));
const ACTIVITY = ['Inspection signed off', 'Budget revised', 'Contractor changed', 'Milestone 3 reached', 'Photos added'].map((text, index) => ({ text, when: `${index + 1} d ago` }));

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  try {
    if (url.pathname.startsWith('/static/')) {
      const file = path.join(ROOT, 'static', path.basename(url.pathname));
      const type = TYPES[path.extname(file)];
      if (!type) throw new Error('unknown type');
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
      return res.end(await readFile(file));
    }
    if (url.pathname === '/api/session' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const { user, password } = JSON.parse(body || '{}');
      await later(DELAY);
      if (!same(user ?? '', USER) || !same(password ?? '', PASSWORD)) return json(res, 401, { error: 'Wrong name or password.' });
      const token = randomBytes(18).toString('hex');
      tokens.add(token);
      return json(res, 200, { token, user: USER });
    }
    if (url.pathname.startsWith('/api/')) {
      const token = (req.headers.authorization || '').replace(/^Bearer /, '');
      if (!tokens.has(token)) return json(res, 401, { error: 'Not signed in.' });
      await later(DELAY);
      if (url.pathname === '/api/summary') {
        return json(res, 200, { active: PROJECTS.filter((p) => p.status === 'active').length, paused: PROJECTS.filter((p) => p.status === 'paused').length, done: PROJECTS.filter((p) => p.status === 'done').length, people: TEAM.length });
      }
      if (url.pathname === '/api/projects') return json(res, 200, PROJECTS);
      if (url.pathname === '/api/projects/7') return json(res, 200, { ...PROJECTS[6], activity: ACTIVITY });
      if (url.pathname === '/api/team') return json(res, 200, TEAM);
      if (url.pathname === '/api/reports') return json(res, 403, { error: 'Reports are for administrators.' });
      return json(res, 404, { error: 'Not found.' });
    }
    // Every other address is a screen of the app: the same document, always 200.
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(await readFile(path.join(ROOT, 'index.html')));
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Harbor Desk is running at http://127.0.0.1:${server.address().port}`);
});
