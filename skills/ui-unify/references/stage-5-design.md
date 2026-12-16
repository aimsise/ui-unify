# Stage 5: Design

Goal: the user has approved, in writing, the tokens and the specification of every shared part. This is the last stage in which nothing in the app changes: drafts go into `.local/ui-unify/design/`.

## Start from the worklist

```
node <skill>/scripts/design.mjs draft
```

It follows every merge to its end and writes `design/worklist.json`: each value and part that stays, everything it stands in for with the usage counts, the exceptions, what was retired, and what is not settled. For each part that stays it lists the sorted values its look is made of and says where each one went (`shifts`), and what the look has that nobody sorted (`unsorted`). It also starts `design/names.json`, one empty line per kept value. Read its output: it names what is not settled and what was retired while in use. See `data-formats.md` for the fields.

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
- composite types: `shadow` (`color`, `offsetX`, `offsetY`, `blur`, `spread`, optional `inset`), `typography` (`fontFamily`, `fontSize`, `fontWeight`, `letterSpacing`, `lineHeight` as a plain number), `border`, `transition`.

How to get from the decisions to tokens:

- every value sorted as **adopt** or **adjust** becomes a token (with the adjustment applied);
- every value sorted as **merge** maps to the token of its target;
- with the direction "renew", the values come from the chosen overall look instead, and the old values all map to their nearest new token;
- give two layers where it helps: plain scales (`color.blue.600`, `space.4`) and names by purpose that refer to them (`color.action`, `color.text.muted`). Parts use the names by purpose;
- parts also need sizes nobody sorted, because the inventory does not list them: line widths, control heights, font weights, line heights, the opacity of a disabled control. Take them from the adopted parts as they are today (each part's `unsorted` in the worklist has the weights, line heights and line widths the scan saw) and give them groups of their own (`size.*`, `opacity.*`). Nothing visible changes, so they need no sorting, but list them in your summary.

**When a decision about a value and a decision about a part disagree:**

- a part sorted as adopt or adjust that uses a value merged into another takes the merge target. List every shift this causes under that part in `parts.md` ("13px becomes 14px"), so the user sees it before approving. The worklist has these lines ready in each part's `shifts`;
- a part sorted as an exception keeps its values exactly, merged or not;
- a decided proposal that uses a value the user merged away or one the app never had, or that leaves an adopted value with nothing using it: ask, with your recommendation.

The old-to-new mapping goes to `design/migration.json`:

```json
{ "color": { "#2968ec": "color.action", "#2463eb": "color.action" }, "radius": { "6px": "radius.control" } }
```

Stage 7 replaces by this map, and stage 8 searches for the old values with it. Do not write it by hand: give each kept value its token name in `design/names.json`, then

```
node <skill>/scripts/design.mjs map
```

writes the map, with everything merged into a value following that value. It ends with an error, naming what is wrong, while a kept value has no name, a name is not a token in `design/design.tokens.json`, or `design/parts.md` leaves out a part that stays or one that is merged into it. Run it again until it has nothing to fix.

- The keys are the values as the browser computes them. The code may spell the same value otherwise (`#fff`, `rgb()`, a color name, `1.5em`): note the spellings you find.
- A color with several jobs (white as surface and as text on a button) maps to its scale token; say which purpose name applies in which role.
- Add the values the scan could not count (hover and focus colors, pseudo-elements, SVG fills; see your notes in `discovery.md`) by searching the code, under `added` in `design/names.json`. Each maps to a kept token when the two are hard to tell apart, and otherwise becomes a token as it is today. Name them in your summary: the user has not seen these as values before.
- With the direction "renew", the names in `names.json` are the new tokens each old value maps to. `draft` lists only values the user sorted as kept; an old value they left unsorted or sorted otherwise has no line, so add each of those under `added` with its nearest new token, or the map will not cover it.

**If the project already has tokens or variables** (a variables file, a theme object, a utility-class configuration), keep that mechanism as the source of truth and extend it. Describe the result in the same terms, and still write `design.tokens.json` in the workspace as your working record. Do not introduce a second competing system.

Check text contrast before you show anything:

```
node <skill>/scripts/tokens-to-css.mjs design/design.tokens.json --contrast color.text:color.surface,color.surface:color.action
```

Text needs 4.5:1 or more against its background (3:1 for large text: 24px, or 18.66px bold). Edges of controls and focus indicators need 3:1 against what is next to them.

- The 3:1 rule covers what tells a person that a control is there or which state it is in: the border of a text input, select or textarea, the outline of a checkbox or a toggle, a focus ring. It does not cover the border of a button that has a text label, or lines that only decorate (a divider, the accent stripe of an alert).
- The command compares opaque colors. For a translucent one (a focus ring at 25%), work out the color it gives over its background and compare that. It ends with code 2 when any pair is below 4.5:1 or cannot be compared, including a pair you list only to document it.
- A color the user adopted that fails is their decision again, not yours: show the old value, the value that passes and both ratios, with a small before and after, and recommend the change. If they keep the old value, record it in `DESIGN.md` as a known shortfall.

### 2. Part specifications: `design/parts.md`

One section per shared part: everything sorted as adopt or adjust, every decided proposal, every part to add. For each:

- **Purpose** and when not to use it.
- **Replaces**: the inventory IDs it stands in for (its own, plus everything merged into it), with their usage counts, as the worklist gives them. This is the work list for stage 7, and `design.mjs map` checks that no ID is left out.
- **Anatomy**: the pieces it is made of.
- **Variants and sizes**: only those the app needs. Every variant must trace back to something the user decided.
- **States**: default, hover, focus (always visible), active, disabled, and where they apply error, loading, selected, empty. One line per state, so the catalog can be checked against the list in stage 6. A state the app never had (no picture in the inventory, no rule in the code) is offered as a proposal the user can decline, not written in as decided.
- **Tokens used**.
- **Behavior** that changes compared with today, if any. Flag it: it is replaced as separate work.
- **Accessibility**: role, keyboard operation, label, contrast.

Parts where the inventory showed "no visible change" on focus get a visible focus state here. Say so.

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

Ask these together, with your recommendation for each:

- **Things retired while still in use**: what replaces each use?
- **Where the catalog page lives** and how it is kept out of production. It should be added the way this project normally adds a page (a route, a template, a plain HTML file), and be reachable only in development: a development-only route, an environment check, or a location the production build does not include. In a project with no separate production build, a route that exists only when an environment variable is set does the job.
- **Where tokens and shared parts go** in the source tree, following the project's existing layout. Stage 6 builds them without touching any existing screen, so they must be loadable next to the old code until every screen is replaced. If the natural home is a file that every screen already loads, or the shared parts keep class or component names the old code uses, agree now that they are built in new files and moved into place when the last screen is done.
- **Which agent instruction file** gets the rule in stage 8: an existing one if the project has any, otherwise a new `AGENTS.md`.

## Present it and stop

Give the user a summary they can check in a few minutes:

- the colors, type scale, spacing, radii and shadows that remain, and how many were merged away (for example: 92 colors become 14; `design.mjs` prints these numbers);
- the list of shared parts, each with what it replaces;
- anything you had to change for contrast or accessibility;
- the open questions above.

Point them to the three draft files for detail. If they want to see the values rather than read them, generate the CSS (`tokens-to-css.mjs`) and show the tokens applied in a small self-contained mock-up page in `proposals/design/`. That page is not listed on the proposals page: give the user its full path to open. If you change it after they have seen it, write a new file.

**Stop here until the user approves.** Apply their corrections and ask again. Approval of the design is what allows the app's code to change.

```
node <skill>/scripts/snapshot.mjs --label design --files design,decisions.json,proposals.json
node <skill>/scripts/status.mjs --set-stage 6 --next "Build tokens, shared parts and the catalog page." --note "Design approved by the user."
```
