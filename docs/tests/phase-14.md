# Phase 14 manual checklist: expenses and profit and loss

**What we built:**
- **Reports page** (shop computer only; profit is private, so the phone does not show it) with two tabs: **Profit and loss** and **Expenses**.
- **Expenses:** rent, electricity, salaries and so on, each with a date (never in the future), category, what it was for, amount and how it was paid. An expense is **never deleted or edited**. A wrong one is **cancelled with a reason**: the row stays (marked *Cancelled*) and is left out of every total. You can add your own categories.
- **Profit and loss** for any period (this month, last month, this financial year, or your own dates). Everything is worked out from saved records, nothing is typed:
  - **Sales** = issued invoices in the period, without tax. Cancelled invoices are not counted.
  - **Cost of the goods sold** = the cost that left stock when those invoices were issued: a single piece's exact purchase cost, or metal from a pool at the pool's **weighted average cost** at that moment. A cancelled invoice's stock comes back, so its cost is not counted.
  - **Gross profit** = sales - cost. **Net profit** = gross profit - expenses (a **loss** shows as a minus amount).
  - **Money in and out:** payments received, refunds and old gold bought for cash, supplier payments and expenses paid, in the period.
  - **Profit on each invoice.**
- **Honest limit:** a made-to-order line (not taken from stock) has no recorded metal cost, so its whole value counts as profit. The report tells you how many such lines there are and marks the invoice with `*`.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`. No database update is needed. You need today's saved rate for gold 22K and an approved shop computer.

## Part A: automated tests

1. **Do:**
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   npm.cmd test
   cd ..\computer
   npm.cmd test
   npm.cmd run lint
   npm.cmd run build
   ```
   **Expect:** Backend `fail 0` (148 tests when Phases 7 to 14 are built). Website `Tests  136 passed (136)`, no lint errors and a `built in` line.
   **If it fails:** `npm.cmd install` in that folder and try again.

## Part B: expenses (backend running; open `http://localhost:3000`)

2. **Do:** Click **Reports > Expenses**. Choose **Rent**, what for `Shop rent`, amount `20000`, **Paid by** `Bank transfer`, leave the date empty, click **Save expense**.
   **Expect:** `The expense was saved.` The row appears under **Latest expenses** with today's date and `Rs. 20,000.00`; the total line says `Rs. 20,000.00`. Add a second one: **Electricity**, `Electricity bill`, `3500.50`, UPI.

3. **Break it on purpose. Do:** Press **Save expense** with nothing chosen; then with a category but no description; then amount `12.345`; then amount `0`.
   **Expect:** Clear red messages (`Choose the category.`, `Enter what the money was spent on.`, `Enter the amount in rupees, more than zero, with at most 2 decimals.`). Nothing is saved.

4. **Break it on purpose (future date). Do:** Type a date after today into **Date** (you may need to type it, the calendar may block it) and save.
   **Expect:** Either the calendar will not allow it, or a red message `An expense cannot be dated in the future.`

5. **Do:** Click **Cancel** next to the electricity row, press **Cancel the expense** with the reason empty; then type `Entered twice` and press it again.
   **Expect:** `Enter a reason for cancelling the expense.` first; then `The expense was cancelled.` and the row disappears from the list and from the total. Tick **Show cancelled expenses**: the row is back with a **Cancelled** tag and no Cancel button.

6. **Do:** Under **Add a category** type `Insurance` and click **Add category**; then type `insurance` again and add.
   **Expect:** The first is added (it is now in the **Category** list); the second is refused: `There is already an expense category called "Insurance".`

## Part C: profit and loss (check it by hand)

7. **Do:** Make sure you have, for this month: one invoice for a **piece from stock** and one **made-to-order** line (Invoices > New invoice), and the expense from step 2. Click **Reports > Profit and loss**.
   **Expect:** The period is this month. Check with a calculator:
   - **Sales** = the sum of your invoice totals (without tax).
   - **Cost of the goods sold** = the **purchase cost** you entered for the piece sold (plus the average cost of any pool metal sold).
   - **Gross profit** = sales - cost. **Net profit** = gross profit - expenses. If expenses are bigger, the last line says **Net loss** with a minus amount.
   - A blue note says `1 made-to-order line worth Rs. ... did not come from stock...` and that invoice is marked `*` under **Profit on each invoice**.
   If a number differs, tell me which one and the invoice numbers.

8. **Do:** Cancel one of the invoices (open it, **Cancel invoice**, with a reason; it must have no payment, or refund first). Return to **Reports > Profit and loss**.
   **Expect:** That invoice's sales **and** its cost are gone from the totals (sales and cost both go down).

9. **Do:** Click **Last month**, **This financial year**, then set **From** and **To** yourself.
   **Expect:** The figures change with the period. A period with no invoices shows `No invoices in this period.` and **Net profit** `Rs. 0.00`. Setting **From** after **To** shows `The start date must not be after the end date.`

10. **Do:** Look at **Money in and out**.
    **Expect:** `Received from customers` = payments you took in the period; refunds, old gold bought for cash and supplier payments are subtracted; `Expenses paid` = your active expenses. `Money left over` = what is left (negative if you paid out more than you received).

## Part D: who can see it

11. **Break it on purpose. Do:** Sign in on the **phone**.
    **Expect:** There is no Reports or Expenses on the phone (profit is private to the shop computer).

12. **Do (optional):** Open the website from a computer that is **not approved** (Reports page).
    **Expect:** It asks you to approve this computer first and shows no figures.

## What to look at in DB Browser for SQLite

Open `database\shopmanager.sqlite` (read only): table `expenses` (`status` is `active` or `cancelled`, the cancel reason is at the end of `notes`), `expense_categories`, `stock_movements` (`movement_type = 'sell'`, `cost_change_paise` is the cost that left stock, `reference_id` is the invoice) and `audit_logs` (`expense_recorded`, `expense_cancelled`).

**Phase 14 works if:** expenses can be added and cancelled but never deleted; the profit and loss figures equal your hand calculation (sales, cost of goods, gross profit, expenses, net profit); cancelled invoices and cancelled expenses are left out; and the report is available only on the approved shop computer.
