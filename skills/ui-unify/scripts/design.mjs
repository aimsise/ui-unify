#!/usr/bin/env node
// The bookkeeping of stage 5: what stays, what each kept thing stands in for, and which
// old value ends up as which token. The naming and the wording stay with the agent.
//   draft  read the inventory and the decisions; write design/worklist.json and design/names.json
//   map    read design/names.json; write design/migration.json and check that nothing is left out
//   apply  go through plain CSS files by design/migration.json: literals become references to tokens
//   compare  the scan before the replacement against a scan after it, in numbers and value by value
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { ACTIONS, TOKEN_GROUPS, allEntries, checkFormat, exists, fail, nowIso, parseArgs, readJson, resolveRoot, toPosix, writeFileAtomic, writeJson } from './lib/common.mjs';
import { colorsIn, cornersText, customPropertiesOf, customPropertyName, halfPxText, isMarked, jobOf, keyText, lengthsIn, locator, marksOf, partsOf, pxText, readValue, sheetOf } from './lib/css.mjs';
import { readDoc } from './lib/docs.mjs';

const HELP = `Usage: node design.mjs <draft|map|apply|compare> [--root <dir>]

  draft   Sort every value and part by what the user decided, following merges to their end:
          kept (with everything merged into it and the counts), exception, retired, not settled.
          For each kept part, list the values its look uses and where each of them went.
          Writes design/worklist.json (rewritten on every run; do not edit it) and adds the
          kept values to design/names.json, where you give each one its token name.
  map     Turn design/names.json into design/migration.json (old value -> token name).
          Fails when a kept value has no name, when a name is not a token in
          design/design.tokens.json, or when design/parts.md leaves out a part.
    --tokens <file>   the tokens file, once it has moved into the project (default: design/design.tokens.json)
  apply <style sheet>...
          Go through plain CSS files by design/migration.json. A literal that is a key of the map,
          in a property where it does a job the map has a token for, becomes var(<the custom
          property of that token>): colors in color, background and border properties (and fill,
          stroke and the like), lengths in font-size, the size in the font shorthand, padding,
          margin, gap and border-radius.
          It reads the spellings a style sheet uses for what the browser computes: #fff, #ffffff80,
          rgb(), rgba(), hsl(), hsla() and every CSS color name for colors, px and rem for lengths.
          Custom property definitions, var(), calc(), url(), strings, comments, em, %, 0 and
          negative values are left as they are, and so are box-shadow and text-shadow.
          A rule with "ui-exception:" in a comment on its first line or on the line above it is
          left alone as a whole, and so is a single declaration with such a comment on its own
          line or on the line above it.
          Prints, per file, what is replaced, by token; the literals the map does not cover, with
          how often each occurs and where (hover, focus and active colors turn up here); what was
          left alone because it is marked; and the shadows that hold a color of the map, to do by
          hand. Only reports unless --write is given, and never touches a file that is not named.
    --css <file>      the generated custom properties: a token that has no property there is reported
                      and not used, and a literal that is the value of a token is not listed as uncovered
    --prefix <text>   the prefix the custom properties were generated with (tokens-to-css.mjs --prefix)
    --root-px <n>     how many px 1rem is (default 16)
    --json <file>     also write every place found, with file, line, column, selector, property,
                      literal, value, group, role, token and custom property
    --write           rewrite the files in place; a second run finds nothing left to replace
  compare Compare scan.json with a scan taken after the replacement (capture.mjs scan --out
          scan-after.json): how many distinct colors, sizes, spacings, radii, shadows and looks
          per kind there were and are.
    --before <file>   the earlier scan (default: scan.json)
    --after <file>    the later scan (default: scan-after.json). For both: a bare file name that
                      is not in the folder the command runs in is taken from the workspace, where
                      capture.mjs scan --out <name> writes it
    --css <file>      the generated custom properties; adds the share of all uses that sits on a token value
    --changes         after the totals, go through colors, font sizes, spacing values and corner radii
                      value by value: every value whose number of uses differs, as "value  before -> after",
                      largest change first, with what explains it. "moves to <token> (<its value>)": a key
                      of design/migration.json whose token stands for another value; "a token value";
                      or "not explained by the map", listed first: something changed that nobody decided.
                      Needs --css to know what the tokens stand for (with --prefix and --root-px as for
                      apply); without it the changes are sorted by the map alone.
`;

const args = parseArgs(process.argv.slice(2));
const command = args._[0];
if (args.help || !['draft', 'map', 'apply', 'compare'].includes(command)) {
  process.stdout.write(HELP);
  process.exit(args.help ? 0 : 1);
}
const root = resolveRoot(args);
await checkFormat(root);
const designDir = path.join(root, 'design');
const rel0 = (file) => toPosix(path.relative(root, file));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---- what apply and compare --changes share: the map by value, and what a token stands for ---------
const MAPPED_GROUPS = ['color', 'type', 'spacing', 'radius'];
/** The map with its keys in one spelling: group -> Map(key -> { key, entry }). */
const mapIndex = (migration) => Object.fromEntries(MAPPED_GROUPS.map((group) => [group, new Map(Object.entries(migration?.[group] || {}).map(([key, entry]) => [keyText(group, key), { key, entry }]))]));
/** The token of a map entry for a role: the one named for it, else the one for "*", else none. */
const tokenFor = (entry, role) => (typeof entry === 'string' ? entry : (role && entry?.[role]) || entry?.['*'] || null);
const numberArg = (name, fallback) => {
  if (args[name] === undefined) return fallback;
  const n = Number(args[name]);
  if (!(n > 0)) fail(`--${name} needs a number above zero.`);
  return n;
};
/** The generated custom properties (--css), or null when the option is not given. */
async function readTokenSheet() {
  if (args.css === undefined) return null;
  if (typeof args.css !== 'string') fail('--css needs the file with the generated custom properties.');
  const text = await fs.readFile(path.resolve(args.css), 'utf8').catch(() => fail(`There is no file ${args.css}. The path is taken from the folder the command runs in.`));
  return customPropertiesOf(text);
}
/** The custom property a token is written as. A typography token keeps its size in a property of its own. */
function propertyOf(token, group, sheet) {
  const name = customPropertyName(token.split('.'), args.prefix);
  if (!sheet) return { name };
  if (group === 'type' && sheet.properties.has(`${name}-font-size`)) return { name: `${name}-font-size` };
  return sheet.properties.has(name) ? { name } : { name, missing: true };
}

// ---- apply ------------------------------------------------------------------------------------
if (command === 'apply') {
  // "--write app.css" reads as an option with a value: the value is a style sheet all the same.
  const given = [...args._.slice(1), ...(typeof args.write === 'string' ? [args.write] : [])];
  const write = Boolean(args.write);
  if (!given.length) fail('Name the style sheets to go through: node design.mjs apply <style sheet>... [--css <the generated custom properties>] [--write]');
  if (args.json !== undefined && typeof args.json !== 'string') fail('--json needs a file to write the list to.');
  const mapFile = path.join(designDir, 'migration.json');
  const migration = await readJson(mapFile, null);
  if (!migration) fail(`There is no ${rel0(mapFile)}: nothing to apply. Write the map first: node design.mjs map`);
  const rootPx = numberArg('root-px', 16);
  const sheet = await readTokenSheet();
  const index = mapIndex(migration);

  // What the tokens stand for, in the spelling of the scan: a literal with such a value needs no new token.
  const tokenValues = Object.fromEntries(MAPPED_GROUPS.map((group) => [group, new Set()]));
  if (sheet) {
    for (const name of sheet.properties.keys()) {
      const text = sheet.valueOf(name);
      for (const color of colorsIn(text)) if (color.value) tokenValues.color.add(color.value);
      for (const { px } of lengthsIn(text, rootPx)) {
        for (const group of ['type', 'spacing', 'radius']) tokenValues[group].add(pxText(px));
        tokenValues.spacing.add(halfPxText(px));
      }
    }
  }

  const files = [];
  for (const name of given) {
    if (files.some((f) => f.file === path.resolve(name))) continue; // named twice
    const bytes = await fs.readFile(path.resolve(name)).catch(() => fail(`There is no file ${name}. The path is taken from the folder the command runs in. Nothing was changed.`));
    const text = bytes.toString('utf8');
    if (!Buffer.from(text, 'utf8').equals(bytes)) fail(`${name} is not UTF-8 text, so it cannot be rewritten byte for byte. Nothing was changed.`);
    files.push({ name: toPosix(name), file: path.resolve(name), text });
  }

  const places = [];
  const relative = []; // lengths in em: left alone, and said so
  for (const sheetFile of files) {
    const { text } = sheetFile;
    const at = locator(text);
    sheetFile.edits = [];
    let number = 0;
    const read = sheetOf(text);
    const marked = marksOf(text, read); // what a comment with "ui-exception:" sets aside
    for (const declaration of read.declarations) {
      const job = declaration.property.startsWith('--') || declaration.descriptor ? null : jobOf(declaration.property);
      if (!job) continue;
      number++;
      const value = text.slice(declaration.valueStart, declaration.valueEnd);
      if (job.group !== 'color' && !job.shadow && !isMarked(declaration, marked)) {
        for (const part of partsOf(value)) {
          const word = part.kind === 'word' ? value.slice(part.start, part.end) : '';
          if (/^-?\d*\.?\d+em$/i.test(word) && parseFloat(word) !== 0) relative.push({ file: sheetFile.name, ...at(declaration.valueStart + part.start), selector: declaration.selector, ...(declaration.within.length ? { within: declaration.within } : {}), property: declaration.property, literal: word, group: job.group, declaration: number });
        }
      }
      // Each literal of the value as { start, end, value, hit }: `hit` is its line in the map.
      let found = [];
      if (job.group === 'color') {
        found = colorsIn(value).map((c) => ({ ...c, value: c.value || c.unread, hit: c.value ? index.color.get(c.value) : undefined }));
      } else {
        const parts = partsOf(value);
        // In the font shorthand the size comes first and the line height after a slash: "600 15px/1.5 system-ui".
        const whole = lengthsIn(value, rootPx, true).filter((l, i) => !job.first || (i === 0 && !/\/\s*$/.test(value.slice(0, l.start))));
        // Corners that differ are one value in the scan ("4px 4px 0px 0px"), so the whole shorthand is looked up first.
        const corners = /(?:^|-)border-radius$/i.test(declaration.property) && whole.length >= 2 && whole.length <= 4 && whole.length === parts.length ? cornersText(whole.map((l) => pxText(l.px))) : null;
        if (corners && index.radius.has(corners)) {
          found = [{ start: whole[0].start, end: whole[whole.length - 1].end, value: corners, hit: index.radius.get(corners) }];
        } else {
          found = whole.filter((l) => l.px > 0).map((l) => {
            const exact = pxText(l.px);
            // Padding, margins and gaps are counted in half pixels: .35rem is 5.6px in the sheet and 5.5px in the scan.
            const key = index[job.group].has(exact) || job.group !== 'spacing' ? exact : halfPxText(l.px);
            const hit = index[job.group].get(key);
            return { start: l.start, end: l.end, value: hit ? key : exact, half: halfPxText(l.px), hit };
          });
        }
      }
      for (const one of found) {
        const place = {
          file: sheetFile.name,
          ...at(declaration.valueStart + one.start),
          selector: declaration.selector,
          ...(declaration.within.length ? { within: declaration.within } : {}),
          property: declaration.property,
          literal: value.slice(one.start, one.end),
          value: one.value,
          group: job.group,
          role: job.role,
          token: null,
          customProperty: null,
          declaration: number,
          rule: declaration.block,
        };
        const left = isMarked(declaration, marked);
        if (one.hit) {
          place.token = tokenFor(one.hit.entry, job.role);
          const property = place.token ? propertyOf(place.token, job.group, sheet) : null;
          if (property) place.customProperty = property.name;
          if (left) place.status = 'ui-exception';
          else if (job.shadow) place.status = 'shadow';
          else if (!place.token) place.status = 'no token for this role';
          else if (property.missing) place.status = 'no custom property';
          else {
            place.status = 'replace';
            // "solid#e3e6f0" is two words to a browser; "solidvar(...)" would be one, so a space goes in between.
            const glued = /[^\s(,/:]/.test(text[declaration.valueStart + one.start - 1] || ' ');
            sheetFile.edits.push({ start: declaration.valueStart + one.start, end: declaration.valueStart + one.end, text: `${glued ? ' ' : ''}var(${property.name})` });
          }
          if (place.status === 'no token for this role') place.roles = Object.keys(one.hit.entry);
        } else if (job.shadow) {
          continue; // a shadow is reported for the colors of the map it holds, and for nothing else
        } else if (left) {
          place.status = 'ui-exception';
        } else {
          const isTokenValue = tokenValues[job.group].has(one.value) || (job.group === 'spacing' && tokenValues.spacing.has(one.half));
          place.status = isTokenValue ? 'token value' : 'not covered';
        }
        places.push(place);
      }
    }
  }

  // The same words for a run that reports and a run that writes, in the tense that is true.
  const lines = [write ? `Applied ${rel0(mapFile)} to ${plural(files.length, 'style sheet')}.` : `Read ${plural(files.length, 'style sheet')} against ${rel0(mapFile)}. Nothing was written: add --write to change the files.`];
  if (!sheet) lines.push('Without --css <the generated custom properties> the names of the custom properties are not checked, and a literal that is already the value of a token is listed as not covered.');
  const notCss = files.filter((f) => !/\.css$/i.test(f.name)).map((f) => f.name);
  if (notCss.length) lines.push(`Read as plain CSS, whatever it is: ${notCss.join(', ')}. In a preprocessor's source or in markup, look at each place before using --write.`);
  const declarationsIn = (list) => new Set(list.map((p) => `${p.file}|${p.declaration}`)).size;
  const where = (p) => `${p.file}:${p.line} ${p.within ? `${p.within.join(' / ')} / ` : ''}${p.selector.length > 70 ? `${p.selector.slice(0, 67)}...` : p.selector}`;
  const examples = (list) => {
    const seen = new Set();
    return list.filter((p) => !seen.has(`${p.file}|${p.declaration}`) && seen.add(`${p.file}|${p.declaration}`)).slice(0, 3).map(where).join('; ');
  };
  const table = (rows) => {
    const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
    return rows.map((r) => `    ${r.map((cell, i) => (i === r.length - 1 ? cell : cell.padEnd(widths[i]))).join('  ')}`);
  };
  const byGroup = (list) => MAPPED_GROUPS.map((group) => [group, list.filter((p) => p.group === group)]).filter(([, here]) => here.length);
  /** The places that share a key, as lists: the one in the most declarations first. */
  const gathered = (list, keyOf) => {
    const sets = new Map();
    for (const p of list) (sets.get(keyOf(p)) || sets.set(keyOf(p), []).get(keyOf(p))).push(p);
    const ranked = [...sets].map(([key, set]) => ({ key, set, declarations: declarationsIn(set) }));
    return ranked.sort((a, b) => b.declarations - a.declarations || b.set.length - a.set.length || (a.key < b.key ? -1 : 1)).map((r) => r.set);
  };

  for (const sheetFile of files) {
    const replaced = places.filter((p) => p.file === sheetFile.name && p.status === 'replace');
    if (!replaced.length) {
      lines.push(`${sheetFile.name}: nothing to replace`);
      continue;
    }
    lines.push(`${sheetFile.name}: ${plural(replaced.length, 'component')} in ${plural(declarationsIn(replaced), 'declaration')} ${write ? (replaced.length === 1 ? 'was' : 'were') : 'would be'} replaced`);
    const rows = byGroup(replaced).flatMap(([, here]) => gathered(here, (p) => p.customProperty).map((set) => [set[0].token, `var(${set[0].customProperty})`, `${plural(set.length, 'component')} in ${plural(declarationsIn(set), 'declaration')}`]));
    lines.push(...table(rows));
  }

  const uncovered = places.filter((p) => p.status === 'not covered');
  const uncoveredValues = byGroup(uncovered).map(([group, here]) => [group, gathered(here, (p) => p.value)]);
  lines.push('', `Literals the map does not cover${uncovered.length ? ` (${plural(uncoveredValues.reduce((n, [, sets]) => n + sets.length, 0), 'value')} in ${plural(declarationsIn(uncovered), 'declaration')}; each needs a token, by way of "added" in design/names.json, or stays a literal on purpose):` : ': none'}`);
  for (const [group, sets] of uncoveredValues) {
    lines.push(`  ${group}`, ...table(sets.map((set) => [set[0].value, plural(declarationsIn(set), 'declaration'), examples(set)])));
  }
  const onToken = places.filter((p) => p.status === 'token value');
  if (onToken.length) {
    const values = gathered(onToken, (p) => p.value).map((set) => `${set[0].value} (${set.length})`);
    lines.push(`  Not listed: ${plural(onToken.length, 'literal')} in ${plural(declarationsIn(onToken), 'declaration')} that ${onToken.length === 1 ? 'is' : 'are'} already the value of a token without being a key of the map: ${values.slice(0, 12).join(', ')}${values.length > 12 ? `, and ${values.length - 12} more` : ''}.`);
  }

  // One line per rule that holds marked places, in the order of the files.
  const leftAlone = places.filter((p) => p.status === 'ui-exception');
  const leftRules = new Map();
  for (const p of leftAlone) (leftRules.get(p.rule) || leftRules.set(p.rule, []).get(p.rule)).push(p);
  lines.push('', `Left alone: marked ui-exception${leftAlone.length ? ` (${plural(leftAlone.length, 'literal')} in ${plural(declarationsIn(leftAlone), 'declaration')}; a rule or a declaration with "ui-exception:" in a comment on its first line or the line above is never rewritten):` : ': none'}`);
  for (const here of leftRules.values()) {
    const values = [...new Set(here.map((p) => p.value))];
    lines.push(`    ${where(here[0])}  ${plural(here.length, 'literal')} in ${plural(declarationsIn(here), 'declaration')}: ${values.slice(0, 6).join(', ')}${values.length > 6 ? `, and ${values.length - 6} more` : ''}`);
  }

  const roleless = places.filter((p) => p.status === 'no token for this role');
  if (roleless.length) {
    lines.push('', `No token for this role (${plural(declarationsIn(roleless), 'declaration')}; the map names tokens for other roles of these values and none for "*", so they ${write ? 'were' : 'are'} left as they are):`);
    for (const [group, here] of byGroup(roleless)) {
      lines.push(`  ${group}`, ...table(gathered(here, (p) => `${p.value}|${p.role}`).map((set) => [set[0].value, `as ${set[0].role === '*' ? 'another use ("*")' : set[0].role}`, `the map has: ${set[0].roles.join(', ')}`, plural(declarationsIn(set), 'declaration'), examples(set)])));
    }
  }
  const unnamed = places.filter((p) => p.status === 'no custom property');
  if (unnamed.length) {
    lines.push('', `Tokens without a custom property in ${toPosix(args.css)} (${plural(declarationsIn(unnamed), 'declaration')} left as ${declarationsIn(unnamed) === 1 ? 'it is' : 'they are'}; generate the file again, or pass the --prefix it was generated with):`);
    lines.push(...table(gathered(unnamed, (p) => p.customProperty).map((set) => [set[0].token, set[0].customProperty, plural(declarationsIn(set), 'declaration'), examples(set)])));
  }

  lines.push('', `Lengths in em${relative.length ? ` (${plural(relative.length, 'length')} in ${plural(declarationsIn(relative), 'declaration')}; never rewritten and not looked up in the map, because an em is a different number of px wherever the font size differs. Where the scan shows a value the map moves away and no px or rem in the sheet writes it, it is one of these: work it out from the font size around it and replace it by hand):` : ': none'}`);
  for (const [group, here] of MAPPED_GROUPS.map((g) => [g, relative.filter((p) => p.group === g)]).filter(([, here]) => here.length)) {
    lines.push(`  ${group}`, ...table(gathered(here, (p) => p.literal.toLowerCase()).map((set) => [set[0].literal, plural(declarationsIn(set), 'declaration'), examples(set)])));
  }

  const shadows = new Map(); // one line per declaration, in the order of the files
  for (const p of places.filter((x) => x.status === 'shadow')) (shadows.get(`${p.file}|${p.declaration}`) || shadows.set(`${p.file}|${p.declaration}`, []).get(`${p.file}|${p.declaration}`)).push(p);
  lines.push('', `Shadows to do by hand${shadows.size ? ` (${plural(shadows.size, 'declaration')} with a color of the map; box-shadow and text-shadow are never rewritten):` : ': none'}`);
  for (const set of shadows.values()) {
    const colors = [...new Map(set.map((p) => [p.value, p.token ? `${p.value} is ${p.token}` : `${p.value} has no token for "*"`])).values()];
    lines.push(`    ${where(set[0])}  ${set[0].property}  ${colors.join(', ')}`);
  }

  if (write) {
    // Every place is an offset into the text as it was read: the pieces in between are copied as they are.
    for (const sheetFile of files) {
      if (!sheetFile.edits.length) continue;
      const pieces = [];
      let from = 0;
      for (const edit of [...sheetFile.edits].sort((a, b) => a.start - b.start)) {
        pieces.push(sheetFile.text.slice(from, edit.start), edit.text);
        from = edit.end;
      }
      const text = pieces.join('') + sheetFile.text.slice(from);
      const target = await fs.realpath(sheetFile.file); // a link stays a link: what it points at is rewritten
      const { mode } = await fs.stat(target);
      await writeFileAtomic(target, text);
      await fs.chmod(target, mode).catch(() => {});
    }
  }
  if (typeof args.json === 'string') {
    await writeFileAtomic(path.resolve(args.json), `${JSON.stringify({ map: rel0(mapFile), written: write, files: files.map((f) => f.name), places: places.map(({ declaration, roles, rule, ...rest }) => rest), relative: relative.map(({ declaration, ...rest }) => rest) }, null, 2)}\n`);
    lines.push('', `Wrote every place (${places.length}) to ${toPosix(args.json)}`);
  }
  process.stdout.write(`${lines.join('\n')}\n`);
  process.exit(0);
}

const inventory = await readJson(path.join(root, 'inventory.json'), null);
if (!inventory) fail(`No inventory at ${root}. This script is for stage 5, after the user has sorted the inventory.`);
const decisions = await readDoc(root, 'decisions');
const proposals = await readJson(path.join(root, 'proposals.json'), { items: {} });
const scan = await readJson(path.join(root, 'scan.json'), null);

// ---- compare ----------------------------------------------------------------------------------
if (command === 'compare') {
  // Before: the scan the inventory was built from. After: a scan taken on the side once the screens are replaced.
  // A path is taken from the folder the command runs in. A scan taken on the side lies in the
  // workspace, though, so a bare name that is not in that folder is looked for there.
  const fileOf = async (given, fallback) => {
    if (typeof given !== 'string') return path.join(root, fallback);
    const here = path.resolve(given);
    return path.basename(given) === given && !(await exists(here)) ? path.join(root, given) : here;
  };
  const beforeFile = await fileOf(args.before, 'scan.json');
  const afterFile = await fileOf(args.after, 'scan-after.json');
  if (!(await exists(beforeFile))) fail(`There is no ${rel0(beforeFile)}: nothing to compare with.`);
  if (!(await exists(afterFile))) fail(`There is no ${rel0(afterFile)}. Scan the app as it is now, on the side: node capture.mjs scan --out scan-after.json --only <the app's own screens>`);
  const before = await readJson(beforeFile);
  const after = await readJson(afterFile);

  // The values the tokens stand for, read from the generated custom properties.
  let tokenValues = null;
  if (typeof args.css === 'string') {
    const css = await fs.readFile(path.resolve(args.css), 'utf8').catch(() => fail(`There is no file ${args.css}. The path is taken from the folder the command runs in.`));
    const properties = new Map([...css.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)].map((m) => [m[1], m[2].trim()]));
    const resolved = (text, depth = 0) => (depth > 8 ? text : text.replace(/var\((--[\w-]+)[^)]*\)/g, (_, name) => resolved(properties.get(name) || '', depth + 1)));
    const wide = (hex) => (hex.length <= 5 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex);
    tokenValues = new Set(['0px']);
    for (const raw of properties.values()) {
      const text = resolved(raw).toLowerCase();
      for (const hex of text.match(/#[0-9a-f]{3,8}\b/g) || []) tokenValues.add(wide(hex));
      for (const m of text.matchAll(/(-?\d*\.?\d+)(px|rem)\b/g)) tokenValues.add(`${Number((m[2] === 'rem' ? Number(m[1]) * 16 : Number(m[1])).toFixed(3))}px`);
    }
  }

  const groups = [
    ['colors', (x) => x.tokens.color || []],
    ['font sizes', (x) => (x.tokens.type || []).filter((t) => t.property === 'font-size')],
    ['font families', (x) => (x.tokens.type || []).filter((t) => t.property === 'font-family')],
    ['spacing values', (x) => x.tokens.spacing || []],
    ['corner radii', (x) => x.tokens.radius || []],
    ['shadows', (x) => x.tokens.shadow || []],
  ];
  const countable = new Set(['colors', 'font sizes', 'spacing values', 'corner radii']);
  const share = (list) => {
    const all = list.reduce((n, e) => n + (e.renderedCount || 0), 0);
    const on = list.filter((e) => tokenValues.has(String(e.value).toLowerCase())).reduce((n, e) => n + (e.renderedCount || 0), 0);
    return all ? `${((on / all) * 100).toFixed(1)}%` : '-';
  };
  const rows = [['', 'before', 'after']];
  for (const [label, pick] of groups) {
    rows.push([label, String(pick(before).length), String(pick(after).length)]);
    if (tokenValues && countable.has(label)) rows.push([`  uses on a token value`, share(pick(before)), share(pick(after))]);
  }
  const looks = (x) => {
    const byKind = {};
    for (const c of x.clusters || []) if (c.state === 'default') byKind[c.kindGuess] = (byKind[c.kindGuess] || 0) + 1;
    return byKind;
  };
  const [was, is] = [looks(before), looks(after)];
  for (const kind of [...new Set([...Object.keys(was), ...Object.keys(is)])].sort((a, b) => (was[b] || 0) - (was[a] || 0))) {
    if ((was[kind] || 0) !== (is[kind] || 0)) rows.push([`looks: ${kind}`, String(was[kind] || 0), String(is[kind] || 0)]);
  }
  const widths = [0, 1, 2].map((i) => Math.max(...rows.map((r) => r[i].length)));
  const ids = (x) => (x.screens || []).filter((sc) => sc.status === 'ok').map((sc) => sc.id).sort();
  const [screensBefore, screensAfter] = [ids(before), ids(after)];
  const lines = [`Before: ${rel0(beforeFile)} (${screensBefore.length} screens). After: ${rel0(afterFile)} (${screensAfter.length} screens).`, ...rows.map((r) => `  ${r[0].padEnd(widths[0])}  ${r[1].padStart(widths[1])}  ${r[2].padStart(widths[2])}`)];
  const onlyBefore = screensBefore.filter((id) => !screensAfter.includes(id));
  const onlyAfter = screensAfter.filter((id) => !screensBefore.includes(id));
  if (onlyBefore.length || onlyAfter.length) {
    lines.push(`The two scans did not visit the same screens, so the numbers are not like for like:${onlyBefore.length ? ` only before: ${onlyBefore.join(', ')}.` : ''}${onlyAfter.length ? ` only after: ${onlyAfter.join(', ')}.` : ''}`);
  }
  if (!tokenValues) lines.push('Add --css <the generated custom properties> to see which share of all uses sits on a token value.');
  else lines.push('"Uses on a token value" counts elements, not distinct values. What stays off a token is the exceptions, the browser\'s own controls and whatever is still undecided.');

  // ---- compare --changes: value by value, and whether the map explains each change ----------
  if (args.changes) {
    const mapFile = path.join(designDir, 'migration.json');
    const migration = await readJson(mapFile, null);
    const index = mapIndex(migration);
    const sheet = await readTokenSheet();
    const rootPx = numberArg('root-px', 16);
    // Everything the tokens stand for, by group, in the spelling of the scan.
    const standsFor = Object.fromEntries(MAPPED_GROUPS.map((group) => [group, new Set()]));
    if (sheet) {
      for (const name of sheet.properties.keys()) {
        for (const group of MAPPED_GROUPS) {
          const value = readValue(group, sheet.valueOf(name), rootPx);
          if (value !== null) standsFor[group].add(value);
        }
      }
    }
    // Padding, margins and gaps are counted in half pixels, so a token of 5.6px is seen as 5.5px.
    const asCounted = (group, value) => (group === 'spacing' && /^[\d.]+px$/.test(value) ? halfPxText(parseFloat(value)) : value);
    const isTokenValue = (group, value) => tokenValues.has(value) || standsFor[group].has(value) || (group === 'spacing' && [...standsFor.spacing].some((v) => asCounted(group, v) === value));
    /** What the map makes of a value: the tokens it names that stand for something else, each with its value. */
    const movesOf = (group, value) => {
      const entry = index[group].get(value)?.entry;
      if (!entry) return null;
      const named = new Map(); // token -> roles
      for (const [role, token] of typeof entry === 'string' ? [[null, entry]] : Object.entries(entry)) named.set(token, [...(named.get(token) || []), ...(role ? [role] : [])]);
      const moves = [];
      for (const [token, roles] of named) {
        const as = roles.length ? ` as ${roles.map((r) => (r === '*' ? 'anything else' : r)).join(', ')}` : '';
        if (!sheet) {
          moves.push(`${token}${as}`);
          continue;
        }
        const property = propertyOf(token, group, sheet);
        const text = property.missing ? null : sheet.valueOf(property.name);
        const stands = text === null ? null : readValue(group, text, rootPx);
        if (stands !== null && (stands === value || asCounted(group, stands) === value)) continue; // the token stands for this very value
        moves.push(`${token} (${text === null ? `no ${property.name} in ${toPosix(args.css)}` : stands ?? text})${as}`);
      }
      return moves;
    };

    const changed = [];
    const waiting = [];
    for (const [label, pick] of groups.filter(([name]) => countable.has(name))) {
      const group = { colors: 'color', 'font sizes': 'type', 'spacing values': 'spacing', 'corner radii': 'radius' }[label];
      const counts = new Map(); // value -> [before, after]
      for (const [side, list] of [pick(before), pick(after)].entries()) {
        for (const e of list) {
          const value = keyText(group, e.value);
          const slot = counts.get(value) || counts.set(value, [0, 0]).get(value);
          slot[side] += e.renderedCount || 0;
        }
      }
      for (const [value, [was, now]] of counts) {
        const moves = movesOf(group, value);
        if (was === now) {
          // Nothing changed, and something should have: the map moves this value away and every use is still there.
          if (sheet && now > 0 && moves?.length && !isTokenValue(group, value)) waiting.push({ label, value, was, now, kind: 'waiting', why: `moves to ${moves.join(', ')}; every use is still there` });
          continue;
        }
        const left = now > 0 ? `; ${plural(now, 'use')} left` : '';
        // A token stands for this very value: every token the map names for it, or some other token.
        const onToken = Boolean(sheet) && ((moves && !moves.length) || isTokenValue(group, value));
        let kind = 'unexplained';
        let why = 'not explained by the map';
        if (moves?.length && !(sheet && now > was)) [kind, why] = ['move', sheet ? `moves to ${moves.join(', ')}${left}` : `maps to ${moves.join(', ')}`];
        else if (onToken) [kind, why] = ['token', 'a token value'];
        // What the map moves away must not gain uses, unless a token stands for it as well.
        else if (moves?.length) why = `not explained by the map: it moves to ${moves.join(', ')}, yet its uses went up`;
        changed.push({ label, value, was, now, kind, why });
      }
    }
    changed.sort((a, b) => Math.abs(b.now - b.was) - Math.abs(a.now - a.was) || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
    const section = (list) => {
      const out = [];
      const wide = [(c) => c.value, (c) => String(c.was), (c) => String(c.now)].map((text) => Math.max(...list.map((c) => text(c).length)));
      for (const [label] of groups) {
        const here = list.filter((c) => c.label === label);
        if (here.length) out.push(`    ${label}`, ...here.map((c) => `      ${c.value.padEnd(wide[0])}  ${String(c.was).padStart(wide[1])} -> ${String(c.now).padEnd(wide[2])}  ${c.why}`));
      }
      return out;
    };
    const [unexplained, explained] = [changed.filter((c) => c.kind === 'unexplained'), changed.filter((c) => c.kind !== 'unexplained')];
    lines.push('', 'Changes value by value (uses before -> after, largest change first):');
    if (onlyBefore.length || onlyAfter.length) lines.push('  The two scans did not visit the same screens, so this list is not like for like: a value also changes its count when a screen comes or goes.');
    if (!migration) lines.push(`  There is no ${rel0(mapFile)}, so no change can be explained by the map.`);
    if (!sheet) lines.push('  Token values are unknown without --css <the generated custom properties>: the changes are sorted by the map alone, and a value that stays shows as mapped to its own token.');
    lines.push(`  Not explained by the map${unexplained.length ? ` (${unexplained.length}; each changed without anyone deciding it):` : ': none'}`, ...section(unexplained));
    lines.push(`  Explained${explained.length ? ` (${explained.length}):` : ': none'}`, ...section(explained));
    if (waiting.length) lines.push(`  Not moved (${waiting.length}; the map moves each of these to another value, and its uses did not change. An exception or a browser's own control explains some. The rest is written in the sheet in a way "apply" does not rewrite, such as em: find it and replace it by hand):`, ...section(waiting.sort((a, b) => b.now - a.now)));
    const moved = explained.filter((c) => c.kind === 'move').length;
    lines.push(`  Summary: ${unexplained.length} not explained by the map, ${moved} ${sheet ? 'moved to a token' : 'in the map'}, ${sheet ? plural(explained.length - moved, 'token value') : 'token values unknown'}.`);
  }
  process.stdout.write(`${lines.join('\n')}\n`);
  process.exit(0);
}

const usesOf = (entry) => entry.usageCount ?? entry.renderedCount ?? 0;
const entries = allEntries(inventory);
const byId = new Map(entries.map((e) => [e.id, e]));
const decisionOf = (id) => {
  const d = decisions.items?.[id];
  return d && ACTIONS.includes(d.action) ? d : null;
};

/** Where an entry ends up once every merge is followed: { state, into?, why? }. */
function fateOf(id, seen = new Set()) {
  const self = byId.get(id);
  const d = decisionOf(id);
  if (!d) return { state: 'undecided' };
  if (d.action === 'exception') return { state: 'exception' };
  if (d.action !== 'merge') return { state: 'kept', into: id };
  if (!d.mergeInto) return d.retire ? { state: 'retired' } : { state: 'unsettled', why: '"merge / retire" with neither a target nor "retire": true' };
  if (d.mergeInto === id || seen.has(d.mergeInto)) return { state: 'unsettled', why: 'its merge targets form a loop' };
  const target = byId.get(d.mergeInto);
  if (!target) return { state: 'unsettled', why: `merges into ${d.mergeInto}, which does not exist` };
  if (target.token !== self.token || (self.token && target.group !== self.group)) return { state: 'unsettled', why: `merges into ${d.mergeInto}, which is a different kind of thing` };
  seen.add(id);
  const end = fateOf(d.mergeInto, seen);
  if (end.state === 'kept') return end;
  const what = { exception: 'an exception', retired: 'being retired', undecided: 'still undecided', unsettled: 'itself not settled' }[end.state];
  return { state: 'unsettled', why: `merges into ${d.mergeInto}, which is ${what}` };
}

const labelOf = (e) => (e.token ? { value: e.entry.value, ...(e.entry.property ? { property: e.entry.property } : {}) } : { kind: e.entry.kind, name: e.entry.name || '' });
const brief = (e) => ({ id: e.id, ...labelOf(e), uses: usesOf(e.entry) });

// ---- the values a part's look is made of ------------------------------------------------
const clusterByHash = new Map((scan?.clusters || []).map((c) => [c.styleHash, c]));
const valueIndex = new Map(); // "group|property|value" and "group||value" -> entry
for (const e of entries.filter((x) => x.token)) {
  valueIndex.set(`${e.group}|${e.entry.property || ''}|${e.entry.value}`, e);
  if (!valueIndex.has(`${e.group}||${e.entry.value}`)) valueIndex.set(`${e.group}||${e.entry.value}`, e);
}
function lookOf(item, fates) {
  const style = clusterByHash.get(item.styleHash)?.style;
  if (!style) return null;
  const used = [];
  const seen = new Set();
  const add = (property, group, value, typeProperty = '') => {
    if (!value || value === 'none') return;
    const hit = valueIndex.get(`${group}|${typeProperty}|${value}`) || valueIndex.get(`${group}||${value}`);
    if (!hit || seen.has(`${property}|${hit.id}`)) return;
    seen.add(`${property}|${hit.id}`);
    used.push({ property, value, id: hit.id });
  };
  add('color', 'color', style.color);
  add('background', 'color', style.background);
  for (const side of ['borderTop', 'borderRight', 'borderBottom', 'borderLeft']) add('border', 'color', (/#[0-9a-f]{3,8}\b/i.exec(style[side] || '') || [])[0]);
  add('font-family', 'type', style.fontFamily, 'font-family');
  add('font-size', 'type', style.fontSize, 'font-size');
  for (const part of new Set(String(style.padding || '').split(/\s+/))) add('padding', 'spacing', part);
  add('radius', 'radius', style.radius);
  add('shadow', 'shadow', style.shadow);

  const shifts = [];
  for (const use of used) {
    const fate = fates.get(use.id);
    use.state = fate.state;
    const d = decisionOf(use.id);
    if (fate.state === 'kept' && fate.into !== use.id) {
      use.becomes = fate.into;
      shifts.push(`${use.property} ${use.value} becomes ${byId.get(fate.into).entry.value} (${use.id} was merged into ${fate.into})`);
    } else if (fate.state === 'kept' && d.action !== 'adopt') {
      shifts.push(`${use.property} ${use.value} (${use.id}) is to be ${d.action === 'adjust' ? 'adjusted' : 'redesigned'}${d.note || d.request ? `: ${d.note || d.request}` : ''}`);
    } else if (fate.state === 'retired') {
      shifts.push(`${use.property} ${use.value} (${use.id}) was retired with nothing replacing it`);
    } else if (fate.state === 'exception') {
      shifts.push(`${use.property} ${use.value} (${use.id}) was sorted as an exception, so it has no token`);
    } else if (fate.state !== 'kept') {
      shifts.push(`${use.property} ${use.value} (${use.id}) is not settled yet`);
    }
  }
  // What the look also needs but nobody sorted, because the inventory does not list it.
  const unsorted = {};
  const keep = (key, value, skip) => {
    if (value && !skip.includes(value)) unsorted[key] = value;
  };
  keep('fontWeight', style.fontWeight, []);
  keep('lineHeight', style.lineHeight, ['normal']);
  keep('letterSpacing', style.letterSpacing, ['normal', '0px']);
  keep('textTransform', style.textTransform, ['none']);
  keep('opacity', style.opacity, ['1']);
  const lines = [...new Set(['borderTop', 'borderRight', 'borderBottom', 'borderLeft'].map((s) => style[s]).filter((b) => b && b !== 'none').map((b) => b.replace(/\s*#[0-9a-f]{3,8}\b/i, '')))];
  if (lines.length) unsorted.borderLines = lines;
  return { used, shifts, unsorted };
}

// ---- sort everything ----------------------------------------------------------------------
function sortOut() {
  const fates = new Map(entries.map((e) => [e.id, fateOf(e.id)]));
  const kept = new Map(); // id -> record
  const out = { values: Object.fromEntries(TOKEN_GROUPS.map((g) => [g, []])), parts: [], exceptions: { values: [], parts: [] }, retired: { values: [], parts: [] }, notSettled: [] };

  for (const e of entries) {
    const fate = fates.get(e.id);
    if (fate.state !== 'kept' || fate.into !== e.id) continue;
    const d = decisionOf(e.id);
    const said = d.note || d.request || '';
    const record = { ...brief(e), decision: d.action, ...(said ? { said } : {}), replaces: [], totalUses: usesOf(e.entry) };
    if (e.token) {
      if (e.entry.roles) record.roles = e.entry.roles;
      out.values[e.group].push(record);
    } else {
      if (d.auto) record.leftToYou = true;
      if (d.references?.length) record.pictures = d.references.map((r) => r.file).filter(Boolean);
      const proposal = proposals.items?.[e.id];
      if (proposal) {
        const round = proposal.decided && (proposal.rounds || []).find((r) => r.round === proposal.decided.round);
        const option = round && (round.options || []).find((o) => o.id === proposal.decided.option);
        record.proposal = { status: proposal.status || 'open', ...(proposal.decided ? { decided: { ...proposal.decided, ...(option?.file ? { file: option.file } : {}) } } : {}) };
      }
      record.screens = e.entry.urls || [];
      record.files = e.entry.files || [];
      out.parts.push(record);
    }
    kept.set(e.id, record);
  }
  for (const e of entries) {
    const fate = fates.get(e.id);
    const where = e.token ? 'values' : 'parts';
    if (fate.state === 'kept' && fate.into !== e.id) {
      const record = kept.get(fate.into);
      record.replaces.push({ ...brief(e), ...(e.token ? {} : { screens: e.entry.urls || [] }) });
      record.totalUses += usesOf(e.entry);
    } else if (fate.state === 'exception') out.exceptions[where].push({ ...brief(e), ...(decisionOf(e.id).note ? { said: decisionOf(e.id).note } : {}) });
    else if (fate.state === 'retired') out.retired[where].push(brief(e));
    else if (fate.state !== 'kept') out.notSettled.push({ ...brief(e), why: fate.why || 'no decision yet' });
  }
  // The look of each part that stays, kept or left alone: which sorted values it is made of.
  for (const record of out.parts) Object.assign(record, lookFields(byId.get(record.id).entry, fates));
  for (const record of out.exceptions.parts) Object.assign(record, lookFields(byId.get(record.id).entry, fates, true));
  return { out, fates, kept };
}
function lookFields(item, fates, literal = false) {
  const look = lookOf(item, fates);
  // A part added by hand, or one the scan has no record of: the same fields, empty, and a word on why.
  if (!look) return literal ? { look: [] } : { look: [], shifts: [], unsorted: {}, lookUnknown: true };
  // An exception keeps its values exactly, so there is nothing to shift: the list says which literals stay.
  return literal ? { look: look.used.map(({ property, value, id }) => ({ property, value, id })) } : { look: look.used, shifts: look.shifts, unsorted: look.unsorted };
}

const { out } = sortOut();

/**
 * Background colors that the merges turn into one color. Two surfaces that were told apart by
 * them (a page and the cards on it) will look the same afterwards, which no single merge shows.
 */
// Colors that did different jobs and become one. Two surfaces that were told apart by their
// backgrounds look the same afterwards, however close the two colors are: a page and the cards
// on it are often two whites a hair apart. A line in the color of the surface it sits on is gone.
function colorsThatMeet() {
  const backgrounds = [];
  const lines = [];
  for (const record of out.values.color) {
    const members = [record, ...record.replaces].map((x) => {
      const roles = byId.get(x.id).entry.roles || {};
      const most = Math.max(0, ...Object.values(roles));
      return { id: x.id, value: x.value, asBackground: roles.background || 0, asBorder: roles.border || 0, most };
    });
    const surfaces = members.filter((m) => m.asBackground > 0);
    if (surfaces.length >= 2) {
      backgrounds.push({ becomes: record.id, value: record.value, were: surfaces.map(({ id, value, asBackground }) => ({ id, value, asBackground })).sort((a, b) => b.asBackground - a.asBackground) });
    }
    // Only where each is mostly the one thing: white is the border of something in almost every app.
    const mostlySurface = members.filter((m) => m.asBackground > 0 && m.asBackground === m.most);
    const mostlyLine = members.filter((m) => m.asBorder > 0 && m.asBorder === m.most);
    if (mostlySurface.length && mostlyLine.some((line) => mostlySurface.some((surface) => surface.id !== line.id))) {
      lines.push({
        becomes: record.id,
        value: record.value,
        backgrounds: mostlySurface.map(({ id, value, asBackground }) => ({ id, value, asBackground })),
        lines: mostlyLine.map(({ id, value, asBorder }) => ({ id, value, asBorder })),
      });
    }
  }
  return { backgrounds, lines };
}
const keptValues = TOKEN_GROUPS.flatMap((g) => out.values[g]);
const namesFile = path.join(designDir, 'names.json');
// Files are named as the workspace knows them: that is where the guides point too.
const rel = (file) => toPosix(path.relative(root, file));
const list = (ids, max = 12) => `${ids.slice(0, max).join(', ')}${ids.length > max ? `, and ${ids.length - max} more` : ''}`;

function summaryLines() {
  const lines = [];
  for (const group of TOKEN_GROUPS) {
    const total = entries.filter((e) => e.token && e.group === group).length;
    if (!total) continue;
    const here = out.values[group];
    const merged = here.reduce((n, r) => n + r.replaces.length, 0);
    const count = (items) => items.filter((x) => byId.get(x.id).group === group).length;
    lines.push(`  ${group}: ${total} become ${here.length} (${merged} merged into them, ${count(out.exceptions.values)} exceptions, ${count(out.retired.values)} retired, ${count(out.notSettled.filter((x) => byId.get(x.id).token))} not settled)`);
  }
  const partsTotal = entries.filter((e) => !e.token).length;
  const mergedParts = out.parts.reduce((n, r) => n + r.replaces.length, 0);
  lines.push(`  parts: ${partsTotal} become ${out.parts.length} (${mergedParts} merged into them, ${out.exceptions.parts.length} exceptions, ${out.retired.parts.length} retired, ${out.notSettled.filter((x) => !byId.get(x.id).token).length} not settled)`);
  return lines;
}

if (command === 'draft') {
  await fs.mkdir(designDir, { recursive: true });
  const meeting = colorsThatMeet();
  const worklist = {
    version: 1,
    generatedAt: nowIso(),
    from: { inventoryRound: inventory.round ?? null, decisionsRevision: decisions.revision ?? null, direction: decisions.direction ?? null },
    values: out.values,
    parts: out.parts,
    exceptions: out.exceptions,
    retired: out.retired,
    notSettled: out.notSettled,
    backgroundsThatMeet: meeting.backgrounds,
    linesThatMeetBackgrounds: meeting.lines,
    partsToAdd: (decisions.additions || []).map((a) => ({ name: a.name || '', request: a.request || '', pictures: (a.references || []).map((r) => r.file).filter(Boolean) })),
  };
  await writeJson(path.join(designDir, 'worklist.json'), worklist);

  // The names are yours: what is already written stays, new kept values are added empty.
  const names = (await readJson(namesFile, null)) || { tokens: {}, added: {} };
  names.tokens ||= {};
  names.added ||= {};
  const ordered = {};
  for (const record of keptValues) ordered[record.id] = names.tokens[record.id] && ['string', 'object'].includes(typeof names.tokens[record.id]) ? names.tokens[record.id] : '';
  const stale = Object.keys(names.tokens).filter((id) => !(id in ordered) && names.tokens[id]);
  for (const id of stale) ordered[id] = names.tokens[id];
  await writeJson(namesFile, { tokens: ordered, added: names.added });

  const shifting = out.parts.filter((p) => p.shifts?.length);
  const waiting = out.parts.filter((p) => p.decision === 'redesign' && !p.proposal?.decided);
  const lines = [`Wrote ${rel(path.join(designDir, 'worklist.json'))} and ${rel(namesFile)}`, 'What the decisions come to:', ...summaryLines()];
  if (shifting.length) lines.push(`Kept parts whose own values go elsewhere (${shifting.length}; each "shifts" list belongs under that part in parts.md): ${list(shifting.map((p) => p.id))}`);
  if (worklist.backgroundsThatMeet.length) {
    lines.push(
      `Background colors that become one (${worklist.backgroundsThatMeet.length}; surfaces that were told apart by them will look the same, so look at the screens and tell the user where it matters):`,
      ...worklist.backgroundsThatMeet.map((m) => `  ${m.were.map((w) => `${w.id} ${w.value} (${w.asBackground})`).join(' + ')} -> ${m.value}`),
    );
  }
  if (worklist.linesThatMeetBackgrounds.length) {
    lines.push(
      `A background and a line color that become one (${worklist.linesThatMeetBackgrounds.length}; a line drawn on that background disappears, so look at the screens):`,
      ...worklist.linesThatMeetBackgrounds.map((m) => `  ${m.backgrounds.map((w) => `${w.id} ${w.value} (background ${w.asBackground})`).join(' + ')} + ${m.lines.map((w) => `${w.id} ${w.value} (line ${w.asBorder})`).join(' + ')} -> ${m.value}`),
    );
  }
  if (waiting.length) lines.push(`Sorted as "redesign" with no decided proposal yet (${waiting.length}): ${list(waiting.map((p) => p.id))}`);
  if (out.retired.values.length + out.retired.parts.length) lines.push(`Retired with nothing replacing them (ask what replaces each use): ${list([...out.retired.values, ...out.retired.parts].filter((x) => x.uses > 0).map((x) => x.id))}`);
  if (out.notSettled.length) lines.push(`Not settled (${out.notSettled.length}; settle with the user or leave them out on purpose): ${list(out.notSettled.map((x) => x.id))}`);
  if (stale.length) lines.push(`Names kept in names.json for values that are no longer kept (remove them when you are sure): ${list(stale)}`);
  if (!scan) lines.push('No scan.json: the parts are listed without the values their look uses.');
  lines.push(`Next: give each ID under "tokens" in ${rel(namesFile)} the name of its token, write the tokens file, then run: node design.mjs map`);
  process.stdout.write(`${lines.join('\n')}\n`);
  process.exit(0);
}

// ---- map ------------------------------------------------------------------------------------
const names = await readJson(namesFile, null);
if (!names) fail(`No ${rel(namesFile)}. Run "node design.mjs draft" first.`);

function tokenPaths(node, prefix = [], found = new Set()) {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return found;
  if ('$value' in node) {
    found.add(prefix.filter((p) => p !== '$root').join('.'));
    return found;
  }
  for (const [key, value] of Object.entries(node)) if (!key.startsWith('$') || key === '$root') tokenPaths(value, [...prefix, key], found);
  return found;
}
// The tokens file starts in the workspace and moves into the project in stage 6: --tokens says where it went.
const tokensFile = typeof args.tokens === 'string' ? path.resolve(args.tokens) : path.join(designDir, 'design.tokens.json');
if (typeof args.tokens === 'string' && !(await exists(tokensFile))) fail(`There is no file ${args.tokens}. The path is taken from the folder the command runs in.`);
const known = (await exists(tokensFile)) ? tokenPaths(await readJson(tokensFile)) : null;

const problems = [];
const migration = {};
// A name is a token, or one token per role when a value does several jobs:
// { "border": "color.line", "text": "color.text.muted", "*": "color.gray.300" } ("*" is every other use).
const cleaned = (raw) => {
  if (typeof raw === 'string') return raw.trim();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return '';
  const byRole = Object.fromEntries(Object.entries(raw).map(([role, name]) => [role, String(name || '').trim()]).filter(([, name]) => name));
  return Object.keys(byRole).length ? byRole : '';
};
const tokensIn = (name) => (typeof name === 'string' ? [name] : Object.values(name));
const show = (name) => (typeof name === 'string' ? name : JSON.stringify(name));
const put = (group, value, name, source) => {
  migration[group] ||= {};
  if (value in migration[group] && show(migration[group][value]) !== show(name)) problems.push(`${group} ${value} is listed twice: as ${show(migration[group][value])} and, from ${source}, as ${show(name)}`);
  migration[group][value] = name;
};
const unnamed = [];
const unknown = new Set();
for (const group of TOKEN_GROUPS) {
  for (const record of out.values[group]) {
    const name = cleaned(names.tokens?.[record.id]);
    if (!name) {
      unnamed.push(record.id);
      continue;
    }
    if (typeof name === 'object') {
      const roles = new Set(['*', ...[record, ...record.replaces].flatMap((x) => Object.keys(byId.get(x.id).entry.roles || {}))]);
      const strange = Object.keys(name).filter((role) => !roles.has(role));
      if (strange.length) problems.push(`${record.id} is named by role, but it is not used as: ${strange.join(', ')} (its roles: ${[...roles].filter((r) => r !== '*').join(', ') || 'none recorded'}; "*" stands for every other use)`);
    }
    for (const token of tokensIn(name)) if (known && !known.has(token)) unknown.add(token);
    put(group, record.value, name, record.id);
    for (const other of record.replaces) put(group, other.value, name, other.id);
  }
}
// Values the scan could not count (hover and focus colors, pseudo-elements, SVG fills), added by hand.
for (const [group, values] of Object.entries(names.added || {})) {
  for (const [value, raw] of Object.entries(values || {})) {
    const name = cleaned(raw);
    if (!name) {
      problems.push(`added ${group} ${value} has no token name`);
      continue;
    }
    for (const token of tokensIn(name)) if (known && !known.has(token)) unknown.add(token);
    put(group, value, name, 'the values added by hand');
  }
}
// A name under "tokens" counts only for a value that stays. Anything else would be dropped without a word.
const keptIds = new Set(keptValues.map((r) => r.id));
const astray = Object.entries(names.tokens || {}).filter(([id, name]) => cleaned(name) && !keptIds.has(id)).map(([id]) => id);
if (astray.length) {
  const fate = (id) => (out.exceptions.values.some((x) => x.id === id) ? 'an exception' : out.retired.values.some((x) => x.id === id) ? 'retired' : byId.has(id) ? 'merged or not settled' : 'not in the inventory');
  problems.push(`names in names.json for values that do not stay (${astray.length}): ${list(astray.map((id) => `${id} (${fate(id)})`), 40)}. Remove them. If such a value should be a token after all, that changes what the user decided: ask, set it to "adopt" in decisions.json, and run "draft" again`);
}
if (unnamed.length) problems.push(`kept values without a token name in names.json (${unnamed.length}): ${list(unnamed, 40)}`);
if (unknown.size) problems.push(`names that are not tokens in ${rel(tokensFile)} (${unknown.size}): ${list([...unknown], 40)}`);

// parts.md has to name every part that stays and every part it stands in for.
const partsFile = path.join(designDir, 'parts.md');
let partsChecked = false;
if (await exists(partsFile)) {
  partsChecked = true;
  const text = await fs.readFile(partsFile, 'utf8');
  const named = (id) => new RegExp(`(^|[^A-Za-z0-9-])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9-])`).test(text);
  const missing = out.parts.flatMap((p) => [p.id, ...p.replaces.map((r) => r.id)]).filter((id) => !named(id));
  if (missing.length) problems.push(`parts that ${rel(partsFile)} does not name (${missing.length}): ${list(missing, 40)}`);
}

const lines = [];
if (!unnamed.length) {
  await writeJson(path.join(designDir, 'migration.json'), migration);
  const count = Object.values(migration).reduce((n, g) => n + Object.keys(g).length, 0);
  lines.push(`Wrote ${rel(path.join(designDir, 'migration.json'))}: ${count} old values map to ${new Set(Object.values(migration).flatMap((g) => Object.values(g).flatMap(tokensIn))).size} tokens`);
} else {
  lines.push('migration.json was not written: every kept value needs a name first.');
}
lines.push('What the decisions come to:', ...summaryLines());
if (!known) lines.push(`No ${rel(tokensFile)}: the names could not be checked against the tokens. If the file has moved into the project, say where: --tokens <file>`);
if (!partsChecked) lines.push(`No ${rel(partsFile)} yet: the parts could not be checked.`);
const left = [...out.exceptions.values, ...out.retired.values, ...out.notSettled.filter((x) => byId.get(x.id).token)];
if (left.length) lines.push(`Not in the map on purpose (${left.length}): exceptions keep their value, retired and unsettled values have no token. ${list(left.map((x) => x.id))}`);
if (problems.length) lines.push('', 'To fix:', ...problems.map((p) => `  - ${p}`));
process.stdout.write(`${lines.join('\n')}\n`);
process.exit(problems.length ? 1 : 0);
