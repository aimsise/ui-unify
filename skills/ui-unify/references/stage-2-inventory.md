# Stage 2: Inventory

Goal: `inventory.json` lists every distinct part and every value in use, each with a real picture, real counts and your suggestion, and `review.html` shows it all.

The user waits during this stage. Do not stop to ask unless something blocks you.

The login variables named in `config.json` must be set in the environment of every `capture.mjs` command you run; they do not carry over from one command to the next.

## 1. Trial run

Start the app (development environment, dummy data). Scan two or three screens first:

```
node <skill>/scripts/capture.mjs scan --only <id>,<id>
```

Open the full-page pictures in `screenshots/screens/` and check: logged in, the right language, real content rather than an error page or a spinner, fonts loaded. Fix `config.json` until they are right. Then go on to all screens without asking.

## 2. Scan everything

```
node <skill>/scripts/capture.mjs scan
```

This writes `scan.json` and a thumbnail per group in `screenshots/scan/`:

- **coverage**: screens captured and missed, with the reason for each miss. A screen that lands somewhere else is reported with a warning; check that it is the screen you meant.
- **tokens**: every color, font size, font family, spacing, corner radius and shadow in use, with the number of elements using it. Colors within a small perceptual difference of each other are listed as similar (difference under 2 is hard to tell apart; under 5 is close). Two near-identical colors are both real: usually the same color written two ways, or copied with a slip.
- **clusters**: groups of elements that look the same, whatever their text. Each has a guessed kind, the count per screen, its class names, sample selectors and `near`, which lists groups that differ in three properties or fewer.

A screen that cannot be captured (no permission, needs real data) stays in the report as missed. It is shown to the user as such; do not hide it.

**What the scan cannot see.** It groups controls, links, headings, tables, dialogs and anything that paints a box of its own (a border, a shadow, a fill). It does not find:

- patterns made of text alone (a status shown as a colored dot and a word);
- things that appear only after an action and then vanish (a toast);
- content inside frames from other documents.

Find these by reading the code, and add them by hand in the next step. For something that appears after a harmless action, add a screen entry whose `steps` trigger it.

## 3. Draft, then curate

```
node <skill>/scripts/inventory.mjs draft
node <skill>/scripts/inventory.mjs list
```

`inventory.next.json` now has one item per cluster, and `list` prints them as a table: key, guessed kind, how often seen, size, class names, sample text, near-duplicates. Read the table and look at the thumbnails (`screenshots/scan/<key>.png`); do not try to read the raw JSON end to end.

This is raw material. Curating it is the real work of this stage, and it needs both the pictures and the code.

### How to make the changes

Do not edit the draft by hand. Describe your changes in `.local/ui-unify/curation.json` and apply them:

```
node <skill>/scripts/inventory.mjs curate
```

```json
{
  "kinds": { "DataTable": { "label": "Tables" } },
  "drop": ["box-1a2b3c4d"],
  "fold": { "button-disabled-5e6f7a8b": "button-94e4febb" },
  "set": {
    "button-94e4febb": {
      "kind": "Button", "name": "Primary button",
      "usageCount": 6, "files": ["static/base.css"],
      "suggestion": { "action": "adopt", "reason": "The most used primary button." }
    },
    "button-b457bbee": {
      "overlaps": ["button-94e4febb"],
      "suggestion": { "action": "merge", "mergeInto": "button-94e4febb", "reason": "Same role; only the blue and the radius differ." }
    }
  },
  "values": {
    "color": { "#2968ec": { "suggestion": { "action": "merge", "mergeInto": "#2563eb", "reason": "Nearly the same blue, used less." } } }
  },
  "add": [
    { "key": "search-form", "kind": "SearchForm", "level": "composite", "name": "Order search form",
      "capture": { "screen": "orders", "selector": "form.filters" }, "files": ["pages/orders.html"] }
  ]
}
```

- Keys are the ones `list` shows. Values are addressed by the value itself (`"#2968ec"`, `"13px"`).
- `drop` removes an item, `fold` makes one item a state of another, `set` changes fields, `add` creates an item the scan did not produce (give it a `key` so other entries can refer to it).
- Run `curate` as often as you like while you work; it reports any key it cannot find. Keep the file: on a later inventory round it still applies.
- A throwaway script that writes `curation.json` is fine when there are hundreds of entries. Keep such helpers in `.local/ui-unify/work/`, not in the project.

### What to decide

1. **Decide what each thing is**, by its look and its role. Class names and text are hints, not the answer: a link styled as a button is a button. Set `kind` to an English word in PascalCase (`Button`, `Card`, `DataTable`); this is an internal name. The name shown to the user comes from `kinds`: `"kinds": { "DataTable": { "label": "..." } }`, in the user's language. The common kinds (Button, Link, Input, Select, Table, Dialog, Badge and so on) already have labels in the bundled languages.
2. **Every distinct look is its own item, even when the role is the same.** Six page titles in six sizes are six items of one kind: those are exactly the variants the user has to sort. Two things that look alike but do different jobs (a tag and a status badge) stay separate too; link them with `overlaps`.
3. **Remove noise** with `drop`: layout wrappers, page backgrounds, dividers. The next draft leaves them out by itself. Pieces that only ever appear inside one larger part (the links inside the page header) can be dropped in favor of that part, added as a composite.
4. **Fold states into their part** with `fold`: a cluster marked `(disabled)`, or the "active" variant of a tab, belongs to the part it is a state of.
5. **Add what the scan cannot see as one thing** with `add`: compositions (search form, page header, a table with its toolbar) as `level: "composite"`, whole screens worth unifying as `level: "screen"`, and the text-only and transient patterns from above. Give each a `capture` target: `{ "screen": "<id>", "selector": "<css>" }`, or only `screen` for a whole screen. An added item needs no `styleHash`; it is filled in when the picture is taken.
6. **Search the code for each part.** Find where it is defined and where it is used. Fill `files` and `usageCount` (places in the code). Count with a search, never by estimate. If it cannot be counted (markup copied with variations, styles built at run time), leave `usageCount` as `null` and say why in `countNote`.
7. **Values are counted on screen.** `renderedCount` is already exact. A code count for a color is unreliable (the same color is written as hex, short hex, `rgb()`, `hsl()` or a name), so leave `usageCount` empty for values unless you can count it properly, and do not add a note about it.
8. **Compare with your list from stage 1.** A kind you expected but do not see means a screen or a state is missing from `config.json`. Add it and scan again.
9. **Suggest.** Give each item and each value a `suggestion`: `{ "action": "adopt" | "adjust" | "redesign" | "merge" | "exception", "mergeInto": "<key or value>", "reason": "..." }`. Write the reason in the user's language, one plain sentence. Rules of thumb:
   - Most used of its kind, and fine as it is: adopt.
   - A near-duplicate of something more used: merge into that one.
   - Used once, on a page that is meant to be special (a landing page): exception.
   - Sharing is worth it from about three uses with the same role. Below that, do not force it.
   - Values: merge near-duplicate colors into the most used one; propose a small scale for sizes and spacing and merge the strays into the nearest step.
   - Suggest "redesign" only when the user has already said they want something new.

For a large app, curate kind by kind (`list --kind Button`) and keep notes in `discovery.md`.

## 4. Apply and photograph

```
node <skill>/scripts/inventory.mjs apply
node <skill>/scripts/capture.mjs shoot
```

`apply` gives every entry its ID (`button-01`, `color-04`), most used first, and turns the keys you used into IDs. It tells you which parts have neither a code count nor a note. `shoot` photographs each item: the element with a little room around it, the screen with the element marked, and hover, focus and disabled where they apply.

- The disabled picture is made by switching the control off for a moment, so you see the app's disabled style even where no disabled instance exists. It is taken only for controls that can be disabled.
- A state that looks no different from the default is recorded as "no visible change". That is a finding: a control with no visible focus state is an accessibility problem, and one with no disabled style cannot be told from an active one. Raise both in stage 5.

Read the output. For each miss, fix the selector in `inventory.json` and run `shoot --only <id>`, or leave it: the review page shows "No picture" with the reason and lets the user paste one. Look at a sample of the pictures yourself; a selector that is slightly off gives a clipped picture.

## 5. Build the page and hand over

```
node <skill>/scripts/build-review.mjs
node <skill>/scripts/serve.mjs        (as a background process)
node <skill>/scripts/status.mjs --set-stage 3 --next "Wait for the user to sort the inventory."
```

To check that the server is up, run `status.mjs`: it says whether the server answers and prints the link. (The link answers with a redirect that stores a cookie, so a plain request without a cookie jar shows a redirect or a refusal, not the page.) Open the page yourself once if you have a browser, and look at a few cards.

Then give the user the link and the short explanation in `stage-3-triage.md`. Include what could not be captured: missed screens and anything you know of that has no picture.

If you cannot keep a process running, see `fallbacks.md`.

## Taking the inventory again

Do this when the user notes something missing or misfiled, or when the code has changed. The commands are the same: `scan`, `draft`, `curate`, `apply`, `shoot`, `build-review`.

- The draft recognizes what it has seen: known items come back with their ID, kind, name, files and suggestion filled in. In `list`, only items with the status `new` need curating. `changed` means the same element now looks different. `carried` means the scan did not find it; check that it still exists, and drop it if not.
- IDs do not change, and numbers of removed items are not reused.
- Decisions carry over. Only new items and items whose look changed are undecided again; the page tells the user why.
- The previous round is kept under `history/`.

## Done when

- Every screen is captured or listed as missed with a reason.
- Every item has a kind, a picture or a reason for none, a count or a reason for none, and a suggestion.
- The user has the link.
