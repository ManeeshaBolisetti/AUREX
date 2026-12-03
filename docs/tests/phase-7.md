# Phase 7 manual checklist: rates (enter, current rate with its date, history)

**What we built:**
- **Rates page on the website** (menu **Rates**): the current rate for every metal and purity with its date and who entered it, a form to enter a new rate, and the full history (filter by metal and purity). A purity with no rate shows **No rate yet**; if today's rate is not entered, the last rate stays in use and the page says **Today's rate not entered** next to its date.
- **Rates tab on the phone:** the same current rates with their dates, and a form to enter a rate while connected. Without a connection it shows the rates saved on the phone and says a rate cannot be entered (nothing is queued for later).
- **Safe saving:** pressing Save twice, or a retry after a bad connection, saves **one** rate. Old rates are never changed or deleted (the database refuses it); to fix a mistake, enter the correct rate again. A day can have several rates: the newest entry is the one in use, and all stay in the history.
- **Audit:** every new rate writes a `rate_added` row that includes the previous rate.
- A rate cannot be dated in the future. If no date is given, today's date is used.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`.

## Part A: automated tests

1. **Do:**
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   npm.cmd test
   cd ..\computer
   npm.cmd test
   npm.cmd run build
   cd ..\mobile
   npm.cmd test
   ```
   **Expect:** Backend ends with `pass 78` and `fail 0`. Website ends with `Tests  39 passed (39)` and the build says `built in`. Phone ends with `Tests: 64 passed, 64 total`. (If you run this after Phases 8 and 9 were added, the numbers will be higher; `fail 0` is what matters.)
   **If it fails:** Run `npm.cmd install` in that folder and try again.

## Part B: the website

Start the backend in one PowerShell window (`cd backend`, then `npm.cmd start`) and open `http://localhost:3000`. Sign in on the approved shop computer.

2. **Do:** Click **Rates** in the menu.
   **Expect:** Three boxes: **Current rates** (a row for each gold and silver purity), **Enter a new rate** and **Rate history**. Rows you saved earlier with `rate:add` show their rate and date; the rest say **No rate yet**.
   **If it fails:** If the menu has no **Rates** button, run `npm.cmd run build` in the `computer` folder, restart the backend and refresh the page (Ctrl+F5).

3. **Do:** In **Enter a new rate** choose **Gold 22K**, type `7250.50` in **Rate per gram (Rs.)**, leave the date as today, and click **Save rate**.
   **Expect:** A green message `Saved: Gold 22K = Rs. 7,250.50 per gram, dated <today>.` The **Gold 22K** row under **Current rates** now shows `Rs. 7,250.50`, today's date and a green **Today's rate** tag, with your name under **Entered by**. The same rate is the first row of **Rate history** with a **Current** tag.

4. **Do:** Enter another rate for **Gold 22K**: `7300`, and click **Save rate**.
   **Expect:** The current rate becomes `Rs. 7,300.00`. In the history both rows are still there; only the newest has **Current**.

5. **Do:** Enter a rate for **Gold 22K** with the date set to **a week ago**: `7000`.
   **Expect:** It appears in the history in its date position, but **Current rates** still shows `Rs. 7,300.00` (the newest date wins, not the last typed).

6. **Do:** Enter **Silver 925**, `90`, with yesterday's date.
   **Expect:** In **Current rates** the Silver 925 row shows `Rs. 90.00`, yesterday's date and an orange tag **Today's rate not entered**. This is the "last known rate and its date" rule.

7. **Do:** In **Rate history** choose **Gold 22K** in the **Show** list.
   **Expect:** Only Gold 22K rows. Choose **All metals and purities** to see everything again.

8. **Break it on purpose. Do:**
   - Type `7250.555` and click **Save rate**.
   - Type `abc` and click **Save rate**.
   - Try to choose a date in the future.
   **Expect:** For the first two, a red message `Enter the rate in rupees per gram, with at most 2 decimals, for example 7250.50.` and nothing saved. The date box does not allow dates after today (if you force one, the backend answers `A rate cannot be dated in the future.`).

9. **Break it on purpose (double click). Do:** Type `7310` and click **Save rate** twice very fast.
   **Expect:** Only **one** new row with `Rs. 7,310.00` in the history (not two).
   **If it fails:** If two rows appear, tell me immediately.

10. **Check the records. Do:** Open `database\shopmanager.sqlite` in DB Browser for SQLite → **Browse Data** → table `metal_rates`, and then table `audit_logs`.
    **Expect:** One `metal_rates` row for every rate you entered (amounts in `rate_per_gram_paise`, so `7250.50` is `725050`). In `audit_logs`, one `rate_added` row for each, and `previous_values` holds the earlier rate for that purity.
    **Break it on purpose:** in the **Execute SQL** tab run `update metal_rates set rate_per_gram_paise = 1;` **Expect:** an error that rates cannot be changed. Do not click **Write Changes**.

## Part C: the phone

Start the phone app as in the Phase 5 checklist (Android emulator: `npx.cmd expo start --android` in `mobile`) and sign in. The backend must be running.

11. **Do:** Tap the **Rates** tab.
    **Expect:** A green box `Rates are up to date (received <time>).` and a list of every purity with its rate and date. The rates you entered on the website are there, with `Today's rate not entered. Last rate: <date>` in orange where the date is not today.

12. **Do:** Under **Enter a new rate** tap **Gold 22K**, type `7400` and tap **Save rate**.
    **Expect:** A green `Saved: Gold 22K = Rs. 7,400.00 per gram, dated <today>.` and the Gold 22K row shows `Rs. 7,400.00`. Check the website **Rates** page: the same rate is there, entered by you.

13. **Do:** Tap the **Estimate** tab, choose Gold 22K, type weight `10` and tap **Calculate**.
    **Expect:** Rate `Rs. 7,400.00` is used (`Rate (saved, <date>)`), metal value `Rs. 74,000.00`. The phone saved the new rate.

14. **Break it on purpose. Do:** Type `7400.999` and tap **Save rate**.
    **Expect:** A red message about at most 2 decimals. Nothing saved.

15. **Break it on purpose (offline). Do:** Stop the backend (`Ctrl+C`). On the phone tap **Home**, then **Rates**.
    **Expect:** An orange box `No connection to the shop computer. Using the rates saved on this phone on <date and time>...` The saved rates still show with their dates, and instead of the form you read `Connect to the shop computer to enter a rate. Rates are never saved on this phone for later.` Start the backend again and tap **Rates**: the green box and the form return.

**Phase 7 works if:** the automated tests pass; a rate entered on the website or on the phone shows up on the other with its date and the person's name; the newest effective date (then the newest entry) is the current rate and every older rate stays in the history; a purity with no rate says **No rate yet** and an old rate says **Today's rate not entered**; bad amounts, future dates and double clicks save nothing extra; the phone shows the saved rates with a warning offline and does not allow entering a rate; and `metal_rates` and `audit_logs` hold the rows described in step 10.

**Remember:** after you have tested, commit with git (for example `git add -A`, then `git commit -m "phase 7: rates"`).
