const { standardColumns, wholeNumber, dateColumn, flag, oneOf } = require('../src/db/schema');

// Money: supplier purchases, payments and expenses.
exports.up = async (knex) => {
  await knex.schema.createTable('purchases', (t) => {
    standardColumns(knex, t, { idempotency: true });
    t.text('supplier_id').notNullable().references('id').inTable('suppliers');
    // A purchase from a supplier, or goods returned to a supplier.
    t.text('purchase_type').notNullable().defaultTo('purchase');
    oneOf(t, 'purchase_type', ['purchase', 'return']);
    dateColumn(t, 'purchase_date');
    t.text('reference_no');
    wholeNumber(t, 'total_paise');
    t.text('status').notNullable().defaultTo('active');
    oneOf(t, 'status', ['active', 'cancelled']);
    t.text('notes');
    t.index(['branch_id', 'supplier_id']);
  });

  await knex.schema.createTable('purchase_items', (t) => {
    standardColumns(knex, t);
    t.text('purchase_id').notNullable().references('id').inTable('purchases');
    t.integer('line_no').notNullable();
    t.text('description').notNullable();
    t.text('metal_type_id').references('id').inTable('metal_types');
    t.text('purity_id').references('id').inTable('purities');
    wholeNumber(t, 'weight_mg', { nullable: true });
    wholeNumber(t, 'cost_paise');
    t.text('item_id').references('id').inTable('items');
    t.text('stock_pool_id').references('id').inTable('stock_pools');
    t.unique(['purchase_id', 'line_no']);
    t.check('item_id is null or stock_pool_id is null', [], 'purchase_items_one_stock_target');
  });

  // Every payment is a new row and is never edited. A mistake is fixed by a refund or a
  // reversal row that points at the original payment.
  //   direction 'in'  = money received      direction 'out' = money paid
  //   purpose   'advance' (needs an order), 'payment', or 'refund'
  // It belongs to exactly one party: a customer or a supplier.
  await knex.schema.createTable('payments', (t) => {
    standardColumns(knex, t, { idempotency: true });
    t.text('direction').notNullable();
    oneOf(t, 'direction', ['in', 'out']);
    t.text('purpose').notNullable();
    oneOf(t, 'purpose', ['advance', 'payment', 'refund']);
    t.text('customer_id').references('id').inTable('customers');
    t.text('supplier_id').references('id').inTable('suppliers');
    t.text('invoice_id').references('id').inTable('invoices');
    t.text('order_id').references('id').inTable('orders');
    t.text('purchase_id').references('id').inTable('purchases');
    t.text('method').notNullable();
    oneOf(t, 'method', ['cash', 'upi', 'bank_transfer', 'other']);
    wholeNumber(t, 'amount_paise', { min: 1 });
    dateColumn(t, 'paid_on');
    t.text('reference');
    t.text('notes');
    t.text('reverses_payment_id').references('id').inTable('payments');
    t.unique(['reverses_payment_id']);
    t.index(['branch_id', 'customer_id']);
    t.index(['branch_id', 'supplier_id']);
    t.index(['invoice_id']);
    t.index(['order_id']);
    t.check('(customer_id is null) <> (supplier_id is null)', [], 'payments_exactly_one_party');
    t.check("purpose <> 'advance' or order_id is not null", [], 'payments_advance_needs_order');
    t.check('supplier_id is null or (invoice_id is null and order_id is null)', [], 'payments_supplier_links');
    t.check('customer_id is null or purchase_id is null', [], 'payments_customer_links');
  });

  await knex.schema.createTable('expense_categories', (t) => {
    standardColumns(knex, t);
    t.text('name').notNullable();
    flag(t, 'is_active', true);
    t.unique(['branch_id', 'name']);
  });

  await knex.schema.createTable('expenses', (t) => {
    standardColumns(knex, t, { idempotency: true });
    dateColumn(t, 'expense_date');
    t.text('category_id').notNullable().references('id').inTable('expense_categories');
    t.text('description').notNullable();
    wholeNumber(t, 'amount_paise', { min: 1 });
    t.text('payment_method').notNullable();
    oneOf(t, 'payment_method', ['cash', 'upi', 'bank_transfer', 'other']);
    t.text('status').notNullable().defaultTo('active');
    oneOf(t, 'status', ['active', 'cancelled']);
    t.text('notes');
    t.index(['branch_id', 'expense_date']);
  });

  // How much of each invoice is still unpaid, worked out from the real records so it can never
  // disagree with them:
  //   balance = total - order advance applied - old gold credit - (payments in - refunds out)
  await knex.raw(`
    create view invoice_balances as
    select
      i.id as invoice_id,
      i.branch_id,
      i.invoice_number,
      i.customer_id,
      i.status,
      i.total_paise,
      i.advance_applied_paise,
      i.exchange_credit_paise,
      coalesce(sum(case when p.direction = 'in' then p.amount_paise else -p.amount_paise end), 0) as received_paise,
      i.total_paise - i.advance_applied_paise - i.exchange_credit_paise
        - coalesce(sum(case when p.direction = 'in' then p.amount_paise else -p.amount_paise end), 0) as balance_paise
    from invoices i
    left join payments p on p.invoice_id = i.id
    group by i.id
  `);
};

exports.down = async (knex) => {
  await knex.raw('drop view if exists invoice_balances');
  await knex.schema.dropTable('expenses');
  await knex.schema.dropTable('expense_categories');
  await knex.schema.dropTable('payments');
  await knex.schema.dropTable('purchase_items');
  await knex.schema.dropTable('purchases');
};
