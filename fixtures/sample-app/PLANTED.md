# PLANTED.md - answer key

Everything in this fixture is deliberate. Counts below were produced by parsing the final HTML served by `server.mjs` (scripts and styles stripped), one element per match, with all dialogs closed. "Rendered" means present in the DOM and not inside a dialog; the "Dialog-only" column counts elements that only exist inside the native `<dialog>` on /orders or the hidden overlay on /orders/1042.

Conventions:
- Per-page columns: login, dashboard (/), orders, detail (/orders/1042), customers, settings, admin (/admin, the 403 page).
- The 403 page is the "cannot be captured" screen: the server answers `403` for the demo account.
- The hidden overlay root (`div.modal-backdrop[hidden]`) is itself in the DOM (display none); its children are counted as dialog-only. The native `<dialog>` element is in the DOM without the `open` attribute.
- Detail-page tab panels "Shipping" and "History" are `hidden` and contain only plain text, so no pattern in this key is affected by them.

## 1. Buttons

Button instances (patterns B1-B13, rendered, all pages): **57**. Per page: login 2, dashboard 9, orders 15, order-detail 12, customers 13, settings 5, forbidden 1. Dialog-only buttons: 4 (native dialog: one B3 and one B5; overlay: one B14 and one B15), not included in 57.
Distinct rendered patterns: **13** (B1-B13). Distinct including dialog-only patterns: **15**.
The tab buttons (B13) and pagination links (B12) are counted as buttons here; subtract them (8) if your tool treats them as other widgets.

| Pattern | /login | / | /orders | /orders/1042 | /customers | /settings | /admin | Total | Dialog-only (closed) |
|---|---|---|---|---|---|---|---|---|---|
| B1 `.btn.btn-primary` (button/a) | 0 | 1 | 1 | 2 | 1 | 1 | 0 | **6** | - |
| B2 `.button-primary` (button) | 0 | 1 | 0 | 1 | 0 | 1 | 0 | **3** | - |
| B3 `.btn.btn-secondary` (a/button) | 0 | 1 | 2 | 2 | 0 | 0 | 1 | **6** | 1 |
| B4 `.btn.btn-secondary.btn-sm` (a) | 0 | 0 | 0 | 0 | 6 | 0 | 0 | **6** | - |
| B5 `.btn.btn-danger` (button) | 0 | 0 | 0 | 1 | 0 | 1 | 0 | **2** | 1 |
| B6 `.btnNew` (a) | 0 | 0 | 1 | 0 | 1 | 0 | 0 | **2** | - |
| B7 `input.cta` (input type=submit) | 1 | 0 | 0 | 0 | 1 | 1 | 0 | **3** | - |
| B8 `div.btn-div` (div onclick) | 0 | 1 | 0 | 0 | 1 | 0 | 0 | **2** | - |
| B9 `.link-btn` (button) | 1 | 4 | 0 | 3 | 3 | 1 | 0 | **12** | - |
| B10 `.btn-export` (a) - used once | 0 | 1 | 0 | 0 | 0 | 0 | 0 | **1** | - |
| B11 `.rowDel` (button) | 0 | 0 | 6 | 0 | 0 | 0 | 0 | **6** | - |
| B12 `.pg` pagination (a + one span) | 0 | 0 | 5 | 0 | 0 | 0 | 0 | **5** | - |
| B13 `.tab` (button) | 0 | 0 | 0 | 3 | 0 | 0 | 0 | **3** | - |
| B14 `.ob-save` (button, overlay only) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **0** | 1 |
| B15 `.ob-cancel` (button, overlay only) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **0** | 1 |

Distinguishing CSS:

| Id | Selector / mechanism | Look |
|---|---|---|
| B1 | `.btn.btn-primary` in base.css | bg #2563eb, white, radius 4px, padding 8px 16px, 14px, hover #1d4ed8, 0.15s transition |
| B2 | `.button-primary` in legacy.css | bg #2968ec, white, radius 6px, padding 9px 16px, 14px, hover #1f5ad6. Near-identical to B1 (blue 4 hex steps off, radius 4 vs 6) |
| B3 | `.btn.btn-secondary` in base.css | white bg, text #334155, 1px #cbd5e1 border, radius 4px, 8px 16px, 14px |
| B4 | `.btn.btn-secondary.btn-sm` | B3 with padding 5px 10px, 12px |
| B5 | `.btn.btn-danger` in base.css | bg #dc2626, white, radius 4px, 8px 16px, hover #b91c1c |
| B6 | `.btnNew` in legacy.css (anchors) | bg #16a34a, white, bold 13px, radius 3px, padding 7px 14px, hover #15803d |
| B7 | `.cta` in legacy.css (`<input type="submit">`) | bg #0f766e, white, 15px/600, pill radius 999px, padding 10px 22px, hover #115e59. The /customers instance has inline `padding:8px 18px` |
| B8 | `.btn-div` in legacy.css (`<div onclick>`) | bg #475569, white, 13px, radius 2px, padding 6px 12px, not focusable |
| B9 | `.link-btn` in legacy.css (`<button>`) | no bg, no border, no padding, text hsl(221, 83%, 53%), underlined, 14px. Inline tweaks: login (margin-left:12px;font-size:13px), settings (margin-left:14px) |
| B10 | `.btn-export` in the dashboard page `<style>` | dashed 2px #b45309 border, text #b45309, bg #fffbeb, radius 10px, padding 8px 14px, 14px/600. **Used exactly once in the whole app (dashboard)** |
| B11 | `.rowDel` in orders.css | white bg, text and 1px border #d92d20, radius 4px, padding 4px 9px, 12px |
| B12 | `.pg` / `.pg-cur` in orders.css | 2px #e5e7eb border, radius 4px, padding 6px 10px, 13px; current page is a `span` with bg #111827 |
| B13 | `.tab` / `.tab.active` in orders.css | transparent, 3px bottom border (active #2563eb), padding 9px 16px, 14px |
| B14 | `.ob-save` in legacy.css (overlay) | bg #1d4ed8, white, radius 2px, padding 6px 14px, 13px, left-aligned in footer |
| B15 | `.ob-cancel` in legacy.css (overlay) | text-only, #666, underlined, 13px |

States: one **disabled** button: `button.btn.btn-primary[disabled]` "Send invoice" on /orders/1042 (opacity .45, 1 instance; it is also counted in B1). Hover transitions (0.15s background) exist on B1, B2, B3, B5, B7, B11 and the .slider/.tgl toggles.

## 2. Form controls

| Pattern | /login | / | /orders | /orders/1042 | /customers | /settings | /admin | Total | Dialog-only (closed) |
|---|---|---|---|---|---|---|---|---|---|
| Text input `.input` (36px, #cbd5e1, r4, 14px, focus: #2563eb border + 3px rgba ring) | 2 | 0 | 0 | 4 | 0 | 2 | 0 | **8** | - |
|   of which disabled (`input.input[disabled]`) | 0 | 0 | 0 | 1 | 0 | 0 | 0 | **1** | - |
|   of which invalid (`input.input.is-invalid`, border #dc2626 + `.field-error`) | 0 | 0 | 0 | 1 | 0 | 0 | 0 | **1** | - |
| Text input `.form-control` (32px, #c8ced6, r2, 13px, focus: 1px #f59e0b outline) | 0 | 0 | 0 | 0 | 1 | 2 | 0 | **3** | - |
| Text/date input `.field` (40px, 2px #d1d5db, r8, 15px, focus: #7c3aed border) | 0 | 0 | 2 | 0 | 0 | 0 | 0 | **2** | - |
| Select `.sel` (34px, #b8c2cc, r6, 13px, bg #f8fafc) | 0 | 0 | 1 | 1 | 0 | 0 | 0 | **2** | - |
| Select, unclassed with inline style (browser default) | 0 | 0 | 0 | 0 | 1 | 2 | 0 | **3** | - |
| Textarea `.memo` (monospace 13px, #94a3b8, radius 0, padding 10px 15px 14px) | 0 | 0 | 0 | 1 | 0 | 0 | 0 | **1** | - |
| Textarea, unclassed with inline style | 0 | 0 | 0 | 0 | 0 | 1 | 0 | **1** | - |
| Textarea `.form-control` with inline height:auto (overlay only) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **0** | 1 |
| Checkbox, native, no class (visible ones; the three invisible inputs inside `.switch` belong to the toggle below) | 0 | 0 | 0 | 1 | 3 | 1 | 0 | **5** | - |
| Radio, native | 0 | 0 | 0 | 3 | 0 | 0 | 0 | **3** | - |
| Toggle `.switch` (40x22 pill, checked #2563eb) | 0 | 0 | 0 | 0 | 0 | 3 | 0 | **3** | - |
| Toggle `.tgl` (36x18 square-ish, r3, checked #15803d) | 0 | 0 | 0 | 0 | 0 | 2 | 0 | **2** | - |

Mismatch plants: on /orders/1042 the text inputs are `.input` while the select is `.sel` and the textarea is `.memo`. On /settings the selects and textarea are unstyled defaults next to `.form-control` / `.input` fields. On /orders the filter row mixes `.field` and `.sel`. Text-input patterns: **3** (`.input`, `.form-control`, `.field`). The `.input` count includes the disabled and invalid instances.
JS-created element: the character counter `<span>` next to the memo (see section 9).

## 3. Containers (card vs panel family)

| Pattern | /login | / | /orders | /orders/1042 | /customers | /settings | /admin | Total | Dialog-only (closed) |
|---|---|---|---|---|---|---|---|---|---|
| `.card` (#e2e8f0 border, r8, padding 16, shadow A) | 0 | 5 | 1 | 1 | 0 | 0 | 1 | **8** | - |
| `.panel` (#dde3ea border, r6, padding 15, shadow B) | 0 | 1 | 1 | 3 | 1 | 0 | 0 | **6** | - |
| `.cust-card` (#eee border, r10, padding 12, shadow C; customers page style) | 0 | 0 | 0 | 0 | 6 | 0 | 0 | **6** | - |
| `.set-box` (#d5dbe3 border, r12, padding 14, shadow D; settings page style) | 0 | 0 | 0 | 0 | 0 | 3 | 0 | **3** | - |
| `.login-box` (r6, padding 24, shadow E) | 1 | 0 | 0 | 0 | 0 | 0 | 0 | **1** | - |

`.card` appears on dashboard (4 stat cards + 1 table wrapper), orders (1, inline `padding:0;overflow:hidden`), detail (1, inline `padding:10px;border-radius:12px`) and admin (1). `.panel` appears on dashboard (1), orders (1, the filter form, inline `padding:12px`), detail (3; one has inline margin-top:15px) and customers (1). Both are white bordered boxes with a title row (`.card-title` 16px/600 vs `.panel-head` 15px bold with a bottom rule).

## 4. Badges / status

| Pattern | /login | / | /orders | /orders/1042 | /customers | /settings | /admin | Total | Dialog-only (closed) |
|---|---|---|---|---|---|---|---|---|---|
| `.badge` (pill-ish r10, padding 2px 8px, 12px/600, light bg + dark text) | 0 | 0 | 6 | 0 | 0 | 0 | 0 | **6** | - |
| `.status` (dot via ::before, 13px/600, colored text, no bg) | 0 | 4 | 0 | 0 | 0 | 0 | 0 | **4** | - |
| `.pill` (r999, padding 3px 10px, 11px uppercase, solid bg + white text) | 0 | 0 | 0 | 1 | 6 | 0 | 0 | **7** | - |

Same statuses, three implementations: Pending = `.badge-wait` (#fef9c3/#854d0e) vs `.st-pending` (#b45309) vs `.pill-amber` (#d97706); Paid = `.badge-ok` (#dcfce7/#166534) vs `.st-paid` (#15803d); Cancelled = `.badge-off` (#fee2e2/#991b1b) vs `.st-cancelled` (crimson); Shipped = `.badge-ship` (#dbeafe/#1e40af) vs `.st-shipped` (#1d4ed8). On /customers the pill is used for account state (Active = `.pill-green` hsl(142, 71%, 45%), On hold = `.pill-amber`, Closed = `.pill-red` #d92d20). Instance split: .badge 6 (orders: 2 wait, 2 ok, 1 ship, 1 off); .status 4 (dashboard: 1 each of pending, paid, shipped, cancelled); .pill 7 (detail: 1 amber; customers: 3 green, 2 amber, 1 red).

## 5. Tables, alerts, dialogs, headers

| Pattern | /login | / | /orders | /orders/1042 | /customers | /settings | /admin | Total | Dialog-only (closed) |
|---|---|---|---|---|---|---|---|---|---|
| `.tbl` table (collapse, #ddd borders, grey th, zebra, 13px, padding 8) | 0 | 1 | 0 | 1 | 0 | 0 | 0 | **2** | - |
| `.data-table` table (separate, bottom rules only, uppercase 12px th, 14px, padding 12 14, row hover) | 0 | 0 | 1 | 0 | 0 | 0 | 0 | **1** | - |
| `.alert` (left 4px border, r4, padding 12px 16px, 14px; info/success/warning/error) | 0 | 0 | 0 | 0 | 0 | 4 | 0 | **4** | - |
| `.notice` (full 1px border, r0, padding 8px 10px, 13px; ok/warn/err/info) | 0 | 1 | 1 | 1 | 0 | 1 | 0 | **4** | - |
| Native `<dialog class="dlg">` (closed) | 0 | 0 | 1 | 0 | 0 | 0 | 0 | **1** | - |
| Overlay `div.modal-backdrop[hidden]` (closed, display none) | 0 | 0 | 0 | 1 | 0 | 0 | 0 | **1** | - |
| Header A `.site-header` | 0 | 1 | 1 | 0 | 0 | 0 | 0 | **2** | - |
| Header A-drift `.site-header.topbar` | 0 | 0 | 0 | 1 | 0 | 0 | 0 | **1** | - |
| Header B `.hdr` | 0 | 0 | 0 | 0 | 1 | 1 | 0 | **2** | - |

- Alerts, same severities twice: `.alert-info/-success/-warning/-error` (4, all on /settings) vs `.notice-info` (orders), `.notice-warn` (dashboard), `.notice-err` (detail), `.notice-ok` (settings), 1 each = 4.
- Dialogs: native `dialog.dlg` on /orders (r12, padding 20, shadow 0 10px 30px rgba(0,0,0,.25), width 380, title 18px, buttons right-aligned: Cancel B3 + Delete B5, opens via `showModal()` from any of the 6 `.rowDel` buttons). Hand-rolled overlay on /orders/1042 (`.modal-backdrop` > `.modal-box`, r4, padding 18, shadow 0 4px 20px rgba(0,0,0,.4), width 420, title 17px, buttons left-aligned: B14 Save note + B15 Cancel; also holds a `textarea.form-control`; opens from the "Add note" B2 button by removing `hidden`).
- Header variants: A on / and /orders (bg #1e293b, 56px, 14px links); A-drift on /orders/1042 (page-style overrides: bg #1e2a3b, 52px, 13px links with 20px gaps, 17px brand, extra "Help" link, "Home" instead of "Dashboard", "Sign out" instead of "Log out", no user name); B on /customers and /settings (white, 3px royalblue bottom border, Trebuchet stack, uppercase 12px links, "Signed in as demo"). /login and /admin have no header. Each header has links to / , /orders, /customers, /settings, /admin and log out (6 links; A-drift has 7 with Help).
- Tabs: 3 `.tab` buttons on /orders/1042 inside `.tabs` (only on that page).

## 6. Typography

Font-family stacks: (1) `-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif` (base.css body); (2) `"Trebuchet MS",Verdana,sans-serif` (`body.legacy`: login, customers, settings); (3) `ui-monospace,SFMono-Regular,Menlo,Consolas,monospace` (`.mono` order ids, `.memo`). Form controls use `font:inherit` (or `font-family:inherit`), so they follow the page stack. Unclassed select/textarea use the browser default font.

Distinct font sizes declared (px unless noted): 11 (`.pill`; also SVG initials), 12 (`.muted`, `.stat-label`, `.btn-sm`, `.badge`, table headers, `.field-error`, hdr nav, JS counter), 13 (`.lbl`, `.form-control`, `.sel`, `.memo`, `.btnNew`, `.btn-div`, `.tbl`, `.notice`, `.status`, `.pg`, JS deltas, toast), 14 (base body, `.btn`, `.input`, `.data-table`, `.alert`), 15 (`.field`, `.cta`, `.panel-head`, `.cust-card h3`, `.summary dd`), 16 (`h3`, `.card-title`), 17 (`.hdr-logo`, `.modal-box h3`, customers lead paragraph, detail brand), 18 (brand, `body.legacy h2`, `.dlg h3`, `.set-box` h2 via legacy, empty-state h2 inline), 20 (`h2`, `.login-box h1`), 22 (detail h1, inline), 24 (`.page-head h1` in orders.css), 26 (`body.legacy h1`), 28 (`h1` base), 32 (`.stat-value`, 403 h1 inline), plus `1.7em` (about 23.8px, settings h1). That is 14 pixel sizes plus one em size.
Same heading level, different sizes (h1): dashboard 28px, orders 24px, detail 22px (inline), customers 26px, settings 1.7em, login 20px, admin 32px (inline). h3 card/panel titles: 16px (`.card-title`), 15px (`.panel-head`, `.cust-card h3`), 18px (`.dlg h3`), 17px (`.modal-box h3`).

## 7. Radius, spacing, shadows

Radii: 0 (`.memo`, `.notice`), 2px (`.form-control`, `.btn-div`, `.ob-save`, `.tgl::after`), 3px (`.btnNew`, `.tgl`), 4px (`.btn`, `.input`, `.alert`, `.rowDel`, `.pg`, `.modal-box`), 6px (`.button-primary`, `.panel`, `.sel`, `.login-box`, toast), 8px (`.card`, `.field`), 10px (`.badge`, `.cust-card`, `.btn-export`), 12px (`.dlg`, `.set-box`, `.empty-state`, detail card inline), pill 999px (`.cta`, `.pill`, `.slider`), 50% (avatars, dots, slider knob).

Container paddings: card 16px, panel 15px, cust-card 12px, set-box 14px, detail sidebar card 10px (inline), filter panel 12px (inline), orders table card 0 (inline), dialog 20px, overlay 18px, login 24px, danger-zone 16px, empty-state 28px. Button vertical paddings: 5, 6, 7, 8, 9, 10px; input paddings 0 10px, 4px 8px, 0 12px, 10px 15px 14px.

Distinct box-shadows: A `0 1px 2px rgba(0,0,0,.06)` (.card); B `0 2px 6px rgba(15,23,42,.10)` (.panel); C `0 4px 12px rgba(0,0,0,.08)` (.cust-card); D `0 1px 3px rgba(0,0,0,.2)` (.set-box); E `0 6px 18px rgba(0,0,0,.12)` (.login-box); F `0 2px 4px rgba(0,0,0,.15)` (header A); G `0 10px 30px rgba(0,0,0,.25)` (native dialog); H `0 4px 20px rgba(0,0,0,.4)` (overlay box); I `0 0 0 3px rgba(37,99,235,.25)` (.input focus ring, only while focused); J `0 4px 12px rgba(0,0,0,.3)` (toast, JS-created, only after an action); K `inset 3px 0 0 #f59e0b` (late order rows, set from JS). Similar-container shadows: A, B, C, D are the four card-like variants.

## 8. Colors (all distinct values, notation, near-duplicate groups)

Mixed notations: hex (3 and 6 digit), `rgb()`, `rgba()`, `hsl()`, and named colors (`royalblue`, `green`, `orange`, `crimson`).

| Group | Values (notation) | Where |
|---|---|---|
| Brand blue | #2563eb (hex), rgb(37, 99, 235) (same value, rgb), hsl(221, 83%, 53%) (about the same value, hsl), #2968ec (hex, 4 steps off), #1d4ed8 (hex), #1f5ad6 (hex), royalblue (named, = #4169e1), rgba(37,99,235,.25) | #2563eb: B1 bg, tab underline, input focus border, checked switch; rgb(): base `a` links; hsl(): B9; #2968ec: B2; #1d4ed8: B1 hover, B14, `.st-shipped`; royalblue: header B border and active link |
| Strong border gray | #cbd5e1, #c8ced6, #d1d5db, #b8c2cc, #d5dbe3, #b6bfcb | .input and B3 border / .form-control / .field / .sel / .set-box / empty-state dashes |
| Light border gray | #e2e8f0, #dde3ea, #e5e7eb, #ddd, #eee | .card / .panel / .data-table, .tabs, .pg / .tbl / cust-card, list separators |
| Text black | #0f172a, #111827, #1a1a1a, #333 (also #334155, #374151, #444, #666 as secondary text) | base body / orders.css / body.legacy / .form-control |
| Muted gray text | #64748b, #6b7280, #666, #94a3b8 | .muted / table headers and tabs / legacy muted / disabled and counter |
| Green | #16a34a, #16a34b (JS positive delta), #15803d, #22c55e, hsl(142, 71%, 45%), green (named), #1b5e20, #166534, #14532d, #dcfce7, #f0fdf4, #e6f4ea | B6 / dashboard JS / .st-paid and .tgl / alert border / .pill-green / .notice-ok border / text and bg tints |
| Red | #dc2626, #dc2828 (JS negative delta), #d92d20, #b91c1c, crimson (named), #ef4444, #991b1b, #7f1d1d, #8a1c14, #fee2e2, #fef2f2, #fdecea | B5 / dashboard JS / B11, .pill-red, .notice-err / .field-error, danger-zone / .st-cancelled / alert border / text and bg tints |
| Amber / orange | #f59e0b, #d97706, #b45309, orange (named), #78350f, #8a4b00, #854d0e, #fffbeb, #fef3c7, #fef9c3, #fff4e5, #fff7ed | focus outline and late-row bar / .pill-amber / B10 and .st-pending / .notice-warn border / tints (#fff7ed set from JS) |
| Header navy | #1e293b (header A), #1e2a3b (A-drift, 1-2 steps off) | .site-header / detail page style |
| Page background | #f1f5f9, #f4f4f4, #fafafa, #fcfcfc, #f8fafc, #f9fafb | base body and th / body.legacy / 403 page and zebra rows / empty-state / .sel / row hover |
| Other accents (no near-duplicate group) | #475569, #334155 (also used in JS toast), #38bdf8, #93c5fd, #7c3aed, #0f766e, #115e59 | B8 and avatar svg / labels and toast / header accents / .field focus / B7 |
| Blue tints | #3b82f6, #eff6ff, #1e3a8a, #dbeafe, #1e40af, #e8f1fb, #1d4e89, #9ec1e6 | alert-info, badge-ship, notice-info |
| Neutrals | #fff, #ccc, currentColor (status dot), rgba(0,0,0,.45), rgba(15,23,42,.5) | white surfaces, .tgl off, overlay and dialog backdrops |
| Runtime only | hsl(210|150|30|280|190|350, 55%, 45%) | 6 customer avatars, built in JS |

Exact duplicates in different notation: #2563eb == rgb(37, 99, 235); hsl(221, 83%, 53%) rounds to the same color. The shadow colors (rgba black at .06 to .4) are listed in section 7.

## 9. Elements styled from JS at runtime

These have no static CSS rule for the listed properties; a static search cannot count them.

| Where | Mechanism | Count (rendered at load) |
|---|---|---|
| / stat deltas (`[data-delta]`) | `el.style.color` (#16a34b for >= 0, #dc2828 for < 0), `fontSize 13px` | 4 (2 green, 2 red) |
| /orders overdue rows (`tr[data-late]`) | `style.backgroundColor #fff7ed`, `style.boxShadow inset 3px 0 0 #f59e0b` | 2 (orders 1042 and 1037) |
| /customers avatars (`.avatar`) | `style.cssText` sets size 40px, r50%, flex centering, 14px bold white text, `hsl(h,55%,45%)` bg (6 different hues) | 6 |
| /orders/1042 memo counter | a `<span>` created by JS, `style.cssText` 12px, #94a3b8, float right | 1 (appears once in the whole app; no class) |
| Toast (/, /orders, /orders/1042, /customers, /settings, /login) | `div[role=status]` created by `showToast()` in app.js with `style.cssText` (bg #334155, white, r6, 13px, shadow J) | 0 at load; 1 after a click on a delete confirm, Mark all read, Save, Print label, Invite customer, Forgot password, etc. |

## 10. One-offs (exactly one instance in the whole app)

- B10 `.btn-export` on the dashboard (button pattern used once).
- `.empty-state` on /customers (dashed 2px #b6bfcb, r12, padding 28, centered, with inline SVG).
- `.danger-zone` on /settings (dashed 2px #b91c1c, r0, padding 16, white).
- The JS memo counter on /orders/1042.
- `.tgl` is not a one-off (2). `.login-box` (1) and the A-drift header (1) are single-use containers too.
- Dialog-only: B14 and B15 (1 each).

## 11. Inline `style=""` attributes (all, rendered or not)

- login: `button.link-btn [margin-left:12px;font-size:13px]`
- orders: `form.panel.filters [padding:12px]`
- orders: `div.card [padding:0;overflow:hidden]`
- order-detail: `h1. [font-size:22px;margin-bottom:6px]`
- order-detail: `span.pill.pill-amber [vertical-align:middle;margin-left:8px]`
- order-detail: `div.actions [display:flex;gap:8px;align-items:center]`
- order-detail: `div.card [padding:10px;border-radius:12px]`
- order-detail: `dl.summary [margin:0]`
- order-detail: `p. [margin:10px 0 0]`
- order-detail: `div.panel [margin-top:15px]`
- order-detail: `textarea.form-control [height:auto]`
- customers: `p. [font-size:17px;color:#444;margin-bottom:14px]`
- customers: `input.cta [padding:8px 18px]`
- customers: `h2. [font-size:18px;margin:8px 0 4px]`
- customers: `p. [font-size:13px;margin-bottom:6px]`
- customers: `select. [width:100%;margin-bottom:12px]`
- settings: `div.container [max-width:760px]`
- settings: `select. [width:200px;padding:3px]`
- settings: `textarea. [width:100%;height:70px]`
- settings: `div.form-row [margin-top:12px]`
- settings: `select. [width:200px;padding:3px]`
- settings: `button.link-btn [margin-left:14px]`
- forbidden: `h1. [font-size:32px]`

Total inline style attributes: 23 (one of them, `textarea.form-control` on the detail page, sits inside the closed overlay).

## 12. Stylesheets and mechanisms

| Source | Loaded by | Content |
|---|---|---|
| `static/base.css` | all pages | reset, base typography, header A, `.card`, `.btn*`, `.input`, `.alert*`, `.badge*`, `.switch` |
| `static/legacy.css` | all except /admin | `body.legacy`, header B, `.panel`, B2/B6/B7/B8/B9, `.form-control`, `.tbl`, `.notice*`, `.status`, `.pill`, `.tgl`, overlay modal, login box |
| `static/orders.css` | /orders, /orders/1042 | `.data-table`, `.field`, `.sel`, `.memo`, pager, `.rowDel`, tabs, native dialog |
| page `<style>` blocks | dashboard, detail, customers, settings, admin | `.btn-export`, `.topbar` overrides, `.cust-card`, `.empty-state`, `.set-box`, `.danger-zone`, h1 override on settings, etc. |
| inline `style` | see section 11 | one-off overrides |
| JS | see section 9 | runtime styling |
