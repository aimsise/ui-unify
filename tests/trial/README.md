# Trials

The automatic tests prove that the scripts and pages work. They cannot prove that an agent, reading `SKILL.md` and the guides for the first time, gets through all eight stages, or that a person can get through a real inventory on the review page. A trial checks the first, a person's sorting pass the second.

## The rule

`npm run trial:records` enforces it, and every pull request runs it.

| What changed | What is needed |
|---|---|
| `SKILL.md` or `references/` (what an agent reads) | every trial again, on the changed text |
| The version in `package.json` (a release) | every trial on exactly what is released; a person's sorting pass if the pages changed since the last one, and always from 1.0.0 on |
| Scripts or pages, between releases | the automatic tests; the records are listed as "not yet tried" until the next trial |
| Anything else (tests, fixtures, this folder, the README) | nothing |

A record is bound to a fingerprint of the skill, so it cannot be carried over to different content. Collect changes to the guides and run the trials once, on the final text. After the trials, leave the text alone: what a trial turned up and did not block goes into the next change, which gets trials of its own.

## The trials

They are listed in `trials.json`. Between them they cover both kinds of app, both directions, both page languages, a user who takes the suggestions and one who sorts by hand, a user with wishes of their own, and a project that was not written for this repository.

| Trial | Project | Direction | User |
|---|---|---|---|
| `sample-keep` | `fixtures/sample-app` (server-rendered, sign-in) | keep | Japanese; sorts card by card, ignores the suggestions, changes their mind |
| `spa-renew` | `fixtures/spa-app` (single-page, session in the tab) | renew | English; takes the suggestions |
| `public-keep` | a public static admin site built on a CSS framework, pinned to one commit and fetched when the trial is prepared | keep | Japanese; takes the suggestions, and has wishes of their own |

The public project is served as it is. Nothing of it is installed or built.

The wishes are what the first person to go through all eight stages did, and what the scripted users had never done: a note that asks for a value the app does not have ("this color, just a little darker"), a comment on one screen about something every screen uses, and "take all of your recommendations" as the answer to a set of questions. A way a person used the pages that no trial covers is added to a trial here.

## Running one

```
node tests/trial/prepare.mjs <trial> [--into <empty folder>]
```

This makes a trial folder: a copy of the skill, the project in a git repository of its own, the stand-in for the user (`hands/`), and `brief.md`.

Hand `brief.md` to a fresh agent session as its whole task. The session must not have the guides, the scripts, the tests, earlier trials or any other copy of the skill in its context: it plays an agent that sees the skill for the first time. Start it from a folder outside this repository where you can; a session started inside it carries `AGENTS.md`, which says nothing about how the skill is used. A small model is a harder test than a large one. Trials do not share state and can run side by side; each takes one to two hours.

Wherever the skill waits for the user, the agent runs the stand-in, which opens the real page in a browser and clicks and types as the user would. Answers given in chat come from the answer sheet in the brief.

```
node tests/trial/check.mjs <trial folder> --record
```

This judges the trial from what is on disk, not from the agent's report, and writes `records/<trial>.json`. A trial passes when all of these hold:

- the copy of the skill was not edited;
- the work reached stage 8, and the decisions hold no contradiction;
- the user's part was done through the pages, without a script error, and every hand-over ended well;
- the project has new commits and a clean tree, and the workspace is not committed;
- the check for hard-coded values that the agent added passes;
- a second scan captured the same screens as the first and shows no more colors than before, with a larger share of them on a token;
- the values the user merged away or changed are gone from the screens (a quarter of their uses may remain, for the exceptions);
- a style sheet the trial names as the project's own was edited where it is, not covered by a second one;
- where the user has wishes: the color they asked to change has changed, and their comment about something shared brought the other screens back for another look;
- the agent's friction log has no entry marked `blocker`;
- the local server and the app are stopped.

The record keeps the titles of the `guess` entries under `open`. Read the whole friction log (`notes/friction.md` in the trial folder) before the folder is deleted: it is the work list for the next change to the guides.

If a trial fails, fix what stopped it and run that trial again from a fresh folder. If the fix touched the guides, the other trials are needed again as well.

## A person at the review page

The stand-in keeps a copy of what it was handed. A person can sort the same inventory:

```
node tests/trial/person.mjs start <trial folder>
node tests/trial/person.mjs finish <trial folder> --note "<what was good, what got in the way>"
```

Use the folder of `public-keep`: it is the project nobody here wrote, so its inventory holds no planted cases. `finish` writes `records/person.json` with the numbers and the note.
