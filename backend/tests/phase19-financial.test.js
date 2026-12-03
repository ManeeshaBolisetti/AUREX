const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { startApp } = require('./helpers/app');
const { addRate } = require('../src/services/rates');
const { metalValue, makingCharge, computeLine, computeTotals } = require('../src/services/pricing');

// A small random-number generator that gives the same numbers every run, so a failure can be repeated.
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The shop's rounding rule written a different way from the code under test, with exact whole
// numbers: divide, and round up when the remainder is half or more.
function referenceDivide(numerator, denominator) {
  const top = BigInt(numerator);
  const bottom = BigInt(denominator);
  const whole = top / bottom;
  return Number(2n * (top % bottom) >= bottom ? whole + 1n : whole);
}
const referenceLine = (mg, rate, method, value) => {
  const metal = referenceDivide(BigInt(mg) * BigInt(rate), 1000);
  const making = method === 'percentage' ? referenceDivide(BigInt(metal) * BigInt(value), 10000) : method === 'per_gram' ? referenceDivide(BigInt(mg) * BigInt(value), 1000) : value;
  return { metalValuePaise: metal, makingChargePaise: making, lineTotalPaise: metal + making };
};

test('every price is rounded once, half up, exactly as an independent calculation says', () => {
  const random = seeded(2026);
  const pick = (max) => 1 + Math.floor(random() * max);
  const methods = ['percentage', 'per_gram', 'fixed'];

  for (let n = 0; n < 4000; n += 1) {
    const mg = n % 7 === 0 ? pick(99_999_999) : pick(200_000);
    const rate = n % 11 === 0 ? pick(999_999_999) : pick(2_000_000);
    const method = methods[n % 3];
    const value = method === 'percentage' ? pick(5000) : method === 'per_gram' ? pick(100_000) : pick(5_000_000);
    assert.deepEqual(computeLine({ netWeightMg: mg, ratePerGramPaise: rate, makingMethod: method, makingValue: value }), referenceLine(mg, rate, method, value), `${mg} mg at ${rate} with ${method} ${value}`);
  }

  // Exactly half a paisa always rounds up; just below half rounds down (checked at many weights).
  for (let mg = 1; mg <= 999; mg += 7) {
    const rate = 500; // Rs. 5.00 a gram: 1 mg is exactly half a paisa
    assert.equal(metalValue(mg, rate), referenceDivide(mg * rate, 1000));
    assert.equal(metalValue(mg * 2 + 1, 500) * 1, referenceDivide((mg * 2 + 1) * 500, 1000));
  }
  assert.equal(metalValue(1, 500), 1);
  assert.equal(metalValue(1, 499), 0);
  assert.equal(makingCharge('percentage', 5000, 0, 1), 1, '50% of 1 paisa is half a paisa: rounds up');
});

test('discounts and totals follow the rule, and the total is always the sum of the rounded parts', () => {
  const random = seeded(7);
  for (let n = 0; n < 2000; n += 1) {
    const lines = Array.from({ length: 1 + Math.floor(random() * 5) }, () => 1 + Math.floor(random() * 90_000_000));
    const items = lines.reduce((sum, amount) => sum + amount, 0);
    const other = Math.floor(random() * 100_000);
    const percent = Math.floor(random() * 10001);
    const byPercent = computeTotals(lines, { kind: 'percent', value: percent }, other);
    assert.equal(byPercent.discountPaise, referenceDivide(BigInt(items) * BigInt(percent), 10000));
    assert.equal(byPercent.totalPaise, items - byPercent.discountPaise + other);
    const byAmount = computeTotals(lines, { kind: 'amount', value: 1234 }, other);
    assert.equal(byAmount.totalPaise, items - 1234 + other);
    assert.equal(byPercent.itemsTotalPaise, items);
  }
});

test('the phone estimate and the backend invoice give exactly the same amounts', async () => {
  const { calculateEstimate } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'mobile', 'src', 'calc', 'estimate.js')).href);
  const random = seeded(99);
  const cases = [];
  for (let n = 0; n < 1500; n += 1) cases.push({ mg: 1 + Math.floor(random() * 300_000), rate: 100 + Math.floor(random() * 2_000_000), making: Math.floor(random() * 4000), discount: Math.floor(random() * 3000) });

  for (const { mg, rate, making, discount } of cases) {
    const phone = calculateEstimate({
      weightText: `${Math.floor(mg / 1000)}.${String(mg % 1000).padStart(3, '0')}`,
      enteredRateText: `${Math.floor(rate / 100)}.${String(rate % 100).padStart(2, '0')}`,
      saved: null,
      makingPercentText: `${Math.floor(making / 100)}.${String(making % 100).padStart(2, '0')}`,
      discountKind: 'percent',
      discountText: `${Math.floor(discount / 100)}.${String(discount % 100).padStart(2, '0')}`,
    });
    assert.equal(phone.ok, true, JSON.stringify(phone));

    const line = computeLine({ netWeightMg: mg, ratePerGramPaise: rate, makingMethod: 'percentage', makingValue: making });
    const totals = computeTotals([line.lineTotalPaise], { kind: 'percent', value: discount }, 0);
    assert.deepEqual(
      [phone.result.metalValue, phone.result.makingCharge, phone.result.subtotal, phone.result.discount, phone.result.total],
      [line.metalValuePaise, line.makingChargePaise, line.lineTotalPaise, totals.discountPaise, totals.totalPaise],
      `${mg} mg at ${rate}, making ${making}, discount ${discount}`,
    );
  }
});

// ---- A busy shop, then the books must balance ----

async function busyShop(t, seed) {
  const random = seeded(seed);
  const app = await startApp(t);
  const priya = await app.addUser({ username: 'priya', displayName: 'Priya Sharma' });
  const rohan = await app.addUser({ username: 'rohan', displayName: 'Rohan Das' });
  const pcOne = await app.addDevice('Counter 1');
  const pcTwo = await app.addDevice('Counter 2');
  const sessions = [
    { token: await app.signIn('priya', priya.password), deviceKey: pcOne.key },
    { token: await app.signIn('rohan', rohan.password), deviceKey: pcTwo.key },
  ];
  const actor = await app.db('users').where({ id: priya.id }).first();
  await addRate(app.db, actor, { metalCode: 'gold', purity: '22K', ratePerGramPaise: 725050, effectiveDate: '2026-11-27' });
  await addRate(app.db, actor, { metalCode: 'silver', purity: '925', ratePerGramPaise: 9000, effectiveDate: '2026-11-27' });
  const customers = [await app.addCustomer({ name: 'Asha Verma' }), await app.addCustomer({ name: 'Bhavna Rao', mobile: '9000000002' }), await app.addCustomer({ name: 'Chetan Iyer', mobile: '9000000003' })];

  const serverErrors = [];
  const call = async (method, url, body) => {
    const answer = await app.api(method, url, { ...sessions[Math.floor(random() * 2)], body });
    if (answer.status >= 500) serverErrors.push(`${method} ${url} ${answer.status} ${answer.text}`);
    return answer;
  };
  const between = (low, high) => low + Math.floor(random() * (high - low + 1));
  const oneOf = (list) => list[Math.floor(random() * list.length)];

  const category = (await call('GET', '/api/categories')).body.categories[0];
  const expenseCategories = (await call('GET', '/api/expenses/categories')).body.categories;
  const pool = (await call('POST', '/api/stock/pools', { name: 'Silver bulk', metalCode: 'silver', purity: '925' })).body.pool;
  let poolVersion = pool.version;
  const addToPool = await call('POST', `/api/stock/pools/${pool.id}/movements`, { idempotencyKey: randomUUID(), expectedVersion: poolVersion, type: 'add', weightMg: 500_000, costPaise: 3_000_000, reason: 'Bought' });
  assert.equal(addToPool.status, 201);

  const items = [];
  const invoices = [];
  const orders = [];

  for (let step = 0; step < 90; step += 1) {
    const action = oneOf(['item', 'item', 'sell', 'sell', 'sellPool', 'pay', 'pay', 'refund', 'cancel', 'expense', 'order', 'oldGold', 'poolAdd']);
    if (action === 'item') {
      const grossMg = between(2000, 40_000);
      const made = await call('POST', '/api/items', { idempotencyKey: randomUUID(), name: `Piece ${step}`, categoryId: category.id, metalCode: 'gold', purity: '22K', grossWeightMg: grossMg, stoneWeightMg: between(0, 300), purchaseCostPaise: between(100_000, 9_000_000) });
      if (made.status === 201) items.push(made.body.item);
    } else if (action === 'sell' && items.length > 0) {
      const item = items.splice(between(0, items.length - 1), 1)[0];
      const method = oneOf(['percentage', 'per_gram', 'fixed']);
      const value = method === 'percentage' ? between(0, 2500) : method === 'per_gram' ? between(0, 90_000) : between(0, 400_000);
      const discount = oneOf([undefined, { kind: 'percent', value: between(0, 1000) }, { kind: 'amount', value: between(0, 5000) }]);
      const sale = await call('POST', '/api/invoices', {
        idempotencyKey: randomUUID(), customerId: oneOf(customers).id, lines: [{ kind: 'item', itemId: item.id, making: { method, value } }], ...(discount ? { discount } : {}),
        ...(random() < 0.5 ? { receivedPaise: between(1, 200_000), paymentMethod: 'cash' } : {}),
      });
      if (sale.status === 201) invoices.push(sale.body.invoice);
    } else if (action === 'sellPool') {
      const sale = await call('POST', '/api/invoices', {
        idempotencyKey: randomUUID(), customerId: oneOf(customers).id, lines: [{ kind: 'pool', poolId: pool.id, weightMg: between(1, 40_000), making: { method: 'per_gram', value: between(0, 1000) } }],
      });
      if (sale.status === 201) invoices.push(sale.body.invoice);
    } else if (action === 'pay' && invoices.length > 0) {
      await call('POST', '/api/payments', { idempotencyKey: randomUUID(), kind: 'invoice_payment', invoiceId: oneOf(invoices).id, amountPaise: between(1, 900_000), method: oneOf(['cash', 'upi']) });
    } else if (action === 'refund' && invoices.length > 0) {
      await call('POST', '/api/payments', { idempotencyKey: randomUUID(), kind: 'refund', invoiceId: oneOf(invoices).id, amountPaise: between(1, 300_000), method: 'cash' });
    } else if (action === 'cancel' && invoices.length > 0) {
      const invoice = invoices.splice(between(0, invoices.length - 1), 1)[0];
      await call('POST', `/api/invoices/${invoice.id}/cancel`, { reason: 'Test cancel' });
    } else if (action === 'expense') {
      await call('POST', '/api/expenses', { idempotencyKey: randomUUID(), date: `2026-11-${String(between(1, 27)).padStart(2, '0')}`, categoryId: oneOf(expenseCategories).id, description: `Expense ${step}`, amountPaise: between(100, 500_000), method: oneOf(['cash', 'upi', 'bank_transfer']) });
    } else if (action === 'order') {
      const order = await call('POST', '/api/orders', {
        idempotencyKey: randomUUID(), customerId: oneOf(customers).id,
        items: [{ description: 'Custom piece', metalCode: 'gold', purity: '22K', expectedWeightMg: between(1000, 20_000), making: { method: 'fixed', value: between(1000, 90_000) }, priceType: 'fixed', amountPaise: between(500_000, 4_000_000) }],
        ...(random() < 0.6 ? { advance: { amountPaise: between(1, 400_000), method: 'upi' } } : {}),
      });
      if (order.status === 201) orders.push(order.body.order);
    } else if (action === 'oldGold') {
      await call('POST', '/api/old-gold', { idempotencyKey: randomUUID(), customerId: oneOf(customers).id, kind: oneOf(['exchange', 'cash_purchase']), metalCode: 'gold', purity: oneOf(['22K', '18K']), grossWeightMg: between(1000, 30_000), stoneWeightMg: between(0, 500) });
    } else if (action === 'poolAdd') {
      const current = (await call('GET', `/api/stock/pools/${pool.id}`)).body.pool;
      await call('POST', `/api/stock/pools/${pool.id}/movements`, { idempotencyKey: randomUUID(), expectedVersion: current.version, type: 'add', weightMg: between(1000, 50_000), costPaise: between(1000, 400_000), reason: 'Bought' });
    }
  }
  return { app, sessions, serverErrors, pool, call };
}

const moneyColumn = /(_paise|_mg|_bp|_per_gram_paise)$/;

for (const seed of [11, 2026]) {
  test(`after a busy day (random shop, seed ${seed}) every figure still adds up`, async (t) => {
    const { app, sessions, serverErrors, pool } = await busyShop(t, seed);
    const db = app.db;
    assert.deepEqual(serverErrors, [], 'no request failed with a server error');
    const issuedCount = await db('invoices').where({ status: 'issued' }).count({ n: '*' }).first().then((row) => row.n);
    assert.ok(issuedCount >= 3, `the day had real sales (${issuedCount})`);

    // 1. Money, weights and rates are always whole numbers in the database.
    const tables = (await db.raw("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like 'knex_%'")).map((row) => row.name);
    for (const table of tables) {
      for (const column of (await db.raw(`pragma table_info(${table})`)).filter((entry) => moneyColumn.test(entry.name))) {
        const bad = await db(table).whereNotNull(column.name).whereRaw(`typeof(${column.name}) != 'integer'`).count({ n: '*' }).first();
        assert.equal(bad.n, 0, `${table}.${column.name} holds only whole numbers`);
      }
    }

    // 2. Each invoice adds up from its lines, and nothing is over-paid.
    const invoices = await db('invoices').select('*');
    for (const invoice of invoices) {
      const lines = await db('invoice_items').where({ invoice_id: invoice.id });
      const lineSum = lines.reduce((sum, line) => sum + line.line_total_paise, 0);
      assert.equal(invoice.items_total_paise, lineSum, `${invoice.invoice_number}: lines add up to the items total`);
      for (const line of lines) {
        assert.equal(line.line_total_paise, line.metal_value_paise + line.making_charge_paise, 'a line is metal value plus making charge');
        assert.equal(line.metal_value_paise, referenceDivide(BigInt(line.net_weight_mg) * BigInt(line.rate_per_gram_paise), 1000), 'metal value follows the rounding rule');
      }
      assert.equal(invoice.total_paise, invoice.items_total_paise - invoice.discount_paise + invoice.other_charges_paise + invoice.tax_amount_paise, `${invoice.invoice_number}: total`);
      if (invoice.status === 'issued') {
        const balance = await db('invoice_balances').where({ invoice_id: invoice.id }).first();
        assert.ok(balance.balance_paise >= 0, `${invoice.invoice_number} is never over-paid (balance ${balance.balance_paise})`);
      }
    }
    const numbers = invoices.map((invoice) => Number(invoice.invoice_number.split('/').pop())).sort((a, b) => a - b);
    assert.deepEqual(numbers, numbers.map((_, index) => index + 1), 'invoice numbers have no gaps and no repeats');

    // 3. Stock: balances equal the sum of the history, and never go below zero.
    const pools = await db('stock_pools');
    for (const row of pools) {
      const moved = await db('stock_movements').where({ stock_pool_id: row.id }).sum({ weight: 'weight_change_mg', cost: 'cost_change_paise' }).first();
      assert.equal(row.current_weight_mg, moved.weight || 0, `${row.name}: weight equals its movements`);
      assert.equal(row.total_cost_paise, moved.cost || 0, `${row.name}: cost equals its movements`);
      assert.ok(row.current_weight_mg >= 0 && row.total_cost_paise >= 0);
    }
    for (const item of await db('items')) {
      const moved = await db('stock_movements').where({ item_id: item.id }).sum({ weight: 'weight_change_mg' }).first();
      assert.equal(moved.weight || 0, item.status === 'available' ? item.net_weight_mg : 0, `item ${item.item_code} (${item.status}) matches its movements`);
    }

    // 4. Every report and the dashboard tell the same story.
    const computer = sessions[0];
    const month = 'from=2026-11-01&to=2026-11-30';
    const issued = invoices.filter((invoice) => invoice.status === 'issued');
    const revenue = issued.reduce((sum, invoice) => sum + invoice.total_paise - invoice.tax_amount_paise, 0);
    const pnl = (await app.api('GET', `/api/reports/profit-loss?${month}`, computer)).body;
    assert.equal(pnl.sales.revenuePaise, revenue, 'profit and loss counts the same sales');
    assert.equal(pnl.grossProfitPaise, pnl.sales.revenuePaise - pnl.costOfGoodsPaise);
    assert.equal(pnl.netProfitPaise, pnl.grossProfitPaise - pnl.expenses.totalPaise);
    const expenses = await db('expenses').where({ status: 'active' }).sum({ n: 'amount_paise' }).first();
    assert.equal(pnl.expenses.totalPaise, expenses.n || 0);

    const sales = (await app.api('GET', `/api/reports/table/sales?${month}`, computer)).body;
    assert.equal(sales.totals.total, issued.reduce((sum, invoice) => sum + invoice.total_paise, 0), 'the sales report adds up the same invoices');
    assert.equal(sales.rows.length, issued.length);

    const owing = (await app.api('GET', '/api/payments/outstanding', computer)).body;
    const dues = (await app.api('GET', '/api/reports/table/customer-dues', computer)).body;
    const balances = await db('invoice_balances').where({ status: 'issued' }).where('balance_paise', '>', 0).sum({ n: 'balance_paise' }).first();
    assert.equal(owing.totalPaise, balances.n || 0, 'customer dues equal the unpaid invoice balances');
    assert.equal(dues.totals.balance, owing.totalPaise);

    const paymentsReport = (await app.api('GET', `/api/reports/table/payments?${month}`, computer)).body;
    const net = await db('payments').sum({ n: db.raw("case when direction = 'in' then amount_paise else -amount_paise end") }).first();
    assert.equal(paymentsReport.totals.amount, net.n || 0, 'the payments report nets the saved payments');

    const stockReport = (await app.api('GET', '/api/reports/table/stock-weight', computer)).body;
    const silver = stockReport.rows.find((row) => row.metal === 'Silver');
    assert.equal(silver.poolWeight, (await db('stock_pools').where({ id: pool.id }).first()).current_weight_mg, 'the stock report shows the pool balance');

    // 5. Everything that was saved left a trace in the audit history, and versions are sane.
    const audited = new Set((await db('audit_logs').select('record_id')).map((row) => row.record_id));
    for (const [table, label] of [['invoices', 'invoice'], ['expenses', 'expense'], ['orders', 'order'], ['old_gold_exchanges', 'old gold entry'], ['items', 'item']]) {
      for (const row of await db(table).select('id')) assert.ok(audited.has(row.id), `a ${label} has an audit row`);
    }
    // A payment has its own audit row, unless it was taken together with its invoice or order
    // (same request code): then the audit row of that invoice or order records the amount.
    for (const payment of await db('payments').select('id', 'invoice_id', 'order_id', 'idempotency_key')) {
      if (audited.has(payment.id)) continue;
      const parent = payment.invoice_id ? await db('invoices').where({ id: payment.invoice_id }).first() : await db('orders').where({ id: payment.order_id }).first();
      assert.ok(parent && parent.idempotency_key === payment.idempotency_key && audited.has(parent.id), 'a payment is covered by an audit row');
    }
    for (const table of ['invoices', 'payments', 'items', 'orders', 'expenses', 'stock_pools']) {
      const odd = await db(table).where('version', '<', 1).count({ n: '*' }).first();
      assert.equal(odd.n, 0, `${table}: versions start at 1`);
    }
  });
}
