const { randomUUID } = require('node:crypto');
const { HttpError } = require('../utils/httpError');
const { formatRupeesIndian } = require('../utils/money');
const { writeAudit } = require('./audit');
const { localDate } = require('./invoices');
const { advanceAvailable } = require('./orderMoney');

const MAX_LIST = 300;
const rupees = (paise) => `Rs. ${formatRupeesIndian(paise)}`;

// Every payment is a row that is never edited or deleted. Money received from a customer is
// direction "in"; money paid out (a refund, or a payment to a supplier) is direction "out". A
// mistake is fixed by a refund or by a reversal row that points at the original payment (a payment
// can be reversed once). What a customer still owes is worked out from these rows, never typed.
//
//   invoice_payment  money received against an issued invoice (a part or the whole balance)
//   advance          money received in advance for an order
//   refund           money given back for an invoice, or for an order's advance
//   supplier_payment money paid to a supplier
function createPaymentService(db, { clock = () => new Date() } = {}) {
  const query = (conn) => conn('payments as p')
    .leftJoin('customers as c', 'c.id', 'p.customer_id')
    .leftJoin('suppliers as s', 's.id', 'p.supplier_id')
    .leftJoin('invoices as i', 'i.id', 'p.invoice_id')
    .leftJoin('orders as o', 'o.id', 'p.order_id')
    .leftJoin('users as u', 'u.id', 'p.created_by')
    .leftJoin('payments as rv', 'rv.reverses_payment_id', 'p.id')
    .select('p.*', 'c.name as customer_name', 's.name as supplier_name', 'i.invoice_number', 'o.order_number', 'u.display_name as created_by_name', 'rv.id as reversed_by_payment_id');

  const view = (row) => ({
    id: row.id,
    direction: row.direction,
    purpose: row.purpose,
    method: row.method,
    amountPaise: row.amount_paise,
    paidOn: row.paid_on,
    customerId: row.customer_id,
    customerName: row.customer_name || null,
    supplierId: row.supplier_id,
    supplierName: row.supplier_name || null,
    invoiceId: row.invoice_id,
    invoiceNumber: row.invoice_number || null,
    orderId: row.order_id,
    orderNumber: row.order_number || null,
    purchaseId: row.purchase_id,
    reference: row.reference || null,
    notes: row.notes || null,
    reversesPaymentId: row.reverses_payment_id,
    reversedByPaymentId: row.reversed_by_payment_id || null,
    createdBy: row.created_by_name || null,
    createdAt: row.created_at,
  });

  async function list({ customerId, supplierId, invoiceId, orderId, direction, limit = 100 } = {}) {
    const rows = query(db);
    if (customerId) rows.where('p.customer_id', customerId);
    if (supplierId) rows.where('p.supplier_id', supplierId);
    if (invoiceId) rows.where('p.invoice_id', invoiceId);
    if (orderId) rows.where('p.order_id', orderId);
    if (direction) rows.where('p.direction', direction);
    const result = await rows.orderBy('p.paid_on', 'desc').orderByRaw('p.rowid desc').limit(Math.min(Math.max(limit, 1), MAX_LIST));
    return result.map(view);
  }

  // Customers who still owe money, with the total and how long the oldest unpaid invoice has waited.
  async function outstanding() {
    const rows = await db('invoice_balances as b')
      .join('invoices as i', 'i.id', 'b.invoice_id')
      .join('customers as c', 'c.id', 'b.customer_id')
      .where('b.status', 'issued')
      .where('b.balance_paise', '>', 0)
      .groupBy('b.customer_id', 'c.name', 'c.mobile')
      .select('b.customer_id', 'c.name', 'c.mobile')
      .count({ invoices: '*' })
      .sum({ balance: 'b.balance_paise' })
      .min({ oldest: 'i.invoice_date' })
      .orderBy('balance', 'desc');
    return {
      customers: rows.map((row) => ({ customerId: row.customer_id, name: row.name, mobile: row.mobile, invoiceCount: row.invoices, balancePaise: row.balance, oldestInvoiceDate: row.oldest })),
      totalPaise: rows.reduce((sum, row) => sum + row.balance, 0),
    };
  }

  // The checks for each kind of payment. They return the row to save, apart from the shared columns.
  async function plan(trx, input) {
    if (input.kind === 'invoice_payment' || (input.kind === 'refund' && input.invoiceId)) {
      const invoice = await trx('invoice_balances').where({ invoice_id: input.invoiceId }).first();
      if (!invoice) throw new HttpError(404, 'That invoice was not found.');
      if (input.kind === 'invoice_payment') {
        if (invoice.status !== 'issued') throw new HttpError(409, 'A cancelled invoice cannot receive payments.', { code: 'INVOICE_CANCELLED' });
        if (input.amountPaise > invoice.balance_paise) {
          throw new HttpError(400, `The payment (${rupees(input.amountPaise)}) is more than the balance due (${rupees(invoice.balance_paise)}).`, { code: 'MORE_THAN_BALANCE', balancePaise: invoice.balance_paise });
        }
        return { direction: 'in', purpose: 'payment', customer_id: invoice.customer_id, invoice_id: invoice.invoice_id, audit: { invoice: invoice.invoice_number, balanceBefore: invoice.balance_paise } };
      }
      if (input.amountPaise > invoice.received_paise) {
        throw new HttpError(400, `The refund (${rupees(input.amountPaise)}) is more than what this invoice has received (${rupees(invoice.received_paise)}).`, { code: 'MORE_THAN_RECEIVED', receivedPaise: invoice.received_paise });
      }
      return { direction: 'out', purpose: 'refund', customer_id: invoice.customer_id, invoice_id: invoice.invoice_id, audit: { invoice: invoice.invoice_number, receivedBefore: invoice.received_paise } };
    }

    if (input.kind === 'advance' || input.kind === 'refund') {
      const order = await trx('orders').where({ id: input.orderId }).first();
      if (!order) throw new HttpError(404, 'That order was not found.');
      if (input.kind === 'advance') {
        if (!['new', 'in_progress', 'ready'].includes(order.status)) throw new HttpError(409, `An advance cannot be taken for an order that is ${order.status}.`, { code: 'ORDER_CLOSED' });
        return { direction: 'in', purpose: 'advance', customer_id: order.customer_id, order_id: order.id, audit: { order: order.order_number } };
      }
      const available = await advanceAvailable(trx, order.id);
      if (input.amountPaise > available) {
        throw new HttpError(400, `The refund (${rupees(input.amountPaise)}) is more than the advance still held for this order (${rupees(available)}).`, { code: 'MORE_THAN_ADVANCE', availablePaise: available });
      }
      return { direction: 'out', purpose: 'refund', customer_id: order.customer_id, order_id: order.id, audit: { order: order.order_number, advanceBefore: available } };
    }

    const supplier = await trx('suppliers').where({ id: input.supplierId }).first();
    if (!supplier) throw new HttpError(404, 'That supplier was not found.');
    if (input.purchaseId && !(await trx('purchases').where({ id: input.purchaseId, supplier_id: supplier.id }).first())) {
      throw new HttpError(404, 'That purchase was not found for this supplier.');
    }
    return { direction: 'out', purpose: 'payment', supplier_id: supplier.id, purchase_id: input.purchaseId || null, audit: { supplier: supplier.name } };
  }

  async function record(actor, input) {
    return db.transaction(async (trx) => {
      const earlier = await trx('payments').where({ branch_id: actor.branch_id, idempotency_key: input.idempotencyKey }).first();
      if (earlier) {
        if (earlier.created_by !== actor.id || earlier.amount_paise !== input.amountPaise) {
          throw new HttpError(409, 'That request code was already used for a different payment.', { code: 'IDEMPOTENCY_KEY_REUSED' });
        }
        return { replayed: true, payment: view(await query(trx).where('p.id', earlier.id).first()) };
      }

      const today = localDate(clock());
      const paidOn = input.paidOn || today;
      if (paidOn > today) throw new HttpError(400, 'A payment cannot be dated in the future.');

      const { audit, ...columns } = await plan(trx, input);
      const id = randomUUID();
      await trx('payments').insert({
        id,
        branch_id: actor.branch_id,
        created_by: actor.id,
        idempotency_key: input.idempotencyKey,
        method: input.method,
        amount_paise: input.amountPaise,
        paid_on: paidOn,
        reference: input.reference || null,
        notes: input.notes || null,
        ...columns,
      });
      await writeAudit(trx, {
        branchId: actor.branch_id, user: actor, action: `payment_${input.kind}`, module: 'payments', recordId: id,
        next: { kind: input.kind, direction: columns.direction, amountPaise: input.amountPaise, method: input.method, paidOn, ...audit },
      });
      return { replayed: false, payment: view(await query(trx).where('p.id', id).first()) };
    });
  }

  // Adds the opposite row for a payment, inside the caller's transaction. A payment can be
  // reversed once, and a reversal cannot itself be reversed.
  async function reverseInTransaction(trx, actor, original, { reason, idempotencyKey }) {
    if (original.reverses_payment_id) throw new HttpError(400, 'A reversal cannot be reversed. Record a new payment instead.');
    if (await trx('payments').where({ reverses_payment_id: original.id }).first()) throw new HttpError(409, 'That payment was already reversed.', { code: 'ALREADY_REVERSED' });

    const reversalId = randomUUID();
    await trx('payments').insert({
      id: reversalId,
      branch_id: actor.branch_id,
      created_by: actor.id,
      idempotency_key: idempotencyKey || null,
      direction: original.direction === 'in' ? 'out' : 'in',
      purpose: original.direction === 'in' ? 'refund' : 'payment',
      customer_id: original.customer_id,
      supplier_id: original.supplier_id,
      invoice_id: original.invoice_id,
      order_id: original.order_id,
      purchase_id: original.purchase_id,
      method: original.method,
      amount_paise: original.amount_paise,
      paid_on: localDate(clock()),
      notes: `Reversal of a payment: ${reason}`,
      reverses_payment_id: original.id,
    });
    await writeAudit(trx, {
      branchId: actor.branch_id, user: actor, action: 'payment_reversed', module: 'payments', recordId: reversalId,
      previous: { paymentId: original.id, direction: original.direction, purpose: original.purpose, amountPaise: original.amount_paise }, next: { reason },
    });
    return reversalId;
  }

  // Cancels a payment that was entered wrongly by adding an opposite row (the original stays).
  async function reverse(actor, id, { reason, idempotencyKey }) {
    return db.transaction(async (trx) => {
      const original = await trx('payments').where({ id }).first();
      if (!original) throw new HttpError(404, 'That payment was not found.');
      if (idempotencyKey) {
        const earlier = await trx('payments').where({ branch_id: actor.branch_id, idempotency_key: idempotencyKey }).first();
        if (earlier) {
          if (earlier.reverses_payment_id !== id) throw new HttpError(409, 'That request code was already used for a different change.', { code: 'IDEMPOTENCY_KEY_REUSED' });
          return { replayed: true, payment: view(await query(trx).where('p.id', earlier.id).first()) };
        }
      }
      const reversalId = await reverseInTransaction(trx, actor, original, { reason, idempotencyKey });
      return { replayed: false, payment: view(await query(trx).where('p.id', reversalId).first()) };
    });
  }

  return { list, outstanding, record, reverse, reverseInTransaction };
}

module.exports = { createPaymentService };
