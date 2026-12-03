const { randomUUID } = require('node:crypto');
const { HttpError } = require('../utils/httpError');
const { formatRupeesIndian } = require('../utils/money');
const { writeAudit } = require('./audit');
const { localDate } = require('./invoices');

const MAX_LIST = 300;
const rupees = (paise) => `Rs. ${formatRupeesIndian(paise)}`;

// Shop expenses (rent, electricity, salaries...). An expense is never deleted or edited: a mistake
// is cancelled with a reason (the row stays, marked cancelled) and entered again correctly.
// Cancelled expenses are left out of every total.
function createExpenseService(db, { clock = () => new Date() } = {}) {
  const view = (row) => ({
    id: row.id,
    date: row.expense_date,
    categoryId: row.category_id,
    category: row.category_name,
    description: row.description,
    amountPaise: row.amount_paise,
    method: row.payment_method,
    status: row.status,
    notes: row.notes || null,
    version: row.version,
    createdBy: row.created_by_name || null,
    createdAt: row.created_at,
  });

  const query = (conn) => conn('expenses as e')
    .join('expense_categories as c', 'c.id', 'e.category_id')
    .leftJoin('users as u', 'u.id', 'e.created_by')
    .select('e.*', 'c.name as category_name', 'u.display_name as created_by_name');

  async function listCategories({ includeInactive = false } = {}) {
    const rows = db('expense_categories');
    if (!includeInactive) rows.where('is_active', 1);
    return (await rows.orderByRaw('name collate nocase')).map((row) => ({ id: row.id, name: row.name, isActive: row.is_active === 1, version: row.version }));
  }

  async function createCategory(actor, { name }) {
    return db.transaction(async (trx) => {
      const same = await trx('expense_categories').whereRaw('lower(name) = lower(?)', [name]).first();
      if (same) throw new HttpError(409, `There is already an expense category called "${same.name}".`, { code: 'DUPLICATE_NAME' });
      const id = randomUUID();
      await trx('expense_categories').insert({ id, branch_id: actor.branch_id, created_by: actor.id, name });
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'expense_category_created', module: 'expenses', recordId: id, next: { name } });
      return { id, name, isActive: true, version: 1 };
    });
  }

  async function setCategoryActive(actor, id, { expectedVersion, isActive }) {
    return db.transaction(async (trx) => {
      const row = await trx('expense_categories').where({ id }).first();
      if (!row) throw new HttpError(404, 'That expense category was not found.');
      if (row.version !== expectedVersion) throw new HttpError(409, 'Someone else changed this category. Check it and try again.', { code: 'CATEGORY_CHANGED' });
      if ((row.is_active === 1) === isActive) throw new HttpError(400, 'Nothing was changed.');
      const updated = await trx('expense_categories').where({ id, version: expectedVersion }).update({ is_active: isActive ? 1 : 0, updated_at: clock().toISOString(), version: expectedVersion + 1 });
      if (updated !== 1) throw new HttpError(409, 'Someone else changed this category. Try again.', { code: 'CATEGORY_CHANGED' });
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'expense_category_updated', module: 'expenses', recordId: id, previous: { isActive: row.is_active === 1 }, next: { isActive } });
      return { id, name: row.name, isActive, version: expectedVersion + 1 };
    });
  }

  async function list({ from, to, categoryId, includeCancelled = false, limit = 100 } = {}) {
    const rows = query(db);
    if (from) rows.where('e.expense_date', '>=', from);
    if (to) rows.where('e.expense_date', '<=', to);
    if (categoryId) rows.where('e.category_id', categoryId);
    if (!includeCancelled) rows.where('e.status', 'active');
    const found = await rows.orderBy('e.expense_date', 'desc').orderByRaw('e.rowid desc').limit(Math.min(Math.max(limit, 1), MAX_LIST));

    const totalRows = db('expenses').where('status', 'active');
    if (from) totalRows.where('expense_date', '>=', from);
    if (to) totalRows.where('expense_date', '<=', to);
    if (categoryId) totalRows.where('category_id', categoryId);
    const total = await totalRows.sum({ paise: 'amount_paise' }).first();
    return { expenses: found.map(view), totalPaise: total.paise || 0 };
  }

  async function create(actor, input) {
    return db.transaction(async (trx) => {
      const earlier = await query(trx).where({ 'e.branch_id': actor.branch_id, 'e.idempotency_key': input.idempotencyKey }).first();
      if (earlier) {
        if (earlier.created_by !== actor.id || earlier.amount_paise !== input.amountPaise || earlier.category_id !== input.categoryId) {
          throw new HttpError(409, 'That request code was already used for a different expense.', { code: 'IDEMPOTENCY_KEY_REUSED' });
        }
        return { replayed: true, expense: view(earlier) };
      }
      const category = await trx('expense_categories').where({ id: input.categoryId }).first();
      if (!category) throw new HttpError(404, 'That expense category was not found.');
      if (category.is_active !== 1) throw new HttpError(409, `The category "${category.name}" is switched off. Choose another one.`, { code: 'CATEGORY_INACTIVE' });
      const today = localDate(clock());
      const date = input.date || today;
      if (date > today) throw new HttpError(400, 'An expense cannot be dated in the future.');

      const id = randomUUID();
      await trx('expenses').insert({
        id, branch_id: actor.branch_id, created_by: actor.id, idempotency_key: input.idempotencyKey,
        expense_date: date, category_id: category.id, description: input.description, amount_paise: input.amountPaise,
        payment_method: input.method, notes: input.notes || null,
      });
      await writeAudit(trx, {
        branchId: actor.branch_id, user: actor, action: 'expense_recorded', module: 'expenses', recordId: id,
        next: { category: category.name, description: input.description, amountPaise: input.amountPaise, method: input.method, date },
      });
      return { replayed: false, expense: view(await query(trx).where('e.id', id).first()) };
    });
  }

  async function cancel(actor, id, { expectedVersion, reason }) {
    return db.transaction(async (trx) => {
      const row = await query(trx).where('e.id', id).first();
      if (!row) throw new HttpError(404, 'That expense was not found.');
      if (row.status === 'cancelled') throw new HttpError(409, 'That expense is already cancelled.', { code: 'ALREADY_CANCELLED' });
      if (row.version !== expectedVersion) throw new HttpError(409, 'Someone else changed this expense. Check it and try again.', { code: 'EXPENSE_CHANGED', current: view(row) });
      const notes = `${row.notes ? `${row.notes} | ` : ''}Cancelled: ${reason}`;
      const updated = await trx('expenses').where({ id, version: expectedVersion }).update({ status: 'cancelled', notes, updated_at: clock().toISOString(), version: expectedVersion + 1 });
      if (updated !== 1) throw new HttpError(409, 'Someone else changed this expense. Try again.', { code: 'EXPENSE_CHANGED' });
      await writeAudit(trx, {
        branchId: actor.branch_id, user: actor, action: 'expense_cancelled', module: 'expenses', recordId: id,
        previous: { status: 'active', amountPaise: row.amount_paise, description: row.description }, next: { status: 'cancelled', reason, text: `${rupees(row.amount_paise)} ${row.category_name}` },
      });
      return { expense: view(await query(trx).where('e.id', id).first()) };
    });
  }

  return { listCategories, createCategory, setCategoryActive, list, create, cancel };
}

module.exports = { createExpenseService };
