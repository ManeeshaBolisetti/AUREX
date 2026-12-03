const { randomUUID } = require('node:crypto');
const { HttpError } = require('../utils/httpError');
const { writeAudit } = require('./audit');

// Metal rates. Every rate ever entered is kept: a new rate is always a new row, an old row is
// never changed or deleted (the database itself refuses it). So the rate used on any past day
// can always be looked up, and a mistake is fixed by entering a corrected rate.

// One rate row with the names that people read (metal, purity, who entered it).
function rateQuery(db) {
  return db('metal_rates as r')
    .join('purities as p', 'p.id', 'r.purity_id')
    .join('metal_types as m', 'm.id', 'r.metal_type_id')
    .leftJoin('users as u', 'u.id', 'r.created_by')
    .select(
      'r.id', 'r.rate_per_gram_paise', 'r.effective_date', 'r.created_at', 'r.notes',
      'r.created_by', 'r.purity_id',
      'm.code as metal_code', 'm.name as metal_name', 'p.name as purity_name',
      'u.display_name as entered_by'
    );
}

function rateView(row) {
  return {
    id: row.id,
    metalCode: row.metal_code,
    metalName: row.metal_name,
    purity: row.purity_name,
    ratePerGramPaise: row.rate_per_gram_paise,
    effectiveDate: row.effective_date,
    enteredAt: row.created_at,
    enteredBy: row.entered_by || null,
    notes: row.notes || null,
  };
}

// Today's date on the shop PC, as 2026-11-27.
function todayText(now) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const parsed = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text;
}

// The metals and purities a rate can be entered for.
async function listPurities(db) {
  const rows = await db('purities as p')
    .join('metal_types as m', 'm.id', 'p.metal_type_id')
    .where({ 'p.is_active': 1, 'm.is_active': 1 })
    .select('m.code as metal_code', 'm.name as metal_name', 'p.name as purity_name', 'p.fineness_per_thousand')
    .orderBy([{ column: 'm.code' }, { column: 'p.fineness_per_thousand', order: 'desc' }]);
  return rows.map((row) => ({
    metalCode: row.metal_code,
    metalName: row.metal_name,
    purity: row.purity_name,
    finenessPerThousand: row.fineness_per_thousand,
  }));
}

// The newest rate for each purity: the latest effective date wins, and for the same date the
// rate entered last wins. Gold and silver purities are listed separately.
async function latestRates(db) {
  const rows = await db.raw(`
    select * from (
      select r.id, r.rate_per_gram_paise, r.effective_date, r.created_at, r.notes,
             m.code as metal_code, m.name as metal_name, p.name as purity_name,
             p.fineness_per_thousand, u.display_name as entered_by,
             row_number() over (partition by r.purity_id order by r.effective_date desc, r.created_at desc, r.rowid desc) as position
      from metal_rates r
      join purities p on p.id = r.purity_id
      join metal_types m on m.id = r.metal_type_id
      left join users u on u.id = r.created_by
    ) where position = 1
    order by metal_code, fineness_per_thousand desc
  `);
  return rows.map(rateView);
}

const MAX_HISTORY = 500;

// Every rate entered, newest first, optionally for one metal and purity.
async function rateHistory(db, { metalCode, purity, limit = 100 } = {}) {
  const query = rateQuery(db);
  if (metalCode) query.where('m.code', String(metalCode).toUpperCase());
  if (purity) query.where('p.name', purity);
  const rows = await query
    .orderBy([{ column: 'r.effective_date', order: 'desc' }, { column: 'r.created_at', order: 'desc' }])
    .orderByRaw('r.rowid desc')
    .limit(Math.min(Math.max(limit, 1), MAX_HISTORY));
  return rows.map(rateView);
}

// Adds a new rate row. "idempotencyKey" (made once by the screen when the person presses Save)
// makes a repeated request, for example from a weak connection or a double click, save only once.
async function addRate(db, actor, { metalCode, purity, ratePerGramPaise, effectiveDate, notes, idempotencyKey }, { clock = () => new Date() } = {}) {
  if (!Number.isInteger(ratePerGramPaise) || ratePerGramPaise < 1) {
    throw new HttpError(400, 'The rate must be a positive amount in whole paise.');
  }
  const today = todayText(clock());
  const date = effectiveDate || today;
  if (!isRealDate(date)) throw new HttpError(400, 'The date must look like 2026-11-27.');
  if (date > today) throw new HttpError(400, 'A rate cannot be dated in the future.');

  const found = await db('purities')
    .join('metal_types', 'metal_types.id', 'purities.metal_type_id')
    .where({ 'metal_types.code': String(metalCode).toUpperCase(), 'purities.name': purity, 'purities.is_active': 1 })
    .select('purities.id as purity_id', 'metal_types.id as metal_type_id')
    .first();
  if (!found) throw new HttpError(404, `There is no ${metalCode} purity called "${purity}".`);

  return db.transaction(async (trx) => {
    if (idempotencyKey) {
      const earlier = await trx('metal_rates').where({ branch_id: actor.branch_id, idempotency_key: idempotencyKey }).first();
      if (earlier) {
        const sameRequest = earlier.purity_id === found.purity_id && earlier.rate_per_gram_paise === ratePerGramPaise
          && earlier.effective_date === date && earlier.created_by === actor.id;
        if (!sameRequest) {
          throw new HttpError(409, 'That request code was already used for a different rate.', { code: 'IDEMPOTENCY_KEY_REUSED' });
        }
        // A repeat of a rate that was already saved: show the earlier result, add nothing.
        return { replayed: true, id: earlier.id, rate: rateView(await rateQuery(trx).where('r.id', earlier.id).first()) };
      }
    }

    const previous = await rateQuery(trx)
      .where('r.purity_id', found.purity_id)
      .orderBy([{ column: 'r.effective_date', order: 'desc' }, { column: 'r.created_at', order: 'desc' }])
      .orderByRaw('r.rowid desc')
      .first();

    const id = randomUUID();
    await trx('metal_rates').insert({
      id,
      branch_id: actor.branch_id,
      created_by: actor.id,
      idempotency_key: idempotencyKey || null,
      metal_type_id: found.metal_type_id,
      purity_id: found.purity_id,
      rate_per_gram_paise: ratePerGramPaise,
      effective_date: date,
      notes: notes || null,
    });
    await writeAudit(trx, {
      branchId: actor.branch_id,
      user: actor,
      action: 'rate_added',
      module: 'rates',
      recordId: id,
      previous: previous ? { ratePerGramPaise: previous.rate_per_gram_paise, effectiveDate: previous.effective_date } : undefined,
      next: { metal: String(metalCode).toUpperCase(), purity, ratePerGramPaise, effectiveDate: date, notes: notes || undefined },
    });
    return { replayed: false, id, rate: rateView(await rateQuery(trx).where('r.id', id).first()) };
  });
}

module.exports = { latestRates, rateHistory, listPurities, addRate };
