#!/usr/bin/env node
// Turn scan results into the inventory.
//   draft   scan.json -> inventory.next.json, a starting point to curate
//   list    print the draft as a compact table, to read instead of the raw JSON
//   curate  apply curation.json (drop, fold, set, add) to the draft
//   apply  inventory.next.json -> inventory.json, with IDs that stay the same from round to round
//   captures  pictures the user added for parts that could not be captured -> screenshots/ and inventory.json
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { TOKEN_GROUPS, checkFormat, exists, fail, nowIso, parseArgs, readJson, resolveRoot, writeJson } from './lib/common.mjs';
import { DOCS, readDoc, updateDoc } from './lib/docs.mjs';
import { snapshot } from './lib/history.mjs';

const HELP = `Usage: node inventory.mjs <draft|list|curate|apply|captures> [options]

  draft     read scan.json and write inventory.next.json for curation
    --all          include groups that were left out in an earlier round
  list      print the draft (or, without a draft, the inventory) as a table
    --kind <Kind>  only this kind
    --status <s>   only new | known | changed | carried
    --values       list the values (colors, sizes, ...) instead of the parts
  curate    apply the changes described in curation.json to the draft
    --with <file>  the curation file (default: <root>/curation.json)
  apply     give every entry its ID and write inventory.json
    --from <file>  the curated draft (default: <root>/inventory.next.json)
    --keep-draft   do not delete the draft afterwards
  captures  take the pictures the user added in the review page into the inventory

  --root <dir>   workspace folder (default: .local/ui-unify)
`;

const args = parseArgs(process.argv.slice(2));
const command = args._[0];
if (args.help || !command) {
  process.stdout.write(HELP);
  process.exit(args.help ? 0 : 1);
}
const root = resolveRoot(args);
await checkFormat(root);
const file = (name) => path.join(root, name);

const pascal = (text) =>
  String(text)
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('');
const kebab = (text) =>
  String(text)
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
const usage = (entry) => entry.usageCount ?? entry.renderedCount ?? 0;
const sameTarget = (a, b) =>
  Boolean(a.capture?.selector) && a.capture.selector === b.capture?.selector && a.capture.screen === b.capture?.screen;
const isSet = (v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);
const union = (a, b) => [...new Set([...(a || []), ...(b || [])])];

/** What was seen of a folded look counts for the item it was folded into. */
function addSightings(parent, renderedCount, urls) {
  if (typeof renderedCount === 'number') parent.renderedCount = (parent.renderedCount || 0) + renderedCount;
  parent.urls = union(parent.urls, urls);
}

// ---- draft -----------------------------------------------------------------------

async function draft() {
  if (!(await exists(file('scan.json')))) fail('No scan.json. Run: node capture.mjs scan');
  const scan = await readJson(file('scan.json'));
  const prev = await readJson(file('inventory.json'), null);
  const screenUrl = new Map(scan.screens.map((s) => [s.id, s.url]));
  const ignored = new Set(args.all ? [] : prev?.ignoredHashes || []);
  // Looks that were folded into another item as one of its states, and the item that holds each.
  const foldedInto = new Map((prev?.items || []).flatMap((item) => (item.variantHashes || []).map((hash) => [hash, item.id])));
  const foldedSeen = [];

  const prevTokens = new Map();
  for (const group of TOKEN_GROUPS) {
    for (const t of prev?.tokens?.[group] || []) prevTokens.set(`${group}|${t.property || ''}|${t.value}`, t);
  }
  const tokens = {};
  for (const group of TOKEN_GROUPS) {
    tokens[group] = (scan.tokens[group] || []).map((t) => {
      const known = prevTokens.get(`${group}|${t.property || ''}|${t.value}`);
      const entry = {
        ...(t.property ? { property: t.property } : {}),
        value: t.value,
        usageCount: known?.usageCount ?? null,
        renderedCount: t.renderedCount,
        countNote: known?.countNote ?? '',
        ...(Object.keys(t.roles || {}).length ? { roles: t.roles } : {}),
        ...(t.sample?.text ? { sample: t.sample.text } : {}),
        ...(t.similarTo?.length ? { similarTo: t.similarTo } : {}),
        suggestion: known?.suggestion ?? null,
      };
      return entry;
    });
  }

  const prevByHash = new Map();
  for (const item of prev?.items || []) if (item.styleHash && !prevByHash.has(item.styleHash)) prevByHash.set(item.styleHash, item);
  const matchedPrev = new Set();
  const items = [];
  let skipped = 0;
  const skippedKeys = [];

  // Several screen entries can share one address (a page and its dialog).
  const urlsOf = (cluster) => [...new Set(Object.keys(cluster.perScreen).map((id) => screenUrl.get(id)).filter(Boolean))];
  const fromPrev = (known, cluster, status) => {
    const { screenshots, captureStatus, captureNote, stateNotes, prevStyleHash, ...kept } = known;
    return {
      ...kept,
      styleHash: cluster.styleHash,
      renderedCount: cluster.renderedCount,
      urls: urlsOf(cluster),
      capture: { ...(known.capture || {}), screen: cluster.samples[0].screen, selector: cluster.samples[0].selector },
      hints: hintsOf(cluster, status),
    };
  };
  const hintsOf = (cluster, status) => ({
    status,
    thumbnail: cluster.thumbnail,
    sampleText: cluster.samples[0]?.text || '',
    tags: cluster.tags,
    classes: cluster.classes,
    size: cluster.size,
    inlineStyle: cluster.samples.some((s) => s.inlineStyle),
    near: cluster.near,
    otherSamples: cluster.samples.slice(1).map((s) => ({ screen: s.screen, selector: s.selector })),
  });

  for (const cluster of scan.clusters) {
    if (!cluster.samples.length) continue;
    const known = prevByHash.get(cluster.styleHash);
    if (known && !matchedPrev.has(known.id)) {
      matchedPrev.add(known.id);
      items.push(fromPrev(known, cluster, 'known'));
      continue;
    }
    if (ignored.has(cluster.styleHash) || foldedInto.has(cluster.styleHash)) {
      skipped++;
      skippedKeys.push(cluster.key);
      if (foldedInto.has(cluster.styleHash)) foldedSeen.push(cluster);
      continue;
    }
    // Same place on the same screen as a known item whose look no longer matches: it changed.
    const moved = (prev?.items || []).find(
      (p) => !matchedPrev.has(p.id) && !scan.clusters.some((c) => c.styleHash === p.styleHash) && sameTarget(p, { capture: cluster.samples[0] }),
    );
    if (moved) {
      matchedPrev.add(moved.id);
      items.push(fromPrev(moved, cluster, 'changed'));
      continue;
    }
    items.push({
      draftKey: cluster.key,
      kind: pascal(cluster.kindGuess),
      level: 'component',
      name: '',
      ...(cluster.state !== 'default' ? { state: cluster.state } : {}),
      styleHash: cluster.styleHash,
      usageCount: null,
      renderedCount: cluster.renderedCount,
      countNote: '',
      files: [],
      urls: urlsOf(cluster),
      capture: { screen: cluster.samples[0].screen, selector: cluster.samples[0].selector },
      suggestion: null,
      hints: hintsOf(cluster, 'new'),
    });
  }
  // The count of an item found again starts over from its own group; put back what its folded looks add.
  for (const cluster of foldedSeen) {
    const owner = items.find((item) => item.id === foldedInto.get(cluster.styleHash));
    if (owner) addSightings(owner, cluster.renderedCount, urlsOf(cluster));
  }
  // Items from the last round that the scan did not find by look or by place.
  for (const item of prev?.items || []) {
    if (matchedPrev.has(item.id)) continue;
    const { screenshots, captureStatus, captureNote, stateNotes, ...kept } = item;
    items.push({ ...kept, hints: { status: 'carried', note: 'The scan did not find this. Check that it still exists; delete it if not.' } });
  }

  const next = {
    version: 1,
    draftOf: { scannedAt: scan.generatedAt, previousRound: prev?.round ?? 0 },
    coverage: {
      screensTotal: scan.coverage.screensTotal,
      screensCaptured: scan.coverage.screensCaptured,
      missed: scan.coverage.missed.map((m) => ({ url: m.url, reason: m.reason })),
    },
    screens: scan.screens.filter((s) => s.status === 'ok').map(({ id, name, url, screenshot }) => ({ id, name, url, screenshot })),
    kinds: prev?.kinds || {},
    // Keys used in an earlier curation file, and the IDs they became.
    keys: prev?.keys || {},
    curated: { dropped: skippedKeys, folded: {} },
    tokens,
    items,
  };
  await writeJson(file('inventory.next.json'), next);
  const count = (status) => items.filter((i) => i.hints?.status === status).length;
  process.stdout.write(
    `Wrote ${file('inventory.next.json')}\n` +
      `  items: ${items.length} (new ${count('new')}, known ${count('known')}, changed ${count('changed')}, carried ${count('carried')})` +
      `${skipped ? `, left out as before: ${skipped}` : ''}\n` +
      `Curate it (kinds, names, files, counts from a code search, suggestions), then run: node inventory.mjs apply\n`,
  );
}

// ---- apply -----------------------------------------------------------------------

function counterFrom(prev) {
  const counters = { ...(prev?.idCounters || {}) };
  const note = (id) => {
    const m = /^(.*)-(\d+)$/.exec(id || '');
    if (m) counters[m[1]] = Math.max(counters[m[1]] || 0, Number(m[2]));
  };
  for (const group of TOKEN_GROUPS) for (const t of prev?.tokens?.[group] || []) note(t.id);
  for (const item of prev?.items || []) note(item.id);
  return counters;
}

async function apply() {
  const draftFile = typeof args.from === 'string' ? path.resolve(args.from) : file('inventory.next.json');
  if (!(await exists(draftFile))) fail(`No draft at ${draftFile}. Run: node inventory.mjs draft`);
  const next = await readJson(draftFile);
  const prev = await readJson(file('inventory.json'), null);
  const scan = await readJson(file('scan.json'), null);

  const problems = [];
  const seenIds = new Set();
  (next.items || []).forEach((item, index) => {
    const label = item.id || item.draftKey || `items[${index}]`;
    if (!item.kind || !/^[A-Za-z][A-Za-z0-9]*$/.test(item.kind)) problems.push(`${label}: "kind" must be a word such as Button or DataTable`);
    if (item.id) {
      if (seenIds.has(item.id)) problems.push(`${label}: the same id appears twice`);
      seenIds.add(item.id);
    }
    if (item.level && !['component', 'composite', 'screen'].includes(item.level)) problems.push(`${label}: "level" must be component, composite or screen`);
  });
  if (problems.length) fail(`The draft has problems:\n  ${problems.join('\n  ')}`);

  const counters = counterFrom(prev);
  const newId = (prefix) => {
    counters[prefix] = (counters[prefix] || 0) + 1;
    return `${prefix}-${String(counters[prefix]).padStart(2, '0')}`;
  };

  // Tokens: the same value keeps its ID.
  const prevTokens = new Map();
  for (const group of TOKEN_GROUPS) {
    for (const t of prev?.tokens?.[group] || []) prevTokens.set(`${group}|${t.property || ''}|${t.value}`, t);
  }
  const tokens = {};
  const valueToId = {};
  for (const group of TOKEN_GROUPS) {
    const list = [...(next.tokens?.[group] || [])].sort((a, b) => usage(b) - usage(a));
    valueToId[group] = new Map();
    tokens[group] = list.map((t) => {
      const known = prevTokens.get(`${group}|${t.property || ''}|${t.value}`);
      const id = known?.id || newId(group);
      valueToId[group].set(t.value, id);
      return { id, ...t };
    });
  }
  for (const group of TOKEN_GROUPS) {
    for (const t of tokens[group]) {
      if (!Array.isArray(t.similarTo)) continue;
      const similarity = {};
      const ids = [];
      for (const other of t.similarTo) {
        const value = typeof other === 'string' ? other : other.value;
        const id = valueToId[group].get(value) || (tokens[group].some((x) => x.id === value) ? value : null);
        if (!id || id === t.id) continue;
        ids.push(id);
        if (typeof other === 'object' && other.distance !== undefined) similarity[id] = other.distance;
      }
      t.similarTo = ids;
      if (Object.keys(similarity).length) t.similarity = similarity;
      else delete t.similarity;
    }
  }

  // Items: keep the ID when it is the same thing as before.
  const prevItems = prev?.items || [];
  const prevById = new Map(prevItems.map((p) => [p.id, p]));
  const taken = new Set();
  const pairs = new Map(); // draft item -> previous item
  const claim = (item, candidate) => {
    if (!candidate || taken.has(candidate.id)) return false;
    taken.add(candidate.id);
    pairs.set(item, candidate);
    return true;
  };
  const draftItems = next.items || [];
  for (const item of draftItems) if (item.id) claim(item, prevById.get(item.id));
  const rules = [
    (item, p) => p.kind === item.kind && isSet(item.styleHash) && p.styleHash === item.styleHash && sameTarget(p, item),
    (item, p) => p.kind === item.kind && isSet(item.styleHash) && p.styleHash === item.styleHash,
    (item, p) => p.kind === item.kind && sameTarget(p, item),
    (item, p) => p.kind === item.kind && isSet(item.name) && p.name === item.name,
  ];
  for (const rule of rules) {
    for (const item of draftItems) {
      if (pairs.has(item)) continue;
      claim(item, prevItems.find((p) => !taken.has(p.id) && rule(item, p)));
    }
  }
  // Same look under a different kind: it was reclassified. New ID, but the decision moves with it.
  const reclassified = new Map(); // old id -> draft item
  for (const item of draftItems) {
    if (pairs.has(item) || !isSet(item.styleHash)) continue;
    const old = prevItems.find((p) => !taken.has(p.id) && p.styleHash === item.styleHash);
    if (old) {
      taken.add(old.id);
      reclassified.set(old.id, item);
    }
  }

  const keyToId = new Map();
  const changed = [];
  const fresh = [];
  const INHERIT = ['name', 'level', 'usageCount', 'countNote', 'files', 'suggestion', 'overlaps', 'screenshots', 'stateNotes', 'captureStatus', 'notes'];
  const ordered = [...draftItems].sort((a, b) => usage(b) - usage(a));
  const result = new Map();
  for (const item of ordered) {
    const { draftKey, hints, id: _draftId, ...rest } = item;
    const known = pairs.get(item);
    let id;
    if (known && kebab(known.kind) === kebab(item.kind)) {
      id = known.id;
      for (const key of INHERIT) if (!isSet(rest[key]) && isSet(known[key])) rest[key] = known[key];
      if (isSet(known.styleHash)) {
        if (isSet(rest.styleHash) && rest.styleHash !== known.styleHash) changed.push(id);
        else if (!isSet(rest.styleHash)) rest.prevStyleHash = known.styleHash;
      }
    } else {
      if (known) reclassified.set(known.id, item); // explicit id reused under another kind
      id = newId(kebab(item.kind));
      fresh.push(id);
    }
    rest.level ||= 'component';
    rest.files ||= [];
    rest.urls ||= [];
    result.set(item, { id, ...rest });
    if (draftKey) keyToId.set(draftKey, id);
  }
  const movedIds = new Map();
  for (const [oldId, item] of reclassified) movedIds.set(oldId, result.get(item).id);

  const earlierKeys = prev?.keys || {};
  const mapRef = (ref) => keyToId.get(ref) || movedIds.get(ref) || movedIds.get(earlierKeys[ref]) || earlierKeys[ref] || ref;
  const items = draftItems.map((item) => {
    const entry = result.get(item);
    if (entry.suggestion?.mergeInto) entry.suggestion = { ...entry.suggestion, mergeInto: mapRef(entry.suggestion.mergeInto) };
    if (Array.isArray(entry.overlaps)) entry.overlaps = entry.overlaps.map(mapRef);
    return entry;
  });
  items.sort((a, b) => a.kind.localeCompare(b.kind) || usage(b) - usage(a) || a.id.localeCompare(b.id));
  for (const group of TOKEN_GROUPS) {
    for (const t of tokens[group]) {
      if (t.suggestion?.mergeInto) t.suggestion = { ...t.suggestion, mergeInto: valueToId[group].get(t.suggestion.mergeInto) || t.suggestion.mergeInto };
    }
  }

  // Looks seen by the scan that the curated list leaves out: remember them, so the next draft stays quiet.
  const keptHashes = new Set(items.flatMap((i) => [i.styleHash, ...(i.variantHashes || [])]).filter(Boolean));
  const ignoredHashes = new Set(prev?.ignoredHashes || []);
  for (const cluster of scan?.clusters || []) if (!keptHashes.has(cluster.styleHash)) ignoredHashes.add(cluster.styleHash);
  for (const hash of keptHashes) ignoredHashes.delete(hash);

  const allIds = new Set([...items.map((i) => i.id), ...TOKEN_GROUPS.flatMap((g) => tokens[g].map((t) => t.id))]);
  const prevIds = [...prevItems.map((p) => p.id), ...TOKEN_GROUPS.flatMap((g) => (prev?.tokens?.[g] || []).map((t) => t.id))];
  const gone = prevIds.filter((id) => !allIds.has(id) && !movedIds.has(id));

  if (prev) await snapshot(root, 'inventory', { note: `Before inventory round ${(prev.round || 0) + 1}.` });

  const keyMap = { ...earlierKeys };
  for (const [key, id] of Object.entries(keyMap)) if (movedIds.has(id)) keyMap[key] = movedIds.get(id);
  for (const [key, id] of keyToId) keyMap[key] = id;
  const { draftOf, curated, keys: _keys, ...head } = next;
  const inventory = {
    ...head,
    version: 1,
    round: (prev?.round || 0) + 1,
    generatedAt: nowIso(),
    idCounters: counters,
    kinds: { ...(prev?.kinds || {}), ...(next.kinds || {}) },
    tokens,
    items,
    ignoredHashes: [...ignoredHashes].sort(),
    keys: keyMap,
  };
  await writeJson(file('inventory.json'), inventory);

  if (await exists(file(DOCS.decisions.file)) || prev) {
    await updateDoc(root, 'decisions', (doc) => {
      doc.inventoryRound = inventory.round;
      doc.items ||= {};
      for (const [oldId, id] of movedIds) {
        if (doc.items[oldId]) doc.items[id] = doc.items[oldId];
        delete doc.items[oldId];
        for (const entry of Object.values(doc.items)) if (entry?.mergeInto === oldId) entry.mergeInto = id;
      }
      for (const id of gone) {
        if (!doc.items[id]) continue;
        doc.removed ||= {};
        doc.removed[id] = doc.items[id];
        delete doc.items[id];
      }
      doc.needsReview ||= {};
      for (const id of changed) {
        const previous = doc.items[id];
        if (!previous?.action) continue;
        doc.needsReview[id] = { reason: 'look-changed', previous };
        doc.items[id] = { ...previous, action: null };
      }
    });
  }
  const uncounted = items.filter((i) => (i.usageCount === null || i.usageCount === undefined) && !i.countNote).map((i) => i.id);
  const clashes = clashingSuggestions([...TOKEN_GROUPS.flatMap((g) => tokens[g]), ...items].map((e) => ({ name: e.id, keys: [e.id], suggestion: e.suggestion })));
  // With contradictions the draft stays, so that the curation can be corrected and applied again.
  const keepDraft = args['keep-draft'] || clashes.length > 0;
  if (!keepDraft && draftFile === file('inventory.next.json')) await fs.rm(draftFile);
  process.stdout.write(
    (uncounted.length ? `Note: ${uncounted.length} part(s) have no count from a code search and no note saying why (${uncounted.join(', ')}).\n` : '') +
    (clashes.length ? `Suggestions that contradict each other (${clashes.length}); fix them in curation.json, then run curate and apply again, before the user sees them (the draft is kept for that):\n${clashes.map((c) => `  - ${c}`).join('\n')}\n` : '') +
    `Wrote ${file('inventory.json')} (round ${inventory.round})\n` +
      `  items: ${items.length}, values: ${TOKEN_GROUPS.map((g) => tokens[g].length).reduce((a, b) => a + b, 0)}\n` +
      (prev
        ? `  new: ${fresh.length}${fresh.length ? ` (${fresh.join(', ')})` : ''}\n` +
          `  look changed, back to undecided: ${changed.length}${changed.length ? ` (${changed.join(', ')})` : ''}\n` +
          `  renamed by kind: ${movedIds.size}${movedIds.size ? ` (${[...movedIds].map(([a, b]) => `${a} -> ${b}`).join(', ')})` : ''}\n` +
          `  gone: ${gone.length}${gone.length ? ` (${gone.join(', ')})` : ''}\n`
        : '') +
      `Next: node capture.mjs shoot\n`,
  );
}

/**
 * Suggestions that cannot all be taken: the user may accept every one of them with a single click.
 * Each entry is { name, keys, suggestion }; a suggested merge names one of the keys of its target.
 */
function clashingSuggestions(list) {
  const byKey = new Map(list.flatMap((entry) => entry.keys.filter(Boolean).map((key) => [key, entry])));
  const clashes = [];
  for (const entry of list) {
    const target = entry.suggestion?.action === 'merge' ? entry.suggestion.mergeInto : '';
    if (!target) continue;
    const other = byKey.get(target);
    if (!other) clashes.push(`${entry.name} is suggested into ${target}, which is not in the inventory`);
    else if (other.suggestion?.action === 'exception') clashes.push(`${entry.name} is suggested into ${other.name}, which you suggest as an exception`);
    else if (other.suggestion?.action === 'merge') clashes.push(`${entry.name} is suggested into ${other.name}, which you suggest ${other.suggestion.mergeInto ? `into ${other.suggestion.mergeInto}` : 'to retire'}; point it at what stays`);
  }
  return clashes;
}

// ---- list ------------------------------------------------------------------------

async function list() {
  const source = (await exists(file('inventory.next.json'))) ? 'inventory.next.json' : 'inventory.json';
  if (!(await exists(file(source)))) fail('Nothing to list yet. Run: node inventory.mjs draft');
  const doc = await readJson(file(source));
  const cut = (text, n) => (String(text).length > n ? `${String(text).slice(0, n - 1)}~` : String(text));
  const rows = [];
  if (args.values) {
    rows.push(['group', 'id / value', 'on screen', 'in code', 'similar to', 'suggestion']);
    for (const group of TOKEN_GROUPS) {
      for (const t of doc.tokens?.[group] || []) {
        const similar = (t.similarTo || []).slice(0, 3).map((o) => (typeof o === 'string' ? o : `${o.value} (${o.distance})`)).join(', ');
        const suggestion = t.suggestion ? `${t.suggestion.action}${t.suggestion.mergeInto ? ` -> ${t.suggestion.mergeInto}` : ''}` : '';
        rows.push([group, cut(t.id ? `${t.id} ${t.value}` : t.value, 44), t.renderedCount ?? '', t.usageCount ?? '', similar, suggestion]);
      }
    }
  } else {
    rows.push(['key', 'kind', 'status', 'seen', 'size', 'classes', 'text', 'near', 'suggestion']);
    for (const item of doc.items || []) {
      if (typeof args.kind === 'string' && item.kind !== args.kind) continue;
      if (typeof args.status === 'string' && item.hints?.status !== args.status) continue;
      const h = item.hints || {};
      rows.push([
        item.id || item.draftKey || '(added)',
        item.kind + (item.state ? ` (${item.state})` : ''),
        h.status || '',
        item.renderedCount ?? '',
        h.size ? `${h.size.width}x${h.size.height}` : '',
        cut(Object.keys(h.classes || {}).join('.'), 28),
        cut(item.name || h.sampleText || '', 24),
        cut((h.near || []).map((n) => n.key).join(' '), 40),
        item.suggestion ? `${item.suggestion.action}${item.suggestion.mergeInto ? ` -> ${item.suggestion.mergeInto}` : ''}` : '',
      ]);
    }
  }
  const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => String(row[column]).length)));
  process.stdout.write(`${source}\n${rows.map((row) => row.map((cell, i) => String(cell).padEnd(widths[i])).join('  ').trimEnd()).join('\n')}\n`);
}

// ---- curate ----------------------------------------------------------------------

async function curate() {
  const draftFile = file('inventory.next.json');
  if (!(await exists(draftFile))) fail('No draft to curate. Run: node inventory.mjs draft');
  const planFile = typeof args.with === 'string' ? path.resolve(args.with) : file('curation.json');
  if (!(await exists(planFile))) fail(`No curation file at ${planFile}.`);
  const draftDoc = await readJson(draftFile);
  const plan = await readJson(planFile);
  const known = new Set(['kinds', 'drop', 'fold', 'set', 'values', 'add']);
  const unknownKeys = Object.keys(plan).filter((k) => !known.has(k));
  if (unknownKeys.length) fail(`curation.json: unknown section(s) ${unknownKeys.join(', ')}. Sections are: ${[...known].join(', ')}.`);

  const keyOf = (item) => item.id || item.draftKey;
  const earlier = draftDoc.keys || {};
  const find = (key) => draftDoc.items.find((item) => item.id === key || item.draftKey === key || (earlier[key] && item.id === earlier[key]));
  // What an earlier run already removed, so running again stays quiet.
  const done = (draftDoc.curated ||= { dropped: [], folded: {} });
  const missing = [];
  const counts = { added: 0, set: 0, folded: 0, dropped: 0, values: 0 };

  draftDoc.kinds = { ...(draftDoc.kinds || {}), ...(plan.kinds || {}) };

  for (const extra of plan.add || []) {
    const { key, ...item } = extra;
    if (!item.kind) fail(`curation.json: an item under "add" has no "kind" (${JSON.stringify(extra).slice(0, 80)}).`);
    const draftKey = key || `added-${item.kind}-${item.name || draftDoc.items.length}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    const existing = find(draftKey);
    // An item added in an earlier round keeps what it has; only the given fields change.
    if (existing) Object.assign(existing, item);
    else draftDoc.items.push({ draftKey, level: 'component', usageCount: null, countNote: '', files: [], urls: [], suggestion: null, ...item, hints: { status: 'added' } });
    counts.added++;
  }
  for (const [key, fields] of Object.entries(plan.set || {})) {
    const item = find(key);
    if (!item) {
      // Folded or dropped by an earlier run of the same file: nothing left to change, and nothing to report.
      if (!(key in done.folded) && !done.dropped.includes(key)) missing.push(`set: ${key}`);
      continue;
    }
    const { id, draftKey, hints, ...allowed } = fields;
    Object.assign(item, allowed);
    counts.set++;
  }
  for (const [stateKey, parentKey] of Object.entries(plan.fold || {})) {
    const parent = find(parentKey);
    const state = find(stateKey);
    if (!state) {
      if (done.folded[stateKey] !== parentKey && !done.dropped.includes(stateKey)) missing.push(`fold: ${stateKey}`);
      continue;
    }
    if (!parent) {
      missing.push(`fold into: ${parentKey}`);
      continue;
    }
    parent.variantHashes = union(parent.variantHashes, [...(state.variantHashes || []), ...(state.styleHash ? [state.styleHash] : [])]);
    // The folded group is still on the screens: its sightings and places move to the parent.
    addSightings(parent, state.renderedCount, state.urls);
    parent.files = union(parent.files, state.files);
    // The count from the code is not added up: it is set by hand, and a second run could not repeat the sum.
    for (const key of ['tags', 'classes']) {
      if (!parent.hints?.[key] || !state.hints?.[key]) continue;
      for (const [name, n] of Object.entries(state.hints[key])) parent.hints[key][name] = (parent.hints[key][name] || 0) + n;
    }
    draftDoc.items = draftDoc.items.filter((item) => item !== state);
    done.folded[stateKey] = parentKey;
    counts.folded++;
  }
  for (const key of plan.drop || []) {
    const item = find(key);
    if (!item) {
      if (!done.dropped.includes(key)) missing.push(`drop: ${key}`);
      continue;
    }
    draftDoc.items = draftDoc.items.filter((other) => other !== item);
    done.dropped.push(key);
    counts.dropped++;
  }
  for (const [group, changes] of Object.entries(plan.values || {})) {
    if (!TOKEN_GROUPS.includes(group)) fail(`curation.json: "values" has no group "${group}". Groups are: ${TOKEN_GROUPS.join(', ')}.`);
    for (const [value, fields] of Object.entries(changes)) {
      const token = (draftDoc.tokens?.[group] || []).find((t) => t.value === value || t.id === value);
      if (!token) {
        missing.push(`values.${group}: ${value}`);
        continue;
      }
      const { id, value: _value, ...allowed } = fields;
      Object.assign(token, allowed);
      counts.values++;
    }
  }
  // References must point at something that is still there.
  const keys = new Set(draftDoc.items.flatMap((item) => [item.id, item.draftKey]).filter(Boolean));
  const resolves = (ref) => keys.has(ref) || (earlier[ref] && keys.has(earlier[ref]));
  for (const item of draftDoc.items) {
    const target = item.suggestion?.mergeInto;
    if (target && !resolves(target)) missing.push(`${keyOf(item)}: suggestion.mergeInto -> ${target}`);
    for (const other of item.overlaps || []) if (!resolves(other)) missing.push(`${keyOf(item)}: overlaps -> ${other}`);
  }

  // What `apply` would report as well: better found while the draft is still open.
  // Group by group: a value is addressed by its text, and "8px" is a spacing step and a corner radius at once.
  const clashes = [
    ...TOKEN_GROUPS.map((group) => (draftDoc.tokens?.[group] || []).map((token) => ({ name: token.value, keys: [token.value, token.id], suggestion: token.suggestion }))),
    draftDoc.items.map((item) => ({ name: keyOf(item), keys: [item.id, item.draftKey, ...Object.keys(earlier).filter((key) => earlier[key] === item.id)], suggestion: item.suggestion })),
  ]
    .flatMap((list) => clashingSuggestions(list))
    .filter((line) => !/which is not in the inventory$/.test(line));

  await writeJson(draftFile, draftDoc);
  process.stdout.write(
    `Curated ${draftFile}\n  added ${counts.added}, changed ${counts.set}, folded ${counts.folded}, dropped ${counts.dropped}, values changed ${counts.values}\n` +
      `  parts now: ${draftDoc.items.length}\n` +
      (missing.length ? `Not found (check the keys with: node inventory.mjs list):\n  ${missing.join('\n  ')}\n` : '') +
      (clashes.length ? `Suggestions that contradict each other (${clashes.length}); the user can take all of them with one click, so fix them in curation.json and run curate again:\n  - ${clashes.join('\n  - ')}\n` : ''),
  );
  if (missing.length) process.exitCode = 2;
}

// ---- captures --------------------------------------------------------------------

async function captures() {
  if (!(await exists(file('inventory.json')))) fail('No inventory.json yet.');
  const inventory = await readJson(file('inventory.json'));
  const decisions = await readDoc(root, 'decisions');
  const added = [];
  for (const capture of decisions.captures || []) {
    const item = (inventory.items || []).find((i) => i.id === capture.itemId);
    if (!item || !capture.file || !(await exists(file(capture.file)))) continue;
    item.userCaptures ||= [];
    if (item.userCaptures.some((u) => u.source === capture.file)) continue;
    const target = `screenshots/${item.id}-user-${item.userCaptures.length + 1}${path.extname(capture.file)}`;
    await fs.mkdir(file('screenshots'), { recursive: true });
    await fs.copyFile(file(capture.file), file(target));
    item.userCaptures.push({ source: capture.file, file: target, note: capture.note || '' });
    if (!item.screenshots?.element) {
      item.screenshots = { element: target, context: null, states: {} };
      item.captureStatus = 'user';
      item.captureNote = 'Picture supplied by the user.';
    }
    added.push(`${item.id} <- ${capture.file}`);
  }
  if (added.length) await writeJson(file('inventory.json'), inventory);
  process.stdout.write(added.length ? `Added ${added.length} picture(s):\n  ${added.join('\n  ')}\n` : 'No new pictures from the user.\n');
}

if (command === 'draft') await draft();
else if (command === 'list') await list();
else if (command === 'curate') await curate();
else if (command === 'apply') await apply();
else if (command === 'captures') await captures();
else fail(`Unknown command "${command}".\n\n${HELP}`);
