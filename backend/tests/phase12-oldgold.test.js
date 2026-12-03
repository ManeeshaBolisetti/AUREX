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
  await addRate(app.db, actor, { metalCode: 'gold', purity: '18K', ratePerGramPaise: 600000, effectiveDate: '2026-11-27' });
  const call = (method, url, body, { computer = true, withToken = true } = {}) => app.api(method, url, { token: withToken ? token : undefined, deviceKey: computer ? device.key : undefined, body });
  const category = (await call('GET', '/api/categories')).body.categories[0];

  const receive = (overrides) => call('POST', '/api/old-gold', {
    idempotencyKey: randomUUID(), customerId: customer.id, kind: 'exchange', metalCode: 'gold', purity: '22K', grossWeightMg: 10000, stoneWeightMg: 0, ...overrides,
  });
  const newRing = async () => (await call('POST', '/api/items', { idempotencyKey: randomUUID(), name: 'Ring', categoryId: category.id, metalCode: 'gold', purity: '22K', grossWeightMg: 5000, purchaseCostPaise: 3000000 })).body.item;
  // A ring of 5.000 g at Rs. 7,250.50 with no making charge: Rs. 36,252.50.
  const sell = async (extra, forCustomer = customer) => {
    const ring = await newRing();
    return call('POST', '/api/invoices', { idempotencyKey: randomUUID(), customerId: forCustomer.id, lines: [{ kind: 'item', itemId: ring.id, making: { method: 'fixed', value: 0 } }], ...extra });
  };
  return { app, user, customer, call, receive, sell };
}

test('old gold is recorded with its value, a ledger row and an audit row, and counts as old gold held', async (t) => {
  const { app, user, receive, call } = await setup(t);
  const answer = await receive({ stoneWeightMg: 0, deduction: { kind: 'percent', value: 500 }, notes: 'Broken chain' });
  assert.equal(answer.status, 201);
  const { exchange, ledger } = answer.body;
  assert.deepEqual(
    [exchange.kind, exchange.status, exchange.metal, exchange.purity, exchange.testedPurity, exchange.grossWeightMg, exchange.netWeightMg, exchange.ratePerGramPaise, exchange.valuationPaise, exchange.deductionPaise, exchange.finalValuePaise, exchange.customerName, exchange.createdBy],
    ['exchange', 'received', 'Gold', '22K', null, 10000, 10000, 725050, 7250500, 362525, 6887975, 'Asha Verma', 'Priya Sharma'],
    '10 g at Rs. 7,250.50 = Rs. 72,505.00 less 5% (Rs. 3,625.25) = Rs. 68,879.75',
  );
  assert.deepEqual(ledger.map((entry) => [entry.type, entry.weightChangeMg]), [['received', 10000]]);
  const audit = await app.db('audit_logs').where({ action: 'old_gold_received', record_id: exchange.id }).first();
  assert.equal(audit.user_id, user.id);
  assert.equal(JSON.parse(audit.new_values).finalValuePaise, 6887975);

  assert.deepEqual((await call('GET', '/api/old-gold/holdings')).body.holdings, [{ metalCode: 'GOLD', metal: 'Gold', purity: '22K', weightMg: 10000, records: 1 }]);
  assert.equal((await app.db('stock_movements').count({ n: '*' }).first()).n, 0, 'old gold is not new stock');
});

test('stone weight is taken off, an entered rate wins, a fixed deduction works, and bad records are refused', async (t) => {
  const { app, receive, call, customer } = await setup(t);
  const entered = (await receive({ grossWeightMg: 10500, stoneWeightMg: 500, ratePerGramPaise: 700000, deduction: { kind: 'amount', value: 100000 } })).body.exchange;
  assert.deepEqual([entered.netWeightMg, entered.ratePerGramPaise, entered.valuationPaise, entered.deductionPaise, entered.finalValuePaise], [10000, 700000, 7000000, 100000, 6900000]);

  for (const [change, status, code] of [
    [{ purity: '14K' }, 400, 'NO_RATE'],
    [{ deduction: { kind: 'amount', value: 99999999 } }, 400],
    [{ deduction: { kind: 'percent', value: 10001 } }, 400],
    [{ grossWeightMg: 1000, stoneWeightMg: 1000 }, 400],
    [{ grossWeightMg: 12.5 }, 400],
    [{ purity: '99K' }, 404],
    [{ customerId: randomUUID() }, 404],
    [{ kind: 'gift' }, 400],
    [{ kind: 'cash_purchase' }, 400],
    [{ ratePerGramPaise: 0 }, 400],
    [{ notes: 'x'.repeat(301) }, 400],
  ]) {
    const answer = await receive(change);
    assert.equal(answer.status, status, JSON.stringify(change));
    if (code) assert.equal(answer.body.code, code);
  }
  assert.equal((await call('POST', '/api/old-gold', { idempotencyKey: randomUUID(), customerId: customer.id, kind: 'exchange', metalCode: 'gold', purity: '22K', grossWeightMg: 1000 }, { computer: false })).status, 403);
  assert.equal((await call('POST', '/api/old-gold', {}, { withToken: false })).status, 401);
  assert.equal((await app.db('old_gold_exchanges').count({ n: '*' }).first()).n, 1, 'only the one good record');
});

test('sending the same old gold record again saves it once', async (t) => {
  const { app, call, customer } = await setup(t);
  const body = { idempotencyKey: randomUUID(), customerId: customer.id, kind: 'exchange', metalCode: 'gold', purity: '22K', grossWeightMg: 10000 };
  const original = await call('POST', '/api/old-gold', body);
  const retry = await call('POST', '/api/old-gold', body);
  assert.deepEqual([original.status, retry.status, retry.body.replayed], [201, 200, true]);
  assert.equal(retry.body.exchange.id, original.body.exchange.id);
  assert.equal((await app.db('old_gold_ledger').count({ n: '*' }).first()).n, 1);
  assert.equal((await call('POST', '/api/old-gold', { ...body, grossWeightMg: 5000 })).body.code, 'IDEMPOTENCY_KEY_REUSED');
});

test('gold bought for cash pays the customer, and cancelling it takes the payment back', async (t) => {
  const { app, receive, call, customer } = await setup(t);
  const bought = await receive({ kind: 'cash_purchase', paymentMethod: 'cash' });
  assert.equal(bought.status, 201);
  const { exchange } = bought.body;
  assert.equal(exchange.finalValuePaise, 7250500);
  const payments = (await call('GET', `/api/payments?customerId=${customer.id}`)).body.payments;
  assert.deepEqual(payments.map((p) => [p.direction, p.purpose, p.amountPaise, p.method]), [['out', 'payment', 7250500, 'cash']]);

  assert.equal((await call('POST', `/api/old-gold/${exchange.id}/test`, { expectedVersion: 1, testedPurity: '18K' })).body.code, 'CASH_PURCHASE_FINAL');
  assert.equal((await call('POST', `/api/old-gold/${exchange.id}/cancel`, { expectedVersion: 1, reason: '  ' })).status, 400);
  const cancelled = await call('POST', `/api/old-gold/${exchange.id}/cancel`, { expectedVersion: 1, reason: 'Customer changed mind' });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.exchange.status, 'cancelled');
  assert.deepEqual(cancelled.body.ledger.map((entry) => [entry.type, entry.weightChangeMg]), [['received', 10000], ['adjustment', -10000]]);
  const after = (await call('GET', `/api/payments?customerId=${customer.id}`)).body.payments;
  assert.deepEqual(after.map((p) => [p.direction, p.reversesPaymentId ? 'reversal' : 'original']), [['in', 'reversal'], ['out', 'original']]);
  assert.deepEqual((await call('GET', '/api/old-gold/holdings')).body.holdings, []);
  assert.equal((await call('POST', `/api/old-gold/${exchange.id}/cancel`, { expectedVersion: 2, reason: 'Again' })).body.code, 'OLD_GOLD_STATUS');
  assert.ok(await app.db('audit_logs').where({ action: 'old_gold_cancelled' }).first());
});

test('testing the gold changes its purity, rate and value, and is kept in the ledger', async (t) => {
  const { app, receive, call } = await setup(t);
  const { exchange } = (await receive({ deduction: { kind: 'amount', value: 362525 } })).body;

  const stale = await call('POST', `/api/old-gold/${exchange.id}/test`, { expectedVersion: 5, testedPurity: '18K' });
  assert.deepEqual([stale.status, stale.body.code], [409, 'OLD_GOLD_CHANGED']);
  const tested = await call('POST', `/api/old-gold/${exchange.id}/test`, { expectedVersion: 1, testedPurity: '18K', notes: 'Acid test' });
  assert.equal(tested.status, 200);
  assert.deepEqual(
    [tested.body.exchange.status, tested.body.exchange.purity, tested.body.exchange.testedPurity, tested.body.exchange.effectivePurity, tested.body.exchange.ratePerGramPaise, tested.body.exchange.valuationPaise, tested.body.exchange.deductionPaise, tested.body.exchange.finalValuePaise, tested.body.exchange.version],
    ['tested', '22K', '18K', '18K', 600000, 6000000, 362525, 5637475, 2],
    '10 g tested as 18K at Rs. 6,000.00 = Rs. 60,000.00 less the Rs. 3,625.25 deduction',
  );
  assert.deepEqual(tested.body.ledger.map((entry) => [entry.type, entry.weightChangeMg]), [['received', 10000], ['test_adjustment', 0]]);
  assert.match(tested.body.ledger[1].notes, /Tested as 18K \(stated 22K\)/);
  const audit = await app.db('audit_logs').where({ action: 'old_gold_tested', record_id: exchange.id }).first();
  assert.equal(JSON.parse(audit.previous_values).finalValuePaise, 6887975);
  assert.equal(JSON.parse(audit.new_values).finalValuePaise, 5637475);
  assert.deepEqual((await call('GET', '/api/old-gold/holdings')).body.holdings.map((h) => [h.purity, h.weightMg]), [['18K', 10000]], 'held as the tested purity');

  const again = await call('POST', `/api/old-gold/${exchange.id}/test`, { expectedVersion: 2, ratePerGramPaise: 610000, deduction: { kind: 'percent', value: 200 } });
  assert.deepEqual([again.body.exchange.valuationPaise, again.body.exchange.deductionPaise, again.body.exchange.finalValuePaise], [6100000, 122000, 5978000]);
  assert.equal((await call('POST', `/api/old-gold/${exchange.id}/test`, { expectedVersion: 3, testedPurity: '99K' })).status, 404);
  assert.equal((await call('POST', `/api/old-gold/${exchange.id}/test`, { expectedVersion: 3, testedPurity: '14K' })).body.code, 'NO_RATE');
});

test('processed gold leaves the old-gold ledger: into a matching stock pool with its cost, or to a refiner', async (t) => {
  const { app, receive, call } = await setup(t);
  const { exchange } = (await receive({ deduction: { kind: 'amount', value: 362525 } })).body;
  await call('POST', `/api/old-gold/${exchange.id}/test`, { expectedVersion: 1, testedPurity: '18K' });

  const wrongPool = (await call('POST', '/api/stock/pools', { name: 'Old gold 22K', metalCode: 'gold', purity: '22K', poolType: 'old_metal' })).body.pool;
  const mismatch = await call('POST', `/api/old-gold/${exchange.id}/process`, { expectedVersion: 2, destination: 'stock', poolId: wrongPool.id });
  assert.deepEqual([mismatch.status, mismatch.body.code], [400, 'POOL_MISMATCH']);
  assert.equal((await call('POST', `/api/old-gold/${exchange.id}/process`, { expectedVersion: 2, destination: 'stock' })).status, 400);
  assert.equal((await call('POST', `/api/old-gold/${exchange.id}/process`, { expectedVersion: 2, destination: 'refiner' })).status, 400, 'a refiner sale needs a note');

  const pool = (await call('POST', '/api/stock/pools', { name: 'Old gold 18K', metalCode: 'gold', purity: '18K', poolType: 'old_metal' })).body.pool;
  const processed = await call('POST', `/api/old-gold/${exchange.id}/process`, { expectedVersion: 2, destination: 'stock', poolId: pool.id, notes: 'Melted' });
  assert.equal(processed.status, 200);
  assert.equal(processed.body.exchange.status, 'processed');
  assert.deepEqual(processed.body.ledger.map((entry) => [entry.type, entry.weightChangeMg, entry.poolName]), [['received', 10000, null], ['test_adjustment', 0, null], ['processed_to_stock', -10000, 'Old gold 18K']]);
  const poolRow = await app.db('stock_pools').where({ id: pool.id }).first();
  assert.deepEqual([poolRow.current_weight_mg, poolRow.total_cost_paise], [10000, 5637475], 'the pool holds the gold at what it was worth');
  const movement = await app.db('stock_movements').where({ stock_pool_id: pool.id }).first();
  assert.deepEqual([movement.movement_type, movement.reference_type, movement.reference_id], ['add', 'old_gold', exchange.id]);
  assert.deepEqual((await call('GET', '/api/old-gold/holdings')).body.holdings, []);

  assert.equal((await call('POST', `/api/old-gold/${exchange.id}/process`, { expectedVersion: 3, destination: 'refiner', notes: 'x' })).body.code, 'OLD_GOLD_STATUS');
  assert.equal((await call('POST', `/api/old-gold/${exchange.id}/cancel`, { expectedVersion: 3, reason: 'x' })).body.code, 'OLD_GOLD_STATUS');

  const second = (await receive({ grossWeightMg: 4000 })).body.exchange;
  const sold = await call('POST', `/api/old-gold/${second.id}/process`, { expectedVersion: 1, destination: 'refiner', notes: 'Sold to Refiner Ltd for Rs. 28,000' });
  assert.deepEqual(sold.body.ledger.map((entry) => [entry.type, entry.weightChangeMg]), [['received', 4000], ['sold_to_refiner', -4000]]);
  assert.equal((await app.db('stock_movements').count({ n: '*' }).first()).n, 1, 'a refiner sale adds nothing to stock');
});

test('old gold credited on an invoice reduces what is due, and is released if the invoice is cancelled', async (t) => {
  const { app, receive, sell, call, customer } = await setup(t);
  const credit = (await receive({ grossWeightMg: 2000 })).body.exchange;
  assert.equal(credit.finalValuePaise, 1450100);
  const advance = (await receive({ kind: 'advance_credit', grossWeightMg: 1000 })).body.exchange;

  assert.deepEqual((await call('GET', `/api/old-gold?customerId=${customer.id}&available=true`)).body.exchanges.map((e) => e.id).sort(), [advance.id, credit.id].sort());

  const answer = await sell({ exchangeIds: [credit.id], receivedPaise: 1000000, paymentMethod: 'cash' });
  assert.equal(answer.status, 201);
  const { invoice, oldGold } = answer.body;
  assert.deepEqual([invoice.totalPaise, invoice.exchangeCreditPaise, invoice.receivedPaise, invoice.balancePaise], [3625250, 1450100, 1000000, 1175150], 'Rs. 36,252.50 - Rs. 14,501.00 old gold - Rs. 10,000.00 paid');
  assert.deepEqual(oldGold.map((entry) => [entry.id, entry.finalValuePaise]), [[credit.id, 1450100]]);

  const used = (await call('GET', `/api/old-gold/${credit.id}`)).body.exchange;
  assert.deepEqual([used.invoiceId, used.invoiceNumber], [invoice.id, 'INV/2026-27/0001']);
  assert.deepEqual((await call('GET', `/api/old-gold?customerId=${customer.id}&available=true`)).body.exchanges.map((e) => e.id), [advance.id]);
  assert.equal((await call('POST', `/api/old-gold/${credit.id}/test`, { expectedVersion: used.version, testedPurity: '18K' })).body.code, 'ALREADY_USED');
  assert.equal((await call('POST', `/api/old-gold/${credit.id}/cancel`, { expectedVersion: used.version, reason: 'x' })).body.code, 'ALREADY_USED');
  assert.equal((await sell({ exchangeIds: [credit.id] })).body.code, 'OLD_GOLD_USED');

  const account = (await call('GET', `/api/customers/${customer.id}`)).body;
  assert.deepEqual(account.oldGold.map((entry) => entry.finalValuePaise).sort(), [1450100, 725050].sort());
  const audit = await app.db('audit_logs').where({ action: 'invoice_issued', record_id: invoice.id }).first();
  assert.equal(JSON.parse(audit.new_values).exchangeCreditPaise, 1450100);

  await call('POST', `/api/payments`, { idempotencyKey: randomUUID(), kind: 'refund', invoiceId: invoice.id, amountPaise: 1000000, method: 'cash' });
  assert.equal((await call('POST', `/api/invoices/${invoice.id}/cancel`, { reason: 'Customer changed mind' })).status, 200);
  const released = (await call('GET', `/api/old-gold/${credit.id}`)).body.exchange;
  assert.equal(released.invoiceId, null);
  assert.equal((await call('GET', `/api/old-gold?customerId=${customer.id}&available=true`)).body.exchanges.length, 2, 'both credits can be used again');
});

test('invoice credit is checked: not more than the total, only this customer\'s gold, nothing paid in cash', async (t) => {
  const { app, receive, sell, call } = await setup(t);
  const other = await app.addCustomer({ name: 'Ravi Kumar', mobile: '9000000001' });
  const big = (await receive({ grossWeightMg: 10000 })).body.exchange;
  const small = (await receive({ grossWeightMg: 1000 })).body.exchange;
  const cash = (await receive({ kind: 'cash_purchase', paymentMethod: 'cash', grossWeightMg: 1000 })).body.exchange;
  const foreign = (await receive({ grossWeightMg: 1000, customerId: other.id })).body.exchange;

  const tooMuch = await sell({ exchangeIds: [big.id] });
  assert.deepEqual([tooMuch.status, tooMuch.body.code], [400, 'CREDIT_MORE_THAN_TOTAL']);
  assert.equal((await sell({ exchangeIds: [cash.id] })).body.code, 'OLD_GOLD_PAID');
  assert.equal((await sell({ exchangeIds: [foreign.id] })).body.code, 'OLD_GOLD_OTHER_CUSTOMER');
  assert.equal((await sell({ exchangeIds: [randomUUID()] })).status, 404);
  assert.equal((await sell({ exchangeIds: ['nope'] })).status, 400);
  const overpay = await sell({ exchangeIds: [small.id], receivedPaise: 3625250, paymentMethod: 'cash' });
  assert.equal(overpay.status, 400, 'the payment cannot be more than what is left after the credit');
  assert.match(overpay.body.error, /more than what is due/);

  assert.equal((await app.db('invoices').count({ n: '*' }).first()).n, 0);
  assert.equal((await app.db('old_gold_exchanges').whereNotNull('related_invoice_id').count({ n: '*' }).first()).n, 0, 'nothing was linked');
  const ok = await sell({ exchangeIds: [small.id], receivedPaise: 2900200, paymentMethod: 'cash' });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.invoice.balancePaise, 0);
});

test('old gold can be listed by status and kind, and read by the phone', async (t) => {
  const { receive, call, customer } = await setup(t);
  const a = (await receive()).body.exchange;
  await receive({ kind: 'advance_credit' });
  await call('POST', `/api/old-gold/${a.id}/test`, { expectedVersion: 1, testedPurity: '18K' });

  const phone = (url) => call('GET', url, undefined, { computer: false });
  assert.equal((await phone('/api/old-gold')).body.exchanges.length, 2);
  assert.deepEqual((await phone('/api/old-gold?status=tested')).body.exchanges.map((e) => e.id), [a.id]);
  assert.equal((await phone('/api/old-gold?kind=advance_credit')).body.exchanges.length, 1);
  assert.equal((await phone(`/api/old-gold?customerId=${customer.id}&limit=1`)).body.exchanges.length, 1);
  assert.equal((await phone(`/api/old-gold/${randomUUID()}`)).status, 404);
  assert.equal((await phone('/api/old-gold?status=lost')).status, 400);
  assert.equal((await call('GET', '/api/old-gold', undefined, { withToken: false })).status, 401);
});
