// Money is handled as whole paise (integers), never as decimal numbers.

// "7250.5" -> 725050. At most 2 decimal places. Returns null for anything else. The text is read
// digit by digit, so no decimal-number error can happen.
export function parseRupeesToPaise(text) {
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(String(text).trim())
  if (!match) return null
  return Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'))
}

// 725050 -> "7,250.50" (Indian digit grouping: 12,34,567.00). A loss keeps its minus sign.
export function formatRupees(paise) {
  if (paise < 0) return `-${formatRupees(-paise)}`
  const whole = String(Math.floor(paise / 100))
  const last3 = whole.slice(-3)
  const rest = whole.slice(0, -3)
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3
  return `${grouped}.${String(paise % 100).padStart(2, '0')}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// "2026-11-27" -> "27 Nov 2026"
export function formatDate(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text || '')
  return match ? `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}` : String(text || '')
}

// Today's date on this computer, as "2026-11-27".
export function todayText(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

// "5.2" -> 5200 milligrams. At most 3 decimals. Returns null for anything else.
export function parseGramsToMg(text) {
  const match = /^(\d{1,6})(?:\.(\d{1,3}))?$/.exec(String(text).trim())
  if (!match) return null
  return Number(match[1]) * 1000 + Number((match[2] || '').padEnd(3, '0'))
}

// 5200 -> "5.200" (a negative change keeps its minus sign: -500 -> "-0.500")
export function formatGrams(mg) {
  const abs = Math.abs(mg)
  return `${mg < 0 ? '-' : ''}${Math.floor(abs / 1000)}.${String(abs % 1000).padStart(3, '0')}`
}

// Money that may be empty: '' -> 0 paise, otherwise the usual rupee reading (null if invalid).
export function parseOptionalRupees(text) {
  return String(text).trim() === '' ? 0 : parseRupeesToPaise(text)
}

// "12.5" -> 1250 basis points (100 basis points = 1%). At most 2 decimals, up to 999.99%.
export function parsePercentToBp(text) {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(String(text).trim())
  if (!match) return null
  return Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'))
}
