# Stage 7: Replace

Goal: every screen uses the shared parts and tokens, and the user has seen and approved each screen before and after.

## Order

Work through `design/parts.md` from the part with the most uses to the least; within a part, screen by screen. Values (colors, spacing) that are not inside a replaced part come last, by `design/migration.json`.

**When old and new cannot share a page.** If the shared parts keep the class or component names of the old ones, a page that loads both gets a mixture. Then a screen can only switch as a whole: go screen by screen instead, all parts of a screen at once, starting with the screen that uses the most shared parts and going down from there, and tell the user that this is the order. "Going faster" below then means all remaining screens at once.

Leave alone:

- everything sorted as an **exception**;
- everything still **undecided**;
- changes in **behavior** (flagged in stage 4 or 5). Do those as their own pieces of work after the look-only replacement, each agreed with the user, because they need testing that a picture cannot give. Behavior changes when the way to get a task done changes (a dialog becomes a side panel, a step is added or taken away). One more way to do the same thing (a close button on a dialog that already had "Cancel") is a change of look.

Leaving something alone can take work: once a screen no longer loads the old styles, whatever was left alone on it loses its look. Copy the rules it still needs to a place that is clearly its own (the page, or a file named for it), mark them as a deliberate exception for the check in stage 8, and list the item in `DESIGN.md` as put off, so the rules there do not claim more than is true.

## One screen at a time

For each screen:

1. **Before picture**: `node <skill>/scripts/capture.mjs pages --only <screen> --tag before`. If a change for this screen touches a file other screens load, take the before pictures of all remaining screens first.
2. **Replace** the old parts and values on that screen with the shared ones. Remove the old definitions only when nothing else uses them; search to be sure.
3. **Run the project's own checks**: tests, type check, lint, build. Fix what you broke.
4. **After picture**: `node <skill>/scripts/capture.mjs pages --only <screen> --tag after`
5. **Look at both yourself.** Anything that moved or changed and should not have is yours to fix before the user sees it.
6. **Show the user.** Add the screen to `proposals.json` as an item with one option that carries the two pictures:

```json
"replace-orders": {
  "status": "open",
  "title": "Orders: shared buttons and badges",
  "rounds": [
    { "round": 1, "options": [
      { "id": "A", "before": "screenshots/pages/orders-before.png", "after": "screenshots/pages/orders-after.png",
        "summary": "14 buttons and 6 badges now use the shared parts. Row height is 2px taller.", "behaviorChange": false, "affectedScreens": 1 }
    ] }
  ]
}
```

   An item carries one pair of pictures. A screen with a state worth checking (its open dialog) gets an item per state, keyed `replace-<the state's screen id in config.json>`.

   Run `build-proposals.mjs`. The page shows before and after side by side. For such an item it words the answers for a finished change: "Approve this change" (stored as `approve`), "Needs fixing" with a comment or a marked-up picture (`revise`), "Undo this change" (`revert`) and "Decide later" (`later`). With one pair on the table there is nothing to pick, so the option is filled in for them. In `summary`, say what changed that they might notice, including anything you could not make identical.

7. **Stop until they approve that screen.** On `revise`, fix, take a new after picture with a new tag (`after-2`), add a round, and ask again. On `revert`, undo the change on that screen and ask how they want it handled.

Record progress in `state.json` under `parts`, for example `"button-01": "replaced on orders, order-detail; 3 screens left"`, so a resume knows where things stand.

## Going faster

After a few screens have gone through without corrections, offer to do several at once: all remaining screens for one part, each still with its before and after pictures as one item per screen, answered together. Do this only if the user says yes, and go back to one at a time as soon as something needs fixing. Note their choice in `state.json` (`"batch": true`). If the user asks for everything at once earlier than that, do as they ask.

## What waits for the last approval

Whatever only works when every screen is switched waits until the last screen is approved, however the user has asked you to pace the rest:

- removing old definitions and files that a screen still open might need;
- moving files built under a temporary name into their agreed place;
- the check and the rule for agents of stage 8 (you may prepare them and show them, but they go in last).

When asked to commit while a screen is still open, commit the approved screens only, keep every commit a working state of the app, and say what is held back and why.

## When a screen cannot be captured

Screens that were missed in the inventory (no permission, needs real data) cannot get pictures. Tell the user which they are before changing them, and ask them to check those by hand.

## Done when

- Every use listed under "Replaces" in `design/parts.md` is replaced or deliberately left.
- The project's checks pass.

```
node <skill>/scripts/status.mjs --set-stage 8 --next "Add the check for hard-coded values and the rule for agents."
```
