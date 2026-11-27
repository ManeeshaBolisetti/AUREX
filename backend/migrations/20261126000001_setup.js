const { standardColumns, wholeNumber, flag, oneOf } = require('../src/db/schema');

// Setup tables: the branch, the users, shop settings and the lists staff pick from.
exports.up = async (knex) => {
  // A branch is a shop location. This is the only table without a branch_id (it IS the branch).
  // created_by here is plain text because users are created after branches.
  await knex.schema.createTable('branches', (t) => {
    t.text('id').primary();
    t.text('name').notNullable();
    t.text('code').notNullable().unique();
    t.text('address');
    t.text('phone');
    flag(t, 'is_active', true);
    t.text('created_at').notNullable().defaultTo(knex.raw("(strftime('%Y-%m-%dT%H:%M:%fZ','now'))"));
    t.text('updated_at').notNullable().defaultTo(knex.raw("(strftime('%Y-%m-%dT%H:%M:%fZ','now'))"));
    t.integer('version').notNullable().defaultTo(1);
    t.text('created_by');
    t.check('version >= 1');
  });

  // Staff logins. Passwords are stored only as a hash (added in Phase 5). The "system" user owns
  // starter data and automatic actions; it cannot log in.
  await knex.schema.createTable('users', (t) => {
    t.text('id').primary();
    t.text('branch_id').notNullable().references('id').inTable('branches');
    t.text('created_at').notNullable().defaultTo(knex.raw("(strftime('%Y-%m-%dT%H:%M:%fZ','now'))"));
    t.text('updated_at').notNullable().defaultTo(knex.raw("(strftime('%Y-%m-%dT%H:%M:%fZ','now'))"));
    t.integer('version').notNullable().defaultTo(1);
    t.text('created_by').references('id').inTable('users');
    t.text('username').notNullable().collate('nocase');
    t.text('display_name').notNullable();
    t.text('password_hash');
    flag(t, 'is_active', true);
    flag(t, 'is_system', false);
    t.text('last_login_at');
    t.unique(['username']);
    t.check('version >= 1');
    t.check('is_system = 1 or created_by is not null', [], 'users_created_by_required');
    t.check('is_system = 0 or password_hash is null', [], 'users_system_cannot_log_in');
  });

  // Shop settings as name/value pairs, for example shop_name.
  await knex.schema.createTable('settings', (t) => {
    standardColumns(knex, t);
    t.text('key').notNullable();
    t.text('value').notNullable();
    t.unique(['branch_id', 'key']);
  });

  await knex.schema.createTable('metal_types', (t) => {
    standardColumns(knex, t);
    t.text('code').notNullable();
    t.text('name').notNullable();
    flag(t, 'is_active', true);
    t.unique(['branch_id', 'code']);
    t.unique(['branch_id', 'name']);
  });

  // A purity of a metal, for example 22K gold (fineness 916 parts per 1000).
  await knex.schema.createTable('purities', (t) => {
    standardColumns(knex, t);
    t.text('metal_type_id').notNullable().references('id').inTable('metal_types');
    t.text('name').notNullable();
    t.integer('fineness_per_thousand').notNullable();
    flag(t, 'is_active', true);
    t.unique(['branch_id', 'metal_type_id', 'name']);
    t.check('fineness_per_thousand between 1 and 1000', [], 'purities_fineness_range');
  });

  await knex.schema.createTable('categories', (t) => {
    standardColumns(knex, t);
    t.text('name').notNullable();
    flag(t, 'is_active', true);
    t.unique(['branch_id', 'name']);
  });

  // Optional tax. Nothing is assumed: a row exists only if the shop adds one, and it is switched
  // off until the shop has the rules from its accountant. rate_bp is basis points (100 = 1%).
  await knex.schema.createTable('tax_settings', (t) => {
    standardColumns(knex, t);
    t.text('name').notNullable();
    wholeNumber(t, 'rate_bp');
    flag(t, 'is_enabled', false);
    t.text('notes');
    t.unique(['branch_id', 'name']);
    t.check('rate_bp <= 10000', [], 'tax_settings_rate_range');
  });

  // The next number for each kind of document. The backend takes the next number inside the same
  // transaction that saves the document, so numbers are never skipped or repeated.
  await knex.schema.createTable('document_sequences', (t) => {
    standardColumns(knex, t);
    t.text('kind').notNullable();
    oneOf(t, 'kind', ['invoice', 'order', 'estimate']);
    t.text('prefix').notNullable();
    t.integer('padding').notNullable().defaultTo(6);
    wholeNumber(t, 'next_number', { min: 1 });
    t.unique(['branch_id', 'kind']);
    t.check('padding between 1 and 12', [], 'document_sequences_padding_range');
  });
};

exports.down = async (knex) => {
  await knex.schema.dropTable('document_sequences');
  await knex.schema.dropTable('tax_settings');
  await knex.schema.dropTable('categories');
  await knex.schema.dropTable('purities');
  await knex.schema.dropTable('metal_types');
  await knex.schema.dropTable('settings');
  await knex.schema.dropTable('users');
  await knex.schema.dropTable('branches');
};
