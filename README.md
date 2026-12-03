# Gold Shop Manager

A planned jewellery shop system for AUREX: staff will use a browser on approved computers for billing and orders, and an Android app for viewing information, managing stock while connected, and calculating estimates.

## Current status

Phase 5 is built: **sign-in and separate accounts** on both the computer website and the phone app, sessions that expire, protection against password guessing, staff management, and the **approved computer** rule for computer-only work. The first account is made with a command on the shop PC (see "Sign-in and accounts" below).

Phase 6 is built too: the phone keeps the **last-known rates** and has an **Estimate** tab that works offline; stock changes are **safe against retries and simultaneous edits**; and the shop PC makes **checked daily backups** with an external-drive copy and a tested **restore** (see "Rates, safe stock changes and backups" below).

Phases 7 to 15 are built and pass their automated tests; they wait for your manual test at the end of the round (see "Shop features (Phases 7 to 15)" below). Phases 16 (Tailscale) and 20 (Android build) need your own PC, phone and accounts, and 17 to 19 are not started.

## What is needed

| Tool | Purpose | Status checked on 26 November 2026 |
|---|---|---|
| Node.js and npm | Run the future backend and development tools | Node.js 24.18.0 and npm 11.16.0 available |
| Git | Keep a history of project changes | Git 2.56.1 available; no commit yet |
| VS Code | Edit the project | `code` command available |
| SQLite | Store shop data in one file on the server computer | Installed with the backend by `npm install`; no administrator access needed |
| Expo Go on Android | Try the mobile app on a real phone | Installed in the Android emulator on this PC; check your phone |
| Tailscale on PC and phone | Private remote access later | PC command not found on PATH; check the installation before Phase 16 |

SQLite is the database, meaning the place where the finished system will store its records. It is a single file inside the `database/` folder, with no separate installer, password or administrator access. The file is never committed to Git.

## Check the setup

Open PowerShell and run:

```powershell
node --version
npm.cmd --version
git --version
```

See the [Phase 1 manual checklist](./docs/tests/phase-1.md) for what to expect and troubleshooting.

## View the screen previews

From the project folder in PowerShell:

```powershell
Start-Process '.\docs\designs\computer-order-mockup.html'
Start-Process '.\docs\designs\mobile-order-mockup.html'
Start-Process '.\docs\designs\mobile-stock-mockup.html'
Start-Process '.\docs\designs\mobile-estimate-mockup.html'
Start-Process '.\docs\designs\computer-invoice-mockup.html'
```

Each opens a visual example in your browser. The buttons and example records are not connected to a database.

## Run the backend

In PowerShell (first time only: `npm.cmd install` and `Copy-Item .env.example .env`):

```powershell
cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
npm.cmd install
Copy-Item .env.example .env
npm.cmd run migrate
npm.cmd test
npm.cmd start
```

Then open `http://localhost:3000/health`; you should see `"status":"ok"`. Press `Ctrl+C` to stop. See the [Phase 2 manual checklist](./docs/tests/phase-2.md) for each step, what to expect and what to do if it fails.

## Database commands

Run these in the `backend` folder:

| Command | What it does |
|---|---|
| `npm.cmd run migrate` | Builds or updates the database tables (safe to run again) |
| `npm.cmd run migrate:status` | Shows which migrations have run |
| `npm.cmd run db:tables` | Lists every table with its row count |
| `npm.cmd run migrate:undo` | Undoes the last batch of migrations |
| `npm.cmd run migrate:undo-all` | Undoes everything. **Erases all data; never use once real shop data exists.** |

See [docs/DATABASE.md](./docs/DATABASE.md) for what each table is for and the [Phase 4 manual checklist](./docs/tests/phase-4.md).

## Shop features (Phases 7 to 15)

| Phase | Website page (shop computer) | Phone | Checklist |
|---|---|---|---|
| 7 Rates | **Rates**: enter a rate, history | **Rates** tab (enter, current rates) | [phase-7](./docs/tests/phase-7.md) |
| 8 Stock | **Stock**: items with photos and barcode labels, metal pools, history and reversals | **Stock** tab: list, scan with the camera, add item, photo | [phase-8](./docs/tests/phase-8.md) |
| 9 Customers | **Customers**: search, account page | **Sales > Customers** (read-only) | [phase-9](./docs/tests/phase-9.md) |
| 10 Billing | **Estimates**, **Invoices** (numbers like `INV/2026-27/0001`, PDF on demand) | **Sales > Invoices / Estimates** (read-only) | [phase-10](./docs/tests/phase-10.md) |
| 11 Payments | **Payments**: who owes, history, suppliers; payments on invoices | **Sales > Payments** (read-only) | [phase-11](./docs/tests/phase-11.md) |
| 12 Old gold | **Old gold**: record, test, credit on an invoice | on the customer's account | [phase-12](./docs/tests/phase-12.md) |
| 13 Orders | **Orders**: booking, stages, advance, invoice for an order | **Sales > Orders** (read-only) | [phase-13](./docs/tests/phase-13.md) |
| 14 Expenses and profit | **Reports**: Profit and loss, Expenses (computer only) | none (profit is private) | [phase-14](./docs/tests/phase-14.md) |
| 15 Dashboard | **Dashboard** figures | **Home** figures | [phase-15](./docs/tests/phase-15.md) |

Before you test, on the shop PC (the first two are needed only once after these phases were added):

```powershell
cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
npm.cmd install
npm.cmd run migrate
cd ..\computer
npm.cmd install
npm.cmd run build
cd ..\mobile
npm.cmd install
```

Then start the backend (`npm.cmd start` in `backend`) and follow the combined checklists: [docs/tests/manual-test-phases-7-15.md](./docs/tests/manual-test-phases-7-15.md) (tested and confirmed) and [docs/tests/manual-test-phases-17-19.md](./docs/tests/manual-test-phases-17-19.md) (audit history, backups, reports, security tests). Money is always whole paise and weights whole milligrams; every change is checked, saved in one step and written to the audit history; nothing is deleted (mistakes are cancelled or reversed). Item photos are saved in `database\photos\` (not in git); each backup also copies them into a `photos` folder next to the backups and on the external drive. Backups: `npm.cmd run backup:now`. Remote access (Phase 16) and the Android build (Phase 20) are not done yet.

## Audit history, backups and reports (Phases 17 and 18)

On the website (approved shop computer): **Audit history** (filter and read every recorded change; read-only), **Backups** (history, problems, **Back up now**, **Check again**) and **Reports** (Profit and loss, Expenses, Sales, Stock by item, Stock by weight, Expense report, Customer dues, Payments, Old gold, Orders, Audit). Every report has **Download Excel** and **Download PDF** buttons; the screen, the Excel file and the PDF are made from the same table. A red **Backup problem** strip appears on every page when backups need attention (none yet, failed, failed check, or not copied to the external drive).

In `backend\.env`, `BACKUP_KEEP_DAYS` (default 30) controls when old local backup files are removed: only after a verified copy is on the external drive, and the newest 10 are always kept. To restore on a new PC: `npm.cmd run backup:restore -- <backup file>` (copies item photos back from `backups\photos`, or from the external drive with `--photos-from E:\AurexBackups\photos`).

## Rates, safe stock changes and backups

Run these on the **shop PC**, in the `backend` folder:

| Command | What it does |
|---|---|
| `npm.cmd run rate:add -- <username> <gold or silver> <purity> <rupees per gram>` | Saves a rate (for example `gold 22K 7250.50`) from the PC command line. Normally use the **Rates** page on the website or the **Rates** tab on the phone instead. |
| `npm.cmd run pool:add -- <username> "<name>" <metal> <purity>` | Makes an empty pool of bulk metal, so the safe stock-change rules can be tried before Phase 8. |
| `npm.cmd run backup:now` | Makes a backup now, checks it, and copies it to the external drive folder. |
| `npm.cmd run backup:verify -- <backup file>` | Checks that a backup file is healthy. |
| `npm.cmd run backup:restore -- <backup file> --to <new file>` | Test restore into a new file; touches nothing real. |
| `npm.cmd run backup:restore -- <backup file>` | Real restore. The backend must be stopped; you must type `RESTORE`; a safety copy of the current database is saved first. |

The backend makes the **daily backup** itself after `BACKUP_TIME` (default 02:00; if the PC was off it catches up when the backend starts) and retries external-drive copies that failed. Backups go to `backups\` (`BACKUP_DIR`) and are copied to `BACKUP_EXTERNAL_DIR` (for example `E:\AurexBackups`); both are set in `backend\.env` (see `backend\.env.example`). Backups use SQLite's safe backup method, so they can be made while the app is running. They are never uploaded to GitHub. Every backup is recorded in `backups_history` and the audit history; an approved computer can read the history and any problems at `GET /api/backups`, and start one with `POST /api/backups`. See the [Phase 6 manual checklist](./docs/tests/phase-6.md).

Stock changes from the phone carry an **idempotency key** (a code made once per button press) and the **version** of the stock the person was looking at. A repeated request changes nothing twice; a change based on out-of-date stock is refused with `409` and the current numbers; stock never goes below zero.

## Sign-in and accounts

Run these on the **shop PC**, in the `backend` folder (after `npm.cmd run migrate`):

| Command | What it does |
|---|---|
| `npm.cmd run setup:first-user` | Creates the very first account (it asks for a username, name and password; the password shows only as `*` characters) and prints a one-time code to approve this computer. Does nothing if an account already exists. |
| `npm.cmd run device:code -- <username>` | Makes a new one-time code to approve a computer, for example after the shop PC was replaced. |
| `npm.cmd run user:reset-password -- <username>` | Sets a new temporary password for someone who forgot theirs and nobody can sign in. They must choose their own at the next sign-in. |

After the first account exists: start the backend, open `http://localhost:3000`, sign in, open **Computers** (or **Staff**) and enter the code to approve this computer. Then use **Staff** to add everyone else. See the [Phase 5 manual checklist](./docs/tests/phase-5.md). Passwords, sign-in tokens and computer keys are never stored in plain text. **Shop Wi-Fi still uses plain HTTP**, so do not use real passwords you reuse elsewhere until that risk is dealt with.

## Run the computer website

The backend serves the website, so build it first and then start the backend:

```powershell
cd C:\Users\Maneesha\Desktop\Learnings\shopify\computer
npm.cmd install
npm.cmd run build
cd ..\backend
npm.cmd start
```

Open `http://localhost:3000`; you should see the AUREX Dashboard with a green **Connected** badge. While changing the website, `npm.cmd run dev` in `computer` gives a live preview at `http://localhost:5173` (the backend must be running). Run its tests with `npm.cmd test`.

## Run the mobile app

```powershell
cd C:\Users\Maneesha\Desktop\Learnings\shopify\mobile
npm.cmd install
npx.cmd expo start --android
```

This opens the app in the Android emulator. On the sign-in screen, tap **Set shop computer address** and enter `10.0.2.2:3000` (the emulator's name for this PC), then sign in with an account from the Staff page. On a real phone, install Expo Go, join the shop Wi-Fi, scan the QR code, and enter `<PC Wi-Fi address>:3000`; Windows Firewall may block this without administrator access. Run its tests with `npm.cmd test`.

See the [Phase 3 manual checklist](./docs/tests/phase-3.md) and [Phase 5 manual checklist](./docs/tests/phase-5.md) for every step, what to expect and what to do if it fails.

Known notice: `npm audit` reports 3 moderate findings in `minimatch`, used inside Expo's build tools (not by the app at run time). The suggested fix downgrades Expo to a very old version, so it is not applied. Revisit when Expo releases an update.

## Running the rest of the system

Later phases will add shop features. Do not enter real shop data until backup/restore and the network-security risk have been addressed.

## Project folders

- `backend/`: the API (`/health`, sign-in, staff and approved computers, the SQLite connection, serving the computer website) and the database migrations. It validates requests and is the only code that opens the database.
- `computer/`: the browser interface for the shop computer (React + Vite).
- `mobile/`: the Android-first app (Expo + React Navigation).
- `database/`: the SQLite database file (created automatically, not in Git) and notes.
- `docs/`: requirements, roadmap, architecture, checklists and previews.
- `backups/`: planned local backups; database backups are not for GitHub.

Empty folders are not stored by Git until they contain a tracked file.

## More information

- [Project plan](./docs/PROJECT_PLAN.md)
- [Requirements](./docs/SPEC.md)
- [Roadmap](./docs/ROADMAP.md)
- [Architecture](./docs/ARCHITECTURE.md)
