// Numbered copies of the workspace files at each milestone: history/001-review, 002-proposals, ...
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { exists, isInside, nowIso, slug, toPosix, writeJson } from './common.mjs';

export const SNAPSHOT_SETS = {
  review: ['decisions.json', 'inventory.json'],
  proposals: ['proposals.json', 'feedback.json', 'preferences.md'],
  inventory: ['inventory.json', 'decisions.json', 'scan.json', 'screenshots'],
  design: ['decisions.json', 'proposals.json', 'feedback.json', 'preferences.md'],
};

async function nextNumber(historyDir) {
  let max = 0;
  for (const name of await fs.readdir(historyDir).catch(() => [])) {
    const m = /^(\d+)-/.exec(name);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max + 1;
}

/**
 * Copy the files for `label` into a new history folder.
 * `projectFiles` are paths in the project itself (outside the workspace) to keep
 * a copy of before they are changed; they land under `project/`.
 */
export async function snapshot(root, label, { files, note = '', projectFiles = [], projectDir = process.cwd() } = {}) {
  const historyDir = path.join(root, 'history');
  await fs.mkdir(historyDir, { recursive: true });
  const number = await nextNumber(historyDir);
  const name = `${String(number).padStart(3, '0')}-${slug(label, 'snapshot')}`;
  const target = path.join(historyDir, name);
  await fs.mkdir(target, { recursive: true });

  const wanted = [...new Set([...(files || SNAPSHOT_SETS[label] || []), 'state.json'])];
  const copied = [];
  for (const rel of wanted) {
    const source = path.join(root, rel);
    if (!isInside(root, source) || !(await exists(source))) continue;
    await fs.cp(source, path.join(target, rel), { recursive: true });
    copied.push(toPosix(rel));
  }
  for (const rel of projectFiles) {
    const source = path.resolve(projectDir, rel);
    if (!isInside(projectDir, source) || !(await exists(source))) continue;
    const dest = path.join(target, 'project', path.relative(projectDir, source));
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.cp(source, dest, { recursive: true });
    copied.push(toPosix(path.join('project', path.relative(projectDir, source))));
  }
  await writeJson(path.join(target, 'snapshot.json'), { at: nowIso(), label, note, files: copied });
  return { name, dir: target, files: copied };
}
