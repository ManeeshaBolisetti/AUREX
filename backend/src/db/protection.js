// Rules that the database itself enforces, so a mistake in app code cannot erase or rewrite history.
// They are small "triggers" that stop a change before it happens and explain why.

// Tables whose rows can never be changed or deleted after they are saved. A mistake is fixed by
// adding a new row (a reversal, refund or adjustment).
const APPEND_ONLY_TABLES = [
  'audit_logs',
  'stock_movements',
  'metal_rates',
  'order_status_history',
  'old_gold_ledger',
  'payments',
  'invoice_items',
];

// Tables whose rows can be edited but never deleted (use is_active or a status instead).
// Every edit must raise the row's version by exactly 1, so simultaneous edits are detected.
const NO_DELETE_TABLES = [
  'branches',
  'users',
  'settings',
  'metal_types',
  'purities',
  'categories',
  'tax_settings',
  'document_sequences',
  'customers',
  'suppliers',
  'items',
  'stock_pools',
  'making_charge_rules',
  'orders',
  'order_items',
  'estimates',
  'estimate_items',
  'invoices',
  'purchases',
  'purchase_items',
  'expense_categories',
  'expenses',
  'old_gold_exchanges',
  'backups_history',
];

const ALL_PROTECTED_TABLES = [...APPEND_ONLY_TABLES, ...NO_DELETE_TABLES];

// Columns of an invoice that must never change once it is issued.
const INVOICE_FROZEN_COLUMNS = [
  'branch_id',
  'created_at',
  'created_by',
  'invoice_number',
  'customer_id',
  'order_id',
  'estimate_id',
  'invoice_date',
  'items_total_paise',
  'discount_paise',
  'other_charges_paise',
  'tax_name',
  'tax_rate_bp',
  'tax_amount_paise',
  'total_paise',
  'exchange_credit_paise',
  'advance_applied_paise',
];

function trigger(name, timing, event, table, when, message) {
  const condition = when ? `when ${when}` : '';
  return `create trigger ${name} ${timing} ${event} on ${table} ${condition}
    begin select raise(abort, '${message}'); end`;
}

async function addProtection(knex) {
  for (const table of APPEND_ONLY_TABLES) {
    await knex.raw(trigger(`${table}_no_update`, 'before', 'update', table, null, `${table} rows cannot be changed. Add a new row to correct a mistake.`));
    await knex.raw(trigger(`${table}_no_delete`, 'before', 'delete', table, null, `${table} rows cannot be deleted.`));
  }

  for (const table of NO_DELETE_TABLES) {
    await knex.raw(trigger(`${table}_no_delete`, 'before', 'delete', table, null, `${table} rows cannot be deleted. Mark them inactive or cancelled instead.`));
    await knex.raw(trigger(`${table}_version_step`, 'before', 'update', table, 'new.version <> old.version + 1', `Every change to ${table} must raise version by exactly 1. Someone else may have changed this row.`));
    await knex.raw(trigger(`${table}_fixed_origin`, 'before', 'update', table, 'new.id <> old.id or new.created_at <> old.created_at or new.created_by is not old.created_by', `The id, creation time and creator of a ${table} row cannot be changed.`));
  }

  // An issued invoice keeps its numbers forever; only its cancellation details may be added.
  const frozenChanged = INVOICE_FROZEN_COLUMNS.map((column) => `new.${column} is not old.${column}`).join(' or ');
  await knex.raw(trigger('invoices_frozen_values', 'before', 'update', 'invoices', frozenChanged, 'An issued invoice cannot be changed. Cancel it and issue a new one.'));
  await knex.raw(trigger('invoices_stay_cancelled', 'before', 'update', 'invoices', "old.status = 'cancelled' and (new.status <> 'cancelled' or new.cancelled_at is not old.cancelled_at or new.cancelled_by is not old.cancelled_by or new.cancel_reason is not old.cancel_reason)", 'A cancelled invoice cannot be reopened or changed.'));

  // An order starts as new, can be delivered only once an invoice has been issued for it, and
  // cannot change after it is delivered or cancelled.
  await knex.raw(trigger('orders_start_not_delivered', 'before', 'insert', 'orders', "new.status = 'delivered'", 'A new order cannot start as delivered.'));
  await knex.raw(trigger('orders_deliver_needs_invoice', 'before', 'update', 'orders', "new.status = 'delivered' and old.status <> 'delivered' and not exists (select 1 from invoices where order_id = new.id and status = 'issued')", 'An order can be delivered only after an invoice has been issued for it.'));
  await knex.raw(trigger('orders_finished_stay_finished', 'before', 'update', 'orders', "old.status in ('delivered', 'cancelled') and new.status <> old.status", 'A delivered or cancelled order cannot change status.'));
}

async function removeProtection(knex) {
  const names = [
    'invoices_frozen_values',
    'invoices_stay_cancelled',
    'orders_start_not_delivered',
    'orders_deliver_needs_invoice',
    'orders_finished_stay_finished',
  ];
  for (const table of APPEND_ONLY_TABLES) names.push(`${table}_no_update`, `${table}_no_delete`);
  for (const table of NO_DELETE_TABLES) names.push(`${table}_no_delete`, `${table}_version_step`, `${table}_fixed_origin`);
  for (const name of names) await knex.raw(`drop trigger if exists ${name}`);
}

// The same protection for tables added by later migrations. Each migration passes its own
// table lists, so an older migration never depends on tables that did not exist yet.
async function protectTables(knex, { appendOnly = [], noDelete = [] }) {
  for (const table of appendOnly) {
    await knex.raw(trigger(`${table}_no_update`, 'before', 'update', table, null, `${table} rows cannot be changed. Add a new row to correct a mistake.`));
    await knex.raw(trigger(`${table}_no_delete`, 'before', 'delete', table, null, `${table} rows cannot be deleted.`));
  }
  for (const table of noDelete) {
    await knex.raw(trigger(`${table}_no_delete`, 'before', 'delete', table, null, `${table} rows cannot be deleted. Mark them inactive or cancelled instead.`));
    await knex.raw(trigger(`${table}_version_step`, 'before', 'update', table, 'new.version <> old.version + 1', `Every change to ${table} must raise version by exactly 1. Someone else may have changed this row.`));
    await knex.raw(trigger(`${table}_fixed_origin`, 'before', 'update', table, 'new.id <> old.id or new.created_at <> old.created_at or new.created_by is not old.created_by', `The id, creation time and creator of a ${table} row cannot be changed.`));
  }
}

async function unprotectTables(knex, { appendOnly = [], noDelete = [] }) {
  const names = [];
  for (const table of appendOnly) names.push(`${table}_no_update`, `${table}_no_delete`);
  for (const table of noDelete) names.push(`${table}_no_delete`, `${table}_version_step`, `${table}_fixed_origin`);
  for (const name of names) await knex.raw(`drop trigger if exists ${name}`);
}

module.exports = { APPEND_ONLY_TABLES, NO_DELETE_TABLES, ALL_PROTECTED_TABLES, addProtection, removeProtection, protectTables, unprotectTables };
