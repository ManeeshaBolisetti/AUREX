import { parseGramsToMg, parseOptionalRupees, parsePercentToBp, parseRupeesToPaise } from '../../money'

export const MAKING_LABELS = { percentage: 'Percentage of metal value (%)', per_gram: 'Per gram (Rs.)', fixed: 'Fixed amount (Rs.)' }

// Reads what was typed on the invoice screen into the lines the shop computer expects: whole
// milligrams and whole paise (percentages as basis points). Returns { lines } or { error }.
export function buildLines(lineStates) {
  const lines = []
  for (const [index, line] of lineStates.entries()) {
    const label = `Line ${index + 1}`
    let making
    if (line.makingMethod === 'percentage') making = line.makingText.trim() === '' ? 0 : parsePercentToBp(line.makingText)
    else making = parseOptionalRupees(line.makingText)
    if (making === null) return { error: `${label}: enter the making charge as a number${line.makingMethod === 'percentage' ? ' (for example 12 or 12.5)' : ' in rupees (at most 2 decimals)'}.` }

    const result = { making: { method: line.makingMethod, value: making } }
    if (line.rateText.trim() !== '') {
      const rate = parseRupeesToPaise(line.rateText)
      if (rate === null || rate < 1) return { error: `${label}: enter the agreed rate in rupees per gram (at most 2 decimals), or leave it empty to use the saved rate.` }
      result.ratePerGramPaise = rate
    }

    if (line.kind === 'item') {
      lines.push({ kind: 'item', itemId: line.itemId, ...result })
    } else if (line.kind === 'pool') {
      const weight = parseGramsToMg(line.weightText)
      if (weight === null || weight < 1) return { error: `${label}: enter the weight in grams (at most 3 decimals).` }
      lines.push({ kind: 'pool', poolId: line.poolId, weightMg: weight, ...result })
    } else {
      const gross = parseGramsToMg(line.grossText)
      const stone = line.stoneText.trim() === '' ? 0 : parseGramsToMg(line.stoneText)
      if (gross === null || gross < 1 || stone === null) return { error: `${label}: enter the weights in grams (at most 3 decimals).` }
      if (gross - stone < 1) return { error: `${label}: the net metal weight must be more than zero.` }
      if (!line.description.trim()) return { error: `${label}: enter a description.` }
      lines.push({ kind: 'custom', description: line.description.trim(), metalCode: line.metalCode, purity: line.purity, grossWeightMg: gross, stoneWeightMg: stone, ...(line.orderItemId ? { orderItemId: line.orderItemId } : {}), ...result })
    }
  }
  return { lines }
}

// The discount typed on the screen: none, an amount in rupees, or a percentage.
export function buildDiscount(kind, text) {
  if (kind === 'none' || text.trim() === '') return { discount: undefined }
  if (kind === 'amount') {
    const paise = parseRupeesToPaise(text)
    return paise === null ? { error: 'Enter the discount in rupees (at most 2 decimals).' } : { discount: { kind: 'amount', value: paise } }
  }
  const bp = parsePercentToBp(text)
  return bp === null || bp > 10000 ? { error: 'Enter the discount percentage (0 to 100, at most 2 decimals).' } : { discount: { kind: 'percent', value: bp } }
}

let counter = 0
export const newLineKey = () => { counter += 1; return `line-${counter}` }
