import { formatGrams, parseRupeesToPaise } from './estimate';

// Money that may be empty: '' means zero paise, otherwise the usual rupee reading (null if invalid).
export function parseOptionalRupees(text) {
  return String(text).trim() === '' ? 0 : parseRupeesToPaise(text);
}

// Whole milligrams as grams with an explicit sign: 5000 -> "+5.000", -500 -> "-0.500", 0 -> "0.000".
export function signedGrams(mg) {
  return `${mg < 0 ? '-' : mg > 0 ? '+' : ''}${formatGrams(Math.abs(mg))}`;
}

export const STATUS_NAMES = { available: 'In stock', sold: 'Sold', removed: 'Removed' };
export const TYPE_NAMES = { add: 'Added', remove: 'Removed', sell: 'Sold', return: 'Returned', adjust: 'Corrected', reversal: 'Reversal' };
