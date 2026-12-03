import { describe, expect, test } from 'vitest'
import { PATTERNS, code128Checksum, encodeCode128 } from '../barcode'
import { formatGrams, parseGramsToMg, parseOptionalRupees } from '../money'

describe('barcode (Code 128)', () => {
  test('every character pattern is well formed', () => {
    expect(PATTERNS).toHaveLength(106)
    for (const pattern of PATTERNS) {
      const widths = [...pattern].map(Number)
      expect(widths).toHaveLength(6)
      expect(widths.reduce((a, b) => a + b, 0)).toBe(11)
      // Code 128 rule: the three bars of a character always add up to an even width.
      expect((widths[0] + widths[2] + widths[4]) % 2).toBe(0)
    }
    expect(new Set(PATTERNS).size).toBe(106)
  })

  test('the check character matches the published example', () => {
    // "PJJ123C": start B (104) + 48x1 + 42x2 + 42x3 + 17x4 + 18x5 + 19x6 + 35x7 = 879; 879 mod 103 = 55.
    expect(code128Checksum('PJJ123C')).toBe(55)
  })

  test('an item code becomes start + characters + check + stop, 11 modules each (stop 13)', () => {
    const widths = encodeCode128('GLD-000001')
    expect(widths.reduce((a, b) => a + b, 0)).toBe(11 * (1 + 10 + 1) + 13)
    expect(widths.slice(0, 6)).toEqual([2, 1, 1, 2, 1, 4])
    expect(widths.slice(-7)).toEqual([2, 3, 3, 1, 1, 1, 2])
  })

  test('text a barcode cannot hold is refused', () => {
    expect(() => encodeCode128('')).toThrow()
    expect(() => encodeCode128('₹')).toThrow()
  })
})

describe('weights', () => {
  test('grams are read and shown as whole milligrams', () => {
    expect(parseGramsToMg('5.2')).toBe(5200)
    expect(parseGramsToMg('0.001')).toBe(1)
    expect(parseGramsToMg('12')).toBe(12000)
    for (const bad of ['', 'abc', '-1', '1.2345', '1,5', '.5']) expect(parseGramsToMg(bad)).toBeNull()
    expect(formatGrams(5200)).toBe('5.200')
    expect(formatGrams(-500)).toBe('-0.500')
    expect(formatGrams(0)).toBe('0.000')
  })

  test('an empty cost means zero and a bad one is refused', () => {
    expect(parseOptionalRupees('')).toBe(0)
    expect(parseOptionalRupees('30000.50')).toBe(3000050)
    expect(parseOptionalRupees('1.234')).toBeNull()
  })
})
