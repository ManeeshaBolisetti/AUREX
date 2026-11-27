# Gold Shop Manager

A planned jewellery shop system for AUREX: staff will use a browser on approved computers for billing and orders, and an Android app for viewing information, managing stock while connected, and calculating estimates.

## Current status

Phase 5 is built: **sign-in and separate accounts** on both the computer website and the phone app, sessions that expire, protection against password guessing, staff management, and the **approved computer** rule for computer-only work. The first account is made with a command on the shop PC (see "Sign-in and accounts" below). Shop features such as stock and orders arrive in later phases; the screen previews are examples only and do not save data.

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
