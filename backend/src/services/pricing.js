const { divideRoundHalfUp, multiplyDivideRoundHalfUp } = require('../utils/money');

// The shop's one rounding rule: every amount that comes from a multiplication or a percentage is
// rounded once, to the nearest paisa, with exactly half a paisa rounding UP. The rounded amounts
// are then added. Money is whole paise, weight whole milligrams, percentages "basis points"
// (100 = 1%), so no decimal-number error can happen.
//
//   metal value     = net weight x rate per gram
//   making charge   = percentage: metal value x percentage
//                     per_gram:   net weight x paise per gram
//                     fixed:      a fixed amount for the line
//   line total      = metal value + making charge
//   items total     = sum of line totals
//   discount        = a fixed amount, or items total x percentage
//   invoice total   = items total - discount + other charges (+ tax, which is zero for now)

const MAKING_METHODS = ['percentage', 'per_gram', 'fixed'];

function metalValue(netWeightMg, ratePerGramPaise) {
  return multiplyDivideRoundHalfUp(netWeightMg, ratePerGramPaise, 1000);
}

function makingCharge(method, value, netWeightMg, metalValuePaise) {
  if (method === 'percentage') return multiplyDivideRoundHalfUp(metalValuePaise, value, 10000);
  if (method === 'per_gram') return multiplyDivideRoundHalfUp(netWeightMg, value, 1000);
  if (method === 'fixed') return value;
  throw new Error(`Unknown making charge method: ${method}`);
}

function computeLine({ netWeightMg, ratePerGramPaise, makingMethod, makingValue }) {
  const metal = metalValue(netWeightMg, ratePerGramPaise);
  const making = makingCharge(makingMethod, makingValue, netWeightMg, metal);
  return { metalValuePaise: metal, makingChargePaise: making, lineTotalPaise: metal + making };
}

// discount is { kind: 'amount', value: paise } or { kind: 'percent', value: basis points }.
function computeTotals(lineTotals, discount, otherChargesPaise = 0) {
  const itemsTotal = lineTotals.reduce((sum, amount) => sum + amount, 0);
  let discountPaise = 0;
  if (discount) discountPaise = discount.kind === 'percent' ? multiplyDivideRoundHalfUp(itemsTotal, discount.value, 10000) : discount.value;
  return {
    itemsTotalPaise: itemsTotal,
    discountPaise,
    otherChargesPaise,
    taxAmountPaise: 0,
    totalPaise: itemsTotal - discountPaise + otherChargesPaise,
  };
}

// The Indian financial year (April to March) a date belongs to: "2026-11-27" -> "2026-27".
function fiscalYear(dateText) {
  const year = Number(dateText.slice(0, 4));
  const month = Number(dateText.slice(5, 7));
  const start = month >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

module.exports = { MAKING_METHODS, metalValue, makingCharge, computeLine, computeTotals, fiscalYear, divideRoundHalfUp };
