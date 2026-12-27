#!/usr/bin/env node
// Where the work stands: the stage, what is decided, what contradicts, what waits
// for an answer. Run this first when picking the work up again.
import http from 'node:http';
import path from 'node:path';
import { ACTIONS, STAGES, VERDICTS, allEntries, checkFormat, exists, fail, nowIso, parseArgs, readJson, resolveRoot, writeJson } from './lib/common.mjs';
import { readDoc } from './lib/docs.mjs';

const HELP = `Usage: node status.mjs [--json] [--root <dir>]
       node status.mjs --set-stage <1-8> [--next <text>] [--note <text>] [--save-mode server|export] [--confirmed]

Without options, prints a summary. With --set-stage (or --next / --note alone), records progress in state.json.
Stages: ${STAGES.map((s, i) => `${i + 1} ${s}`).join(', ')}
`;

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  process.stdout.write(HELP);
  process.exit(0);
}
const root = resolveRoot(args);
await checkFormat(root);
// Notes are stamped in universal time; shown by the calendar of whoever reads them, they match what the user remembers.
const localDay = (at) => {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? String(at || '').slice(0, 10) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const stateFile = path.join(root, 'state.json');
if (!(await exists(stateFile))) fail(`No workspace at ${root}. Start with: node init.mjs`);
const state = await readJson(stateFile);

// ---- record progress -------------------------------------------------------------
if (args['set-stage'] || args.next || args.note || args['save-mode'] || args.confirmed) {
  if (args['set-stage']) {
    const stage = Number(args['set-stage']);
    if (!Number.isInteger(stage) || stage < 1 || stage > STAGES.length) fail(`--set-stage takes a number from 1 to ${STAGES.length}.`);
    state.stage = stage;
    state.stageName = STAGES[stage - 1];
  }
  if (typeof args.next === 'string') state.next = args.next;
  if (typeof args['save-mode'] === 'string') state.saveMode = args['save-mode'] === 'export' ? 'export' : 'server';
  if (args.confirmed) state.confirmed = true;
  state.log ||= [];
  state.log.push({ at: nowIso(), stage: state.stage, note: typeof args.note === 'string' ? args.note : `Stage ${state.stage}: ${state.stageName}.` });
  state.updatedAt = nowIso();
  await writeJson(stateFile, state);
  process.stdout.write(`Recorded: stage ${state.stage} (${state.stageName}).${state.next ? ` Next: ${state.next}` : ''}\n`);
  process.exit(0);
}

// ---- gather ------------------------------------------------------------------------
const inventory = await readJson(path.join(root, 'inventory.json'), null);
const decisions = await readDoc(root, 'decisions');
const feedback = await readDoc(root, 'feedback');
const proposals = await readJson(path.join(root, 'proposals.json'), { items: {} });
// The info file outlives a server that was killed or lost in a restart, so ask it.
const serverFile = await readJson(path.join(root, 'tools', 'server.json'), null);
const serverInfo =
  serverFile &&
  (await new Promise((resolve) => {
    const request = http.get({ host: '127.0.0.1', port: serverFile.port, path: '/api/meta', timeout: 1500 }, (response) => {
      response.resume();
      resolve(response.statusCode === 401 || response.statusCode === 200);
    });
    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve(false));
  }))
    ? serverFile
    : null;

const entries = inventory ? allEntries(inventory) : [];
const byId = new Map(entries.map((e) => [e.id, e]));
const tally = Object.fromEntries([...ACTIONS, 'undecided'].map((a) => [a, 0]));
const problems = [];
const questions = [];

const undecided = [];
for (const { id } of entries) {
  const action = decisions.items?.[id]?.action;
  // An answer this skill does not know (a hand-edited or damaged file) is no decision.
  const known = ACTIONS.includes(action) ? action : 'undecided';
  tally[known]++;
  if (known === 'undecided') undecided.push(id);
}
for (const [id, d] of Object.entries(decisions.items || {})) {
  if (!d?.action) continue;
  if (!ACTIONS.includes(d.action)) {
    problems.push(`${id}: unknown answer "${String(d.action).slice(0, 40)}" (one of: ${ACTIONS.join(', ')})`);
    continue;
  }
  const self = byId.get(id);
  if (!self) {
    problems.push(`${id}: decided, but not in the inventory`);
    continue;
  }
  if (d.action === 'merge' && d.mergeInto) {
    const target = byId.get(d.mergeInto);
    const targetAction = decisions.items[d.mergeInto]?.action || null;
    if (d.mergeInto === id) problems.push(`${id}: merges into itself`);
    else if (!target) problems.push(`${id}: merges into ${d.mergeInto}, which does not exist`);
    else if (target.token !== self.token || target.group !== self.group && self.token) problems.push(`${id}: merges into ${d.mergeInto}, which is a different kind of thing`);
    else if (targetAction === 'exception') problems.push(`${id}: merges into ${d.mergeInto}, which is an exception`);
    else if (targetAction === 'merge') {
      // Follow the chain to see where it ends.
      const seen = new Set([id]);
      let cursor = d.mergeInto;
      while (cursor && decisions.items[cursor]?.action === 'merge' && !seen.has(cursor)) {
        seen.add(cursor);
        cursor = decisions.items[cursor].mergeInto;
      }
      if (cursor && seen.has(cursor)) problems.push(`${id}: merge targets form a loop (${[...seen].join(' -> ')} -> ${cursor})`);
      else if (!cursor) problems.push(`${id}: merges into ${d.mergeInto}, which is being retired`);
      else problems.push(`${id}: merges into ${d.mergeInto}, which itself merges into ${cursor}; point it at ${cursor}`);
    } else if (!targetAction) questions.push(`${id}: merges into ${d.mergeInto}, which is still undecided`);
  }
  if (d.action === 'merge' && !d.mergeInto) {
    // The page writes "retire": true when the user presses "Retire it". Without it the answer is half given.
    if (!d.retire) questions.push(`${id}: "merge / retire" with neither a target nor "retire": true; ask which was meant`);
    else if ((self.entry.usageCount ?? self.entry.renderedCount ?? 0) > 0) questions.push(`${id}: retired while still in use; ask what replaces it`);
  }
  const hasInput = Boolean(d.note || d.request || d.references?.length || d.urls?.length);
  if (d.action === 'adjust' && !hasInput) questions.push(`${id}: "adjust" without saying what to change`);
  if (d.action === 'redesign' && !hasInput && !d.auto) questions.push(`${id}: "redesign" without a request; ask, or confirm it is left to you`);
}
if (inventory && !decisions.direction) questions.push('The overall direction (keep / renew) is not chosen yet.');

for (const [id, answer] of Object.entries(feedback.items || {})) {
  if (answer?.verdict && !VERDICTS.includes(answer.verdict)) problems.push(`${id}: unknown answer "${String(answer.verdict).slice(0, 40)}" to the proposals (one of: ${VERDICTS.join(', ')})`);
}

// What earlier sessions wrote down with --note. The lines the scripts write by themselves say nothing new.
const notes = (state.log || []).filter((entry) => entry?.note && !/^(Stage \d+: \w+|Workspace created)\.$/.test(entry.note)).map(({ at, stage, note }) => ({ at, stage, note }));

const needsReview = Object.keys(decisions.needsReview || {});
// Pictures the user attached to a request or a note: each has to be opened and looked at.
const referencePictures = [
  ...Object.entries(decisions.items || {}).map(([id, d]) => ({ id, pictures: d?.references?.length || 0 })),
  ...(decisions.additions || []).map((a) => ({ id: `part to add "${a?.name || '?'}"`, pictures: a?.references?.length || 0 })),
  ...(decisions.inventoryNotes || []).map((n, i) => ({ id: `inventory note ${i + 1}`, pictures: n?.references?.length || 0 })),
].filter((r) => r.pictures);
const redesign = Object.entries(decisions.items || {}).filter(([, d]) => d?.action === 'redesign').map(([id]) => id);
const proposalItems = Object.entries(proposals.items || {}).map(([id, p]) => {
  const latest = p.rounds?.[p.rounds.length - 1];
  const answer = feedback.items?.[id];
  const current = answer && latest && answer.round === latest.round && answer.verdict ? answer : null;
  return {
    id,
    status: p.status || 'open',
    round: latest?.round ?? 0,
    answer: current ? { verdict: current.verdict, option: current.option ?? null, optionRound: current.optionRound ?? null, comment: current.comment || '', pictures: current.references?.length || 0 } : null,
    handled: Boolean(current && latest?.feedback),
  };
});
const waiting = redesign.filter((id) => !proposals.items?.[id]);

const summary = {
  root,
  stage: state.stage,
  stageName: state.stageName,
  next: state.next || '',
  confirmed: state.confirmed !== false,
  saveMode: state.saveMode || 'server',
  server: serverInfo ? { running: true, review: serverInfo.review, proposals: serverInfo.proposals } : { running: false },
  inventory: inventory
    ? { round: inventory.round, items: inventory.items?.length || 0, values: entries.filter((e) => e.token).length, coverage: inventory.coverage, notCaptured: (inventory.items || []).filter((i) => i.captureStatus === 'missed').map((i) => i.id) }
    : null,
  decisions: {
    revision: decisions.revision,
    direction: decisions.direction,
    tally,
    undecided,
    referencePictures,
    needsReview,
    additions: decisions.additions?.length || 0,
    inventoryNotes: decisions.inventoryNotes?.length || 0,
    captures: decisions.captures?.length || 0,
  },
  problems,
  questions,
  proposals: { items: proposalItems, redesignWithoutProposals: waiting },
  parts: state.parts || {},
  notes,
};

if (args.json) {
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  process.exit(0);
}

// ---- print --------------------------------------------------------------------------
const lines = [];
lines.push(`Stage ${summary.stage} of ${STAGES.length}: ${summary.stageName}${summary.confirmed ? '' : '  (started on your own initiative: confirm with the user before going on)'}`);
if (summary.next) lines.push(`Next: ${summary.next}`);
lines.push(`Workspace: ${root}`);
lines.push(
  summary.saveMode === 'export'
    ? 'Saving: by exported file (run import.mjs after the user puts the file in the workspace)'
    : `Saving: local server, ${summary.server.running ? `running\n  ${summary.server.review}\n  ${summary.server.proposals}` : 'not running (start serve.mjs before asking the user to open a page; earlier links are dead)'}`,
);
if (summary.inventory) {
  const c = summary.inventory.coverage;
  lines.push('', `Inventory round ${summary.inventory.round}: ${summary.inventory.items} parts, ${summary.inventory.values} values`);
  if (c) lines.push(`  screens captured: ${c.screensCaptured}/${c.screensTotal}${c.missed?.length ? ` (missed: ${c.missed.map((m) => `${m.url} ${m.reason}`).join('; ')})` : ''}`);
  const leftOut = (await readJson(path.join(root, 'config.json'), {})).notCaptured;
  if (Array.isArray(leftOut) && leftOut.length) lines.push(`  left out on purpose: ${leftOut.map((x) => `${x.name || x.url}${x.reason ? ` (${x.reason})` : ''}`).join('; ')}`);
  if (summary.inventory.notCaptured.length) lines.push(`  parts without a picture: ${summary.inventory.notCaptured.join(', ')}`);
  const sorted = entries.length - tally.undecided;
  lines.push('', sorted || decisions.direction ? `Decisions (revision ${decisions.revision}): direction ${decisions.direction || 'not chosen'}` : 'Decisions: the user has not sorted anything yet');
  lines.push(`  ${[...ACTIONS, 'undecided'].map((a) => `${a} ${tally[a]}`).join(', ')}`);
  // Named while they are few enough to chase one by one; --json always has the whole list.
  if (sorted && undecided.length && undecided.length <= 12) lines.push(`  still undecided: ${undecided.join(', ')}`);
  if (needsReview.length) lines.push(`  back to undecided because the look changed: ${needsReview.join(', ')}`);
  const extras = [`parts to add ${summary.decisions.additions}`, `notes about the inventory ${summary.decisions.inventoryNotes}`, `pictures supplied by the user ${summary.decisions.captures}`];
  lines.push(`  ${extras.join(', ')}`);
  if (referencePictures.length) lines.push(`  pictures attached to requests (open each one): ${referencePictures.map((r) => `${r.id} (${r.pictures})`).join(', ')}`);
} else {
  lines.push('', 'No inventory yet.');
}
if (problems.length) lines.push('', 'Contradictions to settle with the user:', ...problems.map((p) => `  - ${p}`));
if (questions.length) lines.push('', 'Worth asking:', ...questions.map((q) => `  - ${q}`));
if (proposalItems.length || waiting.length) {
  lines.push('', 'Proposals:');
  for (const item of proposalItems) {
    const answer = item.answer
      ? `answer: ${item.answer.verdict}${item.answer.option ? ` ${item.answer.optionRound ? `round ${item.answer.optionRound} ` : ''}${item.answer.option}` : ''}` +
        `${item.answer.comment ? ` "${item.answer.comment.slice(0, 80)}"` : ''}${item.answer.pictures ? ` (+${item.answer.pictures} pictures)` : ''}${item.handled ? ' [already handled]' : ' [new]'}`
      : 'no answer yet';
    lines.push(`  - ${item.id}: ${item.status}, round ${item.round}, ${answer}`);
  }
  if (waiting.length) lines.push(`  marked "redesign" but no proposals yet: ${waiting.join(', ')}`);
}
if (Object.keys(summary.parts).length) {
  lines.push('', 'Parts in progress:', ...Object.entries(summary.parts).map(([id, value]) => `  - ${id}: ${typeof value === 'string' ? value : JSON.stringify(value)}`));
}
if (notes.length) {
  const shown = notes.slice(-12);
  lines.push('', `Notes from earlier sessions${notes.length > shown.length ? ` (the last ${shown.length} of ${notes.length}; all are in state.json)` : ''}:`, ...shown.map((n) => `  - ${localDay(n.at)} (stage ${n.stage}): ${n.note}`));
}
process.stdout.write(`${lines.join('\n')}\n`);
