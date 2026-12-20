#!/usr/bin/env node
// Create the workspace folder (default: .local/ui-unify) with its own .gitignore,
// a config.json skeleton and a state.json. Safe to run again: existing files are kept.
import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { FORMAT_VERSION, checkFormat, exists, nowIso, parseArgs, resolveRoot, writeJson } from './lib/common.mjs';

const HELP = `Usage: node init.mjs [--root <dir>] [--language <code>] [--started-by explicit|auto]

Creates the workspace folder and its starter files. Nothing outside the folder is touched.
  --root        workspace folder (default: .local/ui-unify under the current directory)
  --language    language of the review pages, e.g. en or ja (default: en)
  --started-by  how this work began; "auto" means the user has not confirmed yet
`;

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  process.stdout.write(HELP);
  process.exit(0);
}

const root = resolveRoot(args);
await checkFormat(root);
const created = [];

async function ensureFile(name, content) {
  const file = path.join(root, name);
  if (await exists(file)) return;
  if (typeof content === 'string') await fs.writeFile(file, content);
  else await writeJson(file, content);
  created.push(name);
}

await fs.mkdir(root, { recursive: true });
for (const dir of ['screenshots', 'references', 'proposals', 'history', 'tools']) {
  await fs.mkdir(path.join(root, dir), { recursive: true });
}

// The folder ignores itself, so the project's own ignore rules stay untouched.
await ensureFile('.gitignore', '*\n');

await ensureFile('config.json', {
  version: FORMAT_VERSION,
  language: typeof args.language === 'string' ? args.language : 'en',
  app: {
    baseUrl: 'http://127.0.0.1:3000',
    startCommand: '',
    locale: 'en-US',
    timezone: '',
  },
  capture: {
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    channel: '',
    colorScheme: 'light',
    settleMs: 150,
    blockNonGet: false,
  },
  auth: null,
  screens: [],
});

await ensureFile('state.json', {
  version: FORMAT_VERSION,
  projectId: randomBytes(6).toString('hex'),
  stage: 1,
  stageName: 'discover',
  startedBy: args['started-by'] === 'auto' ? 'auto' : 'explicit',
  confirmed: args['started-by'] !== 'auto',
  saveMode: 'server',
  next: 'List the tech stack, every screen and every kind of part, then fill in config.json.',
  parts: {},
  log: [{ at: nowIso(), stage: 1, note: 'Workspace created.' }],
  updatedAt: nowIso(),
});

await ensureFile('preferences.md', '# Preferences\n\nWhat the user likes and dislikes. Every design proposal follows these.\n');

process.stdout.write(
  `Workspace: ${root}\n${created.length ? `Created: ${created.join(', ')}` : 'Nothing to create; everything was already there.'}\n`,
);
