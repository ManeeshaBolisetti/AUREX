const { randomUUID } = require('node:crypto');
const { HttpError } = require('../utils/httpError');
const { writeAudit } = require('./audit');
const { nextNumber } = require('./documents');
const { advanceAvailable, advanceTaken } = require('./orderMoney');
const { localDate } = require('./invoices');

const MAX_LIST = 200;
const OPEN = ['new', 'in_progress', 'ready'];
// Where an open order may go next. Delivered needs an issued invoice; cancelled needs a reason.
const NEXT = {
  new: ['in_progress', 'ready', 'cancelled'],
  in_progress: ['new', 'ready', 'cancelled'],
  ready: ['in_progress', 'delivered', 'cancelled'],
};

// Custom jewellery orders. An order has one or more items, each with its own expected weight,
// making charge and price (fixed, or only estimated). An order never adds anything to stock by
// itself, and an order can be marked delivered only after an invoice has been issued for it (the
// database enforces that too). Cancelling an order does not refund the advance: the staff decide
// that separately. Orders are never deleted, and every change of stage is kept in the history.
function createOrderService(db, { clock = () => new Date() }) {
  const orderQuery = (conn) => conn('orders as o')
    .join('customers as c', 'c.id', 'o.customer_id')
    .leftJoin('users as u', 'u.id', 'o.created_by')
    .select('o.*', 'c.name as customer_name', 'c.mobile as customer_mobile', 'u.display_name as created_by_name',
      conn.raw('(select count(*) from order_items oi where oi.order_id = o.id) as item_count'),
      conn.raw("(select coalesce(sum(oi.amount_paise), 0) from order_items oi where oi.order_id = o.id) as quoted_paise"));

  const summaryView = (row) => ({
    id: row.id,
    number: row.order_number,
    customerId: row.customer_id,
    customerName: row.customer_name,
    status: row.status,
    date: row.order_date,
    expectedDeliveryDate: row.expected_delivery_date || null,
    deliveredOn: row.delivered_on || null,
    itemCount: row.item_count,
    quotedPaise: row.quoted_paise,
  });

  async function list({ status, group, customerId, search, limit = 50 } = {}) {
    const query = orderQuery(db);
    if (status) query.where('o.status', status);
    if (group === 'pending') query.whereIn('o.status', OPEN);
    if (group === 'completed') query.whereIn('o.status', ['delivered', 'cancelled']);
    if (customerId) query.where('o.customer_id', customerId);
    if (search && search.trim()) {
      const like = `%${search.trim().replace(/[%_\\]/g, (char) => `\\${char}`)}%`;
      query.where((builder) => builder.whereRaw("o.order_number like ? escape '\\'", [like]).orWhereRaw("c.name like ? escape '\\'", [like]));
    }
    const rows = await query.orderBy('o.expected_delivery_date').orderBy('o.order_date', 'desc').orderByRaw('o.rowid desc').limit(Math.min(Math.max(limit, 1), MAX_LIST));
    return rows.map(summaryView);
  }

  async function fetchDetail(conn, id) {
    const row = await orderQuery(conn).where('o.id', id).first();
    if (!row) throw new HttpError(404, 'That order was not found.');
    const items = await conn('order_items as oi')
      .join('metal_types as m', 'm.id', 'oi.metal_type_id')
      .join('purities as p', 'p.id', 'oi.purity_id')
      .where('oi.order_id', id)
      .orderBy('oi.line_no')
      .select('oi.*', 'm.code as metal_code', 'm.name as metal_name', 'p.name as purity_name',
        conn.raw("exists (select 1 from invoice_items ii join invoices i on i.id = ii.invoice_id where ii.order_item_id = oi.id and i.status = 'issued') as billed"));
    const history = await conn('order_status_history as h').leftJoin('users as u', 'u.id', 'h.created_by')
      .where('h.order_id', id).orderBy('h.created_at').orderByRaw('h.rowid').select('h.*', 'u.display_name as created_by_name');
    const invoices = await conn('invoice_balances as b').join('invoices as i', 'i.id', 'b.invoice_id').where('i.order_id', id)
      .orderByRaw('i.rowid').select('b.invoice_id', 'b.invoice_number', 'b.status', 'b.total_paise', 'b.balance_paise');
    return {
      order: {
        ...summaryView(row),
        customerMobile: row.customer_mobile || null,
        cancelReason: row.cancel_reason || null,
        notes: row.notes || null,
        createdBy: row.created_by_name || null,
        createdAt: row.created_at,
        version: row.version,
        advanceTakenPaise: await advanceTaken(conn, id),
        advanceAvailablePaise: await advanceAvailable(conn, id),
      },
      items: items.map((item) => ({
        id: item.id,
        lineNo: item.line_no,
        description: item.description,
        metalCode: item.metal_code,
        metal: item.metal_name,
        purity: item.purity_name,
        expectedWeightMg: item.expected_weight_mg,
        makingMethod: item.making_method,
        makingRateValue: item.making_rate_value,
        priceType: item.price_type,
        amountPaise: item.amount_paise,
        billed: Boolean(item.billed),
      })),
      history: history.map((entry) => ({ id: entry.id, from: entry.from_status, to: entry.to_status, note: entry.note || null, at: entry.created_at, by: entry.created_by_name || null })),
      invoices: invoices.map((invoice) => ({ id: invoice.invoice_id, number: invoice.invoice_number, status: invoice.status, totalPaise: invoice.total_paise, balancePaise: invoice.balance_paise })),
    };
  }

  async function itemColumns(conn, item, label) {
    const found = await conn('purities as p')
      .join('metal_types as m', 'm.id', 'p.metal_type_id')
      .where({ 'm.code': item.metalCode.toUpperCase(), 'p.name': item.purity, 'p.is_active': 1 })
      .select('m.id as metal_type_id', 'p.id as purity_id')
      .first();
    if (!found) throw new HttpError(404, `${label}there is no ${item.metalCode} purity called "${item.purity}".`);
    if (item.priceType === 'fixed' && !item.amountPaise) throw new HttpError(400, `${label}a fixed price needs an amount.`);
    return {
      description: item.description,
      metal_type_id: found.metal_type_id,
      purity_id: found.purity_id,
      expected_weight_mg: item.expectedWeightMg,
      making_method: item.making.method,
      making_rate_value: item.making.value,
      price_type: item.priceType,
      amount_paise: item.amountPaise ?? null,
    };
  }

  async function create(actor, input) {
    return db.transaction(async (trx) => {
      const earlier = await trx('orders').where({ branch_id: actor.branch_id, idempotency_key: input.idempotencyKey }).first();
      if (earlier) {
        if (earlier.created_by !== actor.id || earlier.customer_id !== input.customerId) throw new HttpError(409, 'That request code was already used for a different order.', { code: 'IDEMPOTENCY_KEY_REUSED' });
        return { replayed: true, ...(await fetchDetail(trx, earlier.id)) };
      }
      const customer = await trx('customers').where({ id: input.customerId, is_active: 1 }).first();
      if (!customer) throw new HttpError(404, 'That customer was not found, or has been switched off.');
      const today = localDate(clock());
      if (input.expectedDeliveryDate && input.expectedDeliveryDate < today) throw new HttpError(400, 'The expected delivery date cannot be in the past.');
      if (input.advance && !input.advance.method) throw new HttpError(400, 'Choose how the advance was paid.');

      const columns = [];
      for (const [index, item] of input.items.entries()) columns.push(await itemColumns(trx, item, `Item ${index + 1}: `));

      const id = randomUUID();
      const number = await nextNumber(trx, actor, 'order', { now: clock() });
      await trx('orders').insert({
        id, branch_id: actor.branch_id, created_by: actor.id, idempotency_key: input.idempotencyKey,
        order_number: number, customer_id: customer.id, status: 'new', order_date: today,
        expected_delivery_date: input.expectedDeliveryDate || null, notes: input.notes || null,
      });
      for (const [index, column] of columns.entries()) {
        await trx('order_items').insert({ id: randomUUID(), branch_id: actor.branch_id, created_by: actor.id, order_id: id, line_no: index + 1, ...column });
      }
      await trx('order_status_history').insert({ id: randomUUID(), branch_id: actor.branch_id, created_by: actor.id, order_id: id, from_status: null, to_status: 'new', note: 'Order booked' });
      if (input.advance) {
        await trx('payments').insert({
          id: randomUUID(), branch_id: actor.branch_id, created_by: actor.id, idempotency_key: input.idempotencyKey,
          direction: 'in', purpose: 'advance', customer_id: customer.id, order_id: id, method: input.advance.method,
          amount_paise: input.advance.amountPaise, paid_on: today, reference: input.advance.reference || null,
        });
      }
      await writeAudit(trx, {
        branchId: actor.branch_id, user: actor, action: 'order_booked', module: 'orders', recordId: id,
        next: { number, customerId: customer.id, items: input.items.length, expectedDeliveryDate: input.expectedDeliveryDate, advancePaise: input.advance ? input.advance.amountPaise : 0 },
      });
      return { replayed: false, ...(await fetchDetail(trx, id)) };
    });
  }

  async function loadOpen(trx, id, expectedVersion) {
    const row = await trx('orders').where({ id }).first();
    if (!row) throw new HttpError(404, 'That order was not found.');
    if (row.version !== expectedVersion) throw new HttpError(409, 'Someone else changed this order. Check it and try again.', { code: 'ORDER_CHANGED', current: summaryView(await orderQuery(trx).where('o.id', id).first()) });
    if (!OPEN.includes(row.status)) throw new HttpError(409, `This order is ${row.status}, so it cannot be changed.`, { code: 'ORDER_CLOSED' });
    return row;
  }

  async function bump(trx, row, changes = {}) {
    const updated = await trx('orders').where({ id: row.id, version: row.version }).update({ ...changes, updated_at: clock().toISOString(), version: row.version + 1 });
    if (updated !== 1) throw new HttpError(409, 'Someone else changed this order. Try again.', { code: 'ORDER_CHANGED' });
  }

  async function update(actor, id, input) {
    return db.transaction(async (trx) => {
      const row = await loadOpen(trx, id, input.expectedVersion);
      const changes = {};
      if (input.expectedDeliveryDate !== undefined) changes.expected_delivery_date = input.expectedDeliveryDate || null;
      if (input.notes !== undefined) changes.notes = input.notes || null;
      const keys = Object.keys(changes).filter((key) => changes[key] !== row[key]);
      if (keys.length === 0) throw new HttpError(400, 'Nothing was changed.');
      await bump(trx, row, changes);
      const previous = {};
      const next = {};
      for (const key of keys) { previous[key] = row[key]; next[key] = changes[key]; }
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'order_updated', module: 'orders', recordId: id, previous, next });
      return fetchDetail(trx, id);
    });
  }

  async function addItem(actor, id, input) {
    return db.transaction(async (trx) => {
      const row = await loadOpen(trx, id, input.expectedVersion);
      const column = await itemColumns(trx, input.item, '');
      const last = await trx('order_items').where({ order_id: id }).max({ n: 'line_no' }).first();
      const itemId = randomUUID();
      await trx('order_items').insert({ id: itemId, branch_id: actor.branch_id, created_by: actor.id, order_id: id, line_no: (last.n || 0) + 1, ...column });
      await bump(trx, row);
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'order_item_added', module: 'orders', recordId: itemId, next: { orderId: id, description: input.item.description, expectedWeightMg: input.item.expectedWeightMg, priceType: input.item.priceType, amountPaise: input.item.amountPaise } });
      return fetchDetail(trx, id);
    });
  }

  async function updateItem(actor, id, itemId, input) {
    return db.transaction(async (trx) => {
      const row = await loadOpen(trx, id, input.expectedVersion);
      const item = await trx('order_items').where({ id: itemId, order_id: id }).first();
      if (!item) throw new HttpError(404, 'That item is not part of the order.');
      const billed = await trx('invoice_items as ii').join('invoices as i', 'i.id', 'ii.invoice_id').where({ 'ii.order_item_id': itemId, 'i.status': 'issued' }).first();
      if (billed) throw new HttpError(409, 'That item is already on an invoice, so it cannot be changed.', { code: 'ORDER_ITEM_BILLED' });
      const column = await itemColumns(trx, input.item, '');
      const updated = await trx('order_items').where({ id: itemId, version: item.version }).update({ ...column, updated_at: clock().toISOString(), version: item.version + 1 });
      if (updated !== 1) throw new HttpError(409, 'Someone else changed this item. Try again.', { code: 'ORDER_CHANGED' });
      await bump(trx, row);
      await writeAudit(trx, {
        branchId: actor.branch_id, user: actor, action: 'order_item_updated', module: 'orders', recordId: itemId,
        previous: { description: item.description, expectedWeightMg: item.expected_weight_mg, priceType: item.price_type, amountPaise: item.amount_paise },
        next: { description: input.item.description, expectedWeightMg: input.item.expectedWeightMg, priceType: input.item.priceType, amountPaise: input.item.amountPaise },
      });
      return fetchDetail(trx, id);
    });
  }

  // Moves the order to its next stage. Delivered needs an issued invoice for the order; cancelled
  // needs a reason and does not refund anything by itself.
  async function changeStatus(actor, id, input) {
    return db.transaction(async (trx) => {
      const row = await loadOpen(trx, id, input.expectedVersion);
      if (!NEXT[row.status].includes(input.status)) throw new HttpError(409, `An order that is ${row.status.replace('_', ' ')} cannot go to ${input.status.replace('_', ' ')}.`, { code: 'ORDER_TRANSITION' });

      const changes = { status: input.status };
      if (input.status === 'delivered') {
        const invoice = await trx('invoices').where({ order_id: id, status: 'issued' }).first();
        if (!invoice) throw new HttpError(409, 'This order has no invoice yet. Make and issue the invoice first, then mark the order delivered.', { code: 'NO_INVOICE' });
        changes.delivered_on = localDate(clock());
      }
      if (input.status === 'cancelled') {
        if (!input.reason) throw new HttpError(400, 'Enter a reason for cancelling the order.');
        changes.cancel_reason = input.reason;
      }
      await bump(trx, row, changes);
      await trx('order_status_history').insert({
        id: randomUUID(), branch_id: actor.branch_id, created_by: actor.id, order_id: id, from_status: row.status, to_status: input.status,
        note: input.status === 'cancelled' ? input.reason : input.note || null,
      });
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: `order_${input.status}`, module: 'orders', recordId: id, previous: { status: row.status }, next: { status: input.status, note: input.note, reason: input.reason } });
      return fetchDetail(trx, id);
    });
  }

  return { list, get: (id) => fetchDetail(db, id), create, update, addItem, updateItem, changeStatus };
}

module.exports = { createOrderService };
