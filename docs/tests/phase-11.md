# Phase 11 manual checklist: payments, refunds and suppliers

**What we built:**
- **Payments on an invoice (website).** On an invoice, **Record a payment** (a part or the whole balance; never more than is due) and **Give a refund** (never more than was received). The balance is always worked out from the real payment rows.
- **Advances for orders** and refunds of an advance are supported by the backend now; the order screens that use them arrive in Phase 13.
- **Payments page** with three tabs: **Who owes** (customers with unpaid invoices, largest first, with the total), **Payment history** (every payment in and out) and **Suppliers**.
- **Mistakes are reversed, never deleted.** **Reverse** adds an opposite row with your reason; the original stays and is tagged **Reversed**. A payment can be reversed once.
- **Suppliers:** add a supplier, record the **bills** you receive from them (and returns), **pay** them, and see what you still owe. A bill records the money owed only; you add the pieces or metal you received on the **Stock** page (the Add item form now has an optional **Supplier** choice).
- **Cancelling an invoice that received money:** refund the money first (**Give a refund**), then cancel the invoice (Phase 10's rule).
- **Phone:** the **Sales** tab has a **Payments** chip: who owes and the latest payments (view only).
- Every payment, refund, reversal, supplier and bill writes an audit row.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`. You need an issued invoice from Phase 10 (with some balance due) for Part B. No database update is needed.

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
   **Expect:** Backend `fail 0` (122 tests when Phases 7 to 11 are built). Website `Tests  99 passed (99)` and a `built in` line. Phone `Tests: 88 passed, 88 total`.
   **If it fails:** `npm.cmd install` in that folder and try again.

## Part B: payments on an invoice (backend running; open `http://localhost:3000`)

2. **Do:** **Invoices**, open an issued invoice that still has a balance due, click **Record a payment**. Type `1000` and click **Save payment**.
   **Expect:** `The payment was saved.` **Received** goes up by Rs. 1,000.00 and **Balance due** goes down by the same. A row appears under **Payments** (kind **Payment**, method **Cash**).

3. **Break it on purpose (too much). Do:** Click **Record a payment**, type an amount larger than the balance due, click **Save payment**.
   **Expect:** A red message `The amount cannot be more than Rs. ... (the balance due).` Nothing saved. (If you bypass the screen, the shop computer refuses it too.)

4. **Do:** Record a payment with **Paid by** = **UPI**, a **Reference** `UPI-123` and an earlier **Date**.
   **Expect:** The row shows `UPI (UPI-123)` and that date. A future date is refused.

5. **Break it on purpose (double click). Do:** Type an amount and click **Save payment** twice very fast.
   **Expect:** Only one payment row is added.

6. **Do:** Click **Give a refund**, type `500`, **Save refund**.
   **Expect:** `The refund was saved.` The row shows **Refund** with `-Rs. 500.00`; **Received** goes down by 500.00 and the balance due goes up by 500.00. A refund larger than **Received** is refused.

7. **Do:** Under **Payments** click **Reverse** on a payment, type a reason, click **Reverse the payment**.
   **Expect:** `The payment was reversed.` The original row now has a **Reversed** tag and no Reverse button; a **Reversal** row is added; the balance is back to what it was. Reversing the same payment again is not offered.

8. **Do (cancel after refund):** Make a new invoice with a payment received (Phase 10 step 7), try **Cancel invoice**: `Refund the payments first...`. Click **Give a refund** for the full amount received, then **Cancel invoice** with a reason.
   **Expect:** The invoice is cancelled and its pieces are back in stock.

## Part C: the Payments page

9. **Do:** Click **Payments** (tab **Who owes**).
   **Expect:** Customers with unpaid invoices, the number of unpaid invoices, the oldest invoice date, what each still has to pay, and `Total still to be received`. Customers with fully paid or cancelled invoices are not listed. Pay an invoice in full, click **Payments** again: that customer disappears.

10. **Do:** Click the **Payment history** tab. Change **Show** to **Money paid out**.
    **Expect:** All payments, newest first, with customer or supplier, kind (Payment, Advance, Refund, Paid to supplier, Reversal), the invoice number, method and who entered it. The filter shows only refunds and supplier payments.

11. **Do:** Click the **Suppliers** tab. Add a supplier `Bullion House`. Open it.
    **Expect:** `We owe them Rs. 0.00`. Adding the same name again says `There is already a supplier called ...`.

12. **Do:** In **Record a bill from this supplier** choose **Bill**, total `100000`, bill number `BH-101`, click **Save bill**. Then in **Pay this supplier** enter `40000` by **Bank transfer** and click **Save payment**.
    **Expect:** `We owe them Rs. 60,000.00`. The bill is listed under **Bills**; the payment under **Payments to this supplier** and in **Payment history** (kind **Paid to supplier**).
    Record a **Return** of `10000`: `We owe them Rs. 50,000.00`.

13. **Do:** Cancel the bill (**Cancel** next to it, reason). Then in **Payment history** reverse the supplier payment.
    **Expect:** The amounts update; because the bill was cancelled and the payment reversed, the supplier account follows the real rows (it can show `They owe us` if you paid more than the bills).

14. **Do:** On the supplier click **Edit details** and change the contact number; click **Switch off**.
    **Expect:** `Saved.` / `The supplier was switched off.` The supplier disappears from the list unless **Show switched-off suppliers** is ticked. A supplier is never deleted.

15. **Do:** **Stock > Add item**: a **Supplier (optional)** choice appears once a supplier exists. Add an item with a supplier.
    **Expect:** It saves as before.

16. **Check the records. Do:** In DB Browser for SQLite open `payments`, `suppliers`, `purchases`, `audit_logs`.
    **Expect:** Every payment is a row (amounts in paise; `direction` in/out; reversals have `reverses_payment_id` filled). `audit_logs` has `payment_invoice_payment`, `payment_refund`, `payment_supplier_payment`, `payment_reversed`, `supplier_created`, `purchase_recorded`.
    **Break it on purpose:** in **Execute SQL** run `update payments set amount_paise = 1;` and `delete from payments;` **Expect:** errors that payments cannot be changed or deleted. Do not click **Write Changes**.

## Part D: the phone

17. **Do:** On the phone open **Sales** and tap the **Payments** chip.
    **Expect:** **Customers who still owe** with the total and each customer's amount, and **Latest payments** with kind, customer, invoice, method and date; reversed payments say `(reversed)`. Nothing can be recorded here.

18. **Break it on purpose (offline). Do:** Stop the backend, tap **Home**, then **Sales > Payments**.
    **Expect:** `No connection to the shop computer. Payments are only shown while connected.` Start the backend again.

**Phase 11 works if:** the automated tests pass; payments and refunds change the balance exactly, can never be more than due or received, and a double click saves one; a reversal adds an opposite row once and leaves the original; **Who owes** matches the invoices; supplier accounts follow bills, returns and payments; and the payment rows and audit rows in step 16 cannot be edited or deleted.

**Remember:** after you have tested, commit with git.
