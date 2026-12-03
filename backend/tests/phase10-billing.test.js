const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { startApp } = require('./helpers/app');
const { addRate } = require('../src/services/rates');
const { computeLine, computeTotals, fiscalYear, makingCharge, metalValue } = require('../src/services/pricing');
const { formatRupeesIndian } = require('../src/utils/money');

test('metal value, making charge and discount round half up, once each', () => {
  // 1 mg at Rs. 5.00 per gram is exactly half a paisa: it rounds up. Just under half rounds down.
  assert.equal(metalValue(1, 500), 1);
  assert.equal(metalValue(1, 499), 0);
  assert.equal(metalValue(5123, 725055), Math.floor((2 * 5123 * 725055 + 1000) / 2000), '5.123 g at Rs. 7,250.55');
  assert.equal(makingCharge('percentage', 1250, 5000, 1005), 126, '12.5% of 10.05 = 1.25625 rupees -> 125.625 paise -> 126');
  assert.equal(makingCharge('per_gram', 3333, 1500, 0), 5000, '1.5 g at 33.33 per gram = 49.995 -> 50.00');
  assert.equal(makingCharge('fixed', 50000, 1500, 900000), 50000);
  assert.deepEqual(computeLine({ netWeightMg: 5000, ratePerGramPaise: 725050, makingMethod: 'percentage', makingValue: 1200 }), { metalValuePaise: 3625250, makingChargePaise: 435030, lineTotalPaise: 4060280 });

  assert.deepEqual(computeTotals([1000050], { kind: 'percent', value: 500 }, 0), { itemsTotalPaise: 1000050, discountPaise: 50003, otherChargesPaise: 0, taxAmountPaise: 0, totalPaise: 950047 }, '5% of 10000.50 = 500.025 -> 500.03');
  assert.equal(computeTotals([100], { kind: 'amount', value: 30 }, 5).totalPaise, 75);
  assert.equal(computeTotals([100], undefined).totalPaise, 100);
  assert.throws(() => makingCharge('mystery', 1, 1, 1));
});

test('the financial year runs from April to March', () => {
  assert.equal(fiscalYear('2026-04-01'), '2026-27');
  assert.equal(fiscalYear('2027-03-31'), '2026-27');
  assert.equal(fiscalYear('2026-03-31'), '2025-26');
  assert.equal(fiscalYear('2026-11-27'), '2026-27');
  assert.equal(fiscalYear('2099-12-31'), '2099-00');
  assert.equal(formatRupeesIndian(1234567890), '1,23,45,678.90');
  assert.equal(formatRupeesIndian(5), '0.05');
});

async function setup(t) {
  const app = await startApp(t);
  const user = await app.addUser({ username: 'priya', displayName: 'Priya Sharma' });
  const session = { token: await app.signIn('priya', user.password) };
  const device = await app.addDevice();
  const customer = await app.addCustomer({ name: 'Asha Verma', mobile: '9876543210' });
  const actor = await app.db('users').where({ id: user.id }).first();
  await addRate(app.db, actor, { metalCode: 'gold', purity: '22K', ratePerGramPaise: 725050, effectiveDate: '2026-11-27' });
  await addRate(app.db, actor, { metalCode: 'silver', purity: '925', ratePerGramPaise: 9000, effectiveDate: '2026-11-26' });

  const call = (method, url, body, { computer = true, withToken = true } = {}) => app.api(method, url, { token: withToken ? session.token : undefined, deviceKey: computer ? device.key : undefined, body });
  // After the test moves the clock a long way, the old sign-in has expired: sign in again.
  const signInAgain = async () => { session.token = await app.signIn('priya', user.password); };
  const category = (await call('GET', '/api/categories')).body.categories[0];
  const newItem = async (overrides) => (await call('POST', '/api/items', {
    idempotencyKey: randomUUID(), name: 'Plain ring', categoryId: category.id, metalCode: 'gold', purity: '22K',
    grossWeightMg: 5000, purchaseCostPaise: 3000000, ...overrides,
  })).body.item;
  const newPool = async () => {
    const pool = (await call('POST', '/api/stock/pools', { name: 'Silver bulk', metalCode: 'silver', purity: '925' })).body.pool;
    await call('POST', `/api/stock/pools/${pool.id}/movements`, { idempotencyKey: randomUUID(), expectedVersion: 1, type: 'add', weightMg: 20000, costPaise: 120000, reason: 'Bought' });
    return pool;
  };
  const invoiceBody = (lines, overrides) => ({ idempotencyKey: randomUUID(), customerId: customer.id, lines, ...overrides });
  const sell = (lines, overrides) => call('POST', '/api/invoices', invoiceBody(lines, overrides));
  const itemLine = (item, overrides) => ({ kind: 'item', itemId: item.id, making: { method: 'percentage', value: 1200 }, ...overrides });
  return { app, user, token: session.token, device, customer, call, newItem, newPool, sell, itemLine, invoiceBody, actor, signInAgain };
}

test('previewing an invoice works out every figure and changes nothing', async (t) => {
  const { app, call, newItem, newPool, itemLine } = await setup(t);
  const ring = await newItem();
  const pool = await newPool();
  const body = {
    lines: [
      itemLine(ring),
      { kind: 'pool', poolId: pool.id, weightMg: 10000, making: { method: 'per_gram', value: 500 } },
      { kind: 'custom', description: 'Made to order pendant', metalCode: 'gold', purity: '18K', grossWeightMg: 2000, stoneWeightMg: 500, ratePerGramPaise: 600000, making: { method: 'fixed', value: 50000 } },
    ],
    discount: { kind: 'percent', value: 500 },
    otherChargesPaise: 10000,
  };
  const preview = await call('POST', '/api/invoices/preview', body);
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.body.lines.map((line) => [line.lineNo, line.kind, line.netWeightMg, line.ratePerGramPaise, line.rateSource, line.rateDate, line.metalValuePaise, line.makingChargePaise, line.lineTotalPaise]), [
    [1, 'item', 5000, 725050, 'saved', '2026-11-27', 3625250, 435030, 4060280],
    [2, 'pool', 10000, 9000, 'saved', '2026-11-26', 90000, 5000, 95000],
    [3, 'custom', 1500, 600000, 'entered', '2026-11-27', 900000, 50000, 950000],
  ]);
  assert.deepEqual(preview.body.totals, { itemsTotalPaise: 5105280, discountPaise: 255264, otherChargesPaise: 10000, taxAmountPaise: 0, totalPaise: 4860016 });

  assert.equal((await app.db('invoices').count({ n: '*' }).first()).n, 0);
  assert.equal((await app.db('items').where({ id: ring.id }).first()).status, 'available');
  assert.equal((await app.db('document_sequences').where({ kind: 'invoice' }).first()).next_number, 1, 'no number is used up');

  assert.equal((await call('POST', '/api/invoices/preview', body, { computer: false })).status, 403);
});

test('issuing an invoice takes stock out, records the payment and the audit trail', async (t) => {
  const { app, call, newItem, newPool, sell, itemLine, user } = await setup(t);
  const ring = await newItem();
  const pool = await newPool();
  const answer = await sell([
    itemLine(ring),
    { kind: 'pool', poolId: pool.id, weightMg: 10000, making: { method: 'per_gram', value: 500 } },
    { kind: 'custom', description: 'Made to order pendant', metalCode: 'gold', purity: '18K', grossWeightMg: 2000, stoneWeightMg: 500, ratePerGramPaise: 600000, making: { method: 'fixed', value: 50000 } },
  ], { discount: { kind: 'percent', value: 500 }, otherChargesPaise: 10000, receivedPaise: 1000000, paymentMethod: 'upi', paymentReference: 'UPI-123', notes: 'Wedding set' });

  assert.equal(answer.status, 201);
  const { invoice, lines, payments } = answer.body;
  assert.equal(invoice.number, 'INV/2026-27/0001');
  assert.equal(invoice.date, '2026-11-27');
  assert.deepEqual([invoice.itemsTotalPaise, invoice.discountPaise, invoice.otherChargesPaise, invoice.taxAmountPaise, invoice.totalPaise, invoice.receivedPaise, invoice.balancePaise], [5105280, 255264, 10000, 0, 4860016, 1000000, 3860016]);
  assert.deepEqual([invoice.customer.name, invoice.status, invoice.createdBy, invoice.notes], ['Asha Verma', 'issued', 'Priya Sharma', 'Wedding set']);
  assert.deepEqual(lines.map((line) => [line.code, line.description, line.metal, line.purity, line.grossWeightMg, line.stoneWeightMg, line.netWeightMg, line.makingMethod, line.makingRateValue]), [
    ['GLD-000001', 'Plain ring', 'Gold', '22K', 5000, 0, 5000, 'percentage', 1200],
    [null, 'Silver bulk (by weight)', 'Silver', '925', 10000, 0, 10000, 'per_gram', 500],
    [null, 'Made to order pendant', 'Gold', '18K', 2000, 500, 1500, 'fixed', 50000],
  ]);
  assert.deepEqual(payments.map((payment) => [payment.method, payment.amountPaise, payment.reference]), [['upi', 1000000, 'UPI-123']]);

  const item = await app.db('items').where({ id: ring.id }).first();
  assert.deepEqual([item.status, item.version], ['sold', 2]);
  const sale = await app.db('stock_movements').where({ item_id: ring.id, movement_type: 'sell' }).first();
  assert.deepEqual([sale.weight_change_mg, sale.cost_change_paise, sale.reference_type, sale.reference_id], [-5000, -3000000, 'invoice', invoice.id]);
  const poolRow = await app.db('stock_pools').where({ id: pool.id }).first();
  assert.deepEqual([poolRow.current_weight_mg, poolRow.total_cost_paise], [10000, 60000], 'half of the 20 g left, with half of its cost');
  const poolSale = await app.db('stock_movements').where({ stock_pool_id: pool.id, movement_type: 'sell' }).first();
  assert.equal(poolSale.cost_change_paise, -60000);

  const audit = await app.db('audit_logs').where({ action: 'invoice_issued', record_id: invoice.id }).first();
  assert.equal(audit.user_id, user.id);
  assert.equal(JSON.parse(audit.new_values).totalPaise, 4860016);
  assert.equal((await call('GET', `/api/stock/summary`)).body.items.length, 0, 'the ring is no longer in stock');

  const second = await sell([{ kind: 'custom', description: 'Repair', metalCode: 'gold', purity: '22K', grossWeightMg: 1000, making: { method: 'fixed', value: 0 } }]);
  assert.equal(second.body.invoice.number, 'INV/2026-27/0002');
  assert.deepEqual([second.body.invoice.receivedPaise, second.body.invoice.balancePaise], [0, 725050]);
});

test('sending the same invoice again saves it once, with one number', async (t) => {
  const { app, newItem, sell, itemLine, invoiceBody, call } = await setup(t);
  const ring = await newItem();
  const body = invoiceBody([itemLine(ring)], { receivedPaise: 100000, paymentMethod: 'cash' });

  const original = await call('POST', '/api/invoices', body);
  const retry = await call('POST', '/api/invoices', body);
  assert.deepEqual([original.status, retry.status, retry.body.replayed], [201, 200, true]);
  assert.equal(retry.body.invoice.id, original.body.invoice.id);
  assert.equal((await app.db('invoices').count({ n: '*' }).first()).n, 1);
  assert.equal((await app.db('payments').count({ n: '*' }).first()).n, 1, 'the money is counted once');
  assert.equal((await app.db('stock_movements').where({ item_id: ring.id, movement_type: 'sell' }).count({ n: '*' }).first()).n, 1);

  const reused = await call('POST', '/api/invoices', { ...body, customerId: randomUUID() });
  assert.deepEqual([reused.status, reused.body.code], [409, 'IDEMPOTENCY_KEY_REUSED']);

  // Two copies at the same moment: one invoice only.
  const ring2 = await newItem({ name: 'Second ring' });
  const body2 = invoiceBody([itemLine(ring2)]);
  const both = await Promise.all([call('POST', '/api/invoices', body2), call('POST', '/api/invoices', body2)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 201]);
  assert.equal((await app.db('invoices').count({ n: '*' }).first()).n, 2);
  assert.ok(sell);
});

test('a bad invoice is refused and nothing changes: no stock, no payment, no number used', async (t) => {
  const { app, call, newItem, newPool, sell, itemLine, customer, invoiceBody } = await setup(t);
  const ring = await newItem();
  const sold = await newItem({ name: 'Already sold' });
  await app.db('items').where({ id: sold.id }).update({ status: 'sold', version: 2 });
  const pool = await newPool();
  const custom = { kind: 'custom', description: 'Repair', metalCode: 'gold', purity: '22K', grossWeightMg: 1000, making: { method: 'fixed', value: 0 } };

  const refused = [
    [[itemLine(sold)], {}, 409, 'ITEM_NOT_AVAILABLE'],
    [[itemLine(ring), itemLine(ring)], {}, 400],
    [[{ ...custom, metalCode: 'gold', purity: '14K' }], {}, 400, 'NO_RATE'],
    [[{ kind: 'pool', poolId: pool.id, weightMg: 25000, making: { method: 'fixed', value: 0 } }], {}, 409, 'NOT_ENOUGH_STOCK'],
    [[itemLine(ring)], { discount: { kind: 'amount', value: 99999999 } }, 400],
    [[itemLine(ring)], { discount: { kind: 'percent', value: 10001 } }, 400],
    [[itemLine(ring)], { receivedPaise: 99999999, paymentMethod: 'cash' }, 400],
    [[itemLine(ring)], { receivedPaise: 1000 }, 400],
    [[itemLine(ring)], { customerId: randomUUID() }, 404],
    [[itemLine({ id: randomUUID() })], {}, 404],
    [[], {}, 400],
    [[{ ...custom, stoneWeightMg: 1000 }], {}, 400],
    [[{ ...itemLine(ring), making: { method: 'mystery', value: 1 } }], {}, 400],
    [[{ ...itemLine(ring), making: { method: 'fixed', value: 1.5 } }], {}, 400],
    [[{ ...itemLine(ring), ratePerGramPaise: 0 }], {}, 400],
    [[itemLine(ring)], { otherChargesPaise: -1 }, 400],
    [[itemLine(ring)], { idempotencyKey: 'x' }, 400],
  ];
  for (const [lines, extra, status, code] of refused) {
    const answer = await sell(lines, extra);
    assert.equal(answer.status, status, JSON.stringify([lines, extra]));
    if (code) assert.equal(answer.body.code, code);
  }
  assert.equal((await call('POST', '/api/invoices', invoiceBody([itemLine(ring)]), { computer: false })).status, 403, 'computer only');
  assert.equal((await call('POST', '/api/invoices', invoiceBody([itemLine(ring)]), { withToken: false })).status, 401);

  assert.equal((await app.db('invoices').count({ n: '*' }).first()).n, 0);
  assert.equal((await app.db('payments').count({ n: '*' }).first()).n, 0);
  assert.equal((await app.db('items').where({ id: ring.id }).first()).status, 'available');
  assert.equal((await app.db('stock_pools').where({ id: pool.id }).first()).current_weight_mg, 20000);
  const first = await sell([itemLine(ring)]);
  assert.equal(first.body.invoice.number, 'INV/2026-27/0001', 'failed attempts did not use up a number');
  assert.ok(customer);
});

test('the invoice number starts again at 0001 in a new financial year', async (t) => {
  const { app, sell, newItem, itemLine, signInAgain } = await setup(t);
  const numbers = [];
  for (const when of ['2027-03-31T10:00:00.000Z', '2027-04-02T10:00:00.000Z', '2027-04-03T10:00:00.000Z']) {
    app.time.now = new Date(when);
    await signInAgain();
    const answer = await sell([itemLine(await newItem())]);
    numbers.push(answer.body.invoice.number);
  }
  assert.deepEqual(numbers, ['INV/2026-27/0001', 'INV/2027-28/0001', 'INV/2027-28/0002']);
});

test('cancelling an invoice puts the stock back and keeps the invoice on record', async (t) => {
  const { app, call, newItem, newPool, sell, itemLine, user } = await setup(t);
  const ring = await newItem();
  const pool = await newPool();
  const issued = (await sell([itemLine(ring), { kind: 'pool', poolId: pool.id, weightMg: 10000, making: { method: 'fixed', value: 0 } }])).body.invoice;

  assert.equal((await call('POST', `/api/invoices/${issued.id}/cancel`, { reason: '  ' })).status, 400);
  assert.equal((await call('POST', `/api/invoices/${issued.id}/cancel`, { reason: 'Wrong customer' }, { computer: false })).status, 403);
  const cancelled = await call('POST', `/api/invoices/${issued.id}/cancel`, { reason: 'Wrong customer' });
  assert.equal(cancelled.status, 200);
  assert.deepEqual([cancelled.body.invoice.status, cancelled.body.invoice.cancelReason, cancelled.body.invoice.cancelledBy], ['cancelled', 'Wrong customer', 'Priya Sharma']);

  assert.equal((await app.db('items').where({ id: ring.id }).first()).status, 'available');
  const poolRow = await app.db('stock_pools').where({ id: pool.id }).first();
  assert.deepEqual([poolRow.current_weight_mg, poolRow.total_cost_paise], [20000, 120000]);
  const movements = await app.db('stock_movements').where({ reference_id: issued.id }).orderByRaw('rowid');
  assert.deepEqual(movements.map((m) => m.movement_type), ['sell', 'sell', 'reversal', 'reversal'], 'the sale rows stay; opposite rows are added');
  const audit = await app.db('audit_logs').where({ action: 'invoice_cancelled', record_id: issued.id }).first();
  assert.equal(audit.user_id, user.id);

  assert.equal((await call('POST', `/api/invoices/${issued.id}/cancel`, { reason: 'Again' })).status, 409);
  assert.equal((await call('GET', `/api/invoices/${issued.id}`)).body.invoice.status, 'cancelled');
  await assert.rejects(app.db('invoices').where({ id: issued.id }).update({ total_paise: 1, items_total_paise: 1, version: 3 }), /cannot be changed|cannot be reopened/);
  assert.equal((await sell([itemLine(ring)])).status, 201, 'the ring can be sold again');
});

test('an invoice that has received money cannot be cancelled until the money is refunded', async (t) => {
  const { app, call, newItem, sell, itemLine } = await setup(t);
  const ring = await newItem();
  const issued = (await sell([itemLine(ring)], { receivedPaise: 100000, paymentMethod: 'cash' })).body.invoice;

  const refused = await call('POST', `/api/invoices/${issued.id}/cancel`, { reason: 'Customer changed mind' });
  assert.deepEqual([refused.status, refused.body.code], [409, 'HAS_PAYMENTS']);
  assert.match(refused.body.error, /Rs\. 1,000\.00/);
  assert.equal((await app.db('items').where({ id: ring.id }).first()).status, 'sold');
  assert.equal((await call('GET', `/api/invoices/${issued.id}`)).body.invoice.status, 'issued');
});

test('estimates change no stock, can be made for walk-ins, and become invoices', async (t) => {
  const { app, call, newItem, sell, itemLine, customer } = await setup(t);
  const ring = await newItem();
  const body = { idempotencyKey: randomUUID(), lines: [itemLine(ring), { kind: 'custom', description: 'Chain', metalCode: 'gold', purity: '22K', grossWeightMg: 3000, making: { method: 'per_gram', value: 20000 } }], discount: { kind: 'amount', value: 10000 }, notes: 'Valid for a week' };

  const walkIn = await call('POST', '/api/estimates', body);
  assert.equal(walkIn.status, 201);
  const estimate = walkIn.body.estimate;
  assert.deepEqual([estimate.number, estimate.status, estimate.customerId, estimate.totalPaise], ['EST-000001', 'issued', null, 4060280 + 2175150 + 60000 - 10000]);
  assert.deepEqual(walkIn.body.lines.map((line) => [line.description, line.metalCode, line.purity, line.weightMg, line.lineTotalPaise]), [['GLD-000001 Plain ring', 'GOLD', '22K', 5000, 4060280], ['Chain', 'GOLD', '22K', 3000, 2235150]]);
  assert.equal((await app.db('items').where({ id: ring.id }).first()).status, 'available');
  assert.equal((await app.db('stock_movements').where({ item_id: ring.id }).count({ n: '*' }).first()).n, 1, 'only the original adding');

  assert.equal((await call('POST', '/api/estimates', body)).status, 200, 'a retry does not make a second estimate');
  assert.equal((await app.db('estimates').count({ n: '*' }).first()).n, 1);
  const named = await call('POST', '/api/estimates', { ...body, idempotencyKey: randomUUID(), customerId: customer.id });
  assert.deepEqual([named.body.estimate.number, named.body.estimate.customerName], ['EST-000002', 'Asha Verma']);

  const invoice = await sell([itemLine(ring)], { estimateId: estimate.id });
  assert.equal(invoice.status, 201);
  assert.equal(invoice.body.invoice.estimateNumber, 'EST-000001');
  assert.equal((await call('GET', `/api/estimates/${estimate.id}`)).body.estimate.status, 'converted');
  const again = await sell([itemLine(await newItem({ name: 'Another' }))], { estimateId: estimate.id });
  assert.deepEqual([again.status, again.body.code], [409, 'ESTIMATE_NOT_OPEN']);

  await call('POST', `/api/invoices/${invoice.body.invoice.id}/cancel`, { reason: 'Customer wanted a different ring' });
  assert.equal((await call('GET', `/api/estimates/${estimate.id}`)).body.estimate.status, 'issued', 'the estimate can be used again');

  const cancelled = await call('POST', `/api/estimates/${named.body.estimate.id}/cancel`, { reason: 'Price changed' });
  assert.equal(cancelled.body.estimate.status, 'cancelled');
  assert.equal((await call('POST', `/api/estimates/${named.body.estimate.id}/cancel`, { reason: 'Again' })).status, 409);
  assert.equal((await call('POST', '/api/estimates', { ...body, idempotencyKey: randomUUID(), customerId: randomUUID() })).status, 404);
  assert.equal((await call('POST', '/api/estimates', body, { computer: false })).status, 403);
});

test('invoices and estimates can be listed, searched and read by the phone, but not changed', async (t) => {
  const { app, call, newItem, sell, itemLine } = await setup(t);
  const other = await app.addCustomer({ name: 'Ravi Kumar', mobile: '9000000001' });
  const first = (await sell([itemLine(await newItem())], { receivedPaise: 50000, paymentMethod: 'cash' })).body.invoice;
  const second = (await sell([itemLine(await newItem({ name: 'Ring 2' }))], { customerId: other.id })).body.invoice;
  await call('POST', `/api/invoices/${second.id}/cancel`, { reason: 'Test' });
  await call('POST', '/api/estimates', { idempotencyKey: randomUUID(), lines: [{ kind: 'custom', description: 'Chain', metalCode: 'gold', purity: '22K', grossWeightMg: 1000, making: { method: 'fixed', value: 0 } }] });

  const phone = (url) => call('GET', url, undefined, { computer: false });
  assert.deepEqual((await phone('/api/invoices')).body.invoices.map((i) => [i.number, i.status, i.customerName]), [['INV/2026-27/0002', 'cancelled', 'Ravi Kumar'], ['INV/2026-27/0001', 'issued', 'Asha Verma']]);
  assert.deepEqual((await phone('/api/invoices?status=issued')).body.invoices.map((i) => i.number), ['INV/2026-27/0001']);
  assert.deepEqual((await phone('/api/invoices?search=ravi')).body.invoices.map((i) => i.number), ['INV/2026-27/0002']);
  assert.deepEqual((await phone('/api/invoices?search=0001')).body.invoices.map((i) => i.number), ['INV/2026-27/0001']);
  assert.deepEqual((await phone(`/api/invoices?customerId=${other.id}`)).body.invoices.length, 1);
  assert.equal((await phone(`/api/invoices/${first.id}`)).body.invoice.receivedPaise, 50000);
  assert.equal((await phone('/api/estimates')).body.estimates[0].number, 'EST-000001');
  assert.equal((await phone('/api/invoices/not-an-id')).status, 400);
  assert.equal((await phone(`/api/invoices/${randomUUID()}`)).status, 404);
  assert.equal((await call('GET', '/api/invoices', undefined, { withToken: false })).status, 401);
});

// The words in an uncompressed PDF are stored as hexadecimal text; this reads them back. The
// random file id at the very end is left out, because it is different every time.
function pdfText(buffer) {
  const text = [...buffer.toString('latin1').matchAll(/<([0-9a-f]+)>/g)].map((match) => Buffer.from(match[1], 'hex').toString('latin1')).join('');
  const end = text.lastIndexOf('business.');
  return end === -1 ? text : text.slice(0, end + 'business.'.length);
}

test('the PDF is made from the saved invoice every time and is not stored', async (t) => {
  const { app, call, newItem, sell, itemLine } = await setup(t);
  const issued = (await sell([itemLine(await newItem())], { receivedPaise: 1000000, paymentMethod: 'upi', notes: 'Thank you' })).body.invoice;

  const response = await fetch(`${app.baseUrl}/api/invoices/${issued.id}/pdf`, { headers: { authorization: `Bearer ${(await app.signIn('priya', 'correct horse battery'))}` } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.match(response.headers.get('content-disposition'), /INV-2026-27-0001\.pdf/);
  const buffer = Buffer.from(await response.arrayBuffer());
  assert.equal(buffer.subarray(0, 5).toString(), '%PDF-');
  const text = pdfText(buffer);
  for (const expected of ['INV/2026-27/0001', 'Asha Verma', 'GLD-000001', '40,602.80', 'Balance due', '30,602.80', 'Thank you']) {
    assert.ok(text.includes(expected), `the PDF should contain "${expected}"`);
  }
  assert.ok(!text.includes('CANCELLED'));

  const again = Buffer.from(await (await fetch(`${app.baseUrl}/api/invoices/${issued.id}/pdf`, { headers: { authorization: `Bearer ${(await app.signIn('priya', 'correct horse battery'))}` } })).arrayBuffer());
  assert.equal(pdfText(again), text, 'the same invoice gives the same document');

  const other = (await sell([itemLine(await newItem({ name: 'Ring 2' }))])).body.invoice;
  await call('POST', `/api/invoices/${other.id}/cancel`, { reason: 'Test' });
  const cancelledPdf = await fetch(`${app.baseUrl}/api/invoices/${other.id}/pdf`, { headers: { authorization: `Bearer ${(await app.signIn('priya', 'correct horse battery'))}` } });
  assert.ok(pdfText(Buffer.from(await cancelledPdf.arrayBuffer())).includes('CANCELLED'));

  assert.equal((await fetch(`${app.baseUrl}/api/invoices/${issued.id}/pdf`)).status, 401);
  assert.equal((await call('GET', `/api/invoices/${randomUUID()}/pdf`)).status, 404);
});
