const { HttpError } = require('../utils/httpError');
const { fiscalYear } = require('./pricing');

// Document numbers are handed out by the server inside the same transaction that saves the
// document, so two people can never get the same number and a failed save never uses one up.
//
//   invoice   INV/2026-27/0001   continuous within each financial year (April to March); the
//                                count starts again at 0001 on the first invoice of a new year
//   estimate  EST-000001         one continuous count
//   order     ORD-000001         one continuous count
async function nextNumber(trx, actor, kind, { now, invoiceDate } = {}) {
  const row = await trx('document_sequences').where({ branch_id: actor.branch_id, kind }).first();
  if (!row) throw new HttpError(500, `No number sequence is set up for ${kind}.`);

  let prefix = row.prefix;
  let padding = row.padding;
  let number = row.next_number;
  let text;
  if (kind === 'invoice') {
    prefix = `INV/${fiscalYear(invoiceDate)}/`;
    padding = 4;
    if (prefix !== row.prefix) number = 1;
    text = `${prefix}${String(number).padStart(padding, '0')}`;
  } else {
    text = `${prefix}-${String(number).padStart(padding, '0')}`;
  }

  const updated = await trx('document_sequences').where({ id: row.id, version: row.version })
    .update({ prefix, padding, next_number: number + 1, updated_at: now.toISOString(), version: row.version + 1 });
  if (updated !== 1) throw new HttpError(409, 'Another document was being numbered at the same moment. Try again.');
  return text;
}

module.exports = { nextNumber };
