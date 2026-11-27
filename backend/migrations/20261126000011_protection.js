const { addProtection, removeProtection } = require('../src/db/protection');

// Switches on the database's own rules: no deleting business records, no editing history
// tables, versions that go up by 1, frozen invoices, and delivery only after an invoice.
// This runs after the starter data so that data can be inserted first.
exports.up = async (knex) => {
  await addProtection(knex);
};

exports.down = async (knex) => {
  await removeProtection(knex);
};
