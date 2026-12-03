# Manual test checklist: Phases 17 to 19 (one file)

Work through this file from top to bottom. It has the setup, **one** automated-test step, then one section per phase. Step numbers restart in each phase section. Tick each phase's last line, **Phase N works if...**, when it is true.

Phase 16 (Tailscale remote access) and Phase 20 (Android build) are **not** part of this round: you decided to do them later.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`.

## Setup (do this once)

1. **Do:** Install, update the database and build the website:
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   npm.cmd install
   npm.cmd run migrate
   cd ..\computer
   npm.cmd install
   npm.cmd run build
   ```
   **Expect:** No red errors. `migrate` says `Already up to date`. The website build ends with a `built in` line. (`npm install` may print `2 moderate severity vulnerabilities`: both come from the Excel package `exceljs`, which uses an old copy of the `uuid` library. The warning is about a feature (`uuid` with a supplied buffer) that exceljs does not use, so it does not affect the shop. Do **not** run `npm audit fix --force`: it would install a much older Excel package.)
   **If it fails:** read the first red line. A missing package means `npm.cmd install` did not finish; run it again in that folder.

2. **Do:** Run all the automated tests:
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   npm.cmd test
   cd ..\computer
   npm.cmd test
   npm.cmd run lint
   cd ..\mobile
   npm.cmd test
   ```
   **Expect:** Backend `pass 194` and `fail 0`. Website `Tests  154 passed (154)` and no lint errors. Phone `Tests: 93 passed, 93 total` (the phone app was not changed in this round).
   **If it fails:** `npm.cmd install` in that folder and try again; tell me the first failing test name.

3. **Do:** Choose the folder that stands in for your **external drive**. Open `backend\.env` (copy `backend\.env.example` to `.env` if it does not exist yet) and set:
   ```text
   BACKUP_EXTERNAL_DIR=C:\Users\Maneesha\Desktop\ExternalDriveTest\AurexBackups
   ```
   For a real drive later this will be something like `E:\AurexBackups`. Keep `BACKUP_KEEP_DAYS=30`.
   **Expect:** The file is saved. (`.env` is not in git, so nothing secret is uploaded.)

4. **Do:** Start the backend and leave that window open:
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   npm.cmd start
   ```
   Open `http://localhost:3000` in the browser and sign in on the **approved shop computer**.
   **Expect:** The backend window says `Daily backup: 02:00 to ...backups, then copied to C:\Users\Maneesha\Desktop\ExternalDriveTest\AurexBackups`. The website shows the Dashboard. The menu now has **Backups** and **Audit history**.
   **If it fails:** If the new menu items are missing, run `npm.cmd run build` in `computer`, restart the backend and refresh with Ctrl+F5.

Use the data you already created (customers, stock, invoices). Do the phases in order.

---

## Phase 17 manual checklist: audit history, backups and restore

**What we built:**
- **Audit history page** (menu **Audit history**): every recorded change (who, when, area, action, and the values before and after). You can filter by dates, area, action, person and text, and page through. It can only be read: the database itself refuses to change or delete these rows.
- **Backups page** (menu **Backups**): the backup history, any problems in plain words, **Back up now**, and **Check again** for a saved backup (it re-checks the file on the PC and the copy on the external drive).
- **Red "Backup problem" strip** on every page when backups need attention: no backup yet, the last good backup is over 36 hours old, the last backup failed, a backup failed its check, or the last backup did not reach the external drive.
- **Item photos are now backed up** (copied into a `photos` folder next to the backups and on the external drive) and the restore command copies them back.
- **Old backup clean-up:** a local backup file older than `BACKUP_KEEP_DAYS` (30) is removed from the PC only when a verified copy is on the external drive, and the newest 10 are always kept. The history rows are never removed.
- **Safe double clicks:** two backups started at the same moment now wait for each other (before, they could clash on the same file name).
- **Fixed on the way:** typing an impossible date such as `2026-13-45` in several screens' web addresses caused an error message instead of a clear one; it is now refused with `The date must look like 2026-11-27.`

### Part A: audit history

1. **Do:** Click **Audit history** in the menu.
   **Expect:** A **Show** button, filters (From, To, Search, Area, Action, Person) and a table of entries, newest first, with a heading such as `1 to 50 of 214`. Columns: When, Person, Area, Action, Details.
   **If it fails:** If the menu item is missing, rebuild the website (setup step 1) and refresh with Ctrl+F5.

2. **Do:** Click **Details** on a `invoice_issued` row (or any row).
   **Expect:** A box opens with the record id and the saved values (**Before** and **After**). You must **not** see any password, token or key anywhere in it. Click **Hide** to close it.

3. **Do:** Choose **Area** = `invoices` and click **Show**. Then **Clear filters**. Then type `payment` in **Search** and click **Show**.
   **Expect:** The first search lists only invoice rows. After clearing, all rows return. The text search lists only rows whose action, person or record id contains `payment`.

4. **Do:** Set **From** and **To** to today's date and click **Show**.
   **Expect:** Only rows from today. Set **From** later than **To**: you get no rows or a message, never a crash.

5. **Break it on purpose (the history cannot be changed):** Open `database\shopmanager.sqlite` in **DB Browser for SQLite** (optional tool). Under **Execute SQL** run `update audit_logs set action = 'x';`
   **Expect:** An error (the database refuses). Run `delete from audit_logs;`: also an error. Close DB Browser without saving.
   **If it fails:** If you do not have DB Browser, skip this step; the automated test `the audit history is computer-only and read-only` covers it.

6. **Break it on purpose (computer-only):** Sign out, then open `http://localhost:3000/api/audit` in the browser address bar.
   **Expect:** `{"error":"Please sign in.","code":"SIGN_IN_REQUIRED"}`. Sign in again.

### Part B: backups and the external drive

7. **Do:** Click **Backups** in the menu, then **Back up now**.
   **Expect:** A green message `Backup saved: shopmanager-<date>-<time>.sqlite.` A new top row in **Backup history**: kind **Manual**, result **Saved**, a size in MB, check **Checked, healthy**, external drive **Copied**. The box at the top says `Backups are healthy: a recent backup exists, it was checked, and it is on the external drive.`
   Look at the folders `backups\` and `C:\Users\Maneesha\Desktop\ExternalDriveTest\AurexBackups\`: the same `.sqlite` file is in both, and a `photos` folder holds a copy of your item photos in both.
   **If it fails:** Read the red message. `The external drive or folder was not found` means the parent folder of `BACKUP_EXTERNAL_DIR` does not exist: create `C:\Users\Maneesha\Desktop\ExternalDriveTest` and try again.

8. **Do:** In the history row, click **Check again**.
   **Expect:** A green message `shopmanager-...sqlite: on this PC healthy; on the external drive healthy.`

9. **Break it on purpose (the copy goes missing):** In PowerShell delete the external copy of that backup (use the file name you saw):
   ```powershell
   Remove-Item "C:\Users\Maneesha\Desktop\ExternalDriveTest\AurexBackups\shopmanager-<date>-<time>.sqlite"
   ```
   Then on the Backups page click **Check again** on the same row.
   **Expect:** A **red** message saying `on this PC healthy; on the external drive missing.` The row's check column changes to **Check failed** and a red notice `The latest backup failed its check. Make a new backup.` appears. Click **Back up now**: the new backup is healthy and the notice goes.
   **If it fails:** Make sure you deleted the file from the external folder, not from `backups\`.

10. **Break it on purpose (the external drive is not plugged in):** Stop the backend (Ctrl+C in its window). In `backend\.env` change the line to a drive that does not exist, for example:
    ```text
    BACKUP_EXTERNAL_DIR=Z:\AurexBackups
    ```
    (use a letter that is not used on your PC). Start the backend again (`npm.cmd start`), refresh the website, open **Backups** and click **Back up now**.
    **Expect:** The backup is saved on the PC, but the history row says **Drive not found** and a **red** notice says `The external drive or folder was not found: Z:\`. Now click **Dashboard** (or any page): a **red strip** at the top says **Backup problem** with the same message and an **Open Backups** link. The backend window prints a `WARNING` line too.
    **If it fails:** If there is no red strip, press F5 (the strip checks every 5 minutes and when a page opens).

11. **Do:** Put the setting back to the working folder (`BACKUP_EXTERNAL_DIR=C:\Users\Maneesha\Desktop\ExternalDriveTest\AurexBackups`), stop and start the backend, refresh, open **Backups** and click **Back up now**.
    **Expect:** The red strip and notices are gone: `Backups are healthy...`. (The backend also retries waiting copies by itself every 10 minutes.)

12. **Do (what "no external folder" looks like):** Leave `BACKUP_EXTERNAL_DIR` empty for a moment if you like, restart, open **Backups**.
    **Expect:** A yellow (not red) notice `No external drive folder is set (BACKUP_EXTERNAL_DIR), so backups stay on this PC only.` and **no** red strip. Put the folder back afterwards.

### Part C: restore on a fresh database (the drill)

13. **Do:** Pick the newest backup file name from the `backups\` folder and check it, then restore it into a **new** file (this touches nothing real):
    ```powershell
    cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
    npm.cmd run backup:verify -- ..\backups\shopmanager-<date>-<time>.sqlite
    npm.cmd run backup:restore -- ..\backups\shopmanager-<date>-<time>.sqlite --to ..\database\restore-test.sqlite
    ```
    **Expect:** The first command prints that the backup is healthy. The second prints `Restored and checked: ...\database\restore-test.sqlite`.
    **If it fails:** `The backup file was not found` means the file name is wrong; copy it exactly from the `backups\` folder.

14. **Do:** Start a **second** backend on the restored file, in a **new** PowerShell window, while the first keeps running. It gets its own backup folders so it cannot mix with your real backups:
    ```powershell
    cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
    $env:DATABASE_FILE = "database\restore-test.sqlite"
    $env:PORT = "3001"
    $env:BACKUP_DIR = "database\restore-test-backups"
    $env:BACKUP_EXTERNAL_DIR = "database\restore-test-backups\external"
    npm.cmd start
    ```
    Open `http://localhost:3001` and sign in with your usual username and password.
    **Expect:** You can sign in. The **Dashboard**, **Customers** and **Stock** pages show the same records as at the moment of that backup. (This website address is a different "browser identity" from `localhost:3000`, so it is not an approved shop computer: pages such as **Invoices**, **Audit history** and **Backups** ask you to pair the computer. That is expected.)
    **If it fails:** If it says the port is in use, a second backend is already running on 3001: close it first.

15. **Do:** Close the second window (Ctrl+C), then clean up:
    ```powershell
    Remove-Item Env:DATABASE_FILE, Env:PORT, Env:BACKUP_DIR, Env:BACKUP_EXTERNAL_DIR
    cd C:\Users\Maneesha\Desktop\Learnings\shopify\database
    Remove-Item restore-test.sqlite*
    Remove-Item -Recurse restore-test-backups -ErrorAction SilentlyContinue
    ```
    **Expect:** No errors. Your real database `shopmanager.sqlite` was never touched. (A real restore onto the shop PC is the Phase 6 checklist: stop the backend, run `npm.cmd run backup:restore -- <file>`, type `RESTORE`. It also copies missing item photos back from `backups\photos`.)

16. **Do:** Look at `backups_history` in DB Browser (optional), or at the audit history.
    **Expect:** Each backup you made has a `backup_created` row, each **Check again** has a `backup_verified` row (with the result), and the failed or missing-drive cases are in the history rows.

**Phase 17 works if** the audit history lists, filters and cannot be changed; **Back up now** makes a checked backup with a copy on the external folder and its photos; **Check again** detects a missing copy; an unplugged drive gives a red message and the red strip on every page, and it clears when the drive is back; and a backup can be restored into a fresh database file that starts and shows the same records.

---

## Phase 18 manual checklist: reports with Excel and PDF

**What we built:**
- Nine more report tabs on **Reports**: **Sales**, **Stock by item**, **Stock by weight**, **Expense report** (every expense, or added up by day, month or year), **Customer dues**, **Payments**, **Old gold**, **Orders** and **Audit**. **Profit and loss** and **Expenses** (where you enter expenses) are still there.
- Every report has **Download Excel** and **Download PDF**. The shop computer builds each report **once** as a table; the screen, the Excel file and the PDF are all made from that same table, so they show the same figures. Excel keeps real numbers and dates (you can add them up and sort them); money is in rupees with 2 decimals, weights in grams with 3 decimals.
- Every download is recorded in the audit history as `report_exported`, because it takes business data out of the system.
- Reports (and profit figures) are for the approved shop computer only, not the phone.

Use a period that contains your test data (**This month** is the default; choose **This financial year** if your invoices are older).

1. **Do:** Click **Reports**.
   **Expect:** Tabs: **Profit and loss, Expenses, Sales, Stock by item, Stock by weight, Expense report, Customer dues, Payments, Old gold, Orders, Audit**.

2. **Do:** Click **Sales**.
   **Expect:** A table of your issued invoices in the period: Invoice, Date, Customer, Items total, Discount, Other charges, Tax, Total, Old gold credit, Advance used, Balance due, and a bold **Total** row at the bottom. A note says cancelled invoices are not included. Compare the number of rows and two totals with the **Invoices** page.
   **If it fails:** `Choose both dates.` means a date box is empty. `The start date must not be after the end date.` means From is after To.

3. **Do:** Click **Download Excel**, then open the saved `sales.xlsx` (browser Downloads folder) in Excel.
   **Expect:** Row 1 is `AUREX - Sales`, row 2 the period, row 4 the headings, then one row per invoice and a bold total row. Click a money cell: it is a **number** (for example `40602.8`, shown `40,602.80`), not text. Dates show like `27 Nov 2026`. The values equal the screen.

4. **Do:** Click **Download PDF** and open `sales.pdf`.
   **Expect:** The same table in the same order with the same figures. On a long report the heading row repeats on each page.

5. **Do:** Click **Profit and loss**, check the screen, then **Download Excel** and **Download PDF**.
   **Expect:** In the files: `Sales`, `Cost of the goods sold`, `Gross profit` (bold), one line per expense category, `Expenses`, `Net profit` or `Net loss` (bold, negative with a minus sign), and the notes. Each amount equals the screen.

6. **Do:** Click **Expense report**. Look at **Every expense**, then choose **By day**, **By month** and **By year** in the **Show** box.
   **Expect:** Every expense lists date, category, what it was for, how it was paid and the amount, with a total. The grouped views show the period, how many expenses, and the amount, with a total. **The total is the same in all four views** (and equals the `Expenses` line of **Profit and loss** for the same dates; cancelled expenses are never counted).

7. **Do:** Click **Stock by item**, then **Stock by weight**.
   **Expect:** **Stock by item**: one row per piece still in stock (sold pieces are not there) with weights and cost; compare with the **Stock** page. **Stock by weight**: one row per metal and purity with pieces, piece weight, loose metal weight, total and cost. Weights are not added across different metals.

8. **Do:** Click **Customer dues**.
   **Expect:** Each customer who still owes money, their unpaid invoices, the oldest invoice date and the balance; the total equals the amount shown on the **Dashboard** as money still to receive.

9. **Do:** Click **Payments**, **Old gold**, **Orders** and **Audit** (each has the period boxes; **Audit** includes `report_exported` rows for your own downloads).
   **Expect:** Payments: money received is positive, refunds and supplier payments negative, with **Net received** at the bottom. Old gold: one row per entry with weight, valuation, deduction and final value. Orders: items, order value and advance held. Audit: oldest first. For each, **Download Excel** and **Download PDF** work and show the same rows as the screen.

10. **Do (the audit trail of downloads):** Click **Audit history** in the menu and search for `report_exported`.
    **Expect:** One row for every file you downloaded, with your name. **Details** shows the report name, format and dates.

11. **Break it on purpose (bad dates):** On **Sales**, set **From** after **To** (for example From `2026-12-01`, To `2026-11-01`).
    **Expect:** A red message `The start date must not be after the end date.` No table. Click **This month** to recover.

12. **Break it on purpose (not signed in):** Sign out, then open `http://localhost:3000/api/reports/table/sales/xlsx` in the browser address bar.
    **Expect:** `{"error":"Please sign in.","code":"SIGN_IN_REQUIRED"}` and no file. Sign in again.

13. **Break it on purpose (a spreadsheet trick):** On **Expenses** add an expense with the description `=1+1` and a small amount, then open **Expense report** and **Download Excel**.
    **Expect:** In Excel the description cell shows the text `=1+1` and does **not** calculate to 2. (Cancel that expense afterwards with its **Cancel** button.)

**Phase 18 works if** every report appears on screen, each downloads as Excel and as PDF, the numbers in the files equal the screen (and the totals agree across Sales, Profit and loss, Dashboard, Customer dues and Payments), and a download without signing in is refused.

---

## Phase 19 manual checklist: multi-user, security and money tests

**What we built:** a large set of automated tests (they run with `npm.cmd test`; this phase added 24 tests in three files) and a few fixes they found:
- **`tests/phase19-security.test.js`** (10 tests): it reads every route from the source code and proves that each one refuses a request that is not signed in, that each computer-only route refuses a phone, a made-up computer key, a phone that only *claims* to be a computer and a computer that was switched off, and that a person who must change their password can do nothing else. It sends hundreds of odd requests (broken JSON, huge numbers, SQL text, bad ids) to every route and requires that none causes a server error. It checks that answers and the audit history never contain passwords, hashes, tokens or computer keys, that other websites get no permission, that file paths cannot escape the website folder, and that the database file is never served.
- **`tests/phase19-multiuser.test.js`** (9 tests): two staff members on two computers acting at the same moment: selling the same ring (one sale, one clear refusal), taking metal from one pool (never below zero), 12 simultaneous invoices (12 different gap-free numbers, each audit row names the right person), over-paying and over-refunding, the same request sent six times at once (saved once), cancelling the same invoice twice, and moving the same order at the same time.
- **`tests/phase19-financial.test.js`** (5 tests): 4,000 random prices checked against an independent calculation of the shop's rounding rule (once, half rounds up), the phone's estimate calculator checked to give **exactly** the same amounts as the backend, and two random "busy days" after which every total, stock balance, invoice number, payment balance, report and audit row is checked for consistency.
- **Bugs found and fixed:** (1) two backups requested at the same moment could clash and fail; (2) impossible dates such as `2026-13-45` in some web addresses gave a server error instead of a clear message. The new tests would have caught both.

1. **Do:** Run only the Phase 19 tests:
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   node --test tests/phase19-security.test.js tests/phase19-multiuser.test.js tests/phase19-financial.test.js
   ```
   **Expect:** Lines starting with `✔` for each test and at the end `tests 24`, `pass 24`, `fail 0`.
   **If it fails:** Send me the first line that starts with `✖` and the lines under it.

2. **Do:** Run the whole backend suite once more:
   ```powershell
   npm.cmd test
   ```
   **Expect:** `pass 194` and `fail 0`.

3. **Do (two people, one shop, by hand):** Open a **normal** browser window on `http://localhost:3000` and sign in as yourself (approved computer). Open a **private/incognito** window on the same address and sign in as a **different staff member** (add one on **Staff** first if needed). The private window is **not** an approved computer.
   **Expect:** In the private window, **Dashboard**, **Customers**, **Stock** and **Rates** work, but pages such as **Invoices**, **Payments** and **Reports** ask to **pair the computer** and do not show business records. In the normal window nothing changes for you when the other person signs in or out.

4. **Break it on purpose (the second person tries anyway):** In the private window, open `http://localhost:3000/api/audit` in the address bar.
   **Expect:** `{"error":"Please sign in.","code":"SIGN_IN_REQUIRED"}`. (The address bar does not send the sign-in; the automated test covers the signed-in phone case with `403`.)

5. **Do (two people, one ring):** Approve the private window as a second computer (**Computers** → create a code in the normal window → enter it in the private window). In **both** windows open **Invoices** and prepare an invoice for the **same** ring, for the same customer. Issue it in the first window, then issue it in the second.
   **Expect:** The second window shows a red message that the piece is no longer available (it was just sold). Only **one** invoice exists for that ring on the **Invoices** page, and the invoice numbers have no gap.
   **If it fails:** Tell me the exact message and what the Invoices page shows.

6. **Do (the books balance, spot check):** Compare these four figures for the same month: **Reports → Sales** total, **Reports → Profit and loss** `Sales`, the **Dashboard** `Sales this month`, and the sum of the totals on the **Invoices** page for issued invoices.
   **Expect:** They agree (Profit and loss and the Dashboard leave out tax, which is currently switched off, so they equal the Sales total).

**Phase 19 works if** all 24 Phase 19 tests pass, the whole backend suite shows `pass 194` and `fail 0`, a second signed-in person on a non-approved computer cannot reach money records, and two people trying to sell the same ring end with exactly one invoice.

---

## After the checklist

Tell me which steps passed and which failed (the step number and what you saw). When you confirm this round works, remember to commit with git:

```powershell
cd C:\Users\Maneesha\Desktop\Learnings\shopify
git add .
git commit -m "Phases 17 to 19: audit history, backups, reports, security and money tests"
```
