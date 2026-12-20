#!/usr/bin/env node
// The bookkeeping of stage 5: what stays, what each kept thing stands in for, and which
// old value ends up as which token. The naming and the wording stay with the agent.
//   draft  read the inventory and the decisions; write design/worklist.json and design/names.json
//   map    read design/names.json; write design/migration.json and check that nothing is left out
//   compare  stage 8: the scan before the replacement against the scan after it, in numbers
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { ACTIONS, TOKEN_GROUPS, allEntries, checkFormat, exists, fail, nowIso, parseArgs, readJson, resolveRoot, toPosix, writeJson } from './lib/common.mjs';
import { readDoc } from './lib/docs.mjs';

const HELP = `Usage: node design.mjs <draft|map|compare> [--root <dir>]

  draft   Sort every value and part by what the user decided, following merges to their end:
          kept (with everything merged into it and the counts), exception, retired, not settled.
          For each kept part, list the values its look uses and where each of them went.
          Writes design/worklist.json (rewritten on every run; do not edit it) and adds the
          kept values to design/names.json, where you give each one its token name.
  map     Turn design/names.json into design/migration.json (old value -> token name).
          Fails when a kept value has no name, when a name is not a token in
          design/design.tokens.json, or when design/parts.md leaves out a part.
    --tokens <file>   the tokens file, once it has moved into the project (default: design/design.tokens.json)
  compare Compare scan.json with a scan taken after the replacement (capture.mjs scan --out
          scan-after.json): how many distinct colors, sizes, spacings, radii, shadows and looks
          per kind there were and are.
    --before <file>   the earlier scan (default: scan.json)
    --after <file>    the later scan (default: scan-after.json)
    --css <file>      the generated custom properties; adds the share of all uses that sits on a token value
`;

const args = parseArgs(process.argv.slice(2));
const command = args._[0];
if (args.help || !['draft', 'map', 'compare'].includes(command)) {
  process.stdout.write(HELP);
  process.exit(args.help ? 0 : 1);
}
const root = resolveRoot(args);
await checkFormat(root);
const designDir = path.join(root, 'design');
const inventory = await readJson(path.join(root, 'inventory.json'), null);
if (!inventory) fail(`No inventory at ${root}. This script is for stage 5, after the user has sorted the inventory.`);
const decisions = await readDoc(root, 'decisions');
const proposals = await readJson(path.join(root, 'proposals.json'), { items: {} });
const scan = await readJson(path.join(root, 'scan.json'), null);
const rel0 = (file) => toPosix(path.relative(root, file));

// ---- compare ----------------------------------------------------------------------------------
if (command === 'compare') {
  // Before: the scan the inventory was built from. After: a scan taken on the side once the screens are replaced.
  const fileOf = (given, fallback) => (typeof given === 'string' ? path.resolve(given) : path.join(root, fallback));
  const beforeFile = fileOf(args.before, 'scan.json');
  const afterFile = fileOf(args.after, 'scan-after.json');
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
