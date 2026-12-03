const { HttpError } = require('../utils/httpError');
const { formatGrams, formatRupeesIndian } = require('../utils/money');
const { advanceTaken } = require('./orderMoney');
const { localDate } = require('./invoices');

const MAX_ROWS = 10000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const dateText = (text) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text || '');
  return match ? `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}` : String(text || '');
};

const pad = (n) => String(n).padStart(2, '0');
// An exact moment (UTC text) shown on the PC clock, like "27 Nov 2026, 10:31".
const momentText = (iso) => {
  const date = new Date(iso);
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

// How each kind of value is written on the screen and in the PDF. The screen, the PDF and the
// Excel file all start from the same saved numbers, so they cannot disagree.
const FORMATTERS = {
  text: (value) => String(value),
  date: dateText,
  datetime: momentText,
  money: formatRupeesIndian,
  weight: formatGrams,
  int: (value) => String(value),
  percent: (bp) => `${(bp / 100).toFixed(2)}%`,
};

const formatValue = (type, value) => (value === null || value === undefined || value === '' ? '' : FORMATTERS[type](value));

const MONEY = (key, title) => ({ key, title, type: 'money' });
const TEXT = (key, title, wide) => ({ key, title, type: 'text', ...(wide ? { wide: true } : {}) });
const DATE = (key, title) => ({ key, title, type: 'date' });
const WEIGHT = (key, title) => ({ key, title, type: 'weight' });
const INT = (key, title) => ({ key, title, type: 'int' });

const KIND_NAMES = { exchange: 'Exchange', cash_purchase: 'Bought for cash', credit: 'Kept as credit' };
const STATUS_NAMES = { new: 'New', in_progress: 'In progress', ready: 'Ready', delivered: 'Delivered', cancelled: 'Cancelled' };

// Report tables. Every report is built here as plain rows of saved numbers (paise, milligrams),
// together with the text to show for each cell. The Reports screen shows this text; the PDF and
// the Excel file are made from the very same table.
function createReportTableService(db, { reports, payments, stock, audit, clock = () => new Date() }) {
  const periodOf = ({ from, to }) => {
    const today = localDate(clock());
    const first = from || `${today.slice(0, 8)}01`;
    const last = to || today;
    if (first > last) throw new HttpError(400, 'The start date must not be after the end date.');
    return { from: first, to: last };
  };
  const periodText = ({ from, to }) => `${dateText(from)} to ${dateText(to)}`;
  const tooMany = () => new HttpError(400, `This report has more than ${MAX_ROWS.toLocaleString('en-IN')} rows. Choose a shorter period.`);
  const limit = (rows) => { if (rows.length > MAX_ROWS) throw tooMany(); return rows; };

  const sum = (rows, key) => rows.reduce((total, row) => total + (row[key] || 0), 0);

  const builders = {
    async sales(params) {
      const period = periodOf(params);
      const rows = limit(await db('invoices as i').join('customers as c', 'c.id', 'i.customer_id').leftJoin('invoice_balances as b', 'b.invoice_id', 'i.id')
        .where('i.status', 'issued').whereBetween('i.invoice_date', [period.from, period.to])
        .orderBy('i.invoice_date').orderByRaw('i.rowid').limit(MAX_ROWS + 1)
        .select('i.invoice_number as number', 'i.invoice_date as date', 'c.name as customer', 'i.items_total_paise as items', 'i.discount_paise as discount',
          'i.other_charges_paise as other', 'i.tax_amount_paise as tax', 'i.total_paise as total', 'i.exchange_credit_paise as oldGold', 'i.advance_applied_paise as advance', 'b.balance_paise as balance'));
      return {
        title: 'Sales', subtitle: periodText(period),
        columns: [TEXT('number', 'Invoice'), DATE('date', 'Date'), TEXT('customer', 'Customer'), MONEY('items', 'Items total'), MONEY('discount', 'Discount'), MONEY('other', 'Other charges'),
          MONEY('tax', 'Tax'), MONEY('total', 'Total'), MONEY('oldGold', 'Old gold credit'), MONEY('advance', 'Advance used'), MONEY('balance', 'Balance due')],
        rows,
        totals: { number: 'Total', items: sum(rows, 'items'), discount: sum(rows, 'discount'), other: sum(rows, 'other'), tax: sum(rows, 'tax'), total: sum(rows, 'total'), oldGold: sum(rows, 'oldGold'), advance: sum(rows, 'advance'), balance: sum(rows, 'balance') },
        notes: [`${rows.length} issued invoice${rows.length === 1 ? '' : 's'}. Cancelled invoices are not included.`],
      };
    },

    async 'profit-loss'(params) {
      const report = await reports.profitAndLoss(params);
      const rows = [
        { label: `Sales (${report.sales.invoiceCount} invoice${report.sales.invoiceCount === 1 ? '' : 's'}, without tax)`, amount: report.sales.revenuePaise },
        { label: 'Cost of the goods sold', amount: report.costOfGoodsPaise },
        { label: 'Gross profit', amount: report.grossProfitPaise, bold: true },
        ...report.expenses.byCategory.map((row) => ({ label: `Expense: ${row.category}`, amount: row.amountPaise })),
        { label: 'Expenses', amount: report.expenses.totalPaise },
        { label: report.netProfitPaise < 0 ? 'Net loss' : 'Net profit', amount: report.netProfitPaise, bold: true },
      ];
      const notes = [];
      if (report.grossMarginBp !== null) notes.push(`Gross profit is ${formatValue('percent', report.grossMarginBp)} of sales.`);
      if (report.withoutCost.lineCount > 0) {
        notes.push(`${report.withoutCost.lineCount} made-to-order line(s) worth Rs. ${formatRupeesIndian(report.withoutCost.valuePaise)} did not come from stock, so no metal cost is recorded and the full value counts as profit.`);
      }
      return { title: 'Profit and loss', subtitle: periodText(report), columns: [TEXT('label', 'Line'), MONEY('amount', 'Amount')], rows, totals: null, notes };
    },

    async 'stock-items'() {
      const rows = limit(await db('items as i').join('metal_types as m', 'm.id', 'i.metal_type_id').join('purities as p', 'p.id', 'i.purity_id').join('categories as c', 'c.id', 'i.category_id')
        .where('i.status', 'available').orderBy([{ column: 'm.code' }, { column: 'p.fineness_per_thousand', order: 'desc' }, { column: 'i.item_code' }]).limit(MAX_ROWS + 1)
        .select('i.item_code as code', 'i.name', 'c.name as category', 'm.name as metal', 'p.name as purity', 'i.gross_weight_mg as gross', 'i.stone_weight_mg as stone', 'i.net_weight_mg as net', 'i.purchase_cost_paise as cost'));
      return {
        title: 'Stock by item', subtitle: `Pieces in stock on ${dateText(localDate(clock()))}`,
        columns: [TEXT('code', 'Code'), TEXT('name', 'Item'), TEXT('category', 'Category'), TEXT('metal', 'Metal'), TEXT('purity', 'Purity'), WEIGHT('gross', 'Gross (g)'), WEIGHT('stone', 'Stone (g)'), WEIGHT('net', 'Net (g)'), MONEY('cost', 'Cost')],
        rows,
        totals: { code: 'Total', cost: sum(rows, 'cost') },
        notes: [`${rows.length} piece${rows.length === 1 ? '' : 's'} in stock. Weights are not added up because the pieces are different metals.`],
      };
    },

    async 'stock-weight'() {
      const summary = await stock.summary();
      const byKey = new Map();
      const entry = (row) => {
        const key = `${row.metalCode}|${row.purity}`;
        if (!byKey.has(key)) byKey.set(key, { metal: row.metalName, purity: row.purity, pieces: 0, itemWeight: 0, poolWeight: 0, cost: 0 });
        return byKey.get(key);
      };
      summary.items.forEach((row) => { const e = entry(row); e.pieces += row.pieces; e.itemWeight += row.netWeightMg; e.cost += row.costPaise; });
      summary.pools.forEach((row) => { const e = entry(row); e.poolWeight += row.weightMg; e.cost += row.costPaise; });
      const rows = [...byKey.values()].map((row) => ({ ...row, total: row.itemWeight + row.poolWeight }));
      return {
        title: 'Stock by weight', subtitle: `Metal in stock on ${dateText(localDate(clock()))}`,
        columns: [TEXT('metal', 'Metal'), TEXT('purity', 'Purity'), INT('pieces', 'Pieces'), WEIGHT('itemWeight', 'Piece weight (g)'), WEIGHT('poolWeight', 'Loose metal (g)'), WEIGHT('total', 'Total (g)'), MONEY('cost', 'Cost')],
        rows,
        totals: { metal: 'Total', pieces: sum(rows, 'pieces'), cost: sum(rows, 'cost') },
        notes: ['Piece weight is the net weight of finished pieces. Loose metal is weighed metal kept in pools (including processed old gold).'],
      };
    },

    async expenses(params) {
      const period = periodOf(params);
      const group = params.group || 'detail';
      const base = () => db('expenses as e').join('expense_categories as c', 'c.id', 'e.category_id').where('e.status', 'active').whereBetween('e.expense_date', [period.from, period.to]);
      if (group === 'detail') {
        const rows = limit(await base().orderBy('e.expense_date').orderByRaw('e.rowid').limit(MAX_ROWS + 1)
          .select('e.expense_date as date', 'c.name as category', 'e.description', 'e.payment_method as method', 'e.amount_paise as amount'));
        return {
          title: 'Expenses', subtitle: periodText(period),
          columns: [DATE('date', 'Date'), TEXT('category', 'Category'), TEXT('description', 'What it was for', true), TEXT('method', 'Paid by'), MONEY('amount', 'Amount')],
          rows: rows.map((row) => ({ ...row, method: row.method.replaceAll('_', ' ') })),
          totals: { date: 'Total', amount: sum(rows, 'amount') },
          notes: ['Cancelled expenses are not included.'],
        };
      }
      const length = { day: 10, month: 7, year: 4 }[group];
      const rows = limit(await base().groupByRaw(`substr(e.expense_date, 1, ${length})`).orderByRaw(`substr(e.expense_date, 1, ${length})`)
        .select(db.raw(`substr(e.expense_date, 1, ${length}) as period`), db.raw('count(*) as count'), db.raw('sum(e.amount_paise) as amount')));
      const label = { day: 'Day', month: 'Month', year: 'Year' }[group];
      return {
        title: `Expenses by ${label.toLowerCase()}`, subtitle: periodText(period),
        columns: [group === 'day' ? DATE('period', label) : TEXT('period', label), INT('count', 'Expenses'), MONEY('amount', 'Amount')],
        rows: rows.map((row) => ({ ...row, period: group === 'month' ? `${MONTHS[Number(row.period.slice(5, 7)) - 1]} ${row.period.slice(0, 4)}` : row.period })),
        totals: { period: 'Total', count: sum(rows, 'count'), amount: sum(rows, 'amount') },
        notes: ['Cancelled expenses are not included.'],
      };
    },

    async 'customer-dues'() {
      const owing = await payments.outstanding();
      const rows = owing.customers.map((row) => ({ customer: row.name, mobile: row.mobile || '', invoices: row.invoiceCount, oldest: row.oldestInvoiceDate, balance: row.balancePaise }));
      return {
        title: 'Customer dues', subtitle: `Money still to receive on ${dateText(localDate(clock()))}`,
        columns: [TEXT('customer', 'Customer'), TEXT('mobile', 'Mobile'), INT('invoices', 'Unpaid invoices'), DATE('oldest', 'Oldest invoice'), MONEY('balance', 'Balance due')],
        rows,
        totals: { customer: 'Total', invoices: sum(rows, 'invoices'), balance: owing.totalPaise },
        notes: ['Worked out from issued invoices, advances, old gold credit and the payments received or refunded.'],
      };
    },

    async payments(params) {
      const period = periodOf(params);
      const rows = limit(await db('payments as p').leftJoin('customers as c', 'c.id', 'p.customer_id').leftJoin('suppliers as s', 's.id', 'p.supplier_id').leftJoin('invoices as i', 'i.id', 'p.invoice_id')
        .whereBetween('p.paid_on', [period.from, period.to]).orderBy('p.paid_on').orderByRaw('p.rowid').limit(MAX_ROWS + 1)
        .select('p.paid_on as date', 'p.direction', 'p.purpose', 'c.name as customer', 's.name as supplier', 'i.invoice_number as invoice', 'p.method', 'p.reference', 'p.amount_paise as amount'));
      return {
        title: 'Payments', subtitle: periodText(period),
        columns: [DATE('date', 'Date'), TEXT('direction', 'Direction'), TEXT('purpose', 'Purpose'), TEXT('who', 'Customer or supplier'), TEXT('invoice', 'Invoice'), TEXT('method', 'Paid by'), TEXT('reference', 'Reference'), MONEY('amount', 'Amount')],
        rows: rows.map((row) => ({
          date: row.date, direction: row.direction === 'in' ? 'Received' : 'Paid out',           purpose: row.purpose.replaceAll('_', ' '), who: row.customer || row.supplier || '', invoice: row.invoice || '',
                    method: row.method.replaceAll('_', ' '), reference: row.reference || '', amount: row.direction === 'in' ? row.amount : -row.amount,
        })),
        totals: { date: 'Net received', amount: rows.reduce((total, row) => total + (row.direction === 'in' ? row.amount : -row.amount), 0) },
        notes: ['Money received is positive; money paid out (refunds and supplier payments) is negative.'],
      };
    },

    async 'old-gold'(params) {
      const period = periodOf(params);
      const rows = limit(await db('old_gold_exchanges as g').join('customers as c', 'c.id', 'g.customer_id').join('metal_types as m', 'm.id', 'g.metal_type_id').join('purities as p', 'p.id', 'g.purity_id')
        .leftJoin('purities as t', 't.id', 'g.tested_purity_id').whereBetween('g.exchange_date', [period.from, period.to]).orderBy('g.exchange_date').orderByRaw('g.rowid').limit(MAX_ROWS + 1)
        .select('g.exchange_date as date', 'c.name as customer', 'g.exchange_kind as kind', 'm.name as metal', 'p.name as purity', 't.name as tested', 'g.net_weight_mg as net', 'g.rate_per_gram_paise as rate',
          'g.valuation_paise as valuation', 'g.deduction_paise as deduction', 'g.final_value_paise as final', 'g.status'));
      return {
        title: 'Old gold', subtitle: periodText(period),
        columns: [DATE('date', 'Date'), TEXT('customer', 'Customer'), TEXT('kind', 'Kind'), TEXT('metal', 'Metal'), TEXT('purity', 'Purity'), TEXT('tested', 'Tested purity'), WEIGHT('net', 'Net (g)'),
          MONEY('rate', 'Rate / g'), MONEY('valuation', 'Valuation'), MONEY('deduction', 'Deduction'), MONEY('final', 'Final value'), TEXT('status', 'Status')],
        rows: rows.map((row) => ({ ...row, kind: KIND_NAMES[row.kind] || row.kind, status: row.status.replaceAll('_', ' ') })),
        totals: { date: 'Total', valuation: sum(rows, 'valuation'), deduction: sum(rows, 'deduction'), final: sum(rows, 'final') },
        notes: ['Weights are not added up because the entries can be different metals.'],
      };
    },

    async orders(params) {
      const period = periodOf(params);
      const found = limit(await db('orders as o').join('customers as c', 'c.id', 'o.customer_id').leftJoin('order_items as oi', 'oi.order_id', 'o.id')
        .whereBetween('o.order_date', [period.from, period.to]).groupBy('o.id').orderBy('o.order_date').orderByRaw('o.rowid').limit(MAX_ROWS + 1)
        .select('o.id', 'o.order_number as number', 'o.order_date as date', 'c.name as customer', 'o.status', 'o.expected_delivery_date as expected', 'o.delivered_on as delivered',
          db.raw('count(oi.id) as items'), db.raw('coalesce(sum(oi.amount_paise), 0) as value')));
      const rows = [];
      for (const row of found) rows.push({ ...row, advance: await advanceTaken(db, row.id) });
      return {
        title: 'Orders', subtitle: periodText(period),
        columns: [TEXT('number', 'Order'), DATE('date', 'Ordered'), TEXT('customer', 'Customer'), TEXT('status', 'Status'), DATE('expected', 'Expected'), DATE('delivered', 'Delivered'), INT('items', 'Items'), MONEY('value', 'Order value'), MONEY('advance', 'Advance held')],
        rows: rows.map((row) => ({ ...row, status: STATUS_NAMES[row.status] || row.status })),
        totals: { number: 'Total', items: sum(rows, 'items'), value: sum(rows, 'value'), advance: sum(rows, 'advance') },
        notes: ['Order value adds up the prices of the order lines that have an amount. Advance held is the advance taken and not refunded.'],
      };
    },

    async audit(params) {
      const period = periodOf(params);
      const entries = limit(await audit.all({ ...params, from: period.from, to: period.to }, MAX_ROWS));
      const short = (value) => (value === null ? '' : JSON.stringify(value));
      return {
        title: 'Audit history', subtitle: periodText(period),
        columns: [{ key: 'at', title: 'When', type: 'datetime' }, TEXT('person', 'Person'), TEXT('area', 'Area'), TEXT('action', 'Action'), TEXT('record', 'Record'), TEXT('before', 'Before', true), TEXT('after', 'After', true)],
        rows: entries.map((entry) => ({ at: entry.at, person: entry.userName, area: entry.module, action: entry.action, record: entry.recordId || '', before: short(entry.previous), after: short(entry.next) })),
        totals: null,
        notes: [`${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}, oldest first.`],
      };
    },
  };

  const keys = Object.keys(builders);

  // Builds one report. The result holds the raw rows and, for every row, the text to show.
  async function build(key, params = {}) {
    if (!Object.hasOwn(builders, key)) throw new HttpError(404, 'That report does not exist.');
    const table = await builders[key](params);
    const cells = (row) => table.columns.map((column) => formatValue(column.type, row[column.key]));
    return {
      key,
      ...table,
      display: table.rows.map(cells),
      totalsDisplay: table.totals ? cells(table.totals) : null,
      bold: table.rows.map((row) => Boolean(row.bold)),
    };
  }

  return { build, keys };
}

module.exports = { createReportTableService, formatValue, MAX_ROWS };
