const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const ExcelJS = require('exceljs');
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
  const call = (method, url, body, { computer = true } = {}) => app.api(method, url, { token, deviceKey: computer ? device.key : undefined, body });
  const category = (await call('GET', '/api/categories')).body.categories[0];
  const newItem = async () => (await call('POST', '/api/items', {
    idempotencyKey: randomUUID(), name: 'Plain ring', categoryId: category.id, metalCode: 'gold', purity: '22K', grossWeightMg: 5000, purchaseCostPaise: 3000000,
  })).body.item;
  const categories = (await call('GET', '/api/expenses/categories')).body.categories;
  const spend = (name, overrides) => call('POST', '/api/expenses', {
    idempotencyKey: randomUUID(), date: '2026-11-20', categoryId: categories.find((entry) => entry.name === name).id, description: 'Shop rent', amountPaise: 2000000, method: 'bank_transfer', ...overrides,
  });
  // Raw download: the shared helper reads text, but files must be read as bytes.
  const download = async (url, { computer = true } = {}) => {
    const response = await fetch(`${app.baseUrl}${url}`, { headers: { authorization: `Bearer ${token}`, ...(computer ? { 'x-device-key': device.key } : {}) } });
    return { status: response.status, type: response.headers.get('content-type'), disposition: response.headers.get('content-disposition'), bytes: Buffer.from(await response.arrayBuffer()) };
  };
  return { app, customer, call, download, newItem, spend, category };
}

// The words in an uncompressed PDF are stored as hexadecimal text; this reads them back.
const pdfText = (buffer) => [...buffer.toString('latin1').matchAll(/<([0-9a-f]+)>/g)].map((match) => Buffer.from(match[1], 'hex').toString('latin1')).join('');

async function sheetOf(bytes) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  return workbook.worksheets[0];
}

// The shop's month of business: a sale with a part payment, expenses, an order with an advance,
// and old gold taken in.
async function busyShop(t) {
  const world = await setup(t);
  const { call, customer, newItem, spend } = world;
  const ring = await newItem();
  await newItem();
  const invoice = (await call('POST', '/api/invoices', {
    idempotencyKey: randomUUID(), customerId: customer.id, lines: [{ kind: 'item', itemId: ring.id, making: { method: 'percentage', value: 1200 } }], receivedPaise: 1000000, paymentMethod: 'cash',
  })).body.invoice;
  assert.equal(invoice.totalPaise, 4060280);
  await spend('Rent');
  await spend('Electricity', { date: '2026-11-21', description: 'Electricity bill', amountPaise: 350000, method: 'upi' });
  await spend('Rent', { date: '2026-10-15', description: '=SUM(A1:A9)', amountPaise: 1900000 });
  const order = await call('POST', '/api/orders', {
    idempotencyKey: randomUUID(), customerId: customer.id, expectedDeliveryDate: '2026-12-20', advance: { amountPaise: 500000, method: 'upi', reference: 'UPI-5' },
    items: [
      { description: 'Bridal necklace', metalCode: 'gold', purity: '22K', expectedWeightMg: 5000, making: { method: 'fixed', value: 74750 }, priceType: 'fixed', amountPaise: 3700000 },
      { description: 'Earrings', metalCode: 'gold', purity: '22K', expectedWeightMg: 2000, making: { method: 'percentage', value: 1200 }, priceType: 'estimated', amountPaise: 1700000 },
    ],
  });
  assert.equal(order.status, 201);
  const exchange = await call('POST', '/api/old-gold', { idempotencyKey: randomUUID(), customerId: customer.id, kind: 'exchange', metalCode: 'gold', purity: '22K', grossWeightMg: 10000, stoneWeightMg: 0 });
  assert.equal(exchange.status, 201);
  return { ...world, invoice };
}

const PERIOD = 'from=2026-11-01&to=2026-11-30';
// Audit rows are stamped with the real time (not the test clock), so the audit period is wide.
const WIDE = 'from=2026-11-01&to=2099-12-31';
const REPORTS = ['sales', 'profit-loss', 'stock-items', 'stock-weight', 'expenses', 'customer-dues', 'payments', 'old-gold', 'orders', 'audit'];

test('the sales report lists issued invoices with exact totals', async (t) => {
  const { call, invoice } = await busyShop(t);
  const table = (await call('GET', `/api/reports/table/sales?${PERIOD}`)).body;

  assert.equal(table.title, 'Sales');
  assert.equal(table.subtitle, '1 Nov 2026 to 30 Nov 2026');
  assert.equal(table.rows.length, 1);
  assert.equal(table.rows[0].number, invoice.number);
  assert.equal(table.rows[0].total, 4060280);
  assert.equal(table.rows[0].balance, 3060280);
  assert.deepEqual(table.display[0].slice(0, 3), [invoice.number, '27 Nov 2026', 'Asha Verma']);
  assert.equal(table.display[0][7], '40,602.80');
  assert.equal(table.totals.total, 4060280);
  assert.equal(table.totalsDisplay[7], '40,602.80');
  assert.equal((await call('GET', '/api/reports/table/sales?from=2026-10-01&to=2026-10-31')).body.rows.length, 0);
});

test('profit and loss lines match the profit and loss figures', async (t) => {
  const { call } = await busyShop(t);
  const figures = (await call('GET', `/api/reports/profit-loss?${PERIOD}`)).body;
  const table = (await call('GET', `/api/reports/table/profit-loss?${PERIOD}`)).body;

  const amount = (label) => table.rows.find((row) => row.label.startsWith(label)).amount;
  assert.equal(amount('Sales'), figures.sales.revenuePaise);
  assert.equal(amount('Cost of the goods sold'), 3000000);
  assert.equal(amount('Gross profit'), 4060280 - 3000000);
  assert.equal(amount('Expense: Rent'), 2000000);
  assert.equal(amount('Expenses'), 2350000);
  assert.equal(amount('Net loss'), 1060280 - 2350000, 'a loss keeps its minus sign');
  assert.equal(table.display[table.display.length - 1][1], '-12,897.20');
  assert.deepEqual(table.bold.filter(Boolean).length, 2);
});

test('stock reports show pieces and weights from the saved stock', async (t) => {
  const { call } = await busyShop(t);
  const items = (await call('GET', '/api/reports/table/stock-items')).body;
  assert.equal(items.rows.length, 1, 'the sold ring is not in stock');
  assert.deepEqual(items.display[0].slice(0, 2), [items.rows[0].code, 'Plain ring']);
  assert.equal(items.display[0][7], '5.000');
  assert.equal(items.totals.cost, 3000000);

  const weight = (await call('GET', '/api/reports/table/stock-weight')).body;
  const gold = weight.rows.find((row) => row.metal === 'Gold' && row.purity === '22K');
  assert.deepEqual([gold.pieces, gold.itemWeight, gold.total, gold.cost], [1, 5000, 5000, 3000000]);
});

test('expense reports can be a list, or added up by day, month or year', async (t) => {
  const { call } = await busyShop(t);
  const range = 'from=2026-10-01&to=2026-11-30';
  const detail = (await call('GET', `/api/reports/table/expenses?${range}`)).body;
  assert.deepEqual(detail.rows.map((row) => row.amount), [1900000, 2000000, 350000]);
  assert.equal(detail.totals.amount, 4250000);
  assert.equal(detail.rows[2].method, 'upi');

  const month = (await call('GET', `/api/reports/table/expenses?${range}&group=month`)).body;
  assert.deepEqual(month.display, [['Oct 2026', '1', '19,000.00'], ['Nov 2026', '2', '23,500.00']]);
  const day = (await call('GET', `/api/reports/table/expenses?${range}&group=day`)).body;
  assert.deepEqual(day.display.map((row) => row[0]), ['15 Oct 2026', '20 Nov 2026', '21 Nov 2026']);
  const year = (await call('GET', `/api/reports/table/expenses?${range}&group=year`)).body;
  assert.deepEqual(year.display, [['2026', '3', '42,500.00']]);
  assert.equal(year.totals.amount, 4250000);

  assert.equal((await call('GET', `/api/reports/table/expenses?${range}&group=week`)).status, 400);
});

test('customer dues, payments, old gold and orders agree with the saved records', async (t) => {
  const { app, call } = await busyShop(t);

  const dues = (await call('GET', '/api/reports/table/customer-dues')).body;
  assert.deepEqual(dues.display, [['Asha Verma', '9876543210', '1', '27 Nov 2026', '30,602.80']]);
  assert.equal(dues.totals.balance, 3060280);

  const payments = (await call('GET', `/api/reports/table/payments?${PERIOD}`)).body;
  const received = await app.db('payments').where({ direction: 'in' }).sum({ n: 'amount_paise' }).first();
  assert.equal(payments.rows.length, 2, 'the invoice payment and the order advance');
  assert.equal(payments.totals.amount, received.n);
  assert.deepEqual(payments.rows.map((row) => row.direction), ['Received', 'Received']);

  const oldGold = (await call('GET', `/api/reports/table/old-gold?${PERIOD}`)).body;
  const saved = await app.db('old_gold_exchanges').first();
  assert.equal(oldGold.rows.length, 1);
  assert.deepEqual([oldGold.rows[0].net, oldGold.rows[0].valuation, oldGold.rows[0].final, oldGold.rows[0].kind], [saved.net_weight_mg, saved.valuation_paise, saved.final_value_paise, 'Exchange']);
  assert.equal(oldGold.display[0][6], '10.000');

  const orders = (await call('GET', `/api/reports/table/orders?${PERIOD}`)).body;
  assert.equal(orders.rows.length, 1);
  assert.deepEqual([orders.rows[0].items, orders.rows[0].value, orders.rows[0].advance, orders.rows[0].status], [2, 5400000, 500000, 'New']);
});

test('the audit report holds the same entries as the audit history', async (t) => {
  const { app, call } = await busyShop(t);
  const history = (await call('GET', '/api/audit?limit=500')).body;
  const table = (await call('GET', `/api/reports/table/audit?${WIDE}`)).body;
  assert.equal(table.rows.length, history.total);
  assert.equal(table.rows[0].at <= table.rows[table.rows.length - 1].at, true, 'oldest first');
  const byModule = (await call('GET', `/api/reports/table/audit?${WIDE}&module=invoices`)).body;
  assert.ok(byModule.rows.length >= 1 && byModule.rows.every((row) => row.area === 'invoices'));
  void app;
});

test('every report downloads as Excel and as PDF with exactly the numbers on the screen', async (t) => {
  const { call, download } = await busyShop(t);

  for (const key of REPORTS) {
    const query = key === 'expenses' ? `${PERIOD}&group=detail` : key === 'audit' ? WIDE : PERIOD;
    const table = (await call('GET', `/api/reports/table/${key}?${query}`)).body;
    assert.ok(table.rows.length > 0, `${key} has data to compare`);

    const xlsx = await download(`/api/reports/table/${key}/xlsx?${query}`);
    assert.equal(xlsx.status, 200, key);
    assert.equal(xlsx.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    assert.match(xlsx.disposition, new RegExp(`${key}\\.xlsx`));
    const sheet = await sheetOf(xlsx.bytes);
    assert.deepEqual(sheet.getRow(4).values.slice(1), table.columns.map((column) => column.title), `${key}: headings`);

    table.rows.forEach((row, index) => {
      table.columns.forEach((column, position) => {
        const cell = sheet.getRow(5 + index).getCell(position + 1).value;
        const raw = row[column.key];
        const where = `${key} row ${index + 1} ${column.key}`;
        if (raw === null || raw === undefined || raw === '') assert.equal(cell, null, where);
        else if (column.type === 'money') assert.equal(Math.round(cell * 100), raw, where);
        else if (column.type === 'weight') assert.equal(Math.round(cell * 1000), raw, where);
        else if (column.type === 'int') assert.equal(cell, raw, where);
        else if (column.type === 'date') assert.equal(cell instanceof Date ? cell.toISOString().slice(0, 10) : cell, raw, where);
        else assert.equal(cell, table.display[index][position], where);
      });
    });
    if (table.totals) {
      const totalRow = sheet.getRow(5 + table.rows.length);
      table.columns.forEach((column, position) => {
        const raw = table.totals[column.key];
        const cell = totalRow.getCell(position + 1).value;
        if (typeof raw === 'number' && column.type === 'money') assert.equal(Math.round(cell * 100), raw, `${key} totals ${column.key}`);
      });
    }

    const pdf = await download(`/api/reports/table/${key}/pdf?${query}`);
    assert.equal(pdf.status, 200, key);
    assert.equal(pdf.type, 'application/pdf');
    assert.equal(pdf.bytes.subarray(0, 5).toString(), '%PDF-');
    const text = pdfText(pdf.bytes);
    assert.ok(text.includes(table.title) && text.includes(table.subtitle), `${key}: title`);
    for (const cells of [...table.display, ...(table.totalsDisplay ? [table.totalsDisplay] : [])]) {
      for (const shown of cells) {
        // Very long text wraps over several lines in the PDF; its first words are checked instead.
        const check = shown.length > 40 ? shown.slice(0, 20) : shown;
        assert.ok(text.includes(check), `${key}: the PDF should show "${check}"`);
      }
    }
  }
});

test('text that looks like a spreadsheet formula is stored as plain text', async (t) => {
  const { call, download } = await busyShop(t);
  const xlsx = await download('/api/reports/table/expenses/xlsx?from=2026-10-01&to=2026-10-31');
  const cell = (await sheetOf(xlsx.bytes)).getRow(5).getCell(3);
  assert.equal(cell.type, ExcelJS.ValueType.String);
  assert.equal(cell.value, '=SUM(A1:A9)');
  void call;
});

test('exporting a report is recorded in the audit history', async (t) => {
  const { app, download } = await busyShop(t);
  await download(`/api/reports/table/sales/pdf?${PERIOD}`);
  await download(`/api/reports/table/expenses/xlsx?${PERIOD}&group=month`);

  const rows = await app.db('audit_logs').where({ action: 'report_exported' }).orderByRaw('rowid');
  assert.equal(rows.length, 2);
  assert.deepEqual(JSON.parse(rows[0].new_values), { report: 'sales', format: 'pdf', rows: 1, from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(JSON.parse(rows[1].new_values).group, 'month');
  assert.equal(rows[0].user_name, 'Priya Sharma');
});

test('reports are for signed-in approved computers, and bad requests are refused', async (t) => {
  const { app, call, download } = await busyShop(t);

  for (const key of REPORTS) {
    assert.equal((await app.api('GET', `/api/reports/table/${key}`)).status, 401, `${key} needs a sign-in`);
    assert.equal((await call('GET', `/api/reports/table/${key}`, undefined, { computer: false })).status, 403, `${key} needs an approved computer`);
    assert.equal((await download(`/api/reports/table/${key}/xlsx`, { computer: false })).status, 403);
    assert.equal((await download(`/api/reports/table/${key}/pdf`, { computer: false })).status, 403);
  }
  assert.equal((await call('GET', '/api/reports/table/nothing')).status, 404);
  assert.equal((await download('/api/reports/table/sales/docx')).status, 400);
  assert.equal((await call('GET', '/api/reports/table/sales?from=2026-11-30&to=2026-11-01')).status, 400);
  assert.equal((await call('GET', '/api/reports/table/sales?from=2026-13-01')).status, 400);
  assert.equal((await call('GET', '/api/reports/table/..%2Fsecrets')).status, 400);
  assert.equal(await app.db('audit_logs').where({ action: 'report_exported' }).count({ n: '*' }).first().then((row) => row.n), 0, 'refused downloads are not exported');
});
