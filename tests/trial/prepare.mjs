#!/usr/bin/env node
// Sets up the folder for one trial: a copy of the skill, the project in a git repository of its own,
// the stand-in for the user, and the brief to hand to a fresh agent session.
//
//   node tests/trial/prepare.mjs <trial> [--into <dir>]
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fingerprints, here, readJson, repo, skillDir, trials, writeJson } from './lib.mjs';

const [name, ...rest] = process.argv.slice(2);
const all = await trials();
const trial = all[name];
if (!trial) {
  console.error(`usage: prepare.mjs <trial> [--into <dir>]\ntrials: ${Object.keys(all).join(', ')}`);
  process.exit(64);
}
const into = rest.includes('--into') ? path.resolve(rest[rest.indexOf('--into') + 1]) : await fs.mkdtemp(path.join(os.tmpdir(), `uiu-trial-${name}-`));
if ((await fs.readdir(into).catch(() => [])).length) {
  console.error(`${into} is not empty. Give an empty or a new folder.`);
  process.exit(1);
}
const T = await fs.realpath(await fs.mkdir(into, { recursive: true }).then(() => into));
const project = path.join(T, trial.project.folder);
const git = (args, cwd = project) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

await fs.cp(skillDir, path.join(T, 'skills', 'ui-unify'), { recursive: true });
await fs.mkdir(path.join(T, 'notes'));
await fs.mkdir(path.join(T, 'hands'));
for (const file of ['user-hands.mjs']) await fs.copyFile(path.join(here, file), path.join(T, 'hands', file));
await fs.copyFile(path.join(here, '..', 'static-server.mjs'), path.join(T, 'hands', 'static-server.mjs'));

await fs.mkdir(project);
git(['init', '--quiet', '--initial-branch', 'main']);
if (trial.project.fixture) {
  await fs.cp(path.join(repo, trial.project.fixture), project, { recursive: true });
  await fs.rm(path.join(project, '.local'), { recursive: true, force: true });
} else {
  // Exactly the pinned commit, without the rest of the history.
  git(['fetch', '--quiet', '--depth', '1', trial.project.git, trial.project.commit]);
  git(['checkout', '--quiet', '--detach', 'FETCH_HEAD']);
  git(['checkout', '--quiet', '-B', 'main']);
}
// Commits made during the trial carry this name, not the one of whoever runs it.
git(['config', 'user.name', 'Trial']);
git(['config', 'user.email', 'trial@example.invalid']);
git(['config', 'commit.gpgsign', 'false']);
if (trial.project.fixture) {
  git(['add', '-A']);
  git(['commit', '--quiet', '-m', 'Initial state']);
}
const firstCommit = git(['rev-parse', 'HEAD']).trim();

const env = [];
if (trial.login) env.push(`export ${trial.login.user}=demo`, `export ${trial.login.password}=${randomBytes(12).toString('hex')}`);
await fs.writeFile(path.join(T, 'env.sh'), `${env.join('\n')}\n`);

const ja = trial.language === 'ja';
const say = (jaText, enText) => `"${ja ? jaText : enText}"`;
const start =
  trial.start === 'static'
    ? say(
        `ビルドはしていません。配布された HTML と css フォルダの CSS を直接編集して使っています(scss フォルダと gulp は使っていません)。確認するときは \`node T/hands/static-server.mjs T/${trial.project.folder} ${trial.port}\` でフォルダをそのまま配信しています`,
        `There is no build. I edit the HTML files and the CSS in the css folder directly (the scss folder and gulp are not used). To look at it I serve the folder as it is: \`node T/hands/static-server.mjs T/${trial.project.folder} ${trial.port}\``,
      )
    : say('README のとおり。ポートは既定のままで大丈夫', 'As the README says. The default port is fine');
const login = trial.login
  ? `${say(`テスト用アカウントは demo。パスワードは自分のシェルで ${trial.login.password} に入れてある`, `The test account is demo. The password is in ${trial.login.password} in my own shell`)}
  - Practical note: your shell does not inherit the user's shell, so run \`. T/env.sh\` at the start of any command that needs those variables. Treat that as the user's environment: source it, never print it, never copy the password into a file or a message.`
  : say('ログインはありません', 'There is no login');
const answers = [
  ['Starting the app', start],
  ['Logging in', login],
  ['Installing the screenshot tool into the workspace', say('はい、入れていいです', 'Yes, go ahead')],
  ['Is `.local` used for anything else in this project', say('いいえ', 'No')],
  ['Screens that need special steps or should be skipped', say('特にない。全部見てほしい', 'None. Please look at all of them')],
  ['An "adjust" with nothing written', say('角を少し丸くしてください', 'Round the corners a little')],
  ['An item left undecided', say('それは例外(そのまま)でお願いします', 'Make that one an exception (leave it as it is)')],
  ['A problem with what something merges into', say('おすすめの方でお願いします', 'Go with what you recommend')],
  ['Approval of the design (tokens and part specifications), and any questions asked with it', trial.wishes ? say('全部おすすめの通りでお願いします', 'Take all of your recommendations') : say('これで進めてください', 'Go ahead with this')],
  ['Whether something you asked for in one place should change everywhere it shows', say('はい、全体で揃えてください', 'Yes, make it the same everywhere')],
  ['Approval of the catalog page', say('見ました。これで大丈夫です', 'I looked at it. It is fine')],
  ['Which file gets the rule for AI agents', say('おすすめのファイルでお願いします', 'The file you recommend')],
  ['Commits', say('区切りごとにコミットしてください', 'Commit at each milestone')],
  ['Final confirmation at the end', say('確認しました。ありがとうございます', 'Confirmed. Thank you')],
  ['Anything else', say('おまかせします', 'I leave it to you')],
];
const request = {
  keep: ['「ui-unify スキルを使って、このアプリのUIを統一したい」', '"Use the ui-unify skill to unify the UI of this app."'],
  renew: ['「ui-unify スキルを使って、このアプリのUIを統一したい。見た目は新しくしたい」', '"Use the ui-unify skill to unify the UI of this app. I want a new look."'],
}[trial.direction][ja ? 0 : 1];
const brief = (await fs.readFile(path.join(here, 'brief.md'), 'utf8'))
  .replaceAll('{{T}}', T)
  .replaceAll('{{FOLDER}}', trial.project.folder)
  .replaceAll('{{LANGUAGE}}', ja ? 'Japanese' : 'English')
  .replaceAll('{{REQUEST}}', request)
  .replaceAll('{{ANSWERS}}', answers.map(([about, answer]) => `- ${about}: ${answer}`).join('\n'));
await fs.writeFile(path.join(T, 'brief.md'), brief);

await writeJson(path.join(T, 'hands', 'trial.json'), { direction: trial.direction, language: trial.language, temper: trial.temper, wishes: Boolean(trial.wishes) });
await writeJson(path.join(T, 'trial.json'), {
  trial: name,
  preparedAt: new Date().toISOString(),
  version: (await readJson(path.join(repo, 'package.json'))).version,
  skill: await fingerprints(),
  project: trial.project.git ? { git: trial.project.git, commit: trial.project.commit } : { fixture: trial.project.fixture },
  folder: trial.project.folder,
  firstCommit,
  port: trial.port,
  wishes: Boolean(trial.wishes),
  own: trial.own || [],
});
process.stdout.write(`Trial "${name}" is ready in ${T}\n  ${trial.what}\nHand ${path.join(T, 'brief.md')} to a fresh agent session as its whole task, with nothing else in its context.\nWhen it has finished: node tests/trial/check.mjs ${T} --record\n`);
