# Harbor Desk sample app (single-page fixture)

A small, dependency-free single-page app used to check that the scan copes with screens that are drawn in the browser. `fixtures/sample-app/` is the server-rendered counterpart; this one is deliberately small and only adds what that one cannot show.

## What it exercises

| Trait | Where |
|---|---|
| Every address answers with the same document and status 200 | all screens |
| Addresses change through the History API, without a page load | the navigation, the sign-in |
| Data arrives after the page has loaded | every signed-in screen |
| A screen that is ready late | `/team` (about a second) |
| The session lives in the tab only (session storage), no cookie | sign-in |
| A signed-out visitor is sent to `/login` by the app, not by the server | every screen |
| A dialog that exists only after a click | `/projects`, "New project" |
| A tab that changes the screen without changing the address | `/projects/7`, "Activity" |
| "Forbidden" and "not found" that the server never reports | `/reports`, any unknown address |
| Two generations of button, near-identical blues | `.btn` and `.button-old` |
| An element ID made up on the spot, different on every visit | the details panel of `/projects/7` |
| Things in the page that nobody sees: a link parked above the page until it has the focus, text for screen readers only | `.skip-link`, `.only-for-readers` |

## Run

Requires Node 18 or newer. No install step.

```
SPA_APP_PASSWORD=choose-a-password node server.mjs
```

- `SPA_APP_PASSWORD` (required), `SPA_APP_USER` (default `demo`), `PORT` (default `4320`).
- `SPA_APP_DELAY`: how long each data call takes, in milliseconds (default `350`).

Nothing is persisted. The server binds `127.0.0.1` only.
