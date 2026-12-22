// Shared by the trial scripts: where things are, and a fingerprint of the skill as an agent receives it.
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const here = path.dirname(fileURLToPath(import.meta.url));
export const repo = path.resolve(here, '..', '..');
export const skillDir = path.join(repo, 'skills', 'ui-unify');
export const recordsDir = path.join(here, 'records');
export const readJson = async (file, fallback) => {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (err) {
    if (fallback !== undefined) return fallback;
    throw err;
  }
};
export const writeJson = (file, value) => fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`);
export const trials = () => readJson(path.join(here, 'trials.json'));

async function filesUnder(dir, base = dir) {
  const out = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await filesUnder(full, base)));
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out.sort();
}

/**
 * Fingerprints of a copy of the skill.
 *   text   what an agent reads: SKILL.md and references/. Only a trial tests it.
 *   pages  what the user sees: assets/. Only a person sorting tests how it feels.
 *   all    everything, scripts included.
 * Line endings are ignored, so a checkout on any system gives the same result.
 */
export async function fingerprints(dir = skillDir) {
  const sums = { text: createHash('sha256'), pages: createHash('sha256'), all: createHash('sha256') };
  for (const file of await filesUnder(dir)) {
    const bytes = Buffer.from((await fs.readFile(path.join(dir, file), 'latin1')).replace(/\r\n/g, '\n'), 'latin1');
    const into = ['all'];
    if (file === 'SKILL.md' || file.startsWith('references/')) into.push('text');
    if (file.startsWith('assets/')) into.push('pages');
    for (const key of into) sums[key].update(`${file}\n${bytes.length}\n`).update(bytes);
  }
  return Object.fromEntries(Object.entries(sums).map(([key, sum]) => [key, sum.digest('hex').slice(0, 16)]));
}
