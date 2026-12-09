# Stage 7: Replace

Goal: every screen uses the shared parts and tokens, and the user has seen and approved each screen before and after.

## Order

Work through `design/parts.md` from the part with the most uses to the least; within a part, screen by screen. Values (colors, spacing) that are not inside a replaced part come last, by `design/migration.json`.

Leave alone:

- everything sorted as an **exception**;
- everything still **undecided**;
- changes in **behavior** (flagged in stage 4 or 5). Do those as their own pieces of work after the look-only replacement, each agreed with the user, because they need testing that a picture cannot give.

## One screen at a time

For each screen:

1. **Before picture**: `node <skill>/scripts/capture.mjs pages --only <screen> --tag before`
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

   Run `build-proposals.mjs`. The page shows before and after side by side; the user answers "Decide on this" to approve, or "Revise this one" with a comment or a marked-up picture. In `summary`, say what changed that they might notice, including anything you could not make identical.

7. **Stop until they approve that screen.** On "revise", fix, take a new after picture with a new tag (`after-2`), add a round, and ask again. On "keep the current design", undo the change on that screen and ask how they want it handled.

Record progress in `state.json` under `parts`, for example `"button-01": "replaced on orders, order-detail; 3 screens left"`, so a resume knows where things stand.

## Going faster

After a few screens have gone through without corrections, offer to do several at once: all remaining screens for one part, each still with its before and after pictures as one item per screen, answered together. Do this only if the user says yes, and go back to one at a time as soon as something needs fixing. Note their choice in `state.json` (`"batch": true`).

## When a screen cannot be captured

Screens that were missed in the inventory (no permission, needs real data) cannot get pictures. Tell the user which they are before changing them, and ask them to check those by hand.

## Done when

- Every use listed under "Replaces" in `design/parts.md` is replaced or deliberately left.
- The project's checks pass.

```
node <skill>/scripts/status.mjs --set-stage 8 --next "Add the check for hard-coded values and the rule for agents."
```
