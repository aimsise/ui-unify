# Working on this repository

Notes for anyone changing this repository, person or agent. The README says what the skill does and how to use it.

## Rules

- Write everything in the repository in English: code, comments, documentation, page text keys, commit messages.
- Keep the repository free of the names of AI products, vendors and models: in the skill, in what it generates, and everywhere else. Say "the agent" or "the AI service" instead. The skill must work with any agent.
- Keep it free of personal information: no absolute paths into a home folder, no user names or email addresses taken from the machine. Use relative paths or placeholders such as `<project>`.
- The skill must not depend on the target project's language or framework. The bundled scripts use the Node.js standard library only (Node.js 20 or later). The browser automation library is installed on demand into the working folder, never into the target project.
- `skills/ui-unify/SKILL.md` keeps only `name` and `description` in its front matter and stays under 500 lines. Detail goes into `references/`.
- Page text lives in `skills/ui-unify/assets/locales/`. Every language has the same keys.
- The sample app in `fixtures/sample-app/` is inconsistent on purpose. `PLANTED.md` is its answer key: change the two together.

## Checks

```
npm test             unit tests; run before every commit
npm run test:e2e     the whole flow in a real browser; run after changing scripts or pages
```

The product-name check reads its list from `UIU_BANNED_NAMES` (comma-separated) or, when that is unset, from `.local/banned-names.txt` (one name per line). The list is kept out of the repository on purpose. Without a list the check is skipped, and the test output says so.

## Working files

`.local/` is ignored by git. Use it for notes, scratch work and the name list. Nothing in the repository may depend on it.
