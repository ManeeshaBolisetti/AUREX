# Roadmap

Decisions made: local browser-based computer system, Android first (iOS later), offline mobile estimate calculations only, tax optional, stock = per-piece for new jewellery and pooled (by weight) for old/bulk metal, Knex for migrations, Windows shop PC as server. Mobile stock changes require a connection.

Each phase is done only when: it runs, tests pass (real output), the user confirms.

Database decision (26 November 2026): SQLite replaces PostgreSQL because administrator access is not available to install a database server.

Phase 1, 2, 3 and 4 are done (user confirmed). Phase 5 is built and automated tests pass; it is waiting for the user's manual check in `docs/tests/phase-5.md`. Do not start Phase 6 until the user confirms Phase 5.

| # | Phase | Done when |
|---|-------|-----------|
| 1 | Architecture, folders, software checklist, install tools | Node and Git installed; folders exist; docs reviewed |
| 2 | Backend + SQLite on the PC | `GET /health` returns OK and connects to the database |
| 3 | Computer browser and mobile app skeletons | Computer interface opens; app opens on phone and calls `/health` over shop Wi-Fi |
| 4 | Database design + Knex migrations (with required metadata) | Migrations run up and down cleanly |
| 5 | Authentication, separate user accounts and approved-computer access | Login works, wrong password fails and locks after 10 tries, sessions expire (8 hours idle on a computer, 30 days on a phone); the backend refuses computer-only work without an approved computer key; computers are approved by one-time code; staff can be added, reset and switched off; everything is in the audit history |
| 6 | Mobile rate cache, online stock safety, and basic backup/restore | Cached rates support offline calculation; retries and conflicting online changes are handled safely; daily PC backup, external-drive copy and restore are tested before real business data is entered |
| 7 | Rates (manual daily, history) | Last-known rate for each metal and purity is shown with its date; important changes create audit records |
| 8 | Stock (per-piece + pooled/old metal, history, reversals) | Computer and connected mobile stock changes work; concurrent changes are checked; sales remain tied to computer invoicing |
| 9 | Customers | Search by name/mobile |
| 10 | Computer billing and estimates, PDF invoices; mobile viewing and calculation | Server-assigned invoice numbers have no duplicates; mobile calculation does not save a record |
| 11 | Payments, suppliers | Advance/partial/refund linked correctly |
| 12 | Old gold exchange | Separate ledger; testing/valuation recorded |
| 13 | Orders | Computer booking supports multiple items, individual fixed/estimated prices and optional advances; delivery requires an invoice; cancellation does not automatically refund; mobile shows status; orders are not added to stock automatically |
| 14 | Expenses, Profit & Loss | Verified against hand-calculated examples |
| 15 | Dashboard | Values come from DB records only |
| 16 | Tailscale remote access | Phone on mobile data reaches the PC |
| 17 | Audit and backup/restore improvements | Audit history and backup verification are reviewed; restore tested on a fresh database; external-copy failure alerts verified |
| 18 | Reports, Excel/PDF | Exports match the screen |
| 19 | Multi-user, security and financial testing | All tests pass |
| 20 | Production Android build (iOS later) | APK installs on all staff phones |

Changes from the original order: database design moved before authentication; Phase 6 now covers the limited rate cache, safe online changes and basic backup/restore instead of an offline transaction queue; network test (Wi-Fi) happens in Phase 3; dashboard moved after the data it reads exists. The computer browser interface is built alongside the mobile interface as the relevant features are implemented. Each business feature records its important changes in the audit history from the start.

Security decision to revisit before real data: shop Wi-Fi is currently planned without HTTPS, so plain HTTP would expose passwords and business data to interception on that network. Tailscale protects remote connections, not ordinary direct Wi-Fi traffic.
