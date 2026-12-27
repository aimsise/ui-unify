# Stage 7: Replace

Goal: every screen uses the shared parts and tokens, and the user has seen and approved each screen before and after.

## Order

Work through `design/parts.md` from the part with the most uses to the least; within a part, screen by screen. Values (colors, spacing) that are not inside a replaced part come last, by `design/migration.json`. The keys of the map are the values as the browser computes them, and a style sheet rarely spells them that way: `13.6px` is `.85rem` there, `#ffffff80` is `rgba(255, 255, 255, .5)`, `#ffffff` is `#fff`. For a plain style sheet, `design.mjs apply <style sheet> --css <path>/tokens.css` knows these spellings: it lists every literal the map covers with the token for its role, and replaces them with `--write`, leaving alone what is marked `ui-exception:`. In any other kind of source, find the spellings by searching, with a throwaway script in `.local/ui-unify/work/` when the file is large. A rule that serves both a part that stays and an exception is split in two, or left as it is and marked `ui-exception:` with the reason. Where the map gives one token per role for a value (`{ "border": "...", "text": "...", "*": "..." }`), take the one for the property you are replacing, and `"*"` for anything else.

**When old and new cannot share a page.** If the shared parts keep the class or component names of the old ones, a page that loads both gets a mixture. The same holds with the direction "renew": the base of a page (its font, background and text color) changes with the first shared part, so a page half old and half new shows a look nobody chose. Then a screen can only switch as a whole: go screen by screen instead, all parts of a screen at once, starting with the screen that uses the most shared parts and going down from there, and tell the user that this is the order. "Going faster" below then means all remaining screens at once. Where even that is impossible because every screen is drawn from one shared frame or takes its look from one style sheet (most single-page apps, most sites built on a CSS framework), switch all screens in one change: say so before you start, and still show each screen with its own before and after pictures, one item per screen, so the user answers screen by screen. For a style sheet of the project's own, that one change is pointing the pages at the copy that was edited in stage 6. Everything that rewrites a shared style sheet belongs in that one change, before the screens are shown: a clean-up of the sheet after the approvals moves something on every screen and costs a second round of them.

Leave alone:

- everything sorted as an **exception**;
- everything still **undecided**;
- changes in **behavior** (flagged in stage 4 or 5). Do those as their own pieces of work after the look-only replacement, each agreed with the user, because they need testing that a picture cannot give. Behavior changes when the way to get a task done changes (a dialog becomes a side panel, a step is added or taken away). One more way to do the same thing (a close button on a dialog that already had "Cancel") is a change of look.

Leaving something alone can take work: once a screen no longer loads the old styles, whatever was left alone on it loses its look. Three things, all of them:

1. copy the rules it still needs to a place that is clearly its own (the page, or a file named for it);
2. mark them as a deliberate exception with a comment that starts with a fixed word, `ui-exception: <reason>` unless the project has its own convention (the check of stage 8 skips what is marked this way);
3. list the item in `DESIGN.md` as put off, so the rules there do not claim more than is true.

An exception written as an inline `style` has no rule to mark: give it a small class of its own and mark that.

The same holds where the old styles stay loaded but the markup around the exception changes: an exception that sits inside a replaced part (a title inside a replaced dialog) loses its look when the old selector no longer matches it. Give it a rule of its own in the same way. One mark covers one rule: put it on the line above the rule or on its first line, and write the check of stage 8 so that it skips the whole rule.

## One screen at a time

For each screen:

1. **Before picture**: `node <skill>/scripts/capture.mjs pages --only <screen> --tag before`. If a change for this screen touches a file other screens load, take the before pictures of all remaining screens first.
2. **Replace** the old parts and values on that screen with the shared ones. Remove the old definitions only when nothing else uses them; search to be sure. When the markup or the class names change, two things outside the styles depend on the old ones, and neither fails loudly:
   - the app's own scripts that find elements by class or structure (`querySelectorAll('.row-delete')`, a tab switcher): before you rename anything, list every place the scripts look elements up (`querySelector`, `getElementsByClassName`, `closest`, `matches`, `classList`) and go through the list for each class you rename or remove, then try the screen's actions afterwards. Searching for the names you expect misses the ones you did not think of;
   - `config.json` in the workspace: the `steps`, `waitFor` and `scope` of this screen and the selectors of the sign-in. Update them, or the after picture shows a different state than the before picture, or none.
3. **Run the project's own checks**: tests, type check, lint, build. Fix what you broke. Where the project has no tests for what you touched, operate it yourself in the running app: open and close the dialog, switch the tabs, send the form into its error state.
4. **After picture**: `node <skill>/scripts/capture.mjs pages --only <screen> --tag after --same-as before`. If it answers "same as before", nothing on the screen changed: the edit did not arrive (a file not saved, a stylesheet not loaded), so find out why before going on.
5. **Look at both yourself.** Anything that moved or changed and should not have is yours to fix before the user sees it. A picture does not show everything, least of all when the change went through a style sheet that many screens load. Let the scan say what moved:

```
node <skill>/scripts/capture.mjs scan --out scan-check.json --only <the changed screens>
node <skill>/scripts/design.mjs compare --after scan-check.json --css <path>/tokens.css --changes
```

   `--changes` goes through the colors, font sizes, spacing values and radii one by one and says for each whose number of uses changed whether the map explains it (the value moves to a token, or is the value of a token). Whatever it lists as "not explained by the map" changed without anyone deciding it: fix it, or know why and say so in the item's `summary`. The first scan covers every screen; when you changed only some, scan those same screens before the change as well (`--out scan-before.json`) and name that file with `--before`, or the two are not like for like.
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

   A comment can ask for more than its screen. "Make the blue a little lighter" on one item is about a token, and a token, a shared part or the frame of the page cannot change on one screen alone. Which one they meant is not yours to decide: ask whether it should change everywhere, name what else it touches (every screen that uses the value), and say so when it goes against a wish they gave earlier. On yes, change it at the source (the tokens file, `design/parts.md`, `DESIGN.md`), take new after pictures of every screen it shows on, and open a new round for each item whose picture changed, the approved ones included. Say in your message that this one thing is all that differs from what they approved.

   A fix often touches a file that screens already approved load as well. Photograph those again and let the command compare: `capture.mjs pages --only <approved screens> --tag recheck --same-as after`. "Same" needs nothing more. For each one that differs, look at both pictures; if the difference can be seen, show the screen to the user again.

When they approve, close the item yourself: set its `status` to `"decided"` and `decided` to `{ "round": <the round approved>, "option": "A" }` in `proposals.json`, and copy their answer into that round's `feedback`, as for a design proposal (see `data-formats.md`). `status.mjs` then stops listing it as waiting.

A correction that changes what a part is (a border added, more room under a heading) also goes into `design/parts.md`, and into `DESIGN.md` where that describes it: the next session works from those files, not from this conversation.

Record progress in `state.json` under `parts`, for example `"button-01": "replaced on orders, order-detail; 3 screens left"`, so a resume knows where things stand.

## Going faster

After a few screens have gone through without corrections, offer to do several at once: all remaining screens for one part, each still with its before and after pictures as one item per screen, answered together. Do this only if the user says yes, and go back to one at a time as soon as something needs fixing. Note their choice in `state.json` (`"batch": true`). If the user asks for everything at once earlier than that, do as they ask. An earlier "I leave the pace to you" is such a yes: say that you are doing several at once from here on. An offer that you made inside another message and that got no answer is not a yes: ask again, by itself.

## What waits for the last approval

Whatever only works when every screen is switched waits until the last screen is approved, however the user has asked you to pace the rest:

- removing old definitions and files that a screen still open might need (where every screen switched in one change to an edited copy of a style sheet, the old values are already gone from the copy; what waits is the copy taking the place of the original, and deleting files that nothing loads any more);
- moving files built under a temporary name into their agreed place;
- the check and the rule for agents of stage 8 (you may prepare them and show them, but they go in last).

When asked to commit while a screen is still open, commit the approved screens only, keep every commit a working state of the app, and say what is held back and why.

## When a screen cannot be captured

Screens that were missed in the inventory (no permission, needs real data) cannot get pictures. Tell the user which they are before changing them, and ask them to check those by hand. If you can get pictures of such a screen another way, you may put them into a `replace-` item like any others (the page shows whatever `before` and `after` name); the check by hand is still asked for.

## Done when

- Every use listed under "Replaces" in `design/parts.md` is replaced or deliberately left.
- The project's checks pass.

```
node <skill>/scripts/status.mjs --set-stage 8 --next "Add the check for hard-coded values and the rule for agents."
```
