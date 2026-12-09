# Stage 5: Design

Goal: the user has approved, in writing, the tokens and the specification of every shared part. This is the last stage in which nothing in the app changes: drafts go into `.local/ui-unify/design/`.

## What to draft

### 1. Tokens: `design/design.tokens.json`

Use the Design Tokens Format Module 2025.10, the stable, tool-independent format:

- a token is an object with `$value`; `$type` may sit on the token or on a group above it;
- colors are objects: `{ "colorSpace": "srgb", "components": [0.145, 0.388, 0.922], "hex": "#2563eb" }`, with optional `alpha`;
- sizes are `{ "value": 16, "unit": "px" }` (`px` or `rem`);
- a reference to another token is `"{color.brand.primary}"`;
- composite types: `shadow` (`color`, `offsetX`, `offsetY`, `blur`, `spread`, optional `inset`), `typography` (`fontFamily`, `fontSize`, `fontWeight`, `letterSpacing`, `lineHeight` as a plain number), `border`, `transition`.

How to get from the decisions to tokens:

- every value sorted as **adopt** or **adjust** becomes a token (with the adjustment applied);
- every value sorted as **merge** maps to the token of its target;
- with the direction "renew", the values come from the chosen overall look instead, and the old values all map to their nearest new token;
- give two layers where it helps: plain scales (`color.blue.600`, `space.4`) and names by purpose that refer to them (`color.action`, `color.text.muted`). Parts use the names by purpose.

Write the old-to-new mapping to `design/migration.json`:

```json
{ "color": { "#2968ec": "color.action", "#2463eb": "color.action" }, "radius": { "6px": "radius.control" } }
```

Stage 7 replaces by this map, and stage 8 searches for the old values with it.

**If the project already has tokens or variables** (a variables file, a theme object, a utility-class configuration), keep that mechanism as the source of truth and extend it. Describe the result in the same terms, and still write `design.tokens.json` in the workspace as your working record. Do not introduce a second competing system.

Check text contrast before you show anything:

```
node <skill>/scripts/tokens-to-css.mjs design/design.tokens.json --contrast color.text:color.surface,color.surface:color.action
```

Text needs 4.5:1 or more against its background (3:1 for large text: 24px, or 18.66px bold). Edges of controls and focus indicators need 3:1 against what is next to them. Fix failures now, and tell the user when a color they adopted had to move to pass.

### 2. Part specifications: `design/parts.md`

One section per shared part: everything sorted as adopt or adjust, every decided proposal, every part to add. For each:

- **Purpose** and when not to use it.
- **Replaces**: the inventory IDs it stands in for (its own, plus everything merged into it), with their usage counts. This is the work list for stage 7.
- **Anatomy**: the pieces it is made of.
- **Variants and sizes**: only those the app needs. Every variant must trace back to something the user decided.
- **States**: default, hover, focus (always visible), active, disabled, and where they apply error, loading, selected, empty.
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

Write it in the user's language. If the project already has such a file, write a proposed diff against it instead of a new file.

## Questions to settle now

Ask these together, with your recommendation for each:

- **Things retired while still in use**: what replaces each use?
- **Where the catalog page lives** and how it is kept out of production. It should be added the way this project normally adds a page (a route, a template, a plain HTML file), and be reachable only in development: a development-only route, an environment check, or a location the production build does not include.
- **Where tokens and shared parts go** in the source tree, following the project's existing layout.
- **Which agent instruction file** gets the rule in stage 8: an existing one if the project has any, otherwise a new `AGENTS.md`.

## Present it and stop

Give the user a summary they can check in a few minutes:

- the colors, type scale, spacing, radii and shadows that remain, and how many were merged away (for example: 92 colors become 14);
- the list of shared parts, each with what it replaces;
- anything you had to change for contrast or accessibility;
- the open questions above.

Point them to the three draft files for detail. If they want to see the values rather than read them, generate the CSS (`tokens-to-css.mjs`) and show the tokens applied in a small mock-up page in `proposals/`.

**Stop here until the user approves.** Apply their corrections and ask again. Approval of the design is what allows the app's code to change.

```
node <skill>/scripts/snapshot.mjs --label design --files design,decisions.json,proposals.json
node <skill>/scripts/status.mjs --set-stage 6 --next "Build tokens, shared parts and the catalog page." --note "Design approved by the user."
```
