import { formatGrams, formatRupees, parseGramsToMg, parsePercentToBp, parseRupeesToPaise } from '../../money'

export const STATUS_NAMES = { new: 'New', in_progress: 'In progress', ready: 'Ready', delivered: 'Delivered', cancelled: 'Cancelled' }
export const STATUS_CLASS = { new: 'badge-checking', in_progress: 'badge-checking', ready: 'badge-connected', delivered: 'badge-connected', cancelled: 'badge-failed' }
export const MAKING_NAMES = { percentage: 'Percentage of metal value (%)', per_gram: 'Per gram (Rs.)', fixed: 'Fixed amount (Rs.)' }

const plainRupees = (paise) => formatRupees(paise).replace(/,/g, '')

// The text boxes of an order item, filled from a saved item (for editing) or empty.
export function itemToForm(item) {
  if (!item) return { description: '', choice: 'GOLD|22K', weight: '', makingMethod: 'percentage', making: '', priceType: 'estimated', amount: '' }
  return {
    description: item.description,
    choice: `${item.metalCode}|${item.purity}`,
    weight: formatGrams(item.expectedWeightMg),
    makingMethod: item.makingMethod,
    making: item.makingMethod === 'percentage' ? (item.makingRateValue / 100).toFixed(2) : plainRupees(item.makingRateValue),
    priceType: item.priceType,
    amount: item.amountPaise ? plainRupees(item.amountPaise) : '',
  }
}

// Reads the order item boxes into what the shop computer expects (milligrams, paise, basis points).
// Returns { item } or { error }.
export function buildOrderItem(form) {
  if (!form.description.trim()) return { error: 'Describe the item.' }
  const weight = parseGramsToMg(form.weight)
  if (weight === null || weight < 1) return { error: 'Enter the expected weight in grams (at most 3 decimals).' }
  let making
  if (form.makingMethod === 'percentage') making = form.making.trim() === '' ? 0 : parsePercentToBp(form.making)
  else making = form.making.trim() === '' ? 0 : parseRupeesToPaise(form.making)
  if (making === null) return { error: form.makingMethod === 'percentage' ? 'Enter the making charge as a percentage, for example 12 or 12.5.' : 'Enter the making charge in rupees (at most 2 decimals).' }

  let amount
  if (form.amount.trim() !== '') {
    amount = parseRupeesToPaise(form.amount)
    if (amount === null || amount < 1) return { error: 'Enter the price in rupees, more than zero, with at most 2 decimals.' }
  }
  if (form.priceType === 'fixed' && amount === undefined) return { error: 'A fixed price needs an amount.' }

  const [metalCode, purity] = form.choice.split('|')
  return { item: { description: form.description.trim(), metalCode, purity, expectedWeightMg: weight, making: { method: form.makingMethod, value: making }, priceType: form.priceType, amountPaise: amount } }
}
