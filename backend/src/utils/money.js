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

module.exports = { parseRupeesToPaise, formatPaise };
