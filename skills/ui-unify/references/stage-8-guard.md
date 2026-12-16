# Stage 8: Guard

Goal: the mess does not grow back. Two guards: a check that finds hard-coded values, and a rule that tells AI agents (and people) to use the design system.

## 1. A check for hard-coded values

Use what the project already has; add no new tool.

- **The project has a style linter or a code linter with style rules**: turn on its rules against literal colors (and literal spacing, radii and shadows where it supports them), with the token files and the files of the exceptions excluded. Fix or annotate what it reports.
- **It has none**: add a small search to the project's existing check or test command, written in whatever the project already uses for scripts. It looks for the old literal values (the keys of `design/migration.json`) and for color literals in general, outside the token files and the exceptions, and fails with the file and line when it finds one. Keep the list of excluded paths next to it, with a comment for each exclusion. The check is committed and the workspace is not: copy the old values into the check itself, so that it reads nothing from the workspace when it runs.

Either way, write down in `DESIGN.md` how to run it and how to mark a deliberate exception.

Run it once now and deal with everything it finds, so it starts clean.

## 2. A rule for AI agents

Agents that work on this project later need to know the system exists. Put a short rule where they will read it:

- If the project already has instruction files for AI agents, add the rule to each of them. Look in the project root and in the configuration folders of the tools the team uses.
- If it has none, create `AGENTS.md` in the project root, the plain, tool-independent convention.

Ask the user which file or files, show the exact text as a diff, and add it only after they agree. Write it in the language those files already use. The content:

```markdown
## UI

- Read DESIGN.md before any UI work.
- Use the shared parts shown on the catalog page (<path or URL>). If none fits, propose a new part or variant first; do not build a one-off.
- Take colors, spacing, type sizes, radii and shadows from the tokens (<path>). Do not hard-code them.
- Run <the check command> before finishing.
```

Keep it this short. A long rule is skimmed.

## 3. Show what changed

Keep the earlier scan, scan once more, and compare the two:

```
node <skill>/scripts/snapshot.mjs --label scan --files scan.json
node <skill>/scripts/capture.mjs scan --only <the ids of the app's own screens>
```

Leave the catalog out with `--only`: it shows every part in every state and would distort the numbers.

Tell the user the before and after in numbers: distinct colors, font sizes, spacing values, button looks and so on. The number of distinct values alone can undersell the result, because the browser's own controls and the exceptions keep rare values alive: also give the share of all uses that now sits on a token value (add up `renderedCount`). Mention what is left on purpose (exceptions, undecided entries, behavior changes put off) so nothing looks forgotten.

## 4. Close

- Stop the local server if it is running, and the app if you started it.
- The workspace `.local/ui-unify/` can stay: it lets the work resume, for the undecided entries or the next round. It is not committed. Tell the user they can delete it whenever they like, and that `history/` holds every earlier state.
- `status.mjs --set-stage 8 --next "Done. Undecided entries can be picked up again at any time." --note "Guards in place; user confirmed."`

## Later

When the user comes back ("the dialog still feels heavy", "we added screens"):

- a change of mind about one part: back to stage 4 for that part, then 5 to 7 for it alone;
- new screens or code: take the inventory again (stage 2). IDs and decisions carry over; only new and changed items need sorting.
