# Gold Shop Manager – Agent Rules

Full requirements: `docs/SPEC.md`. Phase plan: `docs/ROADMAP.md`. Architecture: `docs/ARCHITECTURE.md`.

## About the user
- Beginner programmer learning while building. Explain every technology and decision in simple language.
- Windows machine. Give PowerShell commands. Mention exact file paths.
- Ask before choosing between two valid designs.

## Stack (do not swap without asking)
- `mobile/`: React Native + Expo (JavaScript), React Navigation, expo-sqlite, StyleSheet.
- `backend/`: Node.js + Express REST API, Knex migrations, Zod validation.
- `database/`: SQLite database file (not committed to git), notes and scripts. The database is only reached through the backend; only one backend process writes to it.
- Remote access: Tailscale. Never expose the database file or share it over the network.
- Check Expo compatibility (`npx expo install`) before adding mobile packages.

## Workflow
1. Work from `docs/ROADMAP.md` in the range of phases the user names for each round (30 November 2026: phases 8 to 15 in one round; 16 and 20 need the user's own PC, phone and build account). Plan first, then implement. All design questions for the range are asked in one round before building. Build and fully test (real automated tests) one phase at a time inside the round, and never start the next phase while the automated tests of the current one fail.
2. Do not start the next round until the user confirms the current round works.
3. Every phase ends with: how to run it, real automated test results, a short "what we built and why", and a **Manual Test Checklist** for the user (see below).
4. Never invent test results. Run tests and report actual output.
5. Keep code simple; no unnecessary architecture. Reusable components. Keep mobile, backend and database separate.
6. After a working phase, remind the user to commit with git.

## Manual Test Checklist (required for every phase; in a batch, put all phases in ONE combined file, e.g. `docs/tests/manual-test-phases-7-15.md`, with one setup + automated-test step at the top, so the user tests everything together at the end)
Give the user numbered steps they can follow without technical knowledge, each with:
- **Do:** the exact PowerShell command or tap/click action.
- **Expect:** the exact output or screen result that means success.
- **If it fails:** the most likely cause and the fix.
Include a "break it on purpose" step (wrong password, offline mode, duplicate submit, etc.) where relevant, and a final "Phase works if..." summary line. Also say which files/URLs/tables to look at (e.g. a DB Browser for SQLite table to inspect). Save the checklist to `docs/tests/phase-N.md`.

## Non-negotiable data rules
- Money and weights (SQLite has no exact decimal type): store money as integer paise and weight as integer milligrams (3 decimal places of a gram). Percentages and rates use integers too (e.g. basis points). Never JS floats for money; define and test one rounding rule.
- SQLite rules: enable foreign keys on every connection, use WAL mode, use transactions for every multi-step change, and take backups with SQLite's safe backup method, not by copying the file while it is in use.
- Every table (except `branches`, which is the branch itself): UUID `id` (stored as text), `branch_id`, `created_at`, `updated_at` (UTC text), `version`, `created_by`. Synced tables also need a client-generated `idempotency_key`. `created_by` is empty only for the `system` user and the first branch. `version` must rise by exactly 1 on every update.
- The database enforces history rules itself with triggers: append-only tables (audit, stock movements, rates, payments, invoice lines, order status history, old gold ledger) cannot be changed or deleted; all other tables cannot be deleted; an issued invoice cannot change; an order can be delivered only after an issued invoice exists. Migrations live in `backend/migrations/`; see `docs/DATABASE.md`.
- Never hard-delete business records (stock, invoices, payments). Use reversal/adjustment/cancel records.
- Historical rates, making charges and invoice values are snapshotted and never change retroactively.
- Every important change writes an audit log row. Normal users cannot edit or delete audit rows; enforce this with database triggers that block updates and deletes on the audit table.
- Passwords are stored only as scrypt hashes; session tokens, computer keys and pairing codes only as hashes. Never put any of them, or a password, in an audit row, a log or an API answer. Usernames are stored in lower case.
- Computer-only actions (orders, invoices, payments, staff and computer management) must use `requireLogin()` and `requireApprovedComputer` in the backend; never rely on hidden buttons or on what the app says about its device.
- Any change that can be retried or edited at the same time (all stock changes) must carry an `idempotencyKey` and the `expectedVersion` of the row, and be applied in one transaction: a repeat returns the earlier result, an out-of-date version is a `409` with the current values (see `backend/src/services/stock.js`). Mobile stock changes are never queued offline.
- Rounding rule (everywhere money is calculated): round each multiplication or percentage result once to the nearest paisa, half rounds up, then add the rounded amounts (`mobile/src/calc/estimate.js`).
- Backups use SQLite's backup method (never a file copy), are verified, copied to the external drive folder and recorded in `backups_history` and the audit history. Restore is a server command only, with the backend stopped.
- Server is the source of truth. Detect sync conflicts; never silently overwrite stock, payments or bills.
- Do not assume GST/tax rules. Tax stays optional and configurable.
- No DB passwords or secrets in the mobile app or in git (use `.env`, listed in `.gitignore`).
