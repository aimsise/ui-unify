#!/usr/bin/env node
// Write <root>/proposals.html: the page where the user compares design proposals and answers.
import path from 'node:path';
import { checkFormat, exists, fail, parseArgs, resolveRoot } from './lib/common.mjs';
import { buildPage } from './lib/render.mjs';

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  process.stdout.write('Usage: node build-proposals.mjs [--root <dir>]\n\nReads proposals.json and feedback.json, writes proposals.html.\n');
  process.exit(0);
}
const root = resolveRoot(args);
await checkFormat(root);
if (!(await exists(path.join(root, 'proposals.json')))) fail(`No proposals.json in ${root}. Write the proposals first.`);
process.stdout.write(`Wrote ${await buildPage(root, 'proposals')}\n`);
