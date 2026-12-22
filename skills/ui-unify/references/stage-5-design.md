# Stage 5: Design

Goal: the user has approved, in writing, the tokens and the specification of every shared part. This is the last stage in which nothing in the app changes: drafts go into `.local/ui-unify/design/`.

## Start from the worklist

```
node <skill>/scripts/design.mjs draft
```

It follows every merge to its end and writes `design/worklist.json`: each value and part that stays, everything it stands in for with the usage counts, the exceptions, what was retired, and what is not settled. For each part that stays it lists the sorted values its look is made of and says where each one went (`shifts`), and what the look has that nobody sorted (`unsorted`). It also starts `design/names.json`, one empty line per kept value. Read its output: it names what is not settled and what was retired while in use. See `data-formats.md` for the fields.

It also lists **background colors that become one** (`backgroundsThatMeet`), however close the colors are, and **a background that takes the color of a line** or the other way round (`linesThatMeetBackgrounds`). Each merge looked harmless when it was sorted, but two surfaces that were told apart by those colors (the page and the cards on it, an information banner and a plain panel) will look the same, and a hairline in the color of the surface it sits on is gone. Many of these are harmless (two whites that were never side by side). Open the screens that use them. Where a distinction that matters would be lost, tell the user before you draft anything on top of it, with your recommendation (usually: keep the lesser color as a value of its own), and change the decision only when they agree.

Those warnings cover colors only. Read the `replaces` list of every other kept value as well: a merge can flatten the type scale (a heading size into the text size), turn a circle (`50%`) into a rounded corner, give a dialog the shadow of a card, or put a monospace font into a text font. Where a merge changes how something reads, raise it the same way. When there are many such points (or many exceptions that belong to one set, such as the tones of the alerts), ask about them in one message, grouped, with one recommendation per group, and record the answer in one change to `decisions.json`.

The script does the counting; the naming, the wording and every judgment are yours. Work from the worklist rather than from the two source files, and run `draft` again whenever a decision changes.

## What to draft

### 1. Tokens: `design/design.tokens.json`

Use the Design Tokens Format Module 2025.10, the stable, tool-independent format:

- a token is an object with `$value`; `$type` may sit on the token or on a group above it;
- colors are objects: `{ "colorSpace": "srgb", "components": [0.145, 0.388, 0.922], "hex": "#2563eb" }`, with optional `alpha`;
- sizes are `{ "value": 16, "unit": "px" }` (`px` or `rem`);
- a reference to another token is `"{color.brand.primary}"`;
- a token cannot hold other tokens. A name that is a value and a group at once (`color.text` next to `color.text.muted`) keeps its own value in a token named `$root` inside the group: `"text": { "$root": { "$value": ... }, "muted": { "$value": ... } }`. `{color.text}` and `--color-text` work as before. `tokens-to-css.mjs` refuses a token nested under a token, and references that go round in a circle;
- a value that is not a length (a radius of `50%`) is written as a plain string and passes through unchanged;
- a font family is one name or an array of names, most wanted first (`["Inter", "system-ui", "sans-serif"]`); a list written as CSS writes it, with commas, passes through unchanged;
- composite types: `shadow` (`color`, `offsetX`, `offsetY`, `blur`, `spread`, optional `inset`), `typography` (`fontFamily`, `fontSize`, `fontWeight`, `letterSpacing`, `lineHeight` as a plain number), `border`, `transition`.

How to get from the decisions to tokens:

- every value sorted as **adopt** or **adjust** becomes a token (with the adjustment applied);
- every value sorted as **merge** maps to the token of its target;
- with the direction "renew", the values come from the chosen overall look instead, and the old values all map to their nearest new token (see "With the direction renew" below);
- give two layers where it helps: plain scales (`color.blue.600`, `space.4`) and names by purpose that refer to them (`color.action`, `color.text.muted`). Parts use the names by purpose;
- parts also need sizes nobody sorted, because the inventory does not list them: line widths, control heights, font weights, line heights, the opacity of a disabled control. Take them from the adopted parts as they are today (each part's `unsorted` in the worklist has the weights, line heights and line widths the scan saw) and give them groups of their own (`size.*`, `opacity.*`). Nothing visible changes, so they need no sorting, but list them in your summary. The sizes of the page frame (the height of the header, the width of a side bar, the widest the content gets) are handled the same way when the code repeats them: one token each, at today's value. Where two screens disagree about such a size, that is a visible change: ask which one stays.

**When a decision about a value and a decision about a part disagree:**

- a part sorted as adopt or adjust that uses a value merged into another takes the merge target. List every shift this causes under that part in `parts.md` ("13px becomes 14px"), so the user sees it before approving. The worklist has these lines ready in each part's `shifts`;
- a part sorted as an exception keeps its values exactly, merged or not;
- a part that stays and uses a value sorted as an exception (its `shifts` say "no token"): the value stays a literal, written once in the shared part's own styles and listed with the exceptions in `DESIGN.md`, where the check of stage 8 lets it pass. When several kept parts use it, or it belongs to a set whose other members are tokens (the tones of an alert or a badge), recommend that it becomes a token after all. That is a change of the user's decision: ask, set the value to "adopt" in `decisions.json` (raise `revision`) when they agree, and run `draft` again. Do not give it a token on your own;
- a decided proposal that uses a value the user merged away or one the app never had, or that leaves an adopted value with nothing using it: ask, with your recommendation.

The old-to-new mapping goes to `design/migration.json`:

```json
{ "color": { "#2968ec": "color.action", "#2463eb": "color.action" }, "radius": { "6px": "radius.control" } }
```

Stage 7 replaces by this map, and stage 8 searches for the old values with it. Do not write it by hand: give each kept value its token name in `design/names.json`, then

```
node <skill>/scripts/design.mjs map
```

writes the map, with everything merged into a value following that value. It ends with an error, naming what is wrong, while a kept value has no name, a name is given to a value that does not stay, a name is not a token in `design/design.tokens.json`, or `design/parts.md` leaves out a part that stays or one that is merged into it. Run it again until it has nothing to fix.

- The keys are the values as the browser computes them. The code may spell the same value otherwise (`#fff`, `rgb()`, a color name, `1.5em`): note the spellings you find.
- A color with several jobs (white as surface and as text on a button) maps to its scale token; say which purpose name applies in which role. When the jobs need different tokens, name the value per role in `names.json` instead of with one name: `"color-07": { "border": "color.line", "text": "color.text.muted", "*": "color.gray.300" }`. The roles are the ones the worklist shows for the value and for everything merged into it (`text`, `background`, `border`; `padding`, `margin`, `gap` for spacing), and `"*"` is every other use. The map then carries one token per role.
- Two kept values may share one token (the new scale has fewer steps than the user kept): give both the same name and say so in the summary.
- A kept color that fails the contrast check below keeps its token and gets a corrected value. List each such change in the summary and in `DESIGN.md` (old value, new value, the pair it failed on): the user sorted the old value and has to see that it moved.
- Add the values the scan could not count (hover and focus colors, pseudo-elements, SVG fills; see your notes in `discovery.md`) by searching the code, under `added` in `design/names.json`. For a plain style sheet, `design.mjs apply <style sheet>` does the searching once `map` has run for the values the user sorted: it lists every literal the map does not cover, with how often it occurs and where, and changes nothing without `--write`. Add what it finds under `added` and run `map` again. A large sheet can hold dozens: settle them by set (the hover shades of the status colors, the focus rings), not one by one. A framework's sheet also holds rules for parts no screen of this app shows; their literals are not part of this design and get no token (stage 6 says how to tell them apart and what happens to them). Each maps to a kept token when the two are hard to tell apart, and otherwise becomes a token as it is today. Name them in your summary: the user has not seen these as values before.
- A wish can ask for a value the app never had (a hover background "a little lighter", a red for two letters of the logo). Such a value becomes a token in the tokens file and has no line in `names.json`, because no old value maps to it. Name each one in the summary, under the part that uses it in `parts.md` and in `DESIGN.md`, with the user's words next to it: the later stages and later sessions learn about it from those files.
- With the direction "renew", the names in `names.json` are the new tokens each old value maps to. `draft` lists only values the user sorted as kept; an old value they left undecided has no line, so add each of those under `added` with its nearest new token, or the map will not cover it. Exceptions stay out of the map under either direction: they keep their value.

**With the direction "renew".** The sorting and the chosen look answer different questions, and both count:

- The chosen overall look decides what the values are. The user's sorting of the old values decides how many there are and which old value goes where: what they kept apart stays apart where the new look has a step for it, and what they merged goes together.
- The approval of the look covers every old value that simply gets its counterpart in the look. Ask only where the look goes against something they said in words (a note, a request, a taste in `preferences.md`), or drops a distinction they kept on purpose.
- Values taken from the chosen mock-up may be rounded to a scale and corrected for contrast. List each such change in the summary (mock-up value, token value, why), and show the tokens in a fresh preview page before asking for approval.
- The `shifts` in the worklist compare old values with old values. What the user needs to see per part is today against the new look: write that line yourself under each part in `parts.md`, from the part's `look` and the names you gave, and keep the shifts as the detail.

**If the project already has tokens or variables** (a variables file, a theme object, a utility-class configuration), keep that mechanism as the source of truth and extend it. Describe the result in the same terms, and still write `design.tokens.json` in the workspace as your working record. Do not introduce a second competing system.

Check text contrast before you show anything:

```
node <skill>/scripts/tokens-to-css.mjs .local/ui-unify/design/design.tokens.json --contrast color.text:color.surface,color.surface:color.action
```

The file is named from where you run the command (the project root, as for every script). A custom property is named after the path of its token, joined with hyphens, with capitals inside a word turned into hyphens too: `font.lineHeight.body` becomes `--font-line-height-body`. Use the names the command prints in `DESIGN.md`, not ones worked out by hand.

Text needs 4.5:1 or more against its background (3:1 for large text: 24px, or 18.66px bold). Edges of controls and focus indicators need 3:1 against what is next to them.

- The 3:1 rule covers what tells a person that a control is there or which state it is in: the border of a text input, select or textarea, the outline of a checkbox or a toggle, a focus ring. It does not cover the border of a button that has a text label, or lines that only decorate (a divider, the accent stripe of an alert).
- The command compares opaque colors. For a translucent one (a focus ring at 25%), work out the color it gives over its background and compare that. It ends with code 2 when any pair is below 4.5:1 or cannot be compared, including a pair you list only to document it.
- A color the user adopted that fails is their decision again, not yours: show the old value, the value that passes and both ratios, with a small before and after, and recommend the change. If they keep the old value, record it in `DESIGN.md` as a known shortfall. An app that has lived with many such failures (white text on every status color, a pale gray for secondary text) gets one question per set, with one recommendation each, not one per color.

### 2. Part specifications: `design/parts.md`

One section per shared part: everything sorted as adopt or adjust, every decided proposal, every part to add. Start each section with a heading that carries the name and the ID, so the file can be searched by either:

```markdown
## Primary button (button-01)

- **Purpose**: the one main action of a screen. Not for navigation.
- **Replaces**: button-01 (6 uses), button-04 (2), button-09 (1).
- **Shifts**: font-size 13px becomes 14px (type-03 was merged into type-01).
```

For each:

- **Purpose** and when not to use it.
- **Replaces**: the inventory IDs it stands in for (its own, plus everything merged into it), with their usage counts, as the worklist gives them. This is the work list for stage 7, and `design.mjs map` checks that no ID is left out.
- **Anatomy**: the pieces it is made of.
- **Variants and sizes**: only those the app needs. Every variant must trace back to something the user decided.
- **States**: default, hover, focus (always visible), active, disabled, and where they apply error, loading, selected, empty. One line per state, so the catalog can be checked against the list in stage 6. A state the app never had (no picture in the inventory, no rule in the code) is offered as a proposal the user can decline, not written in as decided: mark it "proposed" in its line, list all such states in your summary, and after the answer change the mark to "agreed" or take the line out.
- **Tokens used**.
- **How a state is shown without interaction**: the catalog page of stage 6 shows hover, focus and the like side by side, so each such state also needs a class or attribute that forces it (next to the pseudo-class in the same rule). Decide the convention once, here, and say whether those hooks stay in what the app ships.
- **Behavior** that changes compared with today, if any. Flag it: it is replaced as separate work in stage 7. Behavior changes when the way to get a task done changes (a dialog becomes a side panel, a step is added or taken away). Better markup under the same look and the same operation (a clickable `div` becomes a real button, a hand-made overlay becomes a native dialog that opens and closes the same way) is not a change of behavior, and neither is one more way to do the same thing (a close button on a dialog that already had "Cancel"): those go in with the look.
- **Accessibility**: role, keyboard operation, label, contrast.

Parts where the inventory showed "no visible change" on focus get a visible focus state here. Say so.

With many parts, write the file with a throwaway script from `worklist.json` and fill in the judgment by hand. `design.mjs map` checks one thing in it: that the ID of every part that stays, and of every part merged into one, appears somewhere in the text.

### 3. Design notes: `design/DESIGN.md`

The rules, and the reason for each decision, so that someone (or some agent) a year from now does not undo them:

- the direction chosen and why;
- the tokens, by purpose, and when to use which;
- each shared part in two or three lines, pointing to the catalog page;
- what is an exception and why;
- the tastes recorded in `preferences.md`, as rules;
- how to add a new part or value (through the catalog, not ad hoc).

Write it in the user's language. If the project already has such a file, write a proposed diff against it instead of a new file. It moves into the project in stage 6 while `parts.md`, `migration.json` and `preferences.md` stay in the workspace, so it must stand on its own: say what is needed in the file itself and do not point to those.

## Questions to settle now

Ask these together, with your recommendation for each. A question whose answer changes which values stay (a merge you recommend undoing) cannot be drafted both ways, because `design.mjs map` takes names only for values that stay: draft under the decisions as they are, say in the question what the other answer would change, and after the answer change `decisions.json`, run `draft` and `map` again and say what you changed.

- **Things retired while still in use**: what replaces each use?
- **Style sheets that come from a CSS framework or a template: whose file is it?** Your notes in `discovery.md` say. The answer decides how the tokens get in; it is not a matter of preference.
  - *The project's own* (it sits in the repository and the team edits it, or builds it from a source they keep): it is edited where it is. Its literals become references to tokens, rules that now say the same thing become one, and the old definitions go. This is the work the user asked for. A second style sheet laid over it would leave every old value alive underneath: the numbers at the end would hardly move, and the check of stage 8 would have to look away from the file that holds most of the values. Where it is built from a source (a preprocessor), edit the source and build.
  - *Not the project's* (loaded from a CDN, installed by a package manager, written out by a tool they do not run): it is never edited. Set the framework's own custom properties or variables from the tokens where it has them; otherwise add a style sheet of the project's own, loaded after it, that overrides its rules with token values. Tell the user that the old values stay alive under an override, and that the numbers at the end move less for it.
  - *Two copies of one style sheet* (a readable file and a minified one that the pages load, and nothing in the project that makes one from the other): one of them has to become the only source. Recommend that the pages load the readable file from now on and the minified copy goes, unless the project has a step that produces it. Ask, because it changes what the pages download.
- **Where the catalog page lives** and how it is kept out of production. It should be added the way this project normally adds a page (a route, a template, a plain HTML file), and be reachable only in development (the few lines of server or routing code this takes change no existing screen, so they belong to stage 6): a development-only route, an environment check, or a location the production build does not include. In a project with no separate production build, a route that exists only when an environment variable is set does the job.
- **Where tokens and shared parts go** in the source tree, following the project's existing layout. Stage 6 builds them without touching any existing screen, so they must be loadable next to the old code until every screen is replaced. If the natural home is a file that every screen already loads, or the shared parts keep class or component names the old code uses, agree now that they are built in new files and moved into place when the last screen is done. For a style sheet of the project's own that every screen loads, that means: stage 6 edits a copy of it under a temporary name next to it (`app.next.css`), the catalog loads the copy, stage 7 points the pages at the copy, and after the last approval the copy takes the place of the original.
- **Which agent instruction file** gets the rule in stage 8: an existing one if the project has any, otherwise a new `AGENTS.md`.

## Present it and stop

Give the user a summary they can check in a few minutes:

- the colors, type scale, spacing, radii and shadows that remain, and how many were merged away (for example: 92 colors become 14; `design.mjs` prints these numbers);
- the list of shared parts, each with what it replaces;
- anything you had to change for contrast or accessibility;
- the open questions above.

Point them to the three draft files for detail. If they want to see the values rather than read them, generate the CSS (`tokens-to-css.mjs`) and show the tokens applied in a small self-contained mock-up page in `proposals/design/`. That page is not listed on the proposals page: give the user its full path to open. If you change it after they have seen it, write a new file. If you mean to grow this page into the catalog of stage 6, write its text in the language of the project's own pages from the start: the catalog becomes part of the project.

**Stop here until the user approves.** Apply their corrections and ask again. Approval of the design is what allows the app's code to change.

```
node <skill>/scripts/snapshot.mjs --label design --files design,decisions.json,proposals.json
node <skill>/scripts/status.mjs --set-stage 6 --next "Build tokens, shared parts and the catalog page." --note "Design approved by the user."
```
