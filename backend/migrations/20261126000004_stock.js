const { standardColumns, wholeNumber, dateColumn, flag, oneOf } = require('../src/db/schema');

// Stock: individual pieces (items), bulk or old metal tracked by weight (stock_pools),
// and the history of every stock change (stock_movements).
exports.up = async (knex) => {
  // One row per piece of new jewellery.
  await knex.schema.createTable('items', (t) => {
    standardColumns(knex, t, { idempotency: true });
    t.text('item_code').notNullable();
    t.text('barcode');
    t.text('name').notNullable();
    t.text('category_id').notNullable().references('id').inTable('categories');
    t.text('metal_type_id').notNullable().references('id').inTable('metal_types');
    t.text('purity_id').notNullable().references('id').inTable('purities');
    wholeNumber(t, 'gross_weight_mg');
    wholeNumber(t, 'stone_weight_mg');
    wholeNumber(t, 'other_deduction_mg');
    wholeNumber(t, 'net_weight_mg');
    wholeNumber(t, 'purchase_cost_paise');
    dateColumn(t, 'purchase_date', { nullable: true });
    t.text('supplier_id').references('id').inTable('suppliers');
    t.text('status').notNullable().defaultTo('available');
    oneOf(t, 'status', ['available', 'sold', 'removed']);
    t.text('notes');
    t.text('photo_path');
    t.unique(['branch_id', 'item_code']);
    t.unique(['branch_id', 'barcode']);
    t.index(['branch_id', 'status']);
    // Net metal weight is always gross weight minus stone weight and other non-metal deductions.
    t.check('net_weight_mg = gross_weight_mg - stone_weight_mg - other_deduction_mg', [], 'items_net_weight_matches');
  });

  // Metal tracked only by weight, such as bulk metal or processed old gold.
  await knex.schema.createTable('stock_pools', (t) => {
    standardColumns(knex, t, { idempotency: true });
    t.text('pool_type').notNullable();
    oneOf(t, 'pool_type', ['bulk', 'old_metal']);
    t.text('name').notNullable();
    t.text('metal_type_id').notNullable().references('id').inTable('metal_types');
    t.text('purity_id').notNullable().references('id').inTable('purities');
    // The balance can never go below zero.
    wholeNumber(t, 'current_weight_mg');
    wholeNumber(t, 'total_cost_paise');
    t.text('notes');
    flag(t, 'is_active', true);
    t.unique(['branch_id', 'name']);
  });

  // Every stock change is a new row; rows are never edited or deleted. A mistake is fixed with a
  // "reversal" row that points at the movement it cancels (a movement can be reversed only once).
  // A movement is about exactly one item or one pool. weight_change_mg and cost_change_paise can
  // be negative.
  await knex.schema.createTable('stock_movements', (t) => {
    standardColumns(knex, t, { idempotency: true });
    t.text('item_id').references('id').inTable('items');
    t.text('stock_pool_id').references('id').inTable('stock_pools');
    t.text('movement_type').notNullable();
    oneOf(t, 'movement_type', ['add', 'sell', 'remove', 'return', 'transfer_out', 'transfer_in', 'adjust', 'reversal']);
    t.integer('weight_change_mg').notNullable();
    t.integer('cost_change_paise').notNullable().defaultTo(0);
    t.text('reason');
    t.text('reference_type');
    t.text('reference_id');
    t.text('other_branch_id').references('id').inTable('branches');
    t.text('reverses_movement_id').references('id').inTable('stock_movements');
    t.unique(['reverses_movement_id']);
    t.index(['branch_id', 'item_id']);
    t.index(['branch_id', 'stock_pool_id']);
    t.check('(item_id is null) <> (stock_pool_id is null)', [], 'stock_movements_one_target');
    t.check("typeof(weight_change_mg) = 'integer'", [], 'stock_movements_weight_whole');
    t.check("typeof(cost_change_paise) = 'integer'", [], 'stock_movements_cost_whole');
    t.check("(movement_type = 'reversal') = (reverses_movement_id is not null)", [], 'stock_movements_reversal_link');
  });

  // How making charges are worked out for a category or one item.
  // method 'percentage': rate_value is basis points (100 = 1%) of the metal value
  // method 'per_gram':   rate_value is paise per gram
  // method 'fixed':      rate_value is paise per item
  await knex.schema.createTable('making_charge_rules', (t) => {
    standardColumns(knex, t);
    t.text('category_id').references('id').inTable('categories');
    t.text('item_id').references('id').inTable('items');
    t.text('method').notNullable();
    oneOf(t, 'method', ['percentage', 'per_gram', 'fixed']);
    wholeNumber(t, 'rate_value');
    dateColumn(t, 'effective_from');
    flag(t, 'is_active', true);
    t.check('category_id is null or item_id is null', [], 'making_charge_rules_one_scope');
  });
};

exports.down = async (knex) => {
  await knex.schema.dropTable('making_charge_rules');
  await knex.schema.dropTable('stock_movements');
  await knex.schema.dropTable('stock_pools');
  await knex.schema.dropTable('items');
};
