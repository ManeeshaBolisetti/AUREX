# Phase 13 manual checklist: orders (custom jewellery)

**What we built:**
- **Orders page** (shop computer only): book a custom order for a customer with one or more items (description, metal and purity, expected weight, making charge, and a **fixed** or **estimated** price), an optional delivery date, notes and an optional **advance**.
- **Stages:** New, In progress, Ready, Delivered. An order can be **cancelled** only with a reason. It can be marked **Delivered only after an invoice has been issued** for it (the database also enforces this).
- **Advance:** money taken before the jewellery is made is stored as a payment for the order and shown as **Advance held**. **Cancelling an order never gives the advance back**; you decide that yourself with **Give back the advance** (never more than the advance still held).
- **Invoice for an order:** **Make invoice** opens the invoice builder with the order's items as lines. The advance held is filled into **Advance applied** (it is taken off the balance due). For a **fixed-price** item the invoice must come to exactly the agreed price; **Match the agreed price** adjusts the making charge for you. Estimated prices are only a guide.
- An item that is already on an issued invoice is marked **Invoiced** and cannot be changed or billed twice.
- Every step writes an audit row. The phone shows orders (pending and completed, with items, advance, invoices and history) **read-only** under **Sales > Orders**.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`. You need a customer, today's saved rate for gold 22K (**Rates** page) and an approved shop computer. No database update is needed.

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
   **Expect:** Backend `fail 0` (140 tests when Phases 7 to 13 are built). Website `Tests  125 passed (125)`, no lint errors and a `built in` line. Phone `Tests: 91 passed, 91 total`.
   **If it fails:** `npm.cmd install` in that folder and try again.

## Part B: booking an order (backend running; open `http://localhost:3000`)

2. **Do:** Click **Orders**, then **New order**. Choose a customer. Add an item: description `Bridal necklace`, **Gold 22K**, expected weight `5`, **Making charge** `Fixed amount`, value `747.50`, **Price** `Fixed`, **Agreed price** `37000`. Click **Add item**. Add a second item `Pair of earrings`, weight `2`, making `12` (percentage), price left as **Estimated**. Set an **Advance received** of `5000`, **Paid by** `UPI`. Click **Book the order**.
   **Expect:** The order opens as `ORD-000001`, stage **New**. **Quoted for the items** is the fixed price plus the estimate. **Advance held** is `Rs. 5,000.00 (of Rs. 5,000.00 taken)`. **History** shows `Order booked`. Look at **Payments > Payment history**: an **Advance** row of Rs. 5,000.00.

3. **Break it on purpose. Do:** Click **New order** and press **Book the order** with nothing filled in; then pick a customer and press it again; then add an item with weight `1.2345`; then an item with a **Fixed** price but no amount.
   **Expect:** Clear red messages: `Choose the customer.`, `Add at least one item.`, `Enter the expected weight in grams (at most 3 decimals).`, `A fixed price needs an amount.` Nothing is saved.

4. **Do:** Click **Book the order** twice quickly on a new, valid order (or press it again after it has saved).
   **Expect:** Only **one** order is made (no duplicate order number, one advance payment).
   **If it fails:** the idempotency key is not being reused; tell me.

## Part C: stages and the advance

5. **Do:** Open `ORD-000001`, click **Start work**, type the note `Goldsmith started`, **Save**.
   **Expect:** `The order is now in progress.` **History** has a new row with your note and your name. Then click **Mark ready** and **Save**: stage **Ready**.

6. **Break it on purpose (delivered without an invoice). Do:** Click **Mark delivered**, **Save**.
   **Expect:** A red message: `This order has no invoice yet. Make and issue the invoice first, then mark the order delivered.` The stage stays **Ready**.

7. **Do:** Click **Take an advance**, amount `2000`, **Save advance**. Then **Give back some advance**, amount `7000.01`, **Save refund**.
   **Expect:** `The advance was saved.` and **Advance held** becomes Rs. 7,000.00. The refund is refused: `cannot be more than Rs. 7,000.00 (the advance still held)`.

8. **Do:** Click **Edit item 2**, change the weight to `2.5`, **Save item**. Then **Add another item** and add a small item.
   **Expect:** `The item was changed.` and `The item was added.` The quoted amount changes. The other staff member's computer, if open on the same order, would get a "changed by someone else" message instead of overwriting (version check).

## Part D: invoice for the order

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

## Part E: cancelling

14. **Do:** Book a second order with a Rs. 1,000 advance. Open it, click **Cancel the order**, press **Save** with no reason; then type `Changed her mind` and **Save**.
    **Expect:** `Enter a reason for cancelling the order.` first; then the stage is **Cancelled**, the reason is shown, and a note says Rs. 1,000.00 of the advance is **still held**. Click **Give back the advance**, amount `1000`, **Save refund**: **Advance held** becomes Rs. 0.00 and **Payments > Payment history** shows a **Refund**.

## Part F: the phone (connected to the shop computer)

15. **Do:** On the phone open **Sales > Orders**. Tap **Open ORD-000001**.
    **Expect:** The pending list shows orders with their stage, items and quoted amount; **Completed** shows the delivered and cancelled ones. The order opens with items (billed ones marked `(invoiced)`), **Advance held**, invoices and history. There are no buttons to change anything.
    **If it fails:** check the shop computer is reachable (phone **Settings** > connection). Without a connection the phone says `No connection to the shop computer. Orders are only shown while connected.`

## What to look at in DB Browser for SQLite

Open `database\shopmanager.sqlite` (read only): tables `orders`, `order_items`, `order_status_history` (one row per stage change, never edited), `payments` (advance rows have the order id) and `invoices` (`order_id`, `advance_applied_paise`).

**Phase 13 works if:** an order can be booked with a fixed or estimated price and an advance; it moves New > In progress > Ready > Delivered but cannot be delivered before an invoice; cancelling needs a reason and never refunds by itself; the invoice for an order applies the advance, respects a fixed price and bills each item only once; and the phone shows orders read-only.
