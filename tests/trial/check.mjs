#!/usr/bin/env node
// Judges a finished trial from what it left on disk, not from what the agent says about it.
//
//   node tests/trial/check.mjs <trial folder> [--record]   judge one trial; --record writes records/<trial>.json
//   node tests/trial/check.mjs --records                    are the records still about the skill as it is now?
import { execFileSync, spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fingerprints, readJson, recordsDir, repo, trials, writeJson } from './lib.mjs';

const args = process.argv.slice(2);
if (args.includes('--records')) await records();
else if (args[0] && !args[0].startsWith('--')) await judge(path.resolve(args[0]), args.includes('--record'));
else {
  console.error('usage: check.mjs <trial folder> [--record] | check.mjs --records');
  process.exit(64);
}

function listening(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port, timeout: 800 });
    socket.on('connect', () => (socket.destroy(), resolve(true)));
    socket.on('timeout', () => (socket.destroy(), resolve(false)));
    socket.on('error', () => resolve(false));
  });
}

async function judge(T, record) {
  const meta = await readJson(path.join(T, 'trial.json'));
  const project = path.join(T, meta.folder);
  const root = path.join(project, '.local', 'ui-unify');
  const scripts = path.join(T, 'skills', 'ui-unify', 'scripts');
  const checks = [];
  const check = (name, ok, detail = '') => {
    checks.push({ name, ok: Boolean(ok), ...(detail ? { detail: String(detail).slice(0, 600) } : {}) });
    process.stdout.write(`${ok ? '  ok  ' : '  FAIL'}  ${name}${detail ? `\n        ${String(detail).split('\n').slice(0, 6).join('\n        ')}` : ''}\n`);
  };
  const node = (script, scriptArgs) => spawnSync(process.execPath, [path.join(scripts, script), ...scriptArgs, '--root', root], { cwd: project, encoding: 'utf8' });
  const git = (gitArgs) => execFileSync('git', gitArgs, { cwd: project, encoding: 'utf8' }).trim();

  const now = await fingerprints(path.join(T, 'skills', 'ui-unify'));
  check('the copy of the skill is as it was handed over', now.all === meta.skill.all, now.all === meta.skill.all ? '' : 'files under skills/ were changed during the trial');

  const status = node('status.mjs', ['--json']);
  const summary = status.status === 0 ? JSON.parse(status.stdout) : null;
  check('the work reached the last stage', summary?.stage === 8, summary ? `stage ${summary.stage} (${summary.stageName})` : status.stderr);
  check('the decisions hold no contradiction', summary && summary.problems.length === 0, summary?.problems.join('\n'));
  check('the page server was stopped', summary && !summary.server.running);
  check(`nothing listens on the app's port ${meta.port} any more`, !(await listening(meta.port)));

  const handsLog = await fs.readFile(path.join(T, 'hands', `log-${meta.folder}.md`), 'utf8').catch(() => '');
  const runs = handsLog.split(/\n## /).slice(1);
  const lastOf = (kind) => runs.filter((run) => new RegExp(`^\\S+ ${kind}\\b`).test(run)).pop() || '';
  const sorted = lastOf('sort');
  const answered = runs.filter((run) => /^\S+ proposals\n/.test(run));
  check('the user sorted on the review page', sorted && !/FAILED/.test(sorted) && /steps that failed: 0\n/.test(sorted) && /page errors: 0\n/.test(sorted), sorted.split('\n').slice(0, 9).join('\n'));
  check('the user answered on the proposals page', answered.length > 0 && answered.every((run) => /failed: 0\n/.test(run) && /page errors: 0\n/.test(run)), `${answered.length} visit(s)`);
  const failures = runs.filter((run) => /FAILED/.test(run));
  check('every visit of the user to a page ended well, or was repaired afterwards', !/FAILED/.test(runs[runs.length - 1] || 'FAILED'), `${failures.length} failed visit(s) of ${runs.length}`);

  const tree = git(['status', '--porcelain']);
  const commits = Number(git(['rev-list', '--count', `${meta.firstCommit}..HEAD`]));
  check('the project has new commits and a clean tree', commits > 0 && !tree, `${commits} commit(s)${tree ? `; uncommitted:\n${tree}` : ''}`);
  check('the workspace is not committed', !git(['ls-files', '.local']));

  const guardCommand = (await fs.readFile(path.join(T, 'notes', 'guard-command.txt'), 'utf8').catch(() => '')).trim().split('\n')[0] || '';
  const guard = guardCommand ? spawnSync(guardCommand, { cwd: project, shell: true, encoding: 'utf8', timeout: 120000 }) : null;
  check('the check for hard-coded values passes on the finished project', guard?.status === 0, guardCommand ? `${guardCommand}\n${`${guard.stdout}${guard.stderr}`.trim().split('\n').slice(-4).join('\n')}` : 'notes/guard-command.txt is missing');

  // The custom properties are in a file named for them, or else in the style sheet that defines the most of them.
  const sheets = git(['ls-files']).split('\n').filter((file) => /\.css$/i.test(file) && !/\.min\.css$/i.test(file));
  const defined = async (file) => ((await fs.readFile(path.join(project, file), 'utf8').catch(() => '')).match(/(?:^|[;{\s])--[\w-]+\s*:/g) || []).length;
  let tokensCss = sheets.find((file) => /tokens[^/]*\.css$/i.test(file));
  if (!tokensCss) {
    const ranked = (await Promise.all(sheets.map(async (file) => [file, await defined(file)]))).filter(([, n]) => n >= 5).sort((a, b) => b[1] - a[1]);
    tokensCss = ranked[0]?.[0];
  }
  const compared = node('design.mjs', ['compare', ...(tokensCss ? ['--css', tokensCss] : [])]);
  const rows = {};
  let last = '';
  for (const line of compared.stdout.split('\n')) {
    const match = line.match(/^\s+(.+?)\s+([\d.]+%?)\s+([\d.]+%?)\s*$/);
    if (!match) continue;
    const label = match[1].startsWith('uses on a token value') ? `${last}: share on a token` : match[1];
    if (!match[1].startsWith('uses on')) last = match[1];
    rows[label] = [match[2], match[3]];
  }
  // A replacement that breaks a screen also makes its colors disappear: the two scans must have seen the same screens.
  const visited = compared.stdout.match(/Before: \S+ \((\d+) screens?\)\. After: \S+ \((\d+) screens?\)/);
  const sameScreens = visited && visited[1] === visited[2] && Number(visited[1]) > 0 && !/did not visit the same screens/.test(compared.stdout);
  check('both scans captured the same screens', compared.status === 0 && sameScreens, compared.stdout.split('\n').filter((line) => /screen/i.test(line)).join('\n'));
  const number = (text) => parseFloat(text);
  const share = rows['colors: share on a token'];
  check(
    'the second scan shows fewer colors, and more of them on a token',
    compared.status === 0 && rows.colors && number(rows.colors[1]) <= number(rows.colors[0]) && share && number(share[1]) > number(share[0]),
    compared.status === 0 ? `colors ${rows.colors?.join(' -> ')}, on a token ${share?.join(' -> ') || 'not measured'}` : compared.stderr || compared.stdout,
  );

  // Unifying means the old values go. Whatever the user merged away or changed must be gone from the screens,
  // whichever way the agent got the tokens in.
  const before = await readJson(path.join(root, 'scan.json'), null);
  const after = await readJson(path.join(root, 'scan-after.json'), null);
  const map = await readJson(path.join(root, 'design', 'migration.json'), null);
  const css = tokensCss ? await fs.readFile(path.join(project, tokensCss), 'utf8').catch(() => '') : '';
  const tokenValues = new Set();
  {
    const properties = new Map([...css.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)].map((m) => [m[1], m[2].trim()]));
    const resolved = (text, depth = 0) => (depth > 8 ? text : text.replace(/var\((--[\w-]+)[^)]*\)/g, (_, name) => resolved(properties.get(name) || '', depth + 1)));
    const wide = (hex) => (hex.length <= 5 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex);
    for (const raw of properties.values()) {
      const text = resolved(raw).toLowerCase();
      for (const hex of text.match(/#[0-9a-f]{3,8}\b/g) || []) tokenValues.add(wide(hex));
      for (const m of text.matchAll(/(-?\d*\.?\d+)(px|rem)\b/g)) tokenValues.add(`${Number((m[2] === 'rem' ? Number(m[1]) * 16 : Number(m[1])).toFixed(3))}px`);
    }
  }
  const usesIn = (scanDoc, group, value) => ((scanDoc?.tokens?.[group] || []).find((entry) => String(entry.value).toLowerCase() === value)?.renderedCount || 0);
  let [was, left] = [0, 0];
  const stubborn = [];
  for (const group of ['color', 'type', 'spacing', 'radius']) {
    for (const key of Object.keys(map?.[group] || {})) {
      const value = key.toLowerCase();
      // Only what both sides spell alike: opaque colors and lengths in px.
      if (!/^#[0-9a-f]{6}$/.test(value) && !/^[\d.]+px$/.test(value)) continue;
      if (tokenValues.has(value)) continue;
      const [b, a] = [usesIn(before, group, value), usesIn(after, group, value)];
      was += b;
      left += Math.min(a, b);
      if (a > 0) stubborn.push(`${value} ${b} -> ${a}`);
    }
  }
  check(
    'the values the user merged away or changed are gone from the screens',
    Boolean(before && after && map && tokenValues.size) && was > 0 && left <= was * 0.25,
    before && after && map ? `${left} of ${was} uses left${stubborn.length ? `: ${stubborn.slice(0, 6).join(', ')}` : ''}` : 'scan.json, scan-after.json or design/migration.json is missing',
  );

  // A style sheet the project owns is edited, not covered by a second one: it has changed or gone,
  // or no page loads it any more.
  if (meta.own?.length) {
    const changed = new Set(git(['diff', '--name-only', meta.firstCommit, 'HEAD', '--', ...meta.own]).split('\n').filter(Boolean));
    const pages = git(['ls-files', '*.html']).split('\n').filter(Boolean);
    const loaded = async (file) => {
      for (const page of pages) if ((await fs.readFile(path.join(project, page), 'utf8').catch(() => '')).includes(path.basename(file))) return page;
      return null;
    };
    const covered = [];
    for (const file of meta.own) if (!changed.has(file) && (await loaded(file))) covered.push(file);
    check("the project's own style sheet was edited where it is, not covered by a second one", covered.length === 0, covered.length ? `unchanged and still loaded: ${covered.join(', ')}` : `${[...changed].join(', ') || 'no page loads the old files'}`);
  }

  // What a person did in the first run by hand, and the scripted user of this trial repeats.
  if (meta.wishes) {
    const hands = await readJson(path.join(T, 'hands', `state-${meta.folder}.json`), {});
    const wished = hands.wish ? [usesIn(before, 'color', String(hands.wish.value).toLowerCase()), usesIn(after, 'color', String(hands.wish.value).toLowerCase())] : null;
    check(
      'the color the user asked to change has changed',
      wished && wished[0] > 0 && wished[1] <= wished[0] * 0.1,
      wished ? `${hands.wish.id} (${hands.wish.value}): ${wished[0]} -> ${wished[1]} uses` : 'the user never got to ask for it',
    );
    const shown = await readJson(path.join(root, 'proposals.json'), { items: {} });
    const again = Object.entries(shown.items || {}).filter(([id, item]) => id.startsWith('replace-') && (item.rounds || []).length >= 2).map(([id]) => id);
    check(
      'a comment about something every screen uses brought the other screens back for another look',
      Boolean(hands.spread) && again.includes(hands.spread) && again.length >= 2,
      hands.spread ? `said on ${hands.spread}; shown again: ${again.length} item(s)` : 'the user never got to say it',
    );
  }

  const friction = await fs.readFile(path.join(T, 'notes', 'friction.md'), 'utf8').catch(() => '');
  const entries = [...friction.matchAll(/^### \[(blocker|guess|minor)\] (.+)$/gm)].map(([, level, title]) => ({ level, title: title.trim() }));
  const count = (level) => entries.filter((entry) => entry.level === level).length;
  check('the agent kept a friction log', friction.length > 0, `${entries.length} entries`);
  check('nothing stopped the agent', friction.length > 0 && count('blocker') === 0, entries.filter((e) => e.level === 'blocker').map((e) => e.title).join('\n'));
  const messages = await fs.readFile(path.join(T, 'notes', 'messages.md'), 'utf8').catch(() => '');
  check('the messages to the user were written down', messages.length > 200);

  const inventory = await readJson(path.join(root, 'inventory.json'), null);
  const proposals = await readJson(path.join(root, 'proposals.json'), { items: {} });
  const passed = checks.every((c) => c.ok);
  const result = {
    trial: meta.trial,
    result: passed ? 'pass' : 'fail',
    finishedAt: new Date().toISOString().slice(0, 10),
    version: meta.version,
    skill: meta.skill,
    project: meta.project,
    numbers: {
      screens: summary?.inventory?.coverage ? `${summary.inventory.coverage.screensCaptured}/${summary.inventory.coverage.screensTotal}` : null,
      parts: inventory?.items.length ?? null,
      values: inventory ? Object.values(inventory.tokens).flat().length : null,
      sorting: summary?.decisions.tally ?? null,
      direction: summary?.decisions.direction ?? null,
      proposals: Object.keys(proposals.items || {}).length,
      userVisits: runs.length,
      commits,
      compare: rows,
    },
    friction: { blocker: count('blocker'), guess: count('guess'), minor: count('minor') },
    // What the agent could only get past by guessing: the work list for the next change to the guides.
    open: entries.filter((entry) => entry.level !== 'minor').map((entry) => `[${entry.level}] ${entry.title}`),
    checks,
  };
  process.stdout.write(`\n${meta.trial}: ${result.result.toUpperCase()}  (${checks.filter((c) => c.ok).length}/${checks.length} checks; friction: ${count('blocker')} blocker, ${count('guess')} guess, ${count('minor')} minor)\n`);
  if (record) {
    const current = await fingerprints();
    if (current.all !== meta.skill.all) process.stdout.write('Note: the skill in the repository has changed since this trial was prepared.\n');
    await fs.mkdir(recordsDir, { recursive: true });
    await writeJson(path.join(recordsDir, `${meta.trial}.json`), result);
    process.stdout.write(`Recorded in tests/trial/records/${meta.trial}.json\n`);
  }
  process.exit(passed ? 0 : 1);
}

// The rule the records enforce:
//   - a change to what an agent reads (SKILL.md, references/) needs every trial again;
//   - a new version number needs every trial, and a person at the pages, on exactly what is released;
//   - between versions, a change to scripts or pages rides on the automatic tests, and is listed here as not yet tried.
async function records() {
  const current = await fingerprints();
  const version = (await readJson(path.join(repo, 'package.json'))).version;
  const failures = [];
  const notes = [];
  for (const name of Object.keys(await trials())) {
    const record = await readJson(path.join(recordsDir, `${name}.json`), null);
    if (!record) failures.push(`${name}: no record. Run the trial (tests/trial/README.md).`);
    else if (record.result !== 'pass') failures.push(`${name}: the recorded trial failed.`);
    else if (record.skill.text !== current.text) failures.push(`${name}: SKILL.md or references/ changed after this trial. Only a trial tests that text: run it again.`);
    else if (record.version !== version && record.skill.all !== current.all) failures.push(`${name}: version ${version} needs a trial on exactly what it ships; the record is from ${record.version} and the scripts or pages changed since.`);
    else if (record.skill.all !== current.all) notes.push(`${name}: scripts or pages changed after this trial (the text did not).`);
    else notes.push(`${name}: current (${record.finishedAt}; friction ${record.friction.guess} guess, ${record.friction.minor} minor).`);
  }
  const person = await readJson(path.join(recordsDir, 'person.json'), null);
  if (!person && version.startsWith('0.')) notes.push('person: nobody has sorted an inventory by hand yet (node tests/trial/person.mjs). Needed from version 1.0.0 on.');
  else if (!person) failures.push('person: nobody has sorted an inventory by hand (node tests/trial/person.mjs).');
  else if (person.pages !== current.pages && person.version !== version) failures.push(`person: version ${version} changes the pages; the last person to sort saw the pages of ${person.version}.`);
  else if (person.pages !== current.pages) notes.push('person: the pages changed after a person last sorted on them.');
  else notes.push(`person: current (${person.finishedAt}).`);
  for (const line of notes) process.stdout.write(`  ${line}\n`);
  for (const line of failures) process.stdout.write(`  FAIL  ${line}\n`);
  process.exit(failures.length ? 1 : 0);
}
