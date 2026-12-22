# Stage 8: Guard

Goal: the mess does not grow back. Two guards: a check that finds hard-coded values, and a rule that tells AI agents (and people) to use the design system.

## 1. A check for hard-coded values

Use what the project already has; add no new tool.

- **The project has a style linter or a code linter with style rules**: turn on its rules against literal colors (and literal spacing, radii and shadows where it supports them), with the token files and the files of the exceptions excluded. Fix or annotate what it reports.
- **It has none**: add a small search to the project's existing check or test command, written in whatever the project already uses for scripts (where there is no such command either, one script file of its own, in the language the project's other tooling uses, and a line in the project's README on how to run it). It looks for the old literal values (the keys of `design/migration.json`) and for color literals in general, outside the token files and the exceptions, and fails with the file and line when it finds one. Keep the list of excluded paths next to it, with a comment for each exclusion. Exclude the token files and what is not the project's (packages, copies from a CDN, generated output), and nothing else. A style sheet the project owns is checked, however large it is: after stage 7 it holds references to tokens, and a check that looks away from it guards very little. It may still hold literals nobody sorted, in a framework's rules for parts no screen shows (see stage 6). Do not exclude the file for them: give the check a list of exactly those values for exactly that file, with a comment that says what they are (what `design.mjs apply` lists as not covered, less what became a token, is that list). Any other literal in that file still fails, and so does one of the listed values in any other file. Where a file that is not theirs was overridden instead of edited, say in `DESIGN.md` that its values lie outside the check. The check is committed and the workspace is not: copy the old values into the check itself, so that it reads nothing from the workspace when it runs.

Either way, write down in `DESIGN.md` how to run it and how to mark a deliberate exception.

Two things a home-made search needs:

- **A way to mark an exception where it is**: a comment with a fixed word on the same line or the line above, which the search skips: `ui-exception: landing page only`, the word stage 7 already used for what it left alone. Excluding whole files hides too much. The literals of the exception values that kept parts use (see stage 5) are marked this way inside the shared part.
- **Care with what looks like a color**: `#1042` as an order number, `#top` as an anchor and an ID selector such as `#fade` all match a naive pattern for hex colors. Search inside style rules and style attributes rather than in all text, or require a property name before the value.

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

Scan the app once more, on the side, and compare it with the scan the inventory was built from:

```
node <skill>/scripts/capture.mjs scan --out scan-after.json --only <the ids of the app's own screens>
node <skill>/scripts/design.mjs compare --css <path>/tokens.css
```

`--out` writes the new scan next to the first one and leaves `scan.json`, its thumbnails and the screen pictures alone: the inventory, the review page and a later inventory round rest on those. Leave the catalog out with `--only`: it shows every part in every state and would distort the numbers.

`compare` prints, before and after (add `--changes` for the list value by value): distinct colors, font sizes, font families, spacing values, radii and shadows, the looks per kind of part, and (with `--css`) the share of all uses that sits on a token value. It warns when the two scans did not visit the same screens.

Tell the user these numbers. The number of distinct values alone can undersell the result, because the browser's own controls and the exceptions keep rare values alive: that is what the share of uses is for. Mention what is left on purpose (exceptions, undecided entries, behavior changes put off) so nothing looks forgotten.

## 4. Close

- Stop the local server if it is running, and the app if you started it.
- The workspace `.local/ui-unify/` can stay: it lets the work resume, for the undecided entries or the next round. It is not committed. Tell the user they can delete it whenever they like, and that `history/` holds every earlier state.
- `status.mjs --set-stage 8 --next "Done. Undecided entries can be picked up again at any time." --note "Guards in place; user confirmed."`

## Later

When the user comes back ("the dialog still feels heavy", "we added screens"):

- a change of mind about one part: back to stage 4 for that part, then 5 to 7 for it alone;
- new screens or code: take the inventory again (stage 2). IDs and decisions carry over; only new and changed items need sorting.
