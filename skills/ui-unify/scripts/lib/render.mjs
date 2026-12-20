// Fill the page templates (assets/review.html, assets/proposals.html) with data and text.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { ASSETS_DIR, emptyDecisions, emptyFeedback, emptyProposals, exists, nowIso, readJson } from './common.mjs';

export const PAGES = { review: 'review.html', proposals: 'proposals.html' };

/** JSON that is safe inside a <script> element. */
export function embedJson(value) {
  // "<" must not appear (it could close the script element), and the two
  // Unicode line separators are written as escapes to keep the file one line.
  return JSON.stringify(value).replace(/[<\u2028\u2029]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/**
 * The page text for a language: English as the base, then the bundled file for
 * the language, then a translation kept in the workspace (locales/<code>.json).
 */
export async function loadLocale(root, language) {
  const base = await readJson(path.join(ASSETS_DIR, 'locales', 'en.json'));
  if (!language || language === 'en') return base;
  const safe = String(language).replace(/[^A-Za-z0-9-]/g, '');
  const bundled = await readJson(path.join(ASSETS_DIR, 'locales', `${safe}.json`), {});
  const local = await readJson(path.join(root, 'locales', `${safe}.json`), {});
  return { ...base, ...bundled, ...local };
}

export async function pageData(root, page) {
  const config = await readJson(path.join(root, 'config.json'), {});
  const state = await readJson(path.join(root, 'state.json'), {});
  const inventory = await readJson(path.join(root, 'inventory.json'), null);
  const decisions = await readJson(path.join(root, 'decisions.json'), emptyDecisions(inventory?.round ?? 0));
  const data = {
    page,
    builtAt: nowIso(),
    projectId: state.projectId || 'project',
    language: config.language || 'en',
    stage: state.stage ?? null,
    inventory,
    decisions,
    hasProposals: await exists(path.join(root, 'proposals.json')),
    // Screens and states that were never put before the scan, each with its reason, so the page can say so.
    leftOut: (Array.isArray(config.notCaptured) ? config.notCaptured : []).map((x) => ({ name: String(x?.name || ''), url: String(x?.url || ''), reason: String(x?.reason || '') })),
  };
  if (page === 'proposals') {
    data.proposals = await readJson(path.join(root, 'proposals.json'), emptyProposals());
    data.feedback = await readJson(path.join(root, 'feedback.json'), emptyFeedback());
    const prefs = path.join(root, 'preferences.md');
    data.preferences = (await exists(prefs)) ? await fs.readFile(prefs, 'utf8') : '';
  }
  return data;
}

function fill(template, marker, id, json) {
  const pattern = new RegExp(`(<!-- UIU:${marker}:BEGIN[^>]*-->)[\\s\\S]*?(<!-- UIU:${marker}:END -->)`);
  if (!pattern.test(template)) throw new Error(`The template has no UIU:${marker} markers.`);
  // A function as the replacement, so "$" in the data is not treated specially.
  return template.replace(pattern, (_, begin, end) => `${begin}\n<script id="${id}" type="application/json">${json}</script>\n${end}`);
}

/** The finished HTML for a page, with the current data embedded. */
export async function renderPage(root, page) {
  const template = await fs.readFile(path.join(ASSETS_DIR, PAGES[page]), 'utf8');
  const data = await pageData(root, page);
  const locale = await loadLocale(root, data.language);
  return fill(fill(template, 'DATA', 'uiu-data', embedJson(data)), 'LOCALE', 'uiu-locale', embedJson(locale));
}

/** Write <root>/<page>.html and copy the shared scripts and styles next to it. */
export async function buildPage(root, page) {
  const html = await renderPage(root, page);
  await fs.writeFile(path.join(root, PAGES[page]), html);
  await fs.cp(path.join(ASSETS_DIR, 'ui'), path.join(root, 'ui'), { recursive: true });
  return path.join(root, PAGES[page]);
}
