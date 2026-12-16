#!/usr/bin/env node
// Look at the running app in a real browser.
//   install  put the browser automation library into <root>/tools (ask the user first)
//   scan     visit every screen in config.json, count the values in use and group look-alike elements
//   shoot    take the pictures for each inventory item and record how it looks
//   pages    take one full-page picture per screen, for before/after comparison
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { similarColors } from './lib/color.mjs';
import { exists, fail, nowIso, parseArgs, readJson, resolveRoot, shortHash, staysInDocument, toPosix, writeJson } from './lib/common.mjs';
import { resetDecisions } from './lib/docs.mjs';
import { installPageLib } from './lib/page-scan.mjs';

const HELP = `Usage: node capture.mjs <install|scan|shoot|pages> [options]

  install                 install the browser automation library into <root>/tools
  scan                    visit the screens in config.json and write scan.json
    --only <ids>          comma-separated screen IDs
    --no-thumbs           skip the small picture of each group
  shoot                   take pictures for the items in the inventory
    --inventory <file>    default: <root>/inventory.json
    --only <ids>          comma-separated item IDs
  pages                   take a full-page picture of screens, saved as screenshots/pages/<screen>-<tag>.png
                          (after the screen's steps; "scope" narrows the scan only, the picture is always the whole page)
    --only <ids>          comma-separated screen IDs (default: all)
    --tag <word>          for example "before" or "after" (default: "now")

Common options:
  --root <dir>            workspace folder (default: .local/ui-unify)
  --headed                show the browser window
`;

const args = parseArgs(process.argv.slice(2));
const command = args._[0];
if (args.help || !command) {
  process.stdout.write(HELP);
  process.exit(args.help ? 0 : 1);
}
const root = resolveRoot(args);
const SHOT = { animations: 'disabled', caret: 'hide' };

const firstLine = (text) => String(text).split('\n')[0].slice(0, 200);
const listArg = (value) => (typeof value === 'string' ? value.split(',').map((s) => s.trim()).filter(Boolean) : null);

// ---- setup -----------------------------------------------------------------

// The capture library, held to the release line the end-to-end run is checked against. A newer
// line can change how pictures and forced states come out, so move it on purpose: change it here,
// then run the end-to-end run.
const CAPTURE_LIBRARY = 'playwright@~1.66.0';

/** Runs a command and passes its output on. Resolves to true when it printed anything to standard output. */
function run(cmd, cmdArgs, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, cmdArgs, { stdio: ['inherit', 'pipe', 'inherit'], ...options });
    let printed = false;
    child.stdout.on('data', (chunk) => {
      if (String(chunk).trim()) printed = true;
      process.stdout.write(chunk);
    });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(printed) : reject(new Error(`${cmd} exited with code ${code}`))));
  });
}

async function install(config) {
  const tools = path.join(root, 'tools');
  await fs.mkdir(tools, { recursive: true });
  const manifest = path.join(tools, 'package.json');
  if (!(await exists(manifest))) {
    await writeJson(manifest, {
      name: 'ui-unify-tools',
      private: true,
      description: 'Tools for taking screenshots. Kept apart from the app and its dependencies.',
    });
  }
  const windows = process.platform === 'win32';
  await run(windows ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund', CAPTURE_LIBRARY], { cwd: tools, shell: windows });
  const version = (await readJson(path.join(tools, 'node_modules', 'playwright', 'package.json'), {})).version || 'unknown version';
  if (config.capture?.channel) {
    process.stdout.write(`Capture tool ready (library ${version}). Using the installed browser "${config.capture.channel}"; nothing was downloaded.\n`);
    return;
  }
  const cli = path.join(tools, 'node_modules', 'playwright', 'cli.js');
  // The download step prints its progress, and nothing when the browser is already in the machine's shared cache.
  let downloaded;
  try {
    downloaded = await run(process.execPath, [cli, 'install', '--only-shell', 'chromium'], { cwd: tools });
  } catch {
    downloaded = await run(process.execPath, [cli, 'install', 'chromium'], { cwd: tools });
  }
  process.stdout.write(`Capture tool ready (library ${version}). ${downloaded ? 'A browser was downloaded just now.' : 'The browser was already on this machine; nothing was downloaded.'}\n`);
}

function loadPlaywright() {
  // The workspace copy first, then whatever the project itself already has.
  for (const dir of [path.join(root, 'tools'), process.cwd()]) {
    const require = createRequire(path.join(dir, 'index.js'));
    for (const name of ['playwright', '@playwright/test']) {
      try {
        return require(name);
      } catch (err) {
        if (err.code !== 'MODULE_NOT_FOUND') throw err;
      }
    }
  }
  return fail(
    'The browser automation library is not installed. After the user agrees, run: node capture.mjs install --root <workspace>',
  );
}

async function loadConfig() {
  const file = path.join(root, 'config.json');
  if (!(await exists(file))) fail(`No config.json in ${root}. Run init.mjs first.`);
  const config = await readJson(file);
  if (!config.app?.baseUrl) fail('config.json: app.baseUrl is missing.');
  config.capture ||= {};
  config.capture.viewport ||= { width: 1280, height: 800 };
  config.screens ||= [];
  return config;
}

function stepValue(step) {
  if (step.env) {
    const value = process.env[step.env];
    if (value === undefined) throw new Error(`environment variable ${step.env} is not set`);
    return value;
  }
  return step.value ?? '';
}

async function runSteps(page, steps = []) {
  for (const step of steps) {
    if (step.goto) await page.goto(step.goto, { waitUntil: 'load' });
    else if (step.fill) await page.locator(step.fill).first().fill(stepValue(step));
    else if (step.select) await page.locator(step.select).first().selectOption(stepValue(step));
    else if (step.click) await page.locator(step.click).first().click();
    else if (step.hover) await page.locator(step.hover).first().hover();
    else if (step.press) await page.keyboard.press(step.press);
    else if (step.waitFor) await page.locator(step.waitFor).first().waitFor({ state: 'visible', timeout: 10000 });
    else if (step.wait) await page.waitForTimeout(Number(step.wait));
    else throw new Error(`unknown step: ${JSON.stringify(step)}`);
  }
}

async function settle(page, config) {
  // Best effort: some apps never go quiet, so a timeout here is not an error.
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
  await page.evaluate(() => (document.fonts ? document.fonts.ready.then(() => true) : true)).catch(() => {});
  await page.waitForTimeout(config.capture.settleMs ?? 150);
  await page.mouse.move(0, 0);
}

const pathnameOf = (url, base) => {
  try {
    return new URL(url, base).pathname.replace(/\/+$/, '') || '/';
  } catch {
    return null;
  }
};

async function openBrowser(config) {
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({ headless: !args.headed, channel: config.capture.channel || undefined });
  const contextOptions = {
    baseURL: config.app.baseUrl,
    viewport: config.capture.viewport,
    deviceScaleFactor: config.capture.deviceScaleFactor ?? 2,
    locale: config.app.locale || undefined,
    timezoneId: config.app.timezone || undefined,
    colorScheme: config.capture.colorScheme || 'light',
  };
  const context = await browser.newContext(contextOptions);
  if (config.auth) {
    const page = await context.newPage();
    try {
      await page.goto(config.auth.loginUrl, { waitUntil: 'load' });
      await runSteps(page, config.auth.steps);
      if (config.auth.successSelector) {
        await page.locator(config.auth.successSelector).first().waitFor({ state: 'visible', timeout: 15000 });
      } else {
        const loginPath = pathnameOf(config.auth.loginUrl, config.app.baseUrl);
        await page
          .waitForURL((url) => pathnameOf(url.href, config.app.baseUrl) !== loginPath, { timeout: 15000 })
          .catch(() => {
            throw new Error('still on the login page after the login steps; check the account and the environment variables');
          });
      }
    } catch (err) {
      await browser.close();
      fail(`Login failed: ${firstLine(err.message)}`);
    }
    await page.close();
  }
  if (config.capture.blockNonGet) {
    // Extra guard for apps where a stray click could change data.
    await context.route('**/*', (route) =>
      ['GET', 'HEAD', 'OPTIONS'].includes(route.request().method()) ? route.continue() : route.abort('blockedbyclient'),
    );
  }
  // Screens marked "signedOut" (the login page itself, public pages) get a browser
  // session that never logged in; a signed-in session is usually redirected away.
  const pages = {};
  const pageFor = async (screen) => {
    const kind = screen.signedOut && config.auth ? 'signedOut' : 'main';
    if (!pages[kind]) {
      const ctx = kind === 'main' ? context : await browser.newContext(contextOptions);
      pages[kind] = await ctx.newPage();
    }
    return pages[kind];
  };
  return { browser, pageFor };
}

/** Open a screen and get it ready. Returns { ok } or { ok: false, reason }. */
async function visit(page, screen, config) {
  let response;
  try {
    // Screens share one page. A change of fragment alone ("#/orders" to "#/settings", or the
    // same address again) does not load the document anew, so whatever the last screen opened
    // would still be there. Leaving the document first makes every screen start clean.
    if (staysInDocument(page.url(), screen.url, config.app.baseUrl)) await page.goto('about:blank');
    response = await page.goto(screen.url, { waitUntil: 'load', timeout: 30000 });
  } catch (err) {
    return { ok: false, reason: `could not open the page: ${firstLine(err.message)}` };
  }
  await settle(page, config);
  const status = response ? response.status() : 0;
  if (status >= 400) return { ok: false, reason: `HTTP ${status}`, httpStatus: status };
  if (config.auth) {
    const loginPath = pathnameOf(config.auth.loginUrl, config.app.baseUrl);
    const here = pathnameOf(page.url(), config.app.baseUrl);
    if (here === loginPath && pathnameOf(screen.url, config.app.baseUrl) !== loginPath) {
      return { ok: false, reason: 'redirected to the login page' };
    }
  }
  try {
    await runSteps(page, screen.steps);
    if (screen.waitFor) await page.locator(screen.waitFor).first().waitFor({ state: 'visible', timeout: 10000 });
    if (screen.steps?.length || screen.waitFor) await settle(page, config);
  } catch (err) {
    return { ok: false, reason: `a step failed: ${firstLine(err.message)}` };
  }
  await page.evaluate(installPageLib);
  const wanted = pathnameOf(screen.url, config.app.baseUrl);
  const landed = pathnameOf(page.url(), config.app.baseUrl);
  return { ok: true, httpStatus: status, redirectedTo: !screen.steps?.length && wanted !== landed ? landed : null };
}

// ---- pictures ----------------------------------------------------------------

async function center(locator) {
  await locator.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }));
}

/** Picture of one element with a little room around it, so shadows and outlines are not cut off. */
async function snap(page, locator, pad = 10) {
  const box = await locator.boundingBox();
  if (!box || box.width < 1 || box.height < 1) throw new Error('the element is not visible');
  const vp = page.viewportSize();
  const fits = box.x >= 0 && box.y >= 0 && box.x + box.width <= vp.width && box.y + box.height <= vp.height;
  if (!fits && (box.height > vp.height * OVERSIZE || box.width > vp.width * OVERSIZE)) return snapStart(page, locator, pad);
  if (!fits) return locator.screenshot({ ...SHOT, scale: 'device', type: 'png' });
  const x = Math.max(0, box.x - pad);
  const y = Math.max(0, box.y - pad);
  const clip = {
    x,
    y,
    width: Math.min(vp.width, box.x + box.width + pad) - x,
    height: Math.min(vp.height, box.y + box.height + pad) - y,
  };
  return page.screenshot({ ...SHOT, scale: 'device', type: 'png', clip });
}

/**
 * A very large element (a table of 300 rows) is pictured from its top-left corner, one
 * viewport in size: enough to judge its look, and a file the review page can still show.
 */
const OVERSIZE = 2; // in viewports
async function snapStart(page, locator, pad) {
  const vp = page.viewportSize();
  // Its start at the start of every scrolling ancestor, then the window back at the top,
  // so that a header that sticks to the top of the window does not cover it.
  const rect = await locator.evaluate((el) => {
    el.scrollIntoView({ block: 'start', inline: 'start', behavior: 'instant' });
    window.scrollTo(0, 0);
    const r = el.getBoundingClientRect();
    return { x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height };
  });
  const x = Math.max(0, rect.x - pad);
  const y = Math.max(0, rect.y - pad);
  const clip = { x, y, width: Math.min(rect.width + pad * 2, vp.width), height: Math.min(rect.height + pad * 2, vp.height) };
  try {
    return await page.screenshot({ ...SHOT, scale: 'device', type: 'png', fullPage: true, clip });
  } finally {
    await center(locator).catch(() => {});
  }
}

/** The visible viewport with a marker around the element, to show where it lives. */
async function snapContext(page, locator) {
  await locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const mark = document.createElement('div');
    mark.setAttribute('data-uiu-mark', '');
    Object.assign(mark.style, {
      position: 'fixed',
      zIndex: '2147483647',
      pointerEvents: 'none',
      left: `${r.left - 6}px`,
      top: `${r.top - 6}px`,
      width: `${r.width + 12}px`,
      height: `${r.height + 12}px`,
      boxSizing: 'border-box',
      border: '3px solid #ff00c8',
      borderRadius: '6px',
      background: 'transparent',
      margin: '0',
    });
    // Inside an open modal the marker has to live in the same top layer to be seen.
    (el.closest('dialog[open]') || document.documentElement).appendChild(mark);
  });
  try {
    return await page.screenshot({ ...SHOT, scale: 'css', type: 'jpeg', quality: 80 });
  } finally {
    await page.evaluate(() => document.querySelectorAll('[data-uiu-mark]').forEach((n) => n.remove())).catch(() => {});
  }
}

const DEFAULT_STATES = {
  button: ['hover', 'focus', 'disabled'],
  link: ['hover', 'focus'],
  tab: ['hover', 'focus'],
  input: ['focus', 'disabled'],
  select: ['focus', 'disabled'],
  textarea: ['focus', 'disabled'],
  checkbox: ['focus', 'disabled'],
  radio: ['focus', 'disabled'],
};

async function withForcedFocus(page, locator, fn) {
  // Scripted focus does not always count as keyboard focus, so the focus ring
  // may stay hidden. Asking the browser to force the state shows it reliably.
  let client = null;
  try {
    await locator.evaluate((el) => el.setAttribute('data-uiu-target', ''));
    await locator.focus({ timeout: 2000 }).catch(() => {});
    // Forcing the state on something the keyboard cannot reach would show a look nobody ever sees.
    if (!(await locator.evaluate((el) => el.matches(':focus')))) return { note: 'cannot take keyboard focus' };
    try {
      client = await page.context().newCDPSession(page);
      await client.send('DOM.enable');
      await client.send('CSS.enable');
      const { root: doc } = await client.send('DOM.getDocument', { depth: 0 });
      const { nodeId } = await client.send('DOM.querySelector', { nodeId: doc.nodeId, selector: '[data-uiu-target]' });
      if (nodeId) await client.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['focus', 'focus-visible'] });
    } catch {
      client = client || null; // Not available in this browser: real focus only.
    }
    return await fn();
  } finally {
    if (client) await client.detach().catch(() => {});
    await locator.evaluate((el) => {
      el.removeAttribute('data-uiu-target');
      if (typeof el.blur === 'function') el.blur();
    }).catch(() => {});
  }
}

async function snapState(page, locator, state) {
  if (state === 'hover') {
    await locator.hover({ timeout: 2500 });
    try {
      return await snap(page, locator);
    } finally {
      await page.mouse.move(0, 0);
    }
  }
  if (state === 'focus') return withForcedFocus(page, locator, () => snap(page, locator));
  if (state === 'disabled') {
    const changed = await locator.evaluate((el) => {
      if (!('disabled' in el)) return 'cannot';
      if (el.disabled) return 'already';
      el.disabled = true;
      return 'yes';
    });
    if (changed === 'cannot') return { note: 'not applicable' }; // a link or a plain element has no disabled state
    if (changed !== 'yes') return null;
    try {
      return await snap(page, locator);
    } finally {
      await locator.evaluate((el) => {
        el.disabled = false;
      });
    }
  }
  throw new Error(`unknown state: ${state}`);
}

// ---- scan ----------------------------------------------------------------------

function mergeCount(target, source) {
  for (const [key, n] of Object.entries(source || {})) target[key] = (target[key] || 0) + n;
}

const median = (values) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

const topEntries = (counts, limit) =>
  Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit));

function flatStyle(style, prefix = '') {
  const out = {};
  for (const [key, value] of Object.entries(style)) {
    if (value && typeof value === 'object') Object.assign(out, flatStyle(value, `${prefix}${key}.`));
    else out[`${prefix}${key}`] = value;
  }
  return out;
}

async function scan(config) {
  const only = listArg(args.only);
  const screens = config.screens.filter((s) => !only || only.includes(s.id));
  if (!screens.length) fail('config.json lists no screens to visit. Add them under "screens".');
  const { browser, pageFor } = await openBrowser(config);
  const shotsDir = path.join(root, 'screenshots');
  await fs.mkdir(path.join(shotsDir, 'screens'), { recursive: true });
  await fs.mkdir(path.join(shotsDir, 'scan'), { recursive: true });

  const tokenGroups = { color: new Map(), fontSize: new Map(), fontFamily: new Map(), spacing: new Map(), radius: new Map(), shadow: new Map() };
  const clusters = new Map();
  const screenResults = [];

  for (const screen of screens) {
    const record = { id: screen.id, name: screen.name || screen.id, url: screen.url };
    const page = await pageFor(screen);
    const visited = await visit(page, screen, config);
    if (!visited.ok) {
      screenResults.push({ ...record, status: 'missed', reason: visited.reason });
      process.stdout.write(`  missed  ${screen.id}: ${visited.reason}\n`);
      continue;
    }
    const shot = path.join('screenshots', 'screens', `${screen.id}.png`);
    await fs.writeFile(path.join(root, shot), await page.screenshot({ ...SHOT, scale: 'css', fullPage: true, type: 'png' }));
    const result = await page.evaluate((scope) => window.__uiu.scan(scope), screen.scope || null);
    if (result.error) {
      screenResults.push({ ...record, status: 'missed', reason: result.error });
      process.stdout.write(`  missed  ${screen.id}: ${result.error}\n`);
      continue;
    }
    screenResults.push({
      ...record,
      status: 'ok',
      title: await page.title(),
      screenshot: toPosix(shot),
      elementCount: result.elementCount,
      ...(visited.redirectedTo ? { redirectedTo: visited.redirectedTo } : {}),
    });

    for (const [group, values] of Object.entries(result.tokens)) {
      for (const [value, found] of Object.entries(values)) {
        let slot = tokenGroups[group].get(value);
        if (!slot) {
          slot = { value, renderedCount: 0, roles: {}, weights: {}, screens: [], sample: { screen: screen.id, ...found.sample } };
          tokenGroups[group].set(value, slot);
        }
        slot.renderedCount += found.count;
        mergeCount(slot.roles, found.roles);
        mergeCount(slot.weights, found.weights);
        slot.screens.push(screen.id);
      }
    }

    for (const found of result.clusters) {
      const styleHash = shortHash(found.style);
      const key = `${found.kind}${found.state === 'default' ? '' : `-${found.state}`}-${styleHash.slice(0, 8)}`;
      let cluster = clusters.get(key);
      const isNew = !cluster;
      if (isNew) {
        cluster = {
          key,
          kindGuess: found.kind,
          state: found.state,
          styleHash,
          renderedCount: 0,
          perScreen: {},
          tags: {},
          classes: {},
          widths: [],
          heights: [],
          style: found.style,
          samples: [],
          thumbnail: null,
        };
        clusters.set(key, cluster);
      }
      cluster.renderedCount += found.count;
      cluster.perScreen[screen.id] = (cluster.perScreen[screen.id] || 0) + found.count;
      mergeCount(cluster.tags, found.tags);
      mergeCount(cluster.classes, found.classes);
      cluster.widths.push(...found.widths);
      cluster.heights.push(...found.heights);
      // The first sample is the one that gets photographed. One that can be disabled is
      // preferred, so a later screen may take the lead from a link seen on an earlier one.
      const promote = !isNew && Boolean(found.samples[0]?.canDisable) && !cluster.samples[0]?.canDisable;
      if (promote) cluster.samples.unshift({ screen: screen.id, ...found.samples[0] });
      for (const sample of promote ? found.samples.slice(1) : found.samples) {
        if (cluster.samples.length < 4) cluster.samples.push({ screen: screen.id, ...sample });
      }
      cluster.samples.length = Math.min(cluster.samples.length, 4);
      if ((isNew || promote) && !args['no-thumbs']) {
        const locator = page.locator(found.samples[0].selector).first();
        try {
          await center(locator);
          const file = path.join('screenshots', 'scan', `${key}.png`);
          await fs.writeFile(path.join(root, file), await snap(page, locator));
          cluster.thumbnail = toPosix(file);
        } catch {
          if (isNew) cluster.thumbnail = null;
        }
      }
    }
    process.stdout.write(
      `  ok      ${screen.id}: ${result.elementCount} elements` +
        (visited.redirectedTo ? `  (warning: landed on ${visited.redirectedTo}, not ${screen.url}; is this the screen you meant?)` : '') +
        '\n',
    );
  }
  await browser.close();

  const sorted = (map) => [...map.values()].sort((a, b) => b.renderedCount - a.renderedCount);
  const colors = sorted(tokenGroups.color);
  const near = similarColors(colors);
  const strip = ({ weights, ...rest }) => rest;
  const tokens = {
    color: colors.map((c) => ({ ...strip(c), similarTo: near.get(c.value) || [] })),
    type: [
      ...sorted(tokenGroups.fontSize).map((t) => ({ property: 'font-size', ...t })),
      ...sorted(tokenGroups.fontFamily).map((t) => ({ property: 'font-family', ...strip(t) })),
    ],
    spacing: sorted(tokenGroups.spacing).map(strip),
    radius: sorted(tokenGroups.radius).map(strip),
    shadow: sorted(tokenGroups.shadow).map(strip),
  };

  const clusterList = [...clusters.values()]
    .map(({ widths, heights, tags, classes, ...rest }) => ({
      ...rest,
      tags,
      classes: topEntries(classes, 6),
      size: { width: median(widths), height: median(heights) },
    }))
    .sort((a, b) => a.kindGuess.localeCompare(b.kindGuess) || b.renderedCount - a.renderedCount);

  // Groups of the same kind that differ in only a few properties are likely near-duplicates.
  const flats = new Map(clusterList.map((c) => [c.key, flatStyle(c.style)]));
  for (const a of clusterList) {
    a.near = [];
    for (const b of clusterList) {
      if (a === b || a.kindGuess !== b.kindGuess || a.state !== b.state) continue;
      const fa = flats.get(a.key);
      const fb = flats.get(b.key);
      const differs = [...new Set([...Object.keys(fa), ...Object.keys(fb)])].filter((k) => fa[k] !== fb[k]);
      if (differs.length > 0 && differs.length <= 3) a.near.push({ key: b.key, differs });
    }
  }

  const missed = screenResults.filter((s) => s.status === 'missed').map((s) => ({ id: s.id, url: s.url, reason: s.reason }));
  const output = {
    version: 1,
    generatedAt: nowIso(),
    viewport: config.capture.viewport,
    coverage: { screensTotal: screenResults.length, screensCaptured: screenResults.length - missed.length, missed },
    screens: screenResults,
    tokens,
    clusters: clusterList,
    notes: [
      'renderedCount counts elements seen on the visited screens, not places in the code.',
      'Content inside frames from other documents and inside closed shadow roots is not scanned.',
      'Values used only on hover or focus, in pseudo-elements (::before, ::backdrop, ...) or in SVG shapes are not counted. Find them in the code when the old values are mapped to the new ones.',
    ],
  };
  await writeJson(path.join(root, 'scan.json'), output);
  process.stdout.write(
    `\nScreens: ${output.coverage.screensCaptured}/${output.coverage.screensTotal} captured` +
      `\nValues: ${tokens.color.length} colors, ${tokenGroups.fontSize.size} font sizes, ${tokens.spacing.length} spacings, ` +
      `${tokens.radius.length} radii, ${tokens.shadow.length} shadows` +
      `\nGroups of look-alike elements: ${clusterList.length}\nWrote ${path.join(root, 'scan.json')}\n`,
  );
}

// ---- shoot ---------------------------------------------------------------------

async function shoot(config) {
  const inventoryFile = typeof args.inventory === 'string' ? path.resolve(args.inventory) : path.join(root, 'inventory.json');
  if (!(await exists(inventoryFile))) fail(`No inventory at ${inventoryFile}.`);
  const inventory = await readJson(inventoryFile);
  const only = listArg(args.only);
  const items = (inventory.items || []).filter((item) => item.capture && (!only || only.includes(item.id)));
  if (!items.length) fail('No inventory items have a "capture" target.');
  const screensById = new Map(config.screens.map((s) => [s.id, s]));
  const shotsDir = path.join(root, 'screenshots');
  await fs.mkdir(shotsDir, { recursive: true });

  // One page load per screen (and per extra set of steps), in a stable order.
  const groups = new Map();
  for (const item of items) {
    const key = `${item.capture.screen}|${JSON.stringify(item.capture.steps || [])}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }

  const { browser, pageFor } = await openBrowser(config);
  const changed = [];
  let ok = 0;
  let missed = 0;

  const miss = (item, reason) => {
    item.captureStatus = 'missed';
    item.captureNote = reason;
    item.screenshots = null;
    missed++;
    process.stdout.write(`  missed  ${item.id}: ${reason}\n`);
  };

  for (const group of groups.values()) {
    const first = group[0];
    const screen = screensById.get(first.capture.screen);
    if (!screen) {
      for (const item of group) miss(item, `screen "${item.capture.screen}" is not in config.json`);
      continue;
    }
    const page = await pageFor(screen);
    const visited = await visit(page, { ...screen, steps: [...(screen.steps || []), ...(first.capture.steps || [])] }, config);
    if (!visited.ok) {
      for (const item of group) miss(item, `the screen could not be captured: ${visited.reason}`);
      continue;
    }
    for (const item of group) {
      const base = path.join('screenshots', item.id);
      try {
        if (!item.capture.selector) {
          // A whole screen as one item.
          await fs.writeFile(path.join(root, `${base}.png`), await page.screenshot({ ...SHOT, scale: 'css', fullPage: true, type: 'png' }));
          item.screenshots = { element: toPosix(`${base}.png`), context: null, states: {} };
          item.captureStatus = 'ok';
          delete item.captureNote;
          ok++;
          continue;
        }
        const locator = page.locator(item.capture.selector).nth(item.capture.nth || 0);
        if ((await page.locator(item.capture.selector).count()) <= (item.capture.nth || 0)) {
          miss(item, `nothing matches the selector on screen "${screen.id}"`);
          continue;
        }
        await center(locator);
        await page.mouse.move(0, 0);
        const info = await locator.evaluate((el) => window.__uiu.describe(el));
        const normal = await snap(page, locator);
        await fs.writeFile(path.join(root, `${base}.png`), normal);
        await fs.writeFile(path.join(root, `${base}-context.jpg`), await snapContext(page, locator));

        const states = {};
        const stateNotes = {};
        const wanted = item.capture.states || (info.disabled ? [] : DEFAULT_STATES[info.kind] || []);
        for (const state of wanted) {
          try {
            const buffer = await snapState(page, locator, state);
            if (!buffer) continue; // nothing to show: the element is in that state already
            if (!Buffer.isBuffer(buffer)) {
              states[state] = null;
              stateNotes[state] = buffer.note;
              continue;
            }
            if (buffer.equals(normal)) {
              states[state] = null;
              stateNotes[state] = 'no visible change';
            } else {
              const file = `${base}-${state}.png`;
              await fs.writeFile(path.join(root, file), buffer);
              states[state] = toPosix(file);
            }
          } catch (err) {
            states[state] = null;
            stateNotes[state] = `not captured: ${firstLine(err.message)}`;
          }
        }
        const styleHash = shortHash(info.style);
        if (item.prevStyleHash && item.prevStyleHash !== styleHash) changed.push(item.id);
        delete item.prevStyleHash;
        item.styleHash = styleHash;
        item.screenshots = { element: toPosix(`${base}.png`), context: toPosix(`${base}-context.jpg`), states };
        if (Object.keys(stateNotes).length) item.stateNotes = stateNotes;
        else delete item.stateNotes;
        item.captureStatus = 'ok';
        delete item.captureNote;
        ok++;
      } catch (err) {
        miss(item, firstLine(err.message));
      }
    }
  }
  await browser.close();
  // The review page uses this to show every picture at its real size.
  inventory.capture = { viewport: config.capture.viewport, deviceScaleFactor: config.capture.deviceScaleFactor ?? 2 };
  await writeJson(inventoryFile, inventory);
  const reset = await resetDecisions(root, changed, 'look-changed');
  process.stdout.write(
    `\nCaptured ${ok}, missed ${missed}.` +
      (reset.length ? `\nBack to undecided because the look changed: ${reset.join(', ')}` : '') +
      `\nUpdated ${inventoryFile}\n`,
  );
}

// ---- pages ---------------------------------------------------------------------

async function pages(config) {
  const only = listArg(args.only);
  const tag = typeof args.tag === 'string' ? args.tag.toLowerCase().replace(/[^a-z0-9-]/g, '') || 'now' : 'now';
  const screens = config.screens.filter((s) => !only || only.includes(s.id));
  if (!screens.length) fail('No screens match.');
  const dir = path.join(root, 'screenshots', 'pages');
  await fs.mkdir(dir, { recursive: true });
  const { browser, pageFor } = await openBrowser(config);
  for (const screen of screens) {
    const page = await pageFor(screen);
    const visited = await visit(page, screen, config);
    if (!visited.ok) {
      process.stdout.write(`  missed  ${screen.id}: ${visited.reason}\n`);
      continue;
    }
    const file = path.join('screenshots', 'pages', `${screen.id}-${tag}.png`);
    await fs.writeFile(path.join(root, file), await page.screenshot({ ...SHOT, scale: 'css', fullPage: true, type: 'png' }));
    process.stdout.write(`  ok      ${toPosix(file)}\n`);
  }
  await browser.close();
}

// ---- main ------------------------------------------------------------------------

const config = await loadConfig();
try {
  if (command === 'install') await install(config);
  else if (command === 'scan') await scan(config);
  else if (command === 'shoot') await shoot(config);
  else if (command === 'pages') await pages(config);
  else fail(`Unknown command "${command}".\n\n${HELP}`);
} catch (err) {
  fail(firstLine(err.message));
}
