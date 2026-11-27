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
      middleware/      requireLogin and requireApprovedComputer
      routes/          one file per module (auth, users, devices, later stock, sales, ...)
      scripts/         server commands: db:tables, setup:first-user, device:code, user:reset-password
      services/        shared logic (audit writing now; billing, profit, stock later)
      utils/           shared helpers (errors; money/weight later)
    migrations/        Knex migration files (the database tables)
    seeds/             fake test data (none yet)
    tests/
    knexfile.js        settings for the migration commands
    .env               secrets (never in git)
  computer/            browser interface (React + Vite); the backend serves its build
  mobile/              Expo app
    src/
      screens/  components/  navigation/  theme/
      db/              local rate cache, if SQLite is used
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

## 7. Windows software checklist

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
