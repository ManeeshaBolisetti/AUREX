const { latestRates } = require('./rates');
const { localDate } = require('./invoices');

const OPEN_ORDERS = ['new', 'in_progress', 'ready'];
const SOON_DAYS = 7;

const addDays = (dateText, days) => {
  const date = new Date(`${dateText}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

// Everything on the dashboard, read from the saved records in one go (nothing is typed or
// remembered anywhere else). Profit is not here: it stays on the Reports page of the shop computer.
function createDashboardService(db, { stock, payments, oldGold, clock = () => new Date() }) {
  async function salesBetween(from, to) {
    const row = await db('invoices').where('status', 'issued').whereBetween('invoice_date', [from, to])
      .select(db.raw('count(*) as count'), db.raw('coalesce(sum(total_paise - tax_amount_paise), 0) as total')).first();
    return { count: row.count, totalPaise: row.total };
  }

  async function overview() {
    const today = localDate(clock());
    const monthStart = `${today.slice(0, 8)}01`;

    const [rates, stockTotals, todaySales, monthSales, owing, holdings, received, orderRows, backup] = await Promise.all([
      latestRates(db),
      stock.summary(),
      salesBetween(today, today),
      salesBetween(monthStart, today),
      payments.outstanding(),
      oldGold.holdings(),
      db('payments').where({ paid_on: today }).whereNotNull('customer_id').groupBy('direction').select('direction').sum({ paise: 'amount_paise' }),
      db('orders').whereIn('status', OPEN_ORDERS).select('status', 'expected_delivery_date'),
      db('backups_history').orderBy('created_at', 'desc').orderByRaw('rowid desc').first(),
    ]);

    const stockByPurity = new Map();
    const addStock = (row, pieces, weightMg) => {
      const key = `${row.metalCode}|${row.purity}`;
      const entry = stockByPurity.get(key) || { metalCode: row.metalCode, metal: row.metalName, purity: row.purity, pieces: 0, weightMg: 0 };
      entry.pieces += pieces;
      entry.weightMg += weightMg;
      stockByPurity.set(key, entry);
    };
    stockTotals.items.forEach((row) => addStock(row, row.pieces, row.netWeightMg));
    stockTotals.pools.forEach((row) => addStock(row, 0, row.weightMg));

    const sumOf = (direction) => (received.find((row) => row.direction === direction) || { paise: 0 }).paise;
    const soon = addDays(today, SOON_DAYS);
    const dated = orderRows.filter((row) => row.expected_delivery_date);

    return {
      today,
      rates: rates.map((rate) => ({ ...rate, isToday: rate.effectiveDate === today })),
      stock: [...stockByPurity.values()].sort((a, b) => a.metalCode.localeCompare(b.metalCode) || a.purity.localeCompare(b.purity)),
      sales: { today: todaySales, month: monthSales, receivedTodayPaise: sumOf('in') - sumOf('out') },
      outstanding: { totalPaise: owing.totalPaise, customerCount: owing.customers.length, invoiceCount: owing.customers.reduce((sum, customer) => sum + customer.invoiceCount, 0) },
      orders: {
        pending: orderRows.length,
        ready: orderRows.filter((row) => row.status === 'ready').length,
        overdue: dated.filter((row) => row.expected_delivery_date < today).length,
        dueSoon: dated.filter((row) => row.expected_delivery_date >= today && row.expected_delivery_date <= soon).length,
      },
      oldGold: holdings.map((group) => ({ metalCode: group.metalCode, metal: group.metal, purity: group.purity, weightMg: group.weightMg })),
      lastBackup: backup ? {
        type: backup.backup_type,
        status: backup.status,
        at: backup.completed_at || backup.created_at,
        verification: backup.verification_status,
        externalCopy: backup.external_copy_status,
      } : null,
    };
  }

  return { overview };
}

module.exports = { createDashboardService };
