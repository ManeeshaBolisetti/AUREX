const { randomUUID } = require('node:crypto');
const { HttpError } = require('../utils/httpError');
const { writeAudit } = require('./audit');

// Rates. Phase 7 builds the full rate screens; for now this saves a rate (used by the server
// command "rate:add") and gives the phone the newest rate for every purity.

// The newest rate for each purity: the latest effective date wins, and for the same date the
// rate entered last wins. Gold and silver purities are listed separately.
async function latestRates(db) {
  const rows = await db.raw(`
    select * from (
      select r.id, r.rate_per_gram_paise, r.effective_date, r.created_at,
             m.code as metal_code, m.name as metal_name, p.name as purity_name,
             p.fineness_per_thousand,
             row_number() over (partition by r.purity_id order by r.effective_date desc, r.created_at desc, r.rowid desc) as position
      from metal_rates r
      join purities p on p.id = r.purity_id
      join metal_types m on m.id = r.metal_type_id
    ) where position = 1
    order by metal_code, fineness_per_thousand desc
  `);
  return rows.map((row) => ({
    metalCode: row.metal_code,
    metalName: row.metal_name,
    purity: row.purity_name,
    ratePerGramPaise: row.rate_per_gram_paise,
    effectiveDate: row.effective_date,
    enteredAt: row.created_at,
  }));
}

// Adds a new rate row. Old rows are never changed, so rate history stays complete.
async function addRate(db, actor, { metalCode, purity, ratePerGramPaise, effectiveDate, notes }) {
  if (!Number.isInteger(ratePerGramPaise) || ratePerGramPaise < 1) {
    throw new HttpError(400, 'The rate must be a positive amount in whole paise.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) || Number.isNaN(Date.parse(effectiveDate))) {
    throw new HttpError(400, 'The date must look like 2026-11-27.');
  }

  const found = await db('purities')
    .join('metal_types', 'metal_types.id', 'purities.metal_type_id')
    .where({ 'metal_types.code': String(metalCode).toUpperCase(), 'purities.name': purity })
    .select('purities.id as purity_id', 'metal_types.id as metal_type_id')
    .first();
  if (!found) throw new HttpError(404, `There is no ${metalCode} purity called "${purity}".`);

  const id = randomUUID();
  await db.transaction(async (trx) => {
    await trx('metal_rates').insert({
      id,
      branch_id: actor.branch_id,
      created_by: actor.id,
      metal_type_id: found.metal_type_id,
      purity_id: found.purity_id,
      rate_per_gram_paise: ratePerGramPaise,
      effective_date: effectiveDate,
      notes: notes || null,
    });
    await writeAudit(trx, {
      branchId: actor.branch_id,
      user: actor,
      action: 'rate_added',
      module: 'rates',
      recordId: id,
      next: { metal: String(metalCode).toUpperCase(), purity, ratePerGramPaise, effectiveDate },
    });
  });
  return { id };
}

module.exports = { latestRates, addRate };
