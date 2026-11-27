// Shared building blocks for the database migrations, so every table follows the
// same rules from docs/DATABASE.md.

// Current time in UTC, written the same way everywhere (for example 2026-11-26T09:46:11.549Z).
const NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ','now'))";

// Columns that every table (except "branches") has.
//   id               unique code for the row (UUID text, made by the backend)
//   branch_id        which shop branch the row belongs to
//   created_at       when the row was made (UTC)
//   updated_at       when the row last changed (UTC; set by the backend when it updates a row)
//   version          starts at 1 and goes up by exactly 1 on every change, so two people
//                    changing the same row at once are detected instead of overwriting each other
//   created_by       the user who made the row
// With { idempotency: true } the table also gets an idempotency_key: a code made when a request is
// first sent. Sending the same request again (for example after a bad connection) is rejected
// instead of making a duplicate.
function standardColumns(knex, t, { idempotency = false } = {}) {
  t.text('id').primary();
  t.text('branch_id').notNullable().references('id').inTable('branches');
  t.text('created_at').notNullable().defaultTo(knex.raw(NOW));
  t.text('updated_at').notNullable().defaultTo(knex.raw(NOW));
  t.integer('version').notNullable().defaultTo(1);
  t.text('created_by').notNullable().references('id').inTable('users');
  if (idempotency) {
    t.text('idempotency_key');
    t.unique(['branch_id', 'idempotency_key']);
  }
  t.check('version >= 1');
}

// Money is stored as whole paise and weights as whole milligrams. These columns must hold whole
// numbers: a value such as 12.5 is rejected, so floating-point errors cannot get into the data.
function wholeNumber(t, name, { min = 0, nullable = false } = {}) {
  const column = t.integer(name);
  if (!nullable) column.notNullable();
  const nullPart = nullable ? `${name} is null or ` : '';
  t.check(`${nullPart}(typeof(${name}) = 'integer' and ${name} >= ?)`, [min], `${t._tableName}_${name}_whole`);
  return column;
}

// A calendar date written as YYYY-MM-DD (for example 2026-11-26).
function dateColumn(t, name, { nullable = false } = {}) {
  const column = t.text(name);
  if (!nullable) column.notNullable();
  const nullPart = nullable ? `${name} is null or ` : '';
  // "is" instead of "=": date() gives NULL for text that is not a date, and a NULL result would
  // let the value through.
  t.check(`${nullPart}date(${name}) is ${name}`, [], `${t._tableName}_${name}_is_date`);
  return column;
}

// A 0/1 yes-no column.
function flag(t, name, defaultValue) {
  const column = t.integer(name).notNullable().defaultTo(defaultValue ? 1 : 0);
  t.check(`${name} in (0, 1)`, [], `${t._tableName}_${name}_is_flag`);
  return column;
}

// Limits a text column to a fixed list of allowed values.
function oneOf(t, name, values) {
  const list = values.map((value) => `'${value}'`).join(', ');
  t.check(`${name} in (${list})`, [], `${t._tableName}_${name}_allowed`);
}

module.exports = { NOW, standardColumns, wholeNumber, dateColumn, flag, oneOf };
