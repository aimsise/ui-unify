#!/usr/bin/env node
// The scripted half of the work, on two public projects nobody here wrote, each pinned to one commit:
// a static admin template of about a hundred pages, and the built demo of a single-page admin app.
// Nothing of theirs is installed or built: the files are fetched and served as they are.
//
//   node tests/real.mjs            both projects
//   node tests/real.mjs --keep     leave the folders in place
// UIU_REAL_CACHE names a folder to keep the fetched projects in between runs.
import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { check, finish, freePort, installTools, lowContrast, readJson, repo, run, section, start, tempProject, unnamed, writeJson } from './helpers.mjs';

const PROJECTS = [
  {
    name: 'adminlte',
    title: 'A static admin template (about a hundred pages)',
    git: 'https://github.com/ColorlibHQ/AdminLTE.git',
    commit: '3bd60e3e60d574f7fa1f9eac419931921230d0b0',
    serve: 'dist',
    async screens(dir) {
      const pages = (await fs.readdir(dir, { recursive: true })).filter((file) => file.endsWith('.html')).map((file) => file.split(path.sep).join('/')).sort();
      return { screens: pages.map((file) => ({ id: file.replace(/\.html$/, '').replace(/[^a-z0-9]+/gi, '-'), name: file.replace(/\.html$/, ''), url: `/${file}` })) };
    },
    expect: { screens: 103, missed: [], entriesAtLeast: 900 },
  },
  {
    name: 'vue-element-admin',
    title: 'The built demo of a single-page admin app (sign-in, routes after #)',
    git: 'https://github.com/PanJiaChen/vue-element-admin.git',
    commit: '9b5959ee3502e4b3ab26843ff79befc8632b552f',
    // The build expects to live under this path.
    mount: 'vue-element-admin',
    async screens() {
      const routes =
        'dashboard documentation/index guide/index profile/index permission/page permission/directive permission/role icon/index components/tinymce components/markdown components/json-editor components/split-pane components/avatar-upload components/dropzone components/sticky components/count-to components/mixin components/back-to-top components/drag-dialog components/drag-select components/dnd-list components/drag-kanban charts/keyboard charts/line charts/mix-chart nested/menu1/menu1-1 table/dynamic-table table/drag-table table/inline-edit-table table/complex-table example/create example/list tab/index error/401 error/404 error-log/log excel/export-excel excel/export-selected-excel excel/export-merge-header excel/upload-excel zip/download pdf/index theme/index clipboard/index no/such/route';
      const at = (route) => `/vue-element-admin/#/${route}`;
      return {
        auth: { loginUrl: at('login'), steps: [{ click: '.login-form .el-button--primary' }] },
        screens: [
          { id: 'login', name: 'Login', url: at('login'), signedOut: true, waitFor: '.login-form' },
          ...routes.split(' ').map((route) => ({ id: route.replace(/\//g, '-'), name: route, url: at(route), waitFor: '.app-main' })),
        ],
      };
    },
    // The last address is no screen: the app shows its "not found" page outside the usual frame, and the scan has to say so.
    expect: { screens: 46, missed: ['no-such-route'], entriesAtLeast: 300 },
  },
];

const work = await tempProject('uiu-real-');
const cache = process.env.UIU_REAL_CACHE ? path.resolve(process.env.UIU_REAL_CACHE) : path.join(work, 'fetched');
try {
  for (const project of PROJECTS) {
    section(project.title);
    const source = path.join(cache, project.name);
    if (!(await fs.stat(path.join(source, '.git')).catch(() => null))) {
      await fs.mkdir(source, { recursive: true });
      const git = (args) => execFileSync('git', args, { cwd: source, stdio: ['ignore', 'pipe', 'pipe'] });
      git(['init', '--quiet']);
      git(['fetch', '--quiet', '--depth', '1', project.git, project.commit]);
      git(['-c', 'advice.detachedHead=false', 'checkout', '--quiet', 'FETCH_HEAD']);
    }
    let served = project.serve ? path.join(source, project.serve) : source;
    if (project.mount) {
      served = path.join(work, `${project.name}-root`);
      await fs.mkdir(served, { recursive: true });
      await fs.symlink(source, path.join(served, project.mount), 'junction').catch((err) => (err.code === 'EEXIST' ? null : Promise.reject(err)));
    }
    const port = await freePort();
    const app = await start(process.execPath, [path.join(repo, 'tests', 'static-server.mjs'), served, String(port)], {}, /serving/);
    const root = path.join(work, project.name, '.local', 'ui-unify');
    run('init.mjs', ['--root', root]);
    const config = await readJson(path.join(root, 'config.json'));
    config.app.baseUrl = `http://127.0.0.1:${port}`;
    Object.assign(config, await project.screens(served));
    await writeJson(path.join(root, 'config.json'), config);
    await installTools(root);

    const clock = Date.now();
    const scanOut = run('capture.mjs', ['scan', '--root', root]);
    const scanSeconds = (Date.now() - clock) / 1000;
    const scan = await readJson(path.join(root, 'scan.json'));
    const { expect } = project;
    check(`${expect.screens} screens listed, and every one captured or reported with a reason`, scan.coverage.screensTotal === expect.screens && scan.coverage.screensCaptured + scan.coverage.missed.length === expect.screens && scan.coverage.missed.every((m) => m.reason), scanOut.slice(-600));
    check(`exactly the expected screens are missed (${expect.missed.length})`, JSON.stringify(scan.coverage.missed.map((m) => m.id).sort()) === JSON.stringify([...expect.missed].sort()), JSON.stringify(scan.coverage.missed));
    check('the scan takes under five seconds a screen', scanSeconds < expect.screens * 5, `${scanSeconds.toFixed(0)} s`);

    run('inventory.mjs', ['draft', '--root', root]);
    run('inventory.mjs', ['apply', '--root', root]);
    run('capture.mjs', ['shoot', '--root', root]);
    run('build-review.mjs', ['--root', root]);
    const inventory = await readJson(path.join(root, 'inventory.json'));
    const entries = inventory.items.length + Object.values(inventory.tokens).flat().length;
    const noPicture = inventory.items.filter((item) => item.captureStatus !== 'ok');
    check(`a real inventory comes out (at least ${expect.entriesAtLeast} entries)`, entries >= expect.entriesAtLeast, `${inventory.items.length} parts, ${entries} entries`);
    check('every part has its picture', noPicture.length === 0, noPicture.slice(0, 5).map((item) => `${item.id}: ${item.captureNote}`).join('\n'));

    const { chromium } = createRequire(path.join(root, 'tools', 'index.js'))('playwright');
    const browser = await chromium.launch();
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const opened = Date.now();
    await page.goto(`file://${path.join(root, 'review.html')}`);
    await page.waitForSelector('.status[data-status="file"]');
    const loadMs = Date.now() - opened;
    const cards = await page.locator('.card').count();
    check('the sorting page shows every entry and opens within three seconds', cards === entries && loadMs < 3000, `${cards} cards, ${loadMs} ms`);
    const clickMs = await page.evaluate(async () => {
      const began = performance.now();
      document.querySelector('.card .choice').click();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return performance.now() - began;
    });
    check('an answer on a card shows within a fifth of a second', clickMs < 200, `${Math.round(clickMs)} ms`);
    const names = await unnamed(page);
    const faint = await lowContrast(page);
    check('every control and picture on the page has a name', names.length === 0, names.slice(0, 5).join('\n'));
    check('all text on the page has enough contrast', faint.length === 0, faint.slice(0, 5).join('\n'));
    check('the page raises no script error', errors.length === 0, errors.slice(0, 3).join('\n'));
    await browser.close();
    app.child.kill('SIGTERM');
    process.stdout.write(`        ${scan.coverage.screensCaptured}/${expect.screens} screens, ${inventory.items.length} parts, ${entries} entries, scan ${scanSeconds.toFixed(0)} s\n`);
  }
} catch (error) {
  check('the run reached its end', false, String(error.stack || error).slice(0, 1500));
}
await finish([work]);
