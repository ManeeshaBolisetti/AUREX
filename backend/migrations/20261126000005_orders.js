const { standardColumns, wholeNumber, dateColumn, oneOf } = require('../src/db/schema');

// Custom orders. An order has one or more items; each item has its own fixed or estimated price.
exports.up = async (knex) => {
  await knex.schema.createTable('orders', (t) => {
    standardColumns(knex, t, { idempotency: true });
    t.text('order_number').notNullable();
    t.text('customer_id').notNullable().references('id').inTable('customers');
    t.text('status').notNullable().defaultTo('new');
    oneOf(t, 'status', ['new', 'in_progress', 'ready', 'delivered', 'cancelled']);
    dateColumn(t, 'order_date');
    dateColumn(t, 'expected_delivery_date', { nullable: true });
    dateColumn(t, 'delivered_on', { nullable: true });
    t.text('cancel_reason');
    t.text('notes');
    t.unique(['branch_id', 'order_number']);
    t.index(['branch_id', 'status']);
    t.index(['branch_id', 'customer_id']);
  });

  await knex.schema.createTable('order_items', (t) => {
    standardColumns(knex, t);
    t.text('order_id').notNullable().references('id').inTable('orders');
    t.integer('line_no').notNullable();
    t.text('description').notNullable();
    t.text('metal_type_id').notNullable().references('id').inTable('metal_types');
    t.text('purity_id').notNullable().references('id').inTable('purities');
    wholeNumber(t, 'expected_weight_mg');
    // Making charge as agreed at booking (same units as making_charge_rules).
    t.text('making_method');
    oneOf(t, 'making_method', ['percentage', 'per_gram', 'fixed']);
    wholeNumber(t, 'making_rate_value', { nullable: true });
    t.text('price_type').notNullable();
    oneOf(t, 'price_type', ['fixed', 'estimated']);
    wholeNumber(t, 'amount_paise', { nullable: true });
    t.unique(['order_id', 'line_no']);
    // A fixed price must have an amount; an estimate may still be blank.
    t.check("price_type = 'estimated' or amount_paise is not null", [], 'order_items_fixed_needs_amount');
  });

  // Every status change of an order is kept, never edited.
  await knex.schema.createTable('order_status_history', (t) => {
    standardColumns(knex, t);
    t.text('order_id').notNullable().references('id').inTable('orders');
    t.text('from_status');
    t.text('to_status').notNullable();
    t.text('note');
    t.index(['order_id', 'created_at']);
  });
};

exports.down = async (knex) => {
  await knex.schema.dropTable('order_status_history');
  await knex.schema.dropTable('order_items');
  await knex.schema.dropTable('orders');
};
