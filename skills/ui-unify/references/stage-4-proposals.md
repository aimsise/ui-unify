# Stage 4: Proposals

Goal: for everything the user wants new, a design they have chosen. This takes as many rounds as it takes. There is no round limit and no pressure to settle.

Skip this stage when the direction is "keep" and nothing is marked "redesign" or listed under parts to add.

## What gets proposals

- every entry with the action `redesign`;
- every part to add (`additions`), under the key `new-<short-name>`;
- with the direction "renew": the overall look, under the key `direction`, **before** any part.

### Which colors and type to use

Proposals have to match colors and type that are only made final in stage 5. To avoid a contradiction:

- **Direction "keep"**: derive provisional tokens from the values the user adopted and use them in every mock-up. Stage 5 makes them final.
- **Direction "renew"**: first propose three overall looks (colors, type, corner radius, density) under `direction`, shown on a few of the app's real parts. Repeat until one is chosen. Only then make proposals for parts, using the chosen look.

Under either direction, where the user's request for an item asks for a value outside those (a larger corner, a lighter shadow), the request wins for that item: use it, and say in the round's `note` that the value is new and will be settled in stage 5.

## Making a round

For each item, three options that differ **in direction**, not three shades of the same idea. Change the structure, the density, where the emphasis sits. Three is the number people can compare and still criticise honestly.

Exception: when the user supplied their own design and said to follow it exactly, make one option that reproduces it.

Each option is one self-contained HTML file:

```
.local/ui-unify/proposals/<item id>/r<round>-<a|b|c>.html
```

- Everything inline: styles and scripts in the file, images as data URLs. The page shows mock-ups in a sandbox with no network access, so an external stylesheet, font or image will not load.
- It must be operable where that matters: hover and focus states, a dialog that opens and closes, a field that shows its error.
- The page shows each option in a frame about 240 to 330 px wide and 300 px tall, and at full size after "Enlarge". Make the mock-up readable in both: let it shrink to the frame, or lay it out so that the part itself is what the small frame shows. An overall look has no single part: start its mock-up with a compact sampler (a heading, body text, the main and the quiet button, a field, a badge, a card) so the small frame already shows the look, and put a whole screen below it.
- Use real text from the app, in the app's language, at realistic lengths. Show the part at a believable size and in a bit of surrounding context.
- Follow everything in `preferences.md`.
- Do not copy another product's screen or logo, even if the user's reference picture shows one. Take the layout idea, not the artwork.

Then describe the round in `proposals.json` (see `data-formats.md`):

```json
{
  "version": 1,
  "items": {
    "dialog-02": {
      "status": "open",
      "rounds": [
        {
          "round": 1,
          "options": [
            { "id": "A", "file": "proposals/dialog-02/r1-a.html", "summary": "Panel that slides in from the right",
              "behaviorChange": true, "affectedScreens": 6 }
          ]
        }
      ]
    }
  }
}
```

- `summary`: one line in the user's language saying what makes this option different.
- `behaviorChange`: `true` when the way it is operated changes (a dialog becomes a side panel), not only the look. Such a change is replaced as its own piece of work in stage 7, and the page labels it.
- `affectedScreens`: how many screens use the item, from the inventory. Count the screens of everything merged into the item as well: the chosen design replaces those too. For the overall look (`direction`) it is the number of screens of the app.

The page shows the item's own picture as the current design. When other looks were merged into the item, show their cases in the mock-up too (both dialogs the new dialog replaces), and say in the round's `note` what it stands in for.

Build and hand over:

```
node <skill>/scripts/snapshot.mjs --label proposals      (before every round after the first)
node <skill>/scripts/build-proposals.mjs
node <skill>/scripts/serve.mjs                           (if it is not running)
node <skill>/scripts/capture.mjs peek --page proposals --at <item id>
```

The last command opens the page as the user will and saves a picture (`screenshots/pages/peek-proposals.png`): look at how each mock-up comes out in the small frame before you hand over.

Tell the user, using the names the page shows (`assets/locales/<language>.json`, `verdict.*`): each item shows the current design beside the proposals; "Enlarge" flips between them at full size; under each item they answer and can add a comment and pictures; nothing is final until they choose "Decide on this". The end of the page lists what is still unanswered and says to tell you when they are done.

## Handling the answers

When the user says they have answered (and after `import.mjs` if the page was used without the server), run `status.mjs`: it lists the new answers. Read each comment and open each picture.

First copy the answer into the round it belongs to, so the history shows it: `rounds[n].feedback = <the entry from feedback.json>`. Then:

| Answer (`verdict`) | What you do |
|---|---|
| `approve` | Set `status: "decided"` and `decided: { "round": n, "option": "B" }`. It is not shown as open again. `optionRound` in the answer means they went back to an option from an earlier round; use that round. |
| `revise` | New round containing only that option, reworked as the comment and pictures say. Keep its letter. A request to combine ("B, but with the buttons from A") is a revision of B. |
| `reject_all` | If the comment does not say what was wrong, ask. Then a new round of three in a different direction. |
| `later` | Leave it open. Go on with the rest. |
| `revert` | Set `status: "reverted"`. Put the entry back to undecided in `decisions.json` (raise `revision`) and ask how it should be sorted instead. For the overall look (`direction`), it means they do not want a new look after all: ask, and set `direction` to `"keep"` when they confirm. |

Rules that hold throughout:

- **Never delete or overwrite an earlier round.** Every change, even a small one asked for in chat, is a new round with new files. "Go back to B from round 1" must always be possible.
- **Record tastes.** When the user states a preference that applies beyond one item ("no heavy shadows", "roomier"), add it to `preferences.md` with the date and what they said. Apply it to every later proposal, including for other items. The page shows this file to the user so they can correct it.
- **When it will not settle.** After three revisions of the same item without a decision, stop adding variations. Ask either-or questions in chat to find what is stuck: denser or roomier, flatter or more raised, closer to the rest of the app or deliberately different. Use the answers for the next round.
- **Small fixes by chat are fine.** Make the new round, rebuild, and ask them to reload.
- **Changing their mind later** is allowed at any time, also after building. Set the item back to `status: "open"`, add a round, and carry the change through the later stages for that part only.

An open page notices when `proposals.json` changes and offers a reload.

## Done when

Every item is `decided` or `reverted`, or the user chose to decide it later. Go on with what is decided:

```
node <skill>/scripts/status.mjs --set-stage 5 --next "Propose tokens and part specs."
```
