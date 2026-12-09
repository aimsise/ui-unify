#!/usr/bin/env node
// Keep a numbered copy of the current workspace files under history/.
import { fail, parseArgs, resolveRoot } from './lib/common.mjs';
import { SNAPSHOT_SETS, snapshot } from './lib/history.mjs';

const HELP = `Usage: node snapshot.mjs --label <name> [options]

Copies the current files into <root>/history/NNN-<label>/.
  --label <name>          ${Object.keys(SNAPSHOT_SETS).join(' | ')} | any other word
  --files <a,b>           workspace files or folders to copy instead of the default set
  --project-files <a,b>   files of the project itself to keep a copy of before changing them
  --note <text>           a line about why this copy was made
  --root <dir>            workspace folder (default: .local/ui-unify)
`;

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  process.stdout.write(HELP);
  process.exit(0);
}
if (typeof args.label !== 'string') fail(`--label is required.\n\n${HELP}`);
const list = (value) => (typeof value === 'string' ? value.split(',').map((s) => s.trim()).filter(Boolean) : undefined);

const result = await snapshot(resolveRoot(args), args.label, {
  files: list(args.files),
  projectFiles: list(args['project-files']) || [],
  note: typeof args.note === 'string' ? args.note : '',
});
process.stdout.write(`Saved history/${result.name} (${result.files.length ? result.files.join(', ') : 'nothing to copy'})\n`);
