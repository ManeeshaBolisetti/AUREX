import { formatRupees } from '../../money'

// How a line's making charge was worked out, in words (shown on invoices and estimates).
export function makingText(line) {
  const money = (paise) => `Rs. ${formatRupees(paise)}`
  if (line.makingMethod === 'percentage') return `${(line.makingRateValue / 100).toFixed(2)}% of metal value`
  if (line.makingMethod === 'per_gram') return `${money(line.makingRateValue)} per gram`
  return 'fixed amount'
}
