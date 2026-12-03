import {
  calculateEstimate,
  chooseRate,
  divideRoundHalfUp,
  formatDate,
  formatRupees,
  parseGramsToMg,
  parsePercentToBp,
  parseRupeesToPaise,
} from '../src/calc/estimate';
import { purityChoices } from '../src/calc/purities';

const saved22K = { metalCode: 'GOLD', metalName: 'Gold', purity: '22K', ratePerGramPaise: 725050, effectiveDate: '2026-11-27' };

const estimate = (overrides = {}) => calculateEstimate({
  weightText: '10',
  enteredRateText: '',
  saved: saved22K,
  makingPercentText: '',
  discountKind: 'none',
  discountText: '',
  ...overrides,
});

describe('reading typed numbers', () => {
  test('weights, rupees and percentages become whole numbers without decimal errors', () => {
    expect(parseGramsToMg('12.5')).toBe(12500);
    expect(parseGramsToMg('0.001')).toBe(1);
    expect(parseRupeesToPaise('19.99')).toBe(1999);
    expect(parseRupeesToPaise('7250.5')).toBe(725050);
    expect(parsePercentToBp('8.5')).toBe(850);
  });

  test('anything else is refused', () => {
    for (const bad of ['', 'abc', '-1', '1.2345', '1e3', '1,000', '.5', '12345678.00']) {
      expect(parseRupeesToPaise(bad)).toBeNull();
    }
    expect(parseGramsToMg('1.2345')).toBeNull();
    expect(parseGramsToMg('100000')).toBeNull();
  });
});

describe('the one rounding rule: nearest paisa, exactly half rounds up', () => {
  test('dividing', () => {
    expect(divideRoundHalfUp(1, 1000)).toBe(0);
    expect(divideRoundHalfUp(499, 1000)).toBe(0);
    expect(divideRoundHalfUp(500, 1000)).toBe(1);
    expect(divideRoundHalfUp(1499, 1000)).toBe(1);
    expect(divideRoundHalfUp(1500, 1000)).toBe(2);
    expect(divideRoundHalfUp(10n ** 18n + 500n, 1000)).toBe(10 ** 15 + 1);
  });

  test('half a paisa of metal value rounds up, just under half rounds down', () => {
    // 1 mg at Rs. 5.00 per gram is exactly half a paisa.
    expect(estimate({ weightText: '0.001', enteredRateText: '5' }).result.metalValue).toBe(1);
    expect(estimate({ weightText: '0.001', enteredRateText: '4.99' }).result.metalValue).toBe(0);
  });

  test('half a paisa of making charge or discount rounds up', () => {
    // Metal value 5 paise at 10% making charge = 0.5 paisa.
    const making = estimate({ weightText: '1', enteredRateText: '0.05', makingPercentText: '10' }).result;
    expect(making.metalValue).toBe(5);
    expect(making.makingCharge).toBe(1);
    // Subtotal 11 paise at 5% discount = 0.55 paisa.
    const percent = estimate({ weightText: '1', enteredRateText: '0.11', discountKind: 'percent', discountText: '5' }).result;
    expect(percent.subtotal).toBe(11);
    expect(percent.discount).toBe(1);
    expect(percent.total).toBe(10);
  });
});

describe('estimate breakdown', () => {
  test('metal value, making charge, percentage discount and total', () => {
    const { result } = estimate({ makingPercentText: '12', discountKind: 'percent', discountText: '5' });
    expect(result.metalValue).toBe(7250500); // Rs. 72,505.00
    expect(result.makingCharge).toBe(870060); // 12% = Rs. 8,700.60
    expect(result.subtotal).toBe(8120560);
    expect(result.discount).toBe(406028); // 5% = Rs. 4,060.28
    expect(result.total).toBe(7714532); // Rs. 77,145.32
    expect(result.rateSource).toBe('saved');
    expect(result.rateDate).toBe('2026-11-27');
  });

  test('a fixed discount comes off metal value plus making charge', () => {
    const { result } = estimate({ makingPercentText: '10', discountKind: 'amount', discountText: '500' });
    expect(result.subtotal).toBe(7250500 + 725050);
    expect(result.discount).toBe(50000);
    expect(result.total).toBe(7250500 + 725050 - 50000);
  });

  test('large values stay exact', () => {
    const { result } = estimate({ weightText: '99999.999', enteredRateText: '9999999.99', makingPercentText: '1000' });
    expect(result.metalValue).toBe(Number((99999999n * 999999999n + 500n) / 1000n));
    expect(Number.isSafeInteger(result.total)).toBe(true);
  });

  test('a discount larger than the amount, and bad entries, are refused with a message per field', () => {
    expect(estimate({ discountKind: 'amount', discountText: '99999' }).errors.discount).toMatch(/more than/);
    expect(estimate({ discountKind: 'percent', discountText: '101' }).errors.discount).toMatch(/100%/);
    const bad = estimate({ weightText: '', makingPercentText: 'x', discountKind: 'amount', discountText: '' });
    expect(Object.keys(bad.errors).sort()).toEqual(['discount', 'making', 'weight']);
    expect(estimate({ weightText: '0' }).errors.weight).toBeTruthy();
  });
});

describe('which rate is used', () => {
  test('a rate typed by the person beats the saved rate', () => {
    const chosen = chooseRate({ enteredText: '7000', saved: saved22K });
    expect(chosen).toMatchObject({ ok: true, ratePaise: 700000, source: 'entered' });
    expect(estimate({ enteredRateText: '7000' }).result.metalValue).toBe(7000000);
  });

  test('otherwise the saved rate is used, and without either a rate must be entered', () => {
    expect(chooseRate({ enteredText: '  ', saved: saved22K })).toMatchObject({ ok: true, ratePaise: 725050, source: 'saved' });
    expect(chooseRate({ enteredText: '', saved: null }).ok).toBe(false);
    expect(estimate({ saved: null }).errors.rate).toMatch(/Enter a rate/);
    expect(chooseRate({ enteredText: '0', saved: saved22K }).ok).toBe(false);
  });

  test('gold and silver purities are separate choices, each with its own saved rate', () => {
    const silver = { metalCode: 'SILVER', metalName: 'Silver', purity: '925', ratePerGramPaise: 9000, effectiveDate: '2026-11-27' };
    const choices = purityChoices([saved22K, silver]);
    expect(choices.find((choice) => choice.key === 'GOLD|22K').saved).toBe(saved22K);
    expect(choices.find((choice) => choice.key === 'SILVER|925').saved).toBe(silver);
    expect(choices.find((choice) => choice.key === 'GOLD|18K').saved).toBeNull();
    expect(purityChoices([]).length).toBe(7);
  });
});

describe('showing amounts', () => {
  test('Indian digit grouping and dates', () => {
    expect(formatRupees(725050)).toBe('7,250.50');
    expect(formatRupees(7)).toBe('0.07');
    expect(formatRupees(123456789)).toBe('12,34,567.89');
    expect(formatRupees(99900)).toBe('999.00');
    expect(formatDate('2026-11-27')).toBe('27 Nov 2026');
  });
});
