# Workspace files

Everything is in `.local/ui-unify/` in the project. File names, IDs, keys and option values are fixed English words; free text is in the user's language. Paths inside the files are relative to the workspace and use forward slashes.

## Contents

- [Layout](#layout)
- [Who writes what](#who-writes-what)
- [Format version](#format-version)
- [config.json](#configjson)
- [state.json](#statejson)
- [scan.json](#scanjson)
- [inventory.json](#inventoryjson)
- [decisions.json](#decisionsjson)
- [proposals.json](#proposalsjson)
- [feedback.json](#feedbackjson)
- [preferences.md](#preferencesmd)
- [design/: worklist, names and the map](#design-worklist-names-and-the-map)
- [Files exported by a page](#files-exported-by-a-page)

## Layout

```
.local/ui-unify/
  .gitignore          contains "*": the folder ignores itself
  config.json         how to reach and capture the app (no secrets)
  state.json          the stage and what comes next
  discovery.md        your notes from stage 1 on: the app, its screens, what was not captured and why, values the scan cannot count
  scan.json           raw result of the last scan
  scan-after.json     stage 8: a scan taken on the side after the replacement (capture.mjs scan --out), for design.mjs compare
  inventory.next.json the draft of the next inventory round, while you curate it
  curation.json       your changes to the draft
  inventory.json      the curated inventory (latest round)
  decisions.json      the user's sorting (latest)
  proposals.json      proposals and their rounds
  feedback.json       the user's answers to proposals
  preferences.md      the user's tastes
  review.html         the sorting page
  proposals.html      the proposals page
  ui/                 scripts and styles for the two pages
  locales/            page text in languages that are not bundled
  design/             drafts from stage 5: worklist.json and names.json (design.mjs), the tokens, parts.md, DESIGN.md, migration.json
  work/               throwaway helpers of your own
  proposals/          mock-ups, one folder per item, never deleted
  screenshots/        pictures from the app
  references/         pictures the user added
  history/            numbered copies at each milestone
  tools/              the capture tool, apart from the app
```

## Who writes what

| File | Written by | The other side |
|---|---|---|
| `inventory.json`, `curation.json`, `proposals.json`, `config.json`, `state.json`, `preferences.md` | you | the pages only read them |
| `decisions.json`, `feedback.json` | the pages | you may edit: raise `revision` by one |
| `design/worklist.json`, `design/migration.json` | `design.mjs` | read them; do not edit, they are rewritten |
| `design/names.json` | you | `design.mjs` adds new entries and keeps what you wrote |

Keeping these apart is what lets an inventory be retaken without losing a single choice. A choice in the page never changes `inventory.json`.

## Format version

Every JSON file in the workspace carries `"version"`: the format of the workspace as a whole, now `1`. It changes rarely.

- A new optional field does not raise it. Readers skip fields they do not know.
- A change that an older copy of the scripts would read wrongly raises it. No such change has been made so far. The rule for when one is: the scripts that raise the version also bring an older workspace up to date in place, after keeping a copy under `history/`, and say that they did.
- Every script refuses a workspace in a newer format than it knows, with a message, and changes nothing. Continue with the copy of the skill that wrote it, or a newer one.

When you write one of these files without the scripts (see `fallbacks.md`), use the version shown in the examples here.

## config.json

```json
{
  "version": 1,
  "language": "en",
  "app": {
    "baseUrl": "http://127.0.0.1:3000",
    "startCommand": "how the app is started, for the record",
    "locale": "en-US",
    "timezone": ""
  },
  "capture": {
    "viewport": { "width": 1280, "height": 800 },
    "deviceScaleFactor": 2,
    "channel": "",
    "colorScheme": "light",
    "settleMs": 150,
    "blockNonGet": false
  },
  "auth": {
    "loginUrl": "/login",
    "steps": [
      { "fill": "#email", "env": "UIU_USER" },
      { "fill": "#password", "env": "UIU_PASSWORD" },
      { "click": "button[type=submit]" }
    ],
    "successSelector": ""
  },
  "screens": [
    { "id": "orders", "name": "Orders", "url": "/orders" },
    { "id": "orders-delete", "name": "Orders: delete dialog", "url": "/orders",
      "steps": [{ "click": ".row-delete" }], "waitFor": "#confirm", "scope": "#confirm" },
    { "id": "login", "name": "Sign in", "url": "/login", "signedOut": true }
  ],
  "notCaptured": [
    { "name": "Sign in: wrong password", "url": "/login", "reason": "appears only after a failed sign-in" }
  ]
}
```

- `language`: language of the review pages.
- `app.locale`, `app.timezone`: what the browser reports to the app during capture. Keep them fixed so pictures are comparable.
- `capture.channel`: use an installed browser (`chrome`, `msedge`) instead of downloading one.
- `capture.blockNonGet`: after login, block every request that is not GET, HEAD or OPTIONS.
- `auth`: `null` when no login is needed. Login counts as done when the browser leaves `loginUrl` (a route after `#`, as in `/#/login`, counts as part of the address), or when `successSelector` appears. The screens are then visited in the tab that signed in.
- Steps: `{ "fill": sel, "env": NAME }` or `{ "fill": sel, "value": text }`, `{ "select": sel, "value": v }`, `{ "click": sel }`, `{ "hover": sel }`, `{ "press": "Escape" }`, `{ "waitFor": sel }`, `{ "wait": 300 }`, `{ "goto": "/path" }`. Secrets always through `env`.
- `notCaptured`: screens and states you left out of `screens` on purpose, each with a name in the user's language and the reason. The review page and `status.mjs` list them. It is read when the page is built or served, so no new scan is needed after a change.
- Screen: `steps` run after the page loads, then `waitFor` waits for a selector (to wait before a step, put `{ "waitFor": sel }` among the steps); `scope` limits the scan to one element (`capture.mjs pages` ignores it and always pictures the whole page); `signedOut` uses a browser session that never logged in. Every screen starts from a freshly loaded page, also when its address differs from the last one only after a `#`.

## state.json

```json
{
  "version": 1,
  "projectId": "a1b2c3d4e5f6",
  "stage": 3,
  "stageName": "triage",
  "startedBy": "explicit",
  "confirmed": true,
  "saveMode": "server",
  "next": "Wait for the user to sort the inventory.",
  "parts": { "button-01": "replaced on orders; 3 screens left" },
  "log": [{ "at": "2026-01-01T10:00:00.000Z", "stage": 3, "note": "Review page handed over." }],
  "updatedAt": "2026-01-01T10:00:00.000Z"
}
```

Change it with `status.mjs --set-stage`, `--next`, `--note`, `--save-mode`, `--confirmed`, or by editing. `log` is where anything a later session must know goes, one `--note` each: what the user said in chat that is not a decision, what you told them at a hand-over. `parts` is free-form: one line per part saying how far it has got, since parts move through the later stages at different speeds. `confirmed: false` means the work was started from context and the user has not yet said yes.

## scan.json

Written by `capture.mjs scan`. Read it; do not edit it.

- `coverage`: `{ screensTotal, screensCaptured, missed: [{ id, url, reason }] }`
- `screens[]`: `{ id, name, url, status: "ok" | "missed", reason, screenshot, elementCount, redirectedTo }`
- `tokens.color[]`: `{ value: "#rrggbb" or "#rrggbbaa", renderedCount, roles: { text, background, border }, screens, sample, similarTo: [{ value, distance }] }`
- `tokens.type[]`: `{ property: "font-size" | "font-family", value, renderedCount, weights, sample: { text } }`
- `tokens.spacing[]`, `tokens.radius[]`, `tokens.shadow[]`: `{ value, renderedCount, roles }`
- `clusters[]`: `{ key, kindGuess, state: "default" | "disabled", styleHash, renderedCount, perScreen, tags, classes, size, style, samples: [{ screen, selector, text, inlineStyle, canDisable }], thumbnail, near: [{ key, differs: [property] }] }`

The first sample of a group is the one that gets photographed; where a look is shared by links and form controls, a control (`canDisable`) comes first, so that its disabled look can be shown. `notes` lists what the scan does not count.

`distance` is a perceptual color difference (CIEDE2000): below 2 is hard to tell apart, below 5 is close. `styleHash` is made from the computed look (colors, borders, radius, shadow, font, padding, and height for controls); text, width and position are left out, so labels and layout do not affect it.

## inventory.json

`inventory.next.json` (the draft you curate) has the same shape, without IDs for new entries and with two extra fields per item. `inventory.mjs apply` removes both.

- `draftKey`: the key to use in `curation.json` and in references to other draft items, for example `button-94e4febb`. Items known from an earlier round have their `id` instead.
- `hints`: what the scan saw, to help you decide.
  `{ status: "new" | "known" | "changed" | "carried" | "added", thumbnail, sampleText, tags: { button: 3, a: 2 }, classes: { "btn": 5 }, size: { width, height }, inlineStyle: true|false, near: [{ key, differs: ["background", "radius"] }], otherSamples: [{ screen, selector }] }`
  `inlineStyle` means at least one sample carries a style attribute with something in it, so a search for class names will not find every use.

In the draft, `similarTo` on a value is `[{ value, distance }]`; `apply` turns it into IDs.

### curation.json

Your changes to the draft, applied by `inventory.mjs curate`. Every section is optional.

```json
{
  "kinds": { "DataTable": { "label": "Tables" } },
  "drop": ["<key>"],
  "fold": { "<key of the state>": "<key of the part it belongs to>" },
  "set": { "<key>": { "kind": "Button", "name": "...", "usageCount": 6, "countNote": "", "files": [], "overlaps": ["<key>"], "suggestion": { "action": "adopt", "reason": "..." } } },
  "values": { "color": { "#2968ec": { "suggestion": { "action": "merge", "mergeInto": "#2563eb", "reason": "..." } } } },
  "add": [{ "key": "<a key of your choice>", "kind": "SearchForm", "level": "composite", "name": "...", "capture": { "screen": "orders", "selector": "form.filters" } }]
}
```

`set` may change any item field except the key itself. `values` groups are `color`, `type`, `spacing`, `radius` and `shadow`, and each entry is addressed by its value.

```json
{
  "version": 1,
  "round": 1,
  "coverage": { "screensTotal": 24, "screensCaptured": 21, "missed": [{ "url": "/admin", "reason": "HTTP 403" }] },
  "screens": [{ "id": "orders", "name": "Orders", "url": "/orders", "screenshot": "screenshots/screens/orders.png" }],
  "kinds": { "DataTable": { "label": "Tables" } },
  "tokens": {
    "color": [
      { "id": "color-01", "value": "#1a73e8", "usageCount": 31, "renderedCount": 58, "countNote": "",
        "roles": { "background": 40, "text": 18 }, "similarTo": ["color-04"], "similarity": { "color-04": 1.2 },
        "suggestion": { "action": "adopt", "reason": "The most used blue." } }
    ],
    "type": [{ "id": "type-01", "property": "font-size", "value": "14px", "renderedCount": 93, "sample": "Order #1042" }],
    "spacing": [], "radius": [], "shadow": []
  },
  "items": [
    {
      "id": "button-01",
      "kind": "Button",
      "level": "component",
      "name": "Primary button",
      "styleHash": "a1b2c3d4e5f6",
      "variantHashes": ["0f9e8d7c6b5a"],
      "usageCount": 42,
      "renderedCount": 57,
      "countNote": "",
      "files": ["src/styles/buttons.css"],
      "urls": ["/orders", "/settings"],
      "capture": { "screen": "orders", "selector": "main > form > button:nth-of-type(1)", "states": ["hover", "focus", "disabled"] },
      "screenshots": {
        "element": "screenshots/button-01.png",
        "context": "screenshots/button-01-context.jpg",
        "states": { "hover": "screenshots/button-01-hover.png", "focus": "screenshots/button-01-focus.png", "disabled": null }
      },
      "stateNotes": { "disabled": "no visible change" },
      "captureStatus": "ok",
      "overlaps": ["link-03"],
      "suggestion": { "action": "adopt", "reason": "Used in the most places." }
    }
  ],
  "ignoredHashes": [],
  "idCounters": { "button": 7, "color": 31 }
}
```

- `kind`: internal class name in English PascalCase. The label shown to the user is `kinds[kind].label`.
- `level`: `component`, `composite` (a group such as a search form) or `screen`.
- `usageCount`: places in the code, found by searching; `null` when it cannot be counted (say why in `countNote`). `renderedCount`: elements seen on the captured screens. For values, `renderedCount` is the count that matters and `usageCount` is usually left `null`.
- `capture`: where to photograph it. `selector` omitted means the whole screen. `nth` picks among several matches, counting from 0. `states` overrides the default set, which goes by what the scan takes the photographed element for, not by the item's `kind`: hover, focus and disabled for a button (a link or a clickable `div` dressed as a button counts as one); hover and focus for a link or a tab; focus and disabled for a text input, select, textarea, checkbox or radio; none for anything else. `steps` are extra steps for this item only.
- `stateNotes`: why a state has no picture. "no visible change": it looks the same as the default. "cannot take keyboard focus": the element is not reachable by keyboard, so no focus look exists. "not applicable": the element cannot be disabled (the review page leaves this one out). "not captured: ...": the attempt failed.
- `screenshots`: filled by `capture.mjs shoot`. `null` with `captureStatus: "missed"` and a `captureNote` when it could not be taken; `captureStatus: "user"` when the picture came from the user.
- `variantHashes`: looks that are states of this item, folded into it. Their sightings are part of the item's `renderedCount` and `urls`, in this round and in later ones.
- `suggestion.action`: `adopt`, `adjust`, `redesign`, `merge` or `exception`; `mergeInto` for `merge`.
- `ignoredHashes`, `idCounters`, `keys`: bookkeeping for later rounds (what was left out, the highest number used per ID prefix, and which draft key became which ID). Leave them.

IDs are `<kind in lowercase with hyphens>-<two digits>` and `color-`, `type-`, `spacing-`, `radius-`, `shadow-` for values. An ID never changes and is never reused.

## decisions.json

```json
{
  "version": 1,
  "revision": 12,
  "inventoryRound": 1,
  "direction": "keep",
  "items": {
    "color-04": { "action": "merge", "mergeInto": "color-01" },
    "button-01": { "action": "adopt", "note": "" },
    "button-02": { "action": "adjust", "note": "Rounder corners", "references": [{ "file": "references/button-02-1.png", "note": "Like this" }] },
    "dialog-02": { "action": "redesign", "request": "A panel that slides in from the side", "auto": false,
      "urls": ["https://example.com/reference"], "references": [{ "file": "references/dialog-02-1.png", "note": "I like this spacing" }] },
    "card-03": { "action": "merge", "mergeInto": "", "retire": true },
    "hero-01": { "action": "exception", "note": "Landing page only" }
  },
  "captures": [{ "itemId": "table-02", "file": "references/capture-table-02-1.png", "note": "" }],
  "additions": [{ "name": "Empty state", "request": "Shown when a list has no rows", "references": [] }],
  "inventoryNotes": [{ "note": "The date picker is missing" }],
  "needsReview": { "button-05": { "reason": "look-changed", "previous": { "action": "adopt" } } }
}
```

- `inventoryRound`: the round of `inventory.json` these decisions are about. The first save takes it from the inventory; `inventory.mjs apply` raises it.
- `direction`: `keep`, `renew` or `null` (not chosen).
- `action`: `adopt`, `adjust`, `redesign`, `merge`, `exception` or `null` (undecided). An entry that is absent is undecided too.
- `merge` with an empty `mergeInto` means retire. The page writes `retire: true` with it when the user presses "Retire it"; write it too when you record a retirement the user asked for in chat. An empty `mergeInto` without it is half an answer (they chose "Merge / retire" and went no further): the page marks it as something to fix and `status.mjs` lists it to ask about. A file from before this flag existed reads the same way, so its retirements come back as questions once.
- `auto: true` on a redesign means "leave it to the AI".
- Values (colors and so on) are sorted in the same `items` map by their ID.
- `captures`: pictures the user supplied for items without one. `inventory.mjs captures` copies them into the inventory.
- `needsReview`: set by the scripts when an item's look changed after it was decided; the page clears it when the user decides again.
- `removed`: decisions for items that no longer exist, kept for the record.

## proposals.json

```json
{
  "version": 1,
  "items": {
    "dialog-02": {
      "status": "open",
      "title": "",
      "rounds": [
        {
          "round": 1,
          "note": "",
          "options": [
            { "id": "A", "file": "proposals/dialog-02/r1-a.html", "summary": "Panel from the right", "behaviorChange": true, "affectedScreens": 6 },
            { "id": "B", "file": "proposals/dialog-02/r1-b.html", "summary": "Smaller centered dialog", "behaviorChange": false, "affectedScreens": 6 }
          ],
          "feedback": { "round": 1, "verdict": "revise", "option": "A", "comment": "More room" }
        }
      ],
      "decided": { "round": 2, "option": "A" }
    }
  }
}
```

- Key: an inventory ID; `direction` for the overall look; `new-<name>` for a part to add; `replace-<screen>` for a before/after check in stage 7.
- `status`: `open`, `decided` or `reverted`.
- `title`: shown instead of the inventory name; needed for keys that are not inventory IDs.
- An option is either a mock-up (`file`) or a pair of pictures (`before`, `after`).
- `rounds[n].feedback`: your copy of the user's answer to that round, added when you handle it.

## feedback.json

```json
{
  "version": 1,
  "revision": 3,
  "items": {
    "dialog-02": {
      "round": 2,
      "verdict": "approve",
      "option": "B",
      "optionRound": 1,
      "comment": "",
      "references": [{ "file": "references/dialog-02-2.png", "note": "This much room" }]
    }
  }
}
```

- `round`: the round that was on screen when they answered. An entry whose `round` is older than the latest round has been dealt with.
- `verdict`: `approve` (decide on this), `revise` (rework this one), `reject_all` (none of these), `later`, `revert` (keep the current design). A before/after item shows the same answers in other words (approve this change, needs fixing, undo this change) and does not offer `reject_all`; the stored names are the same.
- `option`: which one, for `approve` and `revise`. `optionRound` is present only when they went back to an option from an earlier round.

## preferences.md

Plain notes, one per line, each with the date and the user's own words where possible:

```markdown
- 2026-01-01: No heavy shadows ("the shadow feels heavy" on dialog-02, round 1).
```

## design/: worklist, names and the map

`design.mjs draft` writes `design/worklist.json` from `inventory.json`, `decisions.json`, `proposals.json` and `scan.json`. Every entry of the inventory is in it exactly once:

```json
{
  "from": { "inventoryRound": 1, "decisionsRevision": 12, "direction": "keep" },
  "values": {
    "color": [
      { "id": "color-01", "value": "#2563eb", "uses": 13, "decision": "adopt", "roles": { "background": 9, "text": 4 },
        "replaces": [{ "id": "color-14", "value": "#2463eb", "uses": 12 }], "totalUses": 25 }
    ]
  },
  "parts": [
    { "id": "button-05", "kind": "Button", "name": "Primary button", "uses": 6, "decision": "adjust", "said": "Rounder corners",
      "replaces": [{ "id": "button-08", "kind": "Button", "name": "Primary, legacy", "uses": 2, "screens": ["/settings"] }], "totalUses": 8,
      "screens": ["/", "/orders"], "files": [],
      "look": [{ "property": "font-size", "value": "13px", "id": "type-05", "state": "kept", "becomes": "type-02" }],
      "shifts": ["font-size 13px becomes 14px (type-05 was merged into type-02)"],
      "unsorted": { "fontWeight": "600", "lineHeight": "18px", "borderLines": ["1px solid"] } }
  ],
  "exceptions": { "values": [], "parts": [] },
  "retired": { "values": [], "parts": [] },
  "notSettled": [{ "id": "color-31", "value": "#fef3c7", "uses": 1, "why": "no decision yet" }],
  "backgroundsThatMeet": [
    { "becomes": "color-02", "value": "#ffffff", "were": [{ "id": "color-02", "value": "#ffffff", "asBackground": 40 }, { "id": "color-09", "value": "#f1f5f9", "asBackground": 7 }] }
  ],
  "partsToAdd": [{ "name": "Empty state", "request": "Shown when a list has no rows", "pictures": [] }]
}
```

- `values` and `parts` hold what stays (sorted adopt, adjust or redesign). `replaces` is everything merged into it, with merges into merged things followed to their end; `totalUses` adds them up.
- `said`: the user's note or request. `proposal` (on a part with proposals): its status and the decided option with its file. `leftToYou`: a redesign left to you. `pictures`: reference pictures to open.
- `look`: the sorted values the part's look is made of, taken from the scan. A part the scan has no record of (one you added by hand) has the same fields, empty, and `lookUnknown: true`: read its look from the code. `shifts`: what happens to those that do not simply stay, in words. `unsorted`: what the look also has that nobody sorted (weights, line heights, line widths). An exception part has `look` only: the values it keeps as they are.
- `notSettled`: no decision, or a merge that ends nowhere (`why` says which).
- `backgroundsThatMeet`: background colors that the merges turn into one color, however close they are, with how often each fills a background. Surfaces that differed only by these will look the same.
- `linesThatMeetBackgrounds`: a color used mostly as a background and one used mostly as a line that the merges turn into one, as `{ becomes, value, backgrounds: [{ id, value, asBackground }], lines: [{ id, value, asBorder }] }`. A line drawn on that background disappears.

`design/names.json` is yours:

```json
{
  "tokens": { "color-01": "color.blue.600", "type-02": "type.size.body" },
  "added": { "color": { "#1f5ad6": "color.blue.700" } }
}
```

- `tokens`: one line per kept value, by ID, with the name of its token. `draft` adds new kept values with an empty name and never changes a name you wrote. A value that does several jobs may be named per role instead: `{ "border": "color.line", "text": "color.text.muted", "*": "color.gray.300" }`, with the roles the worklist shows for it and `"*"` for every other use. A name for a value that does not stay is an error.
- `added`: values the scan could not count, which you found in the code, by group and value.

`design.mjs map` writes `design/migration.json` from the two: every kept value, everything merged into it and every added value, by group, each mapped to its token name (or to one name per role, as given). It is the map stage 7 replaces by and stage 8 searches with.

`design.mjs apply <style sheet>... --json <file>` writes every place it found in the named style sheets as `{ map, written, files, places }`. Each place has `file`, `line`, `column`, `selector`, `property`, the `literal` as written, its `value` as the map spells it, `group`, `role`, `token`, `customProperty` and a `status`: `replace`, `not covered`, `token value`, `no token for this role`, `no custom property`, `ui-exception` or `shadow`. The file is for a script of your own that needs the places; nothing else reads it.

## Files exported by a page

When a page is used without the server, "Export file" downloads `decisions.json` or `feedback.json` in the same shape, except that pictures are carried inside as `"dataUrl": "data:image/png;base64,..."` in place of `"file"`. `import.mjs` writes those pictures to `references/` and stores the normal form.
