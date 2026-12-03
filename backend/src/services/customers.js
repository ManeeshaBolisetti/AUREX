const { randomUUID } = require('node:crypto');
const { HttpError } = require('../utils/httpError');
const { writeAudit } = require('./audit');

const MAX_LIST = 200;

// "98765 43210", "+91-98765-43210", "09876543210" -> "9876543210". Indian numbers are stored as their
// 10 digits, so the same number typed in different ways is recognised as the same. Other numbers
// keep their digits (and a leading +). Empty means no number.
function normalizeMobile(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const cleaned = raw.replace(/[\s\-().]/g, '');
  if (!/^\+?\d{7,15}$/.test(cleaned)) throw new HttpError(400, 'The mobile number must have 7 to 15 digits (a + at the start is allowed).');
  const indian = /^(?:\+?91|0)(\d{10})$/.exec(cleaned);
  return indian ? indian[1] : cleaned;
}

function todayText(now) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// Customers. They are found by name or mobile number. Two customers may share a mobile number
// (for example family members), but the person is warned first and must confirm. A customer is
// never deleted: "isActive" switches one off.
function createCustomerService(db, { clock = () => new Date() } = {}) {
  const view = (row) => ({
    id: row.id,
    name: row.name,
    mobile: row.mobile,
    address: row.address || null,
    notes: row.notes || null,
    registeredOn: row.registered_on,
    isActive: row.is_active === 1,
    version: row.version,
    createdAt: row.created_at,
  });

  async function sameMobile(conn, branchId, mobile, exceptId) {
    if (!mobile) return [];
    const query = conn('customers').where({ branch_id: branchId, mobile });
    if (exceptId) query.whereNot({ id: exceptId });
    const rows = await query.select('id', 'name');
    return rows.map((row) => ({ id: row.id, name: row.name }));
  }

  function refuseDuplicate(duplicates) {
    const names = duplicates.map((duplicate) => duplicate.name).join(', ');
    throw new HttpError(409, `Another customer (${names}) already uses this mobile number.`, { code: 'DUPLICATE_MOBILE', duplicates });
  }

  // Unpaid amount of all issued invoices of each customer, worked out from the real records.
  const outstandingSql = `coalesce((select sum(b.balance_paise) from invoice_balances b where b.customer_id = c.id and b.status = 'issued'), 0)`;

  async function list({ search, includeInactive = false, limit = 50 } = {}) {
    const query = db('customers as c').select('c.*', db.raw(`${outstandingSql} as outstanding_paise`));
    if (!includeInactive) query.where('c.is_active', 1);
    if (search && search.trim()) {
      const text = search.trim().replace(/[%_\\]/g, (char) => `\\${char}`);
      const digits = text.replace(/[\s\-().]/g, '');
      query.where((builder) => {
        builder.whereRaw("c.name like ? escape '\\'", [`%${text}%`]);
        if (/^\+?\d+$/.test(digits)) builder.orWhereRaw("c.mobile like ? escape '\\'", [`%${digits}%`]);
      });
    }
    const rows = await query.orderByRaw('c.name collate nocase').orderBy('c.created_at').limit(Math.min(Math.max(limit, 1), MAX_LIST));
    return rows.map((row) => ({ ...view(row), outstandingPaise: row.outstanding_paise }));
  }

  // Everything about one customer, read from the real records of invoices, orders, payments and
  // old gold, so the totals can never disagree with them.
  async function profile(id) {
    const row = await db('customers').where({ id }).first();
    if (!row) throw new HttpError(404, 'That customer was not found.');

    const invoices = await db('invoice_balances as b')
      .join('invoices as i', 'i.id', 'b.invoice_id')
      .where('b.customer_id', id)
      .orderBy('i.invoice_date', 'desc').orderByRaw('i.rowid desc')
      .select('b.invoice_id', 'b.invoice_number', 'b.status', 'b.total_paise', 'b.received_paise', 'b.balance_paise', 'i.invoice_date');
    const orders = await db('orders').where({ customer_id: id }).orderBy('order_date', 'desc').orderByRaw('rowid desc')
      .select('id', 'order_number', 'status', 'order_date', 'expected_delivery_date');
    const payments = await db('payments').where({ customer_id: id }).orderBy('paid_on', 'desc').orderByRaw('rowid desc')
      .select('id', 'direction', 'purpose', 'method', 'amount_paise', 'paid_on', 'invoice_id', 'order_id', 'reference');
    const oldGold = await db('old_gold_exchanges as o')
      .join('metal_types as m', 'm.id', 'o.metal_type_id')
      .join('purities as p', 'p.id', 'o.purity_id')
      .where('o.customer_id', id)
      .orderBy('o.exchange_date', 'desc').orderByRaw('o.rowid desc')
      .select('o.id', 'o.exchange_kind', 'o.exchange_date', 'o.net_weight_mg', 'o.final_value_paise', 'o.status', 'm.name as metal_name', 'p.name as purity_name');

    const issued = invoices.filter((invoice) => invoice.status === 'issued');
    const sum = (rows, pick) => rows.reduce((total, entry) => total + pick(entry), 0);
    return {
      customer: view(row),
      totals: {
        invoiceCount: issued.length,
        invoicedPaise: sum(issued, (invoice) => invoice.total_paise),
        outstandingPaise: sum(issued, (invoice) => invoice.balance_paise),
        advancesReceivedPaise: sum(payments.filter((payment) => payment.direction === 'in' && payment.purpose === 'advance'), (payment) => payment.amount_paise),
        orderCount: orders.length,
      },
      invoices: invoices.map((invoice) => ({
        id: invoice.invoice_id, number: invoice.invoice_number, date: invoice.invoice_date, status: invoice.status,
        totalPaise: invoice.total_paise, receivedPaise: invoice.received_paise, balancePaise: invoice.balance_paise,
      })),
      orders: orders.map((order) => ({ id: order.id, number: order.order_number, status: order.status, date: order.order_date, expectedDeliveryDate: order.expected_delivery_date })),
      payments: payments.map((payment) => ({
        id: payment.id, direction: payment.direction, purpose: payment.purpose, method: payment.method,
        amountPaise: payment.amount_paise, paidOn: payment.paid_on, invoiceId: payment.invoice_id, orderId: payment.order_id, reference: payment.reference || null,
      })),
      oldGold: oldGold.map((entry) => ({
        id: entry.id, kind: entry.exchange_kind, date: entry.exchange_date, metal: `${entry.metal_name} ${entry.purity_name}`,
        netWeightMg: entry.net_weight_mg, finalValuePaise: entry.final_value_paise, status: entry.status,
      })),
    };
  }

  async function create(actor, input) {
    const mobile = normalizeMobile(input.mobile);
    return db.transaction(async (trx) => {
      const earlier = await trx('customers').where({ branch_id: actor.branch_id, idempotency_key: input.idempotencyKey }).first();
      if (earlier) {
        const sameRequest = earlier.created_by === actor.id && earlier.name === input.name && earlier.mobile === mobile;
        if (!sameRequest) throw new HttpError(409, 'That request code was already used for a different customer.', { code: 'IDEMPOTENCY_KEY_REUSED' });
        return { replayed: true, customer: view(earlier) };
      }
      if (!input.allowDuplicateMobile) {
        const duplicates = await sameMobile(trx, actor.branch_id, mobile);
        if (duplicates.length) refuseDuplicate(duplicates);
      }

      const id = randomUUID();
      await trx('customers').insert({
        id,
        branch_id: actor.branch_id,
        created_by: actor.id,
        idempotency_key: input.idempotencyKey,
        name: input.name,
        mobile,
        address: input.address || null,
        notes: input.notes || null,
        registered_on: todayText(clock()),
      });
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'customer_created', module: 'customers', recordId: id, next: { name: input.name, mobile } });
      return { replayed: false, customer: view(await trx('customers').where({ id }).first()) };
    });
  }

  async function update(actor, id, input) {
    return db.transaction(async (trx) => {
      const row = await trx('customers').where({ id }).first();
      if (!row) throw new HttpError(404, 'That customer was not found.');
      if (row.version !== input.expectedVersion) {
        throw new HttpError(409, 'Someone else changed this customer. Check it and try again.', { code: 'CUSTOMER_CHANGED', current: view(row) });
      }

      const changes = {};
      if (input.name !== undefined) changes.name = input.name;
      if (input.mobile !== undefined) changes.mobile = normalizeMobile(input.mobile);
      if (input.address !== undefined) changes.address = input.address || null;
      if (input.notes !== undefined) changes.notes = input.notes || null;
      if (input.isActive !== undefined) changes.is_active = input.isActive ? 1 : 0;
      const changedKeys = Object.keys(changes).filter((key) => changes[key] !== row[key]);
      if (changedKeys.length === 0) throw new HttpError(400, 'Nothing was changed.');

      if (changedKeys.includes('mobile') && !input.allowDuplicateMobile) {
        const duplicates = await sameMobile(trx, actor.branch_id, changes.mobile, id);
        if (duplicates.length) refuseDuplicate(duplicates);
      }

      const updated = await trx('customers').where({ id, version: input.expectedVersion }).update({ ...changes, updated_at: clock().toISOString(), version: input.expectedVersion + 1 });
      if (updated !== 1) throw new HttpError(409, 'Someone else changed this customer. Try again.', { code: 'CUSTOMER_CHANGED' });
      const previous = {};
      const next = {};
      for (const key of changedKeys) { previous[key] = row[key]; next[key] = changes[key]; }
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'customer_updated', module: 'customers', recordId: id, previous, next });
      return { customer: view(await trx('customers').where({ id }).first()) };
    });
  }

  return { list, profile, create, update };
}

module.exports = { createCustomerService, normalizeMobile };
