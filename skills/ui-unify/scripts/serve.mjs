#!/usr/bin/env node
// A small local server for the review pages. With it running, "Save" in the page
// writes straight into the workspace. Node.js built-ins only.
//
// Safety: listens on 127.0.0.1 only, needs the random token printed at start,
// checks Host and Origin, and writes nowhere outside the workspace folder.
import { spawn } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { ASSETS_DIR, checkFormat, exists, fail, isInside, nowIso, parseArgs, readJson, resolveRoot, sha256, writeFileAtomic, writeJson } from './lib/common.mjs';
import { DOCS, emptyDoc } from './lib/docs.mjs';
import { PAGES, renderPage } from './lib/render.mjs';

const HELP = `Usage: node serve.mjs [--root <dir>] [--port <n>] [--open]
       node serve.mjs --stop [--root <dir>]

Serves review.html and proposals.html from the workspace and saves what the user enters.
It keeps running until stopped, so start it as a background process. The links it
prints are also shown by status.mjs for as long as it runs.
  --root <dir>   workspace folder (default: .local/ui-unify)
  --port <n>     port to listen on (default: one derived from the project, so it stays the same between runs)
  --open         open the review page in the default browser
  --stop         stop the server that is running for this workspace
Stop it with --stop from another terminal, or Ctrl+C in its own.
`;

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  process.stdout.write(HELP);
  process.exit(0);
}
const root = resolveRoot(args);
await checkFormat(root);
if (!(await exists(root))) fail(`No workspace at ${root}. Run init.mjs first.`);

/** True when the server described by an info file still answers. */
function isServing(info) {
  return new Promise((resolve) => {
    const request = http.get({ host: '127.0.0.1', port: info.port, path: '/api/meta', timeout: 1500 }, (response) => {
      response.resume();
      resolve(response.statusCode === 401 || response.statusCode === 200);
    });
    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve(false));
  });
}

if (args.stop) {
  const infoPath = path.join(root, 'tools', 'server.json');
  const info = await readJson(infoPath, null);
  if (!info) {
    process.stdout.write('No server is running for this workspace.\n');
    process.exit(0);
  }
  // The file can outlive its server (a crash, a restart of the machine), and by
  // then the process number may belong to something else. Signal it only if the
  // server still answers on its port.
  if (await isServing(info)) {
    try {
      process.kill(info.pid, 'SIGTERM');
    } catch {
      /* gone between the check and the signal */
    }
    process.stdout.write(`Stopped the server (process ${info.pid}). Its links no longer work.\n`);
  } else {
    process.stdout.write('The server was already gone; removed its leftover info file.\n');
  }
  await fs.rm(infoPath, { force: true });
  process.exit(0);
}

const MAX_DOC_BYTES = 8 * 1024 * 1024;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const STATIC_DIRS = ['screenshots', 'references', 'proposals', 'history'];
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.md': 'text/plain; charset=utf-8',
};
const PAGE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; " +
  "frame-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";
// Anything in the workspace that a browser would run as a document (mock-ups,
// earlier copies of them, SVG files) is served in a sandbox: scripts may run,
// but the page has no origin of its own, so it cannot call this server or read
// anything it serves.
const MOCKUP_CSP = "sandbox allow-scripts; default-src 'unsafe-inline' data: blob:; frame-ancestors 'self'";
const ACTIVE_TYPES = new Set(['.html', '.svg']);

const token = randomBytes(24).toString('hex');
const state = await readJson(path.join(root, 'state.json'), {});

function derivedPort() {
  const seed = parseInt(sha256(String(state.projectId || root)).slice(0, 6), 16);
  return 41000 + (seed % 2000);
}

let port = Number(args.port) || derivedPort();
const cookieName = () => `uiu_${port}`;
const origins = () => [`http://127.0.0.1:${port}`, `http://localhost:${port}`];

// ---- helpers ---------------------------------------------------------------

function send(res, status, body, headers = {}) {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-origin',
    ...headers,
  });
  res.end(payload);
}

function tokenMatches(candidate) {
  if (typeof candidate !== 'string' || candidate.length !== token.length) return false;
  return timingSafeEqual(Buffer.from(candidate), Buffer.from(token));
}

function cookieToken(req) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === cookieName()) return rest.join('=');
  }
  return null;
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function fileEtag(file) {
  try {
    return `"${sha256(await fs.readFile(file)).slice(0, 32)}"`;
  } catch (err) {
    if (err.code === 'ENOENT') return '"none"';
    throw err;
  }
}

async function readDocWithEtag(name) {
  const spec = DOCS[name];
  const file = path.join(root, spec.file);
  try {
    const bytes = await fs.readFile(file);
    return { doc: JSON.parse(bytes.toString('utf8')), etag: `"${sha256(bytes).slice(0, 32)}"` };
  } catch (err) {
    if (err.code === 'ENOENT') return { doc: await emptyDoc(root, name), etag: '"none"' };
    throw err;
  }
}

function imageType(buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.length >= 6 && ['GIF87a', 'GIF89a'].includes(buffer.subarray(0, 6).toString('latin1'))) return 'gif';
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

async function serveFile(res, base, relative, extraHeaders = {}) {
  const target = path.resolve(base, relative);
  if (!isInside(base, target)) return send(res, 403, 'Outside the allowed folder.');
  let real;
  try {
    real = await fs.realpath(target);
  } catch {
    return send(res, 404, 'Not found.');
  }
  if (!isInside(await fs.realpath(base), real)) return send(res, 403, 'Outside the allowed folder.');
  const stat = await fs.stat(real);
  if (!stat.isFile()) return send(res, 404, 'Not found.');
  const type = TYPES[path.extname(real).toLowerCase()];
  if (!type) return send(res, 415, 'This kind of file is not served.');
  return send(res, 200, await fs.readFile(real), { 'Content-Type': type, 'Cache-Control': 'no-cache', ...extraHeaders });
}

const SIGNED_OUT_PAGE = `<!doctype html><meta charset="utf-8"><title>ui-unify</title>
<p>This page needs the link printed in the terminal when the server started. The link changes every time the server starts.</p>`;

// ---- request handling ------------------------------------------------------------

async function handle(req, res) {
  // The Host check stops other websites from reaching this server by pointing a domain at 127.0.0.1.
  if (!origins().some((o) => o === `http://${req.headers.host}`)) return send(res, 421, 'Wrong host.');
  const url = new URL(req.url, origins()[0]);
  const pathname = decodeURIComponent(url.pathname);

  if (req.method === 'GET' && url.searchParams.has('t')) {
    if (!tokenMatches(url.searchParams.get('t'))) return send(res, 401, SIGNED_OUT_PAGE, { 'Content-Type': TYPES['.html'] });
    url.searchParams.delete('t');
    res.writeHead(302, {
      'Set-Cookie': `${cookieName()}=${token}; HttpOnly; SameSite=Strict; Path=/`,
      Location: url.pathname + url.search,
      'Cache-Control': 'no-store',
    });
    return res.end();
  }
  if (!tokenMatches(cookieToken(req)) && !tokenMatches(req.headers['x-uiu-token'])) {
    return send(res, 401, SIGNED_OUT_PAGE, { 'Content-Type': TYPES['.html'] });
  }
  if (!['GET', 'HEAD'].includes(req.method)) {
    // Writes must come from one of our own pages.
    const origin = req.headers.origin;
    const site = req.headers['sec-fetch-site'];
    if (origin ? !origins().includes(origin) : !req.headers['x-uiu-token']) return send(res, 403, 'Wrong origin.');
    if (site && site !== 'same-origin') return send(res, 403, 'Wrong origin.');
  }

  if (req.method === 'GET') {
    if (pathname === '/') {
      res.writeHead(302, { Location: '/review.html' });
      return res.end();
    }
    const pageName = Object.keys(PAGES).find((name) => pathname === `/${PAGES[name]}`);
    if (pageName) {
      // Rendered on every request, so the page always shows the current files.
      return send(res, 200, await renderPage(root, pageName), { 'Content-Type': TYPES['.html'], 'Content-Security-Policy': PAGE_CSP });
    }
    if (pathname.startsWith('/ui/')) return serveFile(res, path.join(ASSETS_DIR, 'ui'), pathname.slice(4));
    if (pathname === '/api/meta') {
      const docs = {};
      for (const name of Object.keys(DOCS)) docs[name] = (await readDocWithEtag(name)).etag;
      return send(res, 200, {
        docs,
        inventory: await fileEtag(path.join(root, 'inventory.json')),
        proposals: await fileEtag(path.join(root, 'proposals.json')),
      });
    }
    const docName = /^\/api\/doc\/([a-z]+)$/.exec(pathname)?.[1];
    if (docName && DOCS[docName]) {
      const { doc, etag } = await readDocWithEtag(docName);
      return send(res, 200, { doc, etag }, { ETag: etag });
    }
    const dir = STATIC_DIRS.find((d) => pathname.startsWith(`/${d}/`));
    if (dir) {
      const active = ACTIVE_TYPES.has(path.extname(pathname).toLowerCase());
      return serveFile(res, root, pathname.slice(1), active ? { 'Content-Security-Policy': MOCKUP_CSP } : {});
    }
    return send(res, 404, 'Not found.');
  }

  if (req.method === 'PUT') {
    const docName = /^\/api\/doc\/([a-z]+)$/.exec(pathname)?.[1];
    if (!docName || !DOCS[docName]) return send(res, 404, 'Not found.');
    const ifMatch = req.headers['if-match'];
    if (!ifMatch) return send(res, 428, 'If-Match is required.');
    const body = await readBody(req, MAX_DOC_BYTES);
    let incoming;
    try {
      incoming = JSON.parse(body.toString('utf8'));
    } catch {
      return send(res, 400, 'The body is not JSON.');
    }
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming) || typeof incoming.items !== 'object') {
      return send(res, 400, 'The document has the wrong shape.');
    }
    // Compare with the file as it is on disk right now. If anything else wrote
    // to it since this page last read it, refuse and hand back the current copy.
    const current = await readDocWithEtag(docName);
    if (current.etag !== ifMatch) return send(res, 412, current, { ETag: current.etag });
    incoming.version = 1;
    incoming.revision = (Number.isInteger(current.doc.revision) ? current.doc.revision : 0) + 1;
    const text = `${JSON.stringify(incoming, null, 2)}\n`;
    await writeFileAtomic(path.join(root, DOCS[docName].file), text);
    const etag = `"${sha256(text).slice(0, 32)}"`;
    return send(res, 200, { etag, revision: incoming.revision }, { ETag: etag });
  }

  if (req.method === 'POST' && pathname === '/api/image') {
    const buffer = await readBody(req, MAX_IMAGE_BYTES);
    const ext = imageType(buffer);
    if (!ext) return send(res, 415, 'Only PNG, JPEG, GIF and WebP images are accepted.');
    // The file name is decided here, never taken from the request.
    const item = String(url.searchParams.get('item') || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 60) || 'note';
    const dir = path.join(root, 'references');
    await fs.mkdir(dir, { recursive: true });
    let n = 1;
    while (await exists(path.join(dir, `${item}-${n}.${ext}`))) n++;
    await fs.writeFile(path.join(dir, `${item}-${n}.${ext}`), buffer, { flag: 'wx' });
    return send(res, 201, { file: `references/${item}-${n}.${ext}` });
  }

  return send(res, 405, 'Method not allowed.');
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    if (!res.headersSent) send(res, err.status || 500, err.status ? err.message : 'Server error.');
    else res.end();
    if (!err.status) process.stderr.write(`ui-unify: ${err.stack || err}\n`);
  });
});

function listen(candidate) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(candidate, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve(server.address().port);
    });
  });
}

// One server per workspace. A second one would hand out a second link and
// leave the user with two pages saving to the same files.
const infoFile = path.join(root, 'tools', 'server.json');
const running = await readJson(infoFile, null);
if (running && (await isServing(running))) {
  process.stdout.write(
    `A ui-unify server is already running for this workspace (process ${running.pid}).\n\n` +
      `  Sort the inventory:  ${running.review}\n  Compare proposals:   ${running.proposals}\n\n` +
      `Use these links, or stop that process first to start a new one.\n`,
  );
  process.exit(0);
}

try {
  port = await listen(port);
} catch (err) {
  if (err.code !== 'EADDRINUSE' || args.port) fail(`Could not listen on port ${port}: ${err.message}`);
  port = await listen(0); // The usual port is taken; any free one will do.
}

const link = (page) => `http://127.0.0.1:${port}/${PAGES[page]}?t=${token}`;
await fs.mkdir(path.dirname(infoFile), { recursive: true });
await writeJson(infoFile, { pid: process.pid, port, startedAt: nowIso(), review: link('review'), proposals: link('proposals') });

process.stdout.write(
  `ui-unify server is running. Workspace: ${root}\n\n` +
    `  Sort the inventory:  ${link('review')}\n` +
    `  Compare proposals:   ${link('proposals')}\n\n` +
    `These links work until the server stops. Press Ctrl+C to stop.\n`,
);

if (args.open) {
  const target = link(args.open === 'proposals' ? 'proposals' : 'review');
  const opener =
    process.platform === 'darwin' ? ['open', [target]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', target]] : ['xdg-open', [target]];
  spawn(opener[0], opener[1], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

async function shutdown() {
  await fs.rm(infoFile, { force: true }).catch(() => {});
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
