const { standardColumns, wholeNumber, dateColumn, oneOf } = require('../src/db/schema');

// Old gold exchange. Old gold received is NOT new stock: it is recorded here with its testing,
// valuation and processing status, in its own ledger.
exports.up = async (knex) => {
  await knex.schema.createTable('old_gold_exchanges', (t) => {
    standardColumns(knex, t, { idempotency: true });
    t.text('customer_id').notNullable().references('id').inTable('customers');
    // cash_purchase: bought for cash; exchange: taken against new jewellery;
    // advance_credit: kept as credit for a later purchase.
    t.text('exchange_kind').notNullable();
    oneOf(t, 'exchange_kind', ['cash_purchase', 'exchange', 'advance_credit']);
    dateColumn(t, 'exchange_date');
    t.text('metal_type_id').notNullable().references('id').inTable('metal_types');
    t.text('purity_id').notNullable().references('id').inTable('purities');
    wholeNumber(t, 'gross_weight_mg');
    wholeNumber(t, 'stone_weight_mg');
    wholeNumber(t, 'net_weight_mg');
    // Purity found by testing, if different from the one stated.
    t.text('tested_purity_id').references('id').inTable('purities');
    wholeNumber(t, 'rate_per_gram_paise', { min: 1 });
    wholeNumber(t, 'valuation_paise');
    wholeNumber(t, 'deduction_paise');
    wholeNumber(t, 'final_value_paise');
    t.text('related_invoice_id').references('id').inTable('invoices');
    t.text('related_order_id').references('id').inTable('orders');
    t.text('status').notNullable().defaultTo('received');
    oneOf(t, 'status', ['received', 'tested', 'processed', 'cancelled']);
    t.text('notes');
    t.index(['branch_id', 'customer_id']);
    t.check('net_weight_mg = gross_weight_mg - stone_weight_mg', [], 'old_gold_net_weight_matches');
    t.check('final_value_paise = valuation_paise - deduction_paise', [], 'old_gold_final_value_matches');
  });

  // The old-gold inventory ledger: every change is a new row. weight_change_mg can be negative
  // (for example when the gold is processed into stock or sold to a refiner).
  await knex.schema.createTable('old_gold_ledger', (t) => {
    standardColumns(knex, t);
    t.text('exchange_id').notNullable().references('id').inTable('old_gold_exchanges');
    t.text('entry_type').notNullable();
    oneOf(t, 'entry_type', ['received', 'test_adjustment', 'processed_to_stock', 'sold_to_refiner', 'adjustment']);
    t.integer('weight_change_mg').notNullable();
    t.text('stock_pool_id').references('id').inTable('stock_pools');
    t.text('notes');
    t.index(['exchange_id', 'created_at']);
    t.check("typeof(weight_change_mg) = 'integer'", [], 'old_gold_ledger_weight_whole');
  });
};

exports.down = async (knex) => {
  await knex.schema.dropTable('old_gold_ledger');
  await knex.schema.dropTable('old_gold_exchanges');
};
