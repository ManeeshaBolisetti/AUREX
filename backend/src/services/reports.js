const { HttpError } = require('../utils/httpError');
const { multiplyDivideRoundHalfUp } = require('../utils/money');
const { localDate } = require('./invoices');

const MAX_INVOICE_ROWS = 500;

// Profit and loss, worked out from the saved records only (nothing is typed in):
//
//   Sales          = every issued invoice dated in the period, without tax. Cancelled invoices are left out.
//   Cost of goods  = the cost that left stock when those invoices were issued. For a single piece this is
//                    its exact purchase cost; for metal sold from a pool it is the pool's weighted average
//                    cost at that moment (both were saved on the stock movement when the invoice was made).
//                    A sale that was reversed is not counted.
//   Gross profit   = Sales - Cost of goods
//   Expenses       = active (not cancelled) expenses dated in the period
//   Net profit     = Gross profit - Expenses
//
// Made-to-order lines (not taken from stock) have no recorded cost, so their whole value shows as
// profit. The report counts them and says so, instead of hiding it.
function createReportService(db, { clock = () => new Date() } = {}) {
  function periodOf({ from, to }) {
    const today = localDate(clock());
    const first = from || `${today.slice(0, 8)}01`;
    const last = to || today;
    if (first > last) throw new HttpError(400, 'The start date must not be after the end date.');
    return { from: first, to: last };
  }

  async function profitAndLoss(query = {}) {
    const { from, to } = periodOf(query);
    const issued = () => db('invoices as i').where('i.status', 'issued').whereBetween('i.invoice_date', [from, to]);

    const invoiceRows = await issued()
      .join('customers as c', 'c.id', 'i.customer_id')
      .leftJoin('invoice_balances as b', 'b.invoice_id', 'i.id')
      .select('i.id', 'i.invoice_number', 'i.invoice_date', 'i.items_total_paise', 'i.discount_paise', 'i.other_charges_paise', 'i.tax_amount_paise', 'i.total_paise',
        'i.exchange_credit_paise', 'i.advance_applied_paise', 'c.name as customer_name', 'b.balance_paise')
      .orderBy('i.invoice_date').orderByRaw('i.rowid');

    const costRows = await issued()
      .join('stock_movements as sm', 'sm.reference_id', 'i.id')
      .where({ 'sm.reference_type': 'invoice', 'sm.movement_type': 'sell' })
      .whereNotExists(db('stock_movements as r').whereRaw('r.reverses_movement_id = sm.id'))
      .groupBy('i.id')
      .select('i.id', db.raw('-sum(sm.cost_change_paise) as cost_paise'));
    const costOf = new Map(costRows.map((row) => [row.id, row.cost_paise]));

    const uncostedRows = await issued()
      .join('invoice_items as ii', 'ii.invoice_id', 'i.id')
      .whereNull('ii.item_id').whereNull('ii.stock_pool_id')
      .groupBy('i.id')
      .select('i.id', db.raw('count(*) as lines'), db.raw('sum(ii.line_total_paise) as value_paise'));
    const uncosted = new Map(uncostedRows.map((row) => [row.id, row]));

    const sales = { invoiceCount: invoiceRows.length, itemsTotalPaise: 0, discountPaise: 0, otherChargesPaise: 0, taxPaise: 0, revenuePaise: 0, oldGoldCreditPaise: 0, advanceAppliedPaise: 0 };
    let balanceDuePaise = 0;
    let costPaise = 0;
    const invoices = invoiceRows.map((row) => {
      const revenue = row.total_paise - row.tax_amount_paise;
      const cost = costOf.get(row.id) || 0;
      sales.itemsTotalPaise += row.items_total_paise;
      sales.discountPaise += row.discount_paise;
      sales.otherChargesPaise += row.other_charges_paise;
      sales.taxPaise += row.tax_amount_paise;
      sales.revenuePaise += revenue;
      sales.oldGoldCreditPaise += row.exchange_credit_paise;
      sales.advanceAppliedPaise += row.advance_applied_paise;
      balanceDuePaise += row.balance_paise || 0;
      costPaise += cost;
      return {
        id: row.id, number: row.invoice_number, date: row.invoice_date, customerName: row.customer_name,
        revenuePaise: revenue, costPaise: cost, profitPaise: revenue - cost, hasUncostedLines: uncosted.has(row.id),
      };
    });

    const grossProfitPaise = sales.revenuePaise - costPaise;
    const grossMarginBp = sales.revenuePaise > 0
      ? Math.sign(grossProfitPaise) * multiplyDivideRoundHalfUp(Math.abs(grossProfitPaise), 10000, sales.revenuePaise)
      : null;

    const expenseRows = await db('expenses as e').join('expense_categories as c', 'c.id', 'e.category_id')
      .where('e.status', 'active').whereBetween('e.expense_date', [from, to])
      .groupBy('c.id').select('c.name as category', db.raw('sum(e.amount_paise) as amount_paise'), db.raw('count(*) as count'))
      .orderByRaw('sum(e.amount_paise) desc');
    const expensesPaise = expenseRows.reduce((sum, row) => sum + row.amount_paise, 0);

    const paymentRows = await db('payments').whereBetween('paid_on', [from, to])
      .groupBy('direction', db.raw('supplier_id is not null'))
      .select('direction', db.raw('supplier_id is not null as is_supplier'), db.raw('sum(amount_paise) as amount_paise'));
    const sumOf = (direction, isSupplier) => paymentRows.filter((row) => row.direction === direction && Boolean(row.is_supplier) === isSupplier).reduce((sum, row) => sum + row.amount_paise, 0);
    const customerIn = sumOf('in', false);
    const customerOut = sumOf('out', false);
    const supplierNet = sumOf('out', true) - sumOf('in', true);

    return {
      from,
      to,
      sales,
      costOfGoodsPaise: costPaise,
      grossProfitPaise,
      grossMarginBp,
      expenses: { totalPaise: expensesPaise, byCategory: expenseRows.map((row) => ({ category: row.category, amountPaise: row.amount_paise, count: row.count })) },
      netProfitPaise: grossProfitPaise - expensesPaise,
      cash: {
        receivedFromCustomersPaise: customerIn,
        paidToCustomersPaise: customerOut,
        paidToSuppliersPaise: supplierNet,
        expensesPaise,
        netPaise: customerIn - customerOut - supplierNet - expensesPaise,
      },
      receivables: { invoicedPaise: sales.revenuePaise + sales.taxPaise, stillToReceivePaise: balanceDuePaise },
      withoutCost: {
        lineCount: [...uncosted.values()].reduce((sum, row) => sum + row.lines, 0),
        valuePaise: [...uncosted.values()].reduce((sum, row) => sum + row.value_paise, 0),
      },
      invoices: invoices.slice(0, MAX_INVOICE_ROWS),
      invoicesShown: Math.min(invoices.length, MAX_INVOICE_ROWS),
    };
  }

  return { profitAndLoss };
}

module.exports = { createReportService };
