#!/usr/bin/env node
// The scan against a single-page app: fixtures/spa-app draws its screens in the browser,
// loads its data late and keeps the session in the tab.
//
//   node tests/spa.mjs
import { spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { check, finish, freePort, installTools, readJson, repo, run, scripts, section, start, tempProject, writeJson } from './helpers.mjs';

const work = await tempProject('uiu-spa-');
const app = path.join(work, 'spa-app');
const root = path.join(app, '.local', 'ui-unify');
try {
  await fs.cp(path.join(repo, 'fixtures', 'spa-app'), app, { recursive: true });
  const port = await freePort();
  const password = 'spa-only-password';
  const env = { ...process.env, UIU_USER: 'demo', UIU_PASSWORD: password };
  const appServer = await start(process.execPath, ['server.mjs'], { cwd: app, env: { ...process.env, PORT: String(port), SPA_APP_PASSWORD: password } }, /127\.0\.0\.1/);

  section('A single-page app');
  run('init.mjs', ['--root', root]);
  const config = await readJson(path.join(root, 'config.json'));
  config.app.baseUrl = `http://127.0.0.1:${port}`;
  config.auth = { loginUrl: '/login', steps: [{ fill: '#user', env: 'UIU_USER' }, { fill: '#password', env: 'UIU_PASSWORD' }, { click: 'button[type=submit]' }] };
  config.screens = [
    { id: 'login', name: 'Sign in', url: '/login', signedOut: true, waitFor: '#login' },
    { id: 'overview', name: 'Overview', url: '/', waitFor: '.stats' },
    { id: 'projects', name: 'Projects', url: '/projects', waitFor: '.project-row' },
    { id: 'project-new', name: 'Projects: new project dialog', url: '/projects', waitFor: '.project-row', steps: [{ click: '#new-project' }], scope: '#project-dialog' },
    { id: 'project', name: 'Project', url: '/projects/7', waitFor: '.tabs' },
    { id: 'project-activity', name: 'Project: activity tab', url: '/projects/7', waitFor: '.tabs', steps: [{ click: '[data-tab=activity]' }] },
    { id: 'team', name: 'Team', url: '/team', waitFor: '.member-card' },
    { id: 'reports', name: 'Reports', url: '/reports', waitFor: '#forbidden' },
    { id: 'missing', name: 'An address that is no screen', url: '/nowhere', waitFor: '.project-row' },
  ];
  await writeJson(path.join(root, 'config.json'), config);
  await installTools(root);

  const scanOut = run('capture.mjs', ['scan', '--root', root], { env });
  const scan = await readJson(path.join(root, 'scan.json'));
  const screen = (id) => scan.screens.find((s) => s.id === id);
  const having = (cls, state = 'default') => scan.clusters.filter((c) => c.classes[cls] && c.state === state);
  const total = (list) => list.reduce((n, c) => n + c.renderedCount, 0);
  const on = (cls, id) => having(cls).reduce((n, c) => n + (c.perScreen[id] || 0), 0);

  check('8 of 9 screens captured', scan.coverage.screensCaptured === 8 && scan.coverage.screensTotal === 9, scanOut);
  check('the session kept in the tab survives from the sign-in to every screen', ['overview', 'projects', 'project', 'team'].every((id) => screen(id).status === 'ok' && !screen(id).redirectedTo), JSON.stringify(scan.screens.map((s) => [s.id, s.status, s.redirectedTo || ''])));
  check('the sign-in screen is captured signed out', screen('login').status === 'ok' && on('login', 'login') === 1 && on('top', 'login') === 0);
  check('what arrives after the page has loaded is counted', on('pill', 'projects') === 12 && scan.clusters.some((c) => c.kindGuess === 'table' && c.perScreen.projects === 1), `${on('pill', 'projects')} status pills on the projects screen`);
  check('a screen that is ready late is waited for', on('member-card', 'team') === 6, String(on('member-card', 'team')));
  check('a dialog that exists only after a click is found, alone', on('dialog', 'project-new') === 1 && on('project-row', 'project-new') === 0);
  check('a tab that changes the screen without changing the address is captured as its own screen', on('activity-item', 'project-activity') === 5 && on('activity-item', 'project') === 0);
  check('both generations of button are found, with their disabled state', total(having('btn')) > 0 && total(having('button-old')) > 0 && having('btn', 'disabled').length === 1);
  check('what is in the page but never seen is left out: a link parked above the page, text for screen readers only', having('skip-link').length === 0 && having('only-for-readers').length === 0 && !scan.tokens.color.some((c) => c.value === '#0b6bcb' && c.roles?.background > 20));
  check('an address that is no screen is reported as missed, with the reason', scan.coverage.missed.length === 1 && scan.coverage.missed[0].id === 'missing' && /step failed|waited/i.test(scan.coverage.missed[0].reason), JSON.stringify(scan.coverage.missed));

  section('Inventory and pictures');
  run('inventory.mjs', ['draft', '--root', root]);
  run('inventory.mjs', ['apply', '--root', root]);
  run('capture.mjs', ['shoot', '--root', root], { env });
  const inventory = await readJson(path.join(root, 'inventory.json'));
  const withoutPicture = inventory.items.filter((i) => i.captureStatus !== 'ok');
  check(`every one of the ${inventory.items.length} parts has its picture`, inventory.items.length > 20 && withoutPicture.length === 0, withoutPicture.map((i) => `${i.id} ${i.captureStatus}`).join(', '));
  const lateRow = inventory.items.find((i) => i.capture?.screen === 'team');
  check('a part of the late screen is pictured, not its loading state', Boolean(lateRow) && (await fs.stat(path.join(root, lateRow.screenshots.element))).size > 500);
  const pagesOut = run('capture.mjs', ['pages', '--root', root, '--only', 'projects,team', '--tag', 'before'], { env });
  check('whole-page pictures wait for the data as well', (pagesOut.match(/^ {2}ok /gm) || []).length === 2, pagesOut);
  run('build-review.mjs', ['--root', root]);
  check('the sorting page is built', (await fs.stat(path.join(root, 'review.html'))).size > 10000);

  section('The app is not running');
  await new Promise((resolve) => {
    appServer.child.once('exit', resolve);
    appServer.child.kill();
  });
  const scanBefore = await fs.readFile(path.join(root, 'scan.json'), 'utf8');
  const down = spawnSync(process.execPath, [path.join(scripts, 'capture.mjs'), 'scan', '--root', root], { encoding: 'utf8', env });
  check('a scan says that the app does not answer, instead of reporting every screen as missed', down.status === 1 && /The app does not answer at http:\/\/127\.0\.0\.1:\d+/.test(down.stderr) && /Start it/.test(down.stderr), down.stderr || down.stdout);
  check('and the last good scan is still there', (await fs.readFile(path.join(root, 'scan.json'), 'utf8')) === scanBefore);
  const shootDown = spawnSync(process.execPath, [path.join(scripts, 'capture.mjs'), 'shoot', '--root', root], { encoding: 'utf8', env });
  check('taking pictures says the same', shootDown.status === 1 && /The app does not answer/.test(shootDown.stderr), shootDown.stderr || shootDown.stdout);
} catch (err) {
  check('the run finished without an unexpected error', false, err.stack || String(err));
}
await finish([work]);
