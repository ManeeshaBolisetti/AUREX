const { standardColumns, wholeNumber, dateColumn, oneOf } = require('../src/db/schema');

// Sales: estimates (a price quoted before a sale) and invoices (the actual sale).
exports.up = async (knex) => {
  await knex.schema.createTable('estimates', (t) => {
    standardColumns(knex, t, { idempotency: true });
    t.text('estimate_number').notNullable();
    // A walk-in estimate may have no customer yet; an invoice always has one.
    t.text('customer_id').references('id').inTable('customers');
    dateColumn(t, 'estimate_date');
    t.text('status').notNullable().defaultTo('draft');
    oneOf(t, 'status', ['draft', 'issued', 'converted', 'cancelled']);
    wholeNumber(t, 'items_total_paise');
    wholeNumber(t, 'discount_paise');
    wholeNumber(t, 'tax_amount_paise');
    wholeNumber(t, 'total_paise');
    t.text('notes');
    t.unique(['branch_id', 'estimate_number']);
    t.check(
      'total_paise = items_total_paise - discount_paise + tax_amount_paise',
      [],
      'estimates_total_matches'
    );
  });

  // The rate and making charge are copied in as numbers, so changing a rate later never changes
  // a saved estimate.
  await knex.schema.createTable('estimate_items', (t) => {
    standardColumns(knex, t);
    t.text('estimate_id').notNullable().references('id').inTable('estimates');
    t.integer('line_no').notNullable();
    t.text('description').notNullable();
    t.text('metal_type_id').notNullable().references('id').inTable('metal_types');
    t.text('purity_id').notNullable().references('id').inTable('purities');
    wholeNumber(t, 'weight_mg');
    wholeNumber(t, 'rate_per_gram_paise', { min: 1 });
    dateColumn(t, 'rate_date');
    wholeNumber(t, 'metal_value_paise');
    t.text('making_method').notNullable();
    oneOf(t, 'making_method', ['percentage', 'per_gram', 'fixed']);
    wholeNumber(t, 'making_rate_value');
    wholeNumber(t, 'making_charge_paise');
    wholeNumber(t, 'line_total_paise');
    t.unique(['estimate_id', 'line_no']);
    t.check('line_total_paise = metal_value_paise + making_charge_paise', [], 'estimate_items_total_matches');
  });

  await knex.schema.createTable('invoices', (t) => {
    standardColumns(knex, t, { idempotency: true });
    t.text('invoice_number').notNullable();
    // Every invoice has a customer.
    t.text('customer_id').notNullable().references('id').inTable('customers');
    t.text('order_id').references('id').inTable('orders');
    t.text('estimate_id').references('id').inTable('estimates');
    dateColumn(t, 'invoice_date');
    t.text('status').notNullable().defaultTo('issued');
    oneOf(t, 'status', ['issued', 'cancelled']);
    wholeNumber(t, 'items_total_paise');
    wholeNumber(t, 'discount_paise');
    wholeNumber(t, 'other_charges_paise');
    // Tax is optional. The name and rate used are copied onto the invoice.
    t.text('tax_name');
    wholeNumber(t, 'tax_rate_bp', { nullable: true });
    wholeNumber(t, 'tax_amount_paise');
    wholeNumber(t, 'total_paise');
    // Credits already agreed at billing: old gold exchange value and order advance applied.
    wholeNumber(t, 'exchange_credit_paise');
    wholeNumber(t, 'advance_applied_paise');
    t.text('cancelled_at');
    t.text('cancelled_by').references('id').inTable('users');
    t.text('cancel_reason');
    t.text('notes');
    t.unique(['branch_id', 'invoice_number']);
    t.index(['branch_id', 'customer_id']);
    t.index(['branch_id', 'invoice_date']);
    t.index(['order_id']);
    t.check(
      'total_paise = items_total_paise - discount_paise + other_charges_paise + tax_amount_paise',
      [],
      'invoices_total_matches'
    );
    t.check(
      'exchange_credit_paise + advance_applied_paise <= total_paise',
      [],
      'invoices_credits_within_total'
    );
    t.check(
      "(status = 'cancelled') = (cancelled_at is not null)",
      [],
      'invoices_cancel_details'
    );
    t.check(
      "status <> 'cancelled' or (cancel_reason is not null and cancelled_by is not null)",
      [],
      'invoices_cancel_needs_reason'
    );
  });

  // Invoice lines are a permanent snapshot of what was sold: names, weights, rate and making
  // charge are copied in as plain values and are never edited. Exactly one of item_id or
  // stock_pool_id says what was sold from stock; it may be empty for a made-to-order line.
  await knex.schema.createTable('invoice_items', (t) => {
    standardColumns(knex, t);
    t.text('invoice_id').notNullable().references('id').inTable('invoices');
    t.integer('line_no').notNullable();
    t.text('item_id').references('id').inTable('items');
    t.text('stock_pool_id').references('id').inTable('stock_pools');
    t.text('order_item_id').references('id').inTable('order_items');
    t.text('item_code');
    t.text('description').notNullable();
    t.text('metal_name').notNullable();
    t.text('purity_name').notNullable();
    wholeNumber(t, 'gross_weight_mg');
    wholeNumber(t, 'stone_weight_mg');
    wholeNumber(t, 'net_weight_mg');
    wholeNumber(t, 'rate_per_gram_paise', { min: 1 });
    dateColumn(t, 'rate_date');
    wholeNumber(t, 'metal_value_paise');
    t.text('making_method').notNullable();
    oneOf(t, 'making_method', ['percentage', 'per_gram', 'fixed']);
    wholeNumber(t, 'making_rate_value');
    wholeNumber(t, 'making_charge_paise');
    wholeNumber(t, 'line_total_paise');
    t.unique(['invoice_id', 'line_no']);
    t.index(['item_id']);
    t.check('item_id is null or stock_pool_id is null', [], 'invoice_items_one_stock_source');
    t.check('line_total_paise = metal_value_paise + making_charge_paise', [], 'invoice_items_total_matches');
  });
};

exports.down = async (knex) => {
  await knex.schema.dropTable('invoice_items');
  await knex.schema.dropTable('invoices');
  await knex.schema.dropTable('estimate_items');
  await knex.schema.dropTable('estimates');
};
