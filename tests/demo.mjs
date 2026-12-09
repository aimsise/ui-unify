#!/usr/bin/env node
// Try the review pages by hand: inventories fixtures/sample-app in a temporary
// folder and leaves the local server running so you can open the page.
//
//   node tests/demo.mjs [--language ja] [--open]
//
// The inventory here is the raw draft with machine-made suggestions, not the
// curated list an agent would produce. Press Ctrl+C to stop; the temporary
// folder is removed.
import { execFileSync, spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scripts = path.join(repo, 'skills', 'ui-unify', 'scripts');
const languageAt = process.argv.indexOf('--language');
const language = languageAt === -1 ? 'en' : process.argv[languageAt + 1] || 'en';
const password = 'demo-only-password';
const env = { ...process.env, UIU_USER: 'demo', UIU_PASSWORD: password };
const run = (script, args, options = {}) => execFileSync(process.execPath, [path.join(scripts, script), ...args], { stdio: 'inherit', env, ...options });
const freePort = () =>
  new Promise((resolve) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const work = await fs.mkdtemp(path.join(os.tmpdir(), 'uiu-demo-'));
const app = path.join(work, 'sample-app');
const root = path.join(app, '.local', 'ui-unify');
await fs.cp(path.join(repo, 'fixtures', 'sample-app'), app, { recursive: true });
const appPort = await freePort();
const children = [spawn(process.execPath, ['server.mjs'], { cwd: app, stdio: 'ignore', env: { ...process.env, PORT: String(appPort), SAMPLE_APP_PASSWORD: password } })];
const cleanup = async () => {
  for (const child of children) child.kill('SIGTERM');
  await fs.rm(work, { recursive: true, force: true }).catch(() => {});
};
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await cleanup();
    process.exit(0);
  });
}

try {
  run('init.mjs', ['--root', root, '--language', language]);
  const configFile = path.join(root, 'config.json');
  const config = JSON.parse(await fs.readFile(configFile, 'utf8'));
  config.app.baseUrl = `http://127.0.0.1:${appPort}`;
  config.auth = { loginUrl: '/login', steps: [{ fill: '#username', env: 'UIU_USER' }, { fill: '#password', env: 'UIU_PASSWORD' }, { click: 'input[type=submit]' }] };
  config.screens = [
    { id: 'login', name: 'Sign in', url: '/login', signedOut: true },
    { id: 'dashboard', name: 'Dashboard', url: '/' },
    { id: 'orders', name: 'Orders', url: '/orders' },
    { id: 'orders-delete', name: 'Orders: delete dialog', url: '/orders', steps: [{ click: '.rowDel' }], scope: '#delDialog' },
    { id: 'order-detail', name: 'Order detail', url: '/orders/1042' },
    { id: 'order-note', name: 'Order detail: note dialog', url: '/orders/1042', steps: [{ click: '#addNote' }], scope: '#noteModal' },
    { id: 'customers', name: 'Customers', url: '/customers' },
    { id: 'settings', name: 'Settings', url: '/settings' },
    { id: 'admin', name: 'Admin', url: '/admin' },
  ];
  await fs.writeFile(configFile, JSON.stringify(config, null, 2));

  if (process.env.UIU_E2E_TOOLS) {
    await fs.symlink(path.join(path.resolve(process.env.UIU_E2E_TOOLS), 'node_modules'), path.join(root, 'tools', 'node_modules'), 'dir');
  } else {
    run('capture.mjs', ['install', '--root', root]);
  }
  run('capture.mjs', ['scan', '--root', root]);
  run('inventory.mjs', ['draft', '--root', root]);

  // Machine-made suggestions, so the page has something to show.
  const draftFile = path.join(root, 'inventory.next.json');
  const draft = JSON.parse(await fs.readFile(draftFile, 'utf8'));
  const colors = draft.tokens.color;
  for (const color of colors) {
    const twin = (color.similarTo || []).find((s) => s.distance <= 2.5 && (colors.find((c) => c.value === s.value)?.renderedCount ?? 0) > color.renderedCount);
    if (twin) color.suggestion = { action: 'merge', mergeInto: twin.value, reason: `Nearly the same as ${twin.value} (difference ${twin.distance}), which is used more.` };
    else if (color.renderedCount >= 10) color.suggestion = { action: 'adopt', reason: 'Used in many places.' };
  }
  const byKey = new Map(draft.items.map((item) => [item.draftKey, item]));
  for (const item of draft.items) {
    const twin = (item.hints.near || []).map((n) => byKey.get(n.key)).find((other) => other && other.renderedCount > item.renderedCount);
    if (twin) item.suggestion = { action: 'merge', mergeInto: twin.draftKey, reason: 'Differs from a more used one in a few properties only.' };
    else if (item.renderedCount >= 3) item.suggestion = { action: 'adopt', reason: 'Used in several places.' };
  }
  await fs.writeFile(draftFile, JSON.stringify(draft, null, 2));

  run('inventory.mjs', ['apply', '--root', root]);
  run('capture.mjs', ['shoot', '--root', root]);
  run('build-review.mjs', ['--root', root]);
  const server = spawn(process.execPath, [path.join(scripts, 'serve.mjs'), '--root', root, ...(process.argv.includes('--open') ? ['--open'] : [])], { stdio: 'inherit' });
  children.push(server);
  server.on('exit', async () => {
    await cleanup();
    process.exit(0);
  });
} catch (err) {
  process.stderr.write(`${err.message}\n`);
  await cleanup();
  process.exit(1);
}
