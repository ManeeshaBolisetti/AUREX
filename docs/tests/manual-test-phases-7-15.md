# Manual test checklist: Phases 7 to 15 (one file)

Work through this file from top to bottom. It has the setup, **one** automated-test step, then one section per phase. Step numbers restart in each phase section (a reference like "step 9" means step 9 of that same phase). Tick each phase's last line, **Phase N works if...**, when it is true. Backup steps are in the Phase 6 checklist (`docs/tests/phase-6.md`) and in Phase 15, step 6.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`.

## Setup (do this once)

1. **Do:**
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   npm.cmd install
   npm.cmd run migrate
   cd ..\computer
   npm.cmd install
   npm.cmd run build
   cd ..\mobile
   npm.cmd install
   ```
   **Expect:** No red errors. `migrate` ends with a line like `Already up to date` or `Batch ... run: ...`. The website build ends with a `built in` line.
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
   **Expect:** Backend `fail 0` (152 tests). Website `Tests  140 passed (140)` and no lint errors. Phone `Tests: 93 passed, 93 total`.
   **If it fails:** `npm.cmd install` in that folder and try again; tell me the first failing test name.

3. **Do:** Start the backend and leave that window open:
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   npm.cmd start
   ```
   Open `http://localhost:3000` in the browser and sign in. For the phone parts, start the phone app (`npx.cmd expo start --android` in `mobile`) signed in to the same shop computer.
   **Expect:** The website shows the Dashboard. The shop computer must be **approved** (menu **Computers**) for orders, invoices, payments, expenses and reports.

Use the data you create in earlier phases in the later ones (customer, rates, stock, invoice). Do the phases in order.

## Phase 7 manual checklist: rates (enter, current rate with its date, history)

**What we built:**
- **Rates page on the website** (menu **Rates**): the current rate for every metal and purity with its date and who entered it, a form to enter a new rate, and the full history (filter by metal and purity). A purity with no rate shows **No rate yet**; if today's rate is not entered, the last rate stays in use and the page says **Today's rate not entered** next to its date.
- **Rates tab on the phone:** the same current rates with their dates, and a form to enter a rate while connected. Without a connection it shows the rates saved on the phone and says a rate cannot be entered (nothing is queued for later).
- **Safe saving:** pressing Save twice, or a retry after a bad connection, saves **one** rate. Old rates are never changed or deleted (the database refuses it); to fix a mistake, enter the correct rate again. A day can have several rates: the newest entry is the one in use, and all stay in the history.
- **Audit:** every new rate writes a `rate_added` row that includes the previous rate.
- A rate cannot be dated in the future. If no date is given, today's date is used.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`.


### Part B: the website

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

### Part C: the phone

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

---

## Phase 8 manual checklist: stock (pieces, weighed pools, history, reversals, labels, photos, scanning)

**What we built:**
- **Pieces (items).** Each piece of jewellery gets a code made by the shop computer: `GLD-000001`, `GLD-000002` for gold and `SLV-000001` for silver (each metal counts on its own; removed and sold pieces keep their numbers). Net metal weight is always gross weight minus stone weight minus other deduction, and must be more than zero.
- **Metal pools.** Bulk metal and old metal are tracked by weight. The pool keeps its total cost, and when metal leaves, its cost leaves at the pool's **average cost per gram** (rounded once to the nearest paisa, half rounds up; when the pool is emptied all its cost leaves, so no leftovers).
- **History and reversals.** Every change is a row in the history that is never edited or deleted. A mistake is cancelled with a **reversal** (an opposite row); a change can be reversed only once. A weight/cost correction cannot be reversed (correct it again with the right numbers). A change made by an invoice can only be undone by cancelling that invoice (Phase 10).
- **Safe changes.** Every change carries a request code (a double click or a retry saves once) and the version of the stock you were looking at (if someone else changed it first you are told, and nothing is overwritten).
- **Photos.** A photo (JPEG or PNG, up to 4 MB) can be added from the website or the phone camera/gallery. The picture is a file in `database\photos`; the database holds only its name.
- **Barcode labels.** The website prints labels (Code 128 barcode of the item code, name, metal and weight; never the price). The phone scans the barcode with its camera and opens the item.
- **Phone Stock tab.** Search, scan, add a piece, correct weights or cost, remove, return, add/replace a photo, and add/remove metal in pools. Reversals and detail edits are done on the computer.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`.

**Known limit:** photos are not part of the SQLite backup yet. Copy the `database\photos` folder yourself until Phase 17 adds it to the backup.


### Part B: the website (backend running: `npm.cmd start` in `backend`; open `http://localhost:3000`)

2. **Do:** Click **Stock**.
   **Expect:** A box **In stock now** (says `Nothing is in stock yet.` on a fresh database), tabs **Items**, **Add item**, **Metal pools**, **Labels**.

3. **Do:** Click **Add item**. Name `Plain gold ring`, category **Ring**, **Gold 22K**, gross `5.2`, stone `0.2`, cost `30000`. Click **Save item**.
   **Expect:** A green `Saved Plain gold ring with code GLD-000001.` Add a second item (`Silver chain`, **Silver 925**, gross `20`, cost `1500`): code `SLV-000001`. Then a third gold item: `GLD-000002`.

4. **Break it on purpose. Do:** Add an item with gross `1` and stone `1`; then another with gross `5.2345`.
   **Expect:** Red messages: `net metal weight must be more than zero` and `at most 3 decimals`. Nothing saved.

5. **Do:** Click **Items**, then **Open** on `GLD-000001`.
   **Expect:** Net weight `5.000 g`, cost `Rs. 30,000.00`, status **available**, and in **History** one row `Added +5.000`.

6. **Do:** Click **Add photo** and choose a JPEG or PNG picture.
   **Expect:** `Photo saved.` and the picture appears. Look in the folder `database\photos`: a file named after the item.
   **If it fails:** A file over 4 MB is refused with a message.

7. **Do:** Click **Correct weights or cost**, change gross to `5.7`, reason `Re-weighed`, **Save**.
   **Expect:** Net weight `5.500 g`; History shows `Corrected +0.500`. Leave everything unchanged and save again: `Nothing was changed.`

8. **Do:** Click **Remove from stock**, reason `Damaged`, **Save**. Then in History click **Reverse** on the **Removed** row, reason `Mistake`.
   **Expect:** After removing: status **removed**, History row `Removed -5.500`. After the reversal: status **available** again; the Removed row shows a **Reversed** tag and has no Reverse button; a `Reversal +5.500` row is at the top.

9. **Break it on purpose (stale version). Do:** Open the same item in a **second browser window**. In window 1 correct the weight; in window 2 (not refreshed) click **Remove from stock** and save.
   **Expect:** Window 2 shows `Someone else changed this item. Check it and try again.` and the page reloads with the current values. Nothing is overwritten.

10. **Do:** Click **Metal pools**. Create a pool `Gold 22K bulk` (Gold 22K, Bulk metal). Open it. Choose **Add metal**, weight `10`, cost `70000`, reason `Bought`, **Save change**.
    **Expect:** Pool shows `10.000 g, cost Rs. 70,000.00`. Then choose **Remove metal**, weight `3`, reason `Melted`: pool becomes `7.000 g` with cost `Rs. 49,000.00` (the cost left at Rs. 7,000.00 per gram).
    **Break it on purpose:** try to remove `50` g: `There is not enough stock for that change.`

11. **Do:** Click **Labels**, tick `GLD-000001`, click **Print 1 label**.
    **Expect:** A label with black bars, `GLD-000001`, the name and `Gold 22K | 5.500 g`. The print preview shows only the labels. Cancel the print.

12. **Check the records. Do:** Open `database\shopmanager.sqlite` in DB Browser for SQLite: tables `items`, `stock_pools`, `stock_movements`, `audit_logs`.
    **Expect:** The items with `net_weight_mg` = gross minus stone (5000, not 5.0), movements for every change (reversal rows have `reverses_movement_id` filled), and audit rows `item_created`, `item_adjust`, `item_remove`, `stock_reversed`, `stock_added`, `stock_removed`.
    **Break it on purpose:** in **Execute SQL** run `update stock_movements set weight_change_mg = 1;` **Expect:** an error that rows cannot be changed. Do not click **Write Changes**.

### Part C: the phone (backend running; phone app signed in as in the Phase 5 checklist)

13. **Do:** Tap the **Stock** tab.
    **Expect:** `Shown while connected to the shop computer.` and your gold and silver pieces with their weights. Type `chain` in the search box: only the chain.

14. **Do:** Tap **Add item**, fill the name, choose a category and **Gold 18K**, gross `3.5`, cost `15000`, tap **Save item**.
    **Expect:** The new item opens with a code (`GLD-000003`).

15. **Do:** Tap **Take photo** (on the emulator the camera is a test picture; on a phone take a picture).
    **Expect:** `Photo saved.` and the picture shows. Refusing the camera permission shows `Allow the camera to take a photo.` and saves nothing.

16. **Do:** Tap **Back**, then **Scan barcode**, allow the camera, and point it at a printed label from step 11 (or the label on screen).
    **Expect:** The item opens. A code that does not exist shows `No item has the code "..."` and you can scan again.
    **If it fails:** Without camera permission the screen explains and offers **Allow the camera**; you can always find an item by typing part of its code in the search box.

17. **Do:** Open an item, tap **Remove from stock**, leave the reason empty and tap **Save**.
    **Expect:** `Enter a reason.` Nothing is sent. Add a reason and save: status becomes removed.

18. **Do:** Tap **Metal pools**, open `Gold 22K bulk`, choose **Add metal**, weight `2.5`, cost `17500`, reason `Bought`, **Save change**. Check on the website that the pool changed.
    **Expect:** `Saved.` and the pool weight is `9.500 g` on the phone and on the website.

19. **Break it on purpose (offline). Do:** Stop the backend (`Ctrl+C`), tap **Home** then **Stock**.
    **Expect:** `No connection to the shop computer. Stock is only shown while connected.` Nothing is stored on the phone. Start the backend again.

**Phase 8 works if:** the automated tests pass; pieces get codes like `GLD-000001`; net weight is gross minus stone; photos show on the website and the phone; barcode labels print and the phone scan opens the item; remove/return/correct/reverse change the status, weight and history rows as described (and a reversal can be done once); a second window with an old version is refused; pool cost follows the average cost; and the history and audit rows in step 12 cannot be edited.

**Remember:** after you have tested, commit with git.

---

## Phase 9 manual checklist: customers

**What we built:**
- **Customers page on the website:** add a customer (name, mobile number, address, notes), search by name or mobile number, open a customer's account, edit the details, and switch a customer off or on. A customer is never deleted.
- **Duplicate mobile numbers are warned about, not forbidden.** The same number typed in different ways (`98765 43210`, `+91 98765 43210`, `09876543210`) is the same number. If it already belongs to someone, you are told who, and you choose to change it or click **Save anyway** (for example family members sharing a phone).
- **The customer account** reads the real records: invoices (with what each still owes), orders, payments, advances, old gold exchanges, and the total still to pay. These stay empty until Phases 10 to 13 add invoices, orders, payments and old gold.
- **Phone Sales tab (Customers chip):** search and view the same account while connected. Customers are added and changed on the computer.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`. No database update is needed for this phase.


### Part B: the website (backend running; open `http://localhost:3000`)

2. **Do:** Click **Customers**.
   **Expect:** Boxes **Add a customer** and **Customers** (says `No customers yet.` on a fresh database).

3. **Do:** Add `Asha Verma`, mobile `98765 43210`, address `12 Gandhi Road`. Click **Save customer**.
   **Expect:** Green `Saved Asha Verma.` and a row in the list with mobile `9876543210` (spaces removed) and today's date under **Registered**.

4. **Break it on purpose (duplicate). Do:** Add `Asha's sister` with mobile `+91 98765 43210`.
   **Expect:** A yellow message `Another customer (Asha Verma) already uses this mobile number. Change the number, or Save anyway.` Nothing saved yet. Click **Save anyway**: it is saved, and searching `98765` now shows both.

5. **Break it on purpose (bad number). Do:** Add a customer with mobile `123`, then one with `call me`.
   **Expect:** A red `The mobile number must have 7 to 15 digits...` and nothing saved. A customer with no mobile number at all is fine.

6. **Do:** In **Search by name or mobile number** type `asha`, then `98765`, then `zzz`.
   **Expect:** The list narrows each time; `zzz` says `No customer matches.`

7. **Do:** Click **Open** on Asha. Click **Edit details**, change the address, **Save**.
   **Expect:** `Saved.` and the new address.

8. **Do:** On Asha's page click **Switch off**. Go back to the list.
   **Expect:** Asha is no longer in the list. Tick **Show switched-off customers**: she is back with a **Switched off** tag. Open her and click **Switch on** to bring her back (then untick the box).

9. **Break it on purpose (two windows). Do:** Open Asha in two browser windows. In window 1 edit and save. In window 2 (not refreshed) edit and save.
   **Expect:** Window 2 shows `Someone else changed this customer. Check it and try again.` and reloads with the current values.

10. **Check the records. Do:** In DB Browser for SQLite open `database\shopmanager.sqlite`, table `customers` and `audit_logs`.
    **Expect:** One `customers` row per customer (the `version` goes up by 1 on each edit); `audit_logs` rows `customer_created` and `customer_updated` with the old and new values. A `delete from customers;` in **Execute SQL** is refused (`cannot be deleted`). Do not click **Write Changes**.

### Part C: the phone (backend running; phone app signed in)

11. **Do:** Tap the **Sales** tab, then the **Customers** chip.
    **Expect:** `Customers are shown while connected.` and the customers with their mobile numbers. Type a name or part of a mobile number in the search box: the list narrows.

12. **Do:** Tap a customer.
    **Expect:** **Details**, **Account** (`Still to pay Rs. 0.00` until invoices exist), and the lists **Invoices**, **Orders**, **Payments**, **Old gold** (each says `No ... yet.`). Tap **Back**.

13. **Break it on purpose (offline). Do:** Stop the backend, tap **Home** and then **Sales** and the **Customers** chip.
    **Expect:** `No connection to the shop computer. Customers are only shown while connected.` Start the backend again.

**Phase 9 works if:** the automated tests pass; customers can be added, found by name or by part of a mobile number, edited and switched off; the same number typed two ways is recognised as a duplicate and only saved after you confirm; two windows with an old version are refused; the phone shows the same customers and accounts; and the records in step 10 are as described.

**Remember:** after you have tested, commit with git.

---

## Phase 10 manual checklist: estimates, invoices, PDF invoices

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


### Part B: the website (restart the backend and rebuild the website if you changed code since Setup; open `http://localhost:3000`)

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

### Part C: the phone (backend running; phone app signed in)

18. **Do:** Tap the **Sales** tab.
    **Expect:** Chips **Invoices**, **Estimates**, **Customers**; the invoice list with totals and `owes Rs. ...`. Search by number or customer.

19. **Do:** Tap an invoice.
    **Expect:** The lines (code, metal, net weight, rate with its date, making charge and how it was worked out), the totals, the balance due and the payments; a note that the PDF is printed from the shop computer. **Back** returns. The **Estimates** chip shows the quotes; **Customers** shows the customer account as in Phase 9.

20. **Break it on purpose (offline). Do:** Stop the backend, tap **Home**, then **Sales**.
    **Expect:** `No connection to the shop computer. Invoices are only shown while connected.` Nothing is stored on the phone. Start the backend again.

**Phase 10 works if:** the automated tests pass; the figures on screen match your hand calculation (metal value, making charge, discount, total, balance); the numbers `INV/2026-27/0001`, `0002` follow on without gaps and failed attempts use none; issuing takes stock out and cancelling puts it back; a double click makes one invoice; an invoice that received money cannot be cancelled yet; the PDF shows the same figures and is rebuilt each time; an estimate changes no stock and can become an invoice; and the phone shows the same invoices, estimates and customers.

**Remember:** after you have tested, commit with git.

---

## Phase 11 manual checklist: payments, refunds and suppliers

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


### Part B: payments on an invoice (backend running; open `http://localhost:3000`)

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

### Part C: the Payments page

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

### Part D: the phone

17. **Do:** On the phone open **Sales** and tap the **Payments** chip.
    **Expect:** **Customers who still owe** with the total and each customer's amount, and **Latest payments** with kind, customer, invoice, method and date; reversed payments say `(reversed)`. Nothing can be recorded here.

18. **Break it on purpose (offline). Do:** Stop the backend, tap **Home**, then **Sales > Payments**.
    **Expect:** `No connection to the shop computer. Payments are only shown while connected.` Start the backend again.

**Phase 11 works if:** the automated tests pass; payments and refunds change the balance exactly, can never be more than due or received, and a double click saves one; a reversal adds an opposite row once and leaves the original; **Who owes** matches the invoices; supplier accounts follow bills, returns and payments; and the payment rows and audit rows in step 16 cannot be edited or deleted.

**Remember:** after you have tested, commit with git.

---

## Phase 12 manual checklist: old gold exchange

**What we built:**
- **Old gold is not new stock.** It is recorded on the new **Old gold** page with its test and value, in its **own ledger** (`old_gold_ledger`, never edited). It leaves that ledger only when it is melted **into a stock pool** (of the same metal and purity) or **sold to a refiner**.
- **Three kinds:** *Bought for cash* (the customer is paid the final value now; a payment out is recorded), *Exchanged for new jewellery* and *Kept as credit* (their value is credited on an invoice).
- **Value:** net weight (gross minus stone) x rate per gram (the saved rate, or one you type), rounded half up; minus a **deduction** (an amount, or a percentage of the value) = **final value**.
- **Testing:** record the real purity found by testing. The value is worked out again from the tested purity's rate; every test is kept in the ledger and the audit history. Gold bought for cash cannot be tested afterwards (it was paid for already), and credited gold cannot be re-valued.
- **On an invoice:** tick the customer's old gold in **Old gold credit**; its final value is taken off the invoice. The credit cannot be more than the invoice total. Cancelling the invoice releases the old gold so it can be used again.
- **Cancelling** an old gold record (before it is used or processed) reverses the cash payment for a cash purchase.
- Every step writes an audit row. The customer's account (website and phone) lists their old gold exchanges.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`. You need a customer, rates for gold 22K and 18K (**Rates** page) and, for step 9, a stock pool for gold 18K of kind *Old metal* (Stock > Metal pools). No database update is needed.


### Part B: the Old gold page (backend running; open `http://localhost:3000`)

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

9. **Do:** Cancel the invoice from step 7 (it has no payment received), then first create the pool: **Stock > Metal pools > New metal pool**, name `Old gold 18K`, **Gold 18K**, kind **Old metal**, **Create pool** (the dropdown only lists pools with the same metal and purity as the old gold, so without this it stays empty). Then open the old gold record. Click **Process (melt, move to stock, or sell)**: choose **Into a stock pool** and the 18K *Old metal* pool, **Save**.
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

---

## Phase 13 manual checklist: orders (custom jewellery)

**What we built:**
- **Orders page** (shop computer only): book a custom order for a customer with one or more items (description, metal and purity, expected weight, making charge, and a **fixed** or **estimated** price), an optional delivery date, notes and an optional **advance**.
- **Stages:** New, In progress, Ready, Delivered. An order can be **cancelled** only with a reason. It can be marked **Delivered only after an invoice has been issued** for it (the database also enforces this).
- **Advance:** money taken before the jewellery is made is stored as a payment for the order and shown as **Advance held**. **Cancelling an order never gives the advance back**; you decide that yourself with **Give back the advance** (never more than the advance still held).
- **Invoice for an order:** **Make invoice** opens the invoice builder with the order's items as lines. The advance held is filled into **Advance applied** (it is taken off the balance due). For a **fixed-price** item the invoice must come to exactly the agreed price; **Match the agreed price** adjusts the making charge for you. Estimated prices are only a guide.
- An item that is already on an issued invoice is marked **Invoiced** and cannot be changed or billed twice.
- Every step writes an audit row. The phone shows orders (pending and completed, with items, advance, invoices and history) **read-only** under **Sales > Orders**.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`. You need a customer, today's saved rate for gold 22K (**Rates** page) and an approved shop computer. No database update is needed.


### Part B: booking an order (backend running; open `http://localhost:3000`)

2. **Do:** Click **Orders**, then **New order**. Choose a customer. Add an item: description `Bridal necklace`, **Gold 22K**, expected weight `5`, **Making charge** `Fixed amount`, value `747.50`, **Price** `Fixed`, **Agreed price** `37000`. Click **Add item**. Add a second item `Pair of earrings`, weight `2`, making `12` (percentage), price left as **Estimated**. Set an **Advance received** of `5000`, **Paid by** `UPI`. Click **Book the order**.
   **Expect:** The order opens as `ORD-000001`, stage **New**. **Quoted for the items** is the fixed price plus the estimate. **Advance held** is `Rs. 5,000.00 (of Rs. 5,000.00 taken)`. **History** shows `Order booked`. Look at **Payments > Payment history**: an **Advance** row of Rs. 5,000.00.

3. **Break it on purpose. Do:** Click **New order** and press **Book the order** with nothing filled in; then pick a customer and press it again; then add an item with weight `1.2345`; then an item with a **Fixed** price but no amount.
   **Expect:** Clear red messages: `Choose the customer.`, `Add at least one item.`, `Enter the expected weight in grams (at most 3 decimals).`, `A fixed price needs an amount.` Nothing is saved.

4. **Do:** Click **Book the order** twice quickly on a new, valid order (or press it again after it has saved).
   **Expect:** Only **one** order is made (no duplicate order number, one advance payment).
   **If it fails:** the idempotency key is not being reused; tell me.

### Part C: stages and the advance

5. **Do:** Open `ORD-000001`, click **Start work**, type the note `Goldsmith started`, **Save**.
   **Expect:** `The order is now in progress.` **History** has a new row with your note and your name. Then click **Mark ready** and **Save**: stage **Ready**.

6. **Break it on purpose (delivered without an invoice). Do:** Click **Mark delivered**, **Save**.
   **Expect:** A red message: `This order has no invoice yet. Make and issue the invoice first, then mark the order delivered.` The stage stays **Ready**.

7. **Do:** Click **Take an advance**, amount `2000`, **Save advance**. Then **Give back some advance**, amount `7000.01`, **Save refund**.
   **Expect:** `The advance was saved.` and **Advance held** becomes Rs. 7,000.00. The refund is refused: `cannot be more than Rs. 7,000.00 (the advance still held)`.

8. **Do:** Click **Edit item 2**, change the weight to `2.5`, **Save item**. Then **Add another item** and add a small item.
   **Expect:** `The item was changed.` and `The item was added.` The quoted amount changes. The other staff member's computer, if open on the same order, would get a "changed by someone else" message instead of overwriting (version check).

### Part D: invoice for the order

9. **Do:** On the order click **Make invoice**.
   **Expect:** The invoice builder shows `For order ORD-000001`, one line per item with the weight and making charge filled in, and **Advance applied** `7000.00` (the advance held). The necklace line shows `Agreed fixed price: Rs. 37,000.00`.

10. **Break it on purpose. Do:** Change the necklace's **Making charge** to `700`.
    **Expect:** A message that the line comes to a different amount than the agreed price, and **Issue invoice** is disabled. Click **Match the agreed price**: the making charge goes back so the line is exactly `Rs. 37,000.00` and **Issue invoice** works again.

11. **Break it on purpose. Do:** Type an **Advance applied** larger than the advance held.
    **Expect:** `The advance applied cannot be more than the advance held for the order (Rs. ...).` and **Issue invoice** is disabled.

12. **Do:** Click **Issue invoice**, **Yes, issue it**.
    **Expect:** The invoice `INV/2026-27/NNNN` opens. **Advance applied** is shown and the **Balance due** is the total minus the advance (and minus any payment). Open the order again: **Invoices for this order** lists it, and the items you billed say **Invoiced** with no **Edit item** button.

13. **Do:** Open the order, **Mark delivered**, **Save**.
    **Expect:** `The order is now delivered.` The order moves to the **Completed** list and has no stage buttons.

### Part E: cancelling

14. **Do:** Book a second order with a Rs. 1,000 advance. Open it, click **Cancel the order**, press **Save** with no reason; then type `Changed her mind` and **Save**.
    **Expect:** `Enter a reason for cancelling the order.` first; then the stage is **Cancelled**, the reason is shown, and a note says Rs. 1,000.00 of the advance is **still held**. Click **Give back the advance**, amount `1000`, **Save refund**: **Advance held** becomes Rs. 0.00 and **Payments > Payment history** shows a **Refund**.

### Part F: the phone (connected to the shop computer)

15. **Do:** On the phone open **Sales > Orders**. Tap **Open ORD-000001**.
    **Expect:** The pending list shows orders with their stage, items and quoted amount; **Completed** shows the delivered and cancelled ones. The order opens with items (billed ones marked `(invoiced)`), **Advance held**, invoices and history. There are no buttons to change anything.
    **If it fails:** check the shop computer is reachable (phone **Settings** > connection). Without a connection the phone says `No connection to the shop computer. Orders are only shown while connected.`

### What to look at in DB Browser for SQLite

Open `database\shopmanager.sqlite` (read only): tables `orders`, `order_items`, `order_status_history` (one row per stage change, never edited), `payments` (advance rows have the order id) and `invoices` (`order_id`, `advance_applied_paise`).

**Phase 13 works if:** an order can be booked with a fixed or estimated price and an advance; it moves New > In progress > Ready > Delivered but cannot be delivered before an invoice; cancelling needs a reason and never refunds by itself; the invoice for an order applies the advance, respects a fixed price and bills each item only once; and the phone shows orders read-only.

---

## Phase 14 manual checklist: expenses and profit and loss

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


### Part B: expenses (backend running; open `http://localhost:3000`)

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

### Part C: profit and loss (check it by hand)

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

### Part D: who can see it

11. **Break it on purpose. Do:** Sign in on the **phone**.
    **Expect:** There is no Reports or Expenses on the phone (profit is private to the shop computer).

12. **Do (optional):** Open the website from a computer that is **not approved** (Reports page).
    **Expect:** It asks you to approve this computer first and shows no figures.

### What to look at in DB Browser for SQLite

Open `database\shopmanager.sqlite` (read only): table `expenses` (`status` is `active` or `cancelled`, the cancel reason is at the end of `notes`), `expense_categories`, `stock_movements` (`movement_type = 'sell'`, `cost_change_paise` is the cost that left stock, `reference_id` is the invoice) and `audit_logs` (`expense_recorded`, `expense_cancelled`).

**Phase 14 works if:** expenses can be added and cancelled but never deleted; the profit and loss figures equal your hand calculation (sales, cost of goods, gross profit, expenses, net profit); cancelled invoices and cancelled expenses are left out; and the report is available only on the approved shop computer.

---

## Phase 15 manual checklist: dashboard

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


### Part B: the website dashboard (backend running; open `http://localhost:3000`)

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

### Part C: the phone Home screen (phone on the shop Wi-Fi, connected to the shop computer)

7. **Do:** Open the phone app and stay on **Home**.
   **Expect:** After the green "shop computer is working" card you see **Today's rates**, **Sales and money**, **Orders**, **Stock** and (if you hold any) **Old gold held**. The numbers match the website. There is **no profit** anywhere on the phone.

8. **Break it on purpose (offline). Do:** Turn off the phone's Wi-Fi (or stop the backend) and open **Home**.
   **Expect:** The connection card shows the shop computer cannot be reached, and no figures are shown (they are never saved on the phone). Turn Wi-Fi back on and tap **Check again**: the figures return.

### What to look at in DB Browser for SQLite

Open `database\shopmanager.sqlite` (read only): `invoices` (status `issued`, `invoice_date`, `total_paise`), `payments` (`paid_on`, `direction`), `orders` (`status`, `expected_delivery_date`), `items` and `stock_pools` (stock), `old_gold_ledger` (old gold held) and `backups_history` (the latest backup). The dashboard just adds these up.

**Phase 15 works if:** every dashboard figure matches the records it comes from, cancelling an invoice changes the figures at once, a missing rate or a missing backup copy is flagged, the phone shows the same figures only while connected, and no profit appears outside Reports.
