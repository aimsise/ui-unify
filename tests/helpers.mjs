// Shared by the browser runs that came after tests/e2e.mjs: checks, child processes, a throwaway project.
import { execFileSync, spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const scripts = path.join(repo, 'skills', 'ui-unify', 'scripts');
const results = [];
const children = [];

export function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  process.stdout.write(`${ok ? '  ok  ' : '  FAIL'}  ${name}${!ok && detail ? `\n        ${detail}` : ''}\n`);
}
export const section = (title) => process.stdout.write(`\n${title}\n`);
export const readJson = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
export const writeJson = (file, value) => fs.writeFile(file, JSON.stringify(value, null, 2));
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export async function until(fn, timeout = 10000, step = 150) {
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
export function freePort() {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}
/** Runs one of the skill's scripts and returns what it printed. */
export function run(script, args, options = {}) {
  return execFileSync(process.execPath, [path.join(scripts, script), ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, ...options });
}
/** Starts a long-lived process and resolves once its output matches `ready`. */
export function start(command, args, options, ready) {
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
// ---- checks that a page can be used by everyone ----------------------------------
/** Controls and pictures that a screen reader would announce without a name. */
export async function unnamed(page) {
  const snapshot = await page.locator('body').ariaSnapshot();
  return snapshot
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^- (button|link|textbox|searchbox|combobox|checkbox|radio|img|tab|switch)( \[[^\]]*\])*:?$/.test(line));
}
/** Text whose contrast against what is behind it is below WCAG AA (4.5, or 3 for large text). */
export function lowContrast(page) {
  return page.evaluate(() => {
    const parse = (text) => {
      const m = /rgba?\(([^)]+)\)/.exec(text);
      if (!m) return null;
      const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      return { r, g, b, a };
    };
    const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
    const lum = ({ r, g, b }) => {
      const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const canvas = parse(getComputedStyle(document.documentElement).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 };
    const behind = (el) => {
      const layers = [];
      for (let e = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c && c.a > 0) {
          layers.push(c);
          if (c.a === 1) break;
        }
      }
      let base = canvas.a === 1 ? canvas : { r: 255, g: 255, b: 255, a: 1 };
      for (const layer of layers.reverse()) base = over(layer, base);
      return base;
    };
    const bad = new Set();
    const seen = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode()); ) {
      const el = node.parentElement;
      if (!node.nodeValue.trim() || seen.has(el)) continue;
      seen.add(el);
      if (el.closest('[hidden], dialog:not([open]), :disabled, [aria-disabled="true"], script, style, .token-visual')) continue;
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      if (style.visibility === 'hidden' || style.display === 'none' || !box.width || !box.height) continue;
      const fg = parse(style.color);
      if (!fg) continue;
      let opacity = 1;
      for (let e = el; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
      const bg = behind(el);
      const ink = over({ ...fg, a: fg.a * opacity }, bg);
      const ratio = (Math.max(lum(ink), lum(bg)) + 0.05) / (Math.min(lum(ink), lum(bg)) + 0.05);
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5) - 0.01) bad.add(`${el.tagName.toLowerCase()}.${String(el.className).split(' ').join('.')} ${ratio.toFixed(2)} "${node.nodeValue.trim().slice(0, 20)}"`);
    }
    return [...bad];
  });
}
/** What sticks out sideways in the window as it is now: controls, cards, or the page itself. */
export function cutOff(page) {
  return page.evaluate(() => {
    const wide = [...document.querySelectorAll('button, a, input, select, textarea, .card, .item')].filter((el) => {
      const box = el.getBoundingClientRect();
      return box.width > 0 && !el.closest('[hidden], dialog:not([open])') && (box.right > window.innerWidth + 1 || box.left < -1);
    });
    return { scroll: document.documentElement.scrollWidth, width: window.innerWidth, wide: wide.slice(0, 5).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ').join('.')}`) };
  });
}
/**
 * Controls that show nothing when the keyboard puts the focus on them. One control of every
 * kind on the page is tried (the same tag and classes count as one kind), wherever it sits.
 */
export async function invisibleFocus(page) {
  // After a key press the browser treats the focus as keyboard focus, so a focused control shows its ring.
  await page.keyboard.press('Tab');
  return page.evaluate(() => {
    const tried = new Set();
    const missing = [];
    for (const el of document.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]')) {
      if (el.tabIndex < 0 || el.disabled || el.closest('[hidden], dialog:not([open])')) continue;
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const kind = `${el.tagName.toLowerCase()}.${String(el.className).split(' ').join('.')}`;
      if (tried.has(kind)) continue;
      tried.add(kind);
      el.focus({ preventScroll: true });
      if (document.activeElement !== el) continue;
      const style = getComputedStyle(el);
      const ring = (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none';
      if (!ring) missing.push(kind);
    }
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    return { tried: tried.size, missing };
  });
}

/** A folder for one run, removed again by finish(). */
export async function tempProject(prefix) {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  return work;
}
/** Puts the capture tool into a workspace: an existing copy when UIU_E2E_TOOLS names one, a fresh install otherwise. */
export async function installTools(root) {
  if (process.env.UIU_E2E_TOOLS) {
    await fs.mkdir(path.join(root, 'tools'), { recursive: true });
    await fs.symlink(path.join(path.resolve(process.env.UIU_E2E_TOOLS), 'node_modules'), path.join(root, 'tools', 'node_modules'), 'dir');
  } else {
    run('capture.mjs', ['install', '--root', root, ...(process.env.UIU_E2E_WITH_DEPS ? ['--with-deps'] : [])], { stdio: 'inherit' });
  }
}
/** Stops what was started, removes the folders, prints the tally and ends the process. */
export async function finish(folders = []) {
  for (const child of children) if (child.exitCode === null) child.kill('SIGTERM');
  if (!process.argv.includes('--keep')) for (const folder of folders) await fs.rm(folder, { recursive: true, force: true }).catch(() => {});
  else process.stdout.write(`\nKept: ${folders.join(', ')}\n`);
  const failed = results.filter((r) => !r.ok);
  process.stdout.write(`\n${results.length - failed.length} passed, ${failed.length} failed\n`);
  process.exit(failed.length ? 1 : 0);
}
