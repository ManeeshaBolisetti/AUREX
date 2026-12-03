const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { startApp } = require('./helpers/app');
const { normalizeMobile } = require('../src/services/customers');

async function setup(t) {
  const app = await startApp(t);
  const user = await app.addUser({ username: 'priya', displayName: 'Priya Sharma' });
  const token = await app.signIn('priya', user.password, { client: 'mobile' });
  const call = (method, url, body, withToken = token) => app.api(method, url, { token: withToken, body });
  const newCustomer = (overrides) => call('POST', '/api/customers', { idempotencyKey: randomUUID(), name: 'Asha Verma', mobile: '98765 43210', ...overrides });
  return { app, user, token, call, newCustomer };
}

test('mobile numbers are tidied up, and impossible ones are refused', () => {
  assert.equal(normalizeMobile('98765 43210'), '9876543210');
  assert.equal(normalizeMobile('+91-98765-43210'), '9876543210', 'the same number with +91');
  assert.equal(normalizeMobile('919876543210'), '9876543210');
  assert.equal(normalizeMobile('09876543210'), '9876543210', 'with a leading zero');
  assert.equal(normalizeMobile('(0422) 255 4433'), '4222554433');
  assert.equal(normalizeMobile('+44 7911 123456'), '+447911123456', 'other countries keep their digits');
  assert.equal(normalizeMobile('   '), null);
  assert.equal(normalizeMobile(undefined), null);
  for (const bad of ['12345', 'abcdefghij', '98765-4321x', '9'.repeat(16), '++919876543210']) {
    assert.throws(() => normalizeMobile(bad), /7 to 15 digits/, bad);
  }
});

test('adding a customer saves the details, the registration date and an audit row', async (t) => {
  const { app, user, newCustomer, call } = await setup(t);
  const answer = await newCustomer({ address: '12 Gandhi Road', notes: 'Prefers 22K' });
  assert.equal(answer.status, 201);
  const customer = answer.body.customer;
  assert.deepEqual(
    { ...customer, id: undefined, createdAt: undefined },
    { id: undefined, name: 'Asha Verma', mobile: '9876543210', address: '12 Gandhi Road', notes: 'Prefers 22K', registeredOn: '2026-11-27', isActive: true, version: 1, createdAt: undefined },
  );
  const audit = await app.db('audit_logs').where({ action: 'customer_created', record_id: customer.id }).first();
  assert.equal(audit.user_id, user.id);
  assert.equal(JSON.parse(audit.new_values).mobile, '9876543210');

  const noMobile = await newCustomer({ name: 'Walk-in Ravi', mobile: undefined });
  assert.equal(noMobile.status, 201);
  assert.equal(noMobile.body.customer.mobile, null);
  assert.equal((await call('GET', '/api/customers')).body.customers.length, 2);
});

test('adding the same customer again (a retry) creates it once', async (t) => {
  const { app, call } = await setup(t);
  const body = { idempotencyKey: randomUUID(), name: 'Asha Verma', mobile: '9876543210' };
  const original = await call('POST', '/api/customers', body);
  const retry = await call('POST', '/api/customers', body);
  assert.deepEqual([original.status, retry.status, retry.body.replayed], [201, 200, true]);
  assert.equal(retry.body.customer.id, original.body.customer.id);
  assert.equal((await app.db('customers').count({ n: '*' }).first()).n, 1);

  const reused = await call('POST', '/api/customers', { ...body, name: 'Someone else' });
  assert.deepEqual([reused.status, reused.body.code], [409, 'IDEMPOTENCY_KEY_REUSED']);

  const results = await Promise.all([1, 2].map(() => call('POST', '/api/customers', { idempotencyKey: randomUUID(), name: 'Twin', mobile: '9000000001', allowDuplicateMobile: true })));
  assert.deepEqual(results.map((r) => r.status), [201, 201]);
});

test('a mobile number already in use warns first, and can be saved anyway after confirming', async (t) => {
  const { newCustomer, call } = await setup(t);
  const first = (await newCustomer()).body.customer;

  const warned = await newCustomer({ name: 'Asha\'s sister', mobile: '+91 98765 43210' });
  assert.equal(warned.status, 409, 'the same number typed with +91 is still the same number');
  assert.equal(warned.body.code, 'DUPLICATE_MOBILE');
  const duplicate = await newCustomer({ name: 'Asha\'s sister', mobile: '9876543210' });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.code, 'DUPLICATE_MOBILE');
  assert.deepEqual(duplicate.body.duplicates, [{ id: first.id, name: 'Asha Verma' }]);
  assert.match(duplicate.body.error, /Asha Verma/);
  assert.equal((await call('GET', '/api/customers')).body.customers.length, 1, 'nothing saved yet');

  const confirmed = await newCustomer({ name: 'Asha\'s sister', mobile: '9876543210', allowDuplicateMobile: true });
  assert.equal(confirmed.status, 201);
  assert.equal((await call('GET', '/api/customers?search=9876543210')).body.customers.length, 2);
});

test('bad customers are refused and nothing is saved', async (t) => {
  const { app, newCustomer, call } = await setup(t);
  for (const change of [{ name: '   ' }, { name: 'x'.repeat(81) }, { mobile: '12345' }, { mobile: 'call me' }, { address: 'x'.repeat(201) }, { notes: 'x'.repeat(501) }, { idempotencyKey: 'x' }, { allowDuplicateMobile: 'yes' }]) {
    assert.equal((await newCustomer(change)).status, 400, JSON.stringify(change));
  }
  assert.equal((await call('POST', '/api/customers', {}, null)).status, 401);
  assert.equal((await call('GET', '/api/customers', undefined, null)).status, 401);
  assert.equal((await call('GET', '/api/customers/not-an-id')).status, 400);
  assert.equal((await call('GET', `/api/customers/${randomUUID()}`)).status, 404);
  assert.equal((await app.db('customers').count({ n: '*' }).first()).n, 0);
});

test('customers are found by name or mobile number, and the list shows what each still owes', async (t) => {
  const { app, newCustomer, call } = await setup(t);
  const asha = (await newCustomer()).body.customer;
  await newCustomer({ name: 'Ravi Kumar', mobile: '+91 90000 11111' });
  await newCustomer({ name: '100% Gold Fan', mobile: undefined });
  const invoice = await app.addInvoice(asha.id);
  await app.addPayment({ customer_id: asha.id, invoice_id: invoice.id, amount_paise: 1000000 });

  const names = async (query) => (await call('GET', `/api/customers${query}`)).body.customers.map((c) => c.name);
  assert.deepEqual(await names(''), ['100% Gold Fan', 'Asha Verma', 'Ravi Kumar']);
  assert.deepEqual(await names('?search=ravi'), ['Ravi Kumar']);
  assert.deepEqual(await names('?search=ASHA'), ['Asha Verma']);
  assert.deepEqual(await names('?search=98765'), ['Asha Verma']);
  assert.deepEqual(await names('?search=9876%205'), ['Asha Verma']);
  assert.deepEqual(await names('?search=90000'), ['Ravi Kumar']);
  assert.deepEqual(await names('?search=%25'), ['100% Gold Fan'], 'a percent sign is just text');
  assert.deepEqual(await names('?search=zzz'), []);
  assert.deepEqual(await names('?limit=1'), ['100% Gold Fan']);

  const list = (await call('GET', '/api/customers?search=asha')).body.customers;
  assert.equal(list[0].outstandingPaise, 2310000, '33,100.00 invoice minus 10,000.00 received');
});

test('a customer can be changed with the current version; stale and empty changes are refused', async (t) => {
  const { app, newCustomer, call } = await setup(t);
  const customer = (await newCustomer()).body.customer;
  const other = (await newCustomer({ name: 'Ravi Kumar', mobile: '9000000002' })).body.customer;

  const changed = await call('PATCH', `/api/customers/${customer.id}`, { expectedVersion: 1, name: 'Asha V.', address: 'New address', mobile: '+91 98765 11111' });
  assert.equal(changed.status, 200);
  assert.deepEqual([changed.body.customer.name, changed.body.customer.mobile, changed.body.customer.version], ['Asha V.', '9876511111', 2]);
  const audit = await app.db('audit_logs').where({ action: 'customer_updated', record_id: customer.id }).first();
  assert.equal(JSON.parse(audit.previous_values).name, 'Asha Verma');
  assert.equal(JSON.parse(audit.new_values).mobile, '9876511111');

  const stale = await call('PATCH', `/api/customers/${customer.id}`, { expectedVersion: 1, name: 'Late' });
  assert.deepEqual([stale.status, stale.body.code, stale.body.current.name], [409, 'CUSTOMER_CHANGED', 'Asha V.']);
  assert.equal((await call('PATCH', `/api/customers/${customer.id}`, { expectedVersion: 2, name: 'Asha V.' })).status, 400, 'nothing changed');
  assert.equal((await call('PATCH', `/api/customers/${customer.id}`, { expectedVersion: 2, mobile: 'bad' })).status, 400);

  const duplicate = await call('PATCH', `/api/customers/${customer.id}`, { expectedVersion: 2, mobile: '9000000002' });
  assert.deepEqual([duplicate.status, duplicate.body.code], [409, 'DUPLICATE_MOBILE']);
  assert.equal((await call('PATCH', `/api/customers/${customer.id}`, { expectedVersion: 2, mobile: '9000000002', allowDuplicateMobile: true })).status, 200);
  assert.ok(other);

  const cleared = await call('PATCH', `/api/customers/${customer.id}`, { expectedVersion: 3, mobile: '', notes: '' });
  assert.equal(cleared.body.customer.mobile, null);
});

test('a customer is switched off, never deleted, and still has their records', async (t) => {
  const { app, newCustomer, call } = await setup(t);
  const customer = (await newCustomer()).body.customer;
  await app.addInvoice(customer.id);

  const off = await call('PATCH', `/api/customers/${customer.id}`, { expectedVersion: 1, isActive: false });
  assert.equal(off.body.customer.isActive, false);
  assert.equal((await call('GET', '/api/customers')).body.customers.length, 0);
  assert.equal((await call('GET', '/api/customers?includeInactive=true')).body.customers.length, 1);
  assert.equal((await call('GET', `/api/customers/${customer.id}`)).body.invoices.length, 1);
  await assert.rejects(app.db('customers').where({ id: customer.id }).del(), /cannot be deleted/);

  const on = await call('PATCH', `/api/customers/${customer.id}`, { expectedVersion: 2, isActive: true });
  assert.equal(on.body.customer.isActive, true);
});

test('the profile gathers purchases, orders, payments, old gold and the balance from the real records', async (t) => {
  const { app, newCustomer, call } = await setup(t);
  const customer = (await newCustomer()).body.customer;
  const empty = (await call('GET', `/api/customers/${customer.id}`)).body;
  assert.deepEqual(empty.totals, { invoiceCount: 0, invoicedPaise: 0, outstandingPaise: 0, advancesReceivedPaise: 0, orderCount: 0 });

  const order = await app.addOrder(customer.id);
  const invoice = await app.addInvoice(customer.id, { invoice_number: 'INV/2026-27/0001', order_id: order.id, invoice_date: '2026-11-26' });
  const cancelled = await app.addInvoice(customer.id, { invoice_number: 'INV/2026-27/0002', invoice_date: '2026-11-25' });
  await app.db('invoices').where({ id: cancelled.id }).update({ status: 'cancelled', cancelled_at: '2026-11-26T01:00:00.000Z', cancelled_by: app.user.id, cancel_reason: 'Entered twice', version: 2 });
  await app.addPayment({ customer_id: customer.id, order_id: order.id, purpose: 'advance', amount_paise: 500000, paid_on: '2026-11-20' });
  await app.addPayment({ customer_id: customer.id, invoice_id: invoice.id, amount_paise: 1000000, paid_on: '2026-11-26' });
  await app.db('old_gold_exchanges').insert({
    ...app.base(), customer_id: customer.id, exchange_kind: 'exchange', exchange_date: '2026-11-26', metal_type_id: app.gold.id, purity_id: app.purity22.id,
    gross_weight_mg: 10000, stone_weight_mg: 0, net_weight_mg: 10000, rate_per_gram_paise: 700000, valuation_paise: 7000000, deduction_paise: 100000, final_value_paise: 6900000,
  });

  const { body } = await call('GET', `/api/customers/${customer.id}`);
  assert.deepEqual(body.totals, { invoiceCount: 1, invoicedPaise: 3310000, outstandingPaise: 2310000, advancesReceivedPaise: 500000, orderCount: 1 });
  assert.deepEqual(body.invoices.map((i) => [i.number, i.status, i.balancePaise]), [['INV/2026-27/0001', 'issued', 2310000], ['INV/2026-27/0002', 'cancelled', 3310000]]);
  assert.equal(body.orders[0].status, 'new');
  assert.deepEqual(body.payments.map((p) => [p.purpose, p.amountPaise]), [['payment', 1000000], ['advance', 500000]]);
  assert.deepEqual(body.oldGold.map((o) => [o.kind, o.metal, o.netWeightMg, o.finalValuePaise]), [['exchange', 'Gold 22K', 10000, 6900000]]);
});
