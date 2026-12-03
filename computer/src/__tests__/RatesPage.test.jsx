import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { storage } from '../api/client'
import { todayText } from '../money'
import { fail, healthy, installFakeApi, me, ok } from './fakeApi'

const purities = [
  { metalCode: 'GOLD', metalName: 'Gold', purity: '24K', finenessPerThousand: 999 },
  { metalCode: 'GOLD', metalName: 'Gold', purity: '22K', finenessPerThousand: 916 },
  { metalCode: 'SILVER', metalName: 'Silver', purity: '925', finenessPerThousand: 925 },
]
const rate = (overrides) => ({
  id: 'r1', metalCode: 'GOLD', metalName: 'Gold', purity: '22K', ratePerGramPaise: 725050,
  effectiveDate: '2026-11-27', enteredAt: '2026-11-27T05:00:00.000Z', enteredBy: 'Priya Sharma', notes: null, ...overrides,
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 27, 12, 0, 0))
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function openRatesPage(routes) {
  storage.setToken('token')
  const api = installFakeApi({
    'GET /api/auth/me': me(),
    'GET /health': healthy,
    'GET /api/rates/purities': ok({ purities }),
    ...routes,
  })
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Rates' }))
  return { api, user }
}

describe('rates page', () => {
  test('shows the current rate with its date, and says when today\'s rate is missing', async () => {
    const old = rate({ id: 'r2', purity: '24K', ratePerGramPaise: 790000, effectiveDate: '2026-11-25' })
    await openRatesPage({
      'GET /api/rates/latest': ok({ rates: [old, rate()] }),
      'GET /api/rates/history?limit=200': ok({ rates: [rate(), old] }),
    })

    const current = (await screen.findByRole('heading', { name: 'Current rates' })).closest('section')
    const today = within(current).getByText('Gold 22K').closest('tr')
    expect(within(today).getByText('Rs. 7,250.50')).toBeInTheDocument()
    expect(within(today).getByText('27 Nov 2026')).toBeInTheDocument()
    expect(within(today).getByText("Today's rate")).toBeInTheDocument()

    const stale = within(current).getByText('Gold 24K').closest('tr')
    expect(within(stale).getByText('25 Nov 2026')).toBeInTheDocument()
    expect(within(stale).getByText("Today's rate not entered")).toBeInTheDocument()

    const none = within(current).getByText('Silver 925').closest('tr')
    expect(within(none).getByText('No rate yet')).toBeInTheDocument()
  })

  test('saving a rate sends whole paise and a request code, then refreshes the lists', async () => {
    let saved = false
    const { api, user } = await openRatesPage({
      'GET /api/rates/latest': () => ok({ rates: saved ? [rate()] : [] }),
      'GET /api/rates/history?limit=200': () => ok({ rates: saved ? [rate()] : [] }),
      'POST /api/rates': () => { saved = true; return { status: 201, body: { replayed: false, rate: rate() } } },
    })
    await user.selectOptions(await screen.findByLabelText('Metal and purity'), 'GOLD|22K')
    await user.type(screen.getByLabelText('Rate per gram (Rs.)'), '7250.50')
    await user.type(screen.getByLabelText('Note (optional)'), 'Morning')
    await user.click(screen.getByRole('button', { name: 'Save rate' }))

    expect(await screen.findByText('Saved: Gold 22K = Rs. 7,250.50 per gram, dated 27 Nov 2026.')).toBeInTheDocument()
    const body = api.calls.find((call) => call.method === 'POST').body
    expect(body).toMatchObject({ metalCode: 'GOLD', purity: '22K', ratePerGramPaise: 725050, effectiveDate: todayText(), notes: 'Morning' })
    expect(body.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/)
    expect(screen.getByLabelText('Rate per gram (Rs.)')).toHaveValue('')
    expect(await screen.findByText('Current')).toBeInTheDocument()
  })

  test('a rate with too many decimals is not sent', async () => {
    const { api, user } = await openRatesPage({
      'GET /api/rates/latest': ok({ rates: [] }),
      'GET /api/rates/history?limit=200': ok({ rates: [] }),
    })
    await user.type(await screen.findByLabelText('Rate per gram (Rs.)'), '7250.555')
    await user.click(screen.getByRole('button', { name: 'Save rate' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('at most 2 decimals')
    expect(api.count('POST', '/api/rates')).toBe(0)
  })

  test('a retry after a failed save reuses the request code; a changed rate gets a new one', async () => {
    const { api, user } = await openRatesPage({
      'GET /api/rates/latest': ok({ rates: [] }),
      'GET /api/rates/history?limit=200': ok({ rates: [] }),
      'POST /api/rates': fail(500, 'Something went wrong. Please try again.'),
    })
    await user.type(await screen.findByLabelText('Rate per gram (Rs.)'), '7000')
    await user.click(screen.getByRole('button', { name: 'Save rate' }))
    await screen.findByText('Something went wrong. Please try again.')
    await user.click(screen.getByRole('button', { name: 'Save rate' }))
    await user.type(screen.getByLabelText('Rate per gram (Rs.)'), '5')
    await vi.waitFor(() => expect(api.count('POST', '/api/rates')).toBe(2))
    await user.click(screen.getByRole('button', { name: 'Save rate' }))

    const codes = api.calls.filter((call) => call.method === 'POST').map((call) => call.body.idempotencyKey)
    expect(codes).toHaveLength(3)
    expect(codes[0]).toBe(codes[1])
    expect(codes[2]).not.toBe(codes[1])
  })

  test('a refused rate shows the reason', async () => {
    const { user } = await openRatesPage({
      'GET /api/rates/latest': ok({ rates: [] }),
      'GET /api/rates/history?limit=200': ok({ rates: [] }),
      'POST /api/rates': fail(400, 'A rate cannot be dated in the future.'),
    })
    await user.type(await screen.findByLabelText('Rate per gram (Rs.)'), '7000')
    await user.click(screen.getByRole('button', { name: 'Save rate' }))

    expect(await screen.findByText('A rate cannot be dated in the future.')).toBeInTheDocument()
  })

  test('the history can be filtered by metal and purity', async () => {
    const { api, user } = await openRatesPage({
      'GET /api/rates/latest': ok({ rates: [rate()] }),
      'GET /api/rates/history?limit=200': ok({ rates: [rate(), rate({ id: 'r0', ratePerGramPaise: 700000, effectiveDate: '2026-11-26' })] }),
      'GET /api/rates/history?metalCode=GOLD&purity=22K&limit=200': ok({ rates: [rate()] }),
    })
    const history = (await screen.findByRole('heading', { name: 'Rate history' })).closest('section')
    expect(await within(history).findByText('Rs. 7,000.00')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Show'), 'GOLD|22K')
    await vi.waitFor(() => expect(within(history).queryByText('Rs. 7,000.00')).not.toBeInTheDocument())
    expect(api.count('GET', '/api/rates/history?metalCode=GOLD&purity=22K&limit=200')).toBe(1)
  })
})
