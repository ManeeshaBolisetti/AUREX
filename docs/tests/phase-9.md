# Phase 9 manual checklist: customers

**What we built:**
- **Customers page on the website:** add a customer (name, mobile number, address, notes), search by name or mobile number, open a customer's account, edit the details, and switch a customer off or on. A customer is never deleted.
- **Duplicate mobile numbers are warned about, not forbidden.** The same number typed in different ways (`98765 43210`, `+91 98765 43210`, `09876543210`) is the same number. If it already belongs to someone, you are told who, and you choose to change it or click **Save anyway** (for example family members sharing a phone).
- **The customer account** reads the real records: invoices (with what each still owes), orders, payments, advances, old gold exchanges, and the total still to pay. These stay empty until Phases 10 to 13 add invoices, orders, payments and old gold.
- **Phone Sales tab (Customers chip):** search and view the same account while connected. Customers are added and changed on the computer.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`. No database update is needed for this phase.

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
   **Expect:** Backend `fail 0` (100 tests when only Phases 7 to 9 are built), website `Tests  68 passed (68)` and a `built in` line, phone `Tests: 83 passed, 83 total`. (Later phases raise the numbers; `fail 0` is what matters.)
   **If it fails:** Run `npm.cmd install` in that folder and try again.

## Part B: the website (backend running; open `http://localhost:3000`)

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

## Part C: the phone (backend running; phone app signed in)

11. **Do:** Tap the **Sales** tab, then the **Customers** chip.
    **Expect:** `Customers are shown while connected.` and the customers with their mobile numbers. Type a name or part of a mobile number in the search box: the list narrows.

12. **Do:** Tap a customer.
    **Expect:** **Details**, **Account** (`Still to pay Rs. 0.00` until invoices exist), and the lists **Invoices**, **Orders**, **Payments**, **Old gold** (each says `No ... yet.`). Tap **Back**.

13. **Break it on purpose (offline). Do:** Stop the backend, tap **Home** and then **Sales** and the **Customers** chip.
    **Expect:** `No connection to the shop computer. Customers are only shown while connected.` Start the backend again.

**Phase 9 works if:** the automated tests pass; customers can be added, found by name or by part of a mobile number, edited and switched off; the same number typed two ways is recognised as a duplicate and only saved after you confirm; two windows with an old version are refused; the phone shows the same customers and accounts; and the records in step 10 are as described.

**Remember:** after you have tested, commit with git.
