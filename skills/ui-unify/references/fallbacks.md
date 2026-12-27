# When something is not available

The skill asks three things of an agent: read and write files, run commands, and see images. And one thing of the machine: Node.js 20 or later. When one of these is missing, the work still goes on, more slowly. Say which fallback you are using and why, once, in plain words.

## No background process (the local server cannot stay running)

Use the pages without the server.

1. `node <skill>/scripts/build-review.mjs` (or `build-proposals.mjs`).
2. Ask the user to open `.local/ui-unify/review.html` by double-click. Their input is kept in the browser as they go.
3. When done, they press **Export file** and move the downloaded `decisions.json` (or `feedback.json`) into `.local/ui-unify/`.
4. `node <skill>/scripts/import.mjs` writes the pictures out and stores the result.
5. Record it: `status.mjs --save-mode export`.

Rebuild the page whenever the files behind it change (new inventory round, new proposals) and ask them to reload. Their unsent input survives the rebuild.

Or ask the user to run the server themselves in a terminal and paste back the link it prints:

```
node <skill>/scripts/serve.mjs
```

## No command execution

Show the user each command to run, one at a time, and ask them to paste the output. Use the same commands as in the stage guides. Everything else (curating the draft, writing proposals) you do through files as usual.

## No way to see images

Do not guess what a picture shows.

- Tell the user plainly that you cannot see images in this setup.
- Curate the inventory from `scan.json` and the code alone: the computed styles in each cluster, the `near` lists and the color distances carry a lot. State at the top of your hand-over that suggestions were made without seeing the pictures.
- Reference pictures from the user: ask them to describe in words what they want from each, and record that in the entry's note.
- Proposals for "redesign" items, and the visual checks in stages 6 and 7, need eyes. Hand those to an agent that can see images. Everything it needs is in the workspace; tell the user to ask it to continue from `status.mjs`.

## The capture browser does not start

`capture.mjs install` ends by starting the browser once, and says why when that fails. In order of preference:

1. On Linux, when system libraries are missing: `capture.mjs install --with-deps`, after the user agrees (it changes their system and needs administrator rights).
2. Set `capture.channel` in `config.json` to a browser that is already installed (`chrome`, `msedge`) and run `capture.mjs install` again.
3. If neither is possible, capture as in the "No Node.js" table below: any other browser automation on the machine, or pictures taken by the user.

## No Node.js

Ask first whether they would install it; it is the simplest path. If not:

| What the script does | Without Node.js |
|---|---|
| Capture (`capture.mjs`) | Any browser automation available on the machine, producing the same files. If there is none: give the user a list of what to photograph (screen, part, state) and let them paste each picture into the review page. |
| Scan and draft | Read the stylesheets and templates and count values and patterns with text search. Write `inventory.json` by hand in the documented format, with your own IDs (`button-01`, ...). |
| Build the pages | Fill the templates by hand, as described below. |
| Save | The export route above. |
| Import, snapshot, tokens to CSS | Whatever runtime or standard commands the machine has: decode the pictures from the exported file into `references/`, copy files into `history/NNN-label/`, write the custom properties by hand from the tokens. |

### Filling a page template by hand

1. Copy `assets/review.html` to `.local/ui-unify/review.html` and the folder `assets/ui/` to `.local/ui-unify/ui/`.
2. In the copy, find the two marker pairs `<!-- UIU:DATA:BEGIN -->` ... `<!-- UIU:DATA:END -->` and `<!-- UIU:LOCALE:BEGIN -->` ... `<!-- UIU:LOCALE:END -->`. Each encloses one line: `<script id="..." type="application/json">null</script>`.
3. Replace `null` in the data line with one line of JSON: `{ "page": "review", "projectId": "<any fixed word>", "language": "en", "inventory": <inventory.json>, "decisions": <decisions.json or the empty form> }`. For `proposals.html` add `"proposals"`, `"feedback"` and `"preferences"` (text).
4. Replace `null` in the locale line with the contents of `assets/locales/<language>.json`.
5. In both, write every `<` inside the JSON as `<`, so that nothing in the data can end the script element.

### Pictures taken by hand

- The user pastes each picture into the "No picture" box of its card. These arrive in `decisions.json` under `captures`; copy them into `screenshots/` and set the item's `screenshots.element`.
- `styleHash` cannot be computed this way: leave it `null`. On a later inventory round, judge by eye whether the look changed, and when unsure put the entry back to undecided.

## The app cannot run locally

Without a running app there are no real pictures, and this skill does not reconstruct them from code. Options, in order of preference: a shared development or staging environment reachable from this machine (with dummy data and a test account); the user capturing by hand as above; or stopping until the app can run.

## A different agent for a different stage

Stages may be done by different agents, for example one for the inventory and another for building. The only requirements are that the agent runs on this machine and can read `.local/`, which is not in version control and is not visible to agents running elsewhere. Each one starts with `status.mjs`.
