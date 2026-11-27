PROJECT: GOLD SHOP MANAGER – COMPUTER AND MOBILE SYSTEM

Act as a senior React Native developer, backend developer, database architect and UI/UX designer.

I want you to help me build a complete Gold and Silver Jewellery Shop Management System.

IMPORTANT: I am a beginner in programming. Write clean, simple, understandable JavaScript code. Explain the code and technical decisions in beginner-friendly language.

Do not generate the entire application in one response. Develop it step by step, with working code, testing instructions and explanations.

1. BUSINESS REQUIREMENTS

Business type: Gold and Silver Jewellery Shop.

Users: 3–4 people (owner and employees).

Platforms:

- Android
- iOS

Main requirements:

- Browser-based system on approved shop computers and laptops for order booking, invoicing and business management.
- Mobile app for viewing records, connected stock management and unsaved estimate calculations.
- A Windows computer in the shop will act as the central database server.
- No paid cloud hosting.
- Offline mobile estimate calculations, with a local last-known rate cache.
- Shop Wi-Fi access.
- Secure remote access through mobile internet.
- Local data backup to the shop computer.
- Support multiple shop branches in the future.
- Application language: English.

All users have equal application permissions. However, every user must have a separate login account so that transactions and modifications can be tracked.

2. TECHNOLOGY STACK

Frontend:

- Locally hosted browser interface for the shop computer, built with React and Vite and served by the backend.
- React Native
- Expo
- JavaScript
- React Navigation
- React Native StyleSheet
- React Native Gifted Charts

Mobile local storage:

- Store last-known rates for offline calculation; use an Expo-compatible SQLite library if SQLite is needed. Do not store business records for offline viewing or queue business changes.

Backend:

- Node.js
- Express.js
- REST API

Main database:

- SQLite database file on the Windows computer, accessed only by the backend (chosen because administrator access is not available to install a database server). Revisit a server database if the shop outgrows it.

Networking:

- Shop Wi-Fi for local connections.
- Tailscale for secure remote connections.
- Never expose the database file or share it over the network.

PDF:

- Expo Print and Expo Sharing.

Reports:

- Excel export.
- PDF export.

Use stable, mutually compatible library versions. Check Expo compatibility before installing packages.

3. SYSTEM ARCHITECTURE

The Windows computer is the central server.

It must run:

1. Node.js backend.
2. SQLite database.
3. Automatic backup service.
4. API for mobile applications.

All mobile phones connect to the central server.

At the shop:

- Connect through local Wi-Fi.
- Local connectivity must work even if the internet is unavailable.

At home:

- Connect using mobile internet through Tailscale.
- Show live data when the shop computer and shop internet are available.

Offline:

- Calculate estimates without saving them.
- Use a manually entered rate or the last saved rate for the selected metal and purity, displaying its date.
- If no matching rate is available, require manual entry.
- Do not show business records or allow stock changes until connected.

Use unique transaction IDs, timestamps, idempotency keys where needed, and record versioning to avoid duplicate transactions and accidental overwrites, including retries of online stock changes.

The central SQLite database must be the final source of truth.

Handle concurrent changes safely. Never silently overwrite stock, payments or bills. Detect conflicting stock changes and require users to resolve them before accepting an invalid transaction.

Do not promise live data when the central computer or network is unavailable.

Work allocation:

- Computer: book and update orders, generate invoices, record payments and perform other business changes.
- Mobile: view stock, metal rates, invoices, payments, estimates, order status, customers, dashboards and reports while connected. Add and change stock while connected. Sales and their stock movements remain part of computer invoicing.
- Mobile estimates are calculations only: they do not save estimates, create orders or generate invoices. Saved estimates are created on the computer.
- Gold and silver rates are separate, including rates for different purities. A manually entered calculation rate takes priority over a cached rate.
- The mobile calculator handles one item at a time using directly entered metal weight. Metal value is weight multiplied by rate; the making charge is a percentage of metal value. Apply an optional fixed-amount or percentage discount to the subtotal of metal value plus making charges, and show the discount in the breakdown. Tax is optional; its rules must be agreed with the accountant before calculating it.

4. DASHBOARD

Create a beautiful, modern jewellery-business dashboard.

Display:

- Total gold stock in grams.
- Total silver stock in grams.
- Total gold stock value.
- Total silver stock value.
- Total jewellery items.
- Today’s sales.
- Today’s purchases.
- Monthly sales.
- Monthly purchases.
- Gross profit.
- Net profit.
- Total expenses.
- Pending customer payments.
- Pending supplier payments.
- Pending orders.
- Completed orders.
- Pending bills.
- Recent transactions.
- Latest gold rates.

Add date filters:

- Today.
- Yesterday.
- This week.
- This month.
- Custom date range.

Dashboard values must be calculated from actual database records, not manually entered numbers.

Clearly distinguish revenue, gross profit, net profit, cash received and outstanding balances.

5. GOLD AND SILVER STOCK MANAGEMENT

Create separate inventory sections for gold and silver.

Each jewellery item should have:

- Unique item ID.
- Item code.
- Barcode field.
- Item name.
- Category.
- Metal type.
- Purity.
- Gross weight.
- Stone weight.
- Net metal weight.
- Purchase cost.
- Purchase date.
- Supplier.
- Making charges.
- Current status.
- Branch ID.
- Notes.
- Item photo (optional).

Example:

Item: Gold Ring
Code: GR001
Metal: Gold
Purity: 22K
Gross weight: 5.000 grams
Stone weight: 0.000 grams
Net weight: 5.000 grams
Purchase cost: Entered by user.

Net weight must be calculated using gross weight minus stone weight and any configured additional non-metal deductions.

Support:

- 24K gold.
- 22K gold.
- 18K gold.
- Other configurable gold purities.
- Silver purities.
- Additional metals in the future.

Stock operations:

- Add stock.
- Sell stock.
- Remove stock.
- Return stock.
- Transfer stock.
- Adjust stock.
- View stock history.

Never permanently delete completed stock transactions. Use reversal or adjustment transactions.

Stock additions, adjustments and returns can be made from the computer or connected mobile app. Selling stock through an invoice is done on the computer. Mobile stock changes are not queued offline.

For individually tracked pieces, generate a unique item code and a line barcode identifying that item. Print barcode labels from the computer using a normal printer and label sheets. On mobile, scan with the phone camera or enter the item code manually to find the record. The barcode identifies the item rather than storing its price; viewing the record requires a connection.

Provide item-wise and weight-wise reports.

6. GOLD AND SILVER RATE MANAGEMENT

Allow manual daily rate entry.

Fields:

- Metal type.
- Purity.
- Rate per gram.
- Effective date.
- Entered by.
- Entry time.

Keep historical gold and silver rates.

If today’s rate is not entered, use the last available rate and clearly display the date of that rate.

For mobile estimate calculations, use the manually entered rate if provided; otherwise use the last saved rate for the selected metal and purity, showing its date. If none is saved, require the user to enter one.

Never silently replace historical rates.

Provide an option to enter different rates for different purities.

7. MAKING CHARGES

Support multiple making-charge methods:

- Percentage.
- Per gram.
- Fixed amount per item.

Allow the method to be configured for individual jewellery categories or items.

Store the selected method and applied rate in every bill.

Historical invoices must not change when future making charges are updated.

8. SALES AND BILLING

Create a simple, professional jewellery billing system.

Create and save estimates and generate invoices on the computer. Mobile can view saved estimates and invoices while connected, and can calculate an estimate without saving it, including offline.

Every invoice requires a customer and can include both available stock and finished items from a customer's order. Staff can find stock by name or code, type an item code, or scan a barcode. For finished orders, enter or confirm the actual metal weight rather than treating expected weight as final. Show the latest applicable rate and its date, while allowing staff to enter an agreed rate. Support applying the relevant order advance and old-gold exchange credit, as well as a partial payment and an outstanding balance. Show a preview before generation and allow printing afterward.

Bill fields:

- Invoice number.
- Customer.
- Invoice date.
- Jewellery items.
- Item code.
- Metal type.
- Purity.
- Gross weight.
- Stone weight.
- Net weight.
- Metal rate.
- Metal value.
- Making charges.
- Discount.
- Other charges.
- Tax, if configured.
- Final amount.
- Amount received.
- Remaining balance.
- Payment method.

Support:

- Cash.
- UPI.
- Bank transfer.
- Other payment methods.

Generate sequential invoice numbers safely on the server.

Generate professional PDF invoices.

Allow:

- Preview invoice.
- Print invoice.
- Share invoice.
- View previous invoices.
- Download invoice.
- Cancel or reverse invoices with an audit record.

Do not assume a GST rate or tax treatment. Keep tax configuration optional until the business provides the required rules.

9. CUSTOMER MANAGEMENT

Create a complete customer management module.

Customer fields:

- Customer ID.
- Name.
- Mobile number.
- Address (optional).
- Notes.
- Registration date.

Customer profile should show:

- All purchases.
- All invoices.
- All orders.
- Advance payments.
- Partial payments.
- Outstanding balance.
- Payment history.
- Old gold exchange history.

Search customers by name and mobile number.

10. OLD GOLD EXCHANGE

Create a dedicated old gold exchange module.

Fields:

- Customer.
- Metal type.
- Purity.
- Gross weight.
- Stone weight.
- Net weight.
- Tested purity (if different).
- Applicable rate.
- Valuation amount.
- Deduction.
- Final exchange value.
- Date.
- Related invoice or order.

Support:

- Old gold purchased for cash.
- Old gold exchanged against new jewellery.
- Old gold received as advance credit.

Maintain a separate old-gold inventory ledger.

Never treat old gold received as new jewellery stock without recording its testing, valuation and processing status.

11. ORDER MANAGEMENT

Support custom jewellery orders.

Book and update orders on the computer. Mobile can view order status while connected but cannot book or change orders.

Order information:

- Order number.
- Customer.
- One or more items, each with a description, metal, purity, expected weight, making charges and a fixed or estimated price.
- Optional advance payment and remaining balance.
- Expected delivery date.
- Notes.

Each item has its own fixed-or-estimated price choice. An estimated price is not the final invoice amount.

Order stages:

1. New.
2. In progress.
3. Ready.
4. Delivered.
5. Cancelled.

Show pending and completed orders separately.

Allow payment history and delivery confirmation.

An order can be marked delivered only after an invoice has been created for it. If an order is cancelled, staff decide separately whether and how much of any advance to refund; cancellation does not automatically create a refund.

Do not automatically add an order to finished stock until the appropriate production and inventory transaction is recorded.

12. PAYMENT MANAGEMENT

Maintain complete payment records.

Support:

- Advance payments.
- Partial payments.
- Full payments.
- Customer outstanding balances.
- Supplier payments.
- Refunds.
- Payment history.

Every payment must be linked to the relevant customer, supplier, invoice or order.

Prevent duplicate payment records.

Never calculate profit by treating advance payments as sales revenue without considering the underlying sale.

13. SUPPLIER MANAGEMENT

Create supplier profiles.

Fields:

- Supplier name.
- Contact number.
- Address.
- Purchase history.
- Total purchase amount.
- Amount paid.
- Outstanding balance.

Track purchases, returns and payments.

14. EXPENSE MANAGEMENT

Create an expense module.

Expense categories:

- Rent.
- Electricity.
- Salaries.
- Transport.
- Repairs.
- Packaging.
- Other expenses.

Allow custom expense categories.

Fields:

- Expense date.
- Category.
- Description.
- Amount.
- Payment method.
- Notes.

Provide daily, monthly and yearly expense reports.

15. PROFIT AND LOSS

This is one of the most important modules.

Calculate:

Gross profit = Net sales revenue excluding applicable taxes minus the cost of goods sold.

Net profit = Gross profit minus operating expenses and other applicable costs.

Use actual item purchase cost or a properly configured inventory costing method.

For individually tracked jewellery, preserve the item’s purchase cost.

For pooled stock, support weighted-average cost if selected.

Track:

- Sales.
- Purchases.
- Cost of goods sold.
- Making charges.
- Discounts.
- Expenses.
- Gross profit.
- Net profit.
- Cash received.
- Outstanding receivables.
- Supplier liabilities.

Clearly explain which values are accounting figures and which are cash-flow figures.

Never calculate profit simply by multiplying current gold rate by stock weight.

Store money as integer paise and weights as integer milligrams, because SQLite has no exact decimal type. Avoid JavaScript floating-point errors in financial calculations and test one clear rounding rule.

16. AUDIT HISTORY

Record all important changes.

Build audit recording into each business feature from the start, beginning with the first business records. Do not wait until Phase 17 to start recording changes.

Audit fields:

- User ID.
- User name.
- Action.
- Module.
- Record ID.
- Previous values.
- New values.
- Date and time.
- Device information where appropriate.

Track:

- Stock additions.
- Stock removals.
- Invoice creation.
- Invoice cancellation.
- Payment changes.
- Gold-rate changes.
- Order changes.
- Expense changes.

Do not allow normal users to erase audit history.

17. MULTI-BRANCH SUPPORT

Initially operate with one branch.

However, prepare the database design for multiple branches.

Add branch IDs to:

- Stock.
- Purchases.
- Sales.
- Orders.
- Expenses.
- Payments.
- Employees.
- Reports.

Avoid hardcoding a single branch into the database architecture.

18. BACKUP AND RESTORE

The Windows computer should maintain automatic database backups.

Set up the basic backup and test restoring to a fresh database before entering real business data. Keep daily backups in a folder on the shop PC and automatically copy them to an external drive. Alert staff if the drive is missing or the copy fails. An external copy protects against losing both the database and local backups when the shop PC fails.

GitHub is for application code and instructions, not database backups, business records or secrets. If the shop PC fails, another computer must run the application and database and restore the external backup before it can serve shop data.

Requirements:

- Daily automatic backup.
- Manual backup button.
- Export Excel.
- Export PDF reports.
- Restore from backup.
- Backup verification.
- Backup history.

Allow backup files to be saved to a selected folder on the computer or external drive.

Do not store database passwords in the mobile application.

19. USER INTERFACE

Create a premium, modern jewellery-business interface.

Design:

- Elegant gold and charcoal theme.
- Clean white/light background option.
- Easy-to-read dashboard cards.
- Professional tables.
- Simple forms.
- Search and filters.
- Charts and reports.
- Bottom navigation.
- Consistent icons.
- Responsive Android and iOS layouts.

Make the app easy for shop employees who are not technically experienced.

Main navigation:

1. Dashboard.
2. Stock.
3. Sales.
4. Orders.
5. Customers.
6. More.

20. SECURITY

- Individual login accounts.
- Secure password storage.
- Authenticated API requests.
- Encrypted remote connections.
- Database access only through the backend.
- Database file not shared over the network; only the backend opens it.
- Input validation.
- Secure session handling.
- Audit records.
- Automatic session expiry.
- Protect customer and financial information.

All users have equal business permissions, but individual accounts must remain separate.

Computer-only operations must be enforced by the backend for approved computers and laptops, not merely by hiding mobile buttons or trusting the device type reported by a client.

Decided in Phase 5:

- A computer is approved by entering a one-time pairing code (made on an approved computer, or by a command on the shop PC). Its browser then holds a secret key that the backend checks on every computer-only request. A computer can be switched off at any time.
- Passwords are stored only as scrypt hashes. Session tokens, computer keys and pairing codes are stored only as hashes. None of them, nor any password, may appear in the audit history.
- Passwords must be 8 to 128 characters and different from the username. 10 wrong passwords in a row lock a username for 5 minutes.
- A shop computer is signed out after 8 hours without activity (24 hours at most); a phone stays signed in for up to 30 days.
- Anyone signed in on an approved computer can add staff, reset passwords and switch people on or off. A password set or reset by someone else must be changed at the next sign-in. Changing a password ends that person's other sign-ins.
- The first account, and recovery when no approved computer or sign-in is available, use commands run on the shop PC.

Shop Wi-Fi HTTPS is declined for now. Plain HTTP does not encrypt passwords or business data on that network; revisit this risk before using real data. Tailscale protects remote connections but does not automatically protect ordinary direct Wi-Fi traffic.

21. DEVELOPMENT RULES

Follow these rules strictly:

1. Build the project in small phases.
2. Explain every technology in beginner-friendly language.
3. Use simple JavaScript.
4. Avoid unnecessary complicated architecture.
5. Use reusable components.
6. Keep frontend, backend and database code separate.
7. Provide complete code for every file you create.
8. Always mention the exact file path.
9. Never omit important code with phrases such as “same as above”.
10. Explain how to install every package.
11. Give Windows terminal commands.
12. Explain how to run the backend.
13. Explain how to run the mobile application.
14. Include database creation scripts and migrations.
15. Test important financial calculations.
16. Test offline estimate calculations and cached-rate fallback, plus safe retries and concurrent online stock changes.
17. Test multiple users creating transactions simultaneously.
18. Explain errors and how to fix them.
19. Do not proceed to the next phase until the current phase works.
20. Never invent successful test results.

22. DEVELOPMENT PHASES

Follow the current phase order and completion criteria in [ROADMAP.md](./ROADMAP.md). Build the computer and mobile features according to the work allocation in section 3.

23. FIRST TASK

Do not start writing the entire application immediately.

First, provide:

1. Final system architecture.
2. Simple explanation of how the Windows computer, mobile phones, Wi-Fi and mobile internet work together.
3. Project folder structure.
4. Database table design and relationships.
5. Explanation of offline calculations and rate storage.
6. Development roadmap.
7. Required software installation checklist for Windows.

After explaining these, begin Phase 1 and wait for my confirmation before proceeding to the next phase.

Remember: I am learning programming while building this application. Help me understand what I am creating, not just copy and paste code.

The final goal is a reliable, professional Gold and Silver Jewellery Shop Management System that can be used in a real jewellery business.