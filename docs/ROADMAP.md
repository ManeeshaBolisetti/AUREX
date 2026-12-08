# Roadmap

Decisions made: local browser-based computer system, Android first (iOS later), offline mobile estimate calculations only, tax optional, stock = per-piece for new jewellery and pooled (by weight) for old/bulk metal, Knex for migrations, Windows shop PC as server. Mobile stock changes require a connection.

Each phase is done only when: it runs, tests pass (real output), the user confirms.

Database decision (26 November 2026): SQLite replaces PostgreSQL because administrator access is not available to install a database server.

Phase 1, 2, 3, 4, 5 and 6 are done (user confirmed Phase 6 on 30 November 2026). From now on the user names a range of phases per round (user decision, 30 November 2026): round 1 was Phases 7 to 15. **The user manually tested Phases 7 to 15 and confirmed they work (3 December 2026).** Each phase has its own automated tests and its own checklist in `docs/tests/`.

Round 2 (3 December 2026): the user asked for Phases 16 to 20 but then decided to do **only Phases 17, 18 and 19** now. Phase 16 (Tailscale) is skipped for now: the system stays on the shop Wi-Fi and "no need to go offline / remote yet". Phase 20 (Android build) is also left for later (it needs the user's phone and an Expo account; the decision was to use an EAS cloud build, a free Expo account). Phases 17 to 19 are built, their automated tests pass, and **the user manually tested them and confirmed they work (3 December 2026)**.

Round 2 decisions (3 December 2026, user confirmed): Excel files are made with `exceljs`; PDFs reuse `pdfkit` (already used for invoices). Reports with Excel and PDF export: sales, stock (by item and by weight), expenses (list, by day, month or year), profit and loss, customer dues, payments, old gold, orders and the audit history.

Phase 7 decisions (30 November 2026, user confirmed): rates can be entered from the computer website and from the connected phone (never queued offline); entering a second rate for the same metal, purity and date is allowed, the newest entry wins and both stay in history; a rate cannot be dated in the future.

Phase 6 decisions (27 November 2026, user confirmed): the rate cache lives in the phone's ordinary app storage (AsyncStorage, already installed) because it is one small list, not in expo-sqlite; a small reusable "safe change" pattern (idempotency key + expected version) is built now and proven on a minimal pooled-stock adjust route, and Phase 8 reuses it; the backend schedules the daily backup itself (no Windows Task Scheduler); rates are entered with the server command `rate:add` until Phase 7 adds the rate screen. Still to do for backups in Phase 17: website screens and on-screen alerts for backup history and external-copy failures (Phase 6 records them in `backups_history`, the audit history and the backend window, and serves them at `GET /api/backups`).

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
| 16 | Tailscale remote access | Phone on mobile data reaches the PC. **Skipped for now (user decision, 3 December 2026).** |
| 17 | Audit and backup/restore improvements | Audit history and backup verification are reviewed; restore tested on a fresh database; external-copy failure alerts verified. **Built and manually confirmed (3 December 2026).** |
| 18 | Reports, Excel/PDF | Exports match the screen. **Built and manually confirmed (3 December 2026).** |
| 19 | Multi-user, security and financial testing | All tests pass. **Built and manually confirmed (3 December 2026).** |
| 20 | Production Android build (iOS later) | APK installs on all staff phones. **Not started (later; EAS cloud build chosen).** |
| 22 | AI assistant (chat, local Ollama) | Ask in plain English about rates, stock, sales, orders and (computer only) profit; the computer can also prepare a rate, an invoice draft or an order draft that the person confirms or finishes. Runs on the shop PC with no internet and no cost. **Built; waiting for the manual checklist `docs/tests/phase-22.md`.** |

Changes from the original order: database design moved before authentication; Phase 6 now covers the limited rate cache, safe online changes and basic backup/restore instead of an offline transaction queue; network test (Wi-Fi) happens in Phase 3; dashboard moved after the data it reads exists. The computer browser interface is built alongside the mobile interface as the relevant features are implemented. Each business feature records its important changes in the audit history from the start.

Security decision to revisit before real data: shop Wi-Fi is currently planned without HTTPS, so plain HTTP would expose passwords and business data to interception on that network. Tailscale protects remote connections, not ordinary direct Wi-Fi traffic.
