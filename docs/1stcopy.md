> **Old reference only:** This is the original request and does not reflect later decisions. Use [SPEC.md](./SPEC.md), [PROJECT_PLAN.md](./PROJECT_PLAN.md), and [ROADMAP.md](./ROADMAP.md) for the current plan.

PROJECT: GOLD SHOP MANAGER – COMPLETE MOBILE APPLICATION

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

- Mobile application only for daily business operations.
- A Windows computer in the shop will act as the central database server.
- No paid cloud hosting.
- Offline-first architecture.
- Shop Wi-Fi access.
- Secure remote access through mobile internet.
- Local data backup to the shop computer.
- Support multiple shop branches in the future.
- Application language: English.

All users have equal application permissions. However, every user must have a separate login account so that transactions and modifications can be tracked.

2. TECHNOLOGY STACK

Frontend:

- React Native
- Expo
- JavaScript
- React Navigation
- React Native StyleSheet
- React Native Gifted Charts

Mobile local database:

- SQLite using an Expo-compatible SQLite library.

Backend:

- Node.js
- Express.js
- REST API

Main database:

- PostgreSQL installed on the Windows computer.

Networking:

- Shop Wi-Fi for local connections.
- Tailscale for secure remote connections.
- Never expose PostgreSQL directly to the public internet.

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
2. PostgreSQL database.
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

- Show previously synchronized records.
- Allow safe offline transaction entry where supported.
- Store unsynchronized changes in a local queue.
- Synchronize when connectivity returns.

Use unique transaction IDs, timestamps, idempotency keys and record versioning to avoid duplicate transactions and accidental overwrites.

The central PostgreSQL database must be the final source of truth.

Handle synchronization conflicts safely. Never silently overwrite stock, payments or bills. If two offline users modify the same stock, detect the conflict and require reconciliation before accepting an invalid transaction.

Do not promise live data when the central computer or network is unavailable.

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

Order information:

- Order number.
- Customer.
- Item description.
- Metal.
- Purity.
- Expected weight.
- Estimated amount.
- Advance payment.
- Remaining balance.
- Expected delivery date.
- Notes.

Order stages:

1. New.
2. In progress.
3. Ready.
4. Delivered.
5. Cancelled.

Show pending and completed orders separately.

Allow payment history and delivery confirmation.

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

Use precise decimal database types for monetary values and weights. Avoid JavaScript floating-point errors in financial calculations.

16. AUDIT HISTORY

Record all important changes.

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
- No exposed PostgreSQL port.
- Input validation.
- Secure session handling.
- Audit records.
- Automatic session expiry.
- Protect customer and financial information.

All users have equal business permissions, but individual accounts must remain separate.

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
16. Test offline synchronization.
17. Test multiple users creating transactions simultaneously.
18. Explain errors and how to fix them.
19. Do not proceed to the next phase until the current phase works.
20. Never invent successful test results.

22. DEVELOPMENT PHASES

Build in this exact order:

Phase 1: Project setup, architecture and folder structure.

Phase 2: Windows computer backend setup and PostgreSQL database.

Phase 3: React Native Expo mobile application setup.

Phase 4: Authentication and individual user accounts.

Phase 5: Database tables, relationships and migrations.

Phase 6: Dashboard UI.

Phase 7: Gold and silver stock management.

Phase 8: Gold and silver rate management.

Phase 9: Customer management.

Phase 10: Sales and invoice generation.

Phase 11: Orders and custom jewellery.

Phase 12: Old gold exchange.

Phase 13: Payments and supplier management.

Phase 14: Expenses and profit/loss calculations.

Phase 15: Offline SQLite storage and synchronization.

Phase 16: Shop Wi-Fi and secure remote access through Tailscale.

Phase 17: Audit logs and backup/restore.

Phase 18: Reports, Excel export and PDF export.

Phase 19: Multi-user testing, security testing and financial validation.

Phase 20: Android and iOS production builds.

23. FIRST TASK

Do not start writing the entire application immediately.

First, provide:

1. Final system architecture.
2. Simple explanation of how the Windows computer, mobile phones, Wi-Fi and mobile internet work together.
3. Project folder structure.
4. Database table design and relationships.
5. Explanation of offline synchronization.
6. Development roadmap.
7. Required software installation checklist for Windows.

After explaining these, begin Phase 1 and wait for my confirmation before proceeding to the next phase.

Remember: I am learning programming while building this application. Help me understand what I am creating, not just copy and paste code.

The final goal is a reliable, professional Gold and Silver Jewellery Shop Management System that can be used in a real jewellery business.