# Phase 4 manual checklist: database tables and migrations

**What we built:** the whole database design (31 tables, a view, and 91 protection rules) as **migrations**, plus starter data: the Main branch, a system user, the shop name AUREX, gold and silver purities, and expense categories. See [DATABASE.md](../DATABASE.md) for what every table is for.

> **Updated in Phase 5:** Phase 5 added 4 more tables and 11 more protection rules. Once Phase 5 is applied, the numbers in the steps below become **37 tables** (35 plus Knex's 2 internal ones), **102** protection rules, and **12** completed migrations; the backend tests count is **51**. After `migrate:undo-all`, `migrate` rebuilds all of it.

Open Windows PowerShell and go to the backend folder first:

```powershell
cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
```

1. **Do:** Run the automated tests:
   ```powershell
   npm.cmd test
   ```
   **Expect:** `tests 26`, `pass 26`, `fail 0`. (A line "Health check failed: secret internal detail" is expected.)
   **If it fails:** Run `npm.cmd install` and try again. If it still fails, copy the red text to me.

2. **Do:** See which migrations have run:
   ```powershell
   npm.cmd run migrate:status
   ```
   **Expect:** `Found 11 Completed Migration file/files.` and `No Pending Migration files Found.` (I already ran them on your database.)
   **If it fails:** If it lists pending migrations, run `npm.cmd run migrate`.

3. **Do:** List the tables in your real database:
   ```powershell
   npm.cmd run db:tables
   ```
   **Expect:** `Tables: 33` (31 for AUREX plus 2 internal ones), and these row counts: `branches 1`, `users 1`, `settings 3`, `metal_types 2`, `purities 7`, `expense_categories 7`, `document_sequences 3`, everything else `0`. At the bottom: `Protection rules (triggers): 91` and `Views: invoice_balances`.
   **If it fails:** If the database file is missing, run `npm.cmd run migrate`.

4. **Break it on purpose, part 1 (undo). Do:** First stop the backend if it is running (`Ctrl+C` in its window). Then undo everything, look, and rebuild. This is safe now because there is no real shop data yet:
   ```powershell
   npm.cmd run migrate:undo-all
   npm.cmd run db:tables
   npm.cmd run migrate
   npm.cmd run db:tables
   ```
   **Expect:** After the undo only `Tables: 2` remain (`knex_migrations` and `knex_migrations_lock`) and `Protection rules (triggers): 0`. After `migrate` it is `Tables: 33` again with the same starter rows.
   **If it fails:** Run `npm.cmd run migrate` once more. **Never run `migrate:undo-all` once real shop data exists: it erases everything.**

5. **Break it on purpose, part 2 (protection). Do:** Try to delete the Main branch directly:
   ```powershell
   node -e "const D=require('better-sqlite3');const d=new D('../database/shopmanager.sqlite');try{d.prepare('delete from branches').run()}catch(e){console.log('Blocked:',e.message)}"
   ```
   **Expect:** `Blocked: branches rows cannot be deleted. Mark them inactive or cancelled instead.`
   **If it fails:** If it prints nothing or says a row was deleted, tell me immediately and run step 4 to rebuild.

6. **Do (optional): see the data in a viewer.** Download the portable "DB Browser for SQLite" (it needs no administrator access), open `database\shopmanager.sqlite`, and look at the tables `branches`, `settings`, `purities` and `expense_categories`.
   **Expect:** Branch `Main`, setting `shop_name = AUREX`, 4 gold purities (24K, 22K, 18K, 14K) and 3 silver (999, 925, 800).
   **If it fails:** Close the viewer before starting the backend: keep it in read-only mode so it never changes your data.

7. **Do:** Check the backend still works:
   ```powershell
   npm.cmd start
   ```
   then open `http://localhost:3000/health`.
   **Expect:** `"status":"ok"` as before. Press `Ctrl+C` to stop.
   **If it fails:** Run step 2 and 3 to check the database.

**Phase works if:** the tests show `pass 26`, `db:tables` shows 33 tables with the starter rows, undo and rebuild both work, and deleting a branch is blocked.

**Not built yet (by design):** logins (Phase 5), and any screens that use these tables (later phases). Backup and restore is Phase 6.

**Reminder:** commit with Git once you confirm this phase works. The database file itself is ignored by Git.
