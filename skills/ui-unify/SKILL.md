---
name: ui-unify
description: Take stock of an existing web app's inconsistent UI with screenshots from the running app, let the user sort every part and value in a local review page, then build a shared design system (tokens, shared parts, a catalog page, rules) in the project's own technology. Use when asked to unify or clean up the UI across an existing app, to build a design system out of existing screens, or to continue ui-unify work already in progress (a .local/ui-unify folder exists). Do not use for a small one-off UI fix, for building a single new screen, or for a design review or opinion alone.
---

# ui-unify

An existing app has grown several versions of the same button, six grays and four kinds of card. This skill turns that into one design system without guessing what the user wants:

1. You find every part and value in use and photograph each one in the running app.
2. The user sorts them in a web page: keep, adjust, redesign, merge or leave alone.
3. You propose designs for what they want new, as many rounds as it takes.
4. You build the shared parts in the project's own technology and replace the old ones screen by screen, with before and after pictures.

The user decides how things look. You do the finding, the counting, the building and the bookkeeping.

It works for any web app that renders in a browser, whatever the language or framework, including server-rendered apps and plain HTML with no build step. Native apps are out of scope.

## The eight stages

| # | Stage | You | The user | Stop until |
|---|---|---|---|---|
| 1 | Discover | Read the project, list screens and kinds of parts, fill in `config.json` | Says how to start the app and how to log in, only if you cannot tell | They agree to install the capture tool |
| 2 | Inventory | Scan and photograph, curate the list, build `review.html` | Waits | (no stop: trial on 2-3 screens, then all) |
| 3 | Triage | Check their choices for contradictions | Sorts everything in `review.html`, adds requests and pictures | They say they are done sorting |
| 4 | Proposals | Three options per "redesign" item in `proposals.html`; revise | Picks, asks for changes, any number of rounds | Every item is decided, reverted or put off |
| 5 | Design | Propose tokens and part specs | Approves or corrects | They approve the design |
| 6 | Build | Shared parts and a catalog page, in the project's technology | Approves the look in the catalog | They approve the catalog |
| 7 | Replace | Swap old for shared, biggest impact first, pictures before and after | Approves each screen | Each screen is approved |
| 8 | Guard | Add a check for hard-coded values and a rule for AI agents | Confirms | They confirm |

Stage 4 is skipped when nothing is marked "redesign" and the direction is "keep".

Each stage has its own guide. Read the guide when you enter the stage, not before:

- `references/stage-1-discover.md`
- `references/stage-2-inventory.md`
- `references/stage-3-triage.md`
- `references/stage-4-proposals.md`
- `references/stage-5-design.md`
- `references/stage-6-build.md`
- `references/stage-7-replace.md`
- `references/stage-8-guard.md`
- `references/data-formats.md`: every file in the workspace, field by field
- `references/fallbacks.md`: what to do without Node.js, without a background process, without command execution, or without the ability to see images

## Starting and resuming

All working files live in `.local/ui-unify/` inside the project (the "workspace"). Nothing there is committed: the folder carries its own ignore file.

**If that folder exists, this is a resume.** Run `status.mjs` and continue from what it prints: read the guide for the stage it names and do what that stage needs next. Do not rely on memory of an earlier conversation: another agent may have done the last step, and everything needed is in the files (`references/data-formats.md` says what each one is).

When the stage is one where the user works in a page (3, 4 and the approvals in 7) and `status.mjs` says the server is not running, start it and give the user the new link with a short reminder of what to do there. A link from an earlier session never works again.

**If it does not exist, this is a start.**

- If the user asked for this skill by name, begin stage 1.
- If you picked this skill up from context, first ask in one sentence whether they want to take stock of the whole UI and unify it this way. Begin only after a yes. When unsure which case it is, ask.

Keep the record current as you go: `status.mjs --set-stage <n> --next "<what happens next>"` after each stage change, so a resume lands in the right place.

## Ground rules

These exist because the user is trusting you with their app and with decisions about its look.

- **Do not change the app's code before the design is approved (end of stage 5).** Until then everything you write goes into the workspace. Sorting and proposing are cheap to redo; code changes are not.
- **The user decides the look.** Your suggestions are shown as suggestions. Nothing is preselected, and you never adopt your own suggestion for them.
- **Pictures come from the running app.** Do not redraw a part from its code and present that as what it looks like; a reconstruction hides exactly the inconsistencies this work is about.
- **Count by searching, not by estimating.** When something cannot be counted (styles assembled at run time, for example), say so in the entry's note.
- **Find everything yourself.** The user does not name parts for you. You list all kinds up front and they sort the result.
- **Use the development environment and dummy data.** While capturing, never submit forms, delete things or trigger anything that changes data. Steps that open a dialog or a menu are fine.
- **Secrets stay out of files and out of chat.** Log in with a test account whose password comes from an environment variable named in `config.json`.
- **Unify at the source.** A style sheet the project owns is edited where it is, so that the old values go away. A second style sheet laid over it keeps every old value alive underneath: that is only for files the project does not own (a package, a copy from a CDN, generated output).
- **Build on what exists.** Read any design notes, agent instruction files, tokens, shared parts and lint settings first. Extend them; show a diff and get approval before changing them. Bring in no new framework or library.
- **Leave version control to the user.** Do not start replacing with uncommitted changes in the tree, and commit only when asked. Where there is no version control, keep a copy first with `snapshot.mjs --project-files`.
- **Stop what you started, and only that.** When you hand over and the user needs only the review pages (they show stored pictures), stop an app you started for capturing, and say that you stopped it and how to start it again. Keep it running while the user is asked to look at the app itself (the catalog in stage 6). Stop it at the end. Leave every process you did not start alone.
- **One undecided item does not block the rest.** Carry on with what is decided. The exception is anything global (color, type), which is settled first because everything else depends on it.
- **Name no AI product in anything you write** for this work: files, comments, generated pages, commit messages. Write "the AI" or "the agent". The result has to stay usable with any agent. A line that tooling appends to commits (the user's, or your own runtime's) is a setting, not your wording: leave it, and mention it once so they can decide.

## Talking with the user

- Use the user's language for questions, the review pages (`config.json` `language`), your notes in the workspace and the design notes. File names, IDs and JSON keys stay in English. What becomes part of the project (code, comments, the text of the catalog page, the rule for agents) follows the language the project itself is written in.
- Explain by what they will see and do ("open this link, pick one of five buttons under each picture"), not by how it works inside.
- Ask in ordinary chat messages. Ask only what you cannot find out from the project.
- Give every question your recommendation, and say what it leads to when that is not obvious (a file that stays as it is, a number that will move less). An answer such as "as you recommend" or "I leave it to you" takes the recommendation of each question it answers; a question that had none is asked again, by itself. Such an answer covers what you asked, not what comes later: every approval the stages ask for is still asked for.
- A wish can reach further than the place it was said in. When a comment on one item or one screen asks for something that is shared (a token, a shared part, the frame every page uses), it cannot change in that one place only, and it is not yours to decide which they meant. Ask whether it should change everywhere, name what else it would touch, and say so when it goes against something they chose earlier. On yes, change it at the source and show again whatever they had already approved that now looks different.
- Phrases like "I'm done sorting" or "continue" have no fixed wording. Go by meaning.
- If you cannot see images, say so plainly and follow `references/fallbacks.md`. Do not guess at what a picture shows.

## Scripts

The scripts are in `scripts/` next to this file. They need Node.js 20 or later and nothing else, except `capture.mjs`, which uses a browser automation library that it installs into the workspace, apart from the app's own dependencies.

Run them from the project root as `node <this folder>/scripts/<name>.mjs`. Each takes `--help`. All of them act on `.local/ui-unify/` unless `--root <dir>` says otherwise.

| Script | What it does |
|---|---|
| `init.mjs` | Creates the workspace: its ignore file, `config.json`, `state.json`, an empty `preferences.md` and the folders |
| `status.mjs` | Shows the stage, tallies, contradictions, unanswered proposals and the notes of earlier sessions; `--set-stage` records progress, `--note` records anything a later session must know |
| `capture.mjs install` | Installs the capture tool into the workspace (ask first) |
| `capture.mjs scan` | Visits every screen, counts values in use, groups look-alike elements, writes `scan.json` |
| `inventory.mjs draft` | Turns `scan.json` into `inventory.next.json` for you to curate |
| `inventory.mjs list` | Prints the draft as a table |
| `inventory.mjs curate` | Applies your changes (`curation.json`) to the draft |
| `inventory.mjs apply` | Gives every entry a stable ID and writes `inventory.json`; carries decisions over on later rounds |
| `capture.mjs shoot` | Photographs each inventory item: alone, in context, and in hover, focus and disabled states |
| `inventory.mjs captures` | Takes in pictures the user supplied for parts that could not be captured |
| `build-review.mjs` | Writes `review.html` |
| `build-proposals.mjs` | Writes `proposals.html` |
| `serve.mjs` | Local server: the pages save straight into the workspace |
| `import.mjs` | Takes in a file exported from a page that was opened without the server |
| `snapshot.mjs` | Keeps a numbered copy of the current files under `history/` |
| `design.mjs draft` | Follows every merge to its end: what stays, what each kept thing stands in for, with counts; writes `design/worklist.json` |
| `design.mjs map` | Writes `design/migration.json` from the token names you gave, and checks that no value or part is left out |
| `design.mjs apply` | Lists the literals in a style sheet that the migration map covers, with the token for each; `--write` replaces them |
| `design.mjs compare` | Two scans against each other in numbers (stage 8); `--changes` lists, value by value, what moved and whether the map explains it (stage 7) |
| `capture.mjs pages` | Picture of the whole page per screen (after its steps), tagged for before/after comparison; `--slices` for a long page, `--same-as` to see what changed |
| `capture.mjs peek` | Opens a review page as the user will see it and saves a picture, so you can check it before handing over |
| `tokens-to-css.mjs` | Design tokens file to CSS custom properties; `--contrast` checks color pairs |

The scripts are the standard way to get the same result every time. The method and the file formats are what matter: if a script cannot run here, produce the same files another way (see `references/fallbacks.md`).

## Saving: two ways

- **With the local server (default).** Start `serve.mjs` as a background process and give the user the link it prints (`status.mjs` shows it again). The link carries an access key that only works on this machine and dies with the server, so it is meant to be given in chat. The page saves on its own as they work. Leave the server running while the user is working, across turns; the link changes each time the server starts. Stop it with `serve.mjs --stop` when the stage is over, and tell the user that the links you gave them no longer work; what is still unsorted can be settled in chat or after a restart.
- **Without it.** The user opens `review.html` or `proposals.html` by double-click. Their input stays in the browser; at the end they press Export and put the downloaded file in the workspace, and you run `import.mjs`.

Either way the page keeps a draft in the browser, so a reload or a stopped server loses nothing.

You and the page may edit the same file. When you change `decisions.json` or `feedback.json` yourself (the user asked in chat, say), raise `revision` by one. An open page notices the change and merges it entry by entry; if both sides changed the same entry, the user is shown both and chooses.

## History

The latest files are overwritten in place. Keep a copy at each milestone:

| When | Command |
|---|---|
| The user says the sorting is done | `snapshot.mjs --label review` |
| Before you write a round of proposals, from the second round on | `snapshot.mjs --label proposals` |
| Before a new inventory round | automatic, inside `inventory.mjs apply` |

Earlier proposal mock-ups are never deleted, so "go back to B from round 1" always works.
