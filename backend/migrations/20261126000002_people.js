const { standardColumns, dateColumn, flag } = require('../src/db/schema');

// People: customers and suppliers.
exports.up = async (knex) => {
  await knex.schema.createTable('customers', (t) => {
    standardColumns(knex, t, { idempotency: true });
    t.text('name').notNullable();
    t.text('mobile');
    t.text('address');
    t.text('notes');
    dateColumn(t, 'registered_on');
    flag(t, 'is_active', true);
    t.index(['branch_id', 'name']);
    t.index(['branch_id', 'mobile']);
  });

  await knex.schema.createTable('suppliers', (t) => {
    standardColumns(knex, t, { idempotency: true });
    t.text('name').notNullable();
    t.text('contact_number');
    t.text('address');
    t.text('notes');
    flag(t, 'is_active', true);
    t.index(['branch_id', 'name']);
  });
};

exports.down = async (knex) => {
  await knex.schema.dropTable('suppliers');
  await knex.schema.dropTable('customers');
};
