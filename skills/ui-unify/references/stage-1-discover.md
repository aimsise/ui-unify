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

- **How the UI is built.** Language, framework if any, how styles are written (plain CSS, a preprocessor, utility classes, styles in code), build tooling or none.
- **What "a part" is here.** In a component framework it is a component. In a template-based app it is a partial, a macro or a block of markup that gets copied. In plain HTML it is a class plus the markup that goes with it. All of these count; the inventory treats them the same.
- **What already exists.** Design notes (`DESIGN.md` or similar), instruction files for AI agents, token or variable files, shared parts, lint rules about styles. Note each one. They are kept and extended later, not replaced.
- **Every screen.** Routes, page templates, navigation menus, sitemap. Include states that need an action to appear: dialogs, drawers, open menus, tabs, validation errors, empty states.
- **How to run it.** Start command, port, environment files, seed or dummy data.

Write what you find to `discovery.md` in the workspace, in short notes. Later stages and other agents read it instead of repeating the search.

## 3. Ask the user (only what is missing)

Typical questions, in one message:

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

- The selectors above are examples. Read the login form's markup and use its real ones (the submit control may be an `input`, not a `button`).
- Give every screen a short `id` (lowercase, hyphens) and a `name` in the user's language.
- List every screen you know of, including ones you expect to fail (no permission for the test account). They are reported to the user as "not captured", with the reason, which is better than leaving them out.
- A state that needs an action is its own screen entry with `steps`. Set `scope` to the selector of what appeared (the dialog, the menu), so the elements behind it are not counted twice.
- Screens whose addresses differ only after a `#` (a single-page app with hash routes) are separate entries like any others; each one is loaded afresh. If such a screen fills in after loading, give it a `waitFor` selector that appears only when the content is there, or the scan photographs the placeholder.
- Mark the login page and other public pages `signedOut: true`; a signed-in browser is usually redirected away from them.
- Steps may open things. They must not submit, save or delete. If a screen or state can only be reached by changing data (the error shown after a failed sign-in), leave it out of `config.json`, write it into `discovery.md` under a heading "Not captured" with the reason, and name it to the user when you hand over the review page. Such a screen does not appear in the page's own count of captured screens.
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

It ends with "Capture tool ready" and says whether a browser was downloaded just now or was already in the machine's shared cache. Tell the user which it was.

The library is installed in the release line the scripts were checked against. Two ways to avoid the download: if the project already has Playwright installed, `capture.mjs` finds and uses it (in whatever version the project has; say so if pictures come out oddly); or set `capture.channel` to an installed browser (`"chrome"` or `"msedge"`) before installing.

If they decline, or Node.js is not available, see `fallbacks.md`.

## 6. List the kinds of parts you expect

From the code, write down the kinds you expect to find (buttons, text inputs, selects, cards, panels, tables, badges, dialogs, alerts, navigation, headings and so on, plus anything specific to this app). The scan in stage 2 groups by look; this list is how you notice a kind the scan missed.

## Other languages

Page text comes from `assets/locales/<code>.json` in the skill. For a language that is not bundled, translate `en.json` and save it as `.local/ui-unify/locales/<code>.json`; it is picked up automatically. Keep the keys and the `{placeholders}` as they are. For a right-to-left language set `"$dir": "rtl"`.

## Done when

- `config.json` lists every screen you know of, and the app starts.
- The user agreed to the capture tool (or you chose a fallback).
- `status.mjs --set-stage 2 --next "Trial scan on two or three screens."`
