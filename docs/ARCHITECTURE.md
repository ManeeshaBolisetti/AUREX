# Architecture (Phase 1)

## 1. How the pieces work together (simple version)

Think of the shop PC as the **main notebook** and the phone as a way to check it and manage stock.

- **Shop PC (Windows):** runs the Node.js backend (the "clerk" that checks and writes entries) and SQLite (the "main notebook", one file). Only the backend can touch the database.
- **Computer interface:** a locally hosted browser-based system for order booking, invoicing and business management, available on approved shop computers and laptops.
- **Phone:** shows records and can add or change stock while connected. It can calculate an unsaved estimate offline using an entered rate or a previously saved rate.
- **Shop Wi-Fi:** devices talk to `http://<PC-LAN-IP>:3000`. This works without internet, but plain HTTP does not encrypt passwords or business data. HTTPS was declined for now; revisit this risk before using real data.
- **Mobile internet (home):** Tailscale makes a private encrypted tunnel between phone and PC. Phone talks to the PC's Tailscale address. Nothing is opened to the public internet.
- **PC off or no network:** the phone cannot view business records or change stock. Estimate calculations remain available; the phone may use a last saved matching rate, showing its date.

```
 Approved computer browser -------------------\
 Phone (Expo app) ---------Wi-Fi (LAN)---------+--> Backend (Express) --> SQLite file
 Phone (Expo app) ---------Tailscale tunnel---/             |
                                                           +--> Daily backups --> PC folder
```

## 2. Folder structure

```
shopify/
  AGENTS.md            rules for the AI assistant
  docs/                SPEC.md, ROADMAP.md, ARCHITECTURE.md
  backend/             Node + Express API
    src/
      auth/            passwords, tokens, login and session logic, staff and approved-computer logic
      config/          env, database connection, login settings
      db/              shared migration helpers and database protection rules
      backup/          backup service, daily scheduler, restore
      middleware/      requireLogin and requireApprovedComputer
      routes/          one file per module (auth, users, devices, rates, stock, backups, later sales, ...)
      scripts/         server commands: db:tables, setup:first-user, device:code, user:reset-password, rate:add, pool:add, backup:now, backup:verify, backup:restore
      services/        shared logic (audit, rates, stock now; billing, profit later)
      utils/           shared helpers (errors, money; weight later)
    migrations/        Knex migration files (the database tables)
    seeds/             fake test data (none yet)
    tests/
    knexfile.js        settings for the migration commands
    .env               secrets and settings (never in git)
  computer/            browser interface (React + Vite); the backend serves its build
  mobile/              Expo app
    src/
      screens/  components/  navigation/  theme/
      calc/            estimate calculator and purity list (whole numbers only)
      storage/         saved sign-in, server address, and the last-known rate cache
      context/         sign-in, server address and saved rates
      api/             calls to backend
  database/            notes, manual SQL scripts
  backups/             default backup folder (change to external drive)
```

## 3. Database tables (SQLite, central)

The built design (35 tables, one view, protection rules) is explained table by table in [DATABASE.md](./DATABASE.md). The tables are created by Knex migrations in `backend/migrations/`.

**Standard columns on every table (except `branches`):** `id` (UUID stored as text), `branch_id`, `created_at`, `updated_at`, `created_by`, `version`, plus `idempotency_key` on tables where records are created. Online stock requests also need safe retry and concurrency handling.

| Area | Tables |
|---|---|
| Setup | `branches`, `users`, `settings`, `metal_types`, `purities`, `categories`, `tax_settings` (optional, empty and off), `document_sequences` (INV/ORD/EST numbers) |
| Rates | `metal_rates` (append-only history) |
| Stock | `items` (per piece), `stock_pools` (bulk/old metal by weight), `stock_movements` (add, sell, remove, return, transfer, adjust, reversal), `making_charge_rules` |
| People | `customers`, `suppliers` |
| Sales | `estimates` and `estimate_items` (saved on computer), `invoices`, `invoice_items` (snapshot of rate, making method/rate, weights), view `invoice_balances` |
| Old gold | `old_gold_exchanges`, `old_gold_ledger` (testing, valuation, processing status) |
| Orders | `orders`, `order_items` (individual fixed or estimated prices), `order_status_history` |
| Money | `payments` (linked to customer/supplier/invoice/order, refunds included), `purchases`, `purchase_items`, `expenses`, `expense_categories` |
| Control | `audit_logs` (insert-only), `backups_history` |
| Logins | `sessions`, `devices` (approved computers), `device_pairing_codes`, `login_attempts` |

Key relationships: order -> order_items; invoice -> invoice_items -> items/stock_pools, and an invoice can be linked to an order; payment -> invoice/order/purchase; stock_movements point to items or pools; every row -> branch. Delivery requires an invoice. Cancellation does not automatically refund an advance; staff decide separately whether and how much to refund.

Money is stored as integer paise and weights as integer milligrams (SQLite has no exact decimal type); percentages (basis points) and rates are integers too, and the database rejects decimals. Nothing completed is deleted; use reversal rows.

SQLite notes: foreign keys must be switched on for every connection; use WAL mode and transactions; only the backend process writes to the file; history tables (audit, stock movements, rates, payments, invoice lines) are protected by triggers that block updates and deletes, and every other table blocks deletes and requires `version` to go up by exactly 1 on each change; backups use SQLite's safe backup method while the app is running; the file stays on the PC's local disk, never on a network share.

## 4. Mobile access and offline calculations

1. **Connected:** mobile reads records from the backend and may submit stock additions and changes. The server validates each change and rejects conflicts instead of silently overwriting another user's work. Requests must be safe to retry without creating duplicates.
2. **Computer only:** order booking and updates, invoice generation, payments and other business changes are made through the computer interface. A sale and its stock movement are recorded through computer invoicing.
3. **Offline:** mobile does not show saved business records or queue stock changes. It can calculate an estimate locally without saving it.
4. **Rates:** while connected, save the latest available rates for offline calculations. An entered rate takes priority; otherwise use the last saved rate matching the chosen metal and purity and show its effective date. Gold and silver are separate. If no matching rate is available, require manual entry. A saved rate may be outdated.
5. **Invoices:** the server assigns sequential invoice numbers when the invoice is generated on the computer.

## 5. Audit and backup foundations

- Each business feature records important changes and the responsible user as it is built, starting with the first business records. Normal users cannot edit or delete audit entries.
- Before entering real business data, set up daily automatic backups to a folder on the shop PC and an automatic external-drive copy, with an alert if the drive is missing or copying fails. Test restoring a backup to a fresh database. Provide manual backup and verification too.
- GitHub stores application code and instructions, not database backups, business records or secrets. If the shop PC fails, another computer needs the application, database and a restored external backup to become the server.
- The backend enforces computer-only operations itself, using the approved-computer design in section 6 below. Hiding buttons or trusting what an app says about its device type is never enough.

## 6. Logins and approved computers (Phase 5)

**Who is signing in.** Every person has their own account. Passwords are stored only as scrypt hashes (a slow one-way scramble built into Node.js). A sign-in gives the app a long random token. The token is sent with every request in an `Authorization: Bearer ...` header; the database keeps only its SHA-256 fingerprint, so a copy of the database does not give anyone a working sign-in.

| Setting | Value |
|---|---|
| Computer session | Ends after 8 hours without activity, and after 24 hours in total |
| Phone session | Up to 30 days |
| Minimum password length | 8 characters (maximum 128); must differ from the username |
| Wrong-password lock | 10 wrong passwords in a row lock that username for 5 minutes (a correct sign-in restarts the count). Works the same for usernames that do not exist, so answers never reveal real names. |
| Passwords set by someone else | The person must choose their own at the next sign-in; nothing else works until then |
| Changing or resetting a password | Ends that person's other sign-ins |

All of these numbers live in `backend/src/config/auth.js`. The website keeps its token and computer key in the browser's local storage; the phone keeps its token in the phone's secure storage (`expo-secure-store`). Passwords are never saved on either.

**Which computer is being used.** A computer is "approved" when its browser holds a secret computer key that the backend recognises. To approve a computer:
1. Someone on an approved computer (Computers page) or the server PC (`npm.cmd run device:code -- username`) creates a one-time pairing code. It works once and expires in 10 minutes.
2. On the computer to approve, the person signs in and enters the code once. The backend saves a hash of a new random key and gives the key to that browser, once.
3. From then on the browser sends the key in an `X-Device-Key` header. A computer is switched off from the Computers page and stops working immediately.

**Where it is enforced.** Routes use two checks: `requireLogin()` (a valid session) and `requireApprovedComputer` (a valid, switched-on computer key). Staff management and computer management already use both; later phases use them for orders, invoices, payments and other business changes. The phone has no computer key, so the backend refuses computer-only work from the phone even though it is signed in. The first account and recovery codes come from commands on the shop PC, because running a command there is what proves you control that PC.

**Recorded in the audit history:** sign-ins, failed sign-ins for real usernames, locks, sign-outs, password changes and resets, people added, switched on or off, pairing codes made, computers approved and switched off. Passwords, tokens, keys and codes never appear in the audit history or any table.

**Known limit.** Shop Wi-Fi uses plain HTTP (HTTPS was declined), so a person on the same Wi-Fi who can capture network traffic could read a password or a sign-in token while it is being sent. The hashing above protects stored data, not traffic. Revisit this before using real data.

## 7. Rates, safe stock changes and backups (Phase 6)

**Rates.** Any signed-in person (computer or connected phone) can read and enter rates; entering a rate is never queued offline. `GET /api/rates/latest` returns the newest rate for every purity (latest effective date, then latest entry), with its date and who entered it. `GET /api/rates/history?metalCode=&purity=&limit=` lists every rate ever entered, newest first. `GET /api/rates/purities` lists the metals and purities. `POST /api/rates` adds a rate (`idempotencyKey`, `metalCode`, `purity`, `ratePerGramPaise`, optional `effectiveDate` (default today, never in the future) and `notes`): a repeat with the same key returns the earlier result, the same key with different values is a `409`, and every new rate writes a `rate_added` audit row that includes the previous rate. Rates are only added, never edited or deleted (database triggers). The website has a **Rates** page and the phone a **Rates** tab. While connected, the phone saves the latest list in its ordinary app storage (`mobile/src/storage/rateCache.js`) each time the app opens or the Rates or Estimate tab is shown; signing out forgets it. Only rates are kept on the phone, never customers, stock or other records. `npm.cmd run rate:add` still works as a server command.

**Estimate calculator.** `mobile/src/calc/estimate.js` works in whole paise, milligrams and basis points, using BigInt for the multiplications. One rounding rule everywhere: each multiplication or percentage result is rounded once to the nearest paisa, half rounds up. A typed rate beats a saved rate; the saved rate's date is always shown; with neither, a rate must be entered. The calculator is also reachable from the "cannot reach the shop computer" page, so it works with no connection.

**Safe changes (used by stock now, and by every later change that can be retried or edited at the same time).** A request carries an `idempotencyKey` (UUID made once per button press) and `expectedVersion` (the row version the person was looking at). In one database transaction the backend (1) looks up the key: same key and same change returns the earlier result (`replayed: true`) without changing anything, same key with a different change is `409 IDEMPOTENCY_KEY_REUSED`; (2) refuses `409 STOCK_CHANGED` with the current numbers if the version moved; (3) refuses a change that would take stock below zero; (4) updates the row only `where version = expected`, adds the movement and writes the audit row together. `POST /api/stock/pools/:id/adjustments` in `backend/src/services/stock.js` is the first user of this pattern; Phase 8 builds the real stock screens on it. Selling stock stays a computer invoicing action.

**Backups** (`backend/src/backup/`). Made with SQLite's backup method from a separate read-only connection, so the running app is never blocked. The file is written under a `.partial` name, checked (`integrity_check`, `foreign_key_check`, shop tables present), switched out of WAL mode so it is one file, and only then renamed. It is then copied to `BACKUP_EXTERNAL_DIR` and the copy's SHA-256 is compared with the original. If the drive's parent folder is missing the result is `drive_missing`; the PC backup still succeeds, a warning is printed, the audit history gets `backup_created`, and `GET /api/backups` lists an alert. Waiting copies are retried every 10 minutes (last 14 days). The scheduler runs after `BACKUP_TIME` once per day by asking "is there an automatic backup since the last due time?", so a PC that was off catches up on start; after a failure it waits an hour. Restore is only a server command (`backup:restore`): it verifies the backup, refuses while the backend answers on its port, requires typing `RESTORE`, saves a safety copy of the current database, then swaps the file. `--to <new file>` restores into a fresh file for testing. Backups are recorded in `backups_history`; routes for starting one or reading the history need an approved computer.

## 8. Shop features (Phases 7 to 15)

All of these live in `backend/src/services/` (the rules), `backend/src/routes/` (the web addresses, checked with Zod) and are tested in `backend/tests/phase7…phase15*.test.js`. Reading is open to any signed-in person (computer or connected phone); every change to money records is computer-only (`requireLogin()` + `requireApprovedComputer`).

| Area | API (all under `/api`) | Rules worth knowing |
|---|---|---|
| Stock (8) | `/stock/pools`, `/stock/summary`, `/items`, `/categories` | Items have codes `GLD-000001` / `SLV-000001`; each stock change has `idempotencyKey` + `expectedVersion`; movements are append-only and corrected by reversal rows. Photos are files in `database/photos/` (JSON/base64 upload, own 6 MB limit). |
| Customers (9) | `/customers` | Indian mobile numbers are stored as 10 digits; a duplicate mobile is a `409 DUPLICATE_MOBILE` warning that can be confirmed; customers are switched off, never deleted. |
| Billing (10) | `/invoices`, `/estimates` | `pricing.js` does every calculation (metal value = net mg x rate / 1000, making charge by percentage / per gram / fixed, each rounded once half-up). Invoice numbers `INV/2026-27/0001` restart each April (`document_sequences`). Issuing takes stock out in the same transaction; cancelling reverses it. PDFs (pdfkit) are made on demand and not stored. |
| Payments (11) | `/payments`, `/suppliers` | Payments are append-only; mistakes are reversal rows. What a customer or supplier owes is worked out from the rows (`invoice_balances` view), never typed. |
| Old gold (12) | `/old-gold` | Own ledger (`old_gold_ledger`); credit on an invoice is released if the invoice is cancelled. |
| Orders (13) | `/orders` | Stages New, In progress, Ready, Delivered (needs an issued invoice, also enforced by a database trigger) or Cancelled (needs a reason, never refunds). The advance held = advance payments minus refunds minus advance applied on invoices (`orderMoney.js`). |
| Expenses and reports (14) | `/expenses`, `/reports/profit-loss` | Sales = issued invoices without tax; cost of goods = the cost saved on the invoice's `sell` stock movements (exact cost for a piece, weighted average for a pool; reversed sales are not counted); net profit = gross profit - active expenses. Made-to-order lines have no recorded cost and are counted and flagged. Computer-only because profit is private. |
| Dashboard (15) | `/dashboard` | One read-only answer built from the records (rates, stock, today and month sales, money received, still to receive, orders, old gold held, latest backup). No profit. |
| Audit history (17) | `/audit`, `/audit/choices` | Read-only and computer-only (`services/auditHistory.js`): filter by dates (whole days on the PC clock), area, action, person and text; paged (50 on screen, 500 at most). |
| Backups (17) | `/backups`, `/backups/:id/verify` | One backup at a time (a second request waits; same-second backups get `-2`, `-3` file names). Item photos are mirrored to `<backups>/photos` and `<external>/photos`. `verifyStored` re-checks the local file and the external copy and records the result. `pruneOldBackups` removes old local files only with a verified external copy. Alerts carry a `level` (`error` shows the red strip on every page). |
| Reports (18) | `/reports/table/:key`, `/reports/table/:key/xlsx`, `/reports/table/:key/pdf` | `services/reportTables.js` builds each report once as a table (raw paise and milligram numbers plus the text to show). The screen shows that text; `services/reportExport.js` makes the Excel file (real numbers and dates, `exceljs`) and the PDF (`pdfkit`) from the same table. Keys: `sales`, `profit-loss`, `stock-items`, `stock-weight`, `expenses` (`group` = detail, day, month or year), `customer-dues`, `payments`, `old-gold`, `orders`, `audit`. At most 10,000 rows. Every download writes a `report_exported` audit row. |
| Security and money tests (19) | (tests only) | `tests/phase19-*.test.js`: every route is found from the source and checked for sign-in and computer-only rules; odd requests must never cause a 500; secrets never appear in answers or audit rows; two staff acting at once (stock, numbers, payments, cancels); prices checked against an independent calculation and against the phone's calculator; after a random busy day the books are checked for consistency. |
| AI assistant (22) | `GET /chat/status`, `POST /chat/message`, `POST /chat/confirm` | Local model through Ollama (`OLLAMA_URL`, `OLLAMA_MODEL`, default `qwen2.5:3b`; nothing leaves the PC). The backend sends the question plus a list of tools to the model (`services/chat/`); the model picks a tool, the backend runs it on the real records and returns money/weights already written as text (`Rs. 7,250.50`, `12.345 g`) so the model never calculates. Customer names, phones and addresses are never given to the model. A phone gets read-only tools; profit and the three "prepare" tools (`propose_set_rate`, `prepare_invoice_draft`, `prepare_order_draft`) are offered only when the computer key is approved (decided by the backend). A prepared rate is saved only by `POST /chat/confirm` (computer-only, same person, 10 minutes, idempotent, goes through `addRate` and its audit row); a draft only opens the normal Invoice or New order screen, pre-filled, and nothing is saved there until the person saves it. One question runs at a time; at most 3 wait. The conversation is not stored on the server. |

## 9. Windows software checklist

| Software | Status on your PC | Needed for |
|---|---|---|
| Node.js LTS | Installed (v24.18.0) | backend + app tooling |
| Git | Installed (2.56.1) | version control |
| VS Code | `code` command available | editing |
| SQLite (via a Node library, installed with the backend) | No separate installation or administrator access needed | database |
| Tailscale (PC and phone) | PC command not found on PATH; phone not checked (Phase 16) | remote access |
| Expo Go app on Android phone | Check | running the app in development |
| DB Browser for SQLite | Optional; portable version needs no administrator access | viewing data |
| Windows settings | Later | sleep = never, auto-start backend, UPS recommended |
