# ui-unify

An agent skill that takes stock of an existing web app's inconsistent UI and builds one shared design system out of it.

Apps grow. After a few years there are six kinds of primary button, ninety colors and two things called "card". ui-unify lets an AI coding agent find all of it, shows you every part as a real screenshot, and lets **you** decide what stays. The agent then builds the shared parts in your project's own technology and replaces the old ones screen by screen.

It is written in the open [Agent Skills](https://agentskills.io) format and does not depend on any particular agent, programming language or framework. No component workshop tool is needed.

> **Status: beta.** Two things are still open before that label comes off: the sorting page has changed since a person last sorted a whole inventory on it, and no app that someone uses every day has gone through all eight stages; the projects from outside this repository were a static admin template and a public app showing sample data. Expect rough edges, and please [open an issue](../../issues) when you hit one. What has been checked:
>
> - **The scripts and both pages**: the browser runs described under [Development](#development) pass on Linux, macOS and Windows on every pull request. They cover a server-rendered sample app, a single-page one, a generated app with 320 distinct looks, and two public projects (an admin template of 103 pages and a single-page admin demo of 46 routes, some 1,000 and 390 entries; these two run on Linux).
> - **The text**: three trials, on the text as it is now. In each, an agent that had never seen the skill followed all eight stages from the guides alone while a script played the user on the real pages, and the result was judged from what was left on disk. They cover both sample apps, both directions ("keep the current feel" and "start fresh"), both page languages, a user who takes the suggestions, one who sorts every card by hand, and one with wishes of their own (a color changed to a value the app did not have, a comment on one screen about something every screen uses). `tests/trial/records/` has the outcome of each, including what the agent could only get past by guessing.
> - **A project that is not ours**: one of those trials ran on a public admin site built on a CSS framework. The template's own style sheet, some 11,000 lines, was edited where it is: about 1,200 literal values became references to tokens, and the pages came through unbroken. On the screens, 30 colors became 27 and 13 font sizes became 8; the share of uses that sit on a token rose from 73% to 86% for colors and from 63% to nearly all for font sizes. The framework's rules for parts the app never shows were left as they are, and the trial's record lists what the agent had to guess.
> - **An app that runs on a server**: a public data browser written in Python, with server-side templates and a style sheet of its own, went through all eight stages once, started by its owner in a container and showing a sample database. It is not one of the recorded trials. On the 25 screens that were scanned, 28 colors became 25 and 22 spacing values became 11, and the share of color uses that sit on a token rose from 89% to 99%. Nothing stopped the agent. What it turned up is fixed in the scripts since, and the guides do not describe the new output yet: installing the screenshot tool removed an older browser from the machine's shared cache (it no longer tidies that cache); lengths written in `em` were neither rewritten nor reported, so the agent first told the user less was left than there was (`design.mjs apply` now lists them, and `compare --changes` lists what the map moves away and nothing moved); and `tokens-to-css.mjs` wrote nothing when `--out` and `--contrast` were given together.
> - **A person at the page**: one person sorted the inventory of that admin site on the review page from start to finish, all 158 entries, in about half an hour. The record in `tests/trial/records/person.json` has the numbers and the two things that got in the way; both are fixed since ("Save now" says what was saved and where, and each overall direction says what it leads to), and nobody has sorted on the changed page yet.

## How it goes

| # | Stage | The agent | You |
|---|---|---|---|
| 1 | Discover | Reads the project, lists every screen | Say how to start the app and log in, if it cannot tell |
| 2 | Inventory | Scans the running app, photographs every distinct part, counts every color, size and spacing | Wait |
| 3 | Triage | Checks your choices for contradictions | Sort everything in a web page |
| 4 | Proposals | Three options for each thing you want new, as many rounds as you like | Pick, comment, paste pictures |
| 5 | Design | Proposes tokens and part specifications | Approve |
| 6 | Build | Shared parts and a catalog page, in your project's technology | Approve the look |
| 7 | Replace | Swaps old for shared, with before and after pictures | Approve each screen |
| 8 | Guard | Adds a check for hard-coded values and a rule for AI agents | Confirm |

Nothing in your app's code changes before you approve the design at the end of stage 5.

### Sorting page

Every part and value, as it really looks, with five choices: adopt, adjust, redesign, merge or retire, exception. Suggestions are shown but never preselected. You can paste reference pictures, with a note on each. Colors that can hardly be told apart are marked as twins of the most used one and merge in one click, a merge target is picked from pictures, and the end of the page lists what is still open and what to do next.

![The sorting page: buttons found in the sample app, each with a picture and five choices](docs/images/review.png)

### Proposals page

The current design beside live, clickable proposals. Earlier rounds are kept, so you can always go back.

![The proposals page: the current button beside three proposals](docs/images/proposals.png)

## What it works on

Any web app that renders in a browser: component frameworks, server-rendered templates, or plain HTML and CSS with no build step. Single-page apps are covered: screens drawn in the browser, data that arrives after the page has loaded, routes kept after `#`, a session kept in the tab. Native apps are not covered.

What the scan cannot see by itself is written down where it matters (patterns made of text alone, values used only on hover or focus, screens that need real data), and the sorting page names every screen that was missed or left out, with the reason.

## Requirements

- An AI coding agent that can read and write files, run commands and see images, running on your machine.
- Node.js 20 or later (for the bundled scripts; your project does not need to use Node.js). Checked on Linux, macOS and Windows.
- For screenshots: a browser automation library and a browser, installed into the working folder on first use, after the agent asks you. Nothing is added to your app's dependencies. On Linux the browser may need system libraries; the install step checks that the browser starts and says what to do if it does not.

Where one of these is missing there is a slower route; see [`references/fallbacks.md`](skills/ui-unify/references/fallbacks.md).

## Install

The skill is the folder [`skills/ui-unify/`](skills/ui-unify/). It is self-contained.

- Copy that folder to wherever your agent looks for skills, or use an installer for the Agent Skills format and point it at this repository.
- If your agent does not support skills, tell it: "Read `ui-unify/SKILL.md` and follow it."

## Use

Ask your agent for it by name, or just describe the job:

> The UI of this app is all over the place. Take stock of it and unify it.

To pick up later, in a new session or with a different agent:

> Continue the ui-unify work.

Everything the agent needs to resume is in the working folder.

## What it writes

**Working files** go to `.local/ui-unify/` in your project. The folder ignores itself, so nothing shows up in version control and your ignore rules stay untouched. It is local to your machine: agents running elsewhere cannot see it, and a full clean of untracked files removes it.

**Results**, in your project and under version control, after you approve:

- `DESIGN.md`: the rules and the reason behind each decision
- `design.tokens.json` in the Design Tokens Format (2025.10), and the CSS custom properties generated from it (or your project's existing token mechanism, extended)
- the shared parts, in your project's technology
- a catalog page showing every shared part in every state
- a short rule in your agent instruction file (`AGENTS.md` unless you already have one)

## Safety

- Capturing uses your development environment and dummy data. The agent does not submit forms or delete anything while it looks around.
- Passwords are read from environment variables you name. They are not written to files or sent in chat.
- The review pages are served by a small local server that listens on `127.0.0.1` only, requires a random token that changes on every start, checks where requests come from, and writes only inside the working folder. It uses no third-party packages. The pages also work with no server at all, by export and import.
- Pictures you paste are read by whatever AI service your agent uses. Leave out anything confidential.

## Repository layout

```
skills/ui-unify/     the skill
  SKILL.md           the method and the rules
  references/        one guide per stage, the file formats, the fallbacks
  scripts/           Node.js scripts, standard library only
  assets/            the two page templates, their scripts and styles, page text (English, Japanese)
fixtures/sample-app/ a small, deliberately inconsistent, server-rendered app for testing
fixtures/spa-app/    its single-page counterpart
tests/               unit tests and the browser runs against the fixtures
```

## Development

```
npm test               unit tests, no browser needed
npm run test:e2e       the whole flow against the server-rendered fixture, in a real browser
npm run test:spa       the scan against the single-page fixture
npm run test:scale     a generated app with 320 looks: time limits for the scan and the pages
npm run test:browser   the three browser runs in a row
npm run test:real      the scan, the pictures and the sorting page on two public projects, fetched at a pinned commit
npm run trial:records  whether the trial records still match the skill
npm run demo           inventory the fixture and leave the review page running to try by hand
```

The end-to-end run copies the fixture to a temporary folder, scans and photographs it, drives both pages (choosing, pasting pictures, saving, reloading, editing from two sides, export and import), checks that both pages can be used with the keyboard, name every control, keep their text readable in the light and the dark scheme and fit a window as narrow as a phone, takes the inventory a second time, and checks that the project folder is left clean. Each run installs the browser automation library into its temporary folder; on Linux, `UIU_E2E_WITH_DEPS=1` also installs the system libraries the browser needs.

No automatic test can read the guides the way an agent does. That is what the trials are for: a fresh agent session, given only the skill and a project, works through all eight stages while a script plays the user on the real pages, and the result is judged from what is left on disk. A change to `SKILL.md` or the guides needs all three trials again, and every pull request checks that the records in `tests/trial/records/` match the text. `tests/trial/README.md` has the procedure.

The repository must stay free of the names of AI products, vendors and models, and of personal paths. The unit tests check both. The list of names is deliberately not kept in this repository: set `UIU_BANNED_NAMES` to a comma-separated list, or write one name per line to `.local/banned-names.txt`. Without a list that check is skipped, and the test output says so. See `AGENTS.md` for the rules for contributors.

## License

Apache License 2.0. See [LICENSE](LICENSE).
