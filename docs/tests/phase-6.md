# Phase 6 manual checklist: phone rates, safe stock changes, backup and restore

**What we built:**
- **Rates saved on the phone.** While the phone is connected it keeps the newest rate for every purity. With no connection it still works out an estimate from those saved rates and shows their date. A rate you type always wins over a saved one. Gold and silver are separate.
- **Estimate calculator** (new **Estimate** tab). One item: metal value, making charge (%), optional discount (amount or %), total. Nothing is saved. Tax is not included.
- **One rounding rule:** every amount that comes from a multiplication or a percentage is rounded to the nearest paisa, and exactly half a paisa rounds **up**. (Written in `mobile/src/calc/estimate.js` and tested.)
- **Safe stock changes.** If the phone sends the same request twice (a bad connection), it is applied once. If two people change the same stock at the same moment, only one change is accepted; the other is told what the stock is now. Stock can never go below zero. Phase 8 reuses this for every stock screen.
- **Backups.** A daily automatic backup (after 02:00 PC time; if the PC was off, as soon as the backend starts), a manual backup command, a health check of every backup, an automatic copy to an external drive (checked to be identical), a history, and a restore command. Restoring never happens by accident.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`.

## Part A: automated tests

1. **Do:**
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   npm.cmd test
   cd ..\mobile
   npm.cmd test
   ```
   **Expect:** Backend ends with `pass 71` and `fail 0`. Phone ends with `Tests: 59 passed, 59 total`.
   **If it fails:** Run `npm.cmd install` in that folder and try again.

## Part B: backups on the shop PC

Nothing needs a database update: the `backups_history` table already exists from Phase 4.

2. **Do:** Make a backup right now:
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   npm.cmd run backup:now
   ```
   **Expect:** `Backup saved and checked: ...\backups\shopmanager-<date>-<time>.sqlite` followed by `WARNING: no external drive folder is set ...`. Open the `backups` folder: there is **one** file ending `.sqlite` (and nothing ending `-wal`, `-shm` or `.partial`).
   **If it fails:** If it says it could not make a backup, make sure `database\shopmanager.sqlite` exists (run `npm.cmd run migrate`).

3. **Do:** Check that backup is healthy (use the real file name):
   ```powershell
   npm.cmd run backup:verify -- ..\backups\shopmanager-<date>-<time>.sqlite
   ```
   **Expect:** `The backup is healthy.`
   **If it fails:** Check the file name (press Tab after typing `..\backups\sh` to complete it).

4. **Break it on purpose. Do:** Check a damaged file:
   ```powershell
   "this is not a database" | Set-Content ..\backups\fake.sqlite
   npm.cmd run backup:verify -- ..\backups\fake.sqlite
   Remove-Item ..\backups\fake.sqlite
   ```
   **Expect:** `The backup is NOT usable: The file could not be read as a database: file is not a database`
   **If it fails:** If it says healthy, tell me immediately.

### The external drive

For this test we pretend a folder is the external drive. Later you will point it at your real drive.

5. **Do:** Open `backend\.env` (the same file that has `PORT` and `DATABASE_FILE`) and add these lines at the end (see `backend\.env.example` for the explanation of each):
   ```
   BACKUP_EXTERNAL_DIR=C:\PretendDrive\AurexBackups
   BACKUP_TIME=02:00
   ```
   Save the file. Then run `npm.cmd run backup:now` again.
   **Expect:** `Backup saved and checked: ...` then `WARNING: not copied to the external drive. The external drive or folder was not found: C:\PretendDrive`. This is the "drive is not plugged in" case: the backup on the PC still succeeds.
   **If it fails:** If it says "Copied", the folder `C:\PretendDrive` already exists; rename it and repeat.

6. **Do:** "Plug in the drive" by creating the folder, then back up again:
   ```powershell
   New-Item -ItemType Directory C:\PretendDrive
   npm.cmd run backup:now
   ```
   **Expect:** `Copied to the external drive and checked.` The folder `C:\PretendDrive\AurexBackups` now holds the new backup file, with the same name as in `backups`.
   **If it fails:** Read the WARNING line; it names the problem.

7. **Do:** Look at the history. Open `database\shopmanager.sqlite` in DB Browser for SQLite → **Browse Data** → table `backups_history`.
   **Expect:** A row per backup you made. `status` = `completed`, `verification_status` = `ok`. The first rows have `external_copy_status` = `not_attempted` and `drive_missing`; the last has `copied`. In table `audit_logs`, rows with `action` = `backup_created`.
   **If it fails:** Close DB Browser without writing changes. Never edit these tables by hand.

### Test restore (nothing real is touched)

8. **Do:** Restore the newest backup into a brand-new test database, then look inside it:
   ```powershell
   npm.cmd run backup:restore -- ..\backups\shopmanager-<date>-<time>.sqlite --to ..\database\restore-test.sqlite
   $env:DATABASE_FILE = 'database/restore-test.sqlite'
   npm.cmd run db:tables
   Remove-Item Env:DATABASE_FILE
   ```
   **Expect:** `Restored and checked: ...\database\restore-test.sqlite`. `db:tables` shows the same tables and about the same row counts as your real database (for example the same number of users).
   **If it fails:** If it says the backup cannot be used, run step 3 on that file.

9. **Do:** Remove the test database:
   ```powershell
   Remove-Item ..\database\restore-test.sqlite*
   ```
   **Expect:** No message. Your real database was never touched.

### Real restore (practise now, while the data is only test data)

10. **Break it on purpose. Do:** Start the backend (`npm.cmd start` in `backend`). In a **second** PowerShell window run:
    ```powershell
    cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
    npm.cmd run backup:restore -- ..\backups\shopmanager-<date>-<time>.sqlite
    ```
    **Expect:** `The backend is still running on port 3000. Stop it first ...` Nothing changed. Now stop the backend with `Ctrl+C` in its window.
    **If it fails:** If it asks you to type RESTORE while the backend runs, press Ctrl+C and tell me.

11. **Do:** With the backend stopped, run the same command. When it asks, type `no` and press Enter. Then run it again and this time type `RESTORE`.
    **Expect:** After `no`: `Cancelled. Nothing was changed.` After `RESTORE`: `Restored and checked: ...\database\shopmanager.sqlite` and `Safety copy of the previous database: ...\backups\before-restore-<date>-<time>.sqlite`. Start the backend again and sign in on the website: it works, with the data as it was at the time of that backup.
    **If it fails:** If anything looks wrong, stop the backend and restore the safety copy the same way (`npm.cmd run backup:restore -- ..\backups\before-restore-....sqlite`).

### The daily automatic backup

12. **Do:** Start the backend: `npm.cmd start` in `backend`.
    **Expect:** A line `Daily backup: 02:00 to ...\backups, then copied to C:\PretendDrive\AurexBackups`. If it is already past 02:00 and no automatic backup was made today, within a few seconds you also see `Daily backup saved: shopmanager-... (external copy: copied)` (this is the "PC was off at 02:00" catch-up). In `backups_history` a row with `backup_type` = `automatic` appears, and its audit row is made by **System**.
    **If it fails:** If you see `WARNING: the daily backup failed`, the reason follows on the same line.

13. **Do:** Stop the backend (`Ctrl+C`) and start it again.
    **Expect:** **No** second automatic backup (one per day). The backend checks again every 10 minutes while it runs.

14. **Break it on purpose. Do:** "Unplug the drive", then make a backup:
    ```powershell
    Rename-Item C:\PretendDrive PretendDrive-off
    npm.cmd run backup:now
    ```
    **Expect:** The WARNING about the drive not being found. Then "plug it back": `Rename-Item C:\PretendDrive-off PretendDrive`. While the backend is running, within 10 minutes it prints `Copied 1 earlier backup(s) to the external drive.` and the file appears in `C:\PretendDrive\AurexBackups`.
    **If it fails:** Waiting longer than 10 minutes means the backend was not running; start it.

**Before real data:** set `BACKUP_EXTERNAL_DIR` to your real external drive (for example `E:\AurexBackups`), delete the `C:\PretendDrive` folder, and keep the PC from sleeping at night (Windows power settings). A backup that sits only on the shop PC does not protect you if the PC fails. Backups are never uploaded to GitHub (the `backups` folder is ignored by git).

## Part C: rates and estimates on the phone

Use two PowerShell windows: one runs the backend (`npm.cmd start` in `backend`), the other is for commands. Start the phone app as in the Phase 5 checklist (Android emulator: `npx.cmd expo start --android` in `mobile`) and sign in.

15. **Do:** Save some rates (use your username; the amounts are rupees per gram). This stands in for the rate screen that arrives in Phase 7.
    ```powershell
    cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
    npm.cmd run rate:add -- yourusername gold 22K 7250.50
    npm.cmd run rate:add -- yourusername silver 925 90
    ```
    **Expect:** `Saved: GOLD 22K = Rs. 7250.50 per gram, dated <today>.` and `Saved: SILVER 925 = Rs. 90.00 per gram, dated <today>.` In `audit_logs` there are two rows with `action` = `rate_added`.
    **If it fails:** If it says no account was found, check the username spelling.

16. **Break it on purpose. Do:** `npm.cmd run rate:add -- yourusername gold 22K 7250.555`
    **Expect:** `The rate must be a number with at most 2 decimal places, such as 7250.50.` Nothing saved.

17. **Do:** On the phone tap the **Estimate** tab.
    **Expect:** A green box `Rates are up to date (received <time>).` Gold 22K is selected. Under **Rate per gram** it says `Leave empty to use the saved rate: Rs. 7,250.50 per gram, dated <today>. Check that it is still correct.`
    **If it fails:** If the box says `No rates are saved on this phone yet`, the phone could not reach the backend: check the address in **Settings** and that the backend is running.

18. **Do:** Type weight `10` and making charge `12`, tap **Calculate**.
    **Expect:** Metal value `Rs. 72,505.00`, Making charge (12.00%) `Rs. 8,700.60`, Subtotal `Rs. 81,205.60`, **Estimate total `Rs. 81,205.60`**, and `Rate (saved, <date>)`.

19. **Do:** Choose **Percent (%)** under Discount, type `5`, tap **Calculate**.
    **Expect:** Discount `- Rs. 4,060.28`, **Estimate total `Rs. 77,145.32`**.

20. **Do:** Choose **No discount**. Type `7000` in **Rate per gram**, tap **Calculate**.
    **Expect:** `Rate (entered)`, Metal value `Rs. 70,000.00`. (A rate you type wins over the saved one.)

21. **Break it on purpose. Do:** Choose **Gold 18K** (you saved no rate for it), clear the rate box, tap **Calculate**.
    **Expect:** A red `There is no saved rate for this purity. Enter a rate.` Also try weight `12.3456`: red message about at most 3 decimals. Nothing is calculated.

22. **Do (offline):** Stop the backend (`Ctrl+C`). On the phone tap **Home** and then **Estimate** again.
    **Expect:** The box turns orange: `No connection to the shop computer. Using the rates saved on this phone on <date and time>. They may be out of date.` Gold 22K still shows its saved rate and the calculation in step 18 gives the same answer.

23. **Do (offline, app restarted):** With the backend still stopped, close the app completely and open it again.
    **Expect:** `Cannot reach the shop computer`. Tap **Estimate calculator (works offline)**: the same calculator works with the saved rates; **Back** returns.
    **If it fails:** If the calculator shows `No rates are saved on this phone yet`, you signed out earlier (signing out forgets the saved rates) or never connected after step 15.

24. **Do:** Start the backend again. Save a new rate: `npm.cmd run rate:add -- yourusername gold 22K 7300`. On the phone tap **Home**, then **Estimate**.
    **Expect:** Back to the green box, and the hint now says `Rs. 7,300.00`. (Old rates stay in the database as history; only the newest is shown.)

## Part D: safe stock changes

There is no stock screen until Phase 8, so we try the rules directly with a small script. Keep the backend running.

25. **Do:** Make an empty pool of metal:
    ```powershell
    npm.cmd run pool:add -- yourusername "Gold 22K bulk" gold 22K
    ```
    **Expect:** `Created the empty pool "Gold 22K bulk" (id ...)`.

26. **Do:** Paste this whole block into PowerShell (it asks for your password; the characters are hidden):
    ```powershell
    $base = 'http://localhost:3000'
    $user = Read-Host 'Username'
    $secure = Read-Host 'Password' -AsSecureString
    $password = [System.Net.NetworkCredential]::new('', $secure).Password
    $login = Invoke-RestMethod -Method Post -Uri "$base/api/auth/login" -Headers @{ 'X-Client' = 'mobile' } -ContentType 'application/json' -Body (@{ username = $user; password = $password } | ConvertTo-Json)
    $h = @{ Authorization = "Bearer $($login.token)"; 'X-Client' = 'mobile' }
    $pool = (Invoke-RestMethod -Uri "$base/api/stock/pools" -Headers $h).pools | Where-Object name -eq 'Gold 22K bulk'
    function Send([string]$key, [int]$version, [int]$mg, [string]$reason) {
      try {
        $r = Invoke-WebRequest -Method Post -Uri "$base/api/stock/pools/$($pool.id)/adjustments" -Headers $h -ContentType 'application/json' -UseBasicParsing -Body (@{ idempotencyKey = $key; expectedVersion = $version; weightChangeMg = $mg; reason = $reason } | ConvertTo-Json)
        "$($r.StatusCode) $($r.Content)"
      } catch { "$($_.Exception.Response.StatusCode.value__) $($_.ErrorDetails.Message)" }
    }
    $key = [guid]::NewGuid().ToString()
    "1. add 10 g:          "; Send $key 1 10000 'Opening stock'
    "2. same request again:"; Send $key 1 10000 'Opening stock'
    "3. out-of-date stock: "; Send ([guid]::NewGuid().ToString()) 1 -2000 'Sold on phone'
    "4. too much:          "; Send ([guid]::NewGuid().ToString()) 2 -99000 'Oops'
    ```
    **Expect (the weights are in milligrams, so 10000 = 10 g):**
    1. `201 ... "replayed":false ... "weightMg":10000,"version":2`: added.
    2. `200 ... "replayed":true ... "weightMg":10000,"version":2`: the **same** answer, and **nothing added twice**.
    3. `409 ... "code":"STOCK_CHANGED" ...`: refused, and it tells you the current weight 10000 and version 2.
    4. `400 ... "code":"NOT_ENOUGH_STOCK"`: stock cannot go below zero.
    **If it fails:** If you see `401`, the username or password was wrong. If the pool is not found, repeat step 25.

27. **Do:** In DB Browser look at `stock_pools`, `stock_movements` and `audit_logs`.
    **Expect:** `stock_pools`: one row, `current_weight_mg` = 10000, `version` = 2. `stock_movements`: exactly **one** row (`movement_type` = `adjust`, `weight_change_mg` = 10000). `audit_logs`: rows `stock_pool_created` and `stock_adjusted` (the second shows the weight before and after).

**Phase 6 works if:** the automated tests pass; `backup:now` makes a checked backup and copies it to the external folder (and warns when the drive is missing); a test restore into a fresh database opens fine; a real restore is refused while the backend runs and keeps a safety copy; the daily backup happens once per day; the phone's Estimate tab saves rates while connected, still calculates from them offline with their date, lets a typed rate win, and asks for a rate when none is saved; and the repeated, out-of-date and too-large stock requests in step 26 behave as listed.

**Remember:** commit your work with git (`git add -A` then `git commit -m "phase-6"`). Do not enter real shop data until you have set your real external drive and practised a restore once more.
