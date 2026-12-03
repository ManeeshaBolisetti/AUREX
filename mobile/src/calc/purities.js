// Purities offered in the estimate calculator when the phone has no saved rate for them yet.
// A purity that is not in this list still appears once the shop computer has sent a rate for it.
export const DEFAULT_PURITIES = [
  { metalCode: 'GOLD', metalName: 'Gold', purity: '24K' },
  { metalCode: 'GOLD', metalName: 'Gold', purity: '22K' },
  { metalCode: 'GOLD', metalName: 'Gold', purity: '18K' },
  { metalCode: 'GOLD', metalName: 'Gold', purity: '14K' },
  { metalCode: 'SILVER', metalName: 'Silver', purity: '999' },
  { metalCode: 'SILVER', metalName: 'Silver', purity: '925' },
  { metalCode: 'SILVER', metalName: 'Silver', purity: '800' },
];

// Joins the standard purities with the saved rates. Gold and silver are always separate.
// Each choice is { key, label, saved } where "saved" is the last saved rate or null.
export function purityChoices(savedRates) {
  const choices = DEFAULT_PURITIES.map((item) => ({ ...item, saved: null }));
  for (const rate of savedRates) {
    const existing = choices.find((item) => item.metalCode === rate.metalCode && item.purity === rate.purity);
    if (existing) existing.saved = rate;
    else choices.push({ metalCode: rate.metalCode, metalName: rate.metalName || rate.metalCode, purity: rate.purity, saved: rate });
  }
  return choices.map((item) => ({
    key: `${item.metalCode}|${item.purity}`,
    label: `${item.metalName} ${item.purity}`,
    saved: item.saved,
  }));
}
