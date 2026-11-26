# Phase 2 manual checklist: backend and SQLite

**What we built:** a small backend (Express on Node.js) that opens the SQLite database file and answers `GET /health`. A backend is the program that sits between the apps and the database, so only it ever touches the data.

Open Windows PowerShell for each step. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`.

1. **Do:** Install the backend's packages (only needed once, or after packages change):
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   npm.cmd install
   ```
   **Expect:** It finishes with `found 0 vulnerabilities`, and a `node_modules` folder appears in `backend`.
   **If it fails:** Check your internet connection and that `node --version` works. Do not run it as administrator.

2. **Do:** Create your settings file (only needed once):
   ```powershell
   Copy-Item .env.example .env
   ```
   **Expect:** A file named `.env` appears in `backend`. It is hidden from Git.
   **If it fails:** If `.env` already exists, that is fine; leave it as it is.

3. **Do:** Run the automated tests:
   ```powershell
   npm.cmd test
   ```
   **Expect:** Four lines starting with a tick, then `pass 4` and `fail 0`. (A line saying `Health check failed: secret internal detail` is expected; the test breaks the database on purpose.)
   **If it fails:** Read the first red message. If it says a module is missing, repeat step 1.

4. **Do:** Start the backend and leave the window open:
   ```powershell
   npm.cmd start
   ```
   **Expect:** `Backend running on http://localhost:3000` and the path of your database file.
   **If it fails:** If it says the port is in use, the backend is already running (see step 8). Windows may ask about firewall access; if you have no administrator access, choose Cancel or Close for now.

5. **Do:** In your browser open `http://localhost:3000/health`.
   **Expect:** Text like `{"status":"ok","database":"connected","sqliteVersion":"3.54.1","journalMode":"wal","foreignKeys":true,...}`. `status` must be `ok` and `foreignKeys` must be `true`.
   **If it fails:** Check the PowerShell window from step 4 is still running and shows no red errors.

6. **Do:** Look at the database file: open `database\shopmanager.sqlite` in File Explorer.
   **Expect:** The file exists. Files ending in `-wal` and `-shm` may also appear while the backend runs; that is normal. These files are ignored by Git.
   **If it fails:** If the file is missing, the backend did not start; repeat step 4.

7. **Break it on purpose. Do:** Leave the first window running. Open a second PowerShell window and run:
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   npm.cmd start
   ```
   **Expect:** `Port 3000 is already in use. Is the backend already running?` and it stops. The first window keeps working; refresh `http://localhost:3000/health` to confirm.
   **If it fails:** If it says "Backend running" again, stop both windows and tell me.

8. **Do:** In the window from step 4, press `Ctrl+C`. Then refresh `http://localhost:3000/health`.
   **Expect:** The page can no longer be reached, which shows the backend has stopped.
   **If it fails:** If the page still works, another copy is running. Close any other PowerShell windows that ran `npm.cmd start`.

9. **Do:** Open `http://localhost:3000/nothing` while the backend is running.
   **Expect:** `{"error":"Not found"}`.
   **If it fails:** Check the address and that the backend is running.

**Phase works if:** the tests show `pass 4`, `/health` shows `status: ok` with `foreignKeys: true`, `database\shopmanager.sqlite` exists, a second copy refuses to start, and unknown pages return `Not found`.

**Not tested yet:** reaching the backend from a phone or another computer. Windows Firewall may block that without administrator approval; we will test it in Phase 3.

**Next:** please commit with Git once you confirm this phase works.
