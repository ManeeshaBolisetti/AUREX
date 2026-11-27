# Gold Shop Manager – Project Plan (Review This First)

Please read this one file. Tell me what to change. No code will be written until you approve.

## 1. What we are building
A gold and silver jewellery shop system for 3–4 staff. Staff use a browser-based system on the shop computer for bookings and billing, and an Android-first mobile app for viewing information, stock management and estimate calculations. The main data lives on one Windows PC in the shop.

## 2. How it works
- **Shop PC:** runs the backend (Node.js + Express) and the database (SQLite, a single file; no installer or administrator access needed). It is the single source of truth.
- **Computer system:** staff use the locally hosted browser interface on the shop PC or an approved laptop/computer on the shop network. It does not require paid hosting.
- **Phone app:** React Native (Expo). Staff can view shop information, add and change stock when connected, and calculate estimates without saving them.
- **In the shop:** phones connect over shop Wi-Fi (works even with no internet).
- **At home:** phones connect through Tailscale (private encrypted tunnel on mobile data). The database is never exposed to the internet.
- **Offline:** mobile calculations work without a connection. Records cannot be viewed or changed offline. Only the last known rates are saved on the phone for calculations; there is no offline queue for stock or other business changes.
- **Estimate rates:** a manually entered rate takes priority; otherwise use the last saved rate for the selected metal and purity, showing its date. Gold and silver have separate rates. If no matching rate is saved, ask for a rate.
- **Mobile estimate:** calculate one item using entered metal weight and rate, plus a making-charge percentage of the metal value. An optional fixed or percentage discount applies to the metal value plus making charges. Show the breakdown; optional tax rules must be agreed with the accountant.
- **Backups:** daily automatic backup to a folder on the shop PC, with an automatic copy to an external drive; alert staff if the drive is missing or copying fails. Support manual backup, restore and verification. Test a restore before entering real business data.
- **Recovery:** another computer can run the system and restore the external backup if the shop PC fails. GitHub can store the application code and instructions, but not the shop database, passwords or backup files.

## 3. Decisions already made
| Topic | Decision |
|---|---|
| Platform | Android first, iOS later |
| Computer interface | Local browser-based system on approved computers; no paid hosting |
| Offline | Mobile estimate calculations only; stock changes require a connection |
| Tax / GST | Optional, not assumed; configured later |
| Stock | New jewellery tracked per piece; old/bulk metal tracked by weight |
| Database migrations | Knex (I will give you test steps) |
| Users | 3–4 separate logins, equal business permissions, all actions audited; computer-only operations restricted to approved computers |
| Branches | One branch now; every table has `branch_id` for the future |
| Money / weight | Whole numbers in the database (paise and milligrams); no floating-point errors |
| Database | SQLite file on the shop PC (replaces PostgreSQL) |
| Deleting | Completed records are never deleted; use reversal/cancel records |

## 4. Modules and where to use them

- **Computer:** book and update orders; generate invoices; manage payments, customers, rates and other business records; view dashboards and reports.
- **Mobile:** view stock, metal rates, invoices, payments, estimates, order status, customers, dashboards and reports. Add and change stock while connected. Calculate an estimate without saving it.
- **Both:** view information and manage stock when connected. Selling through an invoice remains a computer operation.
- Modules include stock, rates, making charges, billing and PDF invoices, customers, old gold exchange, orders, payments, suppliers, expenses, profit and loss, audit history, backups and reports.

**Stock labels:** The system generates a unique code and line barcode for each individually tracked piece. Print labels from the computer on label sheets; use the phone camera to scan them or enter the code manually. A connection is needed to view the record.

**Order rules:** An order can contain multiple items; each item can have a fixed or estimated price. An advance is optional. On cancellation, staff decide separately whether and how much to refund. Delivery requires an invoice.

### Example screen sketches

These are simple starting layouts, not final visual designs.

**Computer: dashboard**
```text
 GOLD SHOP MANAGER                  Search        Signed in: Staff
 Dashboard | Stock | Orders | Estimates | Invoices | More
 [Gold stock] [Silver stock] [Today's sales] [Pending orders]
 Recent orders                         Recent invoices
 [Book order]                          [Create invoice]
```

**Computer: book order / create invoice**
```text
 Customer: [Search or select customer]
 Item / description: [________________]   Metal / purity: [______]
 Weight: [________]   Item price: [Fixed / Estimated]   Charges: [________]
 Advance or payment: [________]   Delivery date: [________]
 [Save order]  or  [Review and generate invoice]   [Cancel]
```

**Mobile: home and stock**
```text
 Gold Shop Manager          Connected
 [Gold stock]  [Silver stock]
 [Invoices] [Estimates] [Orders] [Customers]
 Stock: [Search_________]  [Add stock]
 Item / weight / status       [Open]
 Home | Stock | Estimate | More
```

**Mobile: calculate estimate**
```text
 Metal: [Gold / Silver]   Purity: [Select]
 Weight: [________]       Rate: [________]
 Rate source: last saved rate, dated [date]
 Making charges / other charges: [________]
 [Calculate]              Estimated total: [________]
 Calculation only: not saved as an order or invoice
```

## 5. Phases (we do one at a time; you confirm each)
1. Architecture, folders and software checks (done)
2. Backend + SQLite on the PC (done)
3. Computer browser and mobile app skeletons (done)
4. Database tables and migrations (done)
5. Login and user accounts (built and tested; waiting for your manual check in docs/tests/phase-5.md)
6. Mobile rate cache, online stock safety, and basic backup/restore foundation
7. Metal rates
8. Stock
9. Customers
10. Computer billing, estimates and PDF invoices; mobile viewing/calculation
11. Payments and suppliers
12. Old gold exchange
13. Computer order booking and management; mobile order viewing
14. Expenses and Profit & Loss
15. Dashboard
16. Tailscale remote access
17. Audit history and backup/restore improvements
18. Reports and exports
19. Multi-user, security and financial testing
20. Production Android build

## 6. How each phase works
1. I explain what and why, in simple words.
2. You approve.
3. I write the code and run automated tests (real results only).
4. I give you a **manual test checklist** (Do / Expect / If it fails).
5. You confirm it works, we commit to git, then next phase.

## 7. Your PC setup
- Checked on 26 November 2026: Node.js 24.18.0, npm 11.16.0 and Git 2.56.1 are available.
- Database: **SQLite**, so nothing needs to be installed. PostgreSQL was dropped because administrator access is not available.
- Check **Expo Go** on your Android phone before Phase 3; use the same shop Wi-Fi as the PC.
- Check Tailscale on the PC and phones before Phase 16; the PC command was not found on PATH.
- PC settings later: never sleep, auto-start backend, ideally a UPS.

## 8. Risks to know about
- The shop PC is the only active server. If it is off, phones and other computers cannot access live records until the server is restored elsewhere; phones can still calculate estimates using a manually entered or last saved matching rate.
- The external backup copy depends on the drive being connected and should be checked. Backups and GitHub code are different: GitHub does not restore shop data.
- Shop Wi-Fi connections are currently planned without HTTPS at your request. Plain HTTP does not encrypt passwords or business data on that network, so a password or sign-in token could be captured by someone on the same Wi-Fi. Stored passwords are protected; traffic is not. Revisit this risk before using real data.
- If every approved computer is lost, a new one is approved with a command on the shop PC (`device:code`). That works only if you can still use the shop PC itself.
- SQLite allows one writer at a time. That is fine for 3–4 staff through one backend, but all access must go through the backend, and the file must never be shared or opened by two programs for editing.
- Tailscale on Windows normally needs administrator access to install; check this before Phase 16.
- Online stock changes need concurrency checks so two users cannot silently overwrite one another.
- Tax/GST rules must come from your accountant before invoices are final.

Audit history must be recorded as each business feature is built, starting with the first business records, rather than waiting until Phase 17.

## 9. Questions I need you to answer
1. Shop name: AUREX. Branch name: Main.
2. Is Expo Go on your phone? Can Tailscale be installed on the shop PC without administrator access?
3. Is the external backup drive available when daily backups run?
4. Anything missing from the module list or phases?
5. Should I make the first git commit after you approve?

## 10. Where the details are
- Full requirements: `docs/SPEC.md`
- Architecture, folders, tables and offline calculations: `docs/ARCHITECTURE.md`
- Phase checklist: `docs/ROADMAP.md`
- AI working rules: `AGENTS.md`
