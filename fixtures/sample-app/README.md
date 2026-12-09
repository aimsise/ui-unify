# Tidewater Supply sample app (UI inconsistency fixture)

A small, dependency-free "order back-office" web app used as a test target for a tool that inventories inconsistent UI. The inconsistency is deliberate: buttons, inputs, colors, type sizes, cards, panels, badges, tables, alerts and dialogs are implemented several different ways on purpose. `PLANTED.md` is the answer key with exact counts.

## Run

Requires Node 18 or newer. No install step.

```
SAMPLE_APP_PASSWORD=choose-a-password node server.mjs
```

Environment variables:

- `SAMPLE_APP_PASSWORD` (required): the server refuses to start without it.
- `SAMPLE_APP_USER` (default `demo`).
- `PORT` (default `4310`). The server binds `127.0.0.1` only and prints its URL when ready.

## Pages

| URL | What it is |
|---|---|
| `/login` | Sign-in form (sets an HttpOnly session cookie) |
| `/logout` | Clears the session |
| `/` | Dashboard: stat cards, recent orders table, activity panel |
| `/orders` | Order list: filters, table, pagination, delete confirmation dialog |
| `/orders/1042` | Order detail form: tabs, validation error, disabled controls, note dialog |
| `/customers` | Customer cards, side panel, empty state |
| `/settings` | Settings forms, toggles, alert banners |
| `/admin` | Always answers `403 Forbidden` (linked from every nav on purpose) |

Without the session cookie every page except `/login` and `/static/*` redirects to `/login`.

## Notes

- Plain HTML, CSS and a little vanilla JS. No build step, no external network requests.
- Nothing is persisted: forms only show a toast or reload the page.
- Rendering is deterministic: fixed data, no random values, no animation.
- Layout: `pages/` (HTML), `static/` (three stylesheets and `app.js`), `server.mjs`.
