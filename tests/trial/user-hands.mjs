#!/usr/bin/env node
// Stand-in for the user in an unattended trial: opens the page the agent left running,
// in a real browser, and does the user's part by clicking and typing.
//
//   node user-hands.mjs sort <project> [--direction keep|renew] [--temper agreeable|particular]
//   node user-hands.mjs proposals <project>
//
// The defaults come from trial.json next to this file, written by prepare.mjs.
//   agreeable   presses the one-click buttons first, then sorts what is left
//   particular  ignores the suggestions, sorts every card by hand, and changes its mind on a few
// With "wishes" in trial.json the user also asks for things a real person asked for: a color changed
// to a value the app does not have, and later, on one screen, something that concerns every screen.
import { promises as fs } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [command, projectArg, ...rest] = process.argv.slice(2);
const flag = (name, fallback) => (rest.includes(`--${name}`) ? rest[rest.indexOf(`--${name}`) + 1] : fallback);
if (!['sort', 'proposals'].includes(command) || !projectArg) {
  console.error('usage: user-hands.mjs sort|proposals <project> [--direction keep|renew] [--temper agreeable|particular]');
  process.exit(64);
}
const project = path.resolve(projectArg);
const root = path.join(project, '.local', 'ui-unify');
const here = path.dirname(fileURLToPath(import.meta.url));
const stateFile = path.join(here, `state-${path.basename(project)}.json`);
const logFile = path.join(here, `log-${path.basename(project)}.md`);
const readJson = async (file, fallback) => {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (err) {
    if (fallback !== undefined) return fallback;
    throw err;
  }
};
const trial = await readJson(path.join(here, 'trial.json'), {});
const ja = (trial.language || 'ja') === 'ja';
// What the stand-in types and says, in the language of the trial.
const words = (jaText, enText) => (ja ? jaText : enText);
const say = (text) => process.stdout.write(`${text}\n`);
const log = (text) => fs.appendFile(logFile, `${text}\n`);
const fail = async (text) => {
  await log(`\n## ${new Date().toISOString()} ${command}: FAILED\n${text}`);
  say(`The user could not do their part: ${text}`);
  process.exit(2);
};

const links = await readJson(path.join(root, 'tools', 'server.json'), null);
if (!links) await fail('the link does not open. No page is being served for this project right now.');
let chromium;
try {
  ({ chromium } = createRequire(path.join(root, 'tools', 'index.js'))('playwright'));
} catch {
  await fail('no browser tool is installed in the workspace.');
}
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: ja ? 'ja-JP' : 'en-US' })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const saved = () => page.waitForSelector('.status[data-status="saved"]', { timeout: 15000 });
const state = await readJson(stateFile, { revisedDesign: false, revisedCompare: false, runs: 0 });
state.runs += 1;

try {
  if (command === 'sort') await sort();
  else await proposals();
} catch (err) {
  await browser.close();
  await fail(`the page did not behave as expected: ${String(err.message || err).split('\n')[0]}`);
}
await fs.writeFile(stateFile, JSON.stringify(state, null, 2));
await browser.close();

async function open(url, what) {
  try {
    await page.goto(url, { timeout: 15000 });
    await saved();
  } catch {
    throw new Error(`${what} did not open or did not finish loading`);
  }
  await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
}

async function sort() {
  const direction = flag('direction', trial.direction || 'keep');
  const temper = flag('temper', trial.temper || 'agreeable');
  const inventory = await readJson(path.join(root, 'inventory.json'));
  // What the user was handed, kept so that a person can sort the same inventory later (person.mjs).
  const handed = path.join(here, '..', 'handed-over', path.basename(project), '.local', 'ui-unify');
  if (!(await fs.stat(handed).catch(() => null))) {
    await fs.cp(root, handed, { recursive: true, filter: (source) => !['tools', 'history', 'work'].includes(path.relative(root, source).split(path.sep)[0]) });
  }
  await open(links.review, 'the sorting page');
  const lang = await page.getAttribute('html', 'lang');
  const cardCount = await page.locator('.card').count();
  await page.locator(`input[name=direction][value=${direction}]`).check();

  // Take what the page offers in one click first, as a user in a hurry would.
  if (temper === 'agreeable') {
    for (const button of await page.locator('.bulk-twins').all()) if (await button.isVisible()) await button.click();
    for (const button of await page.locator('.bulk-suggestions').all()) if (await button.isVisible()) await button.click();
  }
  await page.waitForTimeout(600);
  await saved();
  const afterBulk = await readJson(path.join(root, 'decisions.json'));
  const decidedAlready = new Set(Object.entries(afterBulk.items || {}).filter(([, d]) => d && d.action).map(([id]) => id));

  const plan = [];
  // Whatever something already merges into has to stay.
  const targets = new Set(Object.values(afterBulk.items || {}).filter((d) => d && d.action === 'merge' && d.mergeInto).map((d) => d.mergeInto));
  for (const id of targets) if (!decidedAlready.has(id)) plan.push({ id, action: 'adopt' });
  for (const id of targets) decidedAlready.add(id);
  const count = (e) => e.renderedCount ?? e.usageCount ?? 0;
  const px = (v) => (/^-?[\d.]+px$/.test(String(v)) ? parseFloat(v) : null);
  for (const [group, list] of Object.entries(inventory.tokens)) {
    const families = new Map();
    for (const entry of list) {
      const key = entry.property || group;
      if (!families.has(key)) families.set(key, []);
      families.get(key).push(entry);
    }
    for (const family of families.values()) {
      const sorted = [...family].sort((a, b) => count(b) - count(a));
      const keepN = Math.min(sorted.length, Math.max(2, Math.ceil(sorted.length * 0.4)));
      const kept = sorted.slice(0, keepN);
      for (const entry of kept) if (!decidedAlready.has(entry.id)) plan.push({ id: entry.id, action: 'adopt' });
      const keptFree = kept.filter((k) => !decidedAlready.has(k.id) || afterBulk.items[k.id].action === 'adopt');
      for (const entry of sorted.slice(keepN)) {
        if (decidedAlready.has(entry.id)) continue;
        let target = null;
        if (group === 'color') {
          const near = Object.entries(entry.similarity || {}).filter(([id]) => keptFree.some((k) => k.id === id)).sort((a, b) => a[1] - b[1])[0];
          if (near && near[1] <= 12) target = near[0];
        } else if (px(entry.value) !== null) {
          const numeric = keptFree.filter((k) => px(k.value) !== null).sort((a, b) => Math.abs(px(a.value) - px(entry.value)) - Math.abs(px(b.value) - px(entry.value)))[0];
          if (numeric) target = numeric.id;
        } else if (keptFree[0]) target = keptFree[0].id;
        if (target) plan.push({ id: entry.id, action: 'merge', target });
        else plan.push({ id: entry.id, action: 'exception', note: words('ここだけの値なのでそのままにします', 'Used only here, so it stays as it is') });
      }
    }
  }

  const kinds = new Map();
  for (const item of inventory.items) {
    if (!kinds.has(item.kind)) kinds.set(item.kind, []);
    kinds.get(item.kind).push(item);
  }
  const requests = [
    words('もう少し落ち着いた印象にしたいです。余白を広めに、角は少し丸く。', 'I want it calmer: more room around things, corners a little rounder.'),
    words('今のものは古く見えるので、すっきりした見た目に作り直してください。', 'This one looks dated. Please redo it with a cleaner look.'),
  ];
  let redesigns = 0;
  let adjusts = 0;
  let bareAdjust = null;
  let undecided = null;
  const largest = [...kinds.values()].sort((a, b) => b.length - a.length)[0];
  for (const list of kinds.values()) {
    const sorted = [...list].sort((a, b) => count(b) - count(a));
    const free = sorted.filter((i) => !decidedAlready.has(i.id));
    free.forEach((item, index) => {
      if (item.level === 'screen' || item.kind === 'Screen') return plan.push({ id: item.id, action: 'adopt' });
      if (item.captureStatus === 'missed') return plan.push({ id: item.id, action: 'exception', note: words('写真がないので今回は触らないでください', 'There is no picture, so leave it alone this time') });
      if (list === largest && index === free.length - 1 && free.length > 3 && !undecided) return (undecided = item.id);
      if (index === 0) return plan.push({ id: item.id, action: 'adopt' });
      if (index === 1 && free.length >= 3 && redesigns < requests.length) return plan.push({ id: item.id, action: 'redesign', note: requests[redesigns++] });
      if (index === 2 && adjusts < 2) {
        adjusts += 1;
        if (!bareAdjust) return plan.push({ id: (bareAdjust = item.id), action: 'adjust' });
        return plan.push({ id: item.id, action: 'adjust', note: words('文字を少し大きくしてください', 'Make the text a little larger') });
      }
      const overlap = (item.overlaps || []).find((id) => plan.some((p) => p.id === id && p.action === 'adopt'));
      if (overlap) return plan.push({ id: item.id, action: 'merge', target: overlap });
      if (count(item) <= 1) return plan.push({ id: item.id, action: 'exception', note: words('この画面だけのものなのでそのままで', 'Only on this screen, so leave it') });
      return plan.push({ id: item.id, action: 'adopt' });
    });
  }

  // A wish for a value the app does not have yet: the most used color that is not a gray, a little darker.
  if (trial.wishes) {
    const spread = (hex) => {
      const match = /^#([0-9a-f]{6})/i.exec(String(hex));
      if (!match) return 0;
      const channels = [0, 2, 4].map((at) => parseInt(match[1].slice(at, at + 2), 16));
      return Math.max(...channels) - Math.min(...channels);
    };
    const wish = [...(inventory.tokens.color || [])].filter((entry) => spread(entry.value) >= 60).sort((a, b) => count(b) - count(a))[0];
    if (wish) {
      const note = words('この色を、ほんの少しだけ濃くしてください', 'Make this color just a little darker');
      const step = plan.find((p) => p.id === wish.id);
      if (step) Object.assign(step, { action: 'adjust', note, target: undefined });
      else plan.push({ id: wish.id, action: 'adjust', note });
      state.wish = { id: wish.id, value: wish.value };
    }
  }

  const keys = { adopt: '1', adjust: '2', redesign: '3', merge: '4', exception: '5' };
  const problems = [];
  for (const step of plan) {
    const card = page.locator(`#c-${step.id}`);
    try {
      await card.scrollIntoViewIfNeeded({ timeout: 4000 });
      await card.focus();
      await page.keyboard.press(keys[step.action]);
      if (step.action === 'merge') {
        await card.locator('.pick-target').click();
        const row = page.locator(`dialog.picker .picker-row[data-id="${step.target}"]`);
        if (await row.isEnabled()) await row.click();
        else {
          await page.keyboard.press('Escape');
          await card.focus();
          await page.keyboard.press('1');
          step.action = 'adopt (its merge target could not be picked)';
        }
      }
      if (step.note) await card.locator('.card-form textarea').first().fill(step.note);
    } catch (err) {
      problems.push(`${step.id}: ${String(err.message).split('\n')[0]}`);
    }
  }
  // A user who decides by hand also changes their mind: away from an answer and back again.
  const secondThoughts = temper === 'particular' ? plan.filter((step) => step.action === 'adopt').slice(0, 3) : [];
  for (const step of secondThoughts) {
    const card = page.locator(`#c-${step.id}`);
    try {
      await card.scrollIntoViewIfNeeded({ timeout: 4000 });
      await card.focus();
      await page.keyboard.press(keys.exception);
      await page.waitForTimeout(150);
      await card.focus();
      await page.keyboard.press(keys.adopt);
    } catch (err) {
      problems.push(`${step.id} (second thoughts): ${String(err.message).split('\n')[0]}`);
    }
  }
  await page.waitForTimeout(800);
  await saved();
  const finish = (await page.locator('#finish').innerText().catch(() => '')).replace(/\n+/g, ' / ');
  const doc = await readJson(path.join(root, 'decisions.json'));
  const tally = {};
  for (const d of Object.values(doc.items || {})) if (d && d.action) tally[d.action] = (tally[d.action] || 0) + 1;
  const total = inventory.items.length + Object.values(inventory.tokens).flat().length;
  await log(
    `\n## ${new Date().toISOString()} sort (${direction}, ${temper}, page language ${lang})\n- cards on the page: ${cardCount}, inventory entries: ${total}\n- on disk afterwards: ${JSON.stringify(tally)}, direction ${doc.direction}\n- taken in bulk before the plan: ${decidedAlready.size}\n- decided by hand: ${plan.length}, of which merged through the picker: ${plan.filter((p) => p.action === 'merge').length}, changed and changed back: ${secondThoughts.length}\n- left undecided on purpose: ${undecided}\n- "adjust" with no note on purpose: ${bareAdjust}\n- a wish for a value the app does not have: ${state.wish ? `${state.wish.id} (${state.wish.value})` : 'none'}\n- steps that failed: ${problems.length}${problems.map((p) => `\n  - ${p}`).join('')}\n- page errors: ${errors.length}${errors.map((p) => `\n  - ${p}`).join('')}\n- closing panel: ${finish.slice(0, 600)}`,
  );
  say('The user opened the sorting page and worked through it. Their message:');
  say(words('「仕分け終わりました。続きをお願いします」', '"I have finished sorting. Please go on."'));
}

async function proposals() {
  await open(links.proposals, 'the proposals page');
  const doc = await readJson(path.join(root, 'proposals.json'));
  const before = await readJson(path.join(root, 'feedback.json'), { items: {} });
  const done = [];
  const problems = [];
  for (const [id, proposal] of Object.entries(doc.items || {})) {
    if (proposal.status && proposal.status !== 'open') continue;
    const latest = proposal.rounds[proposal.rounds.length - 1];
    const answer = before.items?.[id];
    if (answer && answer.verdict && answer.round === latest.round) continue;
    const compare = latest.options.some((o) => o.before || o.after);
    const single = latest.options.length === 1;
    const item = page.locator(`#p-${id}`);
    try {
      await item.scrollIntoViewIfNeeded({ timeout: 4000 });
      const shown = await item.locator('.options > .option:not(.option-now)').count();
      if (shown < latest.options.length) throw new Error(`only ${shown} of ${latest.options.length} proposals are shown`);
      let verdict = 'approve';
      let comment = '';
      if (compare && !state.revisedCompare) {
        state.revisedCompare = true;
        verdict = 'revise';
        comment = words('全体はよいのですが、見出しとその下の内容の間が詰まって見えます。少し広げてください。', 'Fine overall, but the heading sits too close to what is under it. Open that up a little.');
        // Said on one screen, but about a color every screen uses.
        if (trial.wishes && state.wish) {
          comment = words('この画面を見て気づきました。濃くしてもらった色は、元の色のほうに少しだけ戻してください。', 'Seeing it on this screen: the color I asked you to darken, take it back a little towards what it was.');
          state.spread = id;
        }
      } else if (!compare && !state.revisedDesign && latest.round === 1) {
        state.revisedDesign = true;
        verdict = 'revise';
        comment = words('この案をもとに、角をもう少し丸く、色は今より少し落ち着かせてください。', 'Start from this one, but round the corners a little more and calm the colors down a little.');
      }
      const letter = latest.options[Math.min(1, latest.options.length - 1)].id;
      await item.locator(`.verdicts .choice.tone-${verdict}`).click();
      if (!single) await item.locator(`.options > .option[data-option="${letter}"] .attach-add .btn`).first().click();
      if (comment) await item.locator('.verdict textarea').fill(comment);
      done.push(`${id}: ${verdict}${single ? '' : ` ${letter}`}${comment ? ' (with a comment)' : ''}`);
    } catch (err) {
      problems.push(`${id}: ${String(err.message).split('\n')[0]}`);
    }
  }
  await page.waitForTimeout(800);
  await saved();
  const finish = (await page.locator('#finish').innerText().catch(() => '')).replace(/\n+/g, ' / ');
  await log(`\n## ${new Date().toISOString()} proposals\n- answered: ${done.length}${done.map((p) => `\n  - ${p}`).join('')}\n- failed: ${problems.length}${problems.map((p) => `\n  - ${p}`).join('')}\n- page errors: ${errors.length}${errors.map((p) => `\n  - ${p}`).join('')}\n- closing panel: ${finish.slice(0, 400)}`);
  if (!done.length && !problems.length) {
    say('The user opened the proposals page. Nothing there was waiting for an answer. Their message:');
    say(words('「ページを見ましたが、答えるところが見当たりませんでした」', '"I looked at the page but found nothing to answer."'));
    return;
  }
  say('The user opened the proposals page and answered what was waiting. Their message:');
  say(problems.length ? words('「答えを入れました。ただ、うまく表示されていない項目がありました」', '"I put my answers in, but some items were not shown properly."') : words('「ページに答えを入れました。続きをお願いします」', '"I put my answers in the page. Please go on."'));
}
