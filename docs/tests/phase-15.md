# Phase 15 manual checklist: dashboard

**What we built:**
- **Website Dashboard** and **phone Home screen** now show shop figures, all read from the saved records by the shop computer (nothing is typed or kept elsewhere):
  - **Today's rates** for every metal and purity, with a note when a rate is not from today.
  - **Sales today / this month** (issued invoices, without tax; cancelled invoices are left out), **money received today** (after refunds) and **still to receive** from customers.
  - **Orders** in progress, ready to hand over, **late** (delivery date passed) and **due within 7 days**.
  - **Stock** by metal and purity (pieces and weight) and **old gold held**.
  - **Latest backup** on the website, with a red warning if there is none, it failed, could not be verified, or was not copied to the external drive.
- **Profit is not on the dashboard or the phone**; it is only on **Reports** on the approved shop computer.
- If the figures cannot be loaded, the rest of the page still works and says why.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`. No database update is needed. Use the data you made in the earlier checklists (rates, an invoice today, an order, old gold, stock).

## Part A: automated tests

1. **Do:**
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   npm.cmd test
   cd ..\computer
   npm.cmd test
   npm.cmd run lint
   npm.cmd run build
   cd ..\mobile
   npm.cmd test
   ```
   **Expect:** Backend `fail 0` (152 tests when Phases 7 to 15 are built). Website `Tests  140 passed (140)`, no lint errors and a `built in` line. Phone `Tests: 93 passed, 93 total`.
   **If it fails:** `npm.cmd install` in that folder and try again.

## Part B: the website dashboard (backend running; open `http://localhost:3000`)

2. **Do:** Sign in and click **Dashboard**.
   **Expect:** `Welcome, <your name>. Figures for <today's date>.` Then **Today's rates**, a row of figure boxes (Sales today, Sales this month, Received today, Still to receive, Orders in progress, Orders late), **Stock in the shop**, **Old gold held**, **Latest backup**, and at the bottom **System** (the backend and this-computer status cards you already know).

3. **Do:** Check each number against the page where it came from:
   - **Sales today**: the total of today's invoices (Invoices page; cancelled ones do not count).
   - **Received today**: money received today on the Payments page, minus refunds today.
   - **Still to receive**: Payments > Who owes > total.
   - **Orders** counts: Orders page, Pending list (**late** = the expected delivery date has passed).
   - **Stock** weights: Stock page (pieces counted + weight kept in pools); **Old gold held**: Old gold > Held now.
   **Expect:** Every number matches. If one differs, tell me which one.

4. **Break it on purpose (a rate that is not from today). Do:** If you have not entered today's rate for silver (or any metal), look under **Today's rates**.
   **Expect:** A note `Silver 925 has no rate for today. Enter today's rate on the Rates page.` After you enter today's rate and click **Check again** (or reopen Dashboard), the note disappears.

5. **Break it on purpose (cancel an invoice). Do:** Cancel today's invoice that has no payment (Invoices > open it > Cancel invoice with a reason). Open **Dashboard** again.
   **Expect:** **Sales today** goes down by that invoice, **Still to receive** goes down, and the sold piece is back in **Stock**.

6. **Do:** Look at **Latest backup**. Run a backup if you have none:
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   npm.cmd run backup:now
   ```
   Then reopen **Dashboard**.
   **Expect:** `Automatic` or `Manual backup, completed, on <date and time>. Checked: yes. External drive copy: done.` (or `not done` with a red warning if the external drive is not connected). With no backup at all you see a red `No backup has been made yet...` warning.

## Part C: the phone Home screen (phone on the shop Wi-Fi, connected to the shop computer)

7. **Do:** Open the phone app and stay on **Home**.
   **Expect:** After the green "shop computer is working" card you see **Today's rates**, **Sales and money**, **Orders**, **Stock** and (if you hold any) **Old gold held**. The numbers match the website. There is **no profit** anywhere on the phone.

8. **Break it on purpose (offline). Do:** Turn off the phone's Wi-Fi (or stop the backend) and open **Home**.
   **Expect:** The connection card shows the shop computer cannot be reached, and no figures are shown (they are never saved on the phone). Turn Wi-Fi back on and tap **Check again**: the figures return.

## What to look at in DB Browser for SQLite

Open `database\shopmanager.sqlite` (read only): `invoices` (status `issued`, `invoice_date`, `total_paise`), `payments` (`paid_on`, `direction`), `orders` (`status`, `expected_delivery_date`), `items` and `stock_pools` (stock), `old_gold_ledger` (old gold held) and `backups_history` (the latest backup). The dashboard just adds these up.

**Phase 15 works if:** every dashboard figure matches the records it comes from, cancelling an invoice changes the figures at once, a missing rate or a missing backup copy is flagged, the phone shows the same figures only while connected, and no profit appears outside Reports.
