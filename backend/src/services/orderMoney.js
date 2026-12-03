// How much advance money is still held for an order: the advances taken (minus any refunded), less
// what has already been applied to issued invoices. Worked out from the real payment and invoice
// rows, so it can never disagree with them.
async function advanceAvailable(conn, orderId) {
  const net = await conn('payments').where({ order_id: orderId }).whereNull('invoice_id')
    .sum({ amount: conn.raw("case when direction = 'in' then amount_paise else -amount_paise end") }).first();
  const applied = await conn('invoices').where({ order_id: orderId, status: 'issued' }).sum({ amount: 'advance_applied_paise' }).first();
  return (net.amount || 0) - (applied.amount || 0);
}

// All the advance money taken for an order and not refunded (whether or not it was applied yet).
async function advanceTaken(conn, orderId) {
  const net = await conn('payments').where({ order_id: orderId }).whereNull('invoice_id')
    .sum({ amount: conn.raw("case when direction = 'in' then amount_paise else -amount_paise end") }).first();
  return net.amount || 0;
}

module.exports = { advanceAvailable, advanceTaken };
