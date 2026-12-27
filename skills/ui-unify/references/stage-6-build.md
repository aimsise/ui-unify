# Stage 6: Build

Goal: the tokens, the shared parts and a catalog page exist in the project, written the way this project writes things, and the user has approved how they look. Existing screens are not touched yet.

## Before changing anything

- Check the working tree. If there are uncommitted changes, tell the user and wait; do not mix your work into theirs.
- If the project has no version control, keep a copy of every file you are about to change: `snapshot.mjs --label build --project-files <a>,<b>`.
- Commit only if the user asks you to. Suggest good points to commit (after tokens, after each part).

## 1. Tokens

Move `design/design.tokens.json` to the agreed place in the project as the source of truth, and generate what the app consumes from it:

```
node <skill>/scripts/tokens-to-css.mjs <path>/design.tokens.json --out <path>/tokens.css
```

That gives CSS custom properties: `color.brand.primary` becomes `--color-brand-primary`, a shadow is one property, a typography token is one property per part plus a `font` shorthand. Load the file the way the project loads its styles.

The tokens file now lives in the project. From here on, tell `design.mjs map` where: `--tokens <path>/design.tokens.json`. Without it the names are no longer checked against the tokens.

Both files are committed. Say in `DESIGN.md` that the custom properties are generated from the tokens file with the converter of the ui-unify skill (by its name, not by a path on this machine), and that whoever changes a token without that converter changes both files by hand. Do not copy the converter into the project.

If the project has its own mechanism (preprocessor variables, a theme object, a utility-class configuration), produce that format from the tokens instead, in the project's own way. The rule is one source of truth and no hand-edited copies. Note in `DESIGN.md` how to regenerate.

## 2. Shared parts

Build each part in `design/parts.md`:

- in the project's technology and conventions: a component where the project has components, a partial or macro where it has templates, a class with documented markup where it is plain HTML and CSS;
- with no new framework, library or build step;
- using tokens only, with no literal colors or sizes (in inline SVG too: `currentColor` or a token, not a color written into `fill`);
- with every state in the spec, including visible focus and disabled;
- named and placed like the project's existing code.

**Where the parts are the classes of a style sheet the project owns**, building them is editing that style sheet, in the copy agreed in stage 5:

```
node <skill>/scripts/design.mjs apply <the copy> --css <path>/tokens.css            (the report: read it first)
node <skill>/scripts/design.mjs apply <the copy> --css <path>/tokens.css --write
```

It turns every literal the map covers into a reference to the token for its role, and leaves everything else as it was, including every rule or declaration marked `ui-exception:` (see stage 7): mark the rules of the exceptions before you run it with `--write`. What it lists as not covered is yours, and it is of three kinds:

- **states of parts that stay** (the hover, focus and active colors of a kept button): a token each, by way of `added` in `names.json`, then `map` and another run;
- **rules for parts no screen shows** (a framework ships styles for far more than an app uses): they are not part of what the user sorted. Leave them exactly as they are, say in your summary and in `DESIGN.md` how many there are and that taking them out is work of its own, and let the check of stage 8 allow exactly these values in exactly this file. To tell the two kinds apart, write the places out with `--json` and look for each selector's class names in the project's markup and scripts with a few lines of script of your own;
- **shadows**, which it never rewrites: by hand.

Then make one rule of the rules that have become identical, take out what the decisions retired, and add what the specification adds (a visible focus state, a new variant). The pages still load the original, so no screen changes yet.

When a proposal mock-up was approved, the built part must match it. The mock-up is the reference; compare them side by side.

## 3. Catalog page

One page that shows every shared part in every variant and state, using the real parts (not copies of their markup). In plain HTML the real part is the class and the style sheet behind it; its markup is written out on the catalog page, which is from then on the documented markup of that part. Say so in `DESIGN.md`. It is the project's lasting visual reference and replaces the need for a separate component workshop tool.

- Add it the way the project normally adds a page.
- Keep it out of production in the way agreed in stage 5.
- Group by part. Show states that need interaction statically where possible (a forced class or attribute), so one screenshot shows them.
- Include the tokens: color swatches with names, the type scale, spacing, radii, shadows. Let the page take them from the custom properties it loads (a few lines of script that list them, where the project has no build step) rather than writing names and values into the markup, so a token added later shows up by itself. Such a script reads the rules of the loaded style sheets, which a browser refuses for a page opened as a file: the catalog is looked at through the running app.
- Text samples in the app's language at realistic lengths; if the app supports a right-to-left language, show one part in it.
- The catalog and the descriptions in the tokens file are part of the project: write them in the language the project's own pages and code comments use. `DESIGN.md` stays in the user's language.
- Before you show it, tick off every state line in `design/parts.md` against the page. A count of sections does not catch a missing state.

## 4. Show it and stop

Add the catalog to `config.json` as a screen, then photograph it (with the login variables set, as for every `capture.mjs` command):

```
node <skill>/scripts/capture.mjs pages --only catalog --tag build
```

The picture is always the whole page. A catalog is long: add `--slices` to get it one window at a time as well (`catalog-build-part01.png`, ...), and read those.

Look at the picture yourself first, next to the approved mock-ups and the adopted originals. Fix what is off before asking.

Then ask the user to open the catalog page in the running app and check it. **Stop until they approve.** Corrections here are cheap; after replacement they are not. If they change their mind about a design, go back to stage 4 for that part only. Whatever a correction changes in a part goes into `design/parts.md` as well, so the specification stays what was built.

Move `design/DESIGN.md` into the project (or apply the approved diff).

```
node <skill>/scripts/status.mjs --set-stage 7 --next "Replace old parts, most used first."
```
