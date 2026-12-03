# Phase 8 manual checklist: stock (pieces, weighed pools, history, reversals, labels, photos, scanning)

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

## Part A: automated tests and database update

1. **Do:**
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   npm.cmd test
   npm.cmd run migrate
   cd ..\computer
   npm.cmd test
   npm.cmd run build
   cd ..\mobile
   npm.cmd test
   ```
   **Expect:** Backend ends with `fail 0` (91 tests when only Phases 7 and 8 are built). `migrate` says it ran `20261130000013_default_categories.js` (or `Already up to date` the second time). Website ends with `Tests  58 passed (58)` and the build says `built in`. Phone ends with `Tests:` and no failures.
   **If it fails:** Run `npm.cmd install` in that folder and try again. If the phone says a module `expo-camera` is missing, run `npm.cmd install` in `mobile`.

## Part B: the website (backend running: `npm.cmd start` in `backend`; open `http://localhost:3000`)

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

## Part C: the phone (backend running; phone app signed in as in the Phase 5 checklist)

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
