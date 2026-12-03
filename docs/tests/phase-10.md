# Phase 10 manual checklist: estimates, invoices, PDF invoices

**What we built:**
- **Invoices (website, approved shop computer only).** Choose a customer, add lines, check the preview, issue. Three kinds of line: a **piece from stock** (found by code or name), **metal by weight** from a pool, or a **custom line** (made to order, no stock effect).
- **Rate and date.** Each line uses the latest saved rate for its metal and purity and shows that rate's date. You may type an **agreed rate** instead (the invoice then says "agreed rate").
- **Making charge, three ways, per line:** a percentage of the metal value, a rate per gram, or a fixed amount. The method and the rate are saved on the invoice line.
- **One rounding rule everywhere:** every amount that comes from a multiplication or a percentage is rounded once to the nearest paisa, and exactly half a paisa rounds **up**; the rounded amounts are then added. The preview, the saved invoice, the PDF and the phone all show the same figures because they all come from the shop computer.
- **Discount** (amount or percentage of the items total), **other charges**, an optional **payment received now** (cash, UPI, bank transfer, other, with a reference) and the **balance due**. **Tax is not calculated** (the rules are not agreed yet; the tax amount stays 0).
- **Invoice numbers** are handed out by the server: `INV/2026-27/0001`, `0002`, ... The count starts again at `0001` on the first invoice of each financial year (April to March). A failed or abandoned invoice never uses up a number.
- **Issuing takes stock out** in the same step: a sold piece becomes **sold**; sold weighed metal leaves its pool (with its average cost). **Cancelling** an invoice (with a reason) puts the stock back and keeps the invoice on record. An invoice that has received money cannot be cancelled until the money is refunded (refunds arrive in Phase 11).
- **An issued invoice never changes** (the database refuses it). To correct a mistake: cancel it and issue a new one.
- **PDF invoices** are made from the saved invoice every time you ask (view/print or download); they are not stored.
- **Estimates:** a saved quote, for a customer or a walk-in. No stock change, no money. **Make invoice** turns an estimate into an invoice (its lines, quoted rates and making charges are filled in).
- **Phone Sales tab:** invoices, estimates and customers, view only, while connected.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`. Before you start, make sure you have at least one customer (Phase 9), a gold 22K rate (**Rates** page) and a few items in stock (Phase 8).

## Part A: automated tests and database update

1. **Do:**
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   npm.cmd install
   npm.cmd test
   cd ..\computer
   npm.cmd test
   npm.cmd run build
   cd ..\mobile
   npm.cmd test
   ```
   **Expect:** Backend `fail 0` (112 tests when Phases 7 to 10 are built). Website `Tests  84 passed (84)` and a `built in` line. Phone `Tests: 86 passed, 86 total`. No database update is needed: the tables already existed.
   **If it fails:** `npm.cmd install` (the backend needs the new `pdfkit` package for PDFs) and try again.

## Part B: the website (restart the backend after step 1; open `http://localhost:3000`)

2. **Do:** Click **Invoices**, then **New invoice**.
   **Expect:** The boxes **Customer**, **Add a line**, **Lines**, **Totals**, **Payment**. The **Issue invoice** button is switched off.

3. **Do:** Type part of a customer's name in **Customer** and click the customer. Under **Add a line** (tab **Piece from stock**) type `GLD` and click a piece. In **Making charge for line 1** type `12` (the method is **Percentage**).
   **Expect:** After a moment the line shows `Saved rate, dated <date>`, **Metal value**, **Making** and **Line total**, and **Totals** shows the **Invoice total**. Check one by hand: net weight (g) x rate per gram = metal value; metal value x 12% = making charge.

4. **Do:** In **Agreed rate for line 1** type a different rate, e.g. `7200.50`.
   **Expect:** The line now says `Agreed rate` and the figures change. Clear the box and the saved rate comes back.

5. **Do:** Change the making method of line 1 to **Per gram (Rs.)** and type `500`; then **Fixed amount (Rs.)** and type `2000`.
   **Expect:** Making = net weight x 500 per gram, then exactly Rs. 2,000.00. Put it back to a percentage when done.

6. **Do:** Add a second line: tab **Metal by weight**, choose a pool, weight `2`, **Add metal**. Add a third: tab **Custom line**, description `Repair`, gross `1`, **Add line**.
   **Expect:** Three lines, each priced. (If there is no pool or the metal has no saved rate you get a clear message, e.g. `no rate is saved for Gold 14K. Enter the agreed rate.`)

7. **Do:** Set **Discount** to **Percentage (%)** `5` and **Other charges** `100`. Type an **Amount received now** of `10000` paid by **UPI**.
   **Expect:** **Totals** shows Items total, Discount, Other charges, **Invoice total**, and `Tax: Not included`. `Balance after this payment` = total minus 10,000.00.

8. **Do:** Click **Issue invoice**.
   **Expect:** A yellow question `Issue invoice for Rs. ... to <customer>? ...` with **Yes, issue it** and **Go back**. Nothing is saved yet. Click **Yes, issue it**.
   **Expect:** The invoice opens with the number `INV/2026-27/0001` (or the next number), status **issued**, the lines, the payment, and `Balance due`.

9. **Check stock. Do:** Open **Stock**.
   **Expect:** The sold piece is no longer listed under **In stock** (filter **Sold** shows it, history row `Sold`); the pool lost 2 g; the custom line changed no stock.

10. **Do:** On the invoice click **View / print PDF**, then **Download PDF**.
    **Expect:** A PDF opens in a new tab with the shop name, `INVOICE`, the number, date, customer, a table (code, metal, gross, stone, net, rate, metal value, making, total), the making method under each line, the totals, payments received and the balance due. Download saves `INV-2026-27-0001.pdf`. Click again: same content (it is rebuilt from the saved invoice, nothing is stored).
    **If it fails:** If the tab is blank, allow pop-ups for `localhost:3000`.

11. **Break it on purpose (not available). Do:** Open **New invoice** in a second browser window and add the piece you just sold.
    **Expect:** The piece is not offered (only available pieces are). If you try a piece sold a moment ago in another window, issuing says `... is not available`, and no number is used.

12. **Break it on purpose (double click). Do:** Start another invoice and click **Yes, issue it** twice very fast.
    **Expect:** Only **one** invoice is created.

13. **Break it on purpose (cancel with money received). Do:** Open the invoice from step 8 (it received Rs. 10,000), click **Cancel invoice**, type a reason, click **Cancel the invoice**.
    **Expect:** `This invoice has received Rs. 10,000.00. Refund the payments first, then cancel the invoice.` Nothing changes. (Refunds are in Phase 11.)

14. **Do:** Make another invoice with **no payment**, open it, click **Cancel invoice**, leave the reason empty and click **Cancel the invoice**; then enter a reason and cancel.
    **Expect:** `Enter a reason.` first; then status **cancelled** with the reason and your name; the piece is **available** again in Stock (history shows `Sold` and an opposite `Reversal`). The invoice and its number stay in the list; its PDF says **CANCELLED**.

15. **Do:** Click **Estimates**, **New estimate**, leave the customer empty, add a piece and a making charge, click **Save estimate**, **Yes, save it**.
    **Expect:** `EST-000001` with status **issued**; **Stock** is unchanged. Open it and click **Make invoice**: **Invoices > New invoice** opens with the lines, quoted rates and making charges filled in. Issue it: the invoice shows `From estimate EST-000001` and the estimate becomes **converted**. Cancel that invoice: the estimate becomes **issued** again.

16. **Break it on purpose (financial year). Do (optional, needs a date change on the PC):** Set the PC date to 1 April of next year, restart the backend, and issue an invoice.
    **Expect:** The number is `INV/<new year>/0001`. Set the date back and restart. (The automated tests already check this, so you can skip it.)

17. **Check the records. Do:** In DB Browser for SQLite: tables `invoices`, `invoice_items`, `payments`, `stock_movements`, `document_sequences`, `audit_logs`.
    **Expect:** Money in paise; `invoice_items` holds a copy of every line (rate, rate date, making method and rate); `stock_movements` has `sell` rows with `reference_type` = `invoice`; `audit_logs` has `invoice_issued` and `invoice_cancelled` rows.
    **Break it on purpose:** in **Execute SQL** run `update invoices set total_paise = 1;` **Expect:** an error that an issued invoice cannot be changed. Do not click **Write Changes**.

## Part C: the phone (backend running; phone app signed in)

18. **Do:** Tap the **Sales** tab.
    **Expect:** Chips **Invoices**, **Estimates**, **Customers**; the invoice list with totals and `owes Rs. ...`. Search by number or customer.

19. **Do:** Tap an invoice.
    **Expect:** The lines (code, metal, net weight, rate with its date, making charge and how it was worked out), the totals, the balance due and the payments; a note that the PDF is printed from the shop computer. **Back** returns. The **Estimates** chip shows the quotes; **Customers** shows the customer account as in Phase 9.

20. **Break it on purpose (offline). Do:** Stop the backend, tap **Home**, then **Sales**.
    **Expect:** `No connection to the shop computer. Invoices are only shown while connected.` Nothing is stored on the phone. Start the backend again.

**Phase 10 works if:** the automated tests pass; the figures on screen match your hand calculation (metal value, making charge, discount, total, balance); the numbers `INV/2026-27/0001`, `0002` follow on without gaps and failed attempts use none; issuing takes stock out and cancelling puts it back; a double click makes one invoice; an invoice that received money cannot be cancelled yet; the PDF shows the same figures and is rebuilt each time; an estimate changes no stock and can become an invoice; and the phone shows the same invoices, estimates and customers.

**Remember:** after you have tested, commit with git.
