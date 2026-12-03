import { parsePercentToBp, parseRupeesToPaise } from '../../money'

export const KIND_NAMES = { cash_purchase: 'Bought for cash', exchange: 'Exchanged for new jewellery', advance_credit: 'Kept as credit' }
export const STATUS_CLASS = { received: 'badge-checking', tested: 'badge-checking', processed: 'badge-connected', cancelled: 'badge-failed' }

// The deduction typed on the screen (an amount in rupees, or a percentage of the value).
export function buildDeduction(kind, text) {
  if (kind === 'none' || text.trim() === '') return { deduction: undefined }
  if (kind === 'amount') {
    const paise = parseRupeesToPaise(text)
    return paise === null ? { error: 'Enter the deduction in rupees (at most 2 decimals).' } : { deduction: { kind: 'amount', value: paise } }
  }
  const bp = parsePercentToBp(text)
  return bp === null || bp > 10000 ? { error: 'Enter the deduction percentage (0 to 100, at most 2 decimals).' } : { deduction: { kind: 'percent', value: bp } }
}
