# Phase 12 manual checklist: old gold exchange

**What we built:**
- **Old gold is not new stock.** It is recorded on the new **Old gold** page with its test and value, in its **own ledger** (`old_gold_ledger`, never edited). It leaves that ledger only when it is melted **into a stock pool** (of the same metal and purity) or **sold to a refiner**.
- **Three kinds:** *Bought for cash* (the customer is paid the final value now; a payment out is recorded), *Exchanged for new jewellery* and *Kept as credit* (their value is credited on an invoice).
- **Value:** net weight (gross minus stone) x rate per gram (the saved rate, or one you type), rounded half up; minus a **deduction** (an amount, or a percentage of the value) = **final value**.
- **Testing:** record the real purity found by testing. The value is worked out again from the tested purity's rate; every test is kept in the ledger and the audit history. Gold bought for cash cannot be tested afterwards (it was paid for already), and credited gold cannot be re-valued.
- **On an invoice:** tick the customer's old gold in **Old gold credit**; its final value is taken off the invoice. The credit cannot be more than the invoice total. Cancelling the invoice releases the old gold so it can be used again.
- **Cancelling** an old gold record (before it is used or processed) reverses the cash payment for a cash purchase.
- Every step writes an audit row. The customer's account (website and phone) lists their old gold exchanges.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`. You need a customer, rates for gold 22K and 18K (**Rates** page) and, for step 9, a stock pool for gold 18K of kind *Old metal* (Stock > Metal pools). No database update is needed.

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
   **Expect:** Backend `fail 0` (131 tests when Phases 7 to 12 are built). Website `Tests  110 passed (110)` and a `built in` line. Phone `Tests: 88 passed, 88 total`.
   **If it fails:** `npm.cmd install` in that folder and try again.

## Part B: the Old gold page (backend running; open `http://localhost:3000`)

2. **Do:** Click **Old gold**, then **Record old gold**. Choose a customer, **Exchanged for new jewellery**, **Gold 22K**, gross `10.5`, stone `0.5`, a **Deduction** of **Percentage (%)** `5`. Click **Save old gold**.
   **Expect:** The record opens: net weight `10.000 g`, rate = the saved 22K rate, **Value** = 10 x rate, **Deduction** = 5% of the value (rounded to the paisa, half up), **Final value** = value minus deduction. Check it by hand. The **Old gold ledger** shows `Received +10.000`.

3. **Break it on purpose. Do:** Try gross `1` with stone `1`; a gold purity with no saved rate and no typed rate; no customer.
   **Expect:** Clear red messages (`net weight must be more than zero`, `No rate is saved for ... Enter the rate.`, `Choose the customer.`). Nothing saved.

4. **Do:** On the record click **Record the test result**, choose **18K**, add the note `Acid test`, **Save**.
   **Expect:** `The test result was saved.` The status is **tested**, `22K, tested as 18K`, the value is now worked out at the 18K rate, and the ledger has a `Tested` row (weight 0) with the details. Open **Held now**: the weight is listed as **Gold 18K**.

5. **Do:** Record a second old gold as **Bought for cash**, **Customer paid by UPI**, gross `4`.
   **Expect:** It saves. Open **Payments > Payment history**: a `Payment` row for the customer with a minus sign (money paid **out**) for the final value, method UPI. On the old gold record there is **no** `Record the test result` button.

6. **Do:** Open that cash purchase, click **Cancel this record**, leave the reason empty and Save; then type a reason and Save.
   **Expect:** `Enter a reason.` first; then status **cancelled**; the ledger shows `Cancelled -4.000`; **Payment history** shows the payment with a **Reversed** tag and an opposite **Reversal** row. **Held now** no longer counts it.

7. **Do:** Make an invoice (**Invoices > New invoice**) for the same customer with one piece. Under **Old gold credit** tick the exchange record from step 2.
   **Expect:** **Totals** show `Old gold credit - Rs. ...` and `Due after old gold`; `Balance after this payment` includes the credit. Issue the invoice.
   The invoice shows the **Old gold credit** line with the gold's description; the **Balance due** is reduced by the credit. The old gold record now says `Credited on invoice INV/...` and its test/cancel buttons are gone.

8. **Break it on purpose (too much credit). Do:** On a new invoice with a cheap item, tick old gold worth more than the invoice total.
   **Expect:** A red `The old gold credit (...) is more than the invoice total...` and **Issue invoice** is switched off. Untick it or add more items.

9. **Do:** Cancel the invoice from step 7 (it has no payment received), then open the old gold record. Click **Process (melt, move to stock, or sell)**: choose **Into a stock pool** and the 18K *Old metal* pool, **Save**.
   **Expect:** After cancelling the invoice the old gold is **available** again (it appears under *Old gold credit* on new invoices). After processing: status **processed**; ledger `Moved into stock -10.000 (pool name)`; in **Stock > Metal pools** the pool gained 10.000 g and its **cost** equals the old gold's final value; **Held now** is empty. Pools of another metal or purity are not offered.

10. **Do:** Record another old gold and process it as **Sold to a refiner** with the note `Sold to Refiner Ltd for Rs. 28,000`.
    **Expect:** A refiner sale needs that note. The ledger shows `Sold to a refiner`; stock is unchanged.

11. **Break it on purpose (two windows). Do:** Open the same record in two windows; process it in window 1; in window 2 (not refreshed) click **Save** on a test or cancel.
    **Expect:** `Someone else changed this record. Check it and try again.` and the page reloads.

12. **Check the customer account. Do:** **Customers**, open the customer.
    **Expect:** The **Old gold** list shows each exchange with its kind, metal, net weight, value and status. On the phone: **Sales > Customers**, the same customer, the same **Old gold** lines.

13. **Check the records. Do:** In DB Browser for SQLite: `old_gold_exchanges`, `old_gold_ledger`, `payments`, `audit_logs`.
    **Expect:** One `old_gold_exchanges` row per record (values in paise, weights in milligrams); the ledger rows `received`, `test_adjustment`, `processed_to_stock` / `sold_to_refiner` / `adjustment`; audit rows `old_gold_received`, `old_gold_tested`, `old_gold_processed`, `old_gold_cancelled`.
    **Break it on purpose:** in **Execute SQL** run `update old_gold_ledger set weight_change_mg = 1;` **Expect:** an error that the ledger cannot be changed. Do not click **Write Changes**.

**Phase 12 works if:** the automated tests pass; the value, deduction and final value match your hand calculation; testing re-values the gold and is kept in the ledger; cash purchases pay (and cancelling takes the payment back); credit on an invoice reduces the balance, cannot exceed the total, and is released when the invoice is cancelled; processed gold leaves the old-gold ledger into a matching pool (with its cost) or to a refiner; and old gold never appears as new stock before it is processed.

**Remember:** after you have tested, commit with git.
