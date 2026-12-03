const pad = (n) => String(n).padStart(2, '0')
const text = (year, month, day) => `${year}-${pad(month)}-${pad(day)}`

// The date range for a quick choice, from today's date text ("2026-11-27").
// The financial year runs from 1 April to 31 March.
export function periodFor(choice, today) {
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  if (choice === 'month') return { from: text(year, month, 1), to: today }
  if (choice === 'lastMonth') {
    const lastYear = month === 1 ? year - 1 : year
    const lastMonth = month === 1 ? 12 : month - 1
    return { from: text(lastYear, lastMonth, 1), to: text(lastYear, lastMonth, new Date(Date.UTC(lastYear, lastMonth, 0)).getUTCDate()) }
  }
  const startYear = month >= 4 ? year : year - 1
  return { from: text(startYear, 4, 1), to: today }
}

export const PERIOD_CHOICES = [
  ['month', 'This month'],
  ['lastMonth', 'Last month'],
  ['financialYear', 'This financial year'],
]
