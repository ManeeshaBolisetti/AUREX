# Phase 5 manual checklist: sign-in, staff and approved computers

**What we built:**
- **Separate accounts** with passwords stored only as scrambled hashes.
- **Sessions that expire:** a shop computer is signed out after 8 hours without use (24 hours at most); a phone stays signed in for up to 30 days.
- **Guess protection:** 10 wrong passwords in a row lock that username for 5 minutes.
- **Approved computers:** orders, invoices, payments and staff changes will only work from a computer that was approved with a one-time code. The phone can never do them.
- **Staff page** (add people, reset passwords, switch people off) and **Computers page** (approve, switch off).
- Everything above is written to the audit history.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`.

## Part A: get ready

1. **Do:** Update the database, and run the automated tests:
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   npm.cmd run migrate
   npm.cmd run db:tables
   npm.cmd test
   ```
   **Expect:** `migrate` says `Already up to date` (I already applied it) or `Batch ... run: 1 migrations`. `db:tables` shows `Tables: 37` and `Protection rules (triggers): 102`, with `sessions`, `devices`, `device_pairing_codes` and `login_attempts` at 0 rows. The tests end with `pass 51` and `fail 0`.
   **If it fails:** Run `npm.cmd install` and try again.

2. **Do:** Run the website and phone tests, and build the website:
   ```powershell
   cd ..\computer
   npm.cmd test
   npm.cmd run build
   cd ..\mobile
   npm.cmd test
   ```
   **Expect:** `Tests  33 passed (33)`, then `built in ...`, then `Tests: 38 passed, 38 total`.
   **If it fails:** Run `npm.cmd install` in that folder and try again.

## Part B: the first account

3. **Break it on purpose. Do:** Start creating the first account:
   ```powershell
   cd ..\backend
   npm.cmd run setup:first-user
   ```
   Type a username (for example `priya`), your full name, a password, and a **different** second password. While you type a password you will see a `*` for each character; the password itself is never shown. Pasting a password also works.
   **Expect:** `The two passwords are not the same. Nothing was created.`
   **If it fails:** If you can see the password characters as you type, or the window does not accept typing, tell me: this is the one part I could not test by typing myself.

4. **Do:** Run it again, and this time type the same password twice (at least 8 characters).
   **Expect:** `Done. The account "priya" was created.` and a code such as `K7P2-9XQM`. Keep this window open or write the code down: it works once and expires in 10 minutes.
   **If it fails:** If it says the password must be at least 8 characters, choose a longer one. If you created the account with an earlier version of this command and cannot sign in (a pasted password could be saved wrongly), fix it with `npm.cmd run user:reset-password -- yourusername` (see step 20).

5. **Do:** Run `npm.cmd run setup:first-user` a third time.
   **Expect:** `An account already exists, so this command does nothing.`
   **If it fails:** Nothing should be created; tell me if it asks for a username again.

## Part C: signing in on the website

6. **Do:** Start the backend and open the website:
   ```powershell
   npm.cmd start
   ```
   Then open `http://localhost:3000` in your browser.
   **Expect:** A **Sign in** page with AUREX, Username and Password.
   **If it fails:** If you see an old dashboard, run `npm.cmd run build` in the `computer` folder and refresh.

7. **Break it on purpose. Do:** Sign in with your username and a wrong password.
   **Expect:** A red message `Wrong username or password.` and the password box is cleared. (A username that does not exist gives exactly the same message.)
   **If it fails:** Tell me what message you see.

8. **Do:** Sign in with the right password.
   **Expect:** The **Dashboard** with `Welcome, <your name>`. The card **This computer** says **Not approved**.
   **If it fails:** Check the backend window for red errors.

9. **Do:** Click **Staff**.
   **Expect:** Instead of the staff list, a box titled **Approve this computer**. This is the rule working: this browser is not yet an approved computer.
   **If it fails:** If the staff list appears, tell me immediately.

10. **Do:** Enter the code from step 4 and a name such as `Shop PC`, then click **Approve this computer**.
    **Expect:** The **Staff** page opens with you in the list. **Dashboard** now says **Approved**.
    **If it fails:** If it says the code is wrong or expired, make a new one in PowerShell and try again: `npm.cmd run device:code -- priya` (in a second PowerShell window, in the `backend` folder).

## Part D: staff

11. **Do:** On **Staff**, add a person: username `asha`, a full name, and a temporary password (at least 8 characters).
    **Expect:** A green message that the person was added. They appear in the list marked **Must change password**.
    **If it fails:** Read the red message: it explains (for example a duplicate username).

12. **Do:** Click **Sign out** (bottom left), then sign in as `asha` with the temporary password.
    **Expect:** A page titled **Choose your own password**, with no menu. Type two different new passwords and click **Change password**: you get `The two new passwords are not the same.` Then type matching ones: you reach the Dashboard.
    **If it fails:** Tell me what you see.

13. **Do:** Click **Computers**, then **Create a code**.
    **Expect:** A code like `K7P2-9XQM` and a time it expires. The list shows **Shop PC** as **Approved**.
    **If it fails:** If it asks to approve this computer, the browser lost its approval; repeat step 10.

14. **Break it on purpose (second computer). Do:** Open a **private/incognito window** (this has no saved approval, like a different computer) at `http://localhost:3000`, sign in as `priya`, and click **Staff**.
    **Expect:** **Approve this computer** appears again. Enter the code from step 13 with the name `Test laptop`.
    **Expect:** Staff opens. Back in the normal window, **Computers** now lists **Test laptop** too. Try the same code again in another private window: `That code is wrong, already used, or has expired.`
    **If it fails:** If a code works twice, tell me immediately.

15. **Do:** In the normal window, on **Computers**, click **Switch off** next to **Test laptop** and confirm. Then, in the private window, click **Staff** again (or refresh).
    **Expect:** The private window goes back to **Approve this computer**. A switched-off computer stops working at once.
    **If it fails:** Refresh the private window and check again.

16. **Do:** On **Staff**, click **Reset password** next to `asha`, type a new temporary password, and click **Save**.
    **Expect:** A green message. Asha is signed out everywhere and shows **Must change password**. You cannot reset your own password here (there are no buttons on your own row); use **Change password** (bottom left) for yourself.
    **If it fails:** Read the red message.

17. **Do:** Click **Switch off** next to `asha`, then try to sign in as `asha` in the private window.
    **Expect:** `Wrong username or password.` Click **Switch on** to bring her back.
    **If it fails:** Tell me what you see.

## Part E: guessing protection

18. **Break it on purpose. Do:** In the private window, sign in as `asha` with a wrong password 10 times in a row.
    **Expect:** The first 9 give `Wrong username or password.`; the 10th gives `Too many wrong attempts. Try again in 5 minutes.` Now try the **correct** password: still refused. After 5 minutes the correct password works.
    **If it fails:** If you can keep guessing without being locked, tell me immediately.

## Part F: the audit history

19. **Do:** Show the most recent audit entries (read-only):
    ```powershell
    node -e "const D=require('better-sqlite3');const d=new D('../database/shopmanager.sqlite',{readonly:true});console.table(d.prepare('select created_at,user_name,action,module from audit_logs order by rowid desc limit 20').all());console.log('hash starts with:',d.prepare('select substr(password_hash,1,16) h from users where is_system=0 limit 1').get().h)"
    ```
    **Expect:** Rows such as `login`, `user_created`, `device_approved`, `pairing_code_created`, `login_failed`, `account_locked`, `password_reset`, `user_deactivated`. The last line starts with `scrypt$32768$8$1`, which shows the password is scrambled, not readable. No password appears anywhere.
    **If it fails:** If you see a readable password anywhere, tell me immediately.

## Part G: forgot your password

20. **Do:** Press `Ctrl+C` in the backend window, then run:
    ```powershell
    npm.cmd run user:reset-password -- asha
    ```
    Type a temporary password twice.
    **Expect:** `Done. asha can sign in with the new password and must then choose their own.` (This is the way back in if nobody can sign in. It only works on the shop PC.)
    **If it fails:** If it says no account was found, check the spelling of the username.

## Part H: the phone app (Android emulator)

I tested the phone's code against the real backend, and with automated tests of every screen, but I could not type into the emulator myself, so please check this part.

21. **Do:** Start the backend (`npm.cmd start` in `backend`). Start the emulator from Android Studio. Then:
    ```powershell
    cd C:\Users\Maneesha\Desktop\Learnings\shopify\mobile
    npx.cmd expo start --android
    ```
    **Expect:** The app opens on a **Sign in** screen showing `Shop computer: http://10.0.2.2:3000` (saved earlier). If it says the address is not set, tap **Set shop computer address**, enter `10.0.2.2:3000`, and tap **Save and test**, then go back.
    **If it fails:** If the emulator only shows its home screen, run the command again.

22. **Break it on purpose. Do:** Type your username and a wrong password, then tap **Sign in**.
    **Expect:** `Wrong username or password.` and the password box is cleared.

23. **Do:** Sign in with the right password.
    **Expect:** The Home screen says `Signed in as <your name>.` and the **Shop computer** card shows **Connected**. On **Settings** you see **Sign out**, **Change password** and the address.
    **If it fails:** If it says it cannot reach the shop computer, check the backend is running; if Android asks to allow access to nearby devices, tap **Allow**.

24. **Do:** Close the app completely and open it again.
    **Expect:** You are still signed in (the phone keeps its sign-in securely). Then tap **Sign out** on Settings: you return to **Sign in**.
    **If it fails:** Tell me what you see.

25. **Do:** On the website, reset `asha`'s password (step 16), then sign in as `asha` on the phone.
    **Expect:** A **Choose your own password** screen with no tabs, until you change it.

**Phase works if:** the tests pass (backend 51, website 33, phone 38); wrong passwords are refused and the 10th wrong try locks the username; an unapproved browser cannot reach Staff or Computers; one-time codes work once; switching a computer off stops it immediately; new or reset passwords must be changed; the audit history shows every action with no passwords in it; and the phone can sign in, stay signed in and sign out.

**Known limit:** the shop Wi-Fi uses plain HTTP, so a password could be captured by someone on the same Wi-Fi. The stored passwords are safe; the traffic is not. Do not use a password you use elsewhere until this is dealt with.

**Reminder:** commit with Git once you confirm this phase works.
