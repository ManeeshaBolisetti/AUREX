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
  const newItem = async () => (await call('POST', '/api/items', {
    idempotencyKey: randomUUID(), name: 'Plain ring', categoryId: category.id, metalCode: 'gold', purity: '22K', grossWeightMg: 5000, purchaseCostPaise: 3000000,
  })).body.item;
  const newPool = async () => {
    const pool = (await call('POST', '/api/stock/pools', { name: 'Silver bulk', metalCode: 'silver', purity: '925' })).body.pool;
    await call('POST', `/api/stock/pools/${pool.id}/movements`, { idempotencyKey: randomUUID(), expectedVersion: 1, type: 'add', weightMg: 20000, costPaise: 120000, reason: 'Bought' });
    return pool;
  };
  const sell = (lines, overrides) => call('POST', '/api/invoices', { idempotencyKey: randomUUID(), customerId: customer.id, lines, ...overrides });
  const ringLine = (item) => ({ kind: 'item', itemId: item.id, making: { method: 'percentage', value: 1200 } });

  const categories = (await call('GET', '/api/expenses/categories')).body.categories;
  const categoryId = (name) => categories.find((entry) => entry.name === name).id;
  const spend = (overrides) => call('POST', '/api/expenses', { idempotencyKey: randomUUID(), date: '2026-11-20', categoryId: categoryId('Rent'), description: 'Shop rent', amountPaise: 2000000, method: 'bank_transfer', ...overrides });
  return { app, user, device, customer, call, newItem, newPool, sell, ringLine, spend, categoryId };
}

test('profit and loss is worked out from the saved sales, costs and expenses', async (t) => {
  const { app, call, newItem, newPool, sell, ringLine, spend, categoryId, customer } = await setup(t);
  const pool = await newPool();

  // Invoice 1: a ring (cost Rs. 30,000.00) and 10 g from the silver pool (average cost Rs. 6.00 a gram).
  const first = (await sell([ringLine(await newItem()), { kind: 'pool', poolId: pool.id, weightMg: 10000, making: { method: 'per_gram', value: 500 } }], { receivedPaise: 1000000, paymentMethod: 'cash' })).body.invoice;
  assert.equal(first.totalPaise, 4155280);
  // Invoice 2: a made-to-order line. It has no recorded cost.
  const second = (await sell([{ kind: 'custom', description: 'Repair', metalCode: 'gold', purity: '22K', grossWeightMg: 1000, making: { method: 'fixed', value: 0 } }])).body.invoice;
  assert.equal(second.totalPaise, 725050);
  // Invoice 3 is cancelled: its sale and cost must not count.
  const third = (await sell([ringLine(await newItem())])).body.invoice;
  assert.equal((await call('POST', `/api/invoices/${third.id}/cancel`, { reason: 'Wrong ring' })).status, 200);
  // Invoice from last month: outside the November period.
  await app.addInvoice(customer.id, { invoice_date: '2026-10-30' });

  await spend();
  await spend({ description: 'Electricity bill', categoryId: categoryId('Electricity'), amountPaise: 350000 });
  const wrong = (await spend({ description: 'Typed twice', categoryId: categoryId('Transport'), amountPaise: 100000 })).body.expense;
  assert.equal((await call('POST', `/api/expenses/${wrong.id}/cancel`, { expectedVersion: wrong.version, reason: 'Entered twice' })).status, 200);
  await spend({ date: '2026-10-15', description: 'October rent', amountPaise: 1900000 });

  const report = (await call('GET', '/api/reports/profit-loss?from=2026-11-01&to=2026-11-27')).body;
  assert.deepEqual([report.from, report.to], ['2026-11-01', '2026-11-27']);
  assert.deepEqual(report.sales, {
    invoiceCount: 2, itemsTotalPaise: 4880330, discountPaise: 0, otherChargesPaise: 0, taxPaise: 0, revenuePaise: 4880330, oldGoldCreditPaise: 0, advanceAppliedPaise: 0,
  });
  assert.equal(report.costOfGoodsPaise, 3000000 + 60000, 'ring cost + half of the silver pool cost; the cancelled sale is not counted');
  assert.equal(report.grossProfitPaise, 4880330 - 3060000);
  assert.equal(report.grossMarginBp, 3730, '1,820,330 / 4,880,330 = 37.2993%');
  assert.deepEqual(report.expenses, { totalPaise: 2350000, byCategory: [{ category: 'Rent', amountPaise: 2000000, count: 1 }, { category: 'Electricity', amountPaise: 350000, count: 1 }] });
  assert.equal(report.netProfitPaise, 1820330 - 2350000, 'a loss is shown as a negative number');
  assert.deepEqual(report.cash, { receivedFromCustomersPaise: 1000000, paidToCustomersPaise: 0, paidToSuppliersPaise: 0, expensesPaise: 2350000, netPaise: -1350000 });
  assert.deepEqual(report.receivables, { invoicedPaise: 4880330, stillToReceivePaise: 3155280 + 725050 });
  assert.deepEqual(report.withoutCost, { lineCount: 1, valuePaise: 725050 });
  assert.deepEqual(report.invoices.map((row) => [row.number, row.revenuePaise, row.costPaise, row.profitPaise, row.hasUncostedLines]), [
    ['INV/2026-27/0001', 4155280, 3060000, 1095280, false],
    ['INV/2026-27/0002', 725050, 0, 725050, true],
  ]);

  const october = (await call('GET', '/api/reports/profit-loss?from=2026-10-01&to=2026-10-31')).body;
  assert.deepEqual([october.sales.invoiceCount, october.sales.revenuePaise, october.costOfGoodsPaise, october.expenses.totalPaise, october.netProfitPaise], [1, 3310000, 0, 1900000, 1410000]);

  const empty = (await call('GET', '/api/reports/profit-loss?from=2026-01-01&to=2026-01-31')).body;
  assert.deepEqual([empty.sales.revenuePaise, empty.grossProfitPaise, empty.grossMarginBp, empty.netProfitPaise, empty.invoices.length], [0, 0, null, 0, 0]);
});

test('a discount reduces the sales figure, and refunds and supplier payments are in the cash view', async (t) => {
  const { call, newItem, sell, ringLine } = await setup(t);
  const invoice = (await sell([ringLine(await newItem())], { discount: { kind: 'amount', value: 60280 }, receivedPaise: 2000000, paymentMethod: 'upi' })).body.invoice;
  assert.equal(invoice.totalPaise, 4000000);

  const refund = await call('POST', '/api/payments', { idempotencyKey: randomUUID(), kind: 'refund', invoiceId: invoice.id, amountPaise: 300000, method: 'cash' });
  assert.equal(refund.status, 201);
  const supplier = (await call('POST', '/api/suppliers', { idempotencyKey: randomUUID(), name: 'Gold Traders' })).body.supplier;
  assert.equal((await call('POST', '/api/payments', { idempotencyKey: randomUUID(), kind: 'supplier_payment', supplierId: supplier.id, amountPaise: 500000, method: 'bank_transfer' })).status, 201);

  const report = (await call('GET', '/api/reports/profit-loss?from=2026-11-27&to=2026-11-27')).body;
  assert.deepEqual([report.sales.itemsTotalPaise, report.sales.discountPaise, report.sales.revenuePaise], [4060280, 60280, 4000000]);
  assert.equal(report.grossProfitPaise, 1000000);
  assert.deepEqual(report.cash, { receivedFromCustomersPaise: 2000000, paidToCustomersPaise: 300000, paidToSuppliersPaise: 500000, expensesPaise: 0, netPaise: 1200000 });
  assert.equal(report.receivables.stillToReceivePaise, 4000000 - 2000000 + 300000);
});

test('the period defaults to this month, and a wrong period is refused', async (t) => {
  const { call } = await setup(t);
  const report = (await call('GET', '/api/reports/profit-loss')).body;
  assert.deepEqual([report.from, report.to], ['2026-11-01', '2026-11-27']);
  assert.equal((await call('GET', '/api/reports/profit-loss?from=2026-11-28&to=2026-11-01')).status, 400);
  assert.equal((await call('GET', '/api/reports/profit-loss?from=yesterday')).status, 400);
});

test('reports and expenses are for approved shop computers that are signed in', async (t) => {
  const { call, spend } = await setup(t);
  for (const [method, url, body] of [['GET', '/api/reports/profit-loss'], ['GET', '/api/expenses'], ['GET', '/api/expenses/categories'], ['POST', '/api/expenses', { idempotencyKey: randomUUID() }]]) {
    assert.equal((await call(method, url, body, { computer: false })).status, 403, `${method} ${url} needs the shop computer`);
    assert.equal((await call(method, url, body, { withToken: false })).status, 401, `${method} ${url} needs a sign-in`);
  }
  assert.equal((await spend()).status, 201);
});

test('an expense is saved once, with an audit row', async (t) => {
  const { app, call, spend, user, categoryId } = await setup(t);
  const body = { idempotencyKey: randomUUID(), date: '2026-11-20', categoryId: categoryId('Rent'), description: 'Shop rent', amountPaise: 2000000, method: 'upi', notes: 'November' };
  const original = await call('POST', '/api/expenses', body);
  const retry = await call('POST', '/api/expenses', body);
  assert.deepEqual([original.status, retry.status, retry.body.replayed, retry.body.expense.id], [201, 200, true, original.body.expense.id]);
  assert.equal((await app.db('expenses').count({ n: '*' }).first()).n, 1);
  assert.deepEqual(
    [original.body.expense.date, original.body.expense.category, original.body.expense.amountPaise, original.body.expense.method, original.body.expense.status, original.body.expense.createdBy, original.body.expense.version],
    ['2026-11-20', 'Rent', 2000000, 'upi', 'active', 'Priya Sharma', 1],
  );
  assert.equal((await call('POST', '/api/expenses', { ...body, amountPaise: 1 })).body.code, 'IDEMPOTENCY_KEY_REUSED');

  const audit = await app.db('audit_logs').where({ action: 'expense_recorded', record_id: original.body.expense.id }).first();
  assert.equal(audit.user_id, user.id);
  assert.equal(JSON.parse(audit.new_values).amountPaise, 2000000);

  await spend({ date: '2026-11-05', description: 'Tea', categoryId: categoryId('Other'), amountPaise: 15050 });
  const listed = (await call('GET', '/api/expenses?from=2026-11-01&to=2026-11-30')).body;
  assert.deepEqual(listed.expenses.map((row) => row.description), ['Shop rent', 'Tea'], 'newest first');
  assert.equal(listed.totalPaise, 2015050);
  assert.equal((await call('GET', `/api/expenses?categoryId=${categoryId('Other')}`)).body.totalPaise, 15050);
});

test('a bad expense is refused and nothing is saved', async (t) => {
  const { app, call, spend, categoryId } = await setup(t);
  const inactive = (await call('GET', '/api/expenses/categories')).body.categories.find((row) => row.name === 'Packaging');
  assert.equal((await call('PATCH', `/api/expenses/categories/${inactive.id}`, { expectedVersion: inactive.version, isActive: false })).status, 200);

  for (const [change, status, code] of [
    [{ amountPaise: 0 }, 400],
    [{ amountPaise: 10.5 }, 400],
    [{ amountPaise: -5 }, 400],
    [{ description: '   ' }, 400],
    [{ method: 'cheque' }, 400],
    [{ date: '2026-11-28' }, 400],
    [{ date: '27-11-2026' }, 400],
    [{ categoryId: randomUUID() }, 404],
    [{ categoryId: inactive.id }, 409, 'CATEGORY_INACTIVE'],
    [{ categoryId: 'rent' }, 400],
  ]) {
    const answer = await spend(change);
    assert.equal(answer.status, status, JSON.stringify(change));
    if (code) assert.equal(answer.body.code, code);
  }
  assert.equal((await app.db('expenses').count({ n: '*' }).first()).n, 0);
  assert.equal((await spend({ categoryId: categoryId('Rent') })).status, 201);
});

test('an expense is cancelled with a reason and kept, never deleted or changed in the database', async (t) => {
  const { app, call, spend } = await setup(t);
  const expense = (await spend({ notes: 'November' })).body.expense;
  const url = `/api/expenses/${expense.id}/cancel`;

  assert.equal((await call('POST', url, { expectedVersion: 1, reason: '  ' })).status, 400);
  assert.equal((await call('POST', url, { expectedVersion: 7, reason: 'Wrong' })).status, 409);
  const cancelled = await call('POST', url, { expectedVersion: 1, reason: 'Entered twice' });
  assert.equal(cancelled.status, 200);
  assert.deepEqual([cancelled.body.expense.status, cancelled.body.expense.version, cancelled.body.expense.notes], ['cancelled', 2, 'November | Cancelled: Entered twice']);
  assert.equal((await call('POST', url, { expectedVersion: 2, reason: 'Again' })).body.code, 'ALREADY_CANCELLED');

  assert.equal((await call('GET', '/api/expenses')).body.expenses.length, 0, 'hidden from the normal list');
  assert.equal((await call('GET', '/api/expenses?includeCancelled=true')).body.expenses.length, 1);
  assert.equal((await call('GET', '/api/expenses?includeCancelled=true')).body.totalPaise, 0, 'cancelled money is not in the total');
  assert.equal((await app.db('audit_logs').where({ action: 'expense_cancelled', record_id: expense.id }).first()) !== undefined, true);

  await assert.rejects(() => app.db('expenses').where({ id: expense.id }).del(), /delete|cannot/i, 'the database refuses to delete it');
  await assert.rejects(() => app.db('expenses').where({ id: expense.id }).update({ amount_paise: 5 }), /version/i, 'a change must raise the version by one');
});

test('expense categories: added once, switched off but never deleted', async (t) => {
  const { app, call } = await setup(t);
  const added = await call('POST', '/api/expenses/categories', { name: 'Insurance' });
  assert.equal(added.status, 201);
  assert.equal((await call('POST', '/api/expenses/categories', { name: 'insurance' })).body.code, 'DUPLICATE_NAME');
  assert.equal((await call('POST', '/api/expenses/categories', { name: '  ' })).status, 400);

  const { category } = added.body;
  assert.equal((await call('PATCH', `/api/expenses/categories/${category.id}`, { expectedVersion: 9, isActive: false })).status, 409);
  assert.equal((await call('PATCH', `/api/expenses/categories/${category.id}`, { expectedVersion: 1, isActive: true })).status, 400, 'nothing to change');
  const off = await call('PATCH', `/api/expenses/categories/${category.id}`, { expectedVersion: 1, isActive: false });
  assert.deepEqual([off.body.category.isActive, off.body.category.version], [false, 2]);
  assert.equal((await call('GET', '/api/expenses/categories')).body.categories.some((row) => row.id === category.id), false);
  assert.equal((await call('GET', '/api/expenses/categories?includeInactive=true')).body.categories.some((row) => row.id === category.id), true);
  assert.equal((await app.db('audit_logs').where({ module: 'expenses', action: 'expense_category_created' }).count({ n: '*' }).first()).n, 1);
});
