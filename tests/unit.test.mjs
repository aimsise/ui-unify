// Checks that need no browser. Run with: node --test tests/
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skill = path.join(repo, 'skills', 'ui-unify');
const scripts = path.join(skill, 'scripts');
const run = (script, args, options = {}) => execFileSync(process.execPath, [path.join(scripts, script), ...args], { encoding: 'utf8', ...options });
// A module of the skill, loaded by its place on disk (a bare Windows path is not something import() accepts).
const load = (...parts) => import(pathToFileURL(path.join(scripts, ...parts)).href);
const tryRun = (script, args) => spawnSync(process.execPath, [path.join(scripts, script), ...args], { encoding: 'utf8' });
const readJson = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
const writeJson = (file, value) => fs.writeFile(file, JSON.stringify(value, null, 2));
async function workspace() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'uiu-unit-'));
  const root = path.join(dir, '.local', 'ui-unify');
  run('init.mjs', ['--root', root]);
  return { dir, root, cleanup: () => fs.rm(dir, { recursive: true, force: true }) };
}

test('color difference and contrast', async () => {
  const { colorDistance, contrastRatio, similarColors } = await load('lib', 'color.mjs');
  assert.equal(colorDistance('#2563eb', '#2563eb'), 0);
  assert.ok(colorDistance('#2563eb', '#2463eb') < 1, 'one step apart is not a visible difference');
  assert.ok(colorDistance('#2563eb', '#16a34a') > 20, 'blue and green are far apart');
  assert.ok(colorDistance('#000000', '#00000080') > 20, 'transparency counts as a difference');
  assert.equal(Math.round(contrastRatio('#000000', '#ffffff')), 21);
  assert.ok(contrastRatio('#767676', '#ffffff') >= 4.5 && contrastRatio('#777777', '#ffffff') < 4.5, 'the well-known AA boundary gray');
  const near = similarColors([{ value: '#dddddd' }, { value: '#dedede' }, { value: '#111111' }]);
  assert.deepEqual(near.get('#dddddd').map((c) => c.value), ['#dedede']);
  assert.deepEqual(near.get('#111111'), []);
});

test('init is safe to run twice and writes no secrets', async () => {
  const { root, cleanup } = await workspace();
  try {
    const state = await readJson(path.join(root, 'state.json'));
    await fs.writeFile(path.join(root, 'preferences.md'), 'kept');
    assert.match(run('init.mjs', ['--root', root]), /Nothing to create/);
    assert.equal(await fs.readFile(path.join(root, 'preferences.md'), 'utf8'), 'kept');
    assert.equal((await readJson(path.join(root, 'state.json'))).projectId, state.projectId);
    assert.equal((await fs.readFile(path.join(root, '.gitignore'), 'utf8')).trim(), '*');
    assert.equal((await readJson(path.join(root, 'config.json'))).auth, null);
  } finally {
    await cleanup();
  }
});

test('a workspace written in a newer format is refused, untouched', async () => {
  const { root, cleanup } = await workspace();
  try {
    const { FORMAT_VERSION } = await load('lib', 'common.mjs');
    assert.equal((await readJson(path.join(root, 'state.json'))).version, FORMAT_VERSION);
    const file = path.join(root, 'decisions.json');
    await writeJson(file, { version: FORMAT_VERSION + 1, revision: 4, items: { 'button-01': { action: 'adopt', fromTheFuture: true } } });
    const before = await fs.readFile(file, 'utf8');
    for (const [script, args] of [['status.mjs', []], ['status.mjs', ['--set-stage', '3']], ['import.mjs', []], ['serve.mjs', ['--stop']], ['design.mjs', ['draft']], ['inventory.mjs', ['apply']]]) {
      const out = tryRun(script, [...args, '--root', root]);
      assert.equal(out.status, 1, `${script} stops`);
      assert.match(out.stderr, /decisions\.json is in format \d+, and this copy of the skill reads formats up to \d+/, script);
    }
    assert.equal(await fs.readFile(file, 'utf8'), before, 'the file is left as it was');
    assert.equal((await readJson(path.join(root, 'state.json'))).stage, 1, 'and so is the record of progress');
    // The same format, with fields this copy has never heard of, is read as usual.
    await writeJson(file, { version: FORMAT_VERSION, revision: 4, items: {}, addedLater: true });
    assert.equal(tryRun('status.mjs', ['--root', root]).status, 0);
  } finally {
    await cleanup();
  }
});

test('a file that cannot be read is named in one plain line', async () => {
  const { root, cleanup } = await workspace();
  try {
    await fs.writeFile(path.join(root, 'decisions.json'), '{ "version": 1, "items": { ');
    const broken = tryRun('status.mjs', ['--root', root]);
    assert.equal(broken.status, 1);
    assert.match(broken.stderr, /^ui-unify: .*decisions\.json is not valid JSON/);
    assert.match(broken.stderr, /history/);
    assert.doesNotMatch(broken.stderr, /\n\s+at /, 'no stack trace');
    const missing = tryRun('tokens-to-css.mjs', [path.join(root, 'no-such-tokens.json')]);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /^ui-unify: There is no file .*no-such-tokens\.json/);
    assert.doesNotMatch(missing.stderr, /\n\s+at /);
  } finally {
    await cleanup();
  }
});

test('the capture library is held to one release line', async () => {
  const source = await fs.readFile(path.join(scripts, 'capture.mjs'), 'utf8');
  const pin = /const CAPTURE_LIBRARY = '([^']+)';/.exec(source)?.[1];
  assert.match(pin || '', /^playwright@~\d+\.\d+\.\d+$/, 'a tilde range: patch releases only');
  assert.ok(source.includes("['install', '--no-audit', '--no-fund', CAPTURE_LIBRARY]"), 'and the install step uses it');
});

const cluster = (key, kind, hash, selector, count = 3) => ({
  key, kindGuess: kind, state: 'default', styleHash: hash, renderedCount: count, perScreen: { home: count }, tags: {}, classes: {}, size: { width: 80, height: 32 },
  style: {}, samples: [{ screen: 'home', selector, text: 'Save' }], thumbnail: null, near: [],
});
const scanOf = (clusters, colors) => ({
  version: 1, generatedAt: 'now', coverage: { screensTotal: 1, screensCaptured: 1, missed: [] },
  screens: [{ id: 'home', name: 'Home', url: '/', status: 'ok', screenshot: 'screenshots/screens/home.png' }],
  tokens: { color: colors.map(([value, n, similarTo = []]) => ({ value, renderedCount: n, roles: {}, similarTo })), type: [], spacing: [], radius: [], shadow: [] },
  clusters,
});

test('inventory: IDs are stable, decisions carry over, changes are flagged', async () => {
  const { root, cleanup } = await workspace();
  try {
    await writeJson(path.join(root, 'scan.json'), scanOf(
      [cluster('button-aaa', 'button', 'aaa', '#a', 9), cluster('button-bbb', 'button', 'bbb', '#b', 4), cluster('box-ccc', 'box', 'ccc', '#c', 2), cluster('box-noise', 'box', 'nnn', '#n', 1), cluster('button-dis', 'button', 'ddd', '#d', 1)],
      [['#111111', 10, [{ value: '#121212', distance: 0.4 }]], ['#121212', 2, [{ value: '#111111', distance: 0.4 }]]],
    ));
    run('inventory.mjs', ['draft', '--root', root]);
    const draft = await readJson(path.join(root, 'inventory.next.json'));
    assert.equal(draft.items.length, 5);
    const by = (key) => draft.items.find((i) => i.draftKey === key);
    by('button-aaa').name = 'Primary';
    by('button-aaa').variantHashes = ['ddd'];
    by('button-bbb').suggestion = { action: 'merge', mergeInto: 'button-aaa', reason: 'same role' };
    by('box-ccc').kind = 'Card';
    draft.items = draft.items.filter((i) => !['box-noise', 'button-dis'].includes(i.draftKey));
    draft.tokens.color[1].suggestion = { action: 'merge', mergeInto: '#111111', reason: 'near' };
    await writeJson(path.join(root, 'inventory.next.json'), draft);
    run('inventory.mjs', ['apply', '--root', root]);
    let inv = await readJson(path.join(root, 'inventory.json'));
    assert.deepEqual(inv.items.map((i) => i.id).sort(), ['button-01', 'button-02', 'card-01']);
    assert.equal(inv.items.find((i) => i.id === 'button-02').suggestion.mergeInto, 'button-01');
    assert.equal(inv.tokens.color[1].suggestion.mergeInto, 'color-01');
    assert.deepEqual(inv.tokens.color[0].similarTo, ['color-02']);
    assert.deepEqual(inv.ignoredHashes, ['nnn'], 'what was left out is remembered; a folded state is not');
    assert.ok(!('hints' in inv.items[0]) && !('draftKey' in inv.items[0]));

    await writeJson(path.join(root, 'decisions.json'), {
      version: 1, revision: 4, inventoryRound: 1, direction: 'keep',
      items: { 'button-01': { action: 'adopt' }, 'button-02': { action: 'merge', mergeInto: 'button-01' }, 'card-01': { action: 'adjust', note: 'rounder' }, 'color-02': { action: 'merge', mergeInto: 'color-01' } },
      captures: [], additions: [], inventoryNotes: [],
    });

    // Round 2: button-02 changed its look in place, the card is now filed as a panel, a new button appeared, a color is gone.
    await writeJson(path.join(root, 'scan.json'), scanOf(
      [cluster('button-aaa', 'button', 'aaa', '#a', 9), cluster('button-zzz', 'button', 'zzz', '#b', 4), cluster('box-ccc', 'box', 'ccc', '#c', 2), cluster('box-noise', 'box', 'nnn', '#n', 1), cluster('button-dis', 'button', 'ddd', '#d', 1), cluster('button-new', 'button', 'eee', '#e', 1)],
      [['#111111', 12]],
    ));
    const out = run('inventory.mjs', ['draft', '--root', root]);
    assert.match(out, /new 1, known 2, changed 1, carried 0\), left out as before: 2/);
    const draft2 = await readJson(path.join(root, 'inventory.next.json'));
    assert.equal(draft2.items.find((i) => i.id === 'button-01').name, 'Primary', 'curation is carried into the next draft');
    draft2.items.find((i) => i.id === 'card-01').kind = 'Panel';
    await writeJson(path.join(root, 'inventory.next.json'), draft2);
    run('inventory.mjs', ['apply', '--root', root]);
    inv = await readJson(path.join(root, 'inventory.json'));
    const decisions = await readJson(path.join(root, 'decisions.json'));
    assert.equal(inv.round, 2);
    assert.deepEqual(inv.items.map((i) => i.id).sort(), ['button-01', 'button-02', 'button-03', 'panel-01']);
    assert.equal(decisions.items['button-01'].action, 'adopt');
    assert.equal(decisions.items['button-02'].action, null, 'a changed look goes back to undecided');
    assert.equal(decisions.needsReview['button-02'].previous.action, 'merge');
    assert.equal(decisions.items['panel-01'].action, 'adjust', 'a reclassified item keeps its decision under the new ID');
    assert.ok(!('card-01' in decisions.items));
    assert.equal(decisions.removed['color-02'].action, 'merge', 'a decision about something that is gone is kept aside');
    assert.equal(decisions.inventoryRound, 2);
    assert.ok(decisions.revision > 4);
    assert.equal(inv.idCounters.card, 1, 'the retired number is not handed out again');
    assert.ok((await fs.readdir(path.join(root, 'history'))).some((n) => n.endsWith('-inventory')));
  } finally {
    await cleanup();
  }
});

test('curation file: drop, fold, set, add, and it still applies next round', async () => {
  const { root, cleanup } = await workspace();
  try {
    // The disabled look lives on another screen than the button it will be folded into.
    const clusters = [cluster('button-aaa', 'button', 'aaa', '#a', 9), cluster('button-bbb', 'button', 'bbb', '#b', 4), cluster('box-noise', 'box', 'nnn', '#n', 1), { ...cluster('button-disabled-ddd', 'button', 'ddd', '#d', 1), state: 'disabled', perScreen: { other: 1 } }];
    const scan = scanOf(clusters, [['#111111', 10], ['#121212', 2]]);
    scan.screens.push({ id: 'other', name: 'Other', url: '/other', status: 'ok', screenshot: 'screenshots/screens/other.png' });
    await writeJson(path.join(root, 'scan.json'), scan);
    run('inventory.mjs', ['draft', '--root', root]);
    const folded = async (name = 'inventory.next.json') => (await readJson(path.join(root, name))).items.find((i) => i.draftKey === 'button-aaa' || i.id === 'button-01');
    await writeJson(path.join(root, 'curation.json'), {
      kinds: { Button: { label: 'Buttons' } },
      drop: ['box-noise'],
      fold: { 'button-disabled-ddd': 'button-aaa' },
      set: { 'button-aaa': { name: 'Primary', usageCount: 6 }, 'button-disabled-ddd': { usageCount: 2 }, 'button-bbb': { suggestion: { action: 'merge', mergeInto: 'button-aaa', reason: 'same role' }, overlaps: ['form'] } },
      values: { color: { '#121212': { suggestion: { action: 'merge', mergeInto: '#111111', reason: 'near' } } } },
      add: [{ key: 'form', kind: 'SearchForm', level: 'composite', name: 'Search', capture: { screen: 'home', selector: 'form' } }],
    });
    assert.match(run('inventory.mjs', ['curate', '--root', root]), /added 1, changed 3, folded 1, dropped 1, values changed 1\n {2}parts now: 3/);
    assert.match(run('inventory.mjs', ['list', '--root', root]), /button-aaa\s+Button\s+new\s+10/, 'the folded group still counts: 9 + 1');
    assert.deepEqual((await folded()).urls, ['/', '/other'], 'and so do the places it was seen');
    assert.equal((await folded()).usageCount, 6, 'a count from a code search is set by hand and not added up by a fold');
    assert.match(run('inventory.mjs', ['list', '--root', root, '--values']), /#121212\s+2\s+merge -> #111111/);
    await writeJson(path.join(root, 'curation.json'), { ...(await readJson(path.join(root, 'curation.json'))), drop: ['box-noise', 'no-such-key'] });
    const again = tryRun('inventory.mjs', ['curate', '--root', root]);
    assert.equal(again.status, 2);
    assert.match(again.stdout, /Not found[\s\S]*drop: no-such-key/);
    assert.ok(!/box-noise|button-disabled-ddd/.test(again.stdout.split('Not found')[1]), 'what an earlier run handled is not reported again');
    assert.equal((await folded()).renderedCount, 10, 'running the same file again adds nothing twice');
    assert.equal((await folded()).usageCount, 6, 'and gives the same code count as the first run');
    await writeJson(path.join(root, 'curation.json'), { ...(await readJson(path.join(root, 'curation.json'))), drop: ['box-noise'] });
    run('inventory.mjs', ['apply', '--root', root]);
    let inv = await readJson(path.join(root, 'inventory.json'));
    assert.deepEqual(inv.items.map((i) => i.id).sort(), ['button-01', 'button-02', 'search-form-01']);
    assert.deepEqual(inv.items.find((i) => i.id === 'button-01').variantHashes, ['ddd']);
    assert.equal(inv.items.find((i) => i.id === 'button-01').renderedCount, 10);
    assert.deepEqual(inv.items.find((i) => i.id === 'button-02').overlaps, ['search-form-01']);
    assert.equal(inv.keys['button-aaa'], 'button-01');
    assert.ok(!('curated' in inv));

    // Next round: the same file, the same keys.
    run('inventory.mjs', ['draft', '--root', root]);
    assert.equal((await folded()).renderedCount, 10, 'a new scan counts the folded look for its part again');
    assert.deepEqual((await folded()).urls, ['/', '/other']);
    const second = tryRun('inventory.mjs', ['curate', '--root', root]);
    assert.equal(second.status, 0, second.stdout);
    assert.ok(!second.stdout.includes('Not found'));
    run('inventory.mjs', ['apply', '--root', root]);
    inv = await readJson(path.join(root, 'inventory.json'));
    assert.deepEqual(inv.items.map((i) => i.id).sort(), ['button-01', 'button-02', 'search-form-01']);
    assert.equal(inv.items.find((i) => i.id === 'button-02').suggestion.mergeInto, 'button-01');
    assert.equal(inv.items.find((i) => i.id === 'button-01').renderedCount, 10);
  } finally {
    await cleanup();
  }
});

test('status reports contradictions', async () => {
  const { root, cleanup } = await workspace();
  try {
    await writeJson(path.join(root, 'inventory.json'), {
      version: 1, round: 1, coverage: { screensTotal: 1, screensCaptured: 1, missed: [] },
      tokens: { color: [{ id: 'color-01', value: '#111111', renderedCount: 3 }], type: [], spacing: [], radius: [], shadow: [] },
      items: ['button-01', 'button-02', 'button-03', 'button-04', 'button-05'].map((id) => ({ id, kind: 'Button', renderedCount: 2 })),
    });
    await writeJson(path.join(root, 'decisions.json'), {
      version: 1, revision: 1, direction: null,
      items: {
        'button-01': { action: 'exception', references: [{ file: 'references/button-01-1.png', note: 'like this' }] },
        'button-02': { action: 'merge', mergeInto: 'button-01' },
        'button-03': { action: 'merge', mergeInto: 'button-04' },
        'button-04': { action: 'merge', mergeInto: 'button-03' },
        'button-05': { action: 'merge', mergeInto: 'color-01' },
        'color-01': { action: 'adjust' },
        'ghost-01': { action: 'adopt' },
      },
      additions: [{ name: 'Empty state', request: 'x', references: [{ file: 'references/new-1.png', note: '' }, { file: 'references/new-2.png', note: '' }] }],
    });
    await writeJson(path.join(root, 'feedback.json'), { version: 1, revision: 1, items: { 'button-01': { round: 1, verdict: 'maybe' } } });
    const text = run('status.mjs', ['--root', root]);
    assert.match(text, /button-01: unknown answer "maybe" to the proposals/);
    assert.match(text, /pictures attached to requests \(open each one\): button-01 \(1\), part to add "Empty state" \(2\)/);
    assert.match(text, /button-02: merges into button-01, which is an exception/);
    assert.match(text, /button-03: merge targets form a loop/);
    assert.match(text, /button-05: merges into color-01, which is a different kind of thing/);
    assert.match(text, /ghost-01: decided, but not in the inventory/);
    assert.match(text, /color-01: "adjust" without saying what to change/);
    assert.match(text, /direction \(keep \/ renew\) is not chosen/);
    assert.ok(!/still undecided/.test(text), 'nothing is left undecided here');
    const json = JSON.parse(run('status.mjs', ['--root', root, '--json']));
    assert.equal(json.decisions.tally.merge, 4);

    // An answer the skill does not know is a problem, not a decision; what is left open is named.
    const doc = await readJson(path.join(root, 'decisions.json'));
    doc.items['button-02'] = { action: 'explode' };
    delete doc.items['button-05'];
    await writeJson(path.join(root, 'decisions.json'), doc);
    const odd = run('status.mjs', ['--root', root]);
    assert.match(odd, /button-02: unknown answer "explode"/);
    assert.match(odd, /still undecided: button-02, button-05/);
    const oddJson = JSON.parse(run('status.mjs', ['--root', root, '--json']));
    assert.deepEqual(Object.keys(oddJson.decisions.tally).sort(), ['adjust', 'adopt', 'exception', 'merge', 'redesign', 'undecided']);
    assert.equal(oddJson.decisions.tally.undecided, 2);
    assert.deepEqual(oddJson.decisions.undecided, ['button-02', 'button-05']);
    assert.ok(!/Notes from earlier sessions/.test(odd));

    // "Merge / retire" with neither a target nor the word is asked about; a stated retirement of something in use is another question.
    doc.items['button-05'] = { action: 'merge', mergeInto: '' };
    doc.items['button-04'] = { action: 'merge', mergeInto: '', retire: true };
    await writeJson(path.join(root, 'decisions.json'), doc);
    const half = run('status.mjs', ['--root', root]);
    assert.match(half, /button-05: "merge \/ retire" with neither a target nor "retire": true/);
    assert.match(half, /button-04: retired while still in use/);
    assert.ok(!/button-04: "merge \/ retire" with neither/.test(half) && !/button-05: retired while still in use/.test(half));
    run('status.mjs', ['--root', root, '--note', 'No test account can reach the admin screen; the user said to go on without it.']);
    run('status.mjs', ['--root', root, '--set-stage', '5', '--next', 'Propose tokens.']);
    const resumed = run('status.mjs', ['--root', root]);
    assert.match(resumed, /Notes from earlier sessions:\n {2}- \d{4}-\d\d-\d\d \(stage 1\): No test account can reach the admin screen/);
    assert.ok(!/Stage 5: design\.\n/.test(resumed.split('Notes from earlier sessions')[1]), 'the line a stage change writes by itself is not repeated');
    assert.equal(JSON.parse(run('status.mjs', ['--root', root, '--json'])).notes.length, 1);
    const state = await readJson(path.join(root, 'state.json'));
    assert.equal(state.stageName, 'design');
    assert.equal(state.next, 'Propose tokens.');
  } finally {
    await cleanup();
  }
});

test('the stage 5 worklist follows every merge to its end, and the map leaves nothing out', async () => {
  const { root, cleanup } = await workspace();
  try {
    const color = (id, value, renderedCount) => ({ id, value, renderedCount });
    await writeJson(path.join(root, 'inventory.json'), {
      version: 1, round: 2,
      tokens: {
        color: [color('color-01', '#111111', 10), color('color-02', '#121212', 3), color('color-03', '#131313', 1), color('color-04', '#ff0000', 2), color('color-05', '#00ff00', 1), color('color-06', '#0000ff', 1)],
        type: [{ id: 'type-01', property: 'font-size', value: '13px', renderedCount: 5 }, { id: 'type-02', property: 'font-size', value: '14px', renderedCount: 9 }],
        spacing: [], radius: [], shadow: [],
      },
      items: [
        { id: 'button-01', kind: 'Button', name: 'Primary', styleHash: 'aaa', renderedCount: 6, urls: ['/', '/orders'] },
        { id: 'button-02', kind: 'Button', name: 'Primary, old', styleHash: 'bbb', renderedCount: 2, urls: ['/old'] },
        { id: 'card-01', kind: 'Card', name: 'Landing hero', styleHash: 'ccc', renderedCount: 1, urls: ['/landing'] },
        { id: 'card-02', kind: 'Card', name: 'Plain card', styleHash: 'ddd', renderedCount: 4, urls: ['/'] },
        { id: 'link-01', kind: 'Link', name: 'Old link', styleHash: 'eee', renderedCount: 1, urls: ['/old'] },
      ],
    });
    const style = { color: '#121212', background: '#111111', borderTop: '1px solid #ff0000', borderRight: 'none', borderBottom: '1px solid #ff0000', borderLeft: 'none', fontFamily: 'x', fontSize: '13px', fontWeight: '600', lineHeight: '18px', letterSpacing: 'normal', textTransform: 'none', padding: '4px 8px 4px 8px', radius: '4px', shadow: 'none', opacity: '1' };
    await writeJson(path.join(root, 'scan.json'), { version: 1, clusters: [{ styleHash: 'aaa', style }, { styleHash: 'ccc', style }] });
    await writeJson(path.join(root, 'decisions.json'), {
      version: 1, revision: 9, direction: 'keep',
      items: {
        'color-01': { action: 'adopt' },
        'color-02': { action: 'merge', mergeInto: 'color-01' },
        'color-03': { action: 'merge', mergeInto: 'color-02' },
        'color-04': { action: 'exception' },
        'color-05': { action: 'merge', mergeInto: '', retire: true },
        'color-06': { action: 'merge', mergeInto: '' },
        'type-01': { action: 'merge', mergeInto: 'type-02' },
        'type-02': { action: 'adjust', note: 'one step up' },
        'button-01': { action: 'adopt' },
        'button-02': { action: 'merge', mergeInto: 'button-01' },
        'card-01': { action: 'exception', note: 'landing page only' },
        'link-01': { action: 'merge', mergeInto: '', retire: true },
      },
      additions: [{ name: 'Empty state', request: 'for lists with no rows', references: [] }],
    });

    const drafted = run('design.mjs', ['draft', '--root', root]);
    assert.match(drafted, /color: 6 become 1 \(2 merged into them, 1 exceptions, 1 retired, 1 not settled\)/);
    assert.match(drafted, /parts: 5 become 1 \(1 merged into them, 1 exceptions, 1 retired, 1 not settled\)/);
    const worklist = await readJson(path.join(root, 'design', 'worklist.json'));
    assert.deepEqual(worklist.from, { inventoryRound: 2, decisionsRevision: 9, direction: 'keep' });
    assert.equal(worklist.values.color.length, 1);
    assert.deepEqual(worklist.values.color[0].replaces.map((r) => r.id), ['color-02', 'color-03'], 'a merge into something merged ends at the one that stays');
    assert.equal(worklist.values.color[0].totalUses, 14);
    assert.equal(worklist.values.type[0].said, 'one step up');
    const button = worklist.parts[0];
    assert.equal(button.id, 'button-01');
    assert.equal(button.totalUses, 8);
    assert.deepEqual(button.replaces[0].screens, ['/old']);
    assert.ok(button.shifts.some((line) => /^color #121212 becomes #111111 \(color-02 was merged into color-01\)$/.test(line)), button.shifts.join(' | '));
    assert.ok(button.shifts.some((line) => /^font-size 13px becomes 14px \(type-01 was merged into type-02\)$/.test(line)));
    assert.ok(button.shifts.some((line) => /^border #ff0000 \(color-04\) was sorted as an exception/.test(line)));
    assert.ok(!button.shifts.some((line) => /background/.test(line)), 'an adopted value that stays is no shift');
    assert.deepEqual(button.unsorted, { fontWeight: '600', lineHeight: '18px', borderLines: ['1px solid'] });
    assert.deepEqual(worklist.exceptions.parts[0].look.map((v) => v.id), ['color-02', 'color-01', 'color-04', 'type-01'], 'an exception lists the values it keeps as they are');
    assert.match(worklist.notSettled.find((x) => x.id === 'color-06').why, /neither a target nor "retire"/);
    assert.equal(worklist.notSettled.find((x) => x.id === 'card-02').why, 'no decision yet');
    assert.equal(worklist.partsToAdd[0].name, 'Empty state');
    const listed = [...Object.values(worklist.values).flat(), ...worklist.parts].flatMap((r) => [r.id, ...r.replaces.map((x) => x.id)])
      .concat([...worklist.exceptions.values, ...worklist.exceptions.parts, ...worklist.retired.values, ...worklist.retired.parts, ...worklist.notSettled].map((x) => x.id));
    assert.equal(listed.length, 13);
    assert.equal(new Set(listed).size, 13, 'every entry of the inventory is in the worklist exactly once');

    const namesFile = path.join(root, 'design', 'names.json');
    assert.deepEqual(await readJson(namesFile), { tokens: { 'color-01': '', 'type-02': '' }, added: {} });
    const unnamed = tryRun('design.mjs', ['map', '--root', root]);
    assert.equal(unnamed.status, 1);
    assert.match(unnamed.stdout, /kept values without a token name in names\.json \(2\): color-01, type-02/);
    await assert.rejects(fs.access(path.join(root, 'design', 'migration.json')), 'no map is written while a name is missing');

    await writeJson(namesFile, { tokens: { 'color-01': 'color.ink', 'type-02': 'type.size.nope' }, added: { color: { '#1f5ad6': 'color.ink' } } });
    await writeJson(path.join(root, 'design', 'design.tokens.json'), {
      color: { $type: 'color', ink: { $root: { $value: { colorSpace: 'srgb', components: [0.07, 0.07, 0.07], hex: '#111111' } }, soft: { $value: { colorSpace: 'srgb', components: [0.3, 0.3, 0.3], hex: '#4d4d4d' } } } },
      type: { size: { body: { $type: 'dimension', $value: { value: 15, unit: 'px' } } } },
    });
    await fs.writeFile(path.join(root, 'design', 'parts.md'), '# Parts\n\n## Primary button\n\nReplaces: button-01 (6).\n');
    const wrong = tryRun('design.mjs', ['map', '--root', root]);
    assert.equal(wrong.status, 1);
    assert.match(wrong.stdout, /names that are not tokens in design\/design\.tokens\.json \(1\): type\.size\.nope/);
    assert.match(wrong.stdout, /parts that design\/parts\.md does not name \(1\): button-02/);

    await writeJson(namesFile, { tokens: { 'color-01': 'color.ink', 'type-02': 'type.size.body' }, added: { color: { '#1f5ad6': 'color.ink' } } });
    await fs.writeFile(path.join(root, 'design', 'parts.md'), '# Parts\n\n## Primary button\n\nReplaces: button-01 (6), button-02 (2).\n');
    const mapped = run('design.mjs', ['map', '--root', root]);
    assert.match(mapped, /6 old values map to 2 tokens/);
    assert.deepEqual(await readJson(path.join(root, 'design', 'migration.json')), {
      color: { '#111111': 'color.ink', '#121212': 'color.ink', '#131313': 'color.ink', '#1f5ad6': 'color.ink' },
      type: { '14px': 'type.size.body', '13px': 'type.size.body' },
    });
    assert.match(mapped, /Not in the map on purpose \(3\)/);

    // Once the tokens file has moved into the project, the names are still checked against it.
    const moved = path.join(root, '..', 'moved.tokens.json');
    await fs.rename(path.join(root, 'design', 'design.tokens.json'), moved);
    assert.match(run('design.mjs', ['map', '--root', root]), /the names could not be checked against the tokens\. If the file has moved into the project, say where: --tokens/);
    assert.doesNotMatch(run('design.mjs', ['map', '--root', root, '--tokens', moved]), /could not be checked/);
    await writeJson(namesFile, { tokens: { 'color-01': 'color.ink', 'type-02': 'type.size.gone' }, added: {} });
    assert.match(tryRun('design.mjs', ['map', '--root', root, '--tokens', moved]).stdout, /names that are not tokens in [^\n]*moved\.tokens\.json \(1\): type\.size\.gone/);
    await fs.rename(moved, path.join(root, 'design', 'design.tokens.json'));

    // A name for a value that does not stay is said out loud, not dropped.
    await writeJson(namesFile, { tokens: { 'color-01': 'color.ink', 'type-02': 'type.size.body', 'color-04': 'color.soft' }, added: {} });
    const astray = tryRun('design.mjs', ['map', '--root', root]);
    assert.equal(astray.status, 1);
    assert.match(astray.stdout, /names in names\.json for values that do not stay \(1\): color-04 \(an exception\)/);
    await writeJson(namesFile, { tokens: { 'color-01': 'color.ink', 'type-02': 'type.size.body' }, added: { color: { '#1f5ad6': 'color.ink' } } });

    // A value with several jobs can be named per role; the map carries that through to everything merged into it.
    const withRoles = await readJson(path.join(root, 'inventory.json'));
    withRoles.tokens.color[0].roles = { background: 6, text: 4 };
    withRoles.tokens.color[1].roles = { border: 3 };
    await writeJson(path.join(root, 'inventory.json'), withRoles);
    await writeJson(namesFile, { tokens: { 'color-01': { background: 'color.ink', text: 'color.ink.soft', shadow: 'color.ink.soft' }, 'type-02': 'type.size.body' }, added: {} });
    const strange = tryRun('design.mjs', ['map', '--root', root]);
    assert.equal(strange.status, 1);
    assert.match(strange.stdout, /color-01 is named by role, but it is not used as: shadow \(its roles: background, text, border;/);
    await writeJson(namesFile, { tokens: { 'color-01': { background: 'color.ink', border: 'color.ink.soft', '*': 'color.ink' }, 'type-02': 'type.size.body' }, added: {} });
    assert.match(run('design.mjs', ['map', '--root', root]), /5 old values map to 3 tokens/);
    const byRole = (await readJson(path.join(root, 'design', 'migration.json'))).color;
    assert.deepEqual(byRole['#111111'], { background: 'color.ink', border: 'color.ink.soft', '*': 'color.ink' });
    assert.deepEqual(byRole['#131313'], byRole['#111111'], 'what was merged into it is mapped the same way');
    run('design.mjs', ['draft', '--root', root]);
    assert.deepEqual((await readJson(namesFile)).tokens['color-01'], { background: 'color.ink', border: 'color.ink.soft', '*': 'color.ink' }, 'a second draft keeps names given per role');
    await writeJson(namesFile, { tokens: { 'color-01': 'color.ink', 'type-02': 'type.size.body' }, added: { color: { '#1f5ad6': 'color.ink' } } });

    // A second draft keeps the names already given.
    run('design.mjs', ['draft', '--root', root]);
    assert.equal((await readJson(namesFile)).tokens['color-01'], 'color.ink');
    assert.equal((await readJson(namesFile)).added.color['#1f5ad6'], 'color.ink');
  } finally {
    await cleanup();
  }
});

test('backgrounds that the merges turn into one color are pointed out', async () => {
  const { root, cleanup } = await workspace();
  try {
    const color = (id, value, roles) => ({ id, value, renderedCount: Object.values(roles).reduce((a, b) => a + b, 0), roles });
    await writeJson(path.join(root, 'inventory.json'), {
      version: 1, round: 1, items: [],
      tokens: {
        color: [
          color('color-01', '#ffffff', { background: 40 }), // cards
          color('color-02', '#f1f5f9', { background: 7 }), // the page behind them
          color('color-03', '#fefefe', { background: 2 }), // nobody can tell this from white
          color('color-04', '#111111', { text: 90 }),
          color('color-05', '#222222', { text: 5, border: 1 }),
          color('color-06', '#e8f1fb', { background: 1 }), // an information banner
          color('color-07', '#e5e7eb', { border: 30 }),
        ],
        type: [], spacing: [], radius: [], shadow: [],
      },
    });
    await writeJson(path.join(root, 'decisions.json'), {
      version: 1, revision: 1, direction: 'keep',
      items: {
        'color-01': { action: 'adopt' }, 'color-02': { action: 'merge', mergeInto: 'color-01' }, 'color-03': { action: 'merge', mergeInto: 'color-01' },
        'color-04': { action: 'adopt' }, 'color-05': { action: 'merge', mergeInto: 'color-04' },
        'color-07': { action: 'adopt' }, 'color-06': { action: 'merge', mergeInto: 'color-07' },
      },
    });
    const drafted = run('design.mjs', ['draft', '--root', root]);
    const { backgroundsThatMeet: meet } = await readJson(path.join(root, 'design', 'worklist.json'));
    assert.deepEqual(meet.map((m) => [m.becomes, m.were.map((w) => w.id)]), [['color-01', ['color-01', 'color-02', 'color-03']]], JSON.stringify(meet));
    assert.match(drafted, /Background colors that become one \(1;[^\n]*\n {2}color-01 #ffffff \(40\) \+ color-02 #f1f5f9 \(7\) \+ color-03 #fefefe \(2\) -> #ffffff/);
    // Text colors that merge erase no surface.
    assert.ok(!meet.some((m) => m.becomes === 'color-04' || m.becomes === 'color-07'));
    // A background that takes the color of a line is reported on its own: the line would vanish on it.
    const { linesThatMeetBackgrounds: lines } = await readJson(path.join(root, 'design', 'worklist.json'));
    assert.deepEqual(lines.map((m) => [m.becomes, m.backgrounds.map((w) => w.id), m.lines.map((w) => w.id)]), [['color-07', ['color-06'], ['color-07']]], JSON.stringify(lines));
    assert.match(drafted, /A background and a line color that become one \(1;[^\n]*\n {2}color-06 #e8f1fb \(background 1\) \+ color-07 #e5e7eb \(line 30\) -> #e5e7eb/);
    // Two whites a hair apart are reported too: a page and the cards on it are often exactly that.
    await writeJson(path.join(root, 'decisions.json'), { version: 1, revision: 2, direction: 'keep', items: { 'color-01': { action: 'adopt' }, 'color-03': { action: 'merge', mergeInto: 'color-01' } } });
    run('design.mjs', ['draft', '--root', root]);
    assert.deepEqual((await readJson(path.join(root, 'design', 'worklist.json'))).backgroundsThatMeet.map((m) => m.were.map((w) => w.id)), [['color-01', 'color-03']]);
  } finally {
    await cleanup();
  }
});

test('the scans before and after the replacement are compared in numbers', async () => {
  const { root, cleanup } = await workspace();
  try {
    const scanWith = (colors, sizes, buttons) => ({
      version: 1,
      screens: [{ id: 'home', status: 'ok' }, { id: 'orders', status: 'ok' }],
      tokens: {
        color: colors.map(([value, renderedCount]) => ({ value, renderedCount })),
        type: sizes.map(([value, renderedCount]) => ({ property: 'font-size', value, renderedCount })).concat([{ property: 'font-family', value: 'system-ui', renderedCount: 9 }]),
        spacing: [{ value: '8px', renderedCount: 4 }, { value: '0px', renderedCount: 6 }], radius: [], shadow: [],
      },
      clusters: Array.from({ length: buttons }, (_, i) => ({ key: `button-${i}`, kindGuess: 'button', state: 'default' })).concat([{ key: 'b-d', kindGuess: 'button', state: 'disabled' }]),
    });
    await writeJson(path.join(root, 'inventory.json'), { version: 1, round: 1, tokens: { color: [], type: [], spacing: [], radius: [], shadow: [] }, items: [] });
    await writeJson(path.join(root, 'scan.json'), scanWith([['#2563eb', 6], ['#2463eb', 2], ['#2968ec', 2]], [['13px', 5], ['14px', 5]], 5));
    const missing = tryRun('design.mjs', ['compare', '--root', root]);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /There is no scan-after\.json\. Scan the app as it is now, on the side: node capture\.mjs scan --out scan-after\.json/);
    await writeJson(path.join(root, 'scan-after.json'), { ...scanWith([['#2563eb', 9], ['#ff0000', 1]], [['14px', 10]], 2), screens: [{ id: 'home', status: 'ok' }, { id: 'catalog', status: 'ok' }] });
    const cssFile = path.join(root, 'tokens.css');
    await fs.writeFile(cssFile, ':root {\n  --color-blue-600: #2563EB;\n  --color-action: var(--color-blue-600);\n  --font-size-body: 0.875rem;\n  --space-2: 8px;\n}\n');
    const plain = run('design.mjs', ['compare', '--root', root]);
    assert.match(plain, /Before: scan\.json \(2 screens\)\. After: scan-after\.json \(2 screens\)\./);
    assert.match(plain, /colors +3 +2/);
    assert.match(plain, /font sizes +2 +1/);
    assert.match(plain, /looks: button +5 +2/, 'states are not counted as looks');
    assert.match(plain, /did not visit the same screens[^\n]*only before: orders\. only after: catalog\./);
    assert.match(plain, /Add --css/);
    const shares = run('design.mjs', ['compare', '--root', root, '--css', cssFile]);
    assert.match(shares, /colors +3 +2\n +uses on a token value +60\.0% +90\.0%/, 'a reference to another token and a capital letter in a hex value still count');
    assert.match(shares, /font sizes +2 +1\n +uses on a token value +50\.0% +100\.0%/, '0.875rem is 14px');
    assert.match(shares, /spacing values +2 +2\n +uses on a token value +100\.0% +100\.0%/, 'zero needs no token');
    assert.equal(tryRun('design.mjs', ['compare', '--root', root, '--before', path.join(root, 'nothing.json')]).status, 1);
    // A part the scan has no record of (added by hand) carries the same fields as the others, empty.
    await writeJson(path.join(root, 'inventory.json'), { version: 1, round: 1, tokens: { color: [], type: [], spacing: [], radius: [], shadow: [] }, items: [{ id: 'page-header-01', kind: 'PageHeader', name: 'Page header', level: 'composite', renderedCount: 3, urls: ['/'] }] });
    await writeJson(path.join(root, 'decisions.json'), { version: 1, revision: 1, direction: 'keep', items: { 'page-header-01': { action: 'adopt' } } });
    run('design.mjs', ['draft', '--root', root]);
    const added = (await readJson(path.join(root, 'design', 'worklist.json'))).parts[0];
    assert.deepEqual([added.look, added.shifts, added.unsorted, added.lookUnknown], [[], [], {}, true]);
  } finally {
    await cleanup();
  }
});

test('suggestions that cannot all be taken are reported when the inventory is written', async () => {
  const { root, cleanup } = await workspace();
  try {
    await writeJson(path.join(root, 'scan.json'), scanOf([cluster('k1', 'button', 'h1', '#a')], [['#111111', 9], ['#121212', 3], ['#131313', 2], ['#ff0000', 1]]));
    run('inventory.mjs', ['draft', '--root', root]);
    await writeJson(path.join(root, 'curation.json'), {
      values: { color: {
        '#121212': { suggestion: { action: 'merge', mergeInto: '#131313' } },
        '#131313': { suggestion: { action: 'merge', mergeInto: '#111111' } },
        '#111111': { suggestion: { action: 'adopt' } },
        '#ff0000': { suggestion: { action: 'exception' } },
      } },
    });
    // Found while the draft is still open, in the words of the draft...
    assert.match(run('inventory.mjs', ['curate', '--root', root]), /Suggestions that contradict each other \(1\)[^\n]*\n {2}- #121212 is suggested into #131313, which you suggest into #111111; point it at what stays/);
    // ...and again when the inventory is written, which then keeps the draft for the correction.
    const chained = run('inventory.mjs', ['apply', '--root', root]);
    assert.match(chained, /Suggestions that contradict each other \(1\)[^\n]*\n {2}- color-\d+ is suggested into color-\d+, which you suggest into color-\d+; point it at what stays/);
    await writeJson(path.join(root, 'curation.json'), {
      values: { color: { '#121212': { suggestion: { action: 'merge', mergeInto: '#ff0000' } }, '#131313': { suggestion: { action: 'merge', mergeInto: '#111111' } } } },
    });
    assert.match(run('inventory.mjs', ['curate', '--root', root]), /#121212 is suggested into #ff0000, which you suggest as an exception/);
    assert.match(run('inventory.mjs', ['apply', '--root', root]), /is suggested into color-\d+, which you suggest as an exception/);
    await writeJson(path.join(root, 'curation.json'), {
      values: { color: { '#121212': { suggestion: { action: 'merge', mergeInto: '#111111' } }, '#131313': { suggestion: { action: 'merge', mergeInto: '#111111' } } } },
    });
    run('inventory.mjs', ['curate', '--root', root]);
    assert.doesNotMatch(run('inventory.mjs', ['curate', '--root', root]), /contradict/);
    // The same text in two groups is two values: "8px" kept as a spacing step, "8px" merged away as a radius.
    const draftFile = path.join(root, 'inventory.next.json');
    const draft = await readJson(draftFile);
    draft.tokens.spacing = [{ value: '6px', renderedCount: 2, suggestion: { action: 'merge', mergeInto: '8px' } }, { value: '8px', renderedCount: 20, suggestion: { action: 'adopt' } }];
    draft.tokens.radius = [{ value: '8px', renderedCount: 2, suggestion: { action: 'merge', mergeInto: '12px' } }, { value: '12px', renderedCount: 5, suggestion: { action: 'adopt' } }];
    await writeJson(draftFile, draft);
    assert.doesNotMatch(run('inventory.mjs', ['curate', '--root', root]), /contradict/);
    assert.doesNotMatch(run('inventory.mjs', ['apply', '--root', root]), /contradict/);
    assert.equal(await fs.stat(path.join(root, 'inventory.next.json')).catch(() => null), null);
  } finally {
    await cleanup();
  }
});

test('import takes pictures out of an exported file', async () => {
  const { root, cleanup } = await workspace();
  try {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]).toString('base64');
    await writeJson(path.join(root, 'decisions.json'), { version: 1, revision: 7, direction: 'keep', items: { 'button-01': { action: 'adopt' } }, captures: [] });
    const exported = path.join(root, 'decisions (2).json');
    await writeJson(exported, {
      version: 1, revision: 3, direction: 'renew',
      items: {
        'dialog-02': { action: 'redesign', request: 'x', references: [{ dataUrl: `data:image/png;base64,${png}`, note: 'spacing' }, { dataUrl: 'data:text/html;base64,PHNjcmlwdD4=', note: 'not a picture' }] },
        'dialog-03': { action: 'explode' },
      },
      captures: [{ itemId: 'table-01', dataUrl: `data:image/png;base64,${png}`, note: '' }],
    });
    const out = run('import.mjs', ['--root', root]);
    assert.match(out, /pictures written to references\/: 2/);
    assert.match(out, /left out: 1/);
    assert.match(out, /answers this skill does not know[^\n]*dialog-03: "explode"/);
    const doc = await readJson(path.join(root, 'decisions.json'));
    assert.equal(doc.revision, 8, 'the revision ends above both copies');
    assert.equal(doc.direction, 'renew');
    assert.deepEqual(doc.items['dialog-02'].references[0], { note: 'spacing', file: 'references/dialog-02-1.png' });
    assert.equal(doc.items['dialog-02'].references.length, 1, 'what was not a picture leaves no empty entry behind');
    assert.equal(doc.captures[0].file, 'references/capture-table-01-1.png');
    assert.equal((await fs.readFile(path.join(root, 'references', 'dialog-02-1.png'))).length, 40);
    await assert.rejects(fs.stat(exported), 'the exported copy is removed');
    assert.match(run('import.mjs', ['--root', root]), /Nothing to import/);
  } finally {
    await cleanup();
  }
});

test('snapshot numbers its folders and copies project files', async () => {
  const { dir, root, cleanup } = await workspace();
  try {
    await writeJson(path.join(root, 'decisions.json'), { items: {} });
    await fs.writeFile(path.join(dir, 'app.css'), 'a{}');
    assert.match(run('snapshot.mjs', ['--root', root, '--label', 'review']), /history\/001-review/);
    assert.match(run('snapshot.mjs', ['--root', root, '--label', 'replace', '--project-files', 'app.css,../outside.txt'], { cwd: dir }), /history\/002-replace/);
    assert.equal(await fs.readFile(path.join(root, 'history', '002-replace', 'project', 'app.css'), 'utf8'), 'a{}');
    assert.deepEqual((await readJson(path.join(root, 'history', '001-review', 'snapshot.json'))).files.sort(), ['decisions.json', 'state.json']);
  } finally {
    await cleanup();
  }
});

test('tokens become CSS custom properties', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'uiu-tokens-'));
  try {
    const file = path.join(dir, 'design.tokens.json');
    await writeJson(file, {
      color: {
        $type: 'color',
        brandPrimary: { $description: 'Primary action', $value: { colorSpace: 'srgb', components: [0.145, 0.388, 0.922], hex: '#2563EB' } },
        overlay: { $value: { colorSpace: 'srgb', components: [0, 0, 0], alpha: 0.5 } },
        accent: { $value: { colorSpace: 'oklch', components: [0.7, 0.1, 200] } },
        action: { $value: '{color.brandPrimary}' },
        text: { $root: { $value: { colorSpace: 'srgb', components: [0, 0, 0] } }, muted: { $ref: '#/color/overlay' } },
      },
      space: { $type: 'dimension', none: { $value: { value: 0, unit: 'px' } }, md: { $value: { value: 1, unit: 'rem' } } },
      shadow: { card: { $type: 'shadow', $value: { color: '{color.overlay}', offsetX: { value: 0, unit: 'px' }, offsetY: { value: 2, unit: 'px' }, blur: { value: 8, unit: 'px' }, spread: { value: 0, unit: 'px' } } } },
      text: { body: { $type: 'typography', $value: { fontFamily: ['Noto Sans', 'sans-serif'], fontSize: '{space.md}', fontWeight: 'bold', letterSpacing: { value: 0, unit: 'px' }, lineHeight: 1.5 } } },
    });
    const css = run('tokens-to-css.mjs', [file, '--prefix', 'app']);
    for (const line of [
      '--app-color-brand-primary: #2563eb;',
      '--app-color-overlay: rgb(0 0 0 / 0.5);',
      '--app-color-accent: oklch(0.7 0.1 200);',
      '--app-color-action: var(--app-color-brand-primary);',
      '--app-color-text: #000000;',
      '--app-color-text-muted: var(--app-color-overlay);',
      '--app-space-none: 0px;',
      '--app-space-md: 1rem;',
      '--app-shadow-card: 0px 2px 8px 0px var(--app-color-overlay);',
      '--app-text-body-font-family: "Noto Sans", sans-serif;',
      '--app-text-body-font-size: var(--app-space-md);',
      '--app-text-body-font-weight: 700;',
      '--app-text-body-line-height: 1.5;',
      '/* Primary action */',
    ]) assert.ok(css.includes(line), `missing: ${line}\n${css}`);
    const contrast = tryRun('tokens-to-css.mjs', [file, '--contrast', 'color.text:#ffffff,#999999:#ffffff']);
    assert.match(contrast.stdout, /color\.text on #ffffff: 21:1 {2}passes for text/);
    assert.match(contrast.stdout, /#999999 on #ffffff: 2\.84:1 {2}fails/);
    assert.equal(contrast.status, 2);
    const unknown = tryRun('tokens-to-css.mjs', [file, '--contrast', 'color.txt:#ffffff,color.overlay:#ffffff']);
    assert.match(unknown.stdout, /color\.txt on #ffffff: cannot compare \(there is no token named color\.txt\)/, 'a mistyped name is told apart from a color that cannot be measured');
    assert.match(unknown.stdout, /color\.overlay on #ffffff: cannot compare \(color\.overlay is not an opaque sRGB color\)/);
    assert.equal(unknown.status, 2);
    await writeJson(file, { color: { a: { $type: 'color', $value: '{color.missing}' } } });
    assert.match(tryRun('tokens-to-css.mjs', [file]).stderr, /unknown reference \{color\.missing\}/);

    // A token under a token would vanish from the CSS without a word.
    await writeJson(file, { color: { $type: 'color', text: { $value: '#111111', muted: { $value: '#666666' } } } });
    for (const extra of [[], ['--contrast', 'color.text:#ffffff']]) {
      const nested = tryRun('tokens-to-css.mjs', [file, ...extra]);
      assert.equal(nested.status, 1);
      assert.match(nested.stderr, /color\.text: a token cannot hold other tokens \(muted\)[\s\S]*\$root/);
      assert.equal(nested.stdout, '', 'nothing is written');
    }
    // References that go round in a circle, directly or through a part of a value.
    await writeJson(file, { a: { $type: 'color', $value: '{b}' }, b: { $type: 'color', $value: '{c}' }, c: { $type: 'color', $value: '{a}' }, ok: { $type: 'color', $value: '#000000' } });
    const loop = tryRun('tokens-to-css.mjs', [file]);
    assert.equal(loop.status, 1);
    assert.match(loop.stderr, /a -> b -> c -> a: these references form a loop/);
    assert.equal(loop.stderr.match(/form a loop/g).length, 1, 'one loop is reported once');
    await writeJson(file, { shade: { $type: 'shadow', $value: { color: '{ink}', offsetX: '0px', offsetY: '0px' } }, ink: { $type: 'color', $value: { $ref: '#/shade/$value/color' } } });
    assert.match(tryRun('tokens-to-css.mjs', [file]).stderr, /these references form a loop/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('a change of fragment alone is recognized as staying in the document', async () => {
  const { staysInDocument } = await load('lib', 'common.mjs');
  const base = 'http://127.0.0.1:3000';
  assert.equal(staysInDocument(`${base}/#/items`, '/#/settings', base), true, 'a hash-routed app: another route');
  assert.equal(staysInDocument(`${base}/#/items`, '/#/items', base), true, 'the same route again');
  assert.equal(staysInDocument(`${base}/orders`, '/orders#totals', base), true);
  assert.equal(staysInDocument(`${base}/orders#totals`, '/orders', base), true);
  assert.equal(staysInDocument(`${base}/orders`, '/orders', base), false, 'without a fragment the browser loads the page again by itself');
  assert.equal(staysInDocument(`${base}/orders`, '/customers#top', base), false);
  assert.equal(staysInDocument(`${base}/orders?page=1#a`, '/orders?page=2#a', base), false);
  assert.equal(staysInDocument('about:blank', '/#/items', base), false);
  assert.equal(staysInDocument('http://other.example/#/items', '/#/items', base), false);
});

test('a route kept after "#" counts as part of where an address points', async () => {
  const { placeOf } = await load('lib', 'common.mjs');
  const base = 'http://127.0.0.1:3000';
  assert.equal(placeOf('/orders/', base), '/orders');
  assert.equal(placeOf('/orders?page=2', base), '/orders');
  assert.equal(placeOf('/', base), '/');
  // An app that routes after "#": signing in moves from one of these to another without the path changing.
  assert.equal(placeOf('/#/login?redirect=%2Fdashboard', base), '#/login');
  assert.equal(placeOf('/#/dashboard', base), '#/dashboard');
  assert.notEqual(placeOf('/#/login', base), placeOf('/#/dashboard', base));
  assert.equal(placeOf('/app/#!/users/', base), '/app#/users');
  // An ordinary anchor is the same place.
  assert.equal(placeOf('/help#billing', base), placeOf('/help', base));
  assert.equal(placeOf('http://[bad', base), null);
});

test('decisions nobody has saved yet start at the round of the inventory', async () => {
  const { root, cleanup } = await workspace();
  try {
    const { readDoc } = await load('lib', 'docs.mjs');
    assert.equal((await readDoc(root, 'decisions')).inventoryRound, 0, 'no inventory yet');
    await writeJson(path.join(root, 'inventory.json'), { version: 1, round: 3, tokens: {}, items: [] });
    assert.equal((await readDoc(root, 'decisions')).inventoryRound, 3);
    assert.deepEqual(await readDoc(root, 'feedback'), { version: 1, revision: 0, items: {} });
    await fs.writeFile(path.join(root, 'decisions.json'), '{ not json');
    await assert.rejects(readDoc(root, 'decisions'), /not valid JSON/, 'a damaged file is an error, not an empty document');
  } finally {
    await cleanup();
  }
});

test('page data cannot break out of its script element', async () => {
  const { embedJson } = await load('lib', 'render.mjs');
  const separator = String.fromCharCode(0x2028);
  const out = embedJson({ note: '</script><script>alert(1)</script>', sep: separator });
  assert.ok(!out.includes('<') && !out.includes(separator));
  assert.equal(JSON.parse(out).note, '</script><script>alert(1)</script>');
});

test('the skill follows the open format', async () => {
  const text = (await fs.readFile(path.join(skill, 'SKILL.md'), 'utf8')).replace(/\r\n/g, '\n');
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text)[1].split('\n');
  assert.deepEqual(front.map((l) => l.split(':')[0]), ['name', 'description'], 'only name and description in the front matter');
  assert.equal(front[0], 'name: ui-unify');
  assert.equal(path.basename(skill), 'ui-unify', 'the folder name matches the skill name');
  assert.ok(front[1].length - 'description: '.length <= 1024);
  assert.ok(text.split('\n').length < 500);
  for (const ref of text.matchAll(/`(references\/[\w.-]+\.md)`/g)) await fs.access(path.join(skill, ref[1]));
  const en = await readJson(path.join(skill, 'assets', 'locales', 'en.json'));
  const ja = await readJson(path.join(skill, 'assets', 'locales', 'ja.json'));
  assert.deepEqual(Object.keys(ja).sort(), Object.keys(en).sort(), 'every language has the same keys');
});

// The files the repository would publish: tracked ones plus new ones that are not
// ignored. Outside a git checkout, every file except working folders.
async function publishedFiles() {
  const git = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: repo, encoding: 'utf8' });
  const files = [];
  if (git.status === 0) files.push(...git.stdout.split('\0').filter(Boolean));
  else {
    async function walk(dir) {
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        if (['.git', '.local', 'node_modules'].includes(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) await walk(full);
        else files.push(path.relative(repo, full));
      }
    }
    await walk(repo);
  }
  const out = [];
  for (const file of files) {
    const bytes = await fs.readFile(path.join(repo, file)).catch(() => null); // deleted but not yet committed
    if (bytes) out.push({ file: file.split(path.sep).join('/'), text: bytes.includes(0) ? '' : bytes.toString('utf8') });
  }
  return out;
}

test('the repository stays free of personal paths', async () => {
  // A home folder followed by a real name. Placeholders such as <you> or $USER pass.
  const home = /(?:\/Users\/|\/home\/|\b[A-Za-z]:\\Users\\)(?![<$%{])[^\s/\\<>'"`*]+/g;
  const hits = [];
  for (const { file, text } of await publishedFiles()) for (const m of text.matchAll(home)) hits.push(`${file}: ${m[0]}`);
  assert.deepEqual(hits, []);
});

test('the repository stays free of product names', async (t) => {
  // The names to look for are kept outside the repository on purpose (a list of
  // product names in the repository would itself break the rule).
  let list = process.env.UIU_BANNED_NAMES || '';
  if (!list.trim()) list = await fs.readFile(path.join(repo, '.local', 'banned-names.txt'), 'utf8').catch(() => '');
  const banned = list.split(/[,\n]/).map((s) => s.replace(/#.*/, '').trim().toLowerCase()).filter(Boolean);
  if (!banned.length) return t.skip('no list of names: set UIU_BANNED_NAMES or write .local/banned-names.txt');
  const hits = [];
  for (const { file, text } of await publishedFiles()) {
    const body = `${file}\n${text}`.toLowerCase();
    for (const name of banned) if (new RegExp(`(^|[^a-z])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`).test(body)) hits.push(`${file}: ${name}`);
  }
  assert.deepEqual(hits, []);
});
