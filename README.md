# ui-unify

An agent skill that takes stock of an existing web app's inconsistent UI and builds one shared design system out of it.

Apps grow. After a few years there are six kinds of primary button, ninety colors and two things called "card". ui-unify lets an AI coding agent find all of it, shows you every part as a real screenshot, and lets **you** decide what stays. The agent then builds the shared parts in your project's own technology and replaces the old ones screen by screen.

It is written in the open [Agent Skills](https://agentskills.io) format and does not depend on any particular agent, programming language or framework. No component workshop tool is needed.

> **Status: beta.** The scripts and both pages pass an end-to-end run against the bundled sample app, on macOS with Node.js 20 and 25. An agent has followed all eight stages on the sample app from the text alone, and the guides were revised where it had to guess; the revised text has not been through a full run yet. No run on a real project has been made, other kinds of app (single-page apps, very large inventories) and the "renew" direction are untested, and so are Windows and Linux. Expect rough edges, and please [open an issue](../../issues) when you hit one.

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

Any web app that renders in a browser: component frameworks, server-rendered templates, or plain HTML and CSS with no build step. Native apps are not covered.

## Requirements

- An AI coding agent that can read and write files, run commands and see images, running on your machine.
- Node.js 20 or later (for the bundled scripts; your project does not need to use Node.js). Tested on macOS with Node.js 20 and 25; Windows and Linux are untested so far.
- For screenshots: a browser automation library and a browser, installed into the working folder on first use, after the agent asks you. Nothing is added to your app's dependencies.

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
fixtures/sample-app/ a small, deliberately inconsistent app for testing
tests/               unit tests and an end-to-end run against the fixture
```

## Development

```
npm test             unit tests, no browser needed
npm run test:e2e     the whole flow against the fixture, in a real browser
npm run demo         inventory the fixture and leave the review page running to try by hand
```

The end-to-end run copies the fixture to a temporary folder, scans and photographs it, drives both pages (choosing, pasting pictures, saving, reloading, editing from two sides, export and import), takes the inventory a second time, and checks that the project folder is left clean. Its first run installs the browser automation library into that temporary folder.

The repository must stay free of the names of AI products, vendors and models, and of personal paths. The unit tests check both. The list of names is deliberately not kept in this repository: set `UIU_BANNED_NAMES` to a comma-separated list, or write one name per line to `.local/banned-names.txt`. Without a list that check is skipped, and the test output says so. See `AGENTS.md` for the rules for contributors.

## License

Apache License 2.0. See [LICENSE](LICENSE).
