const { randomUUID } = require('node:crypto');
const { HttpError } = require('../utils/httpError');
const { formatRupeesIndian } = require('../utils/money');
const { writeAudit } = require('./audit');
const { computeTotals } = require('./pricing');
const { resolveLines } = require('./lines');
const { nextNumber } = require('./documents');
const { advanceAvailable } = require('./orderMoney');

function localDate(now) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const MAX_LIST = 200;

// Invoices. An issued invoice is a permanent record: its numbers never change (the database
// refuses it), the lines are copied in as plain values, and a mistake is fixed by cancelling the
// invoice (with a reason) and issuing a new one. Issuing an invoice takes the sold pieces and
// metal out of stock in the same transaction, and cancelling puts them back.
function createInvoiceService(db, { clock = () => new Date(), stock, items }) {
  function totalsOf(lines, input) {
    const totals = computeTotals(lines.map((line) => line.lineTotalPaise), input.discount, input.otherChargesPaise || 0);
    if (totals.discountPaise > totals.itemsTotalPaise) throw new HttpError(400, 'The discount cannot be more than the items total.');
    return totals;
  }

  // Works out the whole invoice without saving anything, so the person can check it first. With
  // "quote" (used for estimates) pieces that are not in stock may be included. The agreed fixed
  // price of an order item is checked when the invoice is issued, not here, so the screen can show
  // how far the line is from the agreed price.
  async function preview(input) {
    const lines = await resolveLines(db, input.lines, { forSale: !input.quote, today: localDate(clock()), db, orderId: input.orderId, enforceFixedPrice: false });
    return { lines, totals: totalsOf(lines, input) };
  }

  const detailQuery = (conn) => conn('invoice_balances as b')
    .join('invoices as i', 'i.id', 'b.invoice_id')
    .join('customers as c', 'c.id', 'i.customer_id')
    .leftJoin('users as u', 'u.id', 'i.created_by')
    .leftJoin('users as cu', 'cu.id', 'i.cancelled_by')
    .leftJoin('estimates as e', 'e.id', 'i.estimate_id')
    .leftJoin('orders as o', 'o.id', 'i.order_id')
    .select('i.*', 'b.received_paise', 'b.balance_paise', 'c.name as customer_name', 'c.mobile as customer_mobile', 'c.address as customer_address',
      'u.display_name as created_by_name', 'cu.display_name as cancelled_by_name', 'e.estimate_number', 'o.order_number');

  const summaryView = (row) => ({
    id: row.id,
    number: row.invoice_number,
    date: row.invoice_date,
    status: row.status,
    customerId: row.customer_id,
    customerName: row.customer_name,
    totalPaise: row.total_paise,
    receivedPaise: row.received_paise,
    balancePaise: row.balance_paise,
  });

  async function fetchDetail(conn, id) {
    const row = await detailQuery(conn).where('i.id', id).first();
    if (!row) throw new HttpError(404, 'That invoice was not found.');
    const lineRows = await conn('invoice_items').where({ invoice_id: id }).orderBy('line_no');
    const payments = await conn('payments').where({ invoice_id: id }).orderBy('paid_on').orderByRaw('rowid');
    const oldGold = await conn('old_gold_exchanges as e')
      .join('metal_types as m', 'm.id', 'e.metal_type_id')
      .join('purities as p', 'p.id', 'e.purity_id')
      .leftJoin('purities as tp', 'tp.id', 'e.tested_purity_id')
      .where('e.related_invoice_id', id)
      .select('e.id', 'e.net_weight_mg', 'e.final_value_paise', 'e.exchange_kind', 'm.name as metal_name', db.raw('coalesce(tp.name, p.name) as purity'));
    return {
      invoice: {
        ...summaryView(row),
        customer: { id: row.customer_id, name: row.customer_name, mobile: row.customer_mobile, address: row.customer_address || null },
        itemsTotalPaise: row.items_total_paise,
        discountPaise: row.discount_paise,
        otherChargesPaise: row.other_charges_paise,
        taxAmountPaise: row.tax_amount_paise,
        exchangeCreditPaise: row.exchange_credit_paise,
        advanceAppliedPaise: row.advance_applied_paise,
        notes: row.notes || null,
        estimateNumber: row.estimate_number || null,
        orderId: row.order_id || null,
        orderNumber: row.order_number || null,
        createdBy: row.created_by_name || null,
        createdAt: row.created_at,
        cancelledAt: row.cancelled_at || null,
        cancelledBy: row.cancelled_by_name || null,
        cancelReason: row.cancel_reason || null,
        version: row.version,
      },
      lines: lineRows.map((line) => ({
        lineNo: line.line_no,
        itemId: line.item_id,
        poolId: line.stock_pool_id,
        code: line.item_code,
        description: line.description,
        metal: line.metal_name,
        purity: line.purity_name,
        grossWeightMg: line.gross_weight_mg,
        stoneWeightMg: line.stone_weight_mg,
        netWeightMg: line.net_weight_mg,
        ratePerGramPaise: line.rate_per_gram_paise,
        rateDate: line.rate_date,
        metalValuePaise: line.metal_value_paise,
        makingMethod: line.making_method,
        makingRateValue: line.making_rate_value,
        makingChargePaise: line.making_charge_paise,
        lineTotalPaise: line.line_total_paise,
      })),
      payments: payments.map((payment) => ({
        id: payment.id, direction: payment.direction, purpose: payment.purpose, method: payment.method,
        amountPaise: payment.amount_paise, paidOn: payment.paid_on, reference: payment.reference || null,
      })),
      oldGold: oldGold.map((entry) => ({ id: entry.id, kind: entry.exchange_kind, metal: `${entry.metal_name} ${entry.purity}`, netWeightMg: entry.net_weight_mg, finalValuePaise: entry.final_value_paise })),
    };
  }

  async function list({ search, status, customerId, limit = 50 } = {}) {
    const query = db('invoice_balances as b')
      .join('invoices as i', 'i.id', 'b.invoice_id')
      .join('customers as c', 'c.id', 'i.customer_id')
      .select('i.id', 'i.invoice_number', 'i.invoice_date', 'i.status', 'i.customer_id', 'i.total_paise', 'b.received_paise', 'b.balance_paise', 'c.name as customer_name');
    if (status) query.where('i.status', status);
    if (customerId) query.where('i.customer_id', customerId);
    if (search && search.trim()) {
      const like = `%${search.trim().replace(/[%_\\]/g, (char) => `\\${char}`)}%`;
      query.where((builder) => builder.whereRaw("i.invoice_number like ? escape '\\'", [like]).orWhereRaw("c.name like ? escape '\\'", [like]));
    }
    const rows = await query.orderBy('i.invoice_date', 'desc').orderByRaw('i.rowid desc').limit(Math.min(Math.max(limit, 1), MAX_LIST));
    return rows.map(summaryView);
  }

  const get = (id) => fetchDetail(db, id);

  async function create(actor, input) {
    return db.transaction(async (trx) => {
      const earlier = await trx('invoices').where({ branch_id: actor.branch_id, idempotency_key: input.idempotencyKey }).first();
      if (earlier) {
        if (earlier.created_by !== actor.id || earlier.customer_id !== input.customerId) {
          throw new HttpError(409, 'That request code was already used for a different invoice.', { code: 'IDEMPOTENCY_KEY_REUSED' });
        }
        return { replayed: true, ...(await fetchDetail(trx, earlier.id)) };
      }

      const customer = await trx('customers').where({ id: input.customerId, is_active: 1 }).first();
      if (!customer) throw new HttpError(404, 'That customer was not found, or has been switched off.');
      let estimate = null;
      if (input.estimateId) {
        estimate = await trx('estimates').where({ id: input.estimateId }).first();
        if (!estimate) throw new HttpError(404, 'That estimate was not found.');
        if (estimate.status !== 'issued') throw new HttpError(409, `That estimate is ${estimate.status}, so it cannot be turned into an invoice.`, { code: 'ESTIMATE_NOT_OPEN' });
      }

      let order = null;
      if (input.orderId) {
        order = await trx('orders').where({ id: input.orderId }).first();
        if (!order) throw new HttpError(404, 'That order was not found.');
        if (order.customer_id !== customer.id) throw new HttpError(400, 'That order belongs to a different customer.', { code: 'ORDER_OTHER_CUSTOMER' });
        if (!['new', 'in_progress', 'ready'].includes(order.status)) throw new HttpError(409, `That order is ${order.status}, so it cannot be invoiced.`, { code: 'ORDER_CLOSED' });
      } else if (input.advanceAppliedPaise) {
        throw new HttpError(400, 'An advance can only be applied to an invoice for an order.');
      }

      const today = localDate(clock());
      const lines = await resolveLines(trx, input.lines, { forSale: true, today, db: trx, orderId: order ? order.id : undefined });
      const totals = totalsOf(lines, input);

      // Old gold being credited on this invoice: it must belong to this customer and not be used already.
      const exchangeIds = [...new Set(input.exchangeIds || [])];
      const exchanges = exchangeIds.length ? await trx('old_gold_exchanges').whereIn('id', exchangeIds) : [];
      if (exchanges.length !== exchangeIds.length) throw new HttpError(404, 'Some of the old gold records were not found.');
      for (const exchange of exchanges) {
        if (exchange.customer_id !== customer.id) throw new HttpError(400, 'The old gold belongs to a different customer.', { code: 'OLD_GOLD_OTHER_CUSTOMER' });
        if (exchange.exchange_kind === 'cash_purchase') throw new HttpError(400, 'Gold bought for cash has been paid for and cannot be credited on an invoice.', { code: 'OLD_GOLD_PAID' });
        if (exchange.status === 'cancelled' || exchange.related_invoice_id) throw new HttpError(409, 'Some of the old gold is already used or cancelled.', { code: 'OLD_GOLD_USED' });
      }
      const credit = exchanges.reduce((sum, exchange) => sum + exchange.final_value_paise, 0);
      const advance = input.advanceAppliedPaise || 0;
      if (advance > 0) {
        const available = await advanceAvailable(trx, order.id);
        if (advance > available) throw new HttpError(400, `The advance applied (Rs. ${formatRupeesIndian(advance)}) is more than the advance still held for this order (Rs. ${formatRupeesIndian(available)}).`, { code: 'MORE_THAN_ADVANCE', availablePaise: available });
      }
      if (credit + advance > totals.totalPaise) {
        throw new HttpError(400, `The old gold credit and advance (Rs. ${formatRupeesIndian(credit + advance)}) are more than the invoice total (Rs. ${formatRupeesIndian(totals.totalPaise)}). Add more items to the invoice.`, { code: 'CREDIT_MORE_THAN_TOTAL' });
      }
      const dueAfterCredit = totals.totalPaise - credit - advance;
      const received = input.receivedPaise || 0;
      if (received > dueAfterCredit) throw new HttpError(400, `The amount received (Rs. ${formatRupeesIndian(received)}) is more than what is due (Rs. ${formatRupeesIndian(dueAfterCredit)}).`);
      if (received > 0 && !input.paymentMethod) throw new HttpError(400, 'Choose how the payment was made.');

      const id = randomUUID();
      const number = await nextNumber(trx, actor, 'invoice', { now: clock(), invoiceDate: today });
      await trx('invoices').insert({
        id,
        branch_id: actor.branch_id,
        created_by: actor.id,
        idempotency_key: input.idempotencyKey,
        invoice_number: number,
        customer_id: customer.id,
        order_id: order ? order.id : null,
        estimate_id: estimate ? estimate.id : null,
        invoice_date: today,
        status: 'issued',
        items_total_paise: totals.itemsTotalPaise,
        discount_paise: totals.discountPaise,
        other_charges_paise: totals.otherChargesPaise,
        tax_amount_paise: 0,
        total_paise: totals.totalPaise,
        exchange_credit_paise: credit,
        advance_applied_paise: advance,
        notes: input.notes || null,
      });
      for (const exchange of exchanges) {
        await trx('old_gold_exchanges').where({ id: exchange.id, version: exchange.version }).update({ related_invoice_id: id, updated_at: clock().toISOString(), version: exchange.version + 1 });
      }

      for (const line of lines) {
        if (line.kind === 'item') await items.sellInTransaction(trx, actor, line.itemId, { invoiceId: id, reason: `Sold on invoice ${number}` });
        if (line.kind === 'pool') await stock.sellFromPoolInTransaction(trx, actor, line.poolId, line.netWeightMg, { invoiceId: id, reason: `Sold on invoice ${number}` });
        await trx('invoice_items').insert({
          id: randomUUID(),
          branch_id: actor.branch_id,
          created_by: actor.id,
          invoice_id: id,
          line_no: line.lineNo,
          item_id: line.itemId || null,
          stock_pool_id: line.poolId || null,
          order_item_id: line.orderItemId || null,
          item_code: line.itemCode,
          description: line.description,
          metal_name: line.metalName,
          purity_name: line.purityName,
          gross_weight_mg: line.grossWeightMg,
          stone_weight_mg: line.stoneWeightMg,
          net_weight_mg: line.netWeightMg,
          rate_per_gram_paise: line.ratePerGramPaise,
          rate_date: line.rateDate,
          metal_value_paise: line.metalValuePaise,
          making_method: line.makingMethod,
          making_rate_value: line.makingRateValue,
          making_charge_paise: line.makingChargePaise,
          line_total_paise: line.lineTotalPaise,
        });
      }

      if (received > 0) {
        await trx('payments').insert({
          id: randomUUID(),
          branch_id: actor.branch_id,
          created_by: actor.id,
          idempotency_key: input.idempotencyKey,
          direction: 'in',
          purpose: 'payment',
          customer_id: customer.id,
          invoice_id: id,
          method: input.paymentMethod,
          amount_paise: received,
          paid_on: today,
          reference: input.paymentReference || null,
        });
      }
      if (estimate) {
        await trx('estimates').where({ id: estimate.id, version: estimate.version }).update({ status: 'converted', updated_at: clock().toISOString(), version: estimate.version + 1 });
      }

      await writeAudit(trx, {
        branchId: actor.branch_id, user: actor, action: 'invoice_issued', module: 'invoices', recordId: id,
        next: {
          number, customerId: customer.id, totalPaise: totals.totalPaise, discountPaise: totals.discountPaise, receivedPaise: received, exchangeCreditPaise: credit,
          oldGoldIds: exchangeIds.length ? exchangeIds : undefined,
          orderId: order ? order.id : undefined,
          advanceAppliedPaise: advance > 0 ? advance : undefined,
          lines: lines.map((line) => ({ code: line.itemCode, description: line.description, netWeightMg: line.netWeightMg, ratePerGramPaise: line.ratePerGramPaise, lineTotalPaise: line.lineTotalPaise })),
          estimateId: estimate ? estimate.id : undefined,
        },
      });
      return { replayed: false, ...(await fetchDetail(trx, id)) };
    });
  }

  // Cancels an invoice with a reason. The invoice stays on record; the sold pieces and metal go
  // back into stock (by reversing the sale rows). An invoice that has received money is refused
  // until the money has been refunded, so the customer's account never ends up wrong.
  async function cancel(actor, id, { reason }) {
    return db.transaction(async (trx) => {
      const row = await detailQuery(trx).where('i.id', id).first();
      if (!row) throw new HttpError(404, 'That invoice was not found.');
      if (row.status === 'cancelled') throw new HttpError(409, 'That invoice is already cancelled.', { code: 'ALREADY_CANCELLED' });
      if (row.received_paise > 0) {
        throw new HttpError(409, `This invoice has received Rs. ${formatRupeesIndian(row.received_paise)}. Refund the payments first, then cancel the invoice.`, { code: 'HAS_PAYMENTS' });
      }

      const sales = await trx('stock_movements').where({ reference_type: 'invoice', reference_id: id, movement_type: 'sell' });
      for (const sale of sales) {
        await stock.reverseInTransaction(trx, actor, sale, { reason: `Invoice ${row.invoice_number} cancelled`, internal: true });
      }
      const now = clock().toISOString();
      const updated = await trx('invoices').where({ id, version: row.version }).update({
        status: 'cancelled', cancelled_at: now, cancelled_by: actor.id, cancel_reason: reason, updated_at: now, version: row.version + 1,
      });
      if (updated !== 1) throw new HttpError(409, 'Someone else changed this invoice. Try again.', { code: 'INVOICE_CHANGED' });
      if (row.estimate_id) {
        await trx('estimates').where({ id: row.estimate_id, status: 'converted' }).update({ status: 'issued', updated_at: now, version: trx.raw('version + 1') });
      }
      // Old gold that was credited on this invoice can be used again.
      await trx('old_gold_exchanges').where({ related_invoice_id: id }).update({ related_invoice_id: null, updated_at: now, version: trx.raw('version + 1') });
      await writeAudit(trx, {
        branchId: actor.branch_id, user: actor, action: 'invoice_cancelled', module: 'invoices', recordId: id,
        previous: { status: 'issued', number: row.invoice_number, totalPaise: row.total_paise }, next: { status: 'cancelled', reason },
      });
      return fetchDetail(trx, id);
    });
  }

  return { preview, create, cancel, list, get };
}

module.exports = { createInvoiceService, localDate };
