const { randomUUID } = require('node:crypto');
const { HttpError } = require('../utils/httpError');
const { writeAudit } = require('./audit');
const { computeTotals } = require('./pricing');
const { resolveLines } = require('./lines');
const { nextNumber } = require('./documents');
const { localDate } = require('./invoices');

const MAX_LIST = 200;

// Estimates: a saved price quote. An estimate changes no stock and takes no money; it can be
// turned into an invoice later (the invoice remembers the estimate, and the estimate becomes
// "converted"). A saved estimate is not edited: cancel it and make a new one. The customer is
// optional because a walk-in may not be a customer yet.
function createEstimateService(db, { clock = () => new Date() }) {
  const summaryView = (row) => ({
    id: row.id,
    number: row.estimate_number,
    date: row.estimate_date,
    status: row.status,
    customerId: row.customer_id,
    customerName: row.customer_name || null,
    totalPaise: row.total_paise,
  });

  async function fetchDetail(conn, id) {
    const row = await conn('estimates as e')
      .leftJoin('customers as c', 'c.id', 'e.customer_id')
      .leftJoin('users as u', 'u.id', 'e.created_by')
      .where('e.id', id)
      .select('e.*', 'c.name as customer_name', 'c.mobile as customer_mobile', 'u.display_name as created_by_name')
      .first();
    if (!row) throw new HttpError(404, 'That estimate was not found.');
    const lines = await conn('estimate_items as l')
      .join('metal_types as m', 'm.id', 'l.metal_type_id')
      .join('purities as p', 'p.id', 'l.purity_id')
      .where('l.estimate_id', id)
      .orderBy('l.line_no')
      .select('l.*', 'm.code as metal_code', 'm.name as metal_name', 'p.name as purity_name');
    return {
      estimate: {
        ...summaryView(row),
        customerMobile: row.customer_mobile || null,
        itemsTotalPaise: row.items_total_paise,
        discountPaise: row.discount_paise,
        taxAmountPaise: row.tax_amount_paise,
        notes: row.notes || null,
        createdBy: row.created_by_name || null,
        createdAt: row.created_at,
        version: row.version,
      },
      lines: lines.map((line) => ({
        lineNo: line.line_no,
        description: line.description,
        metalCode: line.metal_code,
        metal: line.metal_name,
        purity: line.purity_name,
        weightMg: line.weight_mg,
        ratePerGramPaise: line.rate_per_gram_paise,
        rateDate: line.rate_date,
        metalValuePaise: line.metal_value_paise,
        makingMethod: line.making_method,
        makingRateValue: line.making_rate_value,
        makingChargePaise: line.making_charge_paise,
        lineTotalPaise: line.line_total_paise,
      })),
    };
  }

  async function list({ search, status, customerId, limit = 50 } = {}) {
    const query = db('estimates as e').leftJoin('customers as c', 'c.id', 'e.customer_id')
      .select('e.id', 'e.estimate_number', 'e.estimate_date', 'e.status', 'e.customer_id', 'e.total_paise', 'c.name as customer_name');
    if (status) query.where('e.status', status);
    if (customerId) query.where('e.customer_id', customerId);
    if (search && search.trim()) {
      const like = `%${search.trim().replace(/[%_\\]/g, (char) => `\\${char}`)}%`;
      query.where((builder) => builder.whereRaw("e.estimate_number like ? escape '\\'", [like]).orWhereRaw("c.name like ? escape '\\'", [like]));
    }
    const rows = await query.orderBy('e.estimate_date', 'desc').orderByRaw('e.rowid desc').limit(Math.min(Math.max(limit, 1), MAX_LIST));
    return rows.map(summaryView);
  }

  async function create(actor, input) {
    return db.transaction(async (trx) => {
      const earlier = await trx('estimates').where({ branch_id: actor.branch_id, idempotency_key: input.idempotencyKey }).first();
      if (earlier) {
        if (earlier.created_by !== actor.id) throw new HttpError(409, 'That request code was already used for a different estimate.', { code: 'IDEMPOTENCY_KEY_REUSED' });
        return { replayed: true, ...(await fetchDetail(trx, earlier.id)) };
      }
      if (input.customerId && !(await trx('customers').where({ id: input.customerId, is_active: 1 }).first())) {
        throw new HttpError(404, 'That customer was not found, or has been switched off.');
      }

      const today = localDate(clock());
      const lines = await resolveLines(trx, input.lines, { forSale: false, today, db: trx });
      const totals = computeTotals(lines.map((line) => line.lineTotalPaise), input.discount, 0);
      if (totals.discountPaise > totals.itemsTotalPaise) throw new HttpError(400, 'The discount cannot be more than the items total.');

      const id = randomUUID();
      const number = await nextNumber(trx, actor, 'estimate', { now: clock() });
      await trx('estimates').insert({
        id,
        branch_id: actor.branch_id,
        created_by: actor.id,
        idempotency_key: input.idempotencyKey,
        estimate_number: number,
        customer_id: input.customerId || null,
        estimate_date: today,
        status: 'issued',
        items_total_paise: totals.itemsTotalPaise,
        discount_paise: totals.discountPaise,
        tax_amount_paise: 0,
        total_paise: totals.totalPaise,
        notes: input.notes || null,
      });
      for (const line of lines) {
        await trx('estimate_items').insert({
          id: randomUUID(),
          branch_id: actor.branch_id,
          created_by: actor.id,
          estimate_id: id,
          line_no: line.lineNo,
          description: line.itemCode ? `${line.itemCode} ${line.description}` : line.description,
          metal_type_id: line.metalTypeId,
          purity_id: line.purityId,
          weight_mg: line.netWeightMg,
          rate_per_gram_paise: line.ratePerGramPaise,
          rate_date: line.rateDate,
          metal_value_paise: line.metalValuePaise,
          making_method: line.makingMethod,
          making_rate_value: line.makingRateValue,
          making_charge_paise: line.makingChargePaise,
          line_total_paise: line.lineTotalPaise,
        });
      }
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'estimate_created', module: 'estimates', recordId: id, next: { number, customerId: input.customerId || null, totalPaise: totals.totalPaise } });
      return { replayed: false, ...(await fetchDetail(trx, id)) };
    });
  }

  async function cancel(actor, id, { reason }) {
    return db.transaction(async (trx) => {
      const row = await trx('estimates').where({ id }).first();
      if (!row) throw new HttpError(404, 'That estimate was not found.');
      if (row.status !== 'issued') throw new HttpError(409, `That estimate is already ${row.status}.`, { code: 'ESTIMATE_NOT_OPEN' });
      await trx('estimates').where({ id, version: row.version }).update({ status: 'cancelled', notes: [row.notes, `Cancelled: ${reason}`].filter(Boolean).join('\n'), updated_at: clock().toISOString(), version: row.version + 1 });
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'estimate_cancelled', module: 'estimates', recordId: id, previous: { status: 'issued', number: row.estimate_number }, next: { status: 'cancelled', reason } });
      return fetchDetail(trx, id);
    });
  }

  return { create, cancel, list, get: (id) => fetchDetail(db, id) };
}

module.exports = { createEstimateService };
