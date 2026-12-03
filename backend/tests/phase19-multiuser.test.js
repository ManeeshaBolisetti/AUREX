const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { startApp } = require('./helpers/app');
const { addRate } = require('../src/services/rates');

// Two staff members, each signed in on their own approved computer, working at the same moment.
async function setup(t) {
  const app = await startApp(t);
  const priya = await app.addUser({ username: 'priya', displayName: 'Priya Sharma' });
  const rohan = await app.addUser({ username: 'rohan', displayName: 'Rohan Das' });
  const pcOne = await app.addDevice('Counter 1');
  const pcTwo = await app.addDevice('Counter 2');
  const sessions = {
    priya: { token: await app.signIn('priya', priya.password), deviceKey: pcOne.key },
    rohan: { token: await app.signIn('rohan', rohan.password), deviceKey: pcTwo.key },
  };
  const customer = await app.addCustomer({ name: 'Asha Verma' });
  const actor = await app.db('users').where({ id: priya.id }).first();
  await addRate(app.db, actor, { metalCode: 'gold', purity: '22K', ratePerGramPaise: 725050, effectiveDate: '2026-11-27' });
  await addRate(app.db, actor, { metalCode: 'silver', purity: '925', ratePerGramPaise: 9000, effectiveDate: '2026-11-27' });

  const as = (who) => (method, url, body) => app.api(method, url, { ...sessions[who], body });
  const priyaCall = as('priya');
  const rohanCall = as('rohan');
  const category = (await priyaCall('GET', '/api/categories')).body.categories[0];
  const newItem = async () => (await priyaCall('POST', '/api/items', {
    idempotencyKey: randomUUID(), name: 'Plain ring', categoryId: category.id, metalCode: 'gold', purity: '22K', grossWeightMg: 5000, purchaseCostPaise: 3000000,
  })).body.item;
  const newPool = async (weightMg, costPaise) => {
    const pool = (await priyaCall('POST', '/api/stock/pools', { name: 'Silver bulk', metalCode: 'silver', purity: '925' })).body.pool;
    await priyaCall('POST', `/api/stock/pools/${pool.id}/movements`, { idempotencyKey: randomUUID(), expectedVersion: 1, type: 'add', weightMg, costPaise, reason: 'Bought' });
    return pool;
  };
  const sell = (call, lines, extra) => call('POST', '/api/invoices', { idempotencyKey: randomUUID(), customerId: customer.id, lines, ...extra });
  const ring = (item) => ({ kind: 'item', itemId: item.id, making: { method: 'percentage', value: 1200 } });
  return { app, priya, rohan, priyaCall, rohanCall, customer, newItem, newPool, sell, ring };
}

const count = (db, table, where = {}) => db(table).where(where).count({ n: '*' }).first().then((row) => row.n);

test('two cashiers selling the same ring at the same moment: one sale, one clear refusal', async (t) => {
  const { app, priyaCall, rohanCall, newItem, sell, ring } = await setup(t);
  const item = await newItem();

  const answers = await Promise.all([sell(priyaCall, [ring(item)]), sell(rohanCall, [ring(item)])]);
  assert.deepEqual(answers.map((answer) => answer.status).sort(), [201, 409]);
  assert.equal(await count(app.db, 'invoices'), 1);
  assert.equal(await count(app.db, 'stock_movements', { item_id: item.id, movement_type: 'sell' }), 1, 'the ring left stock once');
  assert.equal((await app.db('items').where({ id: item.id }).first()).status, 'sold');

  // The failed sale used no invoice number: the next sale is number 2.
  const next = await sell(priyaCall, [ring(await newItem())]);
  assert.match(next.body.invoice.number, /0002$/);
});

test('five people taking metal from one pool: never more than the pool holds', async (t) => {
  const { app, priyaCall, rohanCall, newPool, sell } = await setup(t);
  const pool = await newPool(10000, 60000);
  const takeThree = (call) => sell(call, [{ kind: 'pool', poolId: pool.id, weightMg: 3000, making: { method: 'fixed', value: 0 } }]);

  const answers = await Promise.all([takeThree(priyaCall), takeThree(rohanCall), takeThree(priyaCall), takeThree(rohanCall), takeThree(priyaCall)]);
  assert.equal(answers.filter((answer) => answer.status === 201).length, 3);
  assert.ok(answers.filter((answer) => answer.status !== 201).every((answer) => answer.status === 409), 'the others are told the stock is not enough');

  const saved = await app.db('stock_pools').where({ id: pool.id }).first();
  assert.equal(saved.current_weight_mg, 1000);
  assert.ok(saved.total_cost_paise >= 0);
  const moved = await app.db('stock_movements').where({ stock_pool_id: pool.id }).sum({ weight: 'weight_change_mg', cost: 'cost_change_paise' }).first();
  assert.equal(moved.weight, saved.current_weight_mg, 'the pool balance equals the sum of its movements');
  assert.equal(moved.cost, saved.total_cost_paise);
});

test('twelve invoices from two people at once get twelve different, gap-free numbers', async (t) => {
  const { app, priyaCall, rohanCall, newItem, sell, ring } = await setup(t);
  const items = [];
  for (let n = 0; n < 12; n += 1) items.push(await newItem());

  const answers = await Promise.all(items.map((item, n) => sell(n % 2 === 0 ? priyaCall : rohanCall, [ring(item)])));
  assert.ok(answers.every((answer) => answer.status === 201), 'every sale worked');
  const numbers = answers.map((answer) => Number(answer.body.invoice.number.split('/').pop())).sort((a, b) => a - b);
  assert.deepEqual(numbers, Array.from({ length: 12 }, (_, n) => n + 1));

  // Each audit row names the person who really did it.
  const issued = await app.db('audit_logs').where({ action: 'invoice_issued' });
  assert.equal(issued.length, 12);
  for (const answer of answers) {
    const row = issued.find((entry) => entry.record_id === answer.body.invoice.id);
    assert.ok(row, 'the invoice has an audit row');
  }
  assert.equal(issued.filter((row) => row.user_name === 'Priya Sharma').length, 6);
  assert.equal(issued.filter((row) => row.user_name === 'Rohan Das').length, 6);
});

test('payments sent at the same moment can never add up to more than the balance', async (t) => {
  const { app, priyaCall, rohanCall, newItem, sell, ring } = await setup(t);
  const invoice = (await sell(priyaCall, [ring(await newItem())])).body.invoice;
  assert.equal(invoice.totalPaise, 4060280);
  const pay = (call, amountPaise) => call('POST', '/api/payments', { idempotencyKey: randomUUID(), kind: 'invoice_payment', invoiceId: invoice.id, amountPaise, method: 'cash' });

  const answers = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => pay(n % 2 ? priyaCall : rohanCall, 1500000)));
  assert.equal(answers.filter((answer) => answer.status === 201).length, 2, 'only 2 x Rs. 15,000 fit inside Rs. 40,602.80');
  assert.ok(answers.filter((answer) => answer.status !== 201).every((answer) => answer.status === 400 && answer.body.code === 'MORE_THAN_BALANCE'));
  const balance = await app.db('invoice_balances').where({ invoice_id: invoice.id }).first();
  assert.equal(balance.balance_paise, 4060280 - 3000000);
  assert.ok(balance.balance_paise >= 0);
});

test('refunds sent at the same moment can never give back more than was received', async (t) => {
  const { app, priyaCall, rohanCall, newItem, sell, ring } = await setup(t);
  const invoice = (await sell(priyaCall, [ring(await newItem())], { receivedPaise: 1000000, paymentMethod: 'cash' })).body.invoice;
  const refund = (call) => call('POST', '/api/payments', { idempotencyKey: randomUUID(), kind: 'refund', invoiceId: invoice.id, amountPaise: 400000, method: 'cash' });

  const answers = await Promise.all([refund(priyaCall), refund(rohanCall), refund(priyaCall), refund(rohanCall)]);
  assert.equal(answers.filter((answer) => answer.status === 201).length, 2, 'Rs. 10,000 received allows two refunds of Rs. 4,000');
  const net = await app.db('payments').where({ invoice_id: invoice.id }).sum({ n: app.db.raw("case when direction = 'in' then amount_paise else -amount_paise end") }).first();
  assert.equal(net.n, 200000);
});

test('the same request sent six times at once is saved once, and another person cannot reuse its code', async (t) => {
  const { app, priyaCall, rohanCall, newItem, sell, ring } = await setup(t);
  const item = await newItem();
  const key = randomUUID();
  const lines = [ring(item)];

  const answers = await Promise.all([0, 1, 2, 3, 4, 5].map(() => sell(priyaCall, lines, { idempotencyKey: key, receivedPaise: 500000, paymentMethod: 'upi' })));
  assert.ok(answers.every((answer) => answer.status === 200 || answer.status === 201), 'every copy gets a good answer');
  assert.equal(answers.filter((answer) => answer.status === 201).length, 1, 'only one copy created the invoice');
  assert.equal(new Set(answers.map((answer) => answer.body.invoice.id)).size, 1, 'they all point at the same invoice');
  assert.equal(await count(app.db, 'invoices'), 1);
  assert.equal(await count(app.db, 'payments'), 1, 'the money was recorded once');
  assert.equal(await count(app.db, 'stock_movements', { item_id: item.id, movement_type: 'sell' }), 1);

  // Someone else cannot use that code to read or repeat the first person's invoice.
  const stolen = await sell(rohanCall, lines, { idempotencyKey: key });
  assert.equal(stolen.status, 409);
  assert.equal(await count(app.db, 'invoices'), 1);
});

test('two people cancelling the same invoice: it is cancelled once and the stock returns once', async (t) => {
  const { app, priyaCall, rohanCall, newItem, sell, ring } = await setup(t);
  const item = await newItem();
  const invoice = (await sell(priyaCall, [ring(item)])).body.invoice;

  const answers = await Promise.all([
    priyaCall('POST', `/api/invoices/${invoice.id}/cancel`, { reason: 'Customer changed mind' }),
    rohanCall('POST', `/api/invoices/${invoice.id}/cancel`, { reason: 'Wrong item' }),
  ]);
  assert.deepEqual(answers.map((answer) => answer.status).sort(), [200, 409]);
  assert.equal((await app.db('items').where({ id: item.id }).first()).status, 'available');
  assert.equal(await count(app.db, 'stock_movements', { item_id: item.id, movement_type: 'reversal' }), 1, 'the ring came back once');
  assert.equal(await count(app.db, 'audit_logs', { action: 'invoice_cancelled' }), 1);
});

test('two people moving the same order at the same moment: one change wins, the other is told', async (t) => {
  const { app, priyaCall, rohanCall, customer } = await setup(t);
  const booked = await priyaCall('POST', '/api/orders', {
    idempotencyKey: randomUUID(), customerId: customer.id, items: [{ description: 'Necklace', metalCode: 'gold', purity: '22K', expectedWeightMg: 5000, making: { method: 'fixed', value: 50000 }, priceType: 'fixed', amountPaise: 3700000 }],
  });
  const order = booked.body.order;

  const answers = await Promise.all([
    priyaCall('POST', `/api/orders/${order.id}/status`, { expectedVersion: order.version, status: 'in_progress' }),
    rohanCall('POST', `/api/orders/${order.id}/status`, { expectedVersion: order.version, status: 'cancelled', reason: 'Changed mind' }),
  ]);
  assert.deepEqual(answers.map((answer) => answer.status).sort(), [200, 409]);
  const history = await app.db('order_status_history').where({ order_id: order.id }).orderByRaw('rowid');
  assert.equal(history.length, 2, 'the first stage plus exactly one change');
  assert.equal((await app.db('orders').where({ id: order.id }).first()).version, order.version + 1);
});

test('one person signing out, or being switched off, does not disturb the other', async (t) => {
  const { app, priyaCall, rohanCall, rohan } = await setup(t);

  assert.equal((await rohanCall('POST', '/api/auth/logout', {})).status, 200);
  assert.equal((await rohanCall('GET', '/api/auth/me')).status, 401);
  assert.equal((await priyaCall('GET', '/api/auth/me')).status, 200, 'the other person stays signed in');

  const second = { token: await app.signIn('rohan', rohan.password) };
  assert.ok(second.token);
  assert.equal((await priyaCall('POST', `/api/users/${rohan.id}/deactivate`, {})).status, 200);
  assert.equal((await app.api('GET', '/api/auth/me', { token: second.token })).status, 401, 'a switched-off person is out at once');
  assert.equal((await priyaCall('GET', '/api/auth/me')).status, 200);
});
