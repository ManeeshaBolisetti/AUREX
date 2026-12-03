const { randomUUID } = require('node:crypto');
const { HttpError } = require('../utils/httpError');
const { writeAudit } = require('./audit');
const { localDate } = require('./invoices');

const MAX_LIST = 200;

// Suppliers and what is owed to them. What the shop owes a supplier is worked out from the
// records: purchases (bills from the supplier) minus returns, minus the payments made to them.
// A purchase here is the bill itself (a date, a reference and a total): the metal or pieces
// bought are added to stock separately on the Stock page. A supplier is never deleted: "isActive"
// switches one off.
function createSupplierService(db, { clock = () => new Date() } = {}) {
  const view = (row) => ({
    id: row.id,
    name: row.name,
    contactNumber: row.contact_number || null,
    address: row.address || null,
    notes: row.notes || null,
    isActive: row.is_active === 1,
    version: row.version,
    createdAt: row.created_at,
  });

  // Purchases are positive, returns negative; payments out are positive, money back is negative.
  const owedSql = `
    coalesce((select sum(case when pu.purchase_type = 'purchase' then pu.total_paise else -pu.total_paise end) from purchases pu where pu.supplier_id = s.id and pu.status = 'active'), 0)
    - coalesce((select sum(case when pa.direction = 'out' then pa.amount_paise else -pa.amount_paise end) from payments pa where pa.supplier_id = s.id), 0)`;

  async function list({ search, includeInactive = false, limit = 100 } = {}) {
    const query = db('suppliers as s').select('s.*', db.raw(`${owedSql} as owed_paise`));
    if (!includeInactive) query.where('s.is_active', 1);
    if (search && search.trim()) query.whereRaw("s.name like ? escape '\\'", [`%${search.trim().replace(/[%_\\]/g, (char) => `\\${char}`)}%`]);
    const rows = await query.orderByRaw('s.name collate nocase').limit(Math.min(Math.max(limit, 1), MAX_LIST));
    return rows.map((row) => ({ ...view(row), owedPaise: row.owed_paise }));
  }

  async function profile(id) {
    const row = await db('suppliers as s').where('s.id', id).select('s.*', db.raw(`${owedSql} as owed_paise`)).first();
    if (!row) throw new HttpError(404, 'That supplier was not found.');
    const purchases = await db('purchases').where({ supplier_id: id }).orderBy('purchase_date', 'desc').orderByRaw('rowid desc');
    const payments = await db('payments').where({ supplier_id: id }).orderBy('paid_on', 'desc').orderByRaw('rowid desc')
      .select('id', 'direction', 'method', 'amount_paise', 'paid_on', 'reference', 'notes', 'purchase_id', 'reverses_payment_id');
    return {
      supplier: { ...view(row), owedPaise: row.owed_paise },
      purchases: purchases.map((purchase) => ({
        id: purchase.id, type: purchase.purchase_type, date: purchase.purchase_date, referenceNo: purchase.reference_no || null,
        totalPaise: purchase.total_paise, status: purchase.status, notes: purchase.notes || null,
      })),
      payments: payments.map((payment) => ({
        id: payment.id, direction: payment.direction, method: payment.method, amountPaise: payment.amount_paise, paidOn: payment.paid_on,
        reference: payment.reference || null, notes: payment.notes || null, purchaseId: payment.purchase_id, isReversal: Boolean(payment.reverses_payment_id),
      })),
    };
  }

  async function create(actor, input) {
    return db.transaction(async (trx) => {
      const earlier = await trx('suppliers').where({ branch_id: actor.branch_id, idempotency_key: input.idempotencyKey }).first();
      if (earlier) {
        if (earlier.created_by !== actor.id || earlier.name !== input.name) throw new HttpError(409, 'That request code was already used for a different supplier.', { code: 'IDEMPOTENCY_KEY_REUSED' });
        return { replayed: true, supplier: view(earlier) };
      }
      const same = await trx('suppliers').whereRaw('lower(name) = lower(?)', [input.name]).first();
      if (same) throw new HttpError(409, `There is already a supplier called "${same.name}".`, { code: 'DUPLICATE_NAME' });

      const id = randomUUID();
      await trx('suppliers').insert({
        id, branch_id: actor.branch_id, created_by: actor.id, idempotency_key: input.idempotencyKey,
        name: input.name, contact_number: input.contactNumber || null, address: input.address || null, notes: input.notes || null,
      });
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'supplier_created', module: 'suppliers', recordId: id, next: { name: input.name } });
      return { replayed: false, supplier: view(await trx('suppliers').where({ id }).first()) };
    });
  }

  async function update(actor, id, input) {
    return db.transaction(async (trx) => {
      const row = await trx('suppliers').where({ id }).first();
      if (!row) throw new HttpError(404, 'That supplier was not found.');
      if (row.version !== input.expectedVersion) throw new HttpError(409, 'Someone else changed this supplier. Check it and try again.', { code: 'SUPPLIER_CHANGED', current: view(row) });

      const changes = {};
      if (input.name !== undefined) changes.name = input.name;
      if (input.contactNumber !== undefined) changes.contact_number = input.contactNumber || null;
      if (input.address !== undefined) changes.address = input.address || null;
      if (input.notes !== undefined) changes.notes = input.notes || null;
      if (input.isActive !== undefined) changes.is_active = input.isActive ? 1 : 0;
      const keys = Object.keys(changes).filter((key) => changes[key] !== row[key]);
      if (keys.length === 0) throw new HttpError(400, 'Nothing was changed.');
      if (keys.includes('name') && (await trx('suppliers').whereRaw('lower(name) = lower(?)', [changes.name]).whereNot({ id }).first())) {
        throw new HttpError(409, `There is already a supplier called "${changes.name}".`, { code: 'DUPLICATE_NAME' });
      }

      const updated = await trx('suppliers').where({ id, version: input.expectedVersion }).update({ ...changes, updated_at: clock().toISOString(), version: input.expectedVersion + 1 });
      if (updated !== 1) throw new HttpError(409, 'Someone else changed this supplier. Try again.', { code: 'SUPPLIER_CHANGED' });
      const previous = {};
      const next = {};
      for (const key of keys) { previous[key] = row[key]; next[key] = changes[key]; }
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'supplier_updated', module: 'suppliers', recordId: id, previous, next });
      return { supplier: view(await trx('suppliers').where({ id }).first()) };
    });
  }

  async function addPurchase(actor, supplierId, input) {
    return db.transaction(async (trx) => {
      const supplier = await trx('suppliers').where({ id: supplierId }).first();
      if (!supplier) throw new HttpError(404, 'That supplier was not found.');
      const earlier = await trx('purchases').where({ branch_id: actor.branch_id, idempotency_key: input.idempotencyKey }).first();
      if (earlier) {
        if (earlier.supplier_id !== supplierId || earlier.total_paise !== input.totalPaise) throw new HttpError(409, 'That request code was already used for a different purchase.', { code: 'IDEMPOTENCY_KEY_REUSED' });
        return { replayed: true, purchaseId: earlier.id };
      }
      const today = localDate(clock());
      const date = input.purchaseDate || today;
      if (date > today) throw new HttpError(400, 'A purchase cannot be dated in the future.');

      const id = randomUUID();
      await trx('purchases').insert({
        id, branch_id: actor.branch_id, created_by: actor.id, idempotency_key: input.idempotencyKey, supplier_id: supplierId,
        purchase_type: input.type || 'purchase', purchase_date: date, reference_no: input.referenceNo || null, total_paise: input.totalPaise, notes: input.notes || null,
      });
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'purchase_recorded', module: 'suppliers', recordId: id, next: { supplier: supplier.name, type: input.type || 'purchase', totalPaise: input.totalPaise, date } });
      return { replayed: false, purchaseId: id };
    });
  }

  async function cancelPurchase(actor, purchaseId, { reason }) {
    return db.transaction(async (trx) => {
      const row = await trx('purchases').where({ id: purchaseId }).first();
      if (!row) throw new HttpError(404, 'That purchase was not found.');
      if (row.status === 'cancelled') throw new HttpError(409, 'That purchase is already cancelled.', { code: 'ALREADY_CANCELLED' });
      await trx('purchases').where({ id: purchaseId, version: row.version }).update({
        status: 'cancelled', notes: [row.notes, `Cancelled: ${reason}`].filter(Boolean).join('\n'), updated_at: clock().toISOString(), version: row.version + 1,
      });
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'purchase_cancelled', module: 'suppliers', recordId: purchaseId, previous: { status: 'active', totalPaise: row.total_paise }, next: { status: 'cancelled', reason } });
      return { supplierId: row.supplier_id };
    });
  }

  return { list, profile, create, update, addPurchase, cancelPurchase };
}

module.exports = { createSupplierService };
