#!/usr/bin/env node
// A large inventory: an app generated on the spot with hundreds of distinct looks and colors,
// taken through scan, inventory, pictures and the sorting page, with a limit on how long each may take.
//
//   node tests/scale.mjs
import { promises as fs } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { check, finish, freePort, installTools, readJson, run, scripts, section, start, tempProject, until, writeJson } from './helpers.mjs';

const SCREENS = 40;
const LOOKS = 320;
const PER_SCREEN = 36;

// ---- the generated app ------------------------------------------------------------
const hsl = (n) => `hsl(${(n * 47) % 360} ${45 + (n % 5) * 10}% ${32 + (n % 7) * 6}%)`;
const looks = Array.from({ length: LOOKS }, (_, n) => {
  const kind = n % 5 === 0 ? 'badge' : n % 5 === 1 ? 'card' : 'button';
  const css =
    kind === 'button'
      ? `background:${hsl(n)};color:#fff;border:0;border-radius:${n % 13}px;padding:${4 + (n % 9)}px ${10 + (n % 11)}px;font:${12 + (n % 6)}px system-ui`
      : kind === 'badge'
        ? `display:inline-block;background:${hsl(n)};color:#fff;border-radius:${8 + (n % 12)}px;padding:1px ${6 + (n % 7)}px;font:${10 + (n % 4)}px system-ui`
        : `background:#fff;border:${1 + (n % 3)}px solid ${hsl(n)};border-radius:${n % 17}px;padding:${8 + (n % 15)}px;box-shadow:0 ${1 + (n % 4)}px ${2 + (n % 6)}px rgba(0,0,0,0.${1 + (n % 3)});width:220px`;
  return { n, kind, css };
});
const styleSheet = `body{margin:24px;font:14px system-ui;color:#222}h1{font-size:22px}main{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start}\n${looks.map((l) => `.k-${l.n}{${l.css}}`).join('\n')}`;
const element = (l, i) => (l.kind === 'button' ? `<button class="k-${l.n}">Action ${i}</button>` : l.kind === 'badge' ? `<span class="k-${l.n}">label ${i}</span>` : `<div class="k-${l.n}">Card ${i}</div>`);
const pageHtml = (s) => {
  // Every look appears somewhere; the first few appear everywhere.
  const own = Array.from({ length: PER_SCREEN }, (_, i) => looks[i < 6 ? i : (s * (PER_SCREEN - 6) + i - 6) % LOOKS]);
  return `<!doctype html><meta charset="utf-8"><title>Screen ${s}</title><link rel="stylesheet" href="/app.css"><h1>Screen ${s}</h1><main>${own.map(element).join('')}</main>`;
};
const work = await tempProject('uiu-scale-');
const root = path.join(work, 'app', '.local', 'ui-unify');
// The app runs as a process of its own: the scripts are run one at a time and waited for,
// and a server inside this process could not answer in the meantime.
const appPort = await freePort();
await fs.mkdir(path.join(work, 'app', 'site'), { recursive: true });
await fs.writeFile(path.join(work, 'app', 'site', 'app.css'), styleSheet);
for (let s = 0; s < SCREENS; s++) await fs.writeFile(path.join(work, 'app', 'site', `s${s}.html`), pageHtml(s));
await fs.writeFile(
  path.join(work, 'app', 'server.mjs'),
  `import http from 'node:http';
import { readFile } from 'node:fs/promises';
http.createServer(async (req, res) => {
  const name = new URL(req.url, 'http://x').pathname.slice(1);
  try {
    if (!/^[\\w.-]+$/.test(name)) throw new Error('no');
    const body = await readFile(new URL('./site/' + name, import.meta.url));
    res.writeHead(200, { 'content-type': name.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
}).listen(${appPort}, '127.0.0.1', () => console.log('ready on 127.0.0.1'));
`,
);
await start(process.execPath, ['server.mjs'], { cwd: path.join(work, 'app') }, /127\.0\.0\.1/);
const seconds = {};
const timed = (label, fn) => {
  const t = Date.now();
  const out = fn();
  seconds[label] = (Date.now() - t) / 1000;
  return out;
};
let browser = null;
try {
  section(`A large app: ${SCREENS} screens, ${LOOKS} looks`);
  run('init.mjs', ['--root', root]);
  const config = await readJson(path.join(root, 'config.json'));
  config.app.baseUrl = `http://127.0.0.1:${appPort}`;
  config.screens = Array.from({ length: SCREENS }, (_, s) => ({ id: `s${s}`, name: `Screen ${s}`, url: `/s${s}.html` }));
  await writeJson(path.join(root, 'config.json'), config);
  await installTools(root);

  timed('scan', () => run('capture.mjs', ['scan', '--root', root]));
  const scan = await readJson(path.join(root, 'scan.json'));
  check(`all ${SCREENS} screens are captured (${seconds.scan.toFixed(0)} s)`, scan.coverage.screensCaptured === SCREENS && seconds.scan < 240);
  check(`the looks are told apart (${scan.clusters.filter((c) => c.state === 'default').length} groups)`, scan.clusters.filter((c) => c.state === 'default').length >= LOOKS * 0.95);
  check(`the colors are counted (${scan.tokens.color.length})`, scan.tokens.color.length >= 250);

  timed('draft', () => run('inventory.mjs', ['draft', '--root', root]));
  timed('apply', () => run('inventory.mjs', ['apply', '--root', root]));
  timed('shoot', () => run('capture.mjs', ['shoot', '--root', root]));
  const inventory = await readJson(path.join(root, 'inventory.json'));
  const entries = inventory.items.length + Object.values(inventory.tokens).flat().length;
  check(`the inventory holds ${entries} entries (draft ${seconds.draft.toFixed(1)} s, apply ${seconds.apply.toFixed(1)} s)`, entries >= 600 && seconds.draft < 30 && seconds.apply < 30);
  check(`every part has its picture (${seconds.shoot.toFixed(0)} s for ${inventory.items.length} parts)`, inventory.items.every((i) => i.captureStatus === 'ok') && seconds.shoot < 900);

  section('The sorting page with that inventory');
  const server = await start(process.execPath, [path.join(scripts, 'serve.mjs'), '--root', root, '--port', String(await freePort())], {}, /Compare proposals/);
  const links = await readJson(path.join(root, 'tools', 'server.json'));
  const { chromium } = createRequire(path.join(root, 'tools', 'index.js'))('playwright');
  browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const saved = () => page.waitForSelector('.status[data-status="saved"]', { timeout: 20000 });
  let t = Date.now();
  await page.goto(links.review);
  await saved();
  const loadMs = Date.now() - t;
  check(`the page opens with ${await page.locator('.card').count()} cards (${loadMs} ms)`, (await page.locator('.card').count()) === entries && loadMs < 8000);
  const firstPart = inventory.items[0].id;
  const clickMs = await page.evaluate(async (id) => {
    const t0 = performance.now();
    document.querySelector(`#c-${id} .choice`).click();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return performance.now() - t0;
  }, firstPart);
  check(`one choice answers at once (${Math.round(clickMs)} ms)`, clickMs < 400);
  t = Date.now();
  await page.locator('input.search').fill(inventory.items[inventory.items.length - 1].id);
  await until(async () => (await page.locator('.card:visible').count()) === 1, 5000);
  const searchMs = Date.now() - t;
  check(`a search narrows ${entries} cards to one (${searchMs} ms)`, (await page.locator('.card:visible').count()) === 1 && searchMs < 2500);
  await page.locator('input.search').fill('');
  t = Date.now();
  const twins = page.locator('#g-token-color .bulk-twins');
  const hadTwins = await twins.isVisible();
  if (hadTwins) await twins.click();
  await saved();
  const bulkMs = Date.now() - t;
  check(`merging every near-identical color at once is saved (${bulkMs} ms)`, !hadTwins || bulkMs < 6000);
  // Decide everything, the way a finished sorting looks on disk, and see that the page and the scripts still cope.
  const decisions = await readJson(path.join(root, 'decisions.json'));
  for (const entry of [...Object.values(inventory.tokens).flat(), ...inventory.items]) decisions.items[entry.id] ||= { action: 'adopt' };
  decisions.direction = 'keep';
  decisions.revision += 1;
  await writeJson(path.join(root, 'decisions.json'), decisions);
  t = Date.now();
  await page.reload();
  await saved();
  const reloadMs = Date.now() - t;
  check(`with everything decided the page still opens quickly (${reloadMs} ms)`, reloadMs < 8000 && !/still undecided/.test(await page.locator('#finish').innerText()) && (await page.locator('.card[data-action=none]').count()) === 0);
  const statusOut = timed('status', () => run('status.mjs', ['--root', root]));
  const draftOut = timed('design', () => run('design.mjs', ['draft', '--root', root]));
  check(`status and the stage 5 worklist take ${seconds.status.toFixed(1)} s and ${seconds.design.toFixed(1)} s`, /undecided 0/.test(statusOut) && /What the decisions come to/.test(draftOut) && seconds.status < 15 && seconds.design < 30);
  check('no errors in the browser console', errors.length === 0, errors.slice(0, 3).join(' | '));
  run('serve.mjs', ['--stop', '--root', root]);
  await new Promise((resolve) => (server.child.exitCode === null ? server.child.once('exit', resolve) : resolve()));
} catch (err) {
  check('the run finished without an unexpected error', false, err.stack || String(err));
}
if (browser) await browser.close().catch(() => {});
await finish([work]);
