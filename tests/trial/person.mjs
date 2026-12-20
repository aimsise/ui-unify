#!/usr/bin/env node
// Lets a person sort the inventory a trial handed to its stand-in, on the pages as they are now.
// Only a person can tell whether a real inventory is pleasant to get through.
//
//   node tests/trial/person.mjs start <trial folder>                  serves the review page and prints its link
//   node tests/trial/person.mjs finish <trial folder> [--note <text>] stops it and writes records/person.json
import { spawn, spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fingerprints, readJson, recordsDir, repo, skillDir, writeJson } from './lib.mjs';

const [command, folder, ...rest] = process.argv.slice(2);
if (!['start', 'finish'].includes(command) || !folder) {
  console.error('usage: person.mjs start|finish <trial folder> [--note <text>]');
  process.exit(64);
}
const T = path.resolve(folder);
const meta = await readJson(path.join(T, 'trial.json'));
const root = path.join(T, 'handed-over', meta.folder, '.local', 'ui-unify');
if (!(await fs.stat(path.join(root, 'inventory.json')).catch(() => null))) {
  console.error(`No inventory at ${root}. The trial has to reach the hand-over of stage 3 first.`);
  process.exit(1);
}
const serve = path.join(skillDir, 'scripts', 'serve.mjs');
const stamp = path.join(T, 'handed-over', 'person.json');

if (command === 'start') {
  await fs.mkdir(path.join(root, 'tools'), { recursive: true });
  const log = await fs.open(path.join(T, 'handed-over', 'serve.log'), 'a');
  spawn(process.execPath, [serve, '--root', root], { detached: true, stdio: ['ignore', log.fd, log.fd] }).unref();
  let links = null;
  for (let i = 0; i < 50 && !links; i++) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    links = await readJson(path.join(root, 'tools', 'server.json'), null);
  }
  if (!links) {
    console.error(`The page server did not start. See ${path.join(T, 'handed-over', 'serve.log')}`);
    process.exit(1);
  }
  if (!(await readJson(stamp, null))) await writeJson(stamp, { startedAt: new Date().toISOString() });
  const inventory = await readJson(path.join(root, 'inventory.json'));
  process.stdout.write(`${inventory.items.length} parts and ${Object.values(inventory.tokens).flat().length} values to sort:\n  ${links.review}\nWhen done: node tests/trial/person.mjs finish ${T} --note "<what was good, what got in the way>"\n`);
} else {
  spawnSync(process.execPath, [serve, '--stop', '--root', root], { stdio: 'ignore' });
  const inventory = await readJson(path.join(root, 'inventory.json'));
  const decisions = await readJson(path.join(root, 'decisions.json'), { items: {} });
  const ids = [...inventory.items, ...Object.values(inventory.tokens).flat()].map((entry) => entry.id);
  const tally = {};
  for (const id of ids) {
    const action = decisions.items?.[id]?.action || 'undecided';
    tally[action] = (tally[action] || 0) + 1;
  }
  const started = (await readJson(stamp, {})).startedAt;
  const lastSave = (await fs.stat(path.join(root, 'decisions.json')).catch(() => null))?.mtime;
  const note = rest.includes('--note') ? rest[rest.indexOf('--note') + 1] : '';
  const record = {
    finishedAt: new Date().toISOString().slice(0, 10),
    version: (await readJson(path.join(repo, 'package.json'))).version,
    pages: (await fingerprints()).pages,
    project: meta.project,
    entries: ids.length,
    sorting: tally,
    direction: decisions.direction || null,
    // From opening the link to the last save: an upper bound, breaks included.
    minutes: started && lastSave ? Math.round((lastSave - new Date(started)) / 60000) : null,
    note,
  };
  await fs.mkdir(recordsDir, { recursive: true });
  await writeJson(path.join(recordsDir, 'person.json'), record);
  process.stdout.write(`${JSON.stringify(record, null, 2)}\nRecorded in tests/trial/records/person.json\n`);
}
