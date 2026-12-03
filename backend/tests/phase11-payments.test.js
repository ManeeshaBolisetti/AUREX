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
  const category = (await call('GET', '/api/categories')).body.categories[0];

  // An invoice of one ring: 5.000 g at Rs. 7,250.50 with no making charge = Rs. 36,252.50.
  const newInvoice = async (forCustomer = customer, extra) => {
    const ring = (await call('POST', '/api/items', { idempotencyKey: randomUUID(), name: 'Ring', categoryId: category.id, metalCode: 'gold', purity: '22K', grossWeightMg: 5000, purchaseCostPaise: 3000000 })).body.item;
    const answer = await call('POST', '/api/invoices', {
      idempotencyKey: randomUUID(), customerId: forCustomer.id, lines: [{ kind: 'item', itemId: ring.id, making: { method: 'fixed', value: 0 } }], ...extra,
    });
    return { ring, invoice: answer.body.invoice };
  };
  const pay = (body) => call('POST', '/api/payments', { idempotencyKey: randomUUID(), method: 'cash', ...body });
  const balanceOf = async (invoiceId) => (await call('GET', `/api/invoices/${invoiceId}`)).body.invoice.balancePaise;
  return { app, user, customer, call, newInvoice, pay, balanceOf, category };
}

test('part payments reduce the balance, and a payment can never be more than what is due', async (t) => {
  const { app, newInvoice, pay, balanceOf, user } = await setup(t);
  const { invoice } = await newInvoice();
  assert.equal(invoice.balancePaise, 3625250);

  const first = await pay({ kind: 'invoice_payment', invoiceId: invoice.id, amountPaise: 1000000, method: 'upi', reference: 'UPI-9', notes: 'Part payment' });
  assert.equal(first.status, 201);
  assert.deepEqual(
    [first.body.payment.direction, first.body.payment.purpose, first.body.payment.method, first.body.payment.amountPaise, first.body.payment.invoiceNumber, first.body.payment.customerName, first.body.payment.createdBy],
    ['in', 'payment', 'upi', 1000000, 'INV/2026-27/0001', 'Asha Verma', 'Priya Sharma'],
  );
  assert.equal(first.body.payment.paidOn, '2026-11-27');
  assert.equal(await balanceOf(invoice.id), 2625250);

  const over = await pay({ kind: 'invoice_payment', invoiceId: invoice.id, amountPaise: 2625251 });
  assert.deepEqual([over.status, over.body.code, over.body.balancePaise], [400, 'MORE_THAN_BALANCE', 2625250]);
  assert.match(over.body.error, /more than the balance due \(Rs\. 26,252\.50\)/);

  assert.equal((await pay({ kind: 'invoice_payment', invoiceId: invoice.id, amountPaise: 2625250 })).status, 201);
  assert.equal(await balanceOf(invoice.id), 0);
  assert.equal((await pay({ kind: 'invoice_payment', invoiceId: invoice.id, amountPaise: 1 })).status, 400, 'nothing is due any more');

  const audit = await app.db('audit_logs').where({ action: 'payment_invoice_payment' });
  assert.equal(audit.length, 2);
  assert.equal(audit[0].user_id, user.id);
  assert.equal(JSON.parse(audit[0].new_values).balanceBefore, 3625250);
});

test('the same payment sent again (a retry or double click) is counted once', async (t) => {
  const { app, newInvoice, call, balanceOf } = await setup(t);
  const { invoice } = await newInvoice();
  const body = { idempotencyKey: randomUUID(), kind: 'invoice_payment', invoiceId: invoice.id, amountPaise: 1000000, method: 'cash' };

  const original = await call('POST', '/api/payments', body);
  const retry = await call('POST', '/api/payments', body);
  assert.deepEqual([original.status, retry.status, retry.body.replayed], [201, 200, true]);
  assert.equal(retry.body.payment.id, original.body.payment.id);
  assert.equal(await balanceOf(invoice.id), 2625250, 'taken off once');
  assert.equal((await app.db('payments').count({ n: '*' }).first()).n, 1);

  const reused = await call('POST', '/api/payments', { ...body, amountPaise: 5 });
  assert.deepEqual([reused.status, reused.body.code], [409, 'IDEMPOTENCY_KEY_REUSED']);

  const again = { ...body, idempotencyKey: randomUUID() };
  const both = await Promise.all([call('POST', '/api/payments', again), call('POST', '/api/payments', again)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 201]);
  assert.equal(await balanceOf(invoice.id), 1625250);
});

test('bad payments are refused and nothing is saved', async (t) => {
  const { app, newInvoice, pay, call } = await setup(t);
  const { invoice } = await newInvoice();
  const ok = { kind: 'invoice_payment', invoiceId: invoice.id, amountPaise: 1000 };

  for (const [change, status] of [
    [{ amountPaise: 0 }, 400], [{ amountPaise: -5 }, 400], [{ amountPaise: 10.5 }, 400], [{ amountPaise: '100' }, 400],
    [{ method: 'cheque' }, 400], [{ paidOn: '2026-11-28' }, 400], [{ paidOn: '2026-02-31' }, 400], [{ reference: 'x'.repeat(81) }, 400],
    [{ invoiceId: randomUUID() }, 404], [{ invoiceId: 'nope' }, 400], [{ kind: 'mystery' }, 400], [{ idempotencyKey: 'x' }, 400],
  ]) {
    assert.equal((await pay({ ...ok, ...change })).status, status, JSON.stringify(change));
  }
  assert.equal((await call('POST', '/api/payments', { idempotencyKey: randomUUID(), kind: 'invoice_payment', invoiceId: invoice.id, amountPaise: 100, method: 'cash' }, { computer: false })).status, 403);
  assert.equal((await call('POST', '/api/payments', {}, { withToken: false })).status, 401);
  assert.equal((await app.db('payments').count({ n: '*' }).first()).n, 0);

  assert.equal((await pay({ ...ok, paidOn: '2026-11-20' })).body.payment.paidOn, '2026-11-20', 'an earlier date is allowed');
});

test('a refund gives money back; it cannot be more than was received, and a refunded invoice can be cancelled', async (t) => {
  const { app, newInvoice, pay, call, balanceOf } = await setup(t);
  const { invoice, ring } = await newInvoice(undefined, { receivedPaise: 1000000, paymentMethod: 'cash' });

  const more = await pay({ kind: 'refund', invoiceId: invoice.id, amountPaise: 1000001 });
  assert.deepEqual([more.status, more.body.code, more.body.receivedPaise], [400, 'MORE_THAN_RECEIVED', 1000000]);
  assert.equal((await pay({ kind: 'refund', invoiceId: invoice.id, orderId: randomUUID(), amountPaise: 100 })).status, 400, 'one invoice or one order');
  assert.equal((await pay({ kind: 'refund', amountPaise: 100 })).status, 400);

  assert.equal((await call('POST', `/api/invoices/${invoice.id}/cancel`, { reason: 'Customer returned the ring' })).status, 409);
  const refund = await pay({ kind: 'refund', invoiceId: invoice.id, amountPaise: 1000000, notes: 'Cash back' });
  assert.equal(refund.status, 201);
  assert.deepEqual([refund.body.payment.direction, refund.body.payment.purpose], ['out', 'refund']);
  assert.equal(await balanceOf(invoice.id), 3625250, 'the whole amount is due again');

  const cancelled = await call('POST', `/api/invoices/${invoice.id}/cancel`, { reason: 'Customer returned the ring' });
  assert.equal(cancelled.status, 200);
  assert.equal((await app.db('items').where({ id: ring.id }).first()).status, 'available');
  assert.equal((await pay({ kind: 'invoice_payment', invoiceId: invoice.id, amountPaise: 100 })).status, 409, 'a cancelled invoice takes no payments');
  assert.equal((await pay({ kind: 'refund', invoiceId: invoice.id, amountPaise: 1 })).status, 400, 'nothing left to refund');
});

test('a payment entered by mistake is reversed with an opposite row, once', async (t) => {
  const { app, newInvoice, pay, call, balanceOf, user } = await setup(t);
  const { invoice } = await newInvoice();
  const paid = (await pay({ kind: 'invoice_payment', invoiceId: invoice.id, amountPaise: 1000000 })).body.payment;
  assert.equal(await balanceOf(invoice.id), 2625250);

  assert.equal((await call('POST', `/api/payments/${paid.id}/reverse`, { reason: '  ' })).status, 400);
  assert.equal((await call('POST', `/api/payments/${paid.id}/reverse`, { reason: 'Wrong invoice' }, { computer: false })).status, 403);
  const reversed = await call('POST', `/api/payments/${paid.id}/reverse`, { reason: 'Wrong invoice' });
  assert.equal(reversed.status, 201);
  assert.deepEqual([reversed.body.payment.direction, reversed.body.payment.amountPaise, reversed.body.payment.reversesPaymentId], ['out', 1000000, paid.id]);
  assert.match(reversed.body.payment.notes, /Wrong invoice/);
  assert.equal(await balanceOf(invoice.id), 3625250);

  const history = (await call('GET', `/api/payments?invoiceId=${invoice.id}`)).body.payments;
  assert.deepEqual(history.map((p) => [p.direction, p.reversedByPaymentId ? 'reversed' : '']), [['out', ''], ['in', 'reversed']]);
  assert.equal((await call('POST', `/api/payments/${paid.id}/reverse`, { reason: 'Again' })).body.code, 'ALREADY_REVERSED');
  assert.equal((await call('POST', `/api/payments/${reversed.body.payment.id}/reverse`, { reason: 'Undo' })).status, 400);
  assert.equal((await call('POST', `/api/payments/${randomUUID()}/reverse`, { reason: 'x' })).status, 404);

  const audit = await app.db('audit_logs').where({ action: 'payment_reversed' }).first();
  assert.equal(audit.user_id, user.id);
  await assert.rejects(app.db('payments').where({ id: paid.id }).update({ amount_paise: 1 }), /cannot be changed/);
  await assert.rejects(app.db('payments').where({ id: paid.id }).del(), /cannot be deleted/);
});

test('an advance is taken for an open order, and only the advance still held can be refunded', async (t) => {
  const { app, pay, customer, call } = await setup(t);
  const order = await app.addOrder(customer.id);

  const advance = await pay({ kind: 'advance', orderId: order.id, amountPaise: 500000, method: 'upi' });
  assert.equal(advance.status, 201);
  assert.deepEqual([advance.body.payment.purpose, advance.body.payment.orderNumber, advance.body.payment.customerName], ['advance', order.order_number, 'Asha Verma']);
  await pay({ kind: 'advance', orderId: order.id, amountPaise: 200000 });

  const more = await pay({ kind: 'refund', orderId: order.id, amountPaise: 700001 });
  assert.deepEqual([more.status, more.body.code, more.body.availablePaise], [400, 'MORE_THAN_ADVANCE', 700000]);
  assert.equal((await pay({ kind: 'refund', orderId: order.id, amountPaise: 300000 })).status, 201);
  assert.equal((await pay({ kind: 'refund', orderId: order.id, amountPaise: 400001 })).status, 400);
  assert.equal((await pay({ kind: 'refund', orderId: order.id, amountPaise: 400000 })).status, 201);

  assert.equal((await pay({ kind: 'advance', orderId: randomUUID(), amountPaise: 100 })).status, 404);
  await app.db('orders').where({ id: order.id }).update({ status: 'cancelled', cancel_reason: 'Changed mind', version: 2 });
  const closed = await pay({ kind: 'advance', orderId: order.id, amountPaise: 100 });
  assert.deepEqual([closed.status, closed.body.code], [409, 'ORDER_CLOSED']);

  const customerAccount = (await call('GET', `/api/customers/${customer.id}`)).body;
  assert.equal(customerAccount.totals.advancesReceivedPaise, 700000);
});

test('suppliers: bills, returns, payments and what is still owed', async (t) => {
  const { app, call, pay } = await setup(t);
  const created = await call('POST', '/api/suppliers', { idempotencyKey: randomUUID(), name: 'Bullion House', contactNumber: '9000000009', address: 'Market Road' });
  assert.equal(created.status, 201);
  const supplier = created.body.supplier;
  assert.equal((await call('POST', '/api/suppliers', { idempotencyKey: randomUUID(), name: 'bullion house' })).body.code, 'DUPLICATE_NAME');
  assert.equal((await call('POST', '/api/suppliers', { idempotencyKey: randomUUID(), name: '  ' })).status, 400);
  assert.equal((await call('POST', '/api/suppliers', { idempotencyKey: randomUUID(), name: 'Another' }, { computer: false })).status, 403);

  const bill = await call('POST', `/api/suppliers/${supplier.id}/purchases`, { idempotencyKey: randomUUID(), referenceNo: 'BH-101', totalPaise: 10000000, purchaseDate: '2026-11-20', notes: 'Gold chains' });
  assert.equal(bill.status, 201);
  const purchaseId = bill.body.purchases[0].id;
  assert.equal(bill.body.supplier.owedPaise, 10000000);
  const returned = await call('POST', `/api/suppliers/${supplier.id}/purchases`, { idempotencyKey: randomUUID(), type: 'return', totalPaise: 1000000 });
  assert.equal(returned.body.supplier.owedPaise, 9000000, 'goods sent back reduce what is owed');

  const paid = await pay({ kind: 'supplier_payment', supplierId: supplier.id, purchaseId, amountPaise: 4000000, method: 'bank_transfer', reference: 'NEFT-1' });
  assert.deepEqual([paid.status, paid.body.payment.direction, paid.body.payment.supplierName, paid.body.payment.customerName], [201, 'out', 'Bullion House', null]);
  let profile = (await call('GET', `/api/suppliers/${supplier.id}`)).body;
  assert.equal(profile.supplier.owedPaise, 5000000);
  assert.deepEqual(profile.payments.map((p) => [p.direction, p.amountPaise]), [['out', 4000000]]);

  const other = (await call('POST', '/api/suppliers', { idempotencyKey: randomUUID(), name: 'Silver Mart' })).body.supplier;
  assert.equal((await pay({ kind: 'supplier_payment', supplierId: other.id, purchaseId, amountPaise: 100 })).status, 404, 'a purchase of another supplier');
  assert.equal((await pay({ kind: 'supplier_payment', supplierId: randomUUID(), amountPaise: 100 })).status, 404);

  await call('POST', `/api/payments/${paid.body.payment.id}/reverse`, { reason: 'Paid twice' });
  profile = (await call('GET', `/api/suppliers/${supplier.id}`)).body;
  assert.equal(profile.supplier.owedPaise, 9000000, 'a reversed payment is owed again');

  const cancelled = await call('POST', `/api/suppliers/purchases/${purchaseId}/cancel`, { reason: 'Wrong bill' });
  assert.equal(cancelled.body.supplier.owedPaise, -1000000, 'the supplier now owes the shop for the return');
  assert.equal((await call('POST', `/api/suppliers/purchases/${purchaseId}/cancel`, { reason: 'Again' })).status, 409);

  assert.deepEqual((await call('GET', '/api/suppliers')).body.suppliers.map((s) => [s.name, s.owedPaise]), [['Bullion House', -1000000], ['Silver Mart', 0]]);
  assert.deepEqual((await call('GET', '/api/suppliers?search=silver')).body.suppliers.map((s) => s.name), ['Silver Mart']);
  assert.equal((await call('POST', `/api/suppliers/${supplier.id}/purchases`, { idempotencyKey: randomUUID(), totalPaise: 0 })).status, 400);
  assert.equal((await call('POST', `/api/suppliers/${supplier.id}/purchases`, { idempotencyKey: randomUUID(), totalPaise: 100, purchaseDate: '2026-11-28' })).status, 400);
  assert.ok(await app.db('audit_logs').where({ action: 'purchase_recorded' }).first());
});

test('a supplier can be changed with the current version and switched off, never deleted', async (t) => {
  const { app, call } = await setup(t);
  const supplier = (await call('POST', '/api/suppliers', { idempotencyKey: randomUUID(), name: 'Bullion House' })).body.supplier;

  const changed = await call('PATCH', `/api/suppliers/${supplier.id}`, { expectedVersion: 1, contactNumber: '9111111111', notes: 'Pays in 30 days' });
  assert.deepEqual([changed.status, changed.body.supplier.contactNumber, changed.body.supplier.version], [200, '9111111111', 2]);
  const stale = await call('PATCH', `/api/suppliers/${supplier.id}`, { expectedVersion: 1, name: 'Late' });
  assert.deepEqual([stale.status, stale.body.code], [409, 'SUPPLIER_CHANGED']);
  assert.equal((await call('PATCH', `/api/suppliers/${supplier.id}`, { expectedVersion: 2, notes: 'Pays in 30 days' })).status, 400, 'nothing changed');
  const other = (await call('POST', '/api/suppliers', { idempotencyKey: randomUUID(), name: 'Silver Mart' })).body.supplier;
  assert.equal((await call('PATCH', `/api/suppliers/${other.id}`, { expectedVersion: 1, name: 'BULLION HOUSE' })).body.code, 'DUPLICATE_NAME');

  await call('PATCH', `/api/suppliers/${supplier.id}`, { expectedVersion: 2, isActive: false });
  assert.deepEqual((await call('GET', '/api/suppliers')).body.suppliers.map((s) => s.name), ['Silver Mart']);
  assert.equal((await call('GET', '/api/suppliers?includeInactive=true')).body.suppliers.length, 2);
  await assert.rejects(app.db('suppliers').where({ id: supplier.id }).del(), /cannot be deleted/);
});

test('customers who still owe money are listed, largest first; paid and cancelled invoices are left out', async (t) => {
  const { app, newInvoice, pay, call } = await setup(t);
  const ravi = await app.addCustomer({ name: 'Ravi Kumar', mobile: '9000000001' });
  const paidUp = await app.addCustomer({ name: 'Paid Up', mobile: '9000000002' });

  const a1 = await newInvoice();
  await newInvoice();
  const r1 = await newInvoice(ravi);
  await pay({ kind: 'invoice_payment', invoiceId: r1.invoice.id, amountPaise: 3000000 });
  const done = await newInvoice(paidUp);
  await pay({ kind: 'invoice_payment', invoiceId: done.invoice.id, amountPaise: 3625250 });
  const gone = await newInvoice(paidUp);
  await call('POST', `/api/invoices/${gone.invoice.id}/cancel`, { reason: 'Test' });
  assert.ok(a1);

  const { body } = await call('GET', '/api/payments/outstanding');
  assert.deepEqual(body.customers.map((c) => [c.name, c.invoiceCount, c.balancePaise]), [['Asha Verma', 2, 7250500], ['Ravi Kumar', 1, 625250]]);
  assert.equal(body.totalPaise, 7875750);
  assert.equal(body.customers[0].oldestInvoiceDate, '2026-11-27');
  assert.equal((await call('GET', '/api/payments/outstanding', undefined, { withToken: false })).status, 401);
});

test('payments can be listed by customer, direction and kind, for the phone too', async (t) => {
  const { newInvoice, pay, call, customer } = await setup(t);
  const { invoice } = await newInvoice(undefined, { receivedPaise: 500000, paymentMethod: 'cash' });
  await pay({ kind: 'invoice_payment', invoiceId: invoice.id, amountPaise: 700000 });
  await pay({ kind: 'refund', invoiceId: invoice.id, amountPaise: 100000 });

  const phone = (url) => call('GET', url, undefined, { computer: false });
  assert.deepEqual((await phone('/api/payments')).body.payments.map((p) => [p.direction, p.amountPaise]), [['out', 100000], ['in', 700000], ['in', 500000]]);
  assert.equal((await phone('/api/payments?direction=out')).body.payments.length, 1);
  assert.equal((await phone(`/api/payments?customerId=${customer.id}`)).body.payments.length, 3);
  assert.equal((await phone(`/api/payments?customerId=${randomUUID()}`)).body.payments.length, 0);
  assert.equal((await phone('/api/payments?limit=2')).body.payments.length, 2);
  assert.equal((await phone('/api/payments?direction=sideways')).status, 400);
});
