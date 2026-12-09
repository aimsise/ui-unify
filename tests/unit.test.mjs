// Checks that need no browser. Run with: node --test tests/
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skill = path.join(repo, 'skills', 'ui-unify');
const scripts = path.join(skill, 'scripts');
const run = (script, args, options = {}) => execFileSync(process.execPath, [path.join(scripts, script), ...args], { encoding: 'utf8', ...options });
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
  const { colorDistance, contrastRatio, similarColors } = await import(path.join(scripts, 'lib', 'color.mjs'));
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
    const clusters = [cluster('button-aaa', 'button', 'aaa', '#a', 9), cluster('button-bbb', 'button', 'bbb', '#b', 4), cluster('box-noise', 'box', 'nnn', '#n', 1), { ...cluster('button-disabled-ddd', 'button', 'ddd', '#d', 1), state: 'disabled' }];
    await writeJson(path.join(root, 'scan.json'), scanOf(clusters, [['#111111', 10], ['#121212', 2]]));
    run('inventory.mjs', ['draft', '--root', root]);
    await writeJson(path.join(root, 'curation.json'), {
      kinds: { Button: { label: 'Buttons' } },
      drop: ['box-noise'],
      fold: { 'button-disabled-ddd': 'button-aaa' },
      set: { 'button-aaa': { name: 'Primary', usageCount: 6 }, 'button-bbb': { suggestion: { action: 'merge', mergeInto: 'button-aaa', reason: 'same role' }, overlaps: ['form'] } },
      values: { color: { '#121212': { suggestion: { action: 'merge', mergeInto: '#111111', reason: 'near' } } } },
      add: [{ key: 'form', kind: 'SearchForm', level: 'composite', name: 'Search', capture: { screen: 'home', selector: 'form' } }],
    });
    assert.match(run('inventory.mjs', ['curate', '--root', root]), /added 1, changed 2, folded 1, dropped 1, values changed 1\n {2}parts now: 3/);
    assert.match(run('inventory.mjs', ['list', '--root', root]), /button-aaa\s+Button\s+new\s+9/);
    assert.match(run('inventory.mjs', ['list', '--root', root, '--values']), /#121212\s+2\s+merge -> #111111/);
    await writeJson(path.join(root, 'curation.json'), { ...(await readJson(path.join(root, 'curation.json'))), drop: ['box-noise', 'no-such-key'] });
    const again = tryRun('inventory.mjs', ['curate', '--root', root]);
    assert.equal(again.status, 2);
    assert.match(again.stdout, /Not found[\s\S]*drop: no-such-key/);
    assert.ok(!/box-noise|button-disabled-ddd/.test(again.stdout.split('Not found')[1]), 'what an earlier run handled is not reported again');
    await writeJson(path.join(root, 'curation.json'), { ...(await readJson(path.join(root, 'curation.json'))), drop: ['box-noise'] });
    run('inventory.mjs', ['apply', '--root', root]);
    let inv = await readJson(path.join(root, 'inventory.json'));
    assert.deepEqual(inv.items.map((i) => i.id).sort(), ['button-01', 'button-02', 'search-form-01']);
    assert.deepEqual(inv.items.find((i) => i.id === 'button-01').variantHashes, ['ddd']);
    assert.deepEqual(inv.items.find((i) => i.id === 'button-02').overlaps, ['search-form-01']);
    assert.equal(inv.keys['button-aaa'], 'button-01');
    assert.ok(!('curated' in inv));

    // Next round: the same file, the same keys.
    run('inventory.mjs', ['draft', '--root', root]);
    const second = tryRun('inventory.mjs', ['curate', '--root', root]);
    assert.equal(second.status, 0, second.stdout);
    assert.ok(!second.stdout.includes('Not found'));
    run('inventory.mjs', ['apply', '--root', root]);
    inv = await readJson(path.join(root, 'inventory.json'));
    assert.deepEqual(inv.items.map((i) => i.id).sort(), ['button-01', 'button-02', 'search-form-01']);
    assert.equal(inv.items.find((i) => i.id === 'button-02').suggestion.mergeInto, 'button-01');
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
        'button-01': { action: 'exception' },
        'button-02': { action: 'merge', mergeInto: 'button-01' },
        'button-03': { action: 'merge', mergeInto: 'button-04' },
        'button-04': { action: 'merge', mergeInto: 'button-03' },
        'button-05': { action: 'merge', mergeInto: 'color-01' },
        'color-01': { action: 'adjust' },
        'ghost-01': { action: 'adopt' },
      },
    });
    const text = run('status.mjs', ['--root', root]);
    assert.match(text, /button-02: merges into button-01, which is an exception/);
    assert.match(text, /button-03: merge targets form a loop/);
    assert.match(text, /button-05: merges into color-01, which is a different kind of thing/);
    assert.match(text, /ghost-01: decided, but not in the inventory/);
    assert.match(text, /color-01: "adjust" without saying what to change/);
    assert.match(text, /direction \(keep \/ renew\) is not chosen/);
    const json = JSON.parse(run('status.mjs', ['--root', root, '--json']));
    assert.equal(json.decisions.tally.merge, 4);
    run('status.mjs', ['--root', root, '--set-stage', '5', '--next', 'Propose tokens.']);
    const state = await readJson(path.join(root, 'state.json'));
    assert.equal(state.stageName, 'design');
    assert.equal(state.next, 'Propose tokens.');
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
      items: { 'dialog-02': { action: 'redesign', request: 'x', references: [{ dataUrl: `data:image/png;base64,${png}`, note: 'spacing' }, { dataUrl: 'data:text/html;base64,PHNjcmlwdD4=', note: 'not a picture' }] } },
      captures: [{ itemId: 'table-01', dataUrl: `data:image/png;base64,${png}`, note: '' }],
    });
    const out = run('import.mjs', ['--root', root]);
    assert.match(out, /pictures written to references\/: 2/);
    assert.match(out, /left out: 1/);
    const doc = await readJson(path.join(root, 'decisions.json'));
    assert.equal(doc.revision, 8, 'the revision ends above both copies');
    assert.equal(doc.direction, 'renew');
    assert.deepEqual(doc.items['dialog-02'].references[0], { note: 'spacing', file: 'references/dialog-02-1.png' });
    assert.ok(!('dataUrl' in doc.items['dialog-02'].references[1]) && !('file' in doc.items['dialog-02'].references[1]));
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
    await writeJson(file, { color: { a: { $type: 'color', $value: '{color.missing}' } } });
    assert.match(tryRun('tokens-to-css.mjs', [file]).stderr, /unknown reference \{color\.missing\}/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('page data cannot break out of its script element', async () => {
  const { embedJson } = await import(path.join(scripts, 'lib', 'render.mjs'));
  const separator = String.fromCharCode(0x2028);
  const out = embedJson({ note: '</script><script>alert(1)</script>', sep: separator });
  assert.ok(!out.includes('<') && !out.includes(separator));
  assert.equal(JSON.parse(out).note, '</script><script>alert(1)</script>');
});

test('the skill follows the open format', async () => {
  const text = await fs.readFile(path.join(skill, 'SKILL.md'), 'utf8');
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
