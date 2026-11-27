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
      config/          env + database connection
      db/              shared migration helpers and database protection rules
      middleware/      auth, validation, error handling
      routes/          one file per module (stock, sales, ...)
      scripts/         small commands such as db:tables
      services/        business logic (billing, profit, stock)
      utils/           money/weight helpers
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

The built design (31 tables, one view, protection rules) is explained table by table in [DATABASE.md](./DATABASE.md). The tables are created by Knex migrations in `backend/migrations/`.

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
- The backend must enforce computer-only operations for approved computers; hiding buttons or trusting a client-reported device type is not sufficient. Agree the device-approval mechanism before implementation.

## 6. Windows software checklist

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
