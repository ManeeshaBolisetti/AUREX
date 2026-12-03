# Database design (Phases 4 and 5)

This explains every table in the SQLite database, how they connect, and which rules the database enforces by itself. The tables are created by the migration files in `backend/migrations/`. A **migration** is a small script that builds part of the database and also knows how to undo itself. Phase 4 built the main design (31 tables); Phase 5 added four login tables (35 in total).

Nothing here is a business calculation yet: Phase 4 only builds the storage and its safety rules.

## 1. Rules every table follows

| Rule | How it works |
|---|---|
| **Row id** | `id` is a UUID (a long unique code, stored as text) made by the backend. |
| **Branch** | `branch_id` says which shop branch owns the row. Only `branches` itself has none, because it *is* the branch. |
| **Who and when** | `created_by` (the user), `created_at` and `updated_at` (UTC time, like `2026-11-26T09:46:11.549Z`). |
| **Version** | `version` starts at 1. Every change must raise it by exactly 1. If two people change the same row at once, the second change is rejected instead of silently overwriting the first. |
| **No duplicates on retry** | Tables that records are created in have an `idempotency_key`. The same key sent twice (for example after a bad connection) is rejected. |
| **Money** | Whole **paise** (Rs. 1 = 100 paise). The database rejects decimals. Rs. 33,100.00 is stored as `3310000`. |
| **Weight** | Whole **milligrams** (1 g = 1000 mg). 5.000 g is stored as `5000`. |
| **Percentages and rates** | Whole numbers too: percentages in **basis points** (1% = 100, 12.5% = 1250); rates per gram in paise. |
| **Dates** | A business date is text like `2026-11-26`. The database rejects anything that is not a real date. |
| **Nothing is deleted** | Business records are never deleted. Use an inactive flag, a `cancelled` status, or a new reversal/refund/adjustment row. |

## 2. The tables

### Setup (who and what the shop is)
| Table | What it holds |
|---|---|
| `branches` | Shop locations. Starts with **Main**. |
| `users` | Staff logins (password hashes arrive in Phase 5). A built-in `system` user owns starter data and cannot log in. |
| `settings` | Name/value settings, such as `shop_name` = AUREX. |
| `metal_types` | Gold and silver (more can be added). |
| `purities` | For example 22K gold = 916 parts per 1000. |
| `categories` | Jewellery categories (for example Rings). You add these. |
| `tax_settings` | Optional tax. **Empty and switched off**: no tax rule is assumed. |
| `document_sequences` | The next number for invoices, orders and estimates: `INV-000001`, `ORD-000001`, `EST-000001`, one continuous count each. |

### People
| Table | What it holds |
|---|---|
| `customers` | Name, mobile (optional), address, notes, registration date. |
| `suppliers` | Name, contact number, address. |

### Rates
| Table | What it holds |
|---|---|
| `metal_rates` | One new row every time a rate is entered, for a metal and purity, with its effective date. Old rows never change, so past rates are always visible. |

### Stock
| Table | What it holds |
|---|---|
| `items` | One row per piece of jewellery: code, barcode, weights (net weight is always gross - stone - other deductions), purchase cost, status (`available`, `sold`, `removed`). |
| `stock_pools` | Metal tracked only by weight (bulk or processed old gold). The balance can never go below zero. |
| `stock_movements` | Every stock change as a new row: add, sell, remove, return, transfer, adjust, reversal. Never edited. A mistake is fixed by a `reversal` row, and a movement can be reversed only once. |
| `making_charge_rules` | How making charges are calculated (percentage, per gram or fixed) for a category or one item. |

### Orders
| Table | What it holds |
|---|---|
| `orders` | Order number, customer, status (`new`, `in_progress`, `ready`, `delivered`, `cancelled`), dates. |
| `order_items` | One or more items per order, each with its own **fixed or estimated** price. |
| `order_status_history` | Every status change, never edited. |

### Sales
| Table | What it holds |
|---|---|
| `estimates` and `estimate_items` | Estimates saved on the computer. Rates and charges are copied in as plain numbers. |
| `invoices` | The sale. **Always has a customer.** Can link to an order. Stores totals, discount, optional tax, old gold credit and the order advance applied. |
| `invoice_items` | A permanent snapshot of each line: names, weights, rate, rate date, making method and charge. Never edited. |
| `invoice_balances` (a *view*) | How much of each invoice is still unpaid, always worked out from the real records: total - advance - old gold credit - (payments in - refunds). |

### Old gold exchange
| Table | What it holds |
|---|---|
| `old_gold_exchanges` | Old gold received: customer, weights, tested purity, rate, valuation, deduction, final value, and whether it was bought for cash, exchanged, or kept as credit. |
| `old_gold_ledger` | Its own inventory ledger (received, tested, processed to stock, sold to a refiner). Never edited. It is **not** new jewellery stock until it is processed. |

### Money
| Table | What it holds |
|---|---|
| `purchases` and `purchase_items` | Purchases from suppliers, and goods returned to them. |
| `payments` | Every payment in or out, never edited. It belongs to exactly one customer **or** one supplier, and can link to an invoice, order or purchase. An advance must link to an order. A refund is a new row pointing at the payment it reverses (once only). |
| `expense_categories` | Rent, Electricity, Salaries, Transport, Repairs, Packaging, Other (editable). |
| `expenses` | Date, category, description, amount, payment method. |

### Control
| Table | What it holds |
|---|---|
| `audit_logs` | Who did what and when, with the data before and after. Never edited or deleted. |
| `backups_history` | Every backup: when, how big, whether it was checked, and whether it reached the external drive. |

### Logins (added in Phase 5)
| Table | What it holds |
|---|---|
| `sessions` | One row per sign-in on a computer or phone: when it was last used, when it expires, and whether it was ended. Only a one-way fingerprint (hash) of the sign-in token is saved, never the token. |
| `devices` | Approved shop computers. Only a hash of each computer's secret key is saved. A computer is switched off by recording when and by whom, never deleted. |
| `device_pairing_codes` | One-time codes used to approve a computer. Each works once and expires after 10 minutes. Only a hash of the code is saved. |
| `login_attempts` | Every sign-in attempt, good or bad (never the password). Used to lock a username after 10 wrong passwords in a row. Never edited or deleted. |

Phase 5 also changed `users`: a new column `must_change_password` (set when someone else sets or resets a password), and a database rule that makes usernames unique ignoring upper/lower case. Usernames are always saved in lower case.

## 3. How the main tables connect

```text
branches --< users
customers --< orders --< order_items
customers --< invoices --< invoice_items >-- items / stock_pools
orders    --< invoices            (an order can be billed by an invoice)
invoices  --< payments >-- orders / purchases
suppliers --< purchases --< purchase_items
items / stock_pools --< stock_movements
customers --< old_gold_exchanges --< old_gold_ledger
(almost every table points to a branch and to the user who created the row)
```

## 4. Rules the database enforces by itself

These are small checks and "triggers" inside the database, so a bug in the app cannot break them:

- **Append-only (never changed or deleted):** `audit_logs`, `stock_movements`, `metal_rates`, `order_status_history`, `old_gold_ledger`, `payments`, `invoice_items`, `login_attempts`.
- **Never deleted, every edit raises `version` by exactly 1:** every other table. A row's id, creator and creation time can never change.
- **An issued invoice is frozen.** Its numbers, customer and date can never change. It can only be cancelled (with a reason), and a cancelled invoice can never be reopened.
- **An order** cannot start as `delivered`, can be `delivered` only after an issued invoice exists for it, and cannot change after it is delivered or cancelled.
- **Totals must add up:** invoice total, line totals, old gold values and net weights are checked on every insert.
- **Whole numbers only** for money and weights; real dates only.
- **Foreign keys** are on, so nothing can point at a record that does not exist.

## 5. Known limits (deliberate, to be handled later)

- The database does not check that linked rows belong to the same branch. With one branch this cannot happen; the backend must check it before a second branch is used.
- Cancelling a payment, stock movement or invoice line is done by adding a reversing row in the backend (Phases 8, 10 and 11). The database only guarantees nothing is erased.
- **Rounding rule for calculations** (decided in Phase 6): every amount worked out by multiplying or by a percentage is rounded once to the nearest paisa, and exactly half a paisa rounds up; the rounded amounts are then added. Weights are whole milligrams, rates whole paise per gram, percentages whole basis points. The mobile estimate calculator (`mobile/src/calc/estimate.js`) implements and tests it; the backend must use the same rule when it calculates invoices (Phase 10).
- Sync tables from the earlier offline design (`sync_operations`, `sync_conflicts`) are not needed because mobile does not save offline changes.
- Backups use SQLite's safe backup method and are built in Phase 6 (daily automatic, manual, verification, external copy, restore command, history in `backups_history`). Backup files are saved without WAL mode, so each is one self-contained file. Phase 17 added: item photos are copied next to the backups (`photos` folder, also on the external drive) and copied back by the restore command; old local backup files are removed only when older than `BACKUP_KEEP_DAYS` (default 30), not among the newest 10, verified, and a verified copy is on the external drive (history rows are never removed); a stored backup can be checked again (`POST /api/backups/:id/verify`).
- Old sessions, used pairing codes and login attempts are kept, not deleted. They are small; a clean-up that archives very old rows can be added later if needed.
