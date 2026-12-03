// Code 128 (set B) barcodes: letters, digits and punctuation. Each character is 11 modules wide
// (bar, space, bar, space, bar, space); the numbers below are the widths of those six stripes.
const PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232',
]
const STOP = '2331112'
const START_B = 104

export { PATTERNS }

// The check character that lets a scanner confirm it read the barcode correctly.
export function code128Checksum(text) {
  let sum = START_B
  for (let index = 0; index < text.length; index += 1) sum += (text.charCodeAt(index) - 32) * (index + 1)
  return sum % 103
}

// Returns the stripe widths (starting with a bar) for the text, including start, check and stop.
export function encodeCode128(text) {
  if (!text || ![...text].every((char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) <= 126)) {
    throw new Error('A barcode can only hold normal letters, digits and punctuation.')
  }
  const values = [START_B, ...[...text].map((char) => char.charCodeAt(0) - 32), code128Checksum(text)]
  const stripes = values.map((value) => PATTERNS[value]).join('') + STOP
  return [...stripes].map(Number)
}
