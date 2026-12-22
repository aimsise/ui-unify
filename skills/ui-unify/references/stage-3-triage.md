# Stage 3: Triage

Goal: the user has sorted the inventory, and their choices hold together.

## What to tell the user

Keep it to what they see and do. For example:

> Open this link. At the top, choose whether to keep the current feel or start fresh. Below that, every color, size and part found in the app is shown with a picture. Under each one are five buttons:
>
> - **Adopt**: make it the shared one as it is
> - **Adjust**: make it shared after small changes (say what, or paste a marked-up picture)
> - **Redesign**: drop this look; I will show you three proposals
> - **Merge / retire**: replace it with another one ("Choose a target" shows the candidates with their pictures, look-alikes first), or press "Retire it" to remove it
> - **Exception**: leave it alone, outside the shared set
>
> My suggestion is shown under each picture; "Take all suggestions" accepts them for a whole group. Colors that can hardly be told apart are marked as twins of the most used one, and one button merges them into it. Click a picture to enlarge it and see it on its screen. You can paste pictures into any request box. It saves as you go. The end of the page lists what is still open. You do not have to finish in one sitting or decide everything: tell me when you want me to continue with what is decided.

Use the names the page itself shows, in its language: they are in `assets/locales/<language>.json` under `action.*`. A button the user cannot find by the name you gave is a wasted message.

Also tell them:

- which screens could not be captured and why, and ask whether there is a way to reach them (another test account, seed data);
- pictures they paste are read by the AI service, so nothing with customer data or confidential content;
- other products' screens are for reference on layout and ideas only; logos and screens are not copied.

## While they sort

Nothing is needed from you. If they ask you in chat to change a choice ("set all the gray borders to merge into color-03"), edit `decisions.json` and raise `revision` by one. Their open page picks the change up.

If they paste a picture into the chat instead of the page, save it under `references/` and add it to the right entry in `decisions.json` yourself.

## When they say they are done

1. If the page was used without the server: `node <skill>/scripts/import.mjs`.
2. `node <skill>/scripts/inventory.mjs captures`, to take in any pictures they supplied for parts without one.
3. `node <skill>/scripts/snapshot.mjs --label review`.
4. `node <skill>/scripts/status.mjs --next "Read the decisions and settle what contradicts."` It still said to wait for the user; a session that resumes here must not be told to wait again.

Then read `decisions.json` in full: every note, every request, and **every reference picture** with its note. Open the image files (`status.mjs` lists the entries that have any). If you cannot see images, say so and follow `fallbacks.md`.

A taste in a note or a request that reaches beyond its own item ("lighter shadows", "red only for dangerous actions") goes into `preferences.md` now, with the date and the user's words, as in stage 4.

### Settle contradictions

`status.mjs` lists them. Bring them to the user in plain words, all in one message, each with a proposed fix. The fix it prints for a chain ("point it at ...") follows the merges mechanically; check that it makes sense for what the two things are, and propose a better target when it does not (a page background that would end up as the color of a divider):

- merged into something that is itself merged, retired or an exception. For a chain, point it at the entry that stays. For a target that is an exception there are two ways out: the target stays after all (it becomes "adopt"), or the merged entry is left alone as well (it becomes an exception). Recommend the first when the target is the more used of the two;
- merge target that does not exist, or is a different kind of thing;
- "adjust" with nothing said about what to change (when the user took your suggestion, its reason is in the note; a note that is still your wording is yours to follow);
- "redesign" with no request and "leave it to the AI" not ticked;
- "merge / retire" with neither a target nor a retirement (ask which was meant);
- retired while still in use (what replaces it is asked in stage 5);
- the overall direction not chosen.

One kind `status.mjs` cannot see: a request that names a value the user did not keep (a 16px corner when 16px was merged into 8px, a lighter shadow when the heavy one was adopted). Follow the request in the proposals, say plainly that it goes outside the kept values, and settle the value itself in stage 5.

Asking does not have to be a stop of its own. Put the questions into the same message as the next hand-over (the proposals, or the design in stage 5), and carry on with everything the answers cannot change. Wait first only when an answer decides what you would build next: the direction, the merge target of something marked "redesign", or an unexplained "adjust" on a color or a type size that parts depend on.

Fix `decisions.json` according to their answers (raise `revision`). An answer given in chat that is not a decision but that a later session must know ("no test account can reach the admin screen, go on without it") is recorded with `status.mjs --note "..."`; so is what you told the user at a hand-over.

### Act on the rest

- **Notes about the inventory** (`inventoryNotes`): something missing or misfiled. Take the inventory again for those parts (see stage 2) before moving on, so they can sort the additions.
- **Parts to add** (`additions`): things the app lacks, such as an empty state. Treat each like a "redesign" item with no current picture. Use the key `new-<short-name>` for it in `proposals.json`.
- **Undecided entries**: leave them. Go on with what is decided. Come back to them whenever the user does.

Global things first: if colors and type are not settled, settle those before parts that depend on them.

## Which way next

| Direction | "Redesign" items or additions | Next |
|---|---|---|
| keep | none | Stage 5 |
| keep | some | Stage 4, for those items |
| renew | any | Stage 4, starting with the overall look (see `stage-4-proposals.md`) |

With "renew", the pictures in the review page still show the old look. "Adopt" then means: keep this shape and structure, with the new colors and type applied. The page says so; repeat it if the user seems unsure.

Record it: `status.mjs --set-stage 4` (or 5) with a `--next`.
