import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { storage } from '../api/client'
import { periodFor } from '../components/reports/periods'
import { todayText } from '../money'
import { fail, healthy, installFakeApi, me, ok } from './fakeApi'

const month = periodFor('month', todayText())
const monthQuery = `from=${month.from}&to=${month.to}`

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:report')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const salesTable = {
  key: 'sales', title: 'Sales', subtitle: '1 Nov 2026 to 27 Nov 2026',
  columns: [{ key: 'number', title: 'Invoice', type: 'text' }, { key: 'date', title: 'Date', type: 'date' }, { key: 'total', title: 'Total', type: 'money' }],
  rows: [{ number: 'INV/1', date: '2026-11-27', total: 4060280 }],
  display: [['INV/1', '27 Nov 2026', '40,602.80']],
  totals: { number: 'Total', total: 4060280 },
  totalsDisplay: ['Total', '', '40,602.80'],
  bold: [false],
  notes: ['1 issued invoice. Cancelled invoices are not included.'],
}

async function openReports(routes, tab) {
  storage.setToken('token')
  const api = installFakeApi({ 'GET /api/auth/me': me(), 'GET /health': healthy, 'GET /api/backups': ok({ alerts: [], history: [] }), ...routes })
  const user = userEvent.setup()
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Reports' }))
  if (tab) await user.click(await screen.findByRole('button', { name: tab }))
  return { api, user }
}

describe('report tables', () => {
  test('show the text made by the shop computer, with totals and notes', async () => {
    await openReports({ [`GET /api/reports/table/sales?${monthQuery}`]: ok(salesTable) }, 'Sales')

    const table = await screen.findByRole('table', { name: 'Sales' })
    expect(within(table).getByText('INV/1')).toBeInTheDocument()
    expect(within(table).getAllByText('40,602.80')).toHaveLength(2)
    expect(table.querySelector('tfoot')).toHaveTextContent('Total40,602.80')
    expect(screen.getByText(/Cancelled invoices are not included/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Last month' })).toBeInTheDocument()
  })

  test('Excel and PDF are downloaded for the dates on the screen', async () => {
    const file = new Blob(['file'])
    const { api, user } = await openReports({
      [`GET /api/reports/table/sales?${monthQuery}`]: ok(salesTable),
      [`GET /api/reports/table/sales/xlsx?${monthQuery}`]: ok(file),
      [`GET /api/reports/table/sales/pdf?${monthQuery}`]: ok(file),
    }, 'Sales')

    await user.click(await screen.findByRole('button', { name: 'Download Excel' }))
    await user.click(screen.getByRole('button', { name: 'Download PDF' }))
    expect(api.count('GET', `/api/reports/table/sales/xlsx?${monthQuery}`)).toBe(1)
    expect(api.count('GET', `/api/reports/table/sales/pdf?${monthQuery}`)).toBe(1)
    const sent = api.calls.find((call) => call.url.includes('/xlsx'))
    expect(sent.headers.Authorization).toBe('Bearer token')
    expect(URL.createObjectURL).toHaveBeenCalledTimes(2)
  })

  test('a failed download shows the backend\'s message', async () => {
    const { user } = await openReports({
      [`GET /api/reports/table/sales?${monthQuery}`]: ok(salesTable),
      [`GET /api/reports/table/sales/pdf?${monthQuery}`]: fail(400, 'This report has more than 10,000 rows. Choose a shorter period.'),
    }, 'Sales')

    await user.click(await screen.findByRole('button', { name: 'Download PDF' }))
    expect(await screen.findByText(/more than 10,000 rows/)).toBeInTheDocument()
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  test('the expense report can be grouped, and the choice is sent to the backend', async () => {
    const grouped = { ...salesTable, title: 'Expenses by month', columns: [{ key: 'period', title: 'Month', type: 'text' }, { key: 'amount', title: 'Amount', type: 'money' }], display: [['Nov 2026', '23,500.00']], totalsDisplay: null, totals: null }
    const { api, user } = await openReports({
      [`GET /api/reports/table/expenses?${monthQuery}&group=detail`]: ok({ ...grouped, title: 'Expenses', display: [] }),
      [`GET /api/reports/table/expenses?${monthQuery}&group=month`]: ok(grouped),
    }, 'Expense report')

    expect(await screen.findByText('Nothing to show for this choice.')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Show'), 'month')
    expect(await screen.findByText('Nov 2026')).toBeInTheDocument()
    expect(api.count('GET', `/api/reports/table/expenses?${monthQuery}&group=month`)).toBe(1)
  })

  test('reports without a period (stock) have no date choices', async () => {
    const stock = { ...salesTable, key: 'stock-items', title: 'Stock by item', subtitle: 'Pieces in stock on 27 Nov 2026', totals: null, totalsDisplay: null }
    const { api } = await openReports({ 'GET /api/reports/table/stock-items?': ok(stock) }, 'Stock by item')

    expect(await screen.findByRole('table', { name: 'Stock by item' })).toBeInTheDocument()
    expect(screen.queryByLabelText('From')).not.toBeInTheDocument()
    expect(api.count('GET', '/api/reports/table/stock-items?')).toBe(1)
  })

  test('profit and loss can be downloaded too', async () => {
    const { api, user } = await openReports({
      [`GET /api/reports/profit-loss?${monthQuery}`]: ok({
        from: month.from, to: month.to,
        sales: { invoiceCount: 0, itemsTotalPaise: 0, discountPaise: 0, otherChargesPaise: 0, taxPaise: 0, revenuePaise: 0, oldGoldCreditPaise: 0, advanceAppliedPaise: 0 },
        costOfGoodsPaise: 0, grossProfitPaise: 0, grossMarginBp: null, expenses: { totalPaise: 0, byCategory: [] }, netProfitPaise: 0,
        cash: { receivedFromCustomersPaise: 0, paidToCustomersPaise: 0, paidToSuppliersPaise: 0, expensesPaise: 0, netPaise: 0 },
        receivables: { invoicedPaise: 0, stillToReceivePaise: 0 }, withoutCost: { lineCount: 0, valuePaise: 0 }, invoices: [], invoicesShown: 0,
      }),
      [`GET /api/reports/table/profit-loss/xlsx?${monthQuery}`]: ok(new Blob(['x'])),
    })

    await user.click(await screen.findByRole('button', { name: 'Download Excel' }))
    expect(api.count('GET', `/api/reports/table/profit-loss/xlsx?${monthQuery}`)).toBe(1)
  })
})
