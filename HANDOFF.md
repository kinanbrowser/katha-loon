# KTHA LOON — Technical Handoff

Windows desktop app (Electron 45, Chromium 142) for an advertising/printing shop. Arabic RTL by default, full English LTR, light/dark themes.
No runtime network access: fonts (IBM Plex Sans Arabic, OFL), icons and all assets are bundled.

## 1. Layout

```
src/
  core/            Pure Node business logic (no Electron) — fully unit-tested
    db.js            sql.js (WASM SQLite) store: tx()/savepoints, atomic persist (tmp+fsync+rename), backup(), restore()
    migrations.js    Versioned schema (schema_version table); each migration runs once in a transaction
    core.js          Core context: db, clock, current user, settings cache, warnings, audit()
    ledger.js        Chart of accounts, postEntry() (balanced-only), reverseEntry(), balance(), cash-box negative guard
    numbering.js     Gap-free per-type/per-year sequences (assigned inside the posting transaction)
    docs.js          Accounting documents registry (receipt, payment, expense, bill, transfer, opening, advance) +
                     generic saveDraft / deleteDraft / post / cancel / reissue
    payroll.js       Payroll generation, line edits, advance allocation (FIFO), posting rules (registers TYPES.payroll)
    workorders.js    Work orders, quotations (+convert), line items with per-line VAT, attachments
    masters.js       Cash boxes, suppliers, employees, expense categories, users, login/profile, first-run wizard
    lists.js         UI list/detail queries (joins, journal + audit for a document)
    reports.js       10 reports, all derived from the ledger / posted documents
    dashboard.js     KPIs, 6-month chart, status counts, recent docs, global search
    integrity.js     Full integrity check (used by app, script and tests)
    print.js         Print templates (data -> HTML) for every document & report
    money.js         Integer-halala arithmetic, half-up rounding, VAT, quantity (milli units)
    words.js         Amount in words (Arabic tafqit + English)
    auth.js          Roles, permission matrix, scrypt hashing
    validate.js      Input validation helpers (all API input is validated in main through these)
  shared/dates.js  Gregorian + Hijri (Intl islamic-umalqura) for print
  i18n/ar.json en.json   ALL UI + print strings (same keys; test enforces parity & placeholders)
  main/
    main.js          App lifecycle, app:// protocol (serves renderer + i18n with strict CSP), single IPC channel,
                     auto backups, dialogs (logo/avatar/attachments), window hardening
    api.js           Entry for the IPC API (implementation split under api/: context.js, settings.js, methods/*.js)
    services/        backups.js, files.js (export/import), dialogs.js (native file pickers)
    printer.js       Hidden, JS-disabled BrowserWindow -> webContents.print() (system dialog) or printToPDF()
  preload/preload.js  contextBridge: window.adshop.call(method, plainJson) — method allow-list, JSON cloning
  renderer/         Vanilla ES modules (no framework)
    css/tokens.css   Design tokens (approved preview), light/dark with identical structure, reduced-motion
    css/app.css      One system each: buttons, inputs, tables, cards, chips, modal/drawer, toasts, menus, skeletons
    js/app.js        Boot, theme, auth gate, shell (collapsible sidebar, topbar), hash router, command palette,
                     shortcuts (Ctrl+K/N/P/S/B/L, Esc, F1), lock screen + auto-lock
    js/lib/          dom (safe html`` templating), ui components, api, i18n, fmt (money/dates), icons (sprite), words (ESM copy)
    js/pages/        auth, dashboard, docs (generic accounting doc list/editor), workorders/workorder, items,
                     quotations/quotation, cashboxes, suppliers/supplier, employees/employee, payrolls/payroll,
                     reports/report, settings (company, appearance, numbering, categories, printing, backup,
                     users & permissions, audit log, integrity), profile
scripts/  seed.js, integrity.js, e2e.js (Playwright/_electron), smoke.js, build-win.js, after-pack.js, sync-words.js
test/     node:test unit tests
build/    icon.svg/.png/.ico, installer.nsi (NSIS 3, MUI2, AR+EN)
```

## 2. Security model

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`, devtools off when packaged.
- Renderer served from a privileged `app://adshop/` scheme with CSP
  `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; …`
  (inline *style attributes* only; no inline scripts, no eval, no remote origins).
- Navigation, `window.open`, and all permission requests are denied.
- One IPC channel `api` (invoke). Main verifies the sender frame is `app://adshop/`, the method is in the allow-list,
  the argument is a plain object < 2 MB; then: logged-in & not locked (except public auth methods) → permission check →
  core validation (types, ranges, enums, ids exist) → single DB transaction. Errors are returned as `{code, params}`.
- Print windows: separate hidden BrowserWindow, `javascript: false`, sandboxed, own CSP, temp HTML deleted after use.
- Passwords: scrypt (N=16384, r=8, p=1, 16-byte salt, 64-byte key), timing-safe compare. Failed logins are audited.

## 3. Database schema (SQLite, migrations v1–v2)

| Table | Purpose |
|---|---|
| `schema_version` | applied migrations |
| `settings` | key → JSON (company, theme, lang, vat_rate (basis points), prefixes, number_pad, allow_negative_box, default_box_id, print, quotation defaults, auto_lock_minutes, setup_done) |
| `users` | username, name, role (admin/accountant/staff), perms (JSON override), pass_hash, avatar, active, last_login |
| `audit_log` | ts, user_id, action, entity, entity_id, details (JSON) |
| `accounts` | chart of accounts: code, name_ar/en, type (asset/liability/equity/income/expense), kind (cash, bank, supplier, employee_adv, expense, vat_in, vat_out, salaries_payable, salaries_expense, capital, income), ref_id |
| `journal_entries` | date, doc_type, doc_id, memo, is_reversal, reverses_id — **no DELETE (trigger)** |
| `journal_lines` | entry_id, account_id, debit, credit (integer halalas, exactly one side > 0) — **no UPDATE/DELETE (triggers)** |
| `sequences` | (doc_type, year) → last number |
| `cash_boxes` | name, kind (cash/bank), account_id, bank_name, iban, is_default, active |
| `suppliers` | code SUP-0001, name, vat_no, cr_no, contact…, account_id (payable) |
| `employees` | code EMP-0001, job, basic, allowances, iban…, adv_account_id (advances receivable) |
| `expense_categories` | name_ar/en, account_id |
| `receipts`, `payments`, `expenses`, `supplier_bills`, `transfers`, `openings`, `advances`, `payrolls` | accounting documents; common columns `number, date, status (draft/posted/cancelled), memo, entry_id, reversal_entry_id, created/posted/cancelled by/at, cancel_reason` |
| `payroll_lines`, `payroll_advance_alloc` | per-employee payroll line; allocation of advance installments to specific advances |
| `work_orders`, `work_order_items`, `work_order_log` | operational docs (numbered at creation, status pipeline new→design→printing→installation→delivered / cancelled) |
| `quotations`, `quotation_items` | quotations (draft/sent/accepted/rejected/expired/converted/cancelled) |
| `attachments` | entity, entity_id, filename, mime, size, data BLOB (≤ 10 MB) |

Unique partial index `ux_payroll_period ON payrolls(period) WHERE status IN ('draft','posted')` enforces one payroll per month at the DB level.

### Chart of accounts (codes)
`11.xxx` cash boxes · `12.xxx` bank accounts · `13.xxx` employee advances (one per employee) · `14.000` VAT input ·
`21.xxx` suppliers (one per supplier) · `22.000` salaries payable · `23.000` VAT output · `31.000` owner capital & opening balances ·
`41.000` receipts income · `51.000` salaries expense · `52.xxx` expense categories.

### Accounting invariants (enforced in code, checked by `integrity.js`)
1. Every posted document has exactly one non-reversal entry; a cancelled one has exactly one more reversal entry; drafts have none.
2. Every entry is balanced (also re-verified from the DB after insert); trial balance difference = 0.
3. Box, supplier, employee-advance, salaries-payable balances = sum of their ledger lines = independent recomputation from documents.
4. Numbers are gap-free per type and year (sequence consumed only inside the posting transaction; a failed post rolls it back).
5. Cash boxes never negative unless `allow_negative_box` (then a warning is returned).
6. Work-order receipts ≤ order total; salary payments ≤ payroll line net; advance deductions/repayments ≤ remaining.

## 4. IPC API (method → permission)

`app.info, app.firstRun, app.login, app.logout, app.unlock` (public) · `app.lock, app.prefs, app.profile, app.pickAvatar` (any user) ·
`dash.get` (dashboard.view) · `search.query` (results filtered by view rights) ·
`boxes.list|save|setActive` · `suppliers.list|get|save|setActive` · `employees.list|get|save|setActive` · `categories.list|save|setActive` ·
`docs.list|get|peek|save|saveAndPost|post|delete|cancel|reissue` (permission of the document's module: receipts, payments, expenses, suppliers (bills), cashboxes (transfers/openings), advances, payroll) ·
`payroll.generate|updateLine|unpaid` · `advances.open` ·
`wo.list|get|save|setStatus` · `qt.list|get|save|setStatus|convert` · `att.list|add|remove|open` ·
`reports.run` (reports.view) · `print.run` (module.print) ·
`settings.get|save|pickLogo` · `backup.list|now|restore|openFolder` (settings) · `integrity.run` (reports.view) ·
`users.list|save|setActive` · `audit.list` (users).

Permissions matrix: modules `dashboard, work_orders, quotations, receipts, payments, expenses, cashboxes, suppliers, employees, advances, payroll, reports, settings, users` × actions `view, create, post, cancel, print`.

## 5. Printing

`core/print.js` renders HTML; `main/printer.js` loads it into a hidden window and calls `print()` (system dialog) or `printToPDF({preferCSSPageSize})`.
- CSS `@page` size A4/A5 (vouchers default A5; payroll sheet A4 landscape) with configurable margins.
- **CSS page-margin boxes** (`@top-right/@top-left/@bottom-*`) carry the running header (company · document) and footer
  (`صفحة X من Y` / `Page X of Y` via `counter(page)`/`counter(pages)`, printed-at/by, footer text) on every page — works for both Print and PDF.
- `thead {display: table-header-group}` repeats headers; `tr {break-inside: avoid}`; journal entries are grouped per `<tbody>` so an entry never splits.
- Totals / closing balance / amount in words / signature lines are placed **after** the table (never `tfoot`) → last page only.
- Fonts loaded from bundled woff2 via `file://`; numbers use tabular figures and are isolated LTR inside RTL.

## 6. Tests & tools

```bash
npm test                         # 60 unit tests (node --test test/*.test.js)
node scripts/seed.js [dir]       # realistic sample DB (default .tmp/seed/adshop.db)
node scripts/integrity.js [db]   # integrity report (exit 1 on failure)
TZ=Asia/Riyadh xvfb-run -a -s "-screen 0 1600x1000x24" node scripts/e2e.js [outDir]
                                 # real Electron run: screenshots AR/EN light/dark, UI posting flow, PDFs + page checks
npm start                        # run the app (ADSHOP_USER_DATA=<dir> to use another data folder)
node scripts/build-win.js        # Windows x64: dist/win-unpacked, portable zip, NSIS installer (uses PATH makensis or electron-builder's cached NSIS)
```
Sample logins in the seeded DB: `sami.admin / Admin@123` (admin), `nora.acc / Acc@1234` (accountant), `fahad.staff / Staff@123` (staff).

Unit tests cover: ledger balance for every document type, unbalanced-entry rejection & append-only ledger triggers, cancel/reversal &
immutability & reissue & audit, gap-free numbering (drafts, failed posts, years, custom prefixes), cash-box negative rule (+warning mode),
VAT per-line rounding & inclusive split, payroll with advances (installment schedule, partial last installment, manual edits),
double-payroll prevention, salary over-payment, work-order over-payment & quotation conversion, employee repayments,
reports reconciliation (statement, balances, expenses, journal, trial balance), Arabic/English amount in words,
migrations (fresh, re-open, upgrade from v1), atomic persistence, backup rotation/restore/invalid backup, auth/roles/overrides/profile,
i18n key/placeholder parity, renderer words module sync.

## 7. Windows packaging

`scripts/build-win.js`: electron-builder (`dir` + `zip`, x64) → `scripts/after-pack.js` embeds the icon and version resource into
`KTHA LOON.exe` with **resedit** (pure JS, no wine/rcedit) → **makensis** (system PATH or electron-builder cache) compiles `build/installer.nsi`
(per-user install to `%LOCALAPPDATA%\Programs\KTHA LOON`, AR/EN language selection, Start-menu + desktop shortcuts, uninstaller registered in HKCU).
User data stays in `%APPDATA%\AdShop` (pinned in main.js) so existing databases and backups remain reachable.
The installer silently removes an older "AdShop" install (its files, shortcuts and uninstall entry) before installing; user data is kept.
Works on Linux x64/arm64 without wine. Binaries are **not code-signed**.

## 8. Known limits

- No code signing (SmartScreen warning on first run). Installer has not been executed on a real Windows machine in this build
  environment (built and inspected on Linux arm64); the packaged Electron runtime is the official win32-x64 build.
- Customer invoices / customer accounts are intentionally out of scope; receipts credit "Receipts income" (VAT output only when the
  receipt is flagged VAT-inclusive). Quotations carry VAT without ZATCA QR (as requested).
- Reversal entries are dated on the cancellation day (or the document date if later); period reports therefore show both the original and the reversal.
- Payroll advance deductions apply to advances recorded through the Advances module; an employee *opening* advance balance can be
  recovered by a cash repayment receipt but not by payroll deduction.
- sql.js keeps the whole DB in memory and rewrites the file on each committed transaction — fine for a shop (tens of MB), not for
  very large datasets. Single-user/single-instance (second launch focuses the running window).
- Attachments are stored inside the database (max 10 MB each) — they increase backup size.
- Native `<input type=date>` uses the Gregorian picker (dd/mm/yyyy); the Hijri equivalent is shown beside it.

## 9. v2 navigation & icons

Sidebar (`js/nav.js`, rendered in `js/app.js`): Dashboard · **Sales** (quotations, tax invoices, credit/debit notes, customers, receipts) ·
**Operations** (work orders) · **Purchases** (suppliers, supplier bills, payment vouchers) · **Inventory** (products, warehouses, stock moves) ·
**Finance** (cash boxes, expenses, journal entries, chart of accounts, fiscal periods) · **HR** (employees, advances, payroll) · Reports · Settings.
Items are filtered by the user's `view` permission **and** by whether their route resolves to a page (an unbuilt page never shows a dead link).
Groups collapse (state per machine in `prefs['nav.closed']`; the group holding the current page always opens). The user block at the bottom
opens: profile, user settings (theme, language, density, motion → `app.userPrefs`), theme, language, shortcuts, lock, sign out.

Icons are **Lucide 1.96.0** (ISC; notice in `THIRD_PARTY_NOTICES.md`, `src/renderer/vendor/LICENSE.lucide.txt`), vendored as SVG node data in
`js/lib/icons.js` (only the 89 icons used, inlined as an SVG `<symbol>` sprite; no runtime fetch). Callers keep AdShop's keys; `LUCIDE` maps each key to its Lucide name.
24 grid, `currentColor`, stroke 1.75 (`--icon-stroke`). Directional icons (`MIRROR`: arrows/chevrons pointing sideways, undo, log-out, sidebar panel) are drawn for LTR
and mirrored in RTL (`[dir=rtl] svg.i.rtl-m`); everything else (check, clock, vertical arrows, rotations) never mirrors. Write directional usages logically:
`chev-right` = forward/next, `chev-left` = back/previous — no per-direction icon switching in callers.

| Key (`ic(key)`) | Lucide icon | RTL |
|---|---|---|
| `home` | `house` | — |
| `orders` | `clipboard-list` | — |
| `quote` | `file-pen-line` | — |
| `receipt-in` | `banknote-arrow-down` | — |
| `receipt-out` | `banknote-arrow-up` | — |
| `expense` | `wallet` | — |
| `vault` | `vault` | — |
| `truck` | `truck` | — |
| `users` | `users` | — |
| `salary` | `banknote` | — |
| `advance` | `hand-coins` | — |
| `chart` | `chart-column` | — |
| `shield-user` | `shield-user` | — |
| `settings` | `settings` | — |
| `search` | `search` | — |
| `bell` | `bell` | — |
| `sun` | `sun` | — |
| `moon` | `moon` | — |
| `chev-down` | `chevron-down` | — |
| `chev-left` | `chevron-left` | mirrored |
| `panel` | `panel-left` | mirrored |
| `plus` | `plus` | — |
| `minus` | `minus` | — |
| `printer` | `printer` | — |
| `save` | `save` | — |
| `clip` | `paperclip` | — |
| `calendar` | `calendar` | — |
| `globe` | `globe` | — |
| `lock` | `lock` | — |
| `user` | `user` | — |
| `bag` | `shopping-bag` | — |
| `cart` | `shopping-cart` | — |
| `coins` | `coins` | — |
| `eye-off` | `eye-off` | — |
| `eye` | `eye` | — |
| `filter` | `funnel` | — |
| `download` | `download` | — |
| `upload` | `upload` | — |
| `x` | `x` | — |
| `check` | `check` | — |
| `arrow-up` | `arrow-up` | — |
| `arrow-down` | `arrow-down` | — |
| `file` | `file` | — |
| `image` | `image` | — |
| `link` | `link` | — |
| `more` | `ellipsis` | — |
| `pen` | `pencil` | — |
| `printer-brand` | `printer-check` | — |
| `trash` | `trash` | — |
| `undo` | `undo-2` | mirrored |
| `swap` | `arrow-left-right` | — |
| `logout` | `log-out` | mirrored |
| `keyboard` | `keyboard` | — |
| `alert` | `triangle-exclamation-point` | — |
| `info` | `info` | — |
| `check-circle` | `circle-check` | — |
| `database` | `database` | — |
| `board` | `square-kanban` | — |
| `list` | `list` | — |
| `building` | `building` | — |
| `hash` | `hash` | — |
| `palette` | `palette` | — |
| `tag` | `tag` | — |
| `refresh` | `refresh-cw` | — |
| `folder` | `folder` | — |
| `chev-right` | `chevron-right` | mirrored |
| `chev-up` | `chevron-up` | — |
| `arrow-right` | `arrow-right` | mirrored |
| `clock` | `clock` | — |
| `book` | `book-open` | — |
| `scale` | `scale` | — |
| `percent` | `percent` | — |
| `invoice` | `receipt-text` | — |
| `credit-note` | `file-minus` | — |
| `debit-note` | `file-plus` | — |
| `customer` | `user-check` | — |
| `product` | `package` | — |
| `warehouse` | `warehouse` | — |
| `barcode` | `barcode` | — |
| `vat` | `badge-percent` | — |
| `zatca` | `qr-code` | — |
| `journal` | `notebook-text` | — |
| `tree` | `network` | — |
| `grip` | `grip-vertical` | — |
| `bill` | `scroll-text` | — |
| `stock-move` | `arrow-right-left` | — |
| `calendar-lock` | `book-lock` | — |
| `sliders` | `sliders-horizontal` | — |
| `convert` | `repeat-2` | — |

Audit: every nav icon is unique within the sidebar; `file` is now only a generic fallback (dashboard recent docs use the per-type icon).

## 10. v2.1 libraries (branch feat/libs)

- **Floating UI** (`js/lib/float.js`): every floating element (tooltips, menus/row actions, combobox, date picker, sidebar flyout, column menu) uses `float(ref, el, {placement, gap, matchWidth, fitHeight})` → computePosition + offset/flip/shift/size + autoUpdate; `inline-start/end` placements are logical (RTL-aware). No manual positioning code remains.
- **NumberFlow** (`js/lib/numflow.js`): `nf(halalas, key, {from0})` placeholder → `<number-flow>` (en-US, 2 decimals), animates from the key's last value; off with prefers-reduced-motion or user motion "off".
- **Data grid** (`js/lib/grid.js`, TanStack Table v8 + Virtual): hydrates `ui.table()` output on list routes (`/x`) and report routes (`/reports/x`): sort, column menu (visibility/order/reset), resize, saved in localStorage `adshop.grid.<userId>.<route>#<n>`; sticky header in a bounded scroller; > 200 rows virtualised. Tables in modals/drawers/cards/dashboard and grouped reports (subtotal rows) are not enhanced (sticky only). Totals rows: 1:1 rows follow column order, spanning rows shrink colspans for hidden columns.
- **Palette** (`js/lib/fuzzy.js`): command-score-style scorer with Arabic normalisation (parity with `src/shared/arabic.js`); core search uses SQL `norm_ar()` + subsequence LIKE.
- **Validation**: `V.iban` (SA + 22 digits, mod-97) and `V.crNo` (10 digits).
- Version shown in the app comes from `package.json` (main reads it directly).

## 2.1.1 additions
- Migration v4: `units` (code, name_ar/en, sym_ar/en print symbols, system, active) — every unit field is validated against it (`inventory.unitCode`), print reads `ctx.units` (printer.js passes `inventory.unitMap`), renderer reads `lib/units.js` (`unitLabel`, `unitOptions`), loaded at boot.
- `expense_categories.parent_id`, `product_categories.parent_id`: trees via `inventory.checkParent` / `treeOrder` (depth, path_ar/path_en).
- `saveProduct({ ..., opening: [{warehouse_id, qty, unit_cost}], opening_date })` creates one posted opening stock doc per warehouse (new stock items only).
- Opening balances of boxes/suppliers/employees now post to Opening Balance Equity (3102001), like stock and GL openings.
- Brand: src/renderer/img/brand (SVG from the board PDF via scripts/brand-extract.py; PNG/ICO via scripts/brand-raster.js), lib/brand.js, splash in index.html + js/theme-boot.js, Settings › About.
