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
  const call = (method, url, body, { computer = true, withToken = true } = {}) => app.api(method, url, { token: withToken ? token : undefined, deviceKey: computer ? device.key : undefined, body });

  const fixedItem = (overrides) => ({ description: 'Bridal necklace', metalCode: 'gold', purity: '22K', expectedWeightMg: 5000, making: { method: 'fixed', value: 74750 }, priceType: 'fixed', amountPaise: 3700000, ...overrides });
  const estimatedItem = (overrides) => ({ description: 'Pair of earrings', metalCode: 'gold', purity: '22K', expectedWeightMg: 2000, making: { method: 'percentage', value: 1200 }, priceType: 'estimated', amountPaise: 1700000, ...overrides });
  const book = (overrides) => call('POST', '/api/orders', { idempotencyKey: randomUUID(), customerId: customer.id, expectedDeliveryDate: '2026-12-20', items: [fixedItem(), estimatedItem()], advance: { amountPaise: 500000, method: 'upi', reference: 'UPI-5' }, ...overrides });
  const move = (order, status, extra) => call('POST', `/api/orders/${order.id}/status`, { expectedVersion: order.version, status, ...extra });
  // Invoice lines for the two order items (a real, finished weight is entered).
  const invoiceBody = (detail, overrides) => ({
    idempotencyKey: randomUUID(),
    customerId: customer.id,
    orderId: detail.order.id,
    lines: [
      { kind: 'custom', description: 'Bridal necklace', metalCode: 'gold', purity: '22K', grossWeightMg: 5000, orderItemId: detail.items[0].id, making: { method: 'fixed', value: 74750 } },
    ],
    ...overrides,
  });
  return { app, user, customer, call, book, move, fixedItem, estimatedItem, invoiceBody };
}

test('booking an order saves its items, the advance, the first stage and an audit row', async (t) => {
  const { app, book, call, user, customer } = await setup(t);
  const answer = await book({ notes: 'Needed for the wedding' });
  assert.equal(answer.status, 201);
  const { order, items, history } = answer.body;
  assert.deepEqual(
    [order.number, order.status, order.customerName, order.date, order.expectedDeliveryDate, order.itemCount, order.quotedPaise, order.advanceTakenPaise, order.advanceAvailablePaise, order.notes, order.createdBy],
    ['ORD-000001', 'new', 'Asha Verma', '2026-11-27', '2026-12-20', 2, 5400000, 500000, 500000, 'Needed for the wedding', 'Priya Sharma'],
  );
  assert.deepEqual(items.map((item) => [item.lineNo, item.description, item.metal, item.purity, item.expectedWeightMg, item.makingMethod, item.priceType, item.amountPaise, item.billed]), [
    [1, 'Bridal necklace', 'Gold', '22K', 5000, 'fixed', 'fixed', 3700000, false],
    [2, 'Pair of earrings', 'Gold', '22K', 2000, 'percentage', 'estimated', 1700000, false],
  ]);
  assert.deepEqual(history.map((entry) => [entry.from, entry.to, entry.note, entry.by]), [[null, 'new', 'Order booked', 'Priya Sharma']]);

  const payments = (await call('GET', `/api/payments?orderId=${order.id}`)).body.payments;
  assert.deepEqual(payments.map((p) => [p.direction, p.purpose, p.amountPaise, p.method, p.reference, p.orderNumber, p.customerId]), [['in', 'advance', 500000, 'upi', 'UPI-5', 'ORD-000001', customer.id]]);
  const audit = await app.db('audit_logs').where({ action: 'order_booked', record_id: order.id }).first();
  assert.equal(audit.user_id, user.id);
  assert.equal(JSON.parse(audit.new_values).advancePaise, 500000);

  const second = await book({ advance: undefined });
  assert.equal(second.body.order.number, 'ORD-000002');
  assert.equal(second.body.order.advanceTakenPaise, 0);
  assert.equal((await call('GET', `/api/customers/${customer.id}`)).body.orders.length, 2);
});

test('booking the same order again (a retry) saves it once, with one advance', async (t) => {
  const { app, call, customer, fixedItem } = await setup(t);
  const body = { idempotencyKey: randomUUID(), customerId: customer.id, items: [fixedItem()], advance: { amountPaise: 100000, method: 'cash' } };
  const original = await call('POST', '/api/orders', body);
  const retry = await call('POST', '/api/orders', body);
  assert.deepEqual([original.status, retry.status, retry.body.replayed], [201, 200, true]);
  assert.equal(retry.body.order.id, original.body.order.id);
  assert.equal((await app.db('orders').count({ n: '*' }).first()).n, 1);
  assert.equal((await app.db('payments').count({ n: '*' }).first()).n, 1, 'the advance is counted once');
  assert.equal((await call('POST', '/api/orders', { ...body, customerId: randomUUID() })).body.code, 'IDEMPOTENCY_KEY_REUSED');
});

test('a bad order is refused and nothing is saved, not even an advance or a number', async (t) => {
  const { app, book, call, fixedItem, estimatedItem, customer } = await setup(t);
  for (const [change, status] of [
    [{ items: [] }, 400],
    [{ items: [fixedItem({ amountPaise: undefined })] }, 400],
    [{ items: [fixedItem({ expectedWeightMg: 0 })] }, 400],
    [{ items: [fixedItem({ expectedWeightMg: 1.5 })] }, 400],
    [{ items: [fixedItem({ description: '  ' })] }, 400],
    [{ items: [fixedItem({ purity: '99K' })] }, 404],
    [{ items: [estimatedItem({ making: { method: 'mystery', value: 1 } })] }, 400],
    [{ expectedDeliveryDate: '2026-11-20' }, 400],
    [{ expectedDeliveryDate: '2026-02-31' }, 400],
    [{ customerId: randomUUID() }, 404],
    [{ advance: { amountPaise: 0, method: 'cash' } }, 400],
    [{ advance: { amountPaise: 1000, method: 'cheque' } }, 400],
    [{ notes: 'x'.repeat(501) }, 400],
  ]) {
    assert.equal((await book(change)).status, status, JSON.stringify(change));
  }
  assert.equal((await call('POST', '/api/orders', { idempotencyKey: randomUUID(), customerId: customer.id, items: [fixedItem()] }, { computer: false })).status, 403);
  assert.equal((await call('POST', '/api/orders', {}, { withToken: false })).status, 401);
  assert.equal((await app.db('orders').count({ n: '*' }).first()).n, 0);
  assert.equal((await app.db('payments').count({ n: '*' }).first()).n, 0);
  assert.equal((await book()).body.order.number, 'ORD-000001', 'failed attempts used no number');
});

test('an open order can be updated with the current version; items can be added and changed', async (t) => {
  const { app, book, call, fixedItem } = await setup(t);
  const { order, items } = (await book()).body;

  const changed = await call('PATCH', `/api/orders/${order.id}`, { expectedVersion: 1, expectedDeliveryDate: '2026-12-28', notes: 'Delivery moved' });
  assert.deepEqual([changed.status, changed.body.order.expectedDeliveryDate, changed.body.order.notes, changed.body.order.version], [200, '2026-12-28', 'Delivery moved', 2]);
  const stale = await call('PATCH', `/api/orders/${order.id}`, { expectedVersion: 1, notes: 'Late' });
  assert.deepEqual([stale.status, stale.body.code], [409, 'ORDER_CHANGED']);
  assert.equal((await call('PATCH', `/api/orders/${order.id}`, { expectedVersion: 2, notes: 'Delivery moved' })).status, 400, 'nothing changed');
  assert.equal((await call('PATCH', `/api/orders/${order.id}`, { expectedVersion: 2, expectedDeliveryDate: null })).body.order.expectedDeliveryDate, null);

  const added = await call('POST', `/api/orders/${order.id}/items`, { expectedVersion: 3, item: fixedItem({ description: 'Matching bangle', priceType: 'estimated', amountPaise: undefined }) });
  assert.equal(added.status, 201);
  assert.deepEqual(added.body.items.map((item) => [item.lineNo, item.description, item.amountPaise]), [[1, 'Bridal necklace', 3700000], [2, 'Pair of earrings', 1700000], [3, 'Matching bangle', null]]);

  const edited = await call('PUT', `/api/orders/${order.id}/items/${items[1].id}`, { expectedVersion: 4, item: { description: 'Pair of earrings (long)', metalCode: 'gold', purity: '22K', expectedWeightMg: 2500, making: { method: 'per_gram', value: 30000 }, priceType: 'estimated', amountPaise: 2000000 } });
  assert.deepEqual([edited.body.items[1].description, edited.body.items[1].expectedWeightMg, edited.body.items[1].makingMethod, edited.body.items[1].amountPaise, edited.body.order.version], ['Pair of earrings (long)', 2500, 'per_gram', 2000000, 5]);
  assert.equal((await call('PUT', `/api/orders/${order.id}/items/${randomUUID()}`, { expectedVersion: 5, item: fixedItem() })).status, 404);
  assert.equal((await call('PUT', `/api/orders/${order.id}/items/${items[0].id}`, { expectedVersion: 4, item: fixedItem() })).status, 409, 'old version');
  assert.ok(await app.db('audit_logs').where({ action: 'order_item_updated' }).first());
});

test('an order moves through its stages; delivered needs an invoice; every stage is kept', async (t) => {
  const { app, book, move, call } = await setup(t);
  let { order } = (await book()).body;

  assert.deepEqual([(await move(order, 'delivered')).status, (await move(order, 'delivered')).body.code], [409, 'ORDER_TRANSITION'], 'cannot jump to delivered');
  assert.equal((await call('POST', `/api/orders/${order.id}/status`, { expectedVersion: 1, status: 'finished' })).status, 400);
  order = (await move(order, 'in_progress', { note: 'Goldsmith started' })).body.order;
  assert.deepEqual([order.status, order.version], ['in_progress', 2]);
  assert.equal((await move({ ...order, version: 1 }, 'ready')).body.code, 'ORDER_CHANGED');
  order = (await move(order, 'ready')).body.order;
  const noInvoice = await move(order, 'delivered');
  assert.deepEqual([noInvoice.status, noInvoice.body.code], [409, 'NO_INVOICE']);
  assert.equal((await app.db('orders').where({ id: order.id }).first()).status, 'ready');

  const detail = (await call('GET', `/api/orders/${order.id}`)).body;
  assert.deepEqual(detail.history.map((entry) => [entry.from, entry.to, entry.note]), [[null, 'new', 'Order booked'], ['new', 'in_progress', 'Goldsmith started'], ['in_progress', 'ready', null]]);
  assert.ok(await app.db('audit_logs').where({ action: 'order_ready', record_id: order.id }).first());
});

test('cancelling needs a reason, ends the order, and does not give the advance back', async (t) => {
  const { book, move, call } = await setup(t);
  const { order } = (await book()).body;

  assert.equal((await move(order, 'cancelled')).status, 400);
  assert.equal((await move(order, 'cancelled', { reason: '  ' })).status, 400);
  const cancelled = await move(order, 'cancelled', { reason: 'Customer changed her mind' });
  assert.equal(cancelled.status, 200);
  assert.deepEqual([cancelled.body.order.status, cancelled.body.order.cancelReason, cancelled.body.order.advanceTakenPaise, cancelled.body.order.advanceAvailablePaise], ['cancelled', 'Customer changed her mind', 500000, 500000], 'the advance is still held');
  assert.equal(cancelled.body.history.at(-1).note, 'Customer changed her mind');

  assert.equal((await move({ ...cancelled.body.order }, 'in_progress')).body.code, 'ORDER_CLOSED');
  assert.equal((await call('PATCH', `/api/orders/${order.id}`, { expectedVersion: 2, notes: 'x' })).body.code, 'ORDER_CLOSED');
  assert.equal((await call('POST', '/api/payments', { idempotencyKey: randomUUID(), kind: 'advance', orderId: order.id, amountPaise: 100, method: 'cash' })).body.code, 'ORDER_CLOSED');

  // The staff decide separately how much of the advance to give back.
  const refund = await call('POST', '/api/payments', { idempotencyKey: randomUUID(), kind: 'refund', orderId: order.id, amountPaise: 300000, method: 'upi' });
  assert.equal(refund.status, 201);
  assert.equal((await call('GET', `/api/orders/${order.id}`)).body.order.advanceAvailablePaise, 200000);
});

test('an invoice for an order uses the order\'s items, enforces fixed prices and applies the advance; then the order can be delivered', async (t) => {
  const { app, book, move, call, invoiceBody, customer } = await setup(t);
  let detail = (await book()).body;
  detail = (await move(detail.order, 'ready')).body;

  // The fixed price is Rs. 37,000.00: a line that comes to anything else is refused.
  const mismatch = await call('POST', '/api/invoices', invoiceBody(detail, { lines: [{ ...invoiceBody(detail).lines[0], making: { method: 'fixed', value: 74749 } }] }));
  assert.deepEqual([mismatch.status, mismatch.body.code, mismatch.body.agreedPaise], [400, 'FIXED_PRICE_MISMATCH', 3700000]);
  const moreAdvance = await call('POST', '/api/invoices', invoiceBody(detail, { advanceAppliedPaise: 500001 }));
  assert.deepEqual([moreAdvance.status, moreAdvance.body.code, moreAdvance.body.availablePaise], [400, 'MORE_THAN_ADVANCE', 500000]);
  assert.equal((await call('POST', '/api/invoices', invoiceBody(detail, { lines: [{ ...invoiceBody(detail).lines[0], orderItemId: randomUUID() }] }))).status, 404);
  const other = await app.addCustomer({ name: 'Ravi Kumar', mobile: '9000000001' });
  assert.equal((await call('POST', '/api/invoices', invoiceBody(detail, { customerId: other.id }))).body.code, 'ORDER_OTHER_CUSTOMER');
  assert.equal((await call('POST', '/api/invoices', { idempotencyKey: randomUUID(), customerId: customer.id, advanceAppliedPaise: 100, lines: invoiceBody(detail).lines })).status, 400, 'an advance needs an order');
  assert.equal((await app.db('invoices').count({ n: '*' }).first()).n, 0);

  const issued = await call('POST', '/api/invoices', invoiceBody(detail, { advanceAppliedPaise: 500000, receivedPaise: 1000000, paymentMethod: 'cash' }));
  assert.equal(issued.status, 201);
  const { invoice } = issued.body;
  assert.deepEqual([invoice.orderNumber, invoice.totalPaise, invoice.advanceAppliedPaise, invoice.receivedPaise, invoice.balancePaise], ['ORD-000001', 3700000, 500000, 1000000, 2200000], 'Rs. 37,000 - Rs. 5,000 advance - Rs. 10,000 paid');

  const after = (await call('GET', `/api/orders/${detail.order.id}`)).body;
  assert.deepEqual([after.items[0].billed, after.items[1].billed], [true, false]);
  assert.deepEqual([after.order.advanceTakenPaise, after.order.advanceAvailablePaise], [500000, 0], 'the advance is used up');
  assert.deepEqual(after.invoices.map((entry) => [entry.number, entry.status, entry.balancePaise]), [['INV/2026-27/0001', 'issued', 2200000]]);
  assert.equal((await call('POST', '/api/invoices', invoiceBody(after))).body.code, 'ORDER_ITEM_BILLED');
  assert.equal((await call('PUT', `/api/orders/${detail.order.id}/items/${after.items[0].id}`, { expectedVersion: after.order.version, item: { description: 'x', metalCode: 'gold', purity: '22K', expectedWeightMg: 1, making: { method: 'fixed', value: 0 }, priceType: 'estimated' } })).body.code, 'ORDER_ITEM_BILLED');

  const delivered = await move(after.order, 'delivered', { note: 'Collected by the customer' });
  assert.equal(delivered.status, 200);
  assert.deepEqual([delivered.body.order.status, delivered.body.order.deliveredOn], ['delivered', '2026-11-27']);
  assert.equal((await move(delivered.body.order, 'cancelled', { reason: 'Too late' })).body.code, 'ORDER_CLOSED');
  assert.equal((await app.db('stock_movements').count({ n: '*' }).first()).n, 0, 'an order never adds anything to stock');
});

test('an estimated item can be invoiced at its real weight; cancelling the invoice releases the advance and the item', async (t) => {
  const { book, move, call, invoiceBody } = await setup(t);
  let detail = (await book()).body;
  detail = (await move(detail.order, 'ready')).body;

  // The earrings turned out heavier than expected (2.400 g instead of 2.000 g); the invoice uses the real weight.
  const earrings = { kind: 'custom', description: 'Pair of earrings', metalCode: 'gold', purity: '22K', grossWeightMg: 2400, orderItemId: detail.items[1].id, making: { method: 'percentage', value: 1200 } };
  const issued = await call('POST', '/api/invoices', invoiceBody(detail, { lines: [earrings], advanceAppliedPaise: 300000 }));
  assert.equal(issued.status, 201);
  assert.equal(issued.body.lines[0].netWeightMg, 2400);
  assert.equal(issued.body.invoice.totalPaise, 1948934, '2.4 g x Rs. 7,250.50 = Rs. 17,401.20, plus 12% making Rs. 2,088.14 (rounded once each) = Rs. 19,489.34');
  assert.equal((await call('GET', `/api/orders/${detail.order.id}`)).body.order.advanceAvailablePaise, 200000);

  assert.equal((await call('POST', `/api/invoices/${issued.body.invoice.id}/cancel`, { reason: 'Wrong weight' })).status, 200);
  const released = (await call('GET', `/api/orders/${detail.order.id}`)).body;
  assert.deepEqual([released.order.advanceAvailablePaise, released.items[1].billed], [500000, false]);
  assert.equal((await move(released.order, 'delivered')).body.code, 'NO_INVOICE', 'a cancelled invoice does not count');
});

test('orders can be listed pending and completed, searched, and read by the phone', async (t) => {
  const { app, book, move, call, customer } = await setup(t);
  const first = (await book()).body.order;
  const second = (await book({ advance: undefined })).body.order;
  const other = await app.addCustomer({ name: 'Ravi Kumar', mobile: '9000000001' });
  await book({ customerId: other.id, advance: undefined });
  await move(second, 'cancelled', { reason: 'Test' });

  const phone = (url) => call('GET', url, undefined, { computer: false });
  assert.deepEqual((await phone('/api/orders?group=pending')).body.orders.map((o) => o.number).sort(), ['ORD-000001', 'ORD-000003']);
  assert.deepEqual((await phone('/api/orders?group=completed')).body.orders.map((o) => [o.number, o.status]), [['ORD-000002', 'cancelled']]);
  assert.deepEqual((await phone('/api/orders?status=new')).body.orders.length, 2);
  assert.deepEqual((await phone('/api/orders?search=ravi')).body.orders.map((o) => o.number), ['ORD-000003']);
  assert.deepEqual((await phone('/api/orders?search=0001')).body.orders.map((o) => o.number), ['ORD-000001']);
  assert.equal((await phone(`/api/orders?customerId=${customer.id}`)).body.orders.length, 2);
  assert.equal((await phone(`/api/orders/${first.id}`)).body.order.advanceTakenPaise, 500000);
  assert.equal((await phone(`/api/orders/${randomUUID()}`)).status, 404);
  assert.equal((await phone('/api/orders?group=everything')).status, 400);
  assert.equal((await call('GET', '/api/orders', undefined, { withToken: false })).status, 401);
  assert.equal((await call('POST', `/api/orders/${first.id}/status`, { expectedVersion: 1, status: 'ready' }, { computer: false })).status, 403);
});
