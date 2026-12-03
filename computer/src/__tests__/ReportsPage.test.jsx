import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { storage } from '../api/client'
import { periodFor } from '../components/reports/periods'
import { formatRupees, todayText } from '../money'
import { fail, healthy, installFakeApi, me, ok } from './fakeApi'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('report periods', () => {
  test('quick choices', () => {
    expect(periodFor('month', '2026-11-27')).toEqual({ from: '2026-11-01', to: '2026-11-27' })
    expect(periodFor('lastMonth', '2026-11-27')).toEqual({ from: '2026-10-01', to: '2026-10-31' })
    expect(periodFor('lastMonth', '2026-01-10')).toEqual({ from: '2025-12-01', to: '2025-12-31' })
    expect(periodFor('lastMonth', '2026-03-05')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(periodFor('lastMonth', '2028-03-05')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(periodFor('financialYear', '2026-11-27')).toEqual({ from: '2026-04-01', to: '2026-11-27' })
    expect(periodFor('financialYear', '2027-02-02')).toEqual({ from: '2026-04-01', to: '2027-02-02' })
  })

  test('a loss keeps its minus sign', () => {
    expect(formatRupees(-529670)).toBe('-5,296.70')
    expect(formatRupees(-5)).toBe('-0.05')
    expect(formatRupees(0)).toBe('0.00')
  })
})

const month = periodFor('month', todayText())
const lastMonth = periodFor('lastMonth', todayText())
const url = (period) => `/api/reports/profit-loss?from=${period.from}&to=${period.to}`

const report = (overrides) => ({
  from: month.from,
  to: month.to,
  sales: { invoiceCount: 2, itemsTotalPaise: 4880330, discountPaise: 0, otherChargesPaise: 0, taxPaise: 0, revenuePaise: 4880330, oldGoldCreditPaise: 0, advanceAppliedPaise: 500000 },
  costOfGoodsPaise: 3060000,
  grossProfitPaise: 1820330,
  grossMarginBp: 3730,
  expenses: { totalPaise: 2350000, byCategory: [{ category: 'Rent', amountPaise: 2000000, count: 1 }, { category: 'Electricity', amountPaise: 350000, count: 1 }] },
  netProfitPaise: -529670,
  cash: { receivedFromCustomersPaise: 1000000, paidToCustomersPaise: 0, paidToSuppliersPaise: 0, expensesPaise: 2350000, netPaise: -1350000 },
  receivables: { invoicedPaise: 4880330, stillToReceivePaise: 3880330 },
  withoutCost: { lineCount: 1, valuePaise: 725050 },
  invoices: [
    { id: 'v1', number: 'INV/2026-27/0001', date: '2026-11-27', customerName: 'Asha Verma', revenuePaise: 4155280, costPaise: 3060000, profitPaise: 1095280, hasUncostedLines: false },
    { id: 'v2', number: 'INV/2026-27/0002', date: '2026-11-27', customerName: 'Ravi Kumar', revenuePaise: 725050, costPaise: 0, profitPaise: 725050, hasUncostedLines: true },
  ],
  invoicesShown: 2,
  ...overrides,
})

async function openReports(routes, { approved = true } = {}) {
  storage.setToken('token')
  const api = installFakeApi({ 'GET /api/auth/me': me({ computerApproved: approved }), 'GET /health': healthy, ...routes })
  const user = userEvent.setup()
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Reports' }))
  return { api, user }
}

describe('profit and loss', () => {
  test('shows sales, cost, profit, a loss after expenses, and every breakdown', async () => {
    const { api } = await openReports({ [`GET ${url(month)}`]: ok(report()) })

    const summary = await screen.findByRole('table', { name: 'Profit and loss' })
    expect(within(summary).getByText('Rs. 48,803.30')).toBeInTheDocument()
    expect(within(summary).getByText('Rs. 30,600.00')).toBeInTheDocument()
    expect(within(summary).getByText('Rs. 18,203.30')).toBeInTheDocument()
    expect(within(summary).getByText('Rs. 23,500.00')).toBeInTheDocument()
    expect(within(summary).getByText('Net loss')).toBeInTheDocument()
    expect(within(summary).getByText('Rs. -5,296.70')).toBeInTheDocument()
    expect(screen.getByText('Gross profit is 37.30% of sales.')).toBeInTheDocument()
    expect(screen.getByText(/1 made-to-order line worth Rs\. 7,250\.50 did not come from stock/)).toBeInTheDocument()

    expect(within(screen.getByRole('table', { name: 'Money in and out' })).getByText('Rs. -13,500.00')).toBeInTheDocument()
    const rent = screen.getByText('Rent').closest('tr')
    expect(within(rent).getByText('Rs. 20,000.00')).toBeInTheDocument()
    const second = screen.getByText('INV/2026-27/0002').closest('tr')
    expect(within(second).getByText('Rs. 7,250.50 *')).toBeInTheDocument()
    expect(screen.getByText(/includes made-to-order lines with no recorded cost/)).toBeInTheDocument()
    expect(api.count('GET', url(month))).toBe(1)
  })

  test('a quick period asks for that period', async () => {
    const { api, user } = await openReports({
      [`GET ${url(month)}`]: ok(report()),
      [`GET ${url(lastMonth)}`]: ok(report({ ...lastMonth, sales: { ...report().sales, invoiceCount: 0, revenuePaise: 0, itemsTotalPaise: 0 }, costOfGoodsPaise: 0, grossProfitPaise: 0, grossMarginBp: null, netProfitPaise: 0, expenses: { totalPaise: 0, byCategory: [] }, withoutCost: { lineCount: 0, valuePaise: 0 }, invoices: [], invoicesShown: 0 })),
    })
    await screen.findByRole('table', { name: 'Profit and loss' })
    await user.click(screen.getByRole('button', { name: 'Last month' }))

    expect(await screen.findByText('No invoices in this period.')).toBeInTheDocument()
    expect(screen.getByText('No expenses in this period.')).toBeInTheDocument()
    expect(screen.getByText('Net profit')).toBeInTheDocument()
    expect(screen.queryByText(/made-to-order/)).not.toBeInTheDocument()
    expect(api.count('GET', url(lastMonth))).toBe(1)
  })

  test('the shop computer explains a wrong period', async () => {
    const wrong = { from: '2026-12-31', to: month.to }
    const { user } = await openReports({
      [`GET ${url(month)}`]: ok(report()),
      [`GET ${url(wrong)}`]: fail(400, 'The start date must not be after the end date.'),
    })
    await screen.findByRole('table', { name: 'Profit and loss' })
    await user.clear(screen.getByLabelText('From'))
    await user.type(screen.getByLabelText('From'), wrong.from)
    expect(await screen.findByText('The start date must not be after the end date.')).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: 'Profit and loss' })).not.toBeInTheDocument()
  })

  test('only an approved shop computer can see it', async () => {
    await openReports({}, { approved: false })
    expect((await screen.findAllByText(/approve this computer/i)).length).toBeGreaterThan(0)
    expect(screen.queryByRole('table', { name: 'Profit and loss' })).not.toBeInTheDocument()
  })
})

describe('expenses', () => {
  const categories = [{ id: 'k1', name: 'Rent', isActive: true, version: 1 }, { id: 'k2', name: 'Electricity', isActive: true, version: 1 }]
  const expense = (overrides) => ({ id: 'x1', date: '2026-11-20', categoryId: 'k1', category: 'Rent', description: 'Shop rent', amountPaise: 2000000, method: 'bank_transfer', status: 'active', notes: null, version: 1, createdBy: 'Priya Sharma', ...overrides })
  const base = (extra) => ({
    [`GET ${url(month)}`]: ok(report()),
    'GET /api/expenses/categories': ok({ categories }),
    'GET /api/expenses?limit=100': ok({ expenses: [expense()], totalPaise: 2000000 }),
    ...extra,
  })
  const openExpenses = async (routes) => {
    const result = await openReports(routes)
    await result.user.click(await screen.findByRole('button', { name: 'Expenses' }))
    await screen.findByText('Shop rent')
    return result
  }

  test('lists the latest expenses with their total', async () => {
    await openExpenses(base())
    const row = screen.getByText('Shop rent').closest('tr')
    expect(within(row).getByText('Rent')).toBeInTheDocument()
    expect(within(row).getByText('Bank transfer')).toBeInTheDocument()
    expect(within(row).getByText('Rs. 20,000.00')).toBeInTheDocument()
    expect(screen.getByText('Total of these expenses: Rs. 20,000.00 (cancelled ones are not counted).')).toBeInTheDocument()
  })

  test('a new expense is sent in paise with one request code', async () => {
    const { api, user } = await openExpenses(base({ 'POST /api/expenses': () => ({ status: 201, body: { replayed: false, expense: expense({ id: 'x2' }) } }) }))
    await user.selectOptions(screen.getByLabelText('Category'), 'Electricity')
    await user.type(screen.getByLabelText('What was it for?'), 'November bill')
    await user.type(screen.getByLabelText('Amount (Rs.)'), '3500.50')
    await user.selectOptions(screen.getByLabelText('Paid by'), 'upi')
    await user.click(screen.getByRole('button', { name: 'Save expense' }))

    expect(await screen.findByText('The expense was saved.')).toBeInTheDocument()
    const body = api.calls.find((call) => call.method === 'POST' && call.url === '/api/expenses').body
    expect(body).toMatchObject({ categoryId: 'k2', description: 'November bill', amountPaise: 350050, method: 'upi' })
    expect(body.date).toBeUndefined()
    expect(body.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/)
    expect(screen.getByLabelText('Amount (Rs.)')).toHaveValue('')
  })

  test('mistakes are explained and nothing is sent', async () => {
    const { api, user } = await openExpenses(base())
    await user.click(screen.getByRole('button', { name: 'Save expense' }))
    expect(await screen.findByText('Choose the category.')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Category'), 'Rent')
    await user.click(screen.getByRole('button', { name: 'Save expense' }))
    expect(await screen.findByText('Enter what the money was spent on.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('What was it for?'), 'Tea')
    await user.type(screen.getByLabelText('Amount (Rs.)'), '12.345')
    await user.click(screen.getByRole('button', { name: 'Save expense' }))
    expect(await screen.findByText(/Enter the amount in rupees, more than zero/)).toBeInTheDocument()
    expect(api.count('POST', '/api/expenses')).toBe(0)
  })

  test('cancelling needs a reason and keeps the row, marked cancelled', async () => {
    let cancelled = false
    const { api, user } = await openExpenses(base({
      'GET /api/expenses?limit=100&includeCancelled=true': () => ok({ expenses: [expense({ status: cancelled ? 'cancelled' : 'active' })], totalPaise: cancelled ? 0 : 2000000 }),
      'POST /api/expenses/x1/cancel': () => { cancelled = true; return ok({ expense: expense({ status: 'cancelled', version: 2 }) }) },
    }))
    await user.click(screen.getByRole('button', { name: 'Cancel expense Shop rent' }))
    await user.click(screen.getByRole('button', { name: 'Cancel the expense' }))
    expect(await screen.findByText('Enter a reason for cancelling the expense.')).toBeInTheDocument()
    expect(api.count('POST', '/api/expenses/x1/cancel')).toBe(0)

    await user.type(screen.getByLabelText('Reason'), 'Entered twice')
    await user.click(screen.getByRole('button', { name: 'Cancel the expense' }))
    expect(await screen.findByText('The expense was cancelled.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.url === '/api/expenses/x1/cancel').body).toEqual({ expectedVersion: 1, reason: 'Entered twice' })

    await user.click(screen.getByLabelText('Show cancelled expenses'))
    expect(await screen.findByText('Cancelled', { selector: '.badge' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel expense Shop rent' })).not.toBeInTheDocument()
  })

  test('a category can be added, and a refusal is shown', async () => {
    const { api, user } = await openExpenses(base({ 'POST /api/expenses/categories': () => fail(409, 'There is already an expense category called "Rent".', 'DUPLICATE_NAME') }))
    await user.type(screen.getByLabelText('New category name'), 'rent')
    await user.click(screen.getByRole('button', { name: 'Add category' }))
    expect(await screen.findByText('There is already an expense category called "Rent".')).toBeInTheDocument()
    expect(api.calls.find((call) => call.url === '/api/expenses/categories' && call.method === 'POST').body).toEqual({ name: 'rent' })
  })
})
