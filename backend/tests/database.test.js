const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDatabase } = require('../src/config/database');
const { setupDatabase } = require('./helpers/database');

const TABLE_COUNT = 35;

const STANDARD_COLUMNS = ['id', 'branch_id', 'created_at', 'updated_at', 'version', 'created_by'];

async function listTables(db) {
  const rows = await db.raw("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like 'knex_%' order by name");
  return rows.map((row) => row.name);
}

test('migrations create the tables, run down cleanly, and run up again', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'shop-updown-'));
  const db = createDatabase(path.join(folder, 'test.sqlite'));
  t.after(async () => {
    await db.destroy();
    fs.rmSync(folder, { recursive: true, force: true });
  });

  await db.migrate.latest();
  const tables = await listTables(db);
  assert.equal(tables.length, TABLE_COUNT);
  for (const name of ['branches', 'users', 'items', 'stock_movements', 'invoices', 'invoice_items', 'payments', 'audit_logs', 'orders', 'old_gold_ledger', 'sessions', 'devices', 'device_pairing_codes', 'login_attempts']) {
    assert.ok(tables.includes(name), `missing table ${name}`);
  }

  await db.migrate.rollback(undefined, true);
  assert.deepEqual(await listTables(db), []);
  const leftovers = await db.raw("select name from sqlite_master where type in ('trigger', 'view')");
  assert.deepEqual(leftovers, []);

  await db.migrate.latest();
  assert.equal((await listTables(db)).length, TABLE_COUNT);
});

test('every table except branches has the standard columns, and every table is protected from deletion', async (t) => {
  const { db } = await setupDatabase(t);
  const tables = await listTables(db);

  for (const table of tables) {
    const columns = (await db.raw(`pragma table_info(\`${table}\`)`)).map((column) => column.name);
    const expected = table === 'branches' ? STANDARD_COLUMNS.filter((name) => name !== 'branch_id') : STANDARD_COLUMNS;
    for (const name of expected) {
      assert.ok(columns.includes(name), `${table} is missing ${name}`);
    }
  }

  // Every table (not just the first ones) must refuse deletes.
  const triggers = (await db.raw("select name from sqlite_master where type = 'trigger'")).map((row) => row.name);
  for (const table of tables) {
    assert.ok(triggers.includes(`${table}_no_delete`), `${table} has no delete protection`);
  }
});

test('the migrated database passes SQLite integrity checks and enforces foreign keys', async (t) => {
  const { db, base } = await setupDatabase(t);

  assert.deepEqual(await db.raw('pragma foreign_key_check'), []);
  assert.equal((await db.raw('pragma integrity_check'))[0].integrity_check, 'ok');
  assert.equal((await db.raw('pragma foreign_keys'))[0].foreign_keys, 1);

  await assert.rejects(
    db('invoices').insert({
      ...base(), invoice_number: 'INV-X', customer_id: 'no-such-customer', invoice_date: '2026-11-26',
      items_total_paise: 100, discount_paise: 0, other_charges_paise: 0, tax_amount_paise: 0, total_paise: 100,
      exchange_credit_paise: 0, advance_applied_paise: 0,
    }),
    /FOREIGN KEY/
  );
});

test('starter data: Main branch, system user, AUREX, purities, expense categories and document counters', async (t) => {
  const { db, branch, user } = await setupDatabase(t);

  assert.equal(branch.name, 'Main');
  assert.equal(user.username, 'system');
  assert.equal(user.is_system, 1);
  assert.equal(user.password_hash, null);
  assert.equal((await db('settings').where({ key: 'shop_name' }).first()).value, 'AUREX');
  assert.deepEqual((await db('purities').join('metal_types', 'metal_types.id', 'purities.metal_type_id').where('metal_types.code', 'GOLD').select('purities.name').orderBy('purities.name')).map((row) => row.name), ['14K', '18K', '22K', '24K']);
  assert.equal((await db('purities').count({ n: '*' }))[0].n, 7);
  assert.deepEqual((await db('expense_categories').orderBy('name')).map((row) => row.name), ['Electricity', 'Other', 'Packaging', 'Rent', 'Repairs', 'Salaries', 'Transport']);
  assert.deepEqual((await db('document_sequences').orderBy('kind')).map((row) => `${row.kind}:${row.prefix}:${row.next_number}`), ['estimate:EST:1', 'invoice:INV:1', 'order:ORD:1']);
  assert.equal((await db('tax_settings')).length, 0, 'no tax is assumed');
  assert.equal((await db('customers')).length, 0, 'no fake business data');
});

test('money and weights must be whole numbers: decimals, negatives and zero rates are rejected', async (t) => {
  const { db, base, gold, purity22 } = await setupDatabase(t);
  const rate = (value) => ({ ...base(), metal_type_id: gold.id, purity_id: purity22.id, effective_date: '2026-11-26', rate_per_gram_paise: value });

  await db('metal_rates').insert(rate(654350));
  await assert.rejects(db('metal_rates').insert(rate(6543.5)), /CHECK constraint failed/);
  await assert.rejects(db('metal_rates').insert(rate(-1)), /CHECK constraint failed/);
  await assert.rejects(db('metal_rates').insert(rate(0)), /CHECK constraint failed/);
  await assert.rejects(db('metal_rates').insert(rate('abc')), /CHECK constraint failed/);
});

test('dates must be real calendar dates', async (t) => {
  const { addCustomer } = await setupDatabase(t);

  await addCustomer({ registered_on: '2026-02-28' });
  await assert.rejects(addCustomer({ registered_on: '2026-02-30' }), /CHECK constraint failed/);
  await assert.rejects(addCustomer({ registered_on: '26/11/2026' }), /CHECK constraint failed/);
  await assert.rejects(addCustomer({ registered_on: 'tomorrow' }), /CHECK constraint failed/);
});

test('the same request sent twice (same idempotency key) creates only one record', async (t) => {
  const { db, addCustomer } = await setupDatabase(t);

  await addCustomer({ idempotency_key: 'phone-1-request-1' });
  await assert.rejects(addCustomer({ idempotency_key: 'phone-1-request-1' }), /UNIQUE constraint failed/);
  await addCustomer({ idempotency_key: 'phone-1-request-2' });
  // Rows made without a key (such as starter data) never clash with each other.
  await addCustomer();
  await addCustomer();
  assert.equal((await db('customers')).length, 4);
});

test('the audit log can be added to but never changed or deleted', async (t) => {
  const { db, base, user } = await setupDatabase(t);
  const entry = { ...base(), user_id: user.id, user_name: 'System', action: 'create', module: 'customers', record_id: 'abc', new_values: JSON.stringify({ name: 'A' }) };

  await db('audit_logs').insert(entry);
  await assert.rejects(db('audit_logs').where({ id: entry.id }).update({ action: 'edited', version: 2 }), /cannot be changed/);
  await assert.rejects(db('audit_logs').where({ id: entry.id }).del(), /cannot be deleted/);
  await assert.rejects(db('audit_logs').insert({ ...base(), user_id: user.id, user_name: 'System', action: 'x', module: 'y', new_values: 'not json' }), /CHECK constraint failed/);
  assert.equal((await db('audit_logs')).length, 1);
});

test('records cannot be deleted, and each change must raise the version by exactly 1', async (t) => {
  const { db, addCustomer } = await setupDatabase(t);
  const customer = await addCustomer();

  await assert.rejects(db('customers').where({ id: customer.id }).del(), /cannot be deleted/);
  await assert.rejects(db('customers').where({ id: customer.id }).update({ name: 'New name' }), /raise version by exactly 1/);
  await assert.rejects(db('customers').where({ id: customer.id }).update({ name: 'New name', version: 3 }), /raise version by exactly 1/);
  await db('customers').where({ id: customer.id }).update({ name: 'New name', version: 2 });
  await assert.rejects(db('customers').where({ id: customer.id }).update({ id: 'other', version: 3 }), /cannot be changed/);
  assert.equal((await db('customers').where({ id: customer.id }).first()).name, 'New name');
});

test('rate history is append-only', async (t) => {
  const { db, base, gold, purity22 } = await setupDatabase(t);
  const row = { ...base(), metal_type_id: gold.id, purity_id: purity22.id, effective_date: '2026-11-26', rate_per_gram_paise: 600000 };

  await db('metal_rates').insert(row);
  await assert.rejects(db('metal_rates').where({ id: row.id }).update({ rate_per_gram_paise: 1, version: 2 }), /cannot be changed/);
  await assert.rejects(db('metal_rates').where({ id: row.id }).del(), /cannot be deleted/);
});

test('stock rules: net weight, non-negative pools, one target per movement, reversals only once', async (t) => {
  const { db, base, gold, purity22, addItem } = await setupDatabase(t);

  const item = await addItem({ gross_weight_mg: 5500, stone_weight_mg: 400, other_deduction_mg: 100, net_weight_mg: 5000 });
  await assert.rejects(addItem({ gross_weight_mg: 5000, stone_weight_mg: 0, other_deduction_mg: 0, net_weight_mg: 4999 }), /CHECK constraint failed/);
  await assert.rejects(addItem({ item_code: item.item_code, category_id: item.category_id }), /UNIQUE constraint failed/);
  await assert.rejects(addItem({ status: 'lost' }), /CHECK constraint failed/);

  const pool = { ...base(), pool_type: 'bulk', name: 'Bulk 22K', metal_type_id: gold.id, purity_id: purity22.id, current_weight_mg: 1000, total_cost_paise: 100 };
  await db('stock_pools').insert(pool);
  await assert.rejects(db('stock_pools').where({ id: pool.id }).update({ current_weight_mg: -1, version: 2 }), /CHECK constraint failed/);

  const movement = (overrides) => ({ ...base(), movement_type: 'add', weight_change_mg: 5000, ...overrides });
  const added = movement({ item_id: item.id });
  await db('stock_movements').insert(added);
  await assert.rejects(db('stock_movements').insert(movement({})), /CHECK constraint failed/);
  await assert.rejects(db('stock_movements').insert(movement({ item_id: item.id, stock_pool_id: pool.id })), /CHECK constraint failed/);
  await assert.rejects(db('stock_movements').insert(movement({ item_id: item.id, weight_change_mg: 1.5 })), /CHECK constraint failed/);

  await assert.rejects(db('stock_movements').insert(movement({ item_id: item.id, movement_type: 'reversal' })), /CHECK constraint failed/);
  await assert.rejects(db('stock_movements').insert(movement({ item_id: item.id, reverses_movement_id: added.id })), /CHECK constraint failed/);
  await db('stock_movements').insert(movement({ item_id: item.id, movement_type: 'reversal', weight_change_mg: -5000, reverses_movement_id: added.id }));
  await assert.rejects(db('stock_movements').insert(movement({ item_id: item.id, movement_type: 'reversal', weight_change_mg: -5000, reverses_movement_id: added.id })), /UNIQUE constraint failed/);

  await assert.rejects(db('stock_movements').where({ id: added.id }).del(), /cannot be deleted/);
  await assert.rejects(db('stock_movements').where({ id: added.id }).update({ weight_change_mg: 1, version: 2 }), /cannot be changed/);
});

test('payments belong to exactly one party, are never edited, and duplicates are blocked', async (t) => {
  const { db, base, addCustomer, addOrder, addPayment } = await setupDatabase(t);
  const customer = await addCustomer();
  const order = await addOrder(customer.id);
  const supplier = { ...base(), name: 'Example supplier' };
  await db('suppliers').insert(supplier);

  const payment = await addPayment({ customer_id: customer.id });
  await addPayment({ supplier_id: supplier.id, direction: 'out' });
  await assert.rejects(addPayment({}), /CHECK constraint failed/);
  await assert.rejects(addPayment({ customer_id: customer.id, supplier_id: supplier.id }), /CHECK constraint failed/);
  await assert.rejects(addPayment({ customer_id: customer.id, purpose: 'advance' }), /CHECK constraint failed/);
  await addPayment({ customer_id: customer.id, purpose: 'advance', order_id: order.id });
  await assert.rejects(addPayment({ customer_id: customer.id, amount_paise: 0 }), /CHECK constraint failed/);
  await assert.rejects(addPayment({ customer_id: customer.id, method: 'cheque' }), /CHECK constraint failed/);

  await addPayment({ customer_id: customer.id, idempotency_key: 'pay-1' });
  await assert.rejects(addPayment({ customer_id: customer.id, idempotency_key: 'pay-1' }), /UNIQUE constraint failed/);

  await assert.rejects(db('payments').where({ id: payment.id }).update({ amount_paise: 1, version: 2 }), /cannot be changed/);
  await assert.rejects(db('payments').where({ id: payment.id }).del(), /cannot be deleted/);

  // A refund is a new row that points at the payment it reverses, and only once.
  await addPayment({ customer_id: customer.id, direction: 'out', purpose: 'refund', reverses_payment_id: payment.id });
  await assert.rejects(addPayment({ customer_id: customer.id, direction: 'out', purpose: 'refund', reverses_payment_id: payment.id }), /UNIQUE constraint failed/);
});

test('an invoice needs a customer and a correct total, and an issued invoice cannot be changed', async (t) => {
  const { db, user, addCustomer, addInvoice } = await setupDatabase(t);
  const customer = await addCustomer();

  await assert.rejects(addInvoice(null), /NOT NULL constraint failed/);
  await assert.rejects(addInvoice(customer.id, { total_paise: 3310001 }), /CHECK constraint failed/);
  await assert.rejects(addInvoice(customer.id, { exchange_credit_paise: 3000000, advance_applied_paise: 400000 }), /CHECK constraint failed/);

  const invoice = await addInvoice(customer.id);
  await assert.rejects(db('invoices').where({ id: invoice.id }).update({ discount_paise: 0, total_paise: 3410000, version: 2 }), /issued invoice cannot be changed/);
  await assert.rejects(db('invoices').where({ id: invoice.id }).update({ invoice_number: 'INV-999999', version: 2 }), /issued invoice cannot be changed/);
  await assert.rejects(db('invoices').where({ id: invoice.id }).del(), /cannot be deleted/);

  const cancel = { status: 'cancelled', cancelled_at: '2026-11-26T10:00:00.000Z', cancelled_by: user.id, cancel_reason: 'Wrong item billed', version: 2 };
  await assert.rejects(db('invoices').where({ id: invoice.id }).update({ ...cancel, cancel_reason: null }), /CHECK constraint failed/);
  await db('invoices').where({ id: invoice.id }).update(cancel);
  await assert.rejects(db('invoices').where({ id: invoice.id }).update({ status: 'issued', cancelled_at: null, cancelled_by: null, cancel_reason: null, version: 3 }), /cannot be reopened/);
});

test('invoice lines are permanent snapshots', async (t) => {
  const { db, base, addCustomer, addInvoice } = await setupDatabase(t);
  const invoice = await addInvoice((await addCustomer()).id);
  const line = {
    ...base(), invoice_id: invoice.id, line_no: 1, item_code: 'GR001', description: 'Gold ring', metal_name: 'Gold', purity_name: '22K',
    gross_weight_mg: 5000, stone_weight_mg: 0, net_weight_mg: 5000, rate_per_gram_paise: 600000, rate_date: '2026-11-25',
    metal_value_paise: 3000000, making_method: 'percentage', making_rate_value: 1000, making_charge_paise: 300000, line_total_paise: 3300000,
  };

  await db('invoice_items').insert(line);
  await assert.rejects(db('invoice_items').insert({ ...line, id: base().id, line_no: 2, line_total_paise: 1 }), /CHECK constraint failed/);
  await assert.rejects(db('invoice_items').where({ id: line.id }).update({ rate_per_gram_paise: 1, version: 2 }), /cannot be changed/);
  await assert.rejects(db('invoice_items').where({ id: line.id }).del(), /cannot be deleted/);
});

test('the balance of an invoice is worked out from its payments, credits and refunds', async (t) => {
  const { db, addCustomer, addInvoice, addPayment } = await setupDatabase(t);
  const customer = await addCustomer();
  // Rs. 33,100.00 total, Rs. 3,000.00 order advance and Rs. 5,000.00 old gold credit applied.
  const invoice = await addInvoice(customer.id, { exchange_credit_paise: 500000, advance_applied_paise: 300000 });

  let balance = await db('invoice_balances').where({ invoice_id: invoice.id }).first();
  assert.equal(balance.received_paise, 0);
  assert.equal(balance.balance_paise, 2510000);

  // Rs. 10,000.00 paid now: Rs. 15,100.00 is still due.
  await addPayment({ customer_id: customer.id, invoice_id: invoice.id, amount_paise: 1000000 });
  balance = await db('invoice_balances').where({ invoice_id: invoice.id }).first();
  assert.equal(balance.received_paise, 1000000);
  assert.equal(balance.balance_paise, 1510000);

  // A Rs. 2,000.00 refund puts that amount back on the balance.
  await addPayment({ customer_id: customer.id, invoice_id: invoice.id, direction: 'out', purpose: 'refund', amount_paise: 200000 });
  balance = await db('invoice_balances').where({ invoice_id: invoice.id }).first();
  assert.equal(balance.received_paise, 800000);
  assert.equal(balance.balance_paise, 1710000);
});

test('an order cannot start delivered, be delivered without an invoice, or change after it is finished', async (t) => {
  const { db, user, addCustomer, addOrder, addInvoice } = await setupDatabase(t);
  const customer = await addCustomer();

  await assert.rejects(addOrder(customer.id, { status: 'delivered' }), /cannot start as delivered/);
  await assert.rejects(addOrder(customer.id, { status: 'unknown' }), /CHECK constraint failed/);

  const order = await addOrder(customer.id, { status: 'ready' });
  await assert.rejects(db('orders').where({ id: order.id }).update({ status: 'delivered', delivered_on: '2026-12-01', version: 2 }), /only after an invoice/);

  const invoice = await addInvoice(customer.id, { order_id: order.id });
  await db('orders').where({ id: order.id }).update({ status: 'delivered', delivered_on: '2026-12-01', version: 2 });
  await assert.rejects(db('orders').where({ id: order.id }).update({ status: 'ready', version: 3 }), /cannot change status/);

  // A cancelled invoice does not count: the order needs a valid one.
  const second = await addOrder(customer.id, { status: 'ready' });
  const cancelled = await addInvoice(customer.id, { order_id: second.id });
  await db('invoices').where({ id: cancelled.id }).update({ status: 'cancelled', cancelled_at: '2026-11-26T10:00:00.000Z', cancelled_by: user.id, cancel_reason: 'Mistake', version: 2 });
  await assert.rejects(db('orders').where({ id: second.id }).update({ status: 'delivered', version: 2 }), /only after an invoice/);

  const third = await addOrder(customer.id, { status: 'new' });
  await db('orders').where({ id: third.id }).update({ status: 'cancelled', cancel_reason: 'Customer changed mind', version: 2 });
  await assert.rejects(db('orders').where({ id: third.id }).update({ status: 'in_progress', version: 3 }), /cannot change status/);
});

test('an order item with a fixed price needs an amount; an estimated price may be blank', async (t) => {
  const { db, base, gold, purity22, addCustomer, addOrder } = await setupDatabase(t);
  const order = await addOrder((await addCustomer()).id);
  const line = (overrides) => ({
    ...base(), order_id: order.id, line_no: 1, description: 'Gold ring', metal_type_id: gold.id, purity_id: purity22.id,
    expected_weight_mg: 5000, price_type: 'estimated', ...overrides,
  });

  await db('order_items').insert(line({}));
  await assert.rejects(db('order_items').insert(line({ line_no: 2, price_type: 'fixed' })), /CHECK constraint failed/);
  await db('order_items').insert(line({ line_no: 2, price_type: 'fixed', amount_paise: 3300000 }));
  await assert.rejects(db('order_items').insert(line({ line_no: 1 })), /UNIQUE constraint failed/);
});

test('old gold exchange values must add up', async (t) => {
  const { db, base, gold, purity22, addCustomer } = await setupDatabase(t);
  const customer = await addCustomer();
  const exchange = (overrides) => ({
    ...base(), customer_id: customer.id, exchange_kind: 'exchange', exchange_date: '2026-11-26', metal_type_id: gold.id, purity_id: purity22.id,
    gross_weight_mg: 10000, stone_weight_mg: 500, net_weight_mg: 9500, rate_per_gram_paise: 550000,
    valuation_paise: 5225000, deduction_paise: 225000, final_value_paise: 5000000, ...overrides,
  });

  await db('old_gold_exchanges').insert(exchange({}));
  await assert.rejects(db('old_gold_exchanges').insert(exchange({ net_weight_mg: 9000 })), /CHECK constraint failed/);
  await assert.rejects(db('old_gold_exchanges').insert(exchange({ final_value_paise: 5000001 })), /CHECK constraint failed/);
  await assert.rejects(db('old_gold_exchanges').insert(exchange({ exchange_kind: 'gift' })), /CHECK constraint failed/);
});
