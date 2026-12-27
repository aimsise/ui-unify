// Shared helpers for the ui-unify scripts. Node.js built-ins only.
import { createHash, randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const ASSETS_DIR = path.join(SKILL_DIR, 'assets');
export const DEFAULT_ROOT = path.join('.local', 'ui-unify');

/**
 * The format of the workspace files, written into each as "version". It goes up only when a
 * change would make an older copy of these scripts read a file wrongly; new optional fields
 * do not raise it.
 */
export const FORMAT_VERSION = 1;
const VERSIONED = ['state.json', 'config.json', 'inventory.json', 'decisions.json', 'feedback.json', 'proposals.json'];

export const STAGES = ['discover', 'inventory', 'triage', 'proposals', 'design', 'build', 'replace', 'guard'];
export const ACTIONS = ['adopt', 'adjust', 'redesign', 'merge', 'exception'];
export const VERDICTS = ['approve', 'revise', 'reject_all', 'later', 'revert'];
export const TOKEN_GROUPS = ['color', 'type', 'spacing', 'radius', 'shadow'];

/**
 * Parse `--flag value`, `--flag=value` and bare `--flag` arguments.
 * Returns { _: [positionals], flag: value | true }.
 */
export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      out._.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      out[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      out[key] = next;
      i++;
    } else {
      out[key] = true;
    }
  }
  return out;
}

/** The workspace folder: `--root`, or `.local/ui-unify` under the current directory. */
export function resolveRoot(args) {
  return path.resolve(typeof args.root === 'string' ? args.root : DEFAULT_ROOT);
}

/**
 * Stops when the workspace was written in a newer format than these scripts know: reading it
 * anyway could drop or misread what the user decided.
 */
export async function checkFormat(root) {
  for (const name of VERSIONED) {
    let doc = null;
    try {
      doc = JSON.parse(await fs.readFile(path.join(root, name), 'utf8'));
    } catch {
      continue; // missing or broken files are reported by whoever needs them
    }
    if (doc && Number.isInteger(doc.version) && doc.version > FORMAT_VERSION) {
      fail(
        `${name} is in format ${doc.version}, and this copy of the skill reads formats up to ${FORMAT_VERSION}. ` +
          'The workspace was written by a newer copy of the skill: continue with that copy, or update this one. Nothing was changed.',
      );
    }
  }
}

export async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

/** An error whose message is the whole story for whoever runs a script: it is printed without a stack trace. */
function plain(message, code) {
  return Object.assign(new Error(message), { plain: true, ...(code ? { code } : {}) });
}
// A file that is missing or cannot be read as JSON is something to fix by hand, not a fault in the script.
process.on('uncaughtException', (err) => {
  if (err && err.plain) fail(err.message);
  process.stderr.write(`${err && err.stack ? err.stack : err}\n`);
  process.exit(1);
});

export async function readJson(file, fallback = undefined) {
  let text;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT' && fallback !== undefined) return fallback;
    if (err.code === 'ENOENT') throw plain(`There is no file ${file}. A path given on the command line is taken from the folder the command runs in.`, 'ENOENT');
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw plain(`${file} is not valid JSON (${err.message}). Correct it by hand, or take the last good copy from the workspace's history/ folder. Nothing was changed.`);
  }
}

/** Write through a temporary file so a reader never sees a half-written document. */
export async function writeFileAtomic(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmp, data);
  // On Windows the swap is refused for a moment while another process has the file open
  // (the local server reading it, a virus scanner). It goes through a little later.
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(tmp, file);
      return;
    } catch (err) {
      if (attempt >= 8 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) {
        await fs.rm(tmp, { force: true }).catch(() => {});
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
    }
  }
}

export async function writeJson(file, value) {
  await writeFileAtomic(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

/** JSON with sorted keys, so equal values always hash the same. */
export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export function shortHash(value, length = 12) {
  return sha256(typeof value === 'string' ? value : stableStringify(value)).slice(0, length);
}

/** True when `target` is `root` itself or inside it. Both are resolved first. */
export function isInside(root, target) {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Paths stored in JSON always use forward slashes, whatever the OS. */
export function toPosix(p) {
  return p.split(path.sep).join('/');
}

/** True when going from `current` to `target` would only change the fragment, so the browser keeps the document. */
export function staysInDocument(current, target, base) {
  try {
    const from = new URL(current);
    const to = new URL(target, base);
    if (!/^https?:$/.test(from.protocol)) return false;
    return from.origin === to.origin && from.pathname === to.pathname && from.search === to.search && Boolean(from.hash || to.hash);
  } catch {
    return false;
  }
}

/**
 * Where an address points inside the app: its path, plus the route after "#" in an app that
 * keeps its routes there ("/#/orders"). An ordinary anchor ("/help#billing") does not count,
 * and neither does anything after "?".
 */
export function placeOf(url, base) {
  try {
    const parsed = new URL(url, base);
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    if (!/^#!?\//.test(parsed.hash)) return pathname;
    const route = parsed.hash.replace(/^#!?/, '').split('?')[0].replace(/\/+$/, '') || '/';
    return `${pathname === '/' ? '' : pathname}#${route}`;
  } catch {
    return null;
  }
}

export function nowIso() {
  return new Date().toISOString();
}

/** Lowercase, hyphenated, safe as a file name and as part of an ID. */
export function slug(text, fallback = 'item') {
  const s = String(text ?? '')
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .toLowerCase();
  return s || fallback;
}

export function fail(message, code = 1) {
  process.stderr.write(`ui-unify: ${message}\n`);
  process.exit(code);
}

export function emptyDecisions(inventoryRound = 0) {
  return {
    version: FORMAT_VERSION,
    revision: 0,
    inventoryRound,
    direction: null,
    items: {},
    captures: [],
    additions: [],
    inventoryNotes: [],
  };
}

export function emptyFeedback() {
  return { version: FORMAT_VERSION, revision: 0, items: {} };
}

export function emptyProposals() {
  return { version: FORMAT_VERSION, items: {} };
}

/** Every inventory entry (tokens first, then items) as { id, group, entry }. */
export function allEntries(inventory) {
  const out = [];
  for (const group of TOKEN_GROUPS) {
    for (const entry of inventory?.tokens?.[group] ?? []) out.push({ id: entry.id, group, token: true, entry });
  }
  for (const entry of inventory?.items ?? []) out.push({ id: entry.id, group: entry.kind, token: false, entry });
  return out;
}
