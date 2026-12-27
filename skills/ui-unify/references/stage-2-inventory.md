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

With `--only`, `scan.json` holds those screens alone: it is for trying things out. Always finish with a scan of everything before you draft.

## 2. Scan everything

```
node <skill>/scripts/capture.mjs scan
```

This writes `scan.json` and a thumbnail per group in `screenshots/scan/`:

- **coverage**: screens captured and missed, with the reason for each miss. A screen that lands somewhere else is reported with a warning; check that it is the screen you meant.
- **tokens**: every color, font size, font family, spacing, corner radius and shadow in use, with the number of elements using it. Colors within a small perceptual difference of each other are listed as similar (difference under 2 is hard to tell apart; under 5 is close). Two near-identical colors are both real: usually the same color written two ways, or copied with a slip.
- **clusters**: groups of elements that look the same, whatever their text. Each has a guessed kind, the count per screen, its class names, sample selectors and `near`, which lists groups that differ in three properties or fewer.

A screen that cannot be captured (no permission, needs real data) stays in the report as missed. It is shown to the user as such; do not hide it. A screen that answers with an error status (403, 404, 500) always counts as missed, even when the app draws a designed page for it, and no setting changes that. (A single-page app answers 200 for such pages, so the scan captures them like any screen: stage 1 says what to do with them.) Say in the hand-over message what is on that page, from the code. If the page is worth unifying, add it in the next step as an item with `level: "screen"`: its card shows "No picture" and lets the user paste one.

**What the scan cannot see.** It groups controls, links, headings, tables, dialogs and anything that paints a box of its own (a border, a shadow, a fill). It does not find:

- patterns made of text alone (a status shown as a colored dot and a word);
- what is in the page but shown to nobody in its resting state: a "skip to content" link parked above the page until it has the focus, text kept for screen readers only;
- things that appear only after an action and then vanish (a toast);
- content inside frames from other documents, and inside components that close their internals off (a closed shadow root).

Find these by reading the code, and add them by hand in the next step. For something that appears after a harmless action, add a screen entry whose `steps` trigger it.

**Values the scan cannot count.** A value is counted where an element shows it in its resting state. Not counted: values used only on hover or focus (a darker blue on hover, the color of a focus ring), values in pseudo-elements (`::before`, `::after`, `::backdrop`), and fills and strokes inside SVG. The hover and focus pictures still show the user those looks, but the values are not in the list to sort, and a value cannot be added to the inventory by hand. Write down the ones you find in the code in `discovery.md`: stage 5 needs them when the old values are mapped to tokens. Checked and open states (a ticked checkbox, an open select) are not photographed either.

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

- Keys are the ones `list` shows. Values are addressed by the value itself (`"#2968ec"`, `"13px"`), under the group `list --values` shows them in: `color`, `type` (font sizes, weights and families), `spacing`, `radius` or `shadow`.
- `set` may also move the picture of a scanned item: `"capture": { "screen": "settings", "selector": "label.switch" }` when the scan picked an inner piece (the knob of a toggle) and the whole control is what should be shown. The item then takes its look from the new element, so the piece the scan first picked is no longer part of any item and comes back as a new one the next time the draft is made: `drop` it in the same `curation.json`.
- `drop` removes an item, `fold` makes one item a state of another (its on-screen count and its addresses are added to that item, so do not `set` `renderedCount` or `urls` on an item the scan produced; a count from the code is yours to set on the part), `set` changes fields, `add` creates an item the scan did not produce (give it a `key` so other entries can refer to it).
- `list` shortens long values (font families, shadows). `curation.json` needs the whole value: take it from `inventory.next.json`.
- Run `curate` as often as you like while you work; it reports any key it cannot find. Keep the file: on a later inventory round it still applies.
- A throwaway script that writes `curation.json` is fine when there are hundreds of entries. Keep such helpers in `.local/ui-unify/work/`, not in the project.

### What to decide

1. **Decide what each thing is**, by its look and its role. Class names and text are hints, not the answer: a link styled as a button is a button. Set `kind` to an English word in PascalCase (`Button`, `Card`, `DataTable`); this is an internal name. The name shown to the user comes from `kinds`: `"kinds": { "DataTable": { "label": "..." } }`, in the user's language. The kinds that already have a label in the bundled languages are the `kind.*` keys in `assets/locales/en.json`; only your own kinds need an entry.
2. **Every distinct look is its own item, even when the role is the same.** Six page titles in six sizes are six items of one kind: those are exactly the variants the user has to sort. Two things that look alike but do different jobs (a tag and a status badge) stay separate too; link them with `overlaps`.
3. **Remove noise** with `drop`: layout wrappers, page backgrounds, dividers. The next draft leaves them out by itself. Pieces that only ever appear inside one larger part (the links inside the page header) can be dropped in favor of that part, added as a composite.
4. **Fold states into their part** with `fold`: a cluster marked `(disabled)`, or the "active" variant of a tab, belongs to the part it is a state of. Three more cases that are one part, not several:
   - **The same part under another inherited font or text color** (some pages set a different font on the whole page): fold the less used one into the other and say so in the suggestion's reason. The font itself is sorted once, as a value.
   - **Tones of one part** (the info, success, warning and error versions of an alert or a badge) that differ only in color: keep the most used tone as the item, fold the others in and name the tones in `name`. Their colors are sorted as values. A tone whose shape differs as well stays its own item: that is a real inconsistency.
   - **A piece and its set** (one tab and the tab strip, one page link and the pager): both ways are allowed, and each has a cost. The piece as the item, with its active variant folded in, gets hover and focus pictures; the set as a composite shows the pieces side by side but gets no state pictures. Keep the piece when it has an active variant or states worth seeing; otherwise the composite. Say in the suggestion's reason which you chose.
5. **Add what the scan cannot see as one thing** with `add`: compositions (search form, page header, a table with its toolbar) as `level: "composite"`, whole screens worth unifying as `level: "screen"`, and the text-only and transient patterns from above. Give each a `capture` target: `{ "screen": "<id>", "selector": "<css>" }`, or only `screen` for a whole screen. An added item needs no `styleHash`; it is filled in when the picture is taken. Something that no captured screen shows (a part that lives only on a screen in `notCaptured`) is added without `capture`: its card says "No picture" and lets the user paste one. It has no on-screen count either: set `renderedCount` and `urls` yourself when the code lets you count its uses on the captured screens, and leave them out when it does not.
6. **Search the code for each part.** Find where it is defined and where it is used. Fill `files` and `usageCount` (places in the code). Count with a search, never by estimate. If it cannot be counted (markup copied with variations, styles built at run time), leave `usageCount` as `null` and say why in `countNote`.
7. **Values are counted on screen.** `renderedCount` is already exact. A code count for a color is unreliable (the same color is written as hex, short hex, `rgb()`, `hsl()` or a name), so leave `usageCount` empty for values unless you can count it properly, and do not add a note about it.
8. **Compare with your list from stage 1.** A kind you expected but do not see means a screen or a state is missing from `config.json`. Add it and scan again.
9. **Suggest.** Give each item and each value a `suggestion`: `{ "action": "adopt" | "adjust" | "redesign" | "merge" | "exception", "mergeInto": "<key or value>", "reason": "..." }`. Write the reason in the user's language, one plain sentence. Rules of thumb:
   - Most used of its kind, and fine as it is: adopt.
   - A near-duplicate of something more used: merge into that one.
   - Used once, on a page that is meant to be special (a landing page): exception.
   - Sharing is worth it from about three uses with the same role. Below that, do not force it: a part used once or twice that shares its role with nothing else is an exception too, wherever it sits.
   - Values: merge near-duplicate colors into the most used one (the page itself offers this in one click for colors closer than 2, so your suggestions matter most for the pairs between 2 and 5 and for anything that should not follow that rule); propose a small scale for sizes and spacing and merge the strays into the nearest step.
   - Suggest "redesign" only when the user has already said they want something new for that part. A wish for a new look of the whole app is the direction "renew", which they choose on the page: it changes colors, type and corners everywhere. Your suggestions per item are then about structure, as usual (which shapes stay, which merge).
   - A merge stays within a group for values (a color into a color). A part may merge into a part of another kind when the two do the same job (a one-off textarea into the text input); say so in the reason.
   - For two colors closer than 2, suggest the same way round as the page's one-click merge (into the more used one), or nothing. A suggestion the other way round cannot be taken together with that click, and the page then leaves it undecided.
   - Two colors that look alike can do different jobs: the page and the cards on it are often two whites a hair apart, and a hairline can be close to the surface next to it. Look at where each is used (`roles` in the draft) before you suggest a merge. To keep such a color apart, suggest `adopt` for it and say why in the reason: the page then leaves it out of the one-click merge.
   - The user can take all your suggestions with one click, so they have to hold together: a merge points at something you suggest to keep (adopt or adjust), never at something you suggest as an exception or as a merge itself. `apply` lists the suggestions that break this.
   - Two colors that fill surfaces lying on each other (the page and the cards on it) are not near-duplicates, however close they are: merging them makes the cards vanish into the page. Do not suggest such a merge, and say why in the reason of the one you keep apart.

For a large app, curate kind by kind (`list --kind Button`) and keep notes in `discovery.md`.

**How much is too much.** The user sorts every card you leave. As a yardstick, an app of five to ten screens usually ends up with 40 to 80 parts; the values are whatever the screens use. If you are far above that, look again for states to fold, tones to fold and wrappers to drop before you hand over, and say the numbers in the hand-over message so the user knows what to expect.

## 4. Apply and photograph

```
node <skill>/scripts/inventory.mjs apply
node <skill>/scripts/capture.mjs shoot
```

`apply` gives every entry its ID (`button-01`, `color-04`), most used first, and turns the keys you used into IDs. It tells you which parts have neither a code count nor a note. `curate` and `apply` both list the suggestions that contradict each other: fix those in `curation.json` and run `curate` again before you go on. `apply` uses the draft up (it keeps it only while such contradictions remain): to change the curation after that, run `draft`, `curate` and `apply` once more, which starts the next round. `shoot` photographs each item: the element with a little room around it, the screen with the element marked, and hover, focus and disabled where they apply.

- The disabled picture is made by switching the control off for a moment, so you see the app's disabled style even where no disabled instance exists. It is taken only for controls that can be disabled. When a look is shared by links and real buttons, the scan picks a real button as the sample for this reason; a part made of links or plain elements only has no disabled picture (`stateNotes.disabled` is "not applicable").
- The focus picture is taken only when the element can take keyboard focus. One that cannot (a clickable `div` with no `tabindex`) gets the note "cannot take keyboard focus" instead, and the review page shows it. That is a finding too: add it to the item's `suggestion.reason` in `inventory.json` before you build the page, and in `curation.json` as well, or the next round overwrites it.
- An element more than two windows tall or wide (a table with hundreds of rows) is pictured from its top-left corner, one window in size.
- A state that looks no different from the default is recorded as "no visible change". That is a finding: a control with no visible focus state is an accessibility problem, and one with no disabled style cannot be told from an active one. Raise both in stage 5.

Read the output. For each miss, fix the selector in `inventory.json` and run `shoot --only <id>`, or leave it: the review page shows "No picture" with the reason and lets the user paste one. The reason (`captureNote`) is written by the script in English, as a technical detail under "No picture"; do not edit it in `inventory.json` (the next round writes it anew). Say in the hand-over message, in the user's language, which parts have no picture and why. Look at a sample of the pictures yourself; a selector that is slightly off gives a clipped picture.

## 5. Build the page and hand over

```
node <skill>/scripts/build-review.mjs
node <skill>/scripts/serve.mjs        (as a background process)
node <skill>/scripts/status.mjs --set-stage 3 --next "Wait for the user to sort the inventory."
```

To check that the server is up, run `status.mjs`: it says whether the server answers and prints the link. (The link answers with a redirect that stores a cookie, so a plain request without a cookie jar shows a redirect or a refusal, not the page.) Then look at the page yourself before the user does:

```
node <skill>/scripts/capture.mjs peek                 (add --at <id> to look at one card, --full for the whole page)
```

It opens the page the way the user will, says how many cards it shows and whether pictures or scripts failed, and saves a picture to `screenshots/pages/peek-review.png`. Open that picture.

Then give the user the link and the short explanation in `stage-3-triage.md`. Include what could not be captured: missed screens, the screens and states you left out on purpose (`notCaptured` in `config.json`; the page lists them too), and anything you know of that has no picture. Stop the app if you started it; the review page does not need it.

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
