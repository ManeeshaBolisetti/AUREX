import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import App from '../App'
import { storage } from '../api/client'
import { fail, healthy, installFakeApi, me, ok } from './fakeApi'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const overview = (overrides) => ({
  today: '2026-11-27',
  rates: [
    { id: 'r1', metalCode: 'GOLD', metalName: 'Gold', purity: '22K', ratePerGramPaise: 725050, effectiveDate: '2026-11-27', isToday: true },
    { id: 'r2', metalCode: 'SILVER', metalName: 'Silver', purity: '925', ratePerGramPaise: 9000, effectiveDate: '2026-11-26', isToday: false },
  ],
  stock: [{ metalCode: 'GOLD', metal: 'Gold', purity: '22K', pieces: 1, weightMg: 5000 }, { metalCode: 'SILVER', metal: 'Silver', purity: '925', pieces: 0, weightMg: 10000 }],
  sales: { today: { count: 1, totalPaise: 4155280 }, month: { count: 2, totalPaise: 7465280 }, receivedTodayPaise: 800000 },
  outstanding: { totalPaise: 7665280, customerCount: 1, invoiceCount: 3 },
  orders: { pending: 4, ready: 1, overdue: 1, dueSoon: 1 },
  oldGold: [{ metalCode: 'GOLD', metal: 'Gold', purity: '22K', weightMg: 10000 }],
  lastBackup: { type: 'automatic', status: 'completed', at: '2026-11-27T02:00:05.000Z', verification: 'ok', externalCopy: 'copied' },
  ...overrides,
})

async function openDashboard(answer) {
  storage.setToken('token')
  installFakeApi({ 'GET /api/auth/me': me(), 'GET /health': healthy, 'GET /api/dashboard': answer })
  render(<App />)
  await screen.findByRole('heading', { name: "Today's rates" })
}

describe('the dashboard', () => {
  test('shows the shop figures from the saved records', async () => {
    await openDashboard(ok(overview()))

    expect(screen.getByText('Welcome, Priya Sharma. Figures for 27 Nov 2026.')).toBeInTheDocument()
    const rates = within(screen.getByRole('heading', { name: "Today's rates" }).closest('section'))
    expect(within(rates.getByText('Gold').closest('tr')).getByText('Rs. 7,250.50')).toBeInTheDocument()
    expect(screen.getByText(/Silver 925 has no rate for today/)).toBeInTheDocument()

    const figures = within(screen.getByLabelText('Shop figures'))
    expect(figures.getByText('Rs. 41,552.80')).toBeInTheDocument()
    expect(figures.getByText('Rs. 74,652.80')).toBeInTheDocument()
    expect(figures.getByText('Rs. 8,000.00')).toBeInTheDocument()
    expect(figures.getByText('Rs. 76,652.80')).toBeInTheDocument()
    expect(figures.getByText('1 customer, 3 invoices')).toBeInTheDocument()
    expect(figures.getByText('1 more due within 7 days')).toBeInTheDocument()
    expect(figures.getByText('Orders late').closest('.figure')).toHaveClass('figure-warn')

    const stock = within(screen.getByRole('heading', { name: 'Stock in the shop' }).closest('section'))
    expect(within(stock.getByText('Silver').closest('tr')).getByText('10.000')).toBeInTheDocument()
    const heldTable = screen.getByRole('heading', { name: 'Old gold held' }).closest('section')
    expect(within(heldTable).getByText('10.000')).toBeInTheDocument()
    expect(screen.getByText(/Automatic backup, completed/)).toBeInTheDocument()
    expect(screen.queryByText(/not copied to the external drive/)).not.toBeInTheDocument()
  })

  test('empty figures say so, and a missing backup is flagged', async () => {
    await openDashboard(ok(overview({ rates: [], stock: [], oldGold: [], lastBackup: null, orders: { pending: 0, ready: 0, overdue: 0, dueSoon: 0 } })))
    expect(screen.getByText('No rates saved yet. Enter them on the Rates page.')).toBeInTheDocument()
    expect(screen.getByText('No stock yet.')).toBeInTheDocument()
    expect(screen.getByText('No old gold is being held.')).toBeInTheDocument()
    expect(screen.getByText(/No backup has been made yet/)).toBeInTheDocument()
    expect(screen.getByText('Orders late').closest('.figure')).not.toHaveClass('figure-warn')
  })

  test('a backup that did not reach the external drive is flagged', async () => {
    await openDashboard(ok(overview({ lastBackup: { type: 'manual', status: 'completed', at: '2026-11-27T02:00:05.000Z', verification: 'ok', externalCopy: 'drive_missing' } })))
    expect(screen.getByText(/not copied to the external drive/)).toBeInTheDocument()
  })

  test('if the figures cannot be loaded, the rest of the dashboard still works', async () => {
    storage.setToken('token')
    installFakeApi({ 'GET /api/auth/me': me(), 'GET /health': healthy, 'GET /api/dashboard': fail(500, 'Something went wrong') })
    render(<App />)
    expect(await screen.findByText('The shop figures could not be loaded: Something went wrong')).toBeInTheDocument()
    expect(await screen.findByText('Approved')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument()
  })
})
