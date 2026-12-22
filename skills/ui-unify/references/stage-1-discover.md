# Stage 1: Discover

Goal: know the project well enough to visit every screen and to recognize every kind of part, and have `config.json` ready for capture. Nothing in the app changes in this stage.

## 1. Create the workspace

```
node <skill>/scripts/init.mjs --language <code>
```

`--language` is the language of the review pages: the language the user writes to you in (`en` and `ja` are bundled; see "Other languages" below). Add `--started-by auto` if you began from context and the user has not confirmed yet; `status.mjs` will then remind whoever resumes to ask.

If `.local/` is already used for something else, that is fine: only `.local/ui-unify/` is touched. If the project's ignore rules do not already cover `.local/`, nothing needs changing, because the folder ignores itself.

## 2. Read before you ask

Work these out from the repository. Ask the user only for what is not there.

- **How the UI is built.** Language, framework if any, how styles are written (plain CSS, a preprocessor, utility classes, styles in code), build tooling or none. Where the styles come from a CSS framework or a bought template, note three things, asking the user where the project does not say: whose file that style sheet is, which copy of it the pages load (the readable file or a minified one), and what the framework offers for changing its look (its own custom properties or variables). A style sheet is the project's own when it sits in the repository and the team edits it, by hand or through a source they keep and build it from; a template that was downloaded or bought once and has lived in the repository since is the project's own. It is not theirs when it is loaded from a CDN, installed by a package manager or written out by a tool they do not run. Stage 5 depends on this: the project's own style sheet is edited where it is, and one that is not theirs is never edited.
- **What "a part" is here.** In a component framework it is a component. In a template-based app it is a partial, a macro or a block of markup that gets copied. In plain HTML it is a class plus the markup that goes with it. All of these count; the inventory treats them the same.
- **What already exists.** Design notes (`DESIGN.md` or similar), instruction files for AI agents, token or variable files, shared parts, lint rules about styles. Note each one. They are kept and extended later, not replaced.
- **Every screen.** Routes, page templates, navigation menus, sitemap. Include states that need an action to appear: dialogs, drawers, open menus, tabs, validation errors, empty states.
- **How to run it.** Start command, port, environment files, seed or dummy data. Check that the port the app wants is free. If something already answers there, do not assume it is this app, and do not stop it: ask whether to capture against it or to start your own copy on another port.

Write what you find to `discovery.md` in the workspace, in short notes, in the user's language. Later stages and other agents read it instead of repeating the search.

## 3. Ask the user (only what is missing)

Typical questions, in one message, together with the question of step 5 (may the capture tool be installed), so the user answers once:

- How do I start the app locally? (skip if a start script makes it obvious)
- Is a login needed? If so, which test account should I use? Ask them to put the user name and password into environment variables and tell you the variable names. Never ask for the password itself.
- Is anything off limits (screens that send mail, charge money, call production services)?

Record the answers in `config.json` so nobody has to ask again. Record variable names, never secret values.

## 4. Fill in `config.json`

`init.mjs` has already created the file; edit it in place. See `data-formats.md` for every field. The parts that matter most:

```json
{
  "language": "en",
  "app": { "baseUrl": "http://127.0.0.1:3000", "startCommand": "...", "locale": "en-US" },
  "auth": {
    "loginUrl": "/login",
    "steps": [
      { "fill": "#email", "env": "UIU_USER" },
      { "fill": "#password", "env": "UIU_PASSWORD" },
      { "click": "button[type=submit]" }
    ]
  },
  "screens": [
    { "id": "login", "name": "Sign in", "url": "/login", "signedOut": true },
    { "id": "orders", "name": "Orders", "url": "/orders" },
    { "id": "orders-delete", "name": "Orders: delete dialog", "url": "/orders",
      "steps": [{ "click": ".row-delete" }], "scope": "#confirm-dialog" }
  ]
}
```

- The selectors above are examples. Read the login form's markup and use its real ones (the submit control may be an `input`, not a `button`). Only secrets have to come from the environment: an account name the user gave you in chat can be written as `{ "fill": "#email", "value": "demo" }`.
- Give every screen a short `id` (lowercase, hyphens) and a `name` in the user's language.
- For `steps`, `waitFor` and `scope`, prefer selectors that will outlive this work: an ID, a `data-` attribute, the type of a control. A class that names a look (`.row-delete`, `.btn-primary`) is exactly what stage 7 replaces.
- List every screen you know of, including ones you expect to fail (no permission for the test account). They are reported to the user as "not captured", with the reason, which is better than leaving them out.
- A state that needs an action is its own screen entry with `steps`. Set `scope` to the selector of what appeared (the dialog, the menu), so the elements behind it are not counted twice. For a tab, `scope` is the panel that changed. For something that goes away by itself (a toast), the steps trigger it, `waitFor` names it and `scope` is the thing itself; the steps run again each time a picture is taken, so it is there again.
- A screen that answers with an error status (a designed "403" page) is listed like any other; the scan reports it as missed, and stage 2 says how its parts still get into the inventory.
- Screens whose addresses differ only after a `#` (a single-page app with hash routes) are separate entries like any others; each one is loaded afresh.
- **In a single-page app**, where the screens are drawn in the browser:
  - Give every screen a `waitFor` selector that appears only when its content is there (a row of the table, not the table's frame). Without it the scan photographs the loading placeholder.
  - The server answers "200 OK" for every address, so the scan cannot tell a "forbidden" or "not found" drawn by the app from a real screen. After the scan, look at the picture of each screen (`screenshots/screens/`); a screen that shows such a message is not the screen you listed. Either move it from `screens` to `notCaptured`, with the reason, or, when the message page is itself worth unifying (its notice is a part of the app like any other), keep it as a screen and name it for what it shows ("Reports: no permission"). Moving it out takes its parts and colors out of the scan as well.
  - An app that keeps its routes after `#` and signs in without leaving the page: the sign-in counts as done when the route changes (`/#/login` to `/#/home`). If it does not change, name something that only a signed-in user sees in `auth.successSelector`.
  - A session kept in the tab (session storage) works: the screens are visited in the tab that signed in. A session that a reload loses (kept in memory only) does not survive opening an address: give such screens the address of the entry screen and reach them with `steps` that click the app's own links.
- Mark the login page and other public pages `signedOut: true`; a signed-in browser is usually redirected away from them.
- Steps may open things. They must not submit, save or delete. If a screen or state can only be reached by changing data (the error shown after a failed sign-in), leave it out of `screens` and list it under `notCaptured` instead, with a name in the user's language and the reason: `"notCaptured": [{ "name": "Sign in: wrong password", "url": "/login", "reason": "appears only after a failed sign-in" }]`. The review page and `status.mjs` show that list, so the user sees what nobody looked at. Name these to the user as well when you hand over the review page.
- `capture.blockNonGet: true` blocks every request other than GET after login. Capture itself never submits anything, so this is an extra guard for apps where one stray request could do real harm (payments, mail). Leave it off otherwise: apps that load their data with POST will not render with it on.
- `app.locale` is the language the app itself is shown in during capture. Keep it the same for every run.

## 5. Install the capture tool

Capture uses a browser automation library (Playwright) and a browser. Tell the user what will happen and get a yes first:

- it is installed into `.local/ui-unify/tools/`, not into the app's dependencies;
- a browser of roughly 100 MB is downloaded on first use.

Then:

```
node <skill>/scripts/capture.mjs install
```

It starts the browser once to make sure it runs, ends with "Capture tool ready" and says whether a browser was downloaded just now or was already in the machine's shared cache. Tell the user which it was.

**On Linux** the downloaded browser can lack system libraries. The command then stops and names what is missing. Installing them changes the user's system and needs administrator rights, so it is their decision: either they agree and you run `capture.mjs install --with-deps` (it asks for the password itself; if you cannot answer a password prompt, give them the command to run), or they point `capture.channel` at a browser that is already installed.

The library is installed in the release line the scripts were checked against. Two ways to avoid the download: if the project already has Playwright installed, `capture.mjs` finds and uses it (in whatever version the project has; say so if pictures come out oddly); or set `capture.channel` to an installed browser (`"chrome"` or `"msedge"`) before installing.

If they decline, or Node.js is not available, see `fallbacks.md`.

## 6. List the kinds of parts you expect

From the code, write down the kinds you expect to find (buttons, text inputs, selects, cards, panels, tables, badges, dialogs, alerts, navigation, headings and so on, plus anything specific to this app). The scan in stage 2 groups by look; this list is how you notice a kind the scan missed.

Search the code now for the things the scan cannot find by itself, and put them on the list with the file they are in: patterns made of text alone (a colored dot and a word for a status, a figure with a colored "+4%" beside it; look for small pseudo-elements and for classes that only set a text color), and things that show for a moment after an action (a toast, a banner after saving). Stage 2 adds them by hand.

## Other languages

Page text comes from `assets/locales/<code>.json` in the skill. For a language that is not bundled, translate `en.json` and save it as `.local/ui-unify/locales/<code>.json`; it is picked up automatically. Keep the keys and the `{placeholders}` as they are. For a right-to-left language set `"$dir": "rtl"`.

## Done when

- `config.json` lists every screen you know of, and the app starts.
- The user agreed to the capture tool (or you chose a fallback).
- `status.mjs --set-stage 2 --next "Trial scan on two or three screens."`
