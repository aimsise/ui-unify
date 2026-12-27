#!/usr/bin/env node
// Take in a file exported from review.html or proposals.html (used when the page
// was opened without the local server). Pictures inside the file are written to
// references/ and the document is stored in its normal form.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { ACTIONS, VERDICTS, checkFormat, exists, fail, parseArgs, readJson, resolveRoot, writeJson } from './lib/common.mjs';
import { DOCS } from './lib/docs.mjs';

const HELP = `Usage: node import.mjs [--file <exported.json>] [--doc decisions|feedback] [--root <dir>]

Without --file, looks in the workspace for decisions.json and feedback.json
(also "decisions (1).json" and the like, as browsers name repeated downloads)
and takes in the newest of each that still has pictures inside.
`;

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  process.stdout.write(HELP);
  process.exit(0);
}
const root = resolveRoot(args);
await checkFormat(root);
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

function imageType(buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.length >= 6 && ['GIF87a', 'GIF89a'].includes(buffer.subarray(0, 6).toString('latin1'))) return 'gif';
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

function embedded(node, hint, out, list = null) {
  if (Array.isArray(node)) node.forEach((child) => embedded(child, hint, out, node));
  else if (node && typeof node === 'object') {
    const here = node.itemId ? `capture-${node.itemId}` : hint;
    if (typeof node.dataUrl === 'string') out.push({ ref: node, item: here, list });
    for (const [key, value] of Object.entries(node)) {
      if (value && typeof value === 'object') embedded(value, key === 'references' || key === 'captures' ? here : key, out);
    }
  }
  return out;
}

function docTypeOf(doc) {
  if ('direction' in doc || 'inventoryRound' in doc || 'captures' in doc) return 'decisions';
  if (Object.values(doc.items || {}).some((entry) => entry && 'verdict' in entry)) return 'feedback';
  return null;
}

async function takeIn(source, forced) {
  const doc = await readJson(source);
  if (!doc || typeof doc !== 'object' || typeof doc.items !== 'object') fail(`${source} does not look like an exported file.`);
  const name = forced || docTypeOf(doc) || (/feedback/i.test(path.basename(source)) ? 'feedback' : 'decisions');
  if (!DOCS[name]) fail(`Unknown document type "${name}".`);
  const target = path.join(root, DOCS[name].file);

  const refsDir = path.join(root, 'references');
  await fs.mkdir(refsDir, { recursive: true });
  let pictures = 0;
  const skipped = [];
  for (const { ref, item, list } of embedded(doc, 'note', [])) {
    const match = /^data:([\w/+.-]+);base64,(.*)$/s.exec(ref.dataUrl);
    const buffer = match ? Buffer.from(match[2], 'base64') : null;
    const ext = buffer ? imageType(buffer) : null;
    if (!ext || buffer.length > MAX_IMAGE_BYTES) {
      skipped.push(item);
      delete ref.dataUrl;
      // An entry in a list of pictures with no picture left is of no use to anyone.
      if (list && !ref.file) list.splice(list.indexOf(ref), 1);
      continue;
    }
    const safe = String(item).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 60) || 'note';
    let n = 1;
    while (await exists(path.join(refsDir, `${safe}-${n}.${ext}`))) n++;
    await fs.writeFile(path.join(refsDir, `${safe}-${n}.${ext}`), buffer);
    ref.file = `references/${safe}-${n}.${ext}`;
    delete ref.dataUrl;
    pictures++;
  }

  const current = source === target ? null : await readJson(target, null);
  doc.version = 1;
  doc.revision = Math.max(Number(doc.revision) || 0, Number(current?.revision) || 0) + 1;
  await writeJson(target, doc);
  if (source !== target && path.dirname(source) === root) await fs.rm(source);

  const tally = {};
  const unknown = [];
  const allowed = name === 'decisions' ? ACTIONS : VERDICTS;
  for (const [id, entry] of Object.entries(doc.items)) {
    const key = entry?.action ?? entry?.verdict ?? 'undecided';
    tally[key] = (tally[key] || 0) + 1;
    if (key !== 'undecided' && !allowed.includes(key)) unknown.push(`${id}: "${String(key).slice(0, 40)}"`);
  }
  process.stdout.write(
    `Imported ${name} from ${source}\n  pictures written to references/: ${pictures}` +
      (skipped.length ? `\n  not pictures, left out: ${skipped.length} (${[...new Set(skipped)].join(', ')})` : '') +
      `\n  entries: ${Object.entries(tally).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}` +
      (unknown.length ? `\n  answers this skill does not know (ask the user what was meant; status.mjs lists them too): ${unknown.join(', ')}` : '') +
      `\n  saved as ${target} (revision ${doc.revision})\n`,
  );
}

if (typeof args.file === 'string') {
  const source = path.resolve(args.file);
  if (!(await exists(source))) fail(`No file at ${source}.`);
  await takeIn(source, typeof args.doc === 'string' ? args.doc : null);
} else {
  let found = 0;
  const names = await fs.readdir(root).catch(() => []);
  for (const name of Object.keys(DOCS)) {
    const pattern = new RegExp(`^${name}( ?\\(\\d+\\))?\\.json$`);
    const candidates = [];
    for (const file of names.filter((n) => pattern.test(n))) {
      const full = path.join(root, file);
      const text = await fs.readFile(full, 'utf8');
      const stat = await fs.stat(full);
      candidates.push({ full, mtime: stat.mtimeMs, exported: text.includes('"dataUrl"') || file !== DOCS[name].file });
    }
    const newest = candidates.filter((c) => c.exported).sort((a, b) => b.mtime - a.mtime)[0];
    if (!newest) continue;
    await takeIn(newest.full, name);
    found++;
  }
  if (!found) process.stdout.write('Nothing to import: no exported file with pictures was found in the workspace.\n');
}
