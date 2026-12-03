const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { startApp } = require('./helpers/app');
const { addRate } = require('../src/services/rates');

async function setup(t) {
  const app = await startApp(t);
  const user = await app.addUser({ username: 'priya', displayName: 'Priya Sharma' });
  const token = await app.signIn('priya', user.password);
  const device = await app.addDevice();
  const customer = await app.addCustomer({ name: 'Asha Verma', mobile: '9876543210' });
  const actor = await app.db('users').where({ id: user.id }).first();
  await addRate(app.db, actor, { metalCode: 'gold', purity: '22K', ratePerGramPaise: 725050, effectiveDate: '2026-11-27' });
  await addRate(app.db, actor, { metalCode: 'silver', purity: '925', ratePerGramPaise: 9000, effectiveDate: '2026-11-26' });
  const call = (method, url, body, { computer = true, withToken = true } = {}) => app.api(method, url, { token: withToken ? token : undefined, deviceKey: computer ? device.key : undefined, body });
  const category = (await call('GET', '/api/categories')).body.categories[0];
  const newRing = async () => (await call('POST', '/api/items', { idempotencyKey: randomUUID(), name: 'Plain ring', categoryId: category.id, metalCode: 'gold', purity: '22K', grossWeightMg: 5000, purchaseCostPaise: 3000000 })).body.item;
  return { app, call, customer, newRing };
}

test('an empty shop shows zeros, today\'s rates and no backup', async (t) => {
  const { call } = await setup(t);
  const { status, body } = await call('GET', '/api/dashboard');
  assert.equal(status, 200);
  assert.equal(body.today, '2026-11-27');
  assert.deepEqual(body.rates.map((rate) => [rate.metalCode, rate.purity, rate.ratePerGramPaise, rate.effectiveDate, rate.isToday]), [
    ['GOLD', '22K', 725050, '2026-11-27', true],
    ['SILVER', '925', 9000, '2026-11-26', false],
  ]);
  assert.deepEqual(body.stock, []);
  assert.deepEqual(body.sales, { today: { count: 0, totalPaise: 0 }, month: { count: 0, totalPaise: 0 }, receivedTodayPaise: 0 });
  assert.deepEqual(body.outstanding, { totalPaise: 0, customerCount: 0, invoiceCount: 0 });
  assert.deepEqual(body.orders, { pending: 0, ready: 0, overdue: 0, dueSoon: 0 });
  assert.deepEqual(body.oldGold, []);
  assert.equal(body.lastBackup, null);
});

test('every figure comes from the saved records', async (t) => {
  const { app, call, customer, newRing } = await setup(t);

  // Stock: two rings (one is sold below) and a 20 g silver pool (10 g is sold below).
  const sold = await newRing();
  await newRing();
  const pool = (await call('POST', '/api/stock/pools', { name: 'Silver bulk', metalCode: 'silver', purity: '925' })).body.pool;
  await call('POST', `/api/stock/pools/${pool.id}/movements`, { idempotencyKey: randomUUID(), expectedVersion: 1, type: 'add', weightMg: 20000, costPaise: 120000, reason: 'Bought' });

  // Today's invoice: ring 36,252.50 + 12% making + 10 g silver (900.00 + 50.00), Rs. 10,000 received, then Rs. 2,000 refunded.
  const invoice = (await call('POST', '/api/invoices', {
    idempotencyKey: randomUUID(), customerId: customer.id, receivedPaise: 1000000, paymentMethod: 'cash',
    lines: [{ kind: 'item', itemId: sold.id, making: { method: 'percentage', value: 1200 } }, { kind: 'pool', poolId: pool.id, weightMg: 10000, making: { method: 'per_gram', value: 500 } }],
  })).body.invoice;
  assert.equal(invoice.totalPaise, 4155280);
  assert.equal((await call('POST', '/api/payments', { idempotencyKey: randomUUID(), kind: 'refund', invoiceId: invoice.id, amountPaise: 200000, method: 'cash' })).status, 201);
  // An older invoice from this month that nobody has paid.
  await app.addInvoice(customer.id, { invoice_date: '2026-11-05' });
  // And one from last month: not in "this month" but still owed.
  await app.addInvoice(customer.id, { invoice_date: '2026-10-30', items_total_paise: 1000000, discount_paise: 0, total_paise: 1000000 });

  // Orders: overdue, due within a week, and due later (but ready).
  await app.addOrder(customer.id, { status: 'new', expected_delivery_date: '2026-11-20' });
  await app.addOrder(customer.id, { status: 'in_progress', expected_delivery_date: '2026-12-04' });
  await app.addOrder(customer.id, { status: 'ready', expected_delivery_date: '2026-12-05' });
  await app.addOrder(customer.id, { status: 'new' });

  // Old gold held: 10.000 g of 22K.
  const old = await call('POST', '/api/old-gold', { idempotencyKey: randomUUID(), customerId: customer.id, kind: 'exchange', metalCode: 'gold', purity: '22K', grossWeightMg: 10500, stoneWeightMg: 500 });
  assert.equal(old.status, 201);

  const { body } = await call('GET', '/api/dashboard');
  assert.deepEqual(body.stock, [
    { metalCode: 'GOLD', metal: 'Gold', purity: '22K', pieces: 1, weightMg: 5000 },
    { metalCode: 'SILVER', metal: 'Silver', purity: '925', pieces: 0, weightMg: 10000 },
  ]);
  assert.deepEqual(body.sales, { today: { count: 1, totalPaise: 4155280 }, month: { count: 2, totalPaise: 4155280 + 3310000 }, receivedTodayPaise: 800000 });
  const owedToday = 4155280 - 1000000 + 200000;
  assert.deepEqual(body.outstanding, { totalPaise: owedToday + 3310000 + 1000000, customerCount: 1, invoiceCount: 3 });
  assert.deepEqual(body.orders, { pending: 4, ready: 1, overdue: 1, dueSoon: 1 });
  assert.deepEqual(body.oldGold, [{ metalCode: 'GOLD', metal: 'Gold', purity: '22K', weightMg: 10000 }]);
});

test('a cancelled invoice is not in the sales and does not leave money owing', async (t) => {
  const { call, customer, newRing } = await setup(t);
  const ring = await newRing();
  const invoice = (await call('POST', '/api/invoices', { idempotencyKey: randomUUID(), customerId: customer.id, lines: [{ kind: 'item', itemId: ring.id, making: { method: 'fixed', value: 0 } }] })).body.invoice;
  assert.equal((await call('GET', '/api/dashboard')).body.sales.today.count, 1);
  assert.equal((await call('POST', `/api/invoices/${invoice.id}/cancel`, { reason: 'Wrong customer' })).status, 200);

  const { body } = await call('GET', '/api/dashboard');
  assert.deepEqual([body.sales.today, body.outstanding.totalPaise], [{ count: 0, totalPaise: 0 }, 0]);
  assert.deepEqual(body.stock.map((row) => [row.purity, row.pieces]), [['22K', 1]], 'the ring is back in stock');
});

test('the latest backup is shown, and anyone signed in can read the dashboard but nobody else', async (t) => {
  const { app, call } = await setup(t);
  await app.db('backups_history').insert({
    ...app.base(), backup_type: 'automatic', file_name: 'shopmanager-20261127-020000.sqlite', file_path: 'backups/x.sqlite', size_bytes: 1000,
    status: 'completed', verification_status: 'ok', external_copy_status: 'drive_missing', completed_at: '2026-11-27T02:00:05.000Z',
  });
  const { body } = await call('GET', '/api/dashboard', undefined, { computer: false });
  assert.deepEqual(body.lastBackup, { type: 'automatic', status: 'completed', at: '2026-11-27T02:00:05.000Z', verification: 'ok', externalCopy: 'drive_missing' });
  assert.equal((await call('GET', '/api/dashboard', undefined, { withToken: false })).status, 401);
  assert.equal(JSON.stringify(body).includes('backups/x.sqlite'), false, 'no file paths are sent');
});
