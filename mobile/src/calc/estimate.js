// The estimate calculator. Money is whole paise, weight is whole milligrams and percentages are
// "basis points" (100 = 1%), so there is never a decimal-number error.
//
// ROUNDING RULE (one rule, used everywhere): every amount that comes from a multiplication or a
// percentage is rounded to the nearest paisa, and exactly half a paisa rounds UP. Each amount is
// rounded once, when it is worked out, and the rounded amounts are then added up.
//
//   metal value     = weight x rate per gram
//   making charge   = metal value x making percentage
//   subtotal        = metal value + making charge
//   discount        = a fixed amount, or subtotal x discount percentage
//   estimate total  = subtotal - discount
// Tax is not included: its rules have not been agreed yet.

// Divides two non-negative whole numbers and rounds half up. BigInt avoids losing digits when
// the numbers are large.
export function divideRoundHalfUp(numerator, denominator) {
  const top = BigInt(numerator);
  const bottom = BigInt(denominator);
  return Number((2n * top + bottom) / (2n * bottom));
}

// Reads text such as "12.5" as a whole number scaled by 10^decimals ("12.5" with 3 decimals is
// 12500). Returns null if the text is not a plain number with at most that many decimals and at
// most "wholeDigits" digits before the point. The limits keep every result well inside the range
// where JavaScript whole numbers are exact.
export function parseScaled(text, decimals, wholeDigits = 7) {
  const match = new RegExp(`^(\\d{1,${wholeDigits}})(?:\\.(\\d{1,${decimals}}))?$`).exec(String(text).trim());
  if (!match) return null;
  return Number(match[1]) * 10 ** decimals + Number((match[2] || '').padEnd(decimals, '0'));
}

export const parseGramsToMg = (text) => parseScaled(text, 3, 5); // up to 99,999.999 g
export const parseRupeesToPaise = (text) => parseScaled(text, 2, 7); // up to Rs. 9,999,999.99
export const parsePercentToBp = (text) => parseScaled(text, 2, 4);

// 725050 -> "7,250.50" (Indian digit grouping: 12,34,567.00).
export function formatRupees(paise) {
  const whole = String(Math.floor(paise / 100));
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `${grouped}.${String(paise % 100).padStart(2, '0')}`;
}

// 12500 -> "12.500"
export function formatGrams(mg) {
  return `${Math.floor(mg / 1000)}.${String(mg % 1000).padStart(3, '0')}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "2026-11-27" -> "27 Nov 2026"
export function formatDate(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text || '');
  return match ? `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}` : String(text || '');
}

// Chooses the rate per gram for a calculation. A rate typed by the person always wins; otherwise
// the last saved rate for the chosen metal and purity is used (and its date is reported, because
// a saved rate may be out of date). Returns { ok: true, ratePaise, source, effectiveDate } or
// { ok: false, message }.
export function chooseRate({ enteredText, saved }) {
  const typed = String(enteredText || '').trim();
  if (typed !== '') {
    const paise = parseRupeesToPaise(typed);
    if (paise === null || paise < 1) return { ok: false, message: 'Enter the rate as a number such as 7250.50 (at most 2 decimals).' };
    return { ok: true, ratePaise: paise, source: 'entered', effectiveDate: null };
  }
  if (saved) return { ok: true, ratePaise: saved.ratePerGramPaise, source: 'saved', effectiveDate: saved.effectiveDate };
  return { ok: false, message: 'There is no saved rate for this purity. Enter a rate.' };
}

// Works out one estimate. "input" holds the texts typed on the screen:
//   metalLabel, weightText, enteredRateText, saved (the cached rate or null),
//   makingPercentText, discountKind ('none' | 'amount' | 'percent'), discountText
// Returns { ok: true, result } or { ok: false, errors } where errors maps a field name to its message.
export function calculateEstimate(input) {
  const errors = {};

  const weightMg = parseGramsToMg(input.weightText);
  if (weightMg === null || weightMg < 1) errors.weight = 'Enter the metal weight in grams, such as 12.500 (at most 3 decimals).';

  const rate = chooseRate({ enteredText: input.enteredRateText, saved: input.saved });
  if (!rate.ok) errors.rate = rate.message;

  let makingBp = 0;
  if (String(input.makingPercentText || '').trim() !== '') {
    makingBp = parsePercentToBp(input.makingPercentText);
    if (makingBp === null || makingBp > 100000) errors.making = 'Enter the making charge as a percentage such as 12 or 8.5.';
  }

  let discountValue = 0;
  if (input.discountKind !== 'none') {
    discountValue = input.discountKind === 'amount' ? parseRupeesToPaise(input.discountText) : parsePercentToBp(input.discountText);
    if (discountValue === null) errors.discount = input.discountKind === 'amount' ? 'Enter the discount in rupees, such as 500.' : 'Enter the discount as a percentage such as 5.';
    else if (input.discountKind === 'percent' && discountValue > 10000) errors.discount = 'A discount cannot be more than 100%.';
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const metalValue = divideRoundHalfUp(BigInt(weightMg) * BigInt(rate.ratePaise), 1000);
  const makingCharge = divideRoundHalfUp(BigInt(metalValue) * BigInt(makingBp), 10000);
  const subtotal = metalValue + makingCharge;

  let discount = 0;
  if (input.discountKind === 'amount') discount = discountValue;
  else if (input.discountKind === 'percent') discount = divideRoundHalfUp(BigInt(subtotal) * BigInt(discountValue), 10000);
  if (discount > subtotal) return { ok: false, errors: { discount: 'The discount is more than the amount it is taken from.' } };

  return {
    ok: true,
    result: {
      weightMg,
      ratePaise: rate.ratePaise,
      rateSource: rate.source,
      rateDate: rate.effectiveDate,
      makingBp,
      metalValue,
      makingCharge,
      subtotal,
      discount,
      total: subtotal - discount,
    },
  };
}
