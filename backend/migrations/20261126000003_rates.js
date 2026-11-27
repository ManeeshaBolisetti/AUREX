const { standardColumns, wholeNumber, dateColumn } = require('../src/db/schema');

// Metal rates: one new row each time a rate is entered. Old rows are never changed, so the
// rate used on any past day can always be seen. The user who entered a rate is created_by and
// the entry time is created_at.
exports.up = async (knex) => {
  await knex.schema.createTable('metal_rates', (t) => {
    standardColumns(knex, t, { idempotency: true });
    t.text('metal_type_id').notNullable().references('id').inTable('metal_types');
    t.text('purity_id').notNullable().references('id').inTable('purities');
    wholeNumber(t, 'rate_per_gram_paise', { min: 1 });
    dateColumn(t, 'effective_date');
    t.text('notes');
    // Finds the latest rate for a purity quickly.
    t.index(['branch_id', 'purity_id', 'effective_date', 'created_at']);
  });
};

exports.down = async (knex) => {
  await knex.schema.dropTable('metal_rates');
};
