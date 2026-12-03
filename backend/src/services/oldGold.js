const { randomUUID } = require('node:crypto');
const { HttpError } = require('../utils/httpError');
const { formatRupeesIndian, multiplyDivideRoundHalfUp } = require('../utils/money');
const { writeAudit } = require('./audit');
const { latestRates } = require('./rates');
const { localDate } = require('./invoices');

const MAX_LIST = 200;
const rupees = (paise) => `Rs. ${formatRupeesIndian(paise)}`;

// Old gold from customers. It is NOT new stock: it is recorded here, with its testing and its
// value, in its own ledger (old_gold_ledger, never edited). It leaves that ledger only when it is
// processed: into a stock pool of the same metal and purity, or sold to a refiner.
//
//   cash_purchase   the shop bought it and paid the customer cash (a payment out is recorded)
//   exchange        taken against new jewellery: its value is credited on an invoice
//   advance_credit  kept as credit for a later purchase: also applied on an invoice later
//
//   value           = net weight x rate per gram of the (tested) purity, rounded half up
//   final value     = value - deduction (a fixed amount or a percentage of the value)
function createOldGoldService(db, { clock = () => new Date(), stock, payments }) {
  const detailQuery = (conn) => conn('old_gold_exchanges as e')
    .join('customers as c', 'c.id', 'e.customer_id')
    .join('metal_types as m', 'm.id', 'e.metal_type_id')
    .join('purities as p', 'p.id', 'e.purity_id')
    .leftJoin('purities as tp', 'tp.id', 'e.tested_purity_id')
    .leftJoin('invoices as i', 'i.id', 'e.related_invoice_id')
    .leftJoin('orders as o', 'o.id', 'e.related_order_id')
    .leftJoin('users as u', 'u.id', 'e.created_by')
    .select('e.*', 'c.name as customer_name', 'm.code as metal_code', 'm.name as metal_name', 'p.name as purity_name', 'tp.name as tested_purity_name',
      'i.invoice_number', 'o.order_number', 'u.display_name as created_by_name');

  const view = (row) => ({
    id: row.id,
    customerId: row.customer_id,
    customerName: row.customer_name,
    kind: row.exchange_kind,
    date: row.exchange_date,
    metalCode: row.metal_code,
    metal: row.metal_name,
    purity: row.purity_name,
    testedPurity: row.tested_purity_name || null,
    effectivePurity: row.tested_purity_name || row.purity_name,
    grossWeightMg: row.gross_weight_mg,
    stoneWeightMg: row.stone_weight_mg,
    netWeightMg: row.net_weight_mg,
    ratePerGramPaise: row.rate_per_gram_paise,
    valuationPaise: row.valuation_paise,
    deductionPaise: row.deduction_paise,
    finalValuePaise: row.final_value_paise,
    status: row.status,
    invoiceId: row.related_invoice_id,
    invoiceNumber: row.invoice_number || null,
    orderId: row.related_order_id,
    orderNumber: row.order_number || null,
    notes: row.notes || null,
    createdBy: row.created_by_name || null,
    createdAt: row.created_at,
    version: row.version,
  });

  async function fetchDetail(conn, id) {
    const row = await detailQuery(conn).where('e.id', id).first();
    if (!row) throw new HttpError(404, 'That old gold record was not found.');
    const ledger = await conn('old_gold_ledger as l')
      .leftJoin('stock_pools as sp', 'sp.id', 'l.stock_pool_id')
      .leftJoin('users as u', 'u.id', 'l.created_by')
      .where('l.exchange_id', id)
      .orderBy('l.created_at').orderByRaw('l.rowid')
      .select('l.*', 'sp.name as pool_name', 'u.display_name as created_by_name');
    return {
      exchange: view(row),
      ledger: ledger.map((entry) => ({ id: entry.id, type: entry.entry_type, weightChangeMg: entry.weight_change_mg, poolName: entry.pool_name || null, notes: entry.notes || null, createdAt: entry.created_at, createdBy: entry.created_by_name || null })),
    };
  }

  async function list({ customerId, status, kind, available, limit = 50 } = {}) {
    const query = detailQuery(db);
    if (customerId) query.where('e.customer_id', customerId);
    if (status) query.where('e.status', status);
    if (kind) query.where('e.exchange_kind', kind);
    // Credit that can still be applied to an invoice.
    if (available) query.whereIn('e.exchange_kind', ['exchange', 'advance_credit']).whereNot('e.status', 'cancelled').whereNull('e.related_invoice_id');
    const rows = await query.orderBy('e.exchange_date', 'desc').orderByRaw('e.rowid desc').limit(Math.min(Math.max(limit, 1), MAX_LIST));
    return rows.map(view);
  }

  // How much old gold the shop holds right now (in the old-gold ledger, not yet processed), by
  // metal and purity.
  async function holdings() {
    const rows = await db('old_gold_ledger as l')
      .join('old_gold_exchanges as e', 'e.id', 'l.exchange_id')
      .join('metal_types as m', 'm.id', 'e.metal_type_id')
      .join('purities as p', 'p.id', 'e.purity_id')
      .leftJoin('purities as tp', 'tp.id', 'e.tested_purity_id')
      .groupBy('e.id', 'm.code', 'm.name', 'p.name', 'tp.name', 'p.fineness_per_thousand')
      .havingRaw('sum(l.weight_change_mg) > 0')
      .select('m.code as metal_code', 'm.name as metal_name', db.raw('coalesce(tp.name, p.name) as purity'), 'p.fineness_per_thousand')
      .sum({ weight: 'l.weight_change_mg' });
    const groups = new Map();
    for (const row of rows) {
      const key = `${row.metal_code}|${row.purity}`;
      const group = groups.get(key) || { metalCode: row.metal_code, metal: row.metal_name, purity: row.purity, weightMg: 0, records: 0 };
      group.weightMg += row.weight;
      group.records += 1;
      groups.set(key, group);
    }
    return [...groups.values()].sort((a, b) => a.metalCode.localeCompare(b.metalCode) || a.purity.localeCompare(b.purity));
  }

  async function findPurity(conn, metalCode, purity) {
    const found = await conn('purities as p')
      .join('metal_types as m', 'm.id', 'p.metal_type_id')
      .where({ 'm.code': String(metalCode).toUpperCase(), 'p.name': purity, 'p.is_active': 1 })
      .select('m.id as metal_type_id', 'm.code as metal_code', 'p.id as purity_id')
      .first();
    if (!found) throw new HttpError(404, `There is no ${metalCode} purity called "${purity}".`);
    return found;
  }

  async function rateFor(conn, metalCode, purity, entered) {
    if (entered) return entered;
    const saved = (await latestRates(conn)).find((rate) => rate.metalCode === String(metalCode).toUpperCase() && rate.purity === purity);
    if (!saved) throw new HttpError(400, `No rate is saved for ${metalCode} ${purity}. Enter the rate.`, { code: 'NO_RATE' });
    return saved.ratePerGramPaise;
  }

  // The value of the gold and what is taken off it. A percentage deduction is worked out on the
  // value and rounded half up.
  function valueOf(netWeightMg, ratePerGramPaise, deduction, currentDeductionPaise = 0) {
    const valuation = multiplyDivideRoundHalfUp(netWeightMg, ratePerGramPaise, 1000);
    let deductionPaise = currentDeductionPaise;
    if (deduction) deductionPaise = deduction.kind === 'percent' ? multiplyDivideRoundHalfUp(valuation, deduction.value, 10000) : deduction.value;
    if (deductionPaise > valuation) throw new HttpError(400, 'The deduction cannot be more than the value of the gold.');
    return { valuation, deductionPaise, finalValue: valuation - deductionPaise };
  }

  async function ledgerRow(trx, actor, exchangeId, entryType, weightChangeMg, notes, stockPoolId) {
    await trx('old_gold_ledger').insert({
      id: randomUUID(), branch_id: actor.branch_id, created_by: actor.id, exchange_id: exchangeId,
      entry_type: entryType, weight_change_mg: weightChangeMg, stock_pool_id: stockPoolId || null, notes: notes || null,
    });
  }

  async function create(actor, input) {
    return db.transaction(async (trx) => {
      const earlier = await trx('old_gold_exchanges').where({ branch_id: actor.branch_id, idempotency_key: input.idempotencyKey }).first();
      if (earlier) {
        if (earlier.created_by !== actor.id || earlier.customer_id !== input.customerId || earlier.gross_weight_mg !== input.grossWeightMg) {
          throw new HttpError(409, 'That request code was already used for a different old gold record.', { code: 'IDEMPOTENCY_KEY_REUSED' });
        }
        return { replayed: true, ...(await fetchDetail(trx, earlier.id)) };
      }
      const customer = await trx('customers').where({ id: input.customerId, is_active: 1 }).first();
      if (!customer) throw new HttpError(404, 'That customer was not found, or has been switched off.');
      const stone = input.stoneWeightMg || 0;
      const net = input.grossWeightMg - stone;
      if (net < 1) throw new HttpError(400, 'The net weight must be more than zero (gross weight minus stone weight).');
      if (input.kind === 'cash_purchase' && !input.paymentMethod) throw new HttpError(400, 'Choose how the customer was paid.');

      const found = await findPurity(trx, input.metalCode, input.purity);
      const rate = await rateFor(trx, input.metalCode, input.purity, input.ratePerGramPaise);
      const { valuation, deductionPaise, finalValue } = valueOf(net, rate, input.deduction);
      if (finalValue < 1) throw new HttpError(400, 'The final value must be more than zero.');

      const id = randomUUID();
      const today = localDate(clock());
      await trx('old_gold_exchanges').insert({
        id, branch_id: actor.branch_id, created_by: actor.id, idempotency_key: input.idempotencyKey,
        customer_id: customer.id, exchange_kind: input.kind, exchange_date: today,
        metal_type_id: found.metal_type_id, purity_id: found.purity_id,
        gross_weight_mg: input.grossWeightMg, stone_weight_mg: stone, net_weight_mg: net,
        rate_per_gram_paise: rate, valuation_paise: valuation, deduction_paise: deductionPaise, final_value_paise: finalValue,
        status: 'received', notes: input.notes || null,
      });
      await ledgerRow(trx, actor, id, 'received', net, `Received from ${customer.name}`);

      if (input.kind === 'cash_purchase') {
        await trx('payments').insert({
          id: randomUUID(), branch_id: actor.branch_id, created_by: actor.id,
          direction: 'out', purpose: 'payment', customer_id: customer.id, method: input.paymentMethod, amount_paise: finalValue,
          paid_on: today, reference: `OLDGOLD:${id}`, notes: 'Paid for old gold bought',
        });
      }
      await writeAudit(trx, {
        branchId: actor.branch_id, user: actor, action: 'old_gold_received', module: 'old_gold', recordId: id,
        next: { customerId: customer.id, kind: input.kind, metal: found.metal_code, purity: input.purity, netWeightMg: net, ratePerGramPaise: rate, valuationPaise: valuation, deductionPaise, finalValuePaise: finalValue },
      });
      return { replayed: false, ...(await fetchDetail(trx, id)) };
    });
  }

  async function loadForChange(trx, id, expectedVersion) {
    const row = await trx('old_gold_exchanges').where({ id }).first();
    if (!row) throw new HttpError(404, 'That old gold record was not found.');
    if (row.version !== expectedVersion) {
      throw new HttpError(409, 'Someone else changed this record. Check it and try again.', { code: 'OLD_GOLD_CHANGED', current: view(await detailQuery(trx).where('e.id', id).first()) });
    }
    return row;
  }

  async function update(trx, row, changes) {
    const updated = await trx('old_gold_exchanges').where({ id: row.id, version: row.version }).update({ ...changes, updated_at: clock().toISOString(), version: row.version + 1 });
    if (updated !== 1) throw new HttpError(409, 'Someone else changed this record. Try again.', { code: 'OLD_GOLD_CHANGED' });
  }

  // Records the result of testing the gold: its real purity, and so its real value. Only before
  // the value has been used on an invoice or paid in cash.
  async function test(actor, id, input) {
    return db.transaction(async (trx) => {
      const row = await loadForChange(trx, id, input.expectedVersion);
      if (!['received', 'tested'].includes(row.status)) throw new HttpError(409, `This record is ${row.status}, so it cannot be tested.`, { code: 'OLD_GOLD_STATUS' });
      if (row.exchange_kind === 'cash_purchase') throw new HttpError(409, 'Gold bought for cash was paid for at its tested value. Test the gold before buying it.', { code: 'CASH_PURCHASE_FINAL' });
      if (row.related_invoice_id) throw new HttpError(409, 'This gold was already credited on an invoice, so its value can no longer change.', { code: 'ALREADY_USED' });

      const metal = await trx('metal_types').where({ id: row.metal_type_id }).first();
      const statedPurity = await trx('purities').where({ id: row.purity_id }).first();
      const testedName = input.testedPurity || (row.tested_purity_id ? (await trx('purities').where({ id: row.tested_purity_id }).first()).name : statedPurity.name);
      const found = await findPurity(trx, metal.code, testedName);
      const rate = await rateFor(trx, metal.code, testedName, input.ratePerGramPaise);
      const { valuation, deductionPaise, finalValue } = valueOf(row.net_weight_mg, rate, input.deduction, row.deduction_paise);
      if (finalValue < 1) throw new HttpError(400, 'The final value must be more than zero.');

      await update(trx, row, {
        tested_purity_id: found.purity_id === row.purity_id ? null : found.purity_id,
        rate_per_gram_paise: rate, valuation_paise: valuation, deduction_paise: deductionPaise, final_value_paise: finalValue,
        status: 'tested', notes: [row.notes, input.notes].filter(Boolean).join('\n') || null,
      });
      await ledgerRow(trx, actor, id, 'test_adjustment', 0, `Tested as ${testedName} (stated ${statedPurity.name}); rate ${rupees(rate)} per gram; final value ${rupees(finalValue)}${input.notes ? `. ${input.notes}` : ''}`);
      await writeAudit(trx, {
        branchId: actor.branch_id, user: actor, action: 'old_gold_tested', module: 'old_gold', recordId: id,
        previous: { purity: row.tested_purity_id ? 'tested earlier' : statedPurity.name, ratePerGramPaise: row.rate_per_gram_paise, valuationPaise: row.valuation_paise, deductionPaise: row.deduction_paise, finalValuePaise: row.final_value_paise },
        next: { testedPurity: testedName, ratePerGramPaise: rate, valuationPaise: valuation, deductionPaise, finalValuePaise: finalValue },
      });
      return fetchDetail(trx, id);
    });
  }

  // The gold has been melted or dealt with: it leaves the old-gold ledger, either into a stock
  // pool of the same metal and purity (its cost is what was paid or credited), or sold to a refiner.
  async function process(actor, id, input) {
    return db.transaction(async (trx) => {
      const row = await loadForChange(trx, id, input.expectedVersion);
      if (!['received', 'tested'].includes(row.status)) throw new HttpError(409, `This record is ${row.status}, so it cannot be processed.`, { code: 'OLD_GOLD_STATUS' });
      const detail = view(await detailQuery(trx).where('e.id', id).first());

      if (input.destination === 'stock') {
        const pool = await trx('stock_pools as sp')
          .join('metal_types as m', 'm.id', 'sp.metal_type_id').join('purities as p', 'p.id', 'sp.purity_id')
          .where('sp.id', input.poolId).select('sp.id', 'sp.name', 'm.code as metal_code', 'p.name as purity_name').first();
        if (!pool) throw new HttpError(404, 'That stock pool was not found.');
        if (pool.metal_code !== detail.metalCode || pool.purity_name !== detail.effectivePurity) {
          throw new HttpError(400, `${pool.name} holds ${pool.metal_code} ${pool.purity_name}, but this gold is ${detail.metalCode} ${detail.effectivePurity}. Choose a pool of the same metal and purity.`, { code: 'POOL_MISMATCH' });
        }
        await stock.addToPoolInTransaction(trx, actor, pool.id, row.net_weight_mg, row.final_value_paise, { reason: `Old gold processed (${detail.customerName})`, referenceType: 'old_gold', referenceId: id });
        await ledgerRow(trx, actor, id, 'processed_to_stock', -row.net_weight_mg, `Moved into stock pool ${pool.name}${input.notes ? `. ${input.notes}` : ''}`, pool.id);
      } else {
        await ledgerRow(trx, actor, id, 'sold_to_refiner', -row.net_weight_mg, input.notes);
      }
      await update(trx, row, { status: 'processed' });
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'old_gold_processed', module: 'old_gold', recordId: id, previous: { status: row.status }, next: { destination: input.destination, poolId: input.poolId, netWeightMg: row.net_weight_mg, notes: input.notes } });
      return fetchDetail(trx, id);
    });
  }

  async function cancel(actor, id, input) {
    return db.transaction(async (trx) => {
      const row = await loadForChange(trx, id, input.expectedVersion);
      if (!['received', 'tested'].includes(row.status)) throw new HttpError(409, `This record is ${row.status}, so it cannot be cancelled.`, { code: 'OLD_GOLD_STATUS' });
      if (row.related_invoice_id) throw new HttpError(409, 'This gold was credited on an invoice. Cancel that invoice first.', { code: 'ALREADY_USED' });

      if (row.exchange_kind === 'cash_purchase') {
        const paid = await trx('payments').where({ customer_id: row.customer_id, reference: `OLDGOLD:${id}` }).first();
        if (paid) await payments.reverseInTransaction(trx, actor, paid, { reason: `Old gold purchase cancelled: ${input.reason}` });
      }
      await ledgerRow(trx, actor, id, 'adjustment', -row.net_weight_mg, `Cancelled: ${input.reason}`);
      await update(trx, row, { status: 'cancelled', notes: [row.notes, `Cancelled: ${input.reason}`].filter(Boolean).join('\n') });
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'old_gold_cancelled', module: 'old_gold', recordId: id, previous: { status: row.status, finalValuePaise: row.final_value_paise }, next: { status: 'cancelled', reason: input.reason } });
      return fetchDetail(trx, id);
    });
  }

  return { list, get: (id) => fetchDetail(db, id), holdings, create, test, process, cancel };
}

module.exports = { createOldGoldService };
