const { HttpError } = require('../utils/httpError');
const { formatRupeesIndian } = require('../utils/money');
const { computeLine } = require('./pricing');
const { latestRates } = require('./rates');

// Turns the lines a person entered into complete, priced lines. The same code serves the
// preview, the estimate and the invoice, so what the person saw is exactly what is saved.
//
// A line is one of:
//   item   a piece of jewellery from stock (weights come from the piece)
//   pool   weighed metal from a stock pool (the weight is entered)
//   custom a made-to-order or other line with no stock effect (description and weights entered).
//          It can belong to an order item ("orderItemId"): then the item must be in the order the
//          invoice is for, and an item with an agreed fixed price must come to exactly that price.
// The rate is the latest saved rate for the metal and purity (with its date), unless an agreed
// rate was entered. The making charge method and rate are always entered per line.
async function resolveLines(conn, rawLines, { forSale, today, db, orderId, enforceFixedPrice = true }) {
  const latest = await latestRates(db || conn);
  const seenItems = new Set();
  const seenPools = new Set();
  const seenOrderItems = new Set();
  const lines = [];

  for (const [index, raw] of rawLines.entries()) {
    const label = `Line ${index + 1}`;
    let source;
    let orderItem = null;

    if (raw.kind === 'item') {
      if (seenItems.has(raw.itemId)) throw new HttpError(400, `${label}: the same item is listed twice.`);
      seenItems.add(raw.itemId);
      const row = await conn('items as i')
        .join('metal_types as m', 'm.id', 'i.metal_type_id')
        .join('purities as p', 'p.id', 'i.purity_id')
        .where('i.id', raw.itemId)
        .select('i.*', 'm.code as metal_code', 'm.name as metal_name', 'p.name as purity_name')
        .first();
      if (!row) throw new HttpError(404, `${label}: that item was not found.`);
      if (forSale && row.status !== 'available') throw new HttpError(409, `${label}: ${row.item_code} is not available (it is ${row.status}).`, { code: 'ITEM_NOT_AVAILABLE' });
      source = {
        itemId: row.id, itemCode: row.item_code, description: row.name,
        metalTypeId: row.metal_type_id, purityId: row.purity_id,
        metalCode: row.metal_code, metalName: row.metal_name, purityName: row.purity_name,
        grossWeightMg: row.gross_weight_mg, stoneWeightMg: row.stone_weight_mg, netWeightMg: row.net_weight_mg,
      };
    } else if (raw.kind === 'pool') {
      if (seenPools.has(raw.poolId)) throw new HttpError(400, `${label}: the same stock pool is listed twice.`);
      seenPools.add(raw.poolId);
      const row = await conn('stock_pools as sp')
        .join('metal_types as m', 'm.id', 'sp.metal_type_id')
        .join('purities as p', 'p.id', 'sp.purity_id')
        .where('sp.id', raw.poolId)
        .select('sp.*', 'm.code as metal_code', 'm.name as metal_name', 'p.name as purity_name')
        .first();
      if (!row) throw new HttpError(404, `${label}: that stock pool was not found.`);
      if (forSale && row.current_weight_mg < raw.weightMg) throw new HttpError(409, `${label}: ${row.name} has only ${row.current_weight_mg} mg left.`, { code: 'NOT_ENOUGH_STOCK' });
      source = {
        poolId: row.id, itemCode: null, description: `${row.name} (by weight)`,
        metalTypeId: row.metal_type_id, purityId: row.purity_id,
        metalCode: row.metal_code, metalName: row.metal_name, purityName: row.purity_name,
        grossWeightMg: raw.weightMg, stoneWeightMg: 0, netWeightMg: raw.weightMg,
      };
    } else {
      const found = await conn('purities as p')
        .join('metal_types as m', 'm.id', 'p.metal_type_id')
        .where({ 'm.code': raw.metalCode.toUpperCase(), 'p.name': raw.purity, 'p.is_active': 1 })
        .select('m.id as metal_type_id', 'p.id as purity_id', 'm.code as metal_code', 'm.name as metal_name', 'p.name as purity_name')
        .first();
      if (!found) throw new HttpError(404, `${label}: there is no ${raw.metalCode} purity called "${raw.purity}".`);
      const stone = raw.stoneWeightMg || 0;
      if (raw.grossWeightMg - stone < 1) throw new HttpError(400, `${label}: the net metal weight must be more than zero.`);
      source = {
        description: raw.description, itemCode: null, metalTypeId: found.metal_type_id, purityId: found.purity_id,
        metalCode: found.metal_code, metalName: found.metal_name, purityName: found.purity_name,
        grossWeightMg: raw.grossWeightMg, stoneWeightMg: stone, netWeightMg: raw.grossWeightMg - stone,
      };

      if (raw.orderItemId) {
        if (!orderId) throw new HttpError(400, `${label}: this line belongs to an order, so choose the order for the invoice.`);
        if (seenOrderItems.has(raw.orderItemId)) throw new HttpError(400, `${label}: the same order item is listed twice.`);
        seenOrderItems.add(raw.orderItemId);
        orderItem = await conn('order_items').where({ id: raw.orderItemId, order_id: orderId }).first();
        if (!orderItem) throw new HttpError(404, `${label}: that item is not part of the order.`);
        if (forSale) {
          const billed = await conn('invoice_items as ii').join('invoices as i', 'i.id', 'ii.invoice_id').where({ 'ii.order_item_id': raw.orderItemId, 'i.status': 'issued' }).first();
          if (billed) throw new HttpError(409, `${label}: that order item is already on an invoice.`, { code: 'ORDER_ITEM_BILLED' });
        }
        source.orderItemId = orderItem.id;
      }
    }

    let ratePerGramPaise;
    let rateDate;
    let rateSource;
    if (raw.ratePerGramPaise) {
      ratePerGramPaise = raw.ratePerGramPaise;
      rateDate = today;
      rateSource = 'entered';
    } else {
      const saved = latest.find((rate) => rate.metalCode === source.metalCode && rate.purity === source.purityName);
      if (!saved) throw new HttpError(400, `${label}: no rate is saved for ${source.metalName} ${source.purityName}. Enter the agreed rate.`, { code: 'NO_RATE' });
      ratePerGramPaise = saved.ratePerGramPaise;
      rateDate = saved.effectiveDate;
      rateSource = 'saved';
    }

    const computed = computeLine({ netWeightMg: source.netWeightMg, ratePerGramPaise, makingMethod: raw.making.method, makingValue: raw.making.value });
    if (enforceFixedPrice && orderItem && orderItem.price_type === 'fixed' && computed.lineTotalPaise !== orderItem.amount_paise) {
      throw new HttpError(400, `${label}: this item has an agreed fixed price of Rs. ${formatRupeesIndian(orderItem.amount_paise)}, but the line comes to Rs. ${formatRupeesIndian(computed.lineTotalPaise)}. Change the rate or the making charge to match the price.`, {
        code: 'FIXED_PRICE_MISMATCH', agreedPaise: orderItem.amount_paise, metalValuePaise: computed.metalValuePaise,
      });
    }
    lines.push({
      lineNo: index + 1,
      kind: raw.kind,
      ...source,
      ratePerGramPaise,
      rateDate,
      rateSource,
      makingMethod: raw.making.method,
      makingRateValue: raw.making.value,
      ...computed,
    });
  }
  return lines;
}

module.exports = { resolveLines };
