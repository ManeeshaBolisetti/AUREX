// Money is handled as whole paise (integers), never as decimal numbers.

// Turns text such as "7250.5" into 725050 paise. Accepts at most two decimal places and returns
// null for anything else. The text is read digit by digit, so no floating-point error can occur.
function parseRupeesToPaise(text) {
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(String(text).trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
}

// Turns 725050 into "7250.50".
function formatPaise(paise) {
  const whole = Math.trunc(paise / 100);
  const rest = String(Math.abs(paise % 100)).padStart(2, '0');
  return `${whole}.${rest}`;
}

// Turns 725050 into "7,250.50" with Indian digit grouping (12,34,567.00). Negative amounts keep their sign.
function formatRupeesIndian(paise) {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const whole = String(Math.floor(abs / 100));
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `${sign}${grouped}.${String(abs % 100).padStart(2, '0')}`;
}

// 5200 -> "5.200" (grams from whole milligrams).
function formatGrams(mg) {
  return `${mg < 0 ? '-' : ''}${Math.floor(Math.abs(mg) / 1000)}.${String(Math.abs(mg) % 1000).padStart(3, '0')}`;
}

// Divides whole numbers and rounds half up (the shop's one rounding rule). BigInt keeps every
// digit exact for large amounts. Both numbers must be zero or more, and the divisor above zero.
function divideRoundHalfUp(numerator, denominator) {
  const top = BigInt(numerator);
  const bottom = BigInt(denominator);
  return Number((2n * top + bottom) / (2n * bottom));
}

// Works out round(a x b / c) with the same half-up rule. BigInt keeps every digit exact even when
// a x b is larger than JavaScript can hold exactly. All three must be zero or more, and c above zero.
function multiplyDivideRoundHalfUp(a, b, c) {
  const bottom = BigInt(c);
  return Number((2n * BigInt(a) * BigInt(b) + bottom) / (2n * bottom));
}

module.exports = { parseRupeesToPaise, formatPaise, formatRupeesIndian, formatGrams, divideRoundHalfUp, multiplyDivideRoundHalfUp };
