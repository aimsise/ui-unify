#!/usr/bin/env node
// Write <root>/review.html: the page where the user sorts every part and value.
// The file opens by double-click; with serve.mjs running it also saves straight to the workspace.
import path from 'node:path';
import { checkFormat, exists, fail, parseArgs, resolveRoot } from './lib/common.mjs';
import { buildPage } from './lib/render.mjs';

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  process.stdout.write('Usage: node build-review.mjs [--root <dir>]\n\nReads inventory.json and decisions.json, writes review.html.\n');
  process.exit(0);
}
const root = resolveRoot(args);
await checkFormat(root);
if (!(await exists(path.join(root, 'inventory.json')))) fail(`No inventory.json in ${root}. Run inventory.mjs apply and capture.mjs shoot first.`);
process.stdout.write(`Wrote ${await buildPage(root, 'review')}\n`);
