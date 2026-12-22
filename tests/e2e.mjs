#!/usr/bin/env node
// End-to-end check: runs the whole flow against fixtures/sample-app in a
// temporary folder, driving the review pages in a real browser.
//
//   node tests/e2e.mjs
//
// The first run downloads the browser automation library into the temporary
// workspace. To reuse an existing copy, point UIU_E2E_TOOLS at a folder that
// has node_modules/playwright (for example an earlier <workspace>/tools).
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cutOff, invisibleFocus, lowContrast, unnamed } from './helpers.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scripts = path.join(repo, 'skills', 'ui-unify', 'scripts');
const keep = process.argv.includes('--keep');
const results = [];
const children = [];

function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  process.stdout.write(`${ok ? '  ok  ' : '  FAIL'}  ${name}${!ok && detail ? `\n        ${detail}` : ''}\n`);
}
const section = (title) => process.stdout.write(`\n${title}\n`);
const readJson = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn, timeout = 10000, step = 150) {
  const end = Date.now() + timeout;
  for (;;) {
    try {
      const value = await fn();
      if (value) return value;
    } catch {
      /* try again */
    }
    if (Date.now() > end) return null;
    await sleep(step);
  }
}
function freePort() {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}
function run(script, args, options = {}) {
  return execFileSync(process.execPath, [path.join(scripts, script), ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options });
}
function start(command, args, options, ready) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], ...options });
    children.push(child);
    let output = '';
    const timer = setTimeout(() => reject(new Error(`not ready: ${args.join(' ')}\n${output}`)), 20000);
    const onData = (chunk) => {
      output += chunk;
      if (ready.test(output)) {
        clearTimeout(timer);
        resolve({ child, output: () => output });
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => {
      if (!ready.test(output)) reject(new Error(`exited with ${code}: ${output}`));
    });
  });
}
const stop = (child) =>
  new Promise((resolve) => {
    if (child.exitCode !== null) return resolve();
    child.once('exit', resolve);
    child.kill('SIGTERM');
  });
function pngSize(buffer) {
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

// ---- checks that the pages can be used by everyone --------------------------------
/** Names, contrast in the light and the dark scheme, and a window as narrow as a phone. */
async function forEveryone(page, what) {
  const names = await unnamed(page);
  check(`${what}: every control and picture has a name`, names.length === 0, [...new Set(names)].slice(0, 8).join(' | '));
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    const low = await lowContrast(page);
    check(`${what}: text is readable against its background (${scheme})`, low.length === 0, `${low.length}: ${low.slice(0, 8).join(' | ')}`);
  }
  await page.emulateMedia({ colorScheme: 'light' });
  const size = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await sleep(250);
  const narrow = await cutOff(page);
  check(`${what}: in a window as narrow as a phone nothing is cut off or scrolls sideways`, narrow.scroll <= narrow.width + 1 && narrow.wide.length === 0, JSON.stringify(narrow));
  await page.setViewportSize(size);
  await sleep(150);
}

// ---- set up a throwaway project --------------------------------------------------
const work = await fs.mkdtemp(path.join(os.tmpdir(), 'uiu-e2e-'));
const app = path.join(work, 'sample-app');
const root = path.join(app, '.local', 'ui-unify');
await fs.cp(path.join(repo, 'fixtures', 'sample-app'), app, { recursive: true });
let hasGit = true;
try {
  execFileSync('git', ['init', '-q'], { cwd: app });
  execFileSync('git', ['add', '-A'], { cwd: app });
  execFileSync('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@example.com', 'commit', '-qm', 'fixture'], { cwd: app });
} catch {
  hasGit = false;
}
const appPort = await freePort();
const password = 'e2e-only-password';
const env = { ...process.env, UIU_USER: 'demo', UIU_PASSWORD: password };

let browser = null;
try {
  await start(process.execPath, ['server.mjs'], { cwd: app, env: { ...process.env, PORT: String(appPort), SAMPLE_APP_PASSWORD: password } }, /127\.0\.0\.1/);

  section('Workspace');
  run('init.mjs', ['--root', root, '--language', 'en']);
  check('init creates the workspace with its own ignore file', (await fs.readFile(path.join(root, '.gitignore'), 'utf8')).trim() === '*');
  const config = await readJson(path.join(root, 'config.json'));
  config.app.baseUrl = `http://127.0.0.1:${appPort}`;
  config.auth = {
    loginUrl: '/login',
    steps: [{ fill: '#username', env: 'UIU_USER' }, { fill: '#password', env: 'UIU_PASSWORD' }, { click: 'input[type=submit]' }],
  };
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
  config.notCaptured = [{ name: 'Sign in: wrong password', url: '/login', reason: 'appears only after a failed sign-in' }];
  await fs.writeFile(path.join(root, 'config.json'), JSON.stringify(config, null, 2));
  check('config.json holds no password', !(await fs.readFile(path.join(root, 'config.json'), 'utf8')).includes(password));

  if (process.env.UIU_E2E_TOOLS) {
    await fs.symlink(path.join(path.resolve(process.env.UIU_E2E_TOOLS), 'node_modules'), path.join(root, 'tools', 'node_modules'), 'dir');
  } else {
    // UIU_E2E_WITH_DEPS=1 also installs the system libraries the browser needs (Linux, administrator rights).
    run('capture.mjs', ['install', '--root', root, ...(process.env.UIU_E2E_WITH_DEPS ? ['--with-deps'] : [])], { stdio: 'inherit' });
  }

  section('Scan and inventory');
  run('capture.mjs', ['scan', '--root', root], { env });
  const scan = await readJson(path.join(root, 'scan.json'));
  check('8 of 9 screens captured', scan.coverage.screensCaptured === 8 && scan.coverage.screensTotal === 9);
  check('the forbidden screen is reported with its reason', scan.coverage.missed[0]?.url === '/admin' && /403/.test(scan.coverage.missed[0].reason));
  const login = scan.screens.find((s) => s.id === 'login');
  check('the login page is captured signed out, not redirected', login.status === 'ok' && !login.redirectedTo && login.elementCount < 40);
  const cluster = (cls) => scan.clusters.filter((c) => c.classes[cls] && c.state === 'default');
  const total = (list) => list.reduce((n, c) => n + c.renderedCount, 0);
  check('row delete buttons: one look, 6 instances (answer key B11)', cluster('rowDel').length === 1 && total(cluster('rowDel')) === 6);
  check('the one-off export button is found once (answer key B10)', total(cluster('btn-export')) === 1);
  check('primary buttons: 5 default instances plus 1 disabled (answer key B1)', total(cluster('btn-primary')) === 5 && scan.clusters.some((c) => c.classes['btn-primary'] && c.state === 'disabled'));
  check('near-identical primary buttons are flagged as near each other', cluster('button-primary').some((c) => c.near.some((n) => cluster('btn-primary').some((p) => p.key === n.key))));
  check('both dialog implementations are found', scan.clusters.filter((c) => c.kindGuess === 'dialog').length === 2);
  const blues = scan.tokens.color.find((c) => c.value === '#2563eb');
  check('near-duplicate blues are grouped', blues && blues.similarTo.some((s) => s.value === '#2463eb' || s.value === '#2968ec'));
  check('odd font sizes are counted', ['13px', '15px', '17px'].every((v) => scan.tokens.type.some((t) => t.property === 'font-size' && t.value === v)));
  check('every group has a thumbnail', scan.clusters.every((c) => c.thumbnail));
  // Taking a screenshot leaves an empty style attribute on form fields; that must not count.
  const inline = (kind) => scan.clusters.filter((c) => c.kindGuess === kind).flatMap((c) => c.samples).filter((s) => s.inlineStyle).length;
  check('a style attribute is reported only where the markup has one', inline('input') === 0 && inline('checkbox') === 0 && inline('select') > 0, `input ${inline('input')}, checkbox ${inline('checkbox')}, select ${inline('select')}`);
  check('a look shared by links and buttons is sampled from a button', cluster('btn-primary').some((c) => c.tags.a && c.tags.button) && cluster('btn-primary').every((c) => !c.tags.button || c.samples[0].canDisable));

  run('inventory.mjs', ['draft', '--root', root]);
  const draft = await readJson(path.join(root, 'inventory.next.json'));
  // Stand-in for the curation an agent does: a curation file, applied by the command.
  const pick = (cls) => draft.items.find((i) => i.hints.classes[cls] && !i.state);
  const primary = pick('btn-primary');
  const legacyPrimary = pick('button-primary');
  const disabledPrimary = draft.items.find((i) => i.hints.classes['btn-primary'] && i.state === 'disabled');
  const colors = draft.tokens.color;
  const colorChanges = {};
  for (const color of colors) {
    const near = (color.similarTo || []).map((s) => colors.find((c) => c.value === s.value)).find((c, i) => c.renderedCount > color.renderedCount && color.similarTo[i].distance <= 2.5);
    if (near) colorChanges[color.value] = { suggestion: { action: 'merge', mergeInto: near.value, reason: 'Nearly the same color, used less.' } };
  }
  // One near-white is the page behind the white cards: suggested to stay, although hardly anyone can tell the two apart.
  colorChanges['#fafafa'] = { suggestion: { action: 'adopt', reason: 'The page behind the cards; kept apart from white on purpose.' } };
  const noise = draft.items.find((i) => i.kind === 'Box' && !i.hints.classes.card && !i.hints.classes.panel);
  const curation = {
    kinds: { Box: { label: 'Boxes and containers' } },
    drop: [noise.draftKey],
    // (the suggestion on the first table is set below: "adjust", with a reason)
    fold: { [disabledPrimary.draftKey]: primary.draftKey },
    set: {
      [primary.draftKey]: { name: 'Primary button', usageCount: 6, files: ['static/base.css'], suggestion: { action: 'adopt', reason: 'The most used primary button.' } },
      [legacyPrimary.draftKey]: { name: 'Primary button (legacy)', overlaps: [primary.draftKey], suggestion: { action: 'merge', mergeInto: primary.draftKey, reason: 'Same role; only the blue and the radius differ.' } },
      [draft.items.find((i) => i.kind === 'Table').draftKey]: { name: 'Orders table', suggestion: { action: 'adjust', reason: 'Give the rows a little more height.' } },
      ...Object.fromEntries(draft.items.filter((i) => i.hints.classes.card).map((i) => [i.draftKey, { kind: 'Card' }])),
      ...Object.fromEntries(draft.items.filter((i) => i.hints.classes.panel).map((i) => [i.draftKey, { kind: 'Panel' }])),
    },
    values: { color: colorChanges },
    add: [
      { key: 'dashboard-screen', kind: 'Screen', level: 'screen', name: 'Dashboard', capture: { screen: 'dashboard' }, files: ['pages/dashboard.html'] },
      { key: 'gone', kind: 'Card', name: 'Gone before capture', capture: { screen: 'dashboard', selector: '#does-not-exist' } },
    ],
  };
  await fs.writeFile(path.join(root, 'curation.json'), JSON.stringify(curation, null, 2));
  const listOut = run('inventory.mjs', ['list', '--root', root, '--kind', 'Button']);
  check('the draft can be read as a table', listOut.includes(primary.draftKey) && /btn\.btn-primary/.test(listOut) && !/^box-/m.test(listOut));
  const curateOut = run('inventory.mjs', ['curate', '--root', root]);
  check('the curation file is applied', /added 2, changed \d+, folded 1, dropped 1/.test(curateOut) && !/Not found/.test(curateOut), curateOut);
  check('applying it a second time changes nothing and complains about nothing', !/Not found/.test(run('inventory.mjs', ['curate', '--root', root])));
  const curated = await readJson(path.join(root, 'inventory.next.json'));
  check('a folded state lives on in its part', curated.items.find((i) => i.draftKey === primary.draftKey).variantHashes.includes(disabledPrimary.styleHash) && !curated.items.some((i) => i.draftKey === disabledPrimary.draftKey));
  check('addresses are not repeated for screens that share one', draft.items.every((i) => new Set(i.urls).size === i.urls.length));
  const foldedPrimary = curated.items.find((i) => i.draftKey === primary.draftKey);
  check(
    'what was folded still counts for its part, once',
    foldedPrimary.renderedCount === primary.renderedCount + disabledPrimary.renderedCount && disabledPrimary.urls.every((u) => foldedPrimary.urls.includes(u)),
    `${primary.renderedCount} + ${disabledPrimary.renderedCount} -> ${foldedPrimary.renderedCount}`,
  );
  run('inventory.mjs', ['apply', '--root', root]);
  run('capture.mjs', ['shoot', '--root', root], { env });
  let inventory = await readJson(path.join(root, 'inventory.json'));
  const idOf = (name) => inventory.items.find((i) => i.name === name).id;
  const primaryId = idOf('Primary button');
  const legacyId = idOf('Primary button (legacy)');
  check('IDs follow kind-NN', /^button-\d\d$/.test(primaryId) && inventory.tokens.color[0].id === 'color-01');
  check('references in the draft become IDs', inventory.items.find((i) => i.id === legacyId).suggestion.mergeInto === primaryId);
  check('color suggestions point at color IDs', inventory.tokens.color.filter((c) => c.suggestion?.action === 'merge').every((c) => /^color-\d+$/.test(c.suggestion.mergeInto)));
  const shot = inventory.items.find((i) => i.id === primaryId).screenshots;
  check('element, context and state pictures exist', shot && shot.states.hover && shot.states.focus && (await fs.stat(path.join(root, shot.element))).size > 0 && (await fs.stat(path.join(root, shot.context))).size > 0);
  const missing = inventory.items.find((i) => i.name === 'Gone before capture');
  check('an item that cannot be found is marked, not dropped', missing.captureStatus === 'missed' && missing.screenshots === null);
  check('a whole screen can be an item', inventory.items.find((i) => i.kind === 'Screen').screenshots.element.endsWith('.png'));
  check('at least 100 entries for the page to handle', inventory.items.length + Object.values(inventory.tokens).flat().length >= 100);
  check('a part seen as both link and button gets its disabled picture', Boolean(shot.states.disabled));
  const divButton = inventory.items.find((i) => i.styleHash === cluster('btn-div')[0].styleHash);
  check('a clickable element the keyboard cannot reach gets a note instead of a forced focus picture', divButton.screenshots.states.focus === null && divButton.stateNotes?.focus === 'cannot take keyboard focus', JSON.stringify(divButton.stateNotes));

  // Two things the sample screens do not have by themselves, tried with a throwaway configuration:
  // an element far taller than the window, and screens whose addresses differ only after "#".
  const ordersTable = scan.clusters.find((c) => c.kindGuess === 'table' && c.perScreen.orders);
  const lowWindow = Math.floor(ordersTable.size.height / 3);
  const hashScreen = (id) => ({ id, name: id, url: '/orders#list', steps: [{ click: '.rowDel' }] });
  await fs.writeFile(path.join(root, 'config.json'), JSON.stringify({ ...config, capture: { ...config.capture, viewport: { width: 1280, height: lowWindow } }, screens: [...config.screens, hashScreen('hash-one'), hashScreen('hash-two')] }, null, 2));
  await fs.writeFile(path.join(root, 'tall.json'), JSON.stringify({ items: [{ id: 'tall-probe', capture: { screen: 'orders', selector: ordersTable.samples.find((sample) => sample.screen === 'orders').selector } }] }));
  run('capture.mjs', ['shoot', '--root', root, '--inventory', path.join(root, 'tall.json')], { env });
  const tall = pngSize(await fs.readFile(path.join(root, 'screenshots', 'tall-probe.png')));
  const scale = config.capture.deviceScaleFactor ?? 2;
  check('a very tall element is pictured from its top, one window high', tall.height > 0 && tall.height <= lowWindow * scale, `${tall.height} px for a window of ${lowWindow * scale} px`);
  const hashOut = run('capture.mjs', ['pages', '--root', root, '--only', 'hash-one,hash-two', '--tag', 'probe'], { env });
  check('screens whose addresses differ only after "#" each start from a fresh page', (hashOut.match(/^ {2}ok /gm) || []).length === 2 && !/missed/.test(hashOut), hashOut);
  await fs.writeFile(path.join(root, 'config.json'), JSON.stringify(config, null, 2));
  await fs.rm(path.join(root, 'tall.json'));
  for (const name of ['tall-probe.png', 'tall-probe-context.jpg', 'pages/hash-one-probe.png', 'pages/hash-two-probe.png']) await fs.rm(path.join(root, 'screenshots', name), { force: true });

  section('Review page with the local server');
  const reviewPort = await freePort();
  const startServer = () => start(process.execPath, [path.join(scripts, 'serve.mjs'), '--root', root, '--port', String(reviewPort)], {}, /Compare proposals/);
  let server = await startServer();
  let links = await readJson(path.join(root, 'tools', 'server.json'));
  const origin = `http://127.0.0.1:${reviewPort}`;

  const { chromium } = createRequire(path.join(root, 'tools', 'index.js'))('playwright');
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  // Expected noise: requests while the server is deliberately down, and the test
  // mock-up's attempt to call the server, which the sandbox blocks.
  const expected = /Failed to load resource|ERR_CONNECTION_REFUSED|Content Security Policy|Fetch API cannot load/;
  page.on('console', (m) => m.type() === 'error' && !expected.test(m.text()) && pageErrors.push(m.text()));

  const started = Date.now();
  await page.goto(links.review);
  await page.waitForSelector('.status[data-status="saved"]');
  const loadMs = Date.now() - started;
  check(`the page loads ${await page.locator('.card').count()} cards quickly (${loadMs} ms)`, loadMs < 5000);
  check('the token is not left in the address bar', !page.url().includes('t='));
  check('coverage is shown at the top', /8 of 9 screens captured/.test(await page.locator('.coverage').innerText()));
  check('what was left out on purpose is named on the page, with its reason', /Left out on purpose: 1/.test(await page.locator('.coverage').textContent()) && /Sign in: wrong password appears only after a failed sign-in/.test(await page.locator('.coverage').textContent()));
  check('nothing is preselected', (await page.locator('.choice.is-on').count()) === 0 && (await page.locator('input[name=direction]:checked').count()) === 0);
  check('the five choices are explained on the page itself', (await page.locator('.legend li').count()) === 5 && /Make it the shared one as it is/.test(await page.locator('.legend').innerText()));
  // Both directions say what they lead to, at the choice, before either is chosen.
  const english = await readJson(path.join(repo, 'skills', 'ui-unify', 'assets', 'locales', 'en.json'));
  const LEADS_TO = ['sorting', 'next', 'look'];
  const leadsTo = async (value) => {
    const box = page.locator(`#direction .pick:has(input[value=${value}]) .pick-next`);
    return { shown: await box.isVisible(), text: await box.innerText() };
  };
  const keepLeads = await leadsTo('keep');
  const renewLeads = await leadsTo('renew');
  check(
    'each direction says at the choice, before anything is chosen, what becomes of the sorting, what the agent does next and what there will be to look at',
    [['keep', keepLeads], ['renew', renewLeads]].every(([value, box]) => box.shown && LEADS_TO.every((part) => box.text.includes(english[`direction.lead.${part}`]) && box.text.includes(english[`direction.${value}.${part}`]))),
    `${keepLeads.text} | ${renewLeads.text}`,
  );
  check(
    'the two directions differ where it matters: what "adopt" keeps, and whether overall looks come first',
    /as it looks today/.test(keepLeads.text) && /Proposals only for what you mark "Redesign"/.test(keepLeads.text) && !/overall looks/.test(keepLeads.text) && /three overall looks/.test(renewLeads.text) && /not its colors and type/.test(renewLeads.text) && /a summary of the design to approve/.test(keepLeads.text) && /a summary of the design to approve/.test(renewLeads.text),
  );
  const described = (value) =>
    page.locator(`input[name=direction][value=${value}]`).evaluate((input) => (input.getAttribute('aria-describedby') || '').split(' ').map((id) => (document.getElementById(id) || {}).textContent || '').join(' '));
  check(
    'a direction is named by its title alone, and what it leads to is read out as its description',
    (await page.getByRole('radio', { name: english['direction.keep'], exact: true }).count()) === 1 && (await page.getByRole('radio', { name: english['direction.renew'], exact: true }).count()) === 1 && (await described('keep')).includes(english['direction.keep.look']) && (await described('renew')).includes(english['direction.renew.next']),
  );
  check('the page says that the direction can be changed while sorting', (await page.locator('#direction').innerText()).includes(english['direction.change']) && /at any time while you sort/.test(english['direction.change']) && /no code changes before you approve the design/.test(english['direction.change']));
  check('a color says what it is used for', /(text|background|border) \d+/.test(await page.locator('#c-color-01 .roles').innerText()));
  const finishText = () => page.locator('#finish').innerText();
  check('the end of the page says what is still open and what to do next', /still undecided/.test(await finishText()) && /direction is not chosen/.test(await finishText()) && /tell the AI/.test(await finishText()));

  await forEveryone(page, 'the sorting page as it opens');
  const noRing = await invisibleFocus(page);
  check(`every kind of control shows where the keyboard focus is (${noRing.tried} kinds)`, noRing.tried >= 8 && noRing.missing.length === 0, noRing.missing.join(' | '));

  const saved = () => page.waitForSelector('.status[data-status="saved"]', { timeout: 8000 });
  const disk = () => readJson(path.join(root, 'decisions.json'));
  const card = (id) => page.locator(`#c-${id}`);

  await page.locator('input[name=direction][value=keep]').check();
  await card(primaryId).locator('.choice').first().click();
  const clickMs = await page.evaluate(async (id) => {
    const t0 = performance.now();
    document.querySelector(`#c-${id} .choice:nth-child(2)`).click();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return performance.now() - t0;
  }, primaryId);
  check(`choosing responds quickly with all cards on the page (${Math.round(clickMs)} ms)`, clickMs < 300);
  await card(primaryId).locator('.choice').first().click();
  await page.locator('input[name=direction][value=renew]').check();
  check(
    'the direction can be changed after sorting has begun: the sorting stays, and both directions still say what they lead to',
    (await page.locator('input[name=direction]:checked').getAttribute('value')) === 'renew' && (await card(primaryId).getAttribute('data-action')) === 'adopt' && (await page.locator('#direction .notice').innerText()) === english['direction.renew.note'] && (await leadsTo('keep')).shown && (await leadsTo('renew')).shown,
  );
  await page.locator('input[name=direction][value=keep]').check();

  // Keyboard: 3 = redesign.
  const redesignId = idOf('Primary button (legacy)');
  await card(redesignId).focus();
  await page.keyboard.press('3');
  check('a number key sets the decision', (await card(redesignId).getAttribute('data-action')) === 'redesign');
  check('a chosen answer says on the card what it means', /Drop this look and design a new one/.test(await card(redesignId).locator('.choice-help').innerText()));
  check('the closing panel names a redesign that says nothing yet', new RegExp(`"Redesign" with no request[^\\n]*\\n?[^]*${redesignId}`).test(await finishText()) && !/direction is not chosen/.test(await finishText()));
  await card(redesignId).locator('.card-form textarea').first().fill('A calmer button with more room.');
  check('and drops it once there is a request', await until(async () => !/"Redesign" with no request/.test(await finishText()), 3000));
  await card(redesignId).locator('.card-form textarea').first().focus();
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 3000;
    canvas.height = 1200;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#c33';
    ctx.fillRect(0, 0, 3000, 1200);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], 'reference.png', { type: 'image/png' }));
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
  });
  await card(redesignId).locator('.attach-item').waitFor();
  await card(redesignId).locator('.attach-item input').fill('I like this spacing');
  await saved();
  let doc = await disk();
  const reference = doc.items[redesignId].references?.[0];
  check('the pasted picture is saved as a file with its note', reference && /^references\/[a-z0-9-]+\.png$/.test(reference.file) && reference.note === 'I like this spacing');
  const pasted = await fs.readFile(path.join(root, reference.file));
  check('a very large picture is scaled down', pngSize(pasted).width === 2000 && pngSize(pasted).height === 800);
  check('direction, decision and request are on disk', doc.direction === 'keep' && doc.items[primaryId].action === 'adopt' && doc.items[redesignId].request === 'A calmer button with more room.');
  check('the first save records which inventory round the decisions are about', doc.inventoryRound === 1, String(doc.inventoryRound));
  check('the inventory file is not touched by choosing', (await readJson(path.join(root, 'inventory.json'))).generatedAt === inventory.generatedAt);

  // "Save now" answers in words, next to the button, every time it is pressed.
  const saveNow = page.locator('.status .btn', { hasText: 'Save now' });
  const note = page.locator('.status .status-note');
  const spoken = page.locator('.status [role=status]');
  const noteIs = (kind, count) => until(async () => (await note.getAttribute('data-kind')) === kind && (count === undefined || Number(await note.getAttribute('data-count')) === count), 5000);
  // How tall the bar is, where the button is and where a card further down the page is.
  const placed = async () => JSON.stringify([(await page.locator('#bar').boundingBox()).height, await saveNow.boundingBox(), await card(primaryId).boundingBox()]);
  const WHERE = 'decisions\\.json in the workspace folder \\(\\.local/ui-unify\\)';
  check('without a press the page already says when it last saved, and into which file', (await noteIs('last')) && new RegExp(`^Last saved at \\d\\d:\\d\\d:\\d\\d, to ${WHERE} of your project\\.$`).test(await note.innerText()), await note.innerText());
  const placedBefore = await placed();
  // Pressed where it is, as a person does: the automation's own click may first scroll the page to bring the button "into view".
  const saveBox = await saveNow.boundingBox();
  await page.mouse.click(saveBox.x + saveBox.width / 2, saveBox.y + saveBox.height / 2);
  const alreadySaved = new RegExp(`^Already saved; nothing new since \\d\\d:\\d\\d:\\d\\d\\. File: ${WHERE}\\.$`);
  const answeredFirst = await noteIs('same', 1);
  const placedAfter = await placed();
  check('"Save now" with nothing new says that it is already saved, since when, and in which file', answeredFirst && alreadySaved.test(await note.innerText()) && (await note.isVisible()), await note.innerText());
  check('the answer moves nothing on the page: the bar, the button and the cards stay where they were', placedAfter === placedBefore, `${placedBefore} -> ${placedAfter}`);
  check('the answer is spoken to a screen reader as well', Boolean(await until(async () => alreadySaved.test(await spoken.textContent()), 3000)) && (await spoken.getAttribute('aria-live')) === 'polite', await spoken.textContent());
  for (const [index, scheme] of ['light', 'dark'].entries()) {
    await page.emulateMedia({ colorScheme: scheme });
    await saveNow.click();
    const answered = await noteIs('same', 2 + index);
    const marked = await page.locator('.status-note .is-fresh').evaluate((el) => el.getAnimations().length);
    const low = await lowContrast(page);
    check(`the answer is readable while it is marked as new (${scheme})`, answered && marked === 1 && low.length === 0, `${marked} animation(s); ${low.slice(0, 8).join(' | ')}`);
  }
  await page.emulateMedia({ colorScheme: 'light' });
  const barAfter = JSON.parse(await placed()).slice(0, 2);
  check('nor does the bar or the button move over several presses', JSON.stringify(barAfter) === JSON.stringify(JSON.parse(placedBefore).slice(0, 2)), JSON.stringify(barAfter));
  check('a press with nothing changed answers again, every time', (await noteIs('same', 3)) && alreadySaved.test(await note.innerText()) && Boolean(await until(async () => alreadySaved.test(await spoken.textContent()), 3000)), `${await note.getAttribute('data-count')} ${await note.innerText()}`);
  const barHeights = await page.evaluate(() => [getComputedStyle(document.documentElement).getPropertyValue('--bar').trim(), `${Math.ceil(document.getElementById('bar').getBoundingClientRect().height)}px`, getComputedStyle(document.getElementById('rail')).top]);
  check('the list at the side sticks right below the bar, however tall the bar is', barHeights[0] === barHeights[1] && barHeights[2] === barHeights[1], barHeights.join(' | '));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await saveNow.click();
  const stillMark = await page.locator('.status-note .is-fresh').evaluate((el) => getComputedStyle(el).animationTimingFunction);
  check('for someone who asked for less motion the mark does not fade', (await noteIs('same', 4)) && /step/.test(stillMark), stillMark);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await sleep(2600);
  check('the answer stays on the page after the mark has gone', alreadySaved.test(await note.innerText()) && (await page.locator('.status-note .is-fresh').evaluate((el) => el.getAnimations().length)) === 0);
  await card(primaryId).locator('.card-form textarea').first().fill('Keep it as it is.');
  await saveNow.click();
  check(
    'a press right after a change writes it at once and says when, and into which file',
    (await noteIs('saved', 5)) && new RegExp(`^Saved at \\d\\d:\\d\\d:\\d\\d, to ${WHERE} of your project\\.$`).test(await note.innerText()) && (await disk()).items[primaryId].note === 'Keep it as it is.' && (await page.locator('.status').getAttribute('data-status')) === 'saved',
    await note.innerText(),
  );
  await card(primaryId).locator('.card-form textarea').first().fill('Keep it as it is');
  await saved();
  check('saving as you go keeps the time of the last save on the page, and does not interrupt a screen reader', (await noteIs('last', 5)) && /^Last saved at \d\d:\d\d:\d\d, to decisions\.json/.test(await note.innerText()) && (await spoken.textContent()) === '', `${await note.innerText()} | ${await spoken.textContent()}`);

  // Merge target problems.
  const buttons = inventory.items.filter((i) => i.kind === 'Button').map((i) => i.id);
  const [mergeId, targetId] = buttons.filter((id) => id !== primaryId && id !== redesignId);
  await card(mergeId).focus();
  await page.keyboard.press('4');
  check('"merge / retire" alone is half an answer, and the card says so', /Choose what it merges into/.test(await card(mergeId).locator('.problem').textContent()));
  await card(mergeId).locator('.pick-target').click();
  const pickerRows = page.locator('dialog.picker .picker-row');
  check('the target is chosen from the others of its kind, with their pictures', (await pickerRows.count()) === buttons.length - 1 && (await page.locator('dialog.picker .picker-row img').count()) > 0);
  await page.locator('dialog.picker input').fill(targetId);
  await page.keyboard.press('Enter');
  check('a valid merge target shows no problem', (await card(mergeId).locator('.problem').isHidden()) && (await card(mergeId).locator('.merge-chosen').textContent()).includes(targetId));
  check('the chooser closes and hands the keyboard back to the card', !(await page.locator('dialog.picker').evaluate((d) => d.open)) && (await page.evaluate(() => document.activeElement.className)).includes('pick-target'));
  const retireId = inventory.items.find((i) => i.kind !== 'Button' && i.kind !== 'Screen' && i.id !== missing.id).id;
  await card(retireId).focus();
  await page.keyboard.press('4');
  await card(retireId).locator('.retire').click();
  await saved();
  const retired = (await disk()).items[retireId];
  check('retiring is said in so many words, on the page and on disk', retired.action === 'merge' && retired.mergeInto === '' && retired.retire === true && /nothing replaces it/.test(await card(retireId).locator('.merge-chosen').textContent()) && (await card(retireId).locator('.problem').isHidden()));
  check('the closing panel lists what is retired', new RegExp(`Retired with nothing replacing it[^]*${retireId}`).test(await finishText()));
  await card(retireId).focus();
  await page.keyboard.press('0');
  await saved();
  check('taking the answer back takes the retirement back too', !(await disk()).items[retireId]);
  await page.keyboard.press('4');
  check('so choosing "merge / retire" again starts from nothing', /Choose what it merges into/.test(await card(retireId).locator('.problem').textContent()) && /Not chosen yet/.test(await card(retireId).locator('.merge-chosen').textContent()));
  await page.keyboard.press('0');
  await card(targetId).focus();
  await page.keyboard.press('5');
  check('merging into an exception is flagged at once on the card that points there', await card(mergeId).locator('.problem').isVisible() && /Choose a target that stays/.test(await card(mergeId).locator('.problem').textContent()));
  await card(targetId).focus();
  await page.keyboard.press('0');
  check('and the warning goes when the target is free again', await card(mergeId).locator('.problem').isHidden());

  // Taking a suggested "adjust" takes its words too, so it does not come back as "adjust what?".
  const tableId = idOf('Orders table');
  await card(tableId).focus();
  await page.keyboard.press('s');
  await saved();
  check('a suggested "adjust" that is taken brings its reason along as the note', (await disk()).items[tableId].action === 'adjust' && (await disk()).items[tableId].note === 'Give the rows a little more height.' && (await card(tableId).locator('.card-form textarea').first().inputValue()) === 'Give the rows a little more height.', JSON.stringify((await disk()).items[tableId]));

  // Bulk approve and undo.
  const colorGroup = page.locator('#g-token-color');
  // Colors nobody can tell apart.
  // The sample app has two blues one step apart: whichever is used less is the twin of the other.
  const twoBlues = inventory.tokens.color.filter((c) => ['#2563eb', '#2463eb'].includes(c.value));
  const twinTexts = await Promise.all(twoBlues.map((c) => card(c.id).textContent()));
  const twinAt = twinTexts.findIndex((text) => /Hardly distinguishable from color-\d+/.test(text));
  const nearBlue = twoBlues[twinAt] || twoBlues[0];
  const leaderId = twoBlues[1 - Math.max(twinAt, 0)].id;
  check('a color hardly distinguishable from a more used one is shown as its twin', twinAt !== -1 && twinTexts[twinAt].includes(`Hardly distinguishable from ${leaderId}`), twinTexts.map((x) => x.slice(0, 80)).join(' | '));
  const pageGray = inventory.tokens.color.find((c) => c.value === '#fafafa');
  check('a near-identical color the inventory suggests to keep is nobody\'s twin', pageGray.suggestion.action === 'adopt' && !/Hardly distinguishable/.test(await card(pageGray.id).textContent()), (await card(pageGray.id).textContent()).slice(0, 120));
  check('the group offers to merge all such twins at once', /Merge \d+ near-identical colors/.test(await colorGroup.locator('.group-head .bulk-twins').innerText()));
  await card(leaderId).locator('.twins .btn').click();
  check('one click merges the twins into their leader', (await card(nearBlue.id).getAttribute('data-action')) === 'merge' && (await card(nearBlue.id).locator('.merge-chosen').textContent()).includes(leaderId));
  check('the leader itself is left for the user to decide', (await card(leaderId).getAttribute('data-action')) === 'none' && (await card(leaderId).locator('.twins').isHidden()));
  await page.locator('.toast .link').click();
  check('and the merge can be undone', (await card(nearBlue.id).getAttribute('data-action')) === 'none' && (await card(leaderId).locator('.twins').isVisible()));

  const before = await colorGroup.locator('.card:not([data-action=none])').count();
  await colorGroup.locator('.group-head .bulk-suggestions').click();
  const after = await colorGroup.locator('.card:not([data-action=none])').count();
  check('"take all suggestions" fills only the undecided ones', after > before);
  await page.locator('.toast .link').click();
  check('undo puts them back', (await colorGroup.locator('.card:not([data-action=none])').count()) === before);
  await colorGroup.locator('.group-head .bulk-suggestions').click();

  // Filter.
  await page.locator('.filter .chip', { hasText: 'Redesign' }).click();
  check('the filter narrows the list', (await page.locator('.card:visible').count()) === 1);
  await page.locator('.filter .chip', { hasText: 'All' }).click();
  await page.locator('input.search').fill('no-such-thing');
  check('a search that finds nothing says so', (await page.locator('.filter-none').isVisible()) && (await page.locator('.card:visible').count()) === 0);
  await page.locator('.filter-none .btn').click();
  check('and one click shows everything again', (await page.locator('.card:visible').count()) > 50 && (await page.locator('input.search').inputValue()) === '' && (await page.locator('.filter-none').isHidden()));

  // An item without a picture accepts one from the user.
  await card(missing.id).locator('.attach-add button').click({ trial: true });
  check('an uncaptured item shows why and offers to take a picture', /No picture/.test(await card(missing.id).innerText()));
  await card(missing.id).locator('input[type=file]').setInputFiles({ name: 'by-hand.png', mimeType: 'image/png', buffer: await fs.readFile(path.join(root, shot.element)) });
  await card(missing.id).locator('.attach-item').waitFor();
  await card(redesignId).locator('input[type=file]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a picture') });
  check(
    'a file that is not a picture is refused with a message',
    Boolean(await until(async () => /could not be added/.test((await page.locator('.toast').allInnerTexts()).join(' ')), 4000)) && (await card(redesignId).locator('.attach-item').count()) === 1,
  );

  await saved();
  await page.reload();
  await page.waitForSelector('.status[data-status="saved"]');
  check('after a reload the choices are still there', (await card(redesignId).getAttribute('data-action')) === 'redesign' && (await card(redesignId).locator('.card-form textarea').first().inputValue()) === 'A calmer button with more room.');
  check('after a reload the picture and its note are still there', (await card(redesignId).locator('.attach-item input').inputValue()) === 'I like this spacing');
  await forEveryone(page, 'the sorting page with choices, notes and warnings');
  await card(mergeId).locator('.pick-target').click();
  check('the chooser of a merge target: every control and picture has a name', (await unnamed(page)).length === 0, (await unnamed(page)).slice(0, 6).join(' | '));
  await page.keyboard.press('Escape');
  check('and the Escape key closes it', !(await page.locator('dialog.picker').evaluate((d) => d.open)));

  doc = await disk();
  check('a picture chosen as a file is stored for the item without one', doc.captures.length === 1 && doc.captures[0].itemId === missing.id && /^references\/capture-/.test(doc.captures[0].file));
  const capturesOut = run('inventory.mjs', ['captures', '--root', root]);
  const withUserShot = (await readJson(path.join(root, 'inventory.json'))).items.find((i) => i.id === missing.id);
  check('the user\'s picture becomes the item\'s picture', /Added 1 picture/.test(capturesOut) && withUserShot.captureStatus === 'user' && withUserShot.screenshots.element.includes('-user-1'));
  check('taking pictures in twice adds nothing', /No new pictures/.test(run('inventory.mjs', ['captures', '--root', root])));
  const statusOut = run('status.mjs', ['--root', root]);
  check('status shows where things stand', /left out on purpose: Sign in: wrong password \(appears only after a failed sign-in\)/.test(statusOut) && /Stage 1 of 8: discover/.test(statusOut) && /Inventory round 1/.test(statusOut) && /Saving: local server, running/.test(statusOut) && /redesign 1/.test(statusOut), statusOut);

  // Stage 5 bookkeeping, on what has been sorted so far.
  const worklistOut = run('design.mjs', ['draft', '--root', root]);
  const designList = await readJson(path.join(root, 'design', 'worklist.json'));
  const listedIds = [...Object.values(designList.values).flat(), ...designList.parts].flatMap((r) => [r.id, ...r.replaces.map((x) => x.id)])
    .concat([...designList.exceptions.values, ...designList.exceptions.parts, ...designList.retired.values, ...designList.retired.parts, ...designList.notSettled].map((x) => x.id));
  const everyId = [...Object.values(inventory.tokens).flat(), ...inventory.items].map((e) => e.id);
  check('the stage 5 worklist holds every inventory entry exactly once', listedIds.length === everyId.length && new Set(listedIds).size === everyId.length && /What the decisions come to/.test(worklistOut), `${listedIds.length} listed, ${everyId.length} in the inventory`);
  check('a part that stays lists the sorted values its look is made of', designList.parts.length > 0 && designList.parts.every((p) => p.id && Array.isArray(p.replaces)) && designList.parts.some((p) => (p.look || []).some((v) => /^color-\d+$/.test(v.id))));

  section('Editing from two sides');
  const { updateDoc } = await import(pathToFileURL(path.join(scripts, 'lib', 'docs.mjs')).href);
  const others = buttons.filter((id) => ![primaryId, redesignId, mergeId, targetId].includes(id));
  await updateDoc(root, 'decisions', (d) => {
    d.items[others[0]] = { action: 'exception', note: 'set by the agent' };
  });
  check('a change made in the file shows up in the open page', await until(async () => (await card(others[0]).getAttribute('data-action')) === 'exception', 8000));

  // Both sides change different entries at the same moment.
  await card(others[1]).locator('.choice').nth(1).click();
  await updateDoc(root, 'decisions', (d) => {
    d.items[others[2]] = { action: 'adopt' };
  });
  await saved();
  doc = await disk();
  check('changes to different entries are both kept', doc.items[others[1]].action === 'adjust' && doc.items[others[2]].action === 'adopt' && doc.items[others[0]].action === 'exception');

  // Both sides change the same entry.
  await card(primaryId).locator('.choice').nth(1).click();
  await updateDoc(root, 'decisions', (d) => {
    d.items[primaryId] = { action: 'exception' };
  });
  await card(primaryId).locator('.notice-strong').waitFor({ timeout: 8000 });
  await saved();
  doc = await disk();
  check('on a clash the page keeps what the user chose and says so', doc.items[primaryId].action === 'adjust' && /different decision/.test(await card(primaryId).locator('.notice-strong').innerText()));
  await card(primaryId).locator('.notice-strong .link', { hasText: 'Use theirs' }).click();
  await saved();
  check('"use theirs" takes the other side', (await disk()).items[primaryId].action === 'exception');
  await card(primaryId).locator('.choice').first().click();
  await saved();

  // One click must not build a chain: a suggestion whose target has been merged since goes to where that one ends.
  const suggested = inventory.tokens.color.filter((c) => c.suggestion?.action === 'merge' && c.suggestion.mergeInto);
  const follower = suggested[0];
  const middleId = follower.suggestion.mergeInto;
  const endId = inventory.tokens.color.find((c) => !c.suggestion && c.id !== middleId && !suggested.some((x) => x.suggestion.mergeInto === c.id)).id;
  const middleBefore = (await disk()).items[middleId];
  await updateDoc(root, 'decisions', (d) => {
    delete d.items[follower.id];
    d.items[middleId] = { action: 'merge', mergeInto: endId };
  });
  await until(async () => (await card(follower.id).getAttribute('data-action')) === 'none' && (await card(middleId).getAttribute('data-action')) === 'merge', 8000);
  await colorGroup.locator('.group-head .bulk-suggestions').click();
  await saved();
  check(
    'a suggestion whose target has been merged since goes to where that one ends',
    (await disk()).items[follower.id]?.mergeInto === endId && (await card(follower.id).locator('.problem').isHidden()),
    `${follower.id} was suggested into ${middleId}, which merges into ${endId}; it now says ${JSON.stringify((await disk()).items[follower.id])}`,
  );
  // The same click must not close a loop either: the target has meanwhile been merged into the very entry the suggestion is for.
  await updateDoc(root, 'decisions', (d) => {
    delete d.items[follower.id];
    d.items[middleId] = { action: 'merge', mergeInto: follower.id };
  });
  await until(async () => (await card(follower.id).getAttribute('data-action')) === 'none' && (await card(middleId).locator('.merge-chosen').textContent()).includes(follower.id), 8000);
  const offered = await colorGroup.locator('.group-head .bulk-suggestions').isVisible();
  if (offered) await colorGroup.locator('.group-head .bulk-suggestions').click();
  await sleep(500);
  check('and a suggestion that would close a loop is left for the user to decide', (await card(follower.id).getAttribute('data-action')) === 'none' && !(await disk()).items[follower.id]?.action, JSON.stringify((await disk()).items[follower.id]));
  await updateDoc(root, 'decisions', (d) => {
    if (middleBefore) d.items[middleId] = middleBefore;
    else delete d.items[middleId];
    d.items[follower.id] = { action: 'merge', mergeInto: middleId };
  });
  await until(async () => (await card(follower.id).locator('.merge-chosen').textContent()).includes(middleId), 8000);

  // A write that forgets to raise the revision is still noticed.
  const raw = await disk();
  raw.items[others[3]] = { action: 'adopt', note: 'raw write' };
  await fs.writeFile(path.join(root, 'decisions.json'), JSON.stringify(raw, null, 2));
  check('a file change without a new revision number is still picked up', await until(async () => (await card(others[3]).getAttribute('data-action')) === 'adopt', 8000));

  section('Server goes away');
  await stop(server.child);
  await card(others[4]).locator('.choice').nth(4).click();
  check('the page says clearly that it could not save', await until(async () => (await page.locator('.status').getAttribute('data-status')) === 'offline', 8000));
  check('a save that failed by itself is spoken to a screen reader', Boolean(await until(async () => /Not saved: the local server is not answering/.test(await spoken.textContent()), 3000)), await spoken.textContent());
  const pressesBefore = Number(await note.getAttribute('data-count'));
  await saveNow.click();
  check(
    '"Save now" while the server is away says that it did not work, and what to do about it',
    (await noteIs('failed', pressesBefore + 1)) && /^Tried at \d\d:\d\d:\d\d: not saved\.$/.test(await note.innerText()) && /Ask the AI to start the server again, or press Export file/.test(await page.locator('.status .status-text').innerText()) && (await page.locator('.status').getAttribute('data-status')) === 'offline',
    await page.locator('.status').innerText(),
  );
  check('and says both to a screen reader', Boolean(await until(async () => /^Tried at \d\d:\d\d:\d\d: not saved\. Not saved: the local server is not answering\..*press Export file\.$/.test(await spoken.textContent()), 3000)), await spoken.textContent());
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    const low = await lowContrast(page);
    check(`a failed save is readable (${scheme})`, low.length === 0, low.slice(0, 8).join(' | '));
  }
  await page.emulateMedia({ colorScheme: 'light' });
  // The page tries again by itself every few seconds. That must neither wipe the answer away nor say it again.
  const failedNote = await note.innerText();
  const failedSpoken = await spoken.textContent();
  const spokenTimes = await page.evaluate(() => {
    window.uiuSpoken = 0;
    new MutationObserver(() => (window.uiuSpoken += 1)).observe(document.querySelector('.status [role=status]'), { childList: true, characterData: true, subtree: true });
    return window.uiuSpoken;
  });
  await sleep(6500);
  check(
    'the answer stays while the page keeps trying, and a screen reader is not told again on every try',
    (await note.getAttribute('data-kind')) === 'failed' && Number(await note.getAttribute('data-count')) === pressesBefore + 1 && (await note.innerText()) === failedNote && (await spoken.textContent()) === failedSpoken && (await page.evaluate(() => window.uiuSpoken)) === spokenTimes,
    `${await note.getAttribute('data-kind')} ${await note.getAttribute('data-count')} | ${await note.innerText()} | ${await spoken.textContent()} | spoken ${await page.evaluate(() => window.uiuSpoken)} more time(s)`,
  );
  server = await startServer();
  links = await readJson(path.join(root, 'tools', 'server.json'));
  check('after a restart the old page asks for the new link', await until(async () => (await page.locator('.status').getAttribute('data-status')) === 'signedout', 12000));
  await page.goto(links.review);
  await saved();
  check('what was entered while the server was down is saved afterwards', (await disk()).items[others[4]]?.action === 'exception');

  section('Server safety');
  const cookies = await context.cookies(origin);
  const cookie = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  const cookieInfo = cookies[0];
  check('the session cookie is HttpOnly and SameSite=Strict', cookieInfo.httpOnly && cookieInfo.sameSite === 'Strict');
  const get = (url, headers = {}) => fetch(url, { headers, redirect: 'manual' });
  check('no token, no page', (await get(`${origin}/review.html`)).status === 401);
  check('no token, no data', (await get(`${origin}/api/doc/decisions`)).status === 401);
  check('a wrong token is refused', (await get(`${origin}/review.html?t=${'0'.repeat(48)}`)).status === 401);
  const raw421 = await new Promise((resolve) => {
    const socket = net.connect(reviewPort, '127.0.0.1', () => socket.write(`GET /review.html HTTP/1.1\r\nHost: evil.example\r\nCookie: ${cookie}\r\nConnection: close\r\n\r\n`));
    let text = '';
    socket.on('data', (d) => (text += d));
    socket.on('end', () => resolve(text));
  });
  check('a request for another host name is refused', /^HTTP\/1\.1 421/.test(raw421));
  const etag = (await (await get(`${origin}/api/doc/decisions`, { cookie })).json()).etag;
  const put = (headers, body = '{"items":{}}') => fetch(`${origin}/api/doc/decisions`, { method: 'PUT', headers: { cookie, 'content-type': 'application/json', ...headers }, body });
  check('a write from another origin is refused', (await put({ origin: 'http://evil.example', 'if-match': etag })).status === 403);
  check('a write without an origin is refused', (await put({ 'if-match': etag })).status === 403);
  check('a write without If-Match is refused', (await put({ origin })).status === 428);
  check('a write with a stale If-Match is refused', (await put({ origin, 'if-match': '"stale"' })).status === 412);
  check('a write of the wrong shape is refused', (await put({ origin, 'if-match': etag }, '[]')).status === 400);
  for (const probe of ['/screenshots/..%2f..%2fconfig.json', '/screenshots/%2e%2e/config.json', '/references/..%2F..%2F..%2Fserver.mjs', '/config.json', '/tools/server.json']) {
    const res = await get(`${origin}${probe}`, { cookie });
    check(`outside the served folders: ${probe} -> ${res.status}`, [403, 404].includes(res.status));
  }
  const upload = (body, type) => fetch(`${origin}/api/image?item=../../evil`, { method: 'POST', headers: { cookie, origin, 'content-type': type }, body });
  check('a file that is not a picture is refused', (await upload('<script>alert(1)</script>', 'image/png')).status === 415);
  const okUpload = await upload(pasted, 'image/png');
  const uploaded = (await okUpload.json()).file;
  check('the server chooses the file name itself', okUpload.status === 201 && /^references\/evil-\d+\.png$/.test(uploaded));
  await fs.rm(path.join(root, uploaded));

  // Documents and drawings from the workspace are sandboxed wherever they sit and however the name is cased.
  await fs.mkdir(path.join(root, 'proposals', 'probe'), { recursive: true });
  await fs.writeFile(path.join(root, 'proposals', 'probe', 'R1-A.HTML'), '<!doctype html><title>x</title>');
  await fs.writeFile(path.join(root, 'proposals', 'probe', 'drawing.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  await fs.mkdir(path.join(root, 'history', '900-probe'), { recursive: true });
  await fs.writeFile(path.join(root, 'history', '900-probe', 'old.html'), '<!doctype html><title>x</title>');
  for (const probe of ['/proposals/probe/R1-A.HTML', '/proposals/probe/drawing.svg', '/history/900-probe/old.html']) {
    const res = await get(`${origin}${probe}`, { cookie });
    check(`sandboxed: ${probe}`, res.status === 200 && /sandbox/.test(res.headers.get('content-security-policy') || ''));
  }
  await fs.rm(path.join(root, 'proposals', 'probe'), { recursive: true });
  await fs.rm(path.join(root, 'history', '900-probe'), { recursive: true });
  const second = spawnSync(process.execPath, [path.join(scripts, 'serve.mjs'), '--root', root, '--port', String(await freePort())], { encoding: 'utf8', timeout: 15000 });
  check('a second server for the same workspace is not started', second.status === 0 && /already running/.test(second.stdout) && second.stdout.includes(links.review));

  section('Proposals page');
  const mock = (title, bg, radius) =>
    `<!doctype html><meta charset="utf-8"><title>${title}</title><style>body{font:16px system-ui;margin:24px}button{background:${bg};color:#fff;border:0;border-radius:${radius};padding:12px 28px;font:inherit}</style><h1>${title}</h1><button onclick="this.textContent='clicked'">Save order</button><script>document.body.dataset.ran='yes';fetch('/api/doc/decisions').then(r=>document.body.dataset.api=String(r.status)).catch(()=>document.body.dataset.api='blocked')</script>`;
  const writeRound = async (n, names) => {
    const dir = path.join(root, 'proposals', redesignId);
    await fs.mkdir(dir, { recursive: true });
    const options = [];
    for (const [i, id] of ['A', 'B', 'C'].entries()) {
      const file = `proposals/${redesignId}/r${n}-${id.toLowerCase()}.html`;
      await fs.writeFile(path.join(root, file), mock(`${names[i]}`, ['#0f766e', '#1d4ed8', '#111827'][i], ['999px', '6px', '0'][i]));
      options.push({ id, file, summary: names[i], behaviorChange: i === 2, affectedScreens: 5 });
    }
    return { round: n, options };
  };
  const proposals = { version: 1, items: { [redesignId]: { status: 'open', rounds: [await writeRound(1, ['Pill', 'Soft corners', 'Square, opens a menu'])] } } };
  await fs.writeFile(path.join(root, 'proposals.json'), JSON.stringify(proposals, null, 2));
  await fs.writeFile(path.join(root, 'preferences.md'), '# Preferences\n\n- No heavy shadows.\n');
  await page.goto(links.proposals);
  await page.waitForSelector('.status[data-status="saved"]');
  const item = page.locator(`#p-${redesignId}`);
  check('three options are shown beside the current design', (await item.locator('.options > .option').count()) === 4 && (await item.locator('.option-now').count()) === 1);
  const frame = page.frameLocator(`#p-${redesignId} .option[data-option="B"] iframe`);
  check('a mock-up is live inside the page', await until(async () => (await frame.locator('h1').innerText()) === 'Soft corners'));
  await frame.locator('button').click();
  check('a mock-up can be operated', (await frame.locator('button').innerText()) === 'clicked');
  check('a mock-up cannot read the workspace through the server', await until(async () => ['401', '403', 'blocked'].includes(await frame.locator('body').getAttribute('data-api'))));
  check('the request and its picture are shown with the proposals', /A calmer button/.test(await item.locator('.item-request').innerText()) && (await item.locator('.request-refs img').count()) === 1);
  check('behavior changes are labeled', /Changes how it works/.test(await item.locator('.option[data-option="C"]').innerText()));
  check('noted preferences are visible', /No heavy shadows/.test(await page.locator('.intro details').innerHTML()));
  check('no answer is preselected', (await item.locator('.verdicts .is-on').count()) === 0);
  check('progress counts the open items', /0 of 1 answered/.test(await page.locator('.progress-text').innerText()), await page.locator('.progress-text').innerText());
  check('the end of the proposals page names what is unanswered and what to do next', /1 without an answer/.test(await page.locator('#finish').innerText()) && /tell the AI/.test(await page.locator('#finish').innerText()));

  const feedback = () => readJson(path.join(root, 'feedback.json'));
  await item.locator('.verdicts .choice', { hasText: 'Revise this one' }).click();
  check('revising asks which proposal', /Pick a proposal/.test(await item.locator('.problem').innerText()));
  await item.locator('.option[data-option="B"] .btn', { hasText: 'Pick this one' }).click();
  await item.locator('.verdict textarea').fill('B, but with the pill shape from A.');
  await saved();
  let fb = await feedback();
  check('the answer is saved in feedback.json', fb.items[redesignId].verdict === 'revise' && fb.items[redesignId].option === 'B' && fb.items[redesignId].round === 1 && /pill shape from A/.test(fb.items[redesignId].comment));
  await saveNow.click();
  check(
    'on the proposals page "Save now" answers the same way, and names feedback.json',
    (await noteIs('same', 1)) && /^Already saved; nothing new since \d\d:\d\d:\d\d\. File: feedback\.json in the workspace folder \(\.local\/ui-unify\)\.$/.test(await note.innerText()) && Boolean(await until(async () => /feedback\.json/.test(await spoken.textContent()), 3000)),
    await note.innerText(),
  );

  // The agent answers with round 2; round 1 stays reachable.
  proposals.items[redesignId].rounds[0].feedback = fb.items[redesignId];
  proposals.items[redesignId].rounds.push(await writeRound(2, ['B with a pill', 'B, larger', 'B, outlined']));
  await fs.writeFile(path.join(root, 'proposals.json'), JSON.stringify(proposals, null, 2));
  check('the open page notices new proposals', await until(() => page.locator('.intro .notice-strong').isVisible(), 8000));
  await page.reload();
  await page.waitForSelector('.status[data-status="saved"]');
  check('a new round starts with an empty answer', (await item.locator('.verdicts .is-on').count()) === 0 && /Round 2/.test(await item.locator('.item-head').innerText()));
  await item.locator('details.rounds > summary').click();
  check('the earlier round shows what was answered', /Revise this one \(B\)/.test(await item.locator('details.rounds').innerText()));
  await item.locator('details.rounds .option[data-option="B"] .btn', { hasText: 'Go back to this one' }).click();
  await item.locator('.verdicts .choice', { hasText: 'Decide on this' }).click();
  await saved();
  fb = await feedback();
  check('going back to a round 1 proposal is recorded', fb.items[redesignId].verdict === 'approve' && fb.items[redesignId].option === 'B' && fb.items[redesignId].optionRound === 1 && fb.items[redesignId].round === 2);

  // Stage 7: a finished change is shown as two pictures.
  run('capture.mjs', ['pages', '--root', root, '--only', 'orders', '--tag', 'before'], { env });
  const afterOut = run('capture.mjs', ['pages', '--root', root, '--only', 'orders,login', '--tag', 'after', '--same-as', 'before', '--slices'], { env });
  const partNames = (await fs.readdir(path.join(root, 'screenshots', 'pages'))).filter((n) => /^orders-after-part\d\d\.png$/.test(n));
  check('a page that has not changed is reported as the same picture as before', /orders-after\.png {2}\(same as "before"\)/.test(afterOut) && /login-after\.png {2}\(no picture tagged "before" to compare with\)/.test(afterOut), afterOut);
  check('a long page can also be had one window at a time', partNames.length >= 1 && pngSize(await fs.readFile(path.join(root, 'screenshots', 'pages', partNames[0]))).height <= config.capture.viewport.height, `${partNames.length} parts`);
  for (const name of [...partNames, 'login-after.png', ...(await fs.readdir(path.join(root, 'screenshots', 'pages'))).filter((n) => /^login-after-part/.test(n))]) await fs.rm(path.join(root, 'screenshots', 'pages', name), { force: true });
  // Stage 8: the app is scanned once more, on the side, and compared with the scan the inventory rests on.
  const scanBytes = await fs.readFile(path.join(root, 'scan.json'));
  const thumbBefore = (await fs.stat(path.join(root, scan.clusters[0].thumbnail))).mtimeMs;
  run('capture.mjs', ['scan', '--root', root, '--out', 'scan-after.json', '--only', 'dashboard,orders'], { env });
  check('a scan on the side leaves the first scan, its thumbnails and its screen pictures alone', (await fs.readFile(path.join(root, 'scan.json'))).equals(scanBytes) && (await fs.stat(path.join(root, scan.clusters[0].thumbnail))).mtimeMs === thumbBefore && (await fs.stat(path.join(root, 'screenshots', 'scan-after', 'orders.png'))).size > 0);
  const compareOut = run('design.mjs', ['compare', '--root', root]);
  check('the two scans are compared in numbers, and a difference in screens is pointed out', /Before: scan\.json \(8 screens\)\. After: scan-after\.json \(2 screens\)\./.test(compareOut) && /colors +\d+ +\d+/.test(compareOut) && /did not visit the same screens/.test(compareOut), compareOut);
  await fs.rm(path.join(root, 'scan-after.json'));
  await fs.rm(path.join(root, 'screenshots', 'scan-after'), { recursive: true });

  proposals.items['replace-orders'] = {
    status: 'open',
    title: 'Orders: shared buttons',
    rounds: [{ round: 1, options: [{ id: 'A', before: 'screenshots/pages/orders-before.png', after: 'screenshots/pages/orders-after.png', summary: 'Buttons now use the shared part.', behaviorChange: false, affectedScreens: 1 }] }],
  };
  await fs.writeFile(path.join(root, 'proposals.json'), JSON.stringify(proposals, null, 2));
  await page.reload();
  await page.waitForSelector('.status[data-status="saved"]');
  const replaced = page.locator('#p-replace-orders');
  await replaced.scrollIntoViewIfNeeded();
  check('a replaced screen is shown before and after', (await replaced.locator('.compare figure').count()) === 2 && /Orders: shared buttons/.test(await replaced.locator('.item-head').innerText()));
  check('both pictures load', await until(() => replaced.locator('.compare img').evaluateAll((imgs) => imgs.length === 2 && imgs.every((img) => img.complete && img.naturalWidth > 0))));
  const answers = (await replaced.locator('.verdicts .choice').allInnerTexts()).join(' | ');
  check('a before/after check is answered in its own words', /Approve this change/.test(answers) && /Needs fixing/.test(answers) && /Undo this change/.test(answers) && !/None of these/.test(answers), answers);
  check('with one pair there is nothing to pick', (await replaced.locator('.option .btn', { hasText: 'Pick this one' }).count()) === 0);
  check('the list at the side names an item by its title', /Orders: shared buttons/.test(await page.locator('#rail a[href="#p-replace-orders"]').innerText()));
  await replaced.locator('.verdicts .choice', { hasText: 'Approve this change' }).click();
  await saved();
  fb = await feedback();
  // The agent's own look at a page before handing it over.
  const peekOut = run('capture.mjs', ['peek', '--root', root, '--page', 'proposals', '--at', redesignId]);
  check('the agent can look at a page the way the user will, without changing anything', /The proposals page: 2 items, 0 picture\(s\) that did not load, 0 script error\(s\)/.test(peekOut) && pngSize(await fs.readFile(path.join(root, 'screenshots', 'pages', 'peek-proposals.png'))).width > 1000 && JSON.stringify(await feedback()) === JSON.stringify(fb), peekOut);
  const peekMiss = spawnSync(process.execPath, [path.join(scripts, 'capture.mjs'), 'peek', '--root', root, '--at', 'no-such-card'], { encoding: 'utf8' });
  check('and is told when what it wanted to look at is not on the page', peekMiss.status === 1 && /nothing on the page has the ID no-such-card/.test(peekMiss.stdout), peekMiss.stdout + peekMiss.stderr);
  check('approving a single proposal needs no extra pick', fb.items['replace-orders'].verdict === 'approve' && fb.items['replace-orders'].option === 'A');
  await forEveryone(page, 'the proposals page');
  const noRingProposals = await invisibleFocus(page);
  check(`on the proposals page too (${noRingProposals.tried} kinds)`, noRingProposals.tried >= 6 && noRingProposals.missing.length === 0, noRingProposals.missing.join(' | '));

  section('Japanese');
  config.language = 'ja';
  await fs.writeFile(path.join(root, 'config.json'), JSON.stringify(config, null, 2));
  await page.goto(`${origin}/review.html`);
  await page.waitForSelector('.status[data-status="saved"]');
  const japanese = await readJson(path.join(repo, 'skills', 'ui-unify', 'assets', 'locales', 'ja.json'));
  check('the page is shown in Japanese', (await page.locator('h1').innerText()) === japanese['review.title'] && japanese['review.title'] !== 'UI inventory' && (await page.getAttribute('html', 'lang')) === 'ja');
  const directionJa = await page.locator('#direction').innerText();
  const DIRECTION_KEYS = ['direction.change', ...LEADS_TO.map((part) => `direction.lead.${part}`), ...['keep', 'renew'].flatMap((value) => LEADS_TO.map((part) => `direction.${value}.${part}`))];
  check(
    'each direction says in Japanese too what it leads to',
    DIRECTION_KEYS.every((key) => japanese[key] && japanese[key] !== english[key] && directionJa.includes(japanese[key])),
    DIRECTION_KEYS.filter((key) => !directionJa.includes(japanese[key] || key)).join(', '),
  );
  await page.locator('.status .btn', { hasText: japanese.save }).click();
  const sameJa = japanese['save.same.open'].replace('{file}', 'decisions.json');
  check('"Save now" answers in Japanese, naming the file', japanese['save.same.open'] !== english['save.same.open'] && Boolean(await until(async () => (await note.textContent()) === sameJa && (await spoken.textContent()) === sameJa, 5000)), await note.textContent());
  const beforeJa = await disk();
  await card(others[5]).locator('.choice').first().click();
  await saved();
  const afterJa = await disk();
  check('the saved data has the same shape in either language', afterJa.items[others[5]].action === 'adopt' && Object.keys(afterJa).sort().join() === Object.keys(beforeJa).sort().join());
  config.language = 'en';
  await fs.writeFile(path.join(root, 'config.json'), JSON.stringify(config, null, 2));

  section('Without the server: open the file, export, import');
  run('snapshot.mjs', ['--root', root, '--label', 'review']);
  check('a milestone copy is kept under history', (await fs.readdir(path.join(root, 'history'))).some((n) => /^\d{3}-review$/.test(n)));
  run('build-review.mjs', ['--root', root]);
  const serverDoc = await disk();
  const filePage = await context.newPage();
  filePage.on('pageerror', (e) => pageErrors.push(`file: ${e.message}`));
  await filePage.goto(pathToFileURL(path.join(root, 'review.html')).href);
  await filePage.waitForSelector('.status[data-status="file"]');
  check('opened as a file, the page shows the saved choices', (await filePage.locator(`#c-${redesignId}`).getAttribute('data-action')) === 'redesign');
  await filePage.locator(`#c-${primaryId}`).scrollIntoViewIfNeeded();
  check('opened as a file, pictures still load', await until(() => filePage.locator(`#c-${primaryId} .shot img`).evaluate((img) => img.complete && img.naturalWidth > 0)));
  const fileCard = (id) => filePage.locator(`#c-${id}`);
  await fileCard(others[6]).focus();
  await filePage.keyboard.press('2');
  await fileCard(others[6]).locator('.card-form textarea').first().fill('Rounder corners');
  await fileCard(others[6]).locator('.card-form textarea').first().focus();
  await filePage.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 40;
    canvas.height = 30;
    canvas.getContext('2d').fillRect(0, 0, 40, 30);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], 'marked-up.png', { type: 'image/png' }));
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
  });
  await fileCard(others[6]).locator('.attach-item').waitFor();
  await sleep(400);
  await filePage.reload();
  await filePage.waitForSelector('.status[data-status="file"]');
  check('opened as a file, a reload keeps what was entered', (await fileCard(others[6]).getAttribute('data-action')) === 'adjust' && (await fileCard(others[6]).locator('.attach-item').count()) === 1);
  const [download] = await Promise.all([filePage.waitForEvent('download'), filePage.locator('.status .btn', { hasText: 'Export file' }).click()]);
  const exported = path.join(root, 'decisions (1).json');
  await download.saveAs(exported);
  check('the exported file carries the picture inside it', (await fs.readFile(exported, 'utf8')).includes('"dataUrl": "data:image/png;base64,'));
  const fileNote = filePage.locator('.status .status-note');
  check(
    'opened as a file, "Export file" says what was downloaded, when, and whom to hand it to',
    (await fileNote.getAttribute('data-kind')) === 'downloaded' && (await fileNote.getAttribute('data-count')) === '1' && /^Downloaded decisions\.json at \d\d:\d\d:\d\d\. Put it into the workspace folder \(\.local\/ui-unify\), then tell the AI\.$/.test(await fileNote.innerText()) && Boolean(await until(async () => /Downloaded decisions\.json/.test(await filePage.locator('.status [role=status]').textContent()), 3000)),
    await fileNote.innerText(),
  );
  check('opened as a file, there is no "Save now" to press', await filePage.locator('.status .btn', { hasText: 'Save now' }).isHidden());
  await fileCard(others[6]).locator('.card-form textarea').first().fill('Rounder corners, please');
  check('a change made after the export is pointed out in the same place', Boolean(await until(async () => (await fileNote.getAttribute('data-kind')) === 'changed' && /^Changed since the download at \d\d:\d\d:\d\d\. Export again when you finish\.$/.test(await fileNote.innerText()), 3000)), await fileNote.innerText());
  const [again] = await Promise.all([filePage.waitForEvent('download'), filePage.locator('.status .btn', { hasText: 'Export file' }).click()]);
  check('and exporting again answers again', (await fileNote.getAttribute('data-kind')) === 'downloaded' && (await fileNote.getAttribute('data-count')) === '2' && (await again.suggestedFilename()) === 'decisions.json');
  await again.cancel();
  const importOut = run('import.mjs', ['--root', root]);
  doc = await disk();
  const fileRef = doc.items[others[6]].references[0];
  check('import writes the picture to references/ and stores the normal form', /pictures written to references\/: 1/.test(importOut) && fileRef.file && !fileRef.dataUrl && (await fs.stat(path.join(root, fileRef.file))).size > 0);
  const sameAsServer = Object.keys(serverDoc.items).every((id) => JSON.stringify(doc.items[id]) === JSON.stringify(serverDoc.items[id]));
  check('both ways of saving end in the same data', sameAsServer && doc.items[others[6]].action === 'adjust' && doc.direction === serverDoc.direction);
  check('import raises the revision', doc.revision > serverDoc.revision);
  check('the exported file is cleaned up', !(await fs.stat(exported).catch(() => null)));
  await filePage.close();

  // The proposals page the same way.
  run('build-proposals.mjs', ['--root', root]);
  const serverFeedback = await feedback();
  const fileProposals = await context.newPage();
  fileProposals.on('pageerror', (e) => pageErrors.push(`file: ${e.message}`));
  await fileProposals.goto(pathToFileURL(path.join(root, 'proposals.html')).href);
  await fileProposals.waitForSelector('.status[data-status="file"]');
  const fileItem = fileProposals.locator(`#p-${redesignId}`);
  check('opened as a file, the proposals page shows the saved answers', (await fileItem.getAttribute('data-verdict')) === 'approve');
  const fileFrame = fileProposals.frameLocator(`#p-${redesignId} .option[data-option="B"] iframe`);
  check('opened as a file, mock-ups still load', await until(async () => (await fileFrame.locator('h1').innerText()) === 'B, larger'));
  await fileItem.locator('.verdicts .choice', { hasText: 'Revise this one' }).click();
  await fileItem.locator('.option[data-option="C"] .btn', { hasText: 'Pick this one' }).click();
  await fileItem.locator('.verdict textarea').fill('Thinner outline.');
  await fileItem.locator('.verdict input[type=file]').setInputFiles({ name: 'mark.png', mimeType: 'image/png', buffer: await fs.readFile(path.join(root, shot.element)) });
  await fileItem.locator('.attach-item').waitFor();
  const [feedbackDownload] = await Promise.all([fileProposals.waitForEvent('download'), fileProposals.locator('.status .btn', { hasText: 'Export file' }).click()]);
  await feedbackDownload.saveAs(path.join(root, 'feedback (1).json'));
  const feedbackImport = run('import.mjs', ['--root', root]);
  fb = await feedback();
  const fbRef = fb.items[redesignId].references?.[0];
  check('an exported answer is imported with its picture', /Imported feedback/.test(feedbackImport) && fb.items[redesignId].verdict === 'revise' && fb.items[redesignId].option === 'C' && fb.items[redesignId].comment === 'Thinner outline.' && fbRef?.file && !fbRef.dataUrl && (await fs.stat(path.join(root, fbRef.file))).size > 0);
  check('answers to other items are untouched by the import', JSON.stringify(fb.items['replace-orders']) === JSON.stringify(serverFeedback.items['replace-orders']));
  await fileProposals.close();

  section('Filling the template by hand (no Node.js on the user side)');
  const template = await fs.readFile(path.join(repo, 'skills', 'ui-unify', 'assets', 'review.html'), 'utf8');
  const handData = JSON.stringify({ page: 'review', projectId: 'hand', language: 'en', inventory, decisions: doc }).replace(/</g, '\\u003c');
  const handLocale = (await fs.readFile(path.join(repo, 'skills', 'ui-unify', 'assets', 'locales', 'en.json'), 'utf8')).replace(/</g, '\\u003c');
  const byHand = template
    .replace('<script id="uiu-data" type="application/json">null</script>', () => `<script id="uiu-data" type="application/json">${handData}</script>`)
    .replace('<script id="uiu-locale" type="application/json">null</script>', () => `<script id="uiu-locale" type="application/json">${handLocale}</script>`);
  await fs.writeFile(path.join(root, 'review-by-hand.html'), byHand);
  const handPage = await context.newPage();
  await handPage.goto(pathToFileURL(path.join(root, 'review-by-hand.html')).href);
  check('a template filled in by hand works', await until(async () => (await handPage.locator('.card').count()) > 100 && (await handPage.locator('.status').getAttribute('data-status')) === 'file'));
  await handPage.close();
  await fs.rm(path.join(root, 'review-by-hand.html'));

  section('Taking the inventory again');
  const before2 = await disk();
  const css = path.join(app, 'pages', 'dashboard.html');
  const original = await fs.readFile(css, 'utf8');
  check('the fixture has the style this step changes', original.includes('#b45309'));
  await fs.writeFile(css, original.replaceAll('#b45309', '#7c3aed'));
  const exportId = inventory.items.find((i) => i.capture?.selector && i.kind === 'Button' && i.renderedCount === 1 && i.urls.join() === '/' && /Weekly report/i.test(JSON.stringify(scan.clusters.find((c) => c.styleHash === i.styleHash)?.samples || '')))?.id;
  check('the one-off button is in the inventory', Boolean(exportId));
  await updateDoc(root, 'decisions', (d) => {
    d.items[exportId] = { action: 'exception', note: 'one-off' };
  });
  run('capture.mjs', ['scan', '--root', root], { env });
  const draftOut = run('inventory.mjs', ['draft', '--root', root]);
  check('the second draft recognizes what it has seen before', /new 0,/.test(draftOut) && /known \d+/.test(draftOut) && /changed 1\b/.test(draftOut) && /carried 2\b/.test(draftOut), draftOut);
  check('the earlier curation file still applies to the next round', !/Not found/.test(run('inventory.mjs', ['curate', '--root', root])));
  const applyOut = run('inventory.mjs', ['apply', '--root', root]);
  run('capture.mjs', ['shoot', '--root', root], { env });
  const inventory2 = await readJson(path.join(root, 'inventory.json'));
  const after2 = await disk();
  check('IDs stay the same from round to round', inventory2.round === 2 && inventory2.items.find((i) => i.id === primaryId)?.name === 'Primary button' && inventory2.items.find((i) => i.id === redesignId)?.name === 'Primary button (legacy)');
  check('curation carries over (kinds, names, suggestions)', inventory2.items.filter((i) => i.kind === 'Card').length >= 1 && inventory2.items.find((i) => i.id === legacyId).suggestion?.mergeInto === primaryId);
  check('decisions carry over', after2.items[primaryId].action === 'adopt' && after2.items[redesignId].action === 'redesign' && after2.inventoryRound === 2);
  check('a folded look is counted for its part again after a new scan', inventory2.items.find((i) => i.id === primaryId).renderedCount === primary.renderedCount + disabledPrimary.renderedCount, String(inventory2.items.find((i) => i.id === primaryId).renderedCount));
  check('only the item whose look changed goes back to undecided', after2.items[exportId].action === null && after2.needsReview[exportId]?.previous.action === 'exception' && Object.keys(after2.needsReview).length === 1, applyOut);
  const usedNumbers = inventory2.items.map((i) => i.id);
  check('no ID is used twice', new Set(usedNumbers).size === usedNumbers.length);
  check('the previous round is kept under history', (await fs.readdir(path.join(root, 'history'))).some((n) => /^\d{3}-inventory$/.test(n)));
  await page.goto(`${origin}/review.html`);
  await page.waitForSelector('.status[data-status="saved"]');
  check('an item that needs another look is not left folded away', await card(exportId).isVisible());
  await card(exportId).scrollIntoViewIfNeeded();
  // Off-screen cards are not laid out until they scroll into view, so give the text a moment.
  check('the page explains why the item is undecided again', await until(async () => /look changed since you decided \(Exception\)/.test(await card(exportId).locator('.notice').innerText()), 5000));
  await fs.writeFile(css, original);

  section('A server that died');
  server.child.kill('SIGKILL');
  await new Promise((resolve) => server.child.once('exit', resolve));
  check('a killed server leaves its info file behind', Boolean(await fs.stat(path.join(root, 'tools', 'server.json')).catch(() => null)));
  check('status does not call a dead server running', /Saving: local server, not running/.test(run('status.mjs', ['--root', root])));
  server = await startServer();
  check('a new server starts over the stale info file', (await readJson(path.join(root, 'tools', 'server.json'))).pid === server.child.pid);

  section('Housekeeping');
  check('no errors in the browser console', pageErrors.length === 0, pageErrors.join(' | '));
  if (hasGit) {
    check('the project shows no new or changed files', execFileSync('git', ['status', '--porcelain'], { cwd: app, encoding: 'utf8' }).trim() === '');
  }
  const stopOut = run('serve.mjs', ['--stop', '--root', root]);
  await new Promise((resolve) => (server.child.exitCode === null ? server.child.once('exit', resolve) : resolve()));
  check('the server can be stopped from another terminal', /Stopped the server/.test(stopOut) && /not running/.test(run('status.mjs', ['--root', root])));
  check('no info file is left behind', !(await fs.stat(path.join(root, 'tools', 'server.json')).catch(() => null)));
  check('stopping twice is harmless', /No server is running/.test(run('serve.mjs', ['--stop', '--root', root])));
  // A leftover info file must never get an unrelated process signalled: here it names this test itself.
  let signalled = false;
  const onTerm = () => (signalled = true);
  process.on('SIGTERM', onTerm);
  await fs.writeFile(path.join(root, 'tools', 'server.json'), JSON.stringify({ pid: process.pid, port: await freePort(), review: 'x', proposals: 'x' }));
  const staleOut = run('serve.mjs', ['--stop', '--root', root]);
  await sleep(200);
  process.removeListener('SIGTERM', onTerm);
  check('a leftover info file is removed without signalling the process it names', !signalled && /already gone/.test(staleOut) && !(await fs.stat(path.join(root, 'tools', 'server.json')).catch(() => null)));
} catch (err) {
  check('the run finished without an unexpected error', false, err.stack || String(err));
} finally {
  if (browser) await browser.close().catch(() => {});
  for (const child of children) if (child.exitCode === null) child.kill('SIGTERM');
  if (keep) process.stdout.write(`\nKept: ${work}\n`);
  else await fs.rm(work, { recursive: true, force: true }).catch(() => {});
}

const failed = results.filter((r) => !r.ok);
process.stdout.write(`\n${results.length - failed.length} passed, ${failed.length} failed\n`);
process.exit(failed.length ? 1 : 0);
