# Working on this repository

Notes for anyone changing this repository, person or agent. The README says what the skill does and how to use it.

## Rules

- Write everything in the repository in English: code, comments, documentation, page text keys, commit messages.
- Keep the repository free of the names of AI products, vendors and models: in the skill, in what it generates, and everywhere else. Say "the agent" or "the AI service" instead. The skill must work with any agent.
- Keep it free of personal information: no absolute paths into a home folder, no user names or email addresses taken from the machine. Use relative paths or placeholders such as `<project>`.
- The skill must not depend on the target project's language or framework. The bundled scripts use the Node.js standard library only (Node.js 20 or later). The browser automation library is installed on demand into the working folder, never into the target project.
- `skills/ui-unify/SKILL.md` keeps only `name` and `description` in its front matter and stays under 500 lines. Detail goes into `references/`.
- Page text lives in `skills/ui-unify/assets/locales/`. Every language has the same keys.
- The sample app in `fixtures/sample-app/` is inconsistent on purpose. `PLANTED.md` is its answer key: change the two together. `fixtures/spa-app/` is its single-page counterpart; its README lists what it exercises.

## Checks

```
npm test               unit tests; run before every commit
npm run test:e2e       the whole flow in a real browser, against fixtures/sample-app
npm run test:spa       the scan against a single-page app, fixtures/spa-app
npm run test:scale     a generated app with hundreds of looks: time limits for the scan and the pages
npm run test:browser   the three browser runs in a row; run after changing scripts or pages
npm run test:real      the scripted half on two public projects, fetched at a pinned commit
npm run trial:records  whether the trial records still match the skill
```

Every pull request runs the unit tests on Linux, macOS and Windows with Node.js 20, 22 and 24, the three browser runs on each system, the public projects on Linux, and the check of the trial records. A change is not done while one of these fails.

## Trials

The guides in `skills/ui-unify/` are instructions for an agent, and no automatic test reads them the way an agent does. A trial does: a fresh agent session, given nothing but the skill and a project, works through all eight stages while a script plays the user on the real pages. `tests/trial/README.md` has the procedure and the rule, in short:

- a change to `SKILL.md` or `references/` needs all three trials again, on the changed text, with their records committed in the same pull request;
- a new version in `package.json` needs all three on exactly what is released, and a person's sorting pass from 1.0.0 on;
- collect changes to the guides and run the trials once, on the final text. What a trial turns up without blocking goes into the next change.

Do not edit a record by hand. The agent session that runs a trial must not have read the skill's guides, scripts or tests, or an earlier trial: the point is an agent that sees the skill for the first time. Start it from a folder outside this repository where you can. A session started inside it carries these notes in its context, which say nothing about how the skill is used, and that much is tolerated.

The workspace files carry a format version (`FORMAT_VERSION` in `scripts/lib/common.mjs`, described in `references/data-formats.md`). Adding an optional field needs nothing. A change that an older copy of the scripts would read wrongly raises the version, and comes with the code that brings an older workspace up to date and a test for it.

The product-name check reads its list from `UIU_BANNED_NAMES` (comma-separated) or, when that is unset, from `.local/banned-names.txt` (one name per line). The list is kept out of the repository on purpose. Without a list the check is skipped, and the test output says so.

## Working files

`.local/` is ignored by git. Use it for notes, scratch work and the name list. Nothing in the repository may depend on it.
