import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { storage } from '../api/client'
import { fail, healthy, installFakeApi, me, ok } from './fakeApi'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const exchange = (overrides) => ({
  id: 'g1', customerId: 'c1', customerName: 'Asha Verma', kind: 'exchange', date: '2026-11-27', metalCode: 'GOLD', metal: 'Gold', purity: '22K', testedPurity: null, effectivePurity: '22K',
  grossWeightMg: 10000, stoneWeightMg: 0, netWeightMg: 10000, ratePerGramPaise: 725050, valuationPaise: 7250500, deductionPaise: 362525, finalValuePaise: 6887975, status: 'received',
  invoiceId: null, invoiceNumber: null, orderId: null, orderNumber: null, notes: null, createdBy: 'Priya Sharma', createdAt: '2026-11-27T05:00:00.000Z', version: 1, ...overrides,
})
const ledger = [{ id: 'l1', type: 'received', weightChangeMg: 10000, poolName: null, notes: 'Received from Asha Verma', createdAt: '2026-11-27T05:00:00.000Z', createdBy: 'Priya Sharma' }]
const purities = [{ metalCode: 'GOLD', metalName: 'Gold', purity: '22K' }, { metalCode: 'GOLD', metalName: 'Gold', purity: '18K' }, { metalCode: 'SILVER', metalName: 'Silver', purity: '925' }]
const pools = [{ id: 'p18', name: 'Old gold 18K', metalCode: 'GOLD', purity: '18K', weightMg: 0 }, { id: 'p22', name: 'Old gold 22K', metalCode: 'GOLD', purity: '22K', weightMg: 0 }]
const rates = [{ id: 'r1', metalCode: 'GOLD', metalName: 'Gold', purity: '22K', ratePerGramPaise: 725050, effectiveDate: '2026-11-27' }]

async function open(routes) {
  storage.setToken('token')
  const api = installFakeApi({
    'GET /api/auth/me': me(),
    'GET /health': healthy,
    'GET /api/rates/purities': ok({ purities }),
    'GET /api/rates/latest': ok({ rates }),
    'GET /api/stock/pools': ok({ pools }),
    ...routes,
  })
  const user = userEvent.setup()
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Old gold' }))
  return { api, user }
}

describe('old gold page', () => {
  test('lists the records and filters by status', async () => {
    const { api, user } = await open({
      'GET /api/old-gold?limit=100': ok({ exchanges: [exchange(), exchange({ id: 'g2', kind: 'cash_purchase', status: 'processed', invoiceNumber: null })] }),
      'GET /api/old-gold?limit=100&status=tested': ok({ exchanges: [] }),
    })
    const rows = (await screen.findAllByRole('row')).slice(1)
    expect(within(rows[0]).getByText('Exchanged for new jewellery')).toBeInTheDocument()
    expect(within(rows[0]).getByText('Rs. 68,879.75')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Bought for cash')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Show'), 'tested')
    expect(await screen.findByText('No old gold records.')).toBeInTheDocument()
    expect(api.count('GET', '/api/old-gold?limit=100&status=tested')).toBeGreaterThan(0)
  })

  test('shows what is held now', async () => {
    const { user } = await open({ 'GET /api/old-gold?limit=100': ok({ exchanges: [] }), 'GET /api/old-gold/holdings': ok({ holdings: [{ metalCode: 'GOLD', metal: 'Gold', purity: '18K', weightMg: 12500, records: 2 }] }) })
    await user.click(await screen.findByRole('button', { name: 'Held now' }))
    const row = (await screen.findByText('Gold 18K')).closest('tr')
    expect(within(row).getByText('12.500')).toBeInTheDocument()
  })

  test('recording old gold sends the weights in milligrams, the deduction and the saved-rate hint', async () => {
    const { api, user } = await open({
      'GET /api/old-gold?limit=100': ok({ exchanges: [] }),
      'GET /api/customers?limit=8&search=Asha': ok({ customers: [{ id: 'c1', name: 'Asha Verma', mobile: '9876543210' }] }),
      'POST /api/old-gold': () => ({ status: 201, body: { replayed: false, exchange: exchange(), ledger } }),
      'GET /api/old-gold/g1': ok({ exchange: exchange(), ledger }),
    })
    await user.click(await screen.findByRole('button', { name: 'Record old gold' }))
    expect(await screen.findByText(/Saved rate: Rs\. 7,250\.50, dated 27 Nov 2026/)).toBeInTheDocument()
    await user.click(screen.getByLabelText('Customer'))
    await user.paste('Asha')
    await user.click(await screen.findByRole('button', { name: /Asha Verma/ }))
    await user.type(screen.getByLabelText('Gross weight (g)'), '10.5')
    await user.type(screen.getByLabelText('Stone weight (g)'), '0.5')
    await user.selectOptions(screen.getByLabelText('Deduction (melting loss, charges)'), 'percent')
    await user.type(screen.getByLabelText('Deduction (%)'), '5')
    await user.click(screen.getByRole('button', { name: 'Save old gold' }))

    expect(await screen.findByRole('heading', { name: /Asha Verma: Gold 22K/ })).toBeInTheDocument()
    const body = api.calls.find((call) => call.method === 'POST' && call.url === '/api/old-gold').body
    expect(body).toMatchObject({ customerId: 'c1', kind: 'exchange', metalCode: 'GOLD', purity: '22K', grossWeightMg: 10500, stoneWeightMg: 500, deduction: { kind: 'percent', value: 500 } })
    expect(body).not.toHaveProperty('paymentMethod')
    expect(body.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/)
  })

  test('gold bought for cash asks how the customer was paid', async () => {
    const { api, user } = await open({
      'GET /api/old-gold?limit=100': ok({ exchanges: [] }),
      'GET /api/customers?limit=8&search=Asha': ok({ customers: [{ id: 'c1', name: 'Asha Verma', mobile: null }] }),
      'POST /api/old-gold': () => ({ status: 201, body: { replayed: false, exchange: exchange({ kind: 'cash_purchase' }), ledger } }),
      'GET /api/old-gold/g1': ok({ exchange: exchange({ kind: 'cash_purchase' }), ledger }),
    })
    await user.click(await screen.findByRole('button', { name: 'Record old gold' }))
    await user.click(screen.getByLabelText('Customer'))
    await user.paste('Asha')
    await user.click(await screen.findByRole('button', { name: /Asha Verma/ }))
    await user.selectOptions(screen.getByLabelText('What happens to it'), 'cash_purchase')
    await user.selectOptions(screen.getByLabelText('Customer paid by'), 'upi')
    await user.type(screen.getByLabelText('Gross weight (g)'), '4')
    await user.click(screen.getByRole('button', { name: 'Save old gold' }))

    await screen.findByRole('heading', { name: /Asha Verma: Gold 22K/ })
    expect(api.calls.find((call) => call.method === 'POST' && call.url === '/api/old-gold').body).toMatchObject({ kind: 'cash_purchase', paymentMethod: 'upi', grossWeightMg: 4000 })
  })

  test('mistakes in the form are explained and nothing is sent', async () => {
    const { api, user } = await open({ 'GET /api/old-gold?limit=100': ok({ exchanges: [] }) })
    await user.click(await screen.findByRole('button', { name: 'Record old gold' }))
    await user.type(screen.getByLabelText('Gross weight (g)'), '5')
    await user.click(screen.getByRole('button', { name: 'Save old gold' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose the customer.')
    expect(api.count('POST', '/api/old-gold')).toBe(0)
  })

  test('a test result sends the purity, rate and deduction, and the value on screen follows', async () => {
    const tested = exchange({ status: 'tested', testedPurity: '18K', effectivePurity: '18K', ratePerGramPaise: 600000, valuationPaise: 6000000, finalValuePaise: 5637475, version: 2 })
    let done = false
    const { api, user } = await open({
      'GET /api/old-gold?limit=100': ok({ exchanges: [exchange()] }),
      'GET /api/old-gold/g1': () => ok({ exchange: done ? tested : exchange(), ledger }),
      'POST /api/old-gold/g1/test': () => { done = true; return ok({ exchange: tested, ledger }) },
    })
    await user.click(await screen.findByRole('button', { name: /Open old gold of Asha Verma/ }))
    await user.click(await screen.findByRole('button', { name: 'Record the test result' }))
    await user.selectOptions(screen.getByLabelText('Tested purity'), '18K')
    await user.type(screen.getByLabelText('Notes (optional)'), 'Acid test')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('The test result was saved.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.url === '/api/old-gold/g1/test').body).toEqual({ expectedVersion: 1, testedPurity: '18K', notes: 'Acid test' })
    expect(await screen.findByText('Rs. 56,374.75')).toBeInTheDocument()
    expect(screen.getByText('22K, tested as 18K')).toBeInTheDocument()
  })

  test('gold bought for cash cannot be tested; a credited record cannot be changed', async () => {
    const { user } = await open({
      'GET /api/old-gold?limit=100': ok({ exchanges: [exchange({ kind: 'cash_purchase' })] }),
      'GET /api/old-gold/g1': ok({ exchange: exchange({ kind: 'cash_purchase' }), ledger }),
    })
    await user.click(await screen.findByRole('button', { name: /Open old gold of Asha Verma/ }))
    expect(await screen.findByRole('button', { name: 'Cancel this record' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Record the test result' })).not.toBeInTheDocument()
  })

  test('a credited record cannot be tested or cancelled', async () => {
    const credited = exchange({ invoiceId: 'v1', invoiceNumber: 'INV/2026-27/0001' })
    const { user } = await open({ 'GET /api/old-gold?limit=100': ok({ exchanges: [credited] }), 'GET /api/old-gold/g1': ok({ exchange: credited, ledger }) })
    await user.click(await screen.findByRole('button', { name: /Open old gold of Asha Verma/ }))
    expect(await screen.findByText(/credited on an invoice, so its value can no longer change/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Record the test result' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel this record' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Process/ })).toBeInTheDocument()
  })

  test('processing into stock offers only pools of the same metal and purity; a refiner sale needs a note', async () => {
    const { api, user } = await open({
      'GET /api/old-gold?limit=100': ok({ exchanges: [exchange()] }),
      'GET /api/old-gold/g1': ok({ exchange: exchange(), ledger }),
      'POST /api/old-gold/g1/process': ok({ exchange: exchange({ status: 'processed' }), ledger }),
    })
    await user.click(await screen.findByRole('button', { name: /Open old gold of Asha Verma/ }))
    await user.click(await screen.findByRole('button', { name: /Process/ }))
    const poolSelect = screen.getByLabelText('Stock pool')
    expect(within(poolSelect).getAllByRole('option').map((option) => option.textContent)).toEqual(['Old gold 22K'])

    await user.selectOptions(screen.getByLabelText('Where does it go'), 'refiner')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Write down who it was sold to and for how much.')).toBeInTheDocument()
    expect(api.count('POST', '/api/old-gold/g1/process')).toBe(0)

    await user.selectOptions(screen.getByLabelText('Where does it go'), 'stock')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('The gold was processed.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.url === '/api/old-gold/g1/process').body).toEqual({ expectedVersion: 1, destination: 'stock', poolId: 'p22' })
  })

  test('cancelling needs a reason, and an out-of-date record is refused with the reason shown', async () => {
    const { api, user } = await open({
      'GET /api/old-gold?limit=100': ok({ exchanges: [exchange()] }),
      'GET /api/old-gold/g1': ok({ exchange: exchange(), ledger }),
      'POST /api/old-gold/g1/cancel': fail(409, 'Someone else changed this record. Check it and try again.', 'OLD_GOLD_CHANGED'),
    })
    await user.click(await screen.findByRole('button', { name: /Open old gold of Asha Verma/ }))
    await user.click(await screen.findByRole('button', { name: 'Cancel this record' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Enter a reason.')).toBeInTheDocument()
    expect(api.count('POST', '/api/old-gold/g1/cancel')).toBe(0)

    await user.type(screen.getByLabelText('Reason'), 'Customer kept it')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Someone else changed this record. Check it and try again.')).toBeInTheDocument()
  })
})

describe('old gold credit on an invoice', () => {
  test('ticking old gold takes its value off the invoice and sends its id', async () => {
    const credit = exchange({ finalValuePaise: 1450100, netWeightMg: 2000 })
    const { api, user } = await (async () => {
      storage.setToken('token')
      const fake = installFakeApi({
        'GET /api/auth/me': me(),
        'GET /health': healthy,
        'GET /api/invoices?limit=100': ok({ invoices: [] }),
        'GET /api/stock/pools': ok({ pools: [] }),
        'GET /api/rates/purities': ok({ purities }),
        'GET /api/customers?limit=8&search=Asha': ok({ customers: [{ id: 'c1', name: 'Asha Verma', mobile: null }] }),
        'GET /api/old-gold?customerId=c1&available=true&limit=50': ok({ exchanges: [credit] }),
        'GET /api/items?limit=8&search=GLD&status=available': ok({ items: [{ id: 'i1', code: 'GLD-000001', name: 'Ring', metalName: 'Gold', purity: '22K', netWeightMg: 5000 }] }),
        'POST /api/invoices/preview': ok({
          lines: [{ lineNo: 1, kind: 'item', ratePerGramPaise: 725050, rateSource: 'saved', rateDate: '2026-11-27', metalValuePaise: 3625250, makingChargePaise: 0, lineTotalPaise: 3625250 }],
          totals: { itemsTotalPaise: 3625250, discountPaise: 0, otherChargesPaise: 0, taxAmountPaise: 0, totalPaise: 3625250 },
        }),
        'POST /api/invoices': () => ({ status: 201, body: { replayed: false, invoice: { id: 'v1', number: 'INV/2026-27/0001' } } }),
        'GET /api/invoices/v1': ok({
          invoice: { id: 'v1', number: 'INV/2026-27/0001', date: '2026-11-27', status: 'issued', customer: { id: 'c1', name: 'Asha Verma', mobile: null }, itemsTotalPaise: 3625250, discountPaise: 0, otherChargesPaise: 0, taxAmountPaise: 0, totalPaise: 3625250, exchangeCreditPaise: 1450100, advanceAppliedPaise: 0, receivedPaise: 0, balancePaise: 2175150, createdBy: 'Priya', cancelledAt: null },
          lines: [], payments: [], oldGold: [{ id: 'g1', kind: 'exchange', metal: 'Gold 22K', netWeightMg: 2000, finalValuePaise: 1450100 }],
        }),
        'GET /api/payments?invoiceId=v1&limit=100': ok({ payments: [] }),
      })
      const person = userEvent.setup()
      render(<App />)
      await person.click(await screen.findByRole('button', { name: 'Invoices' }))
      await person.click(await screen.findByRole('button', { name: 'New invoice' }))
      return { api: fake, user: person }
    })()

    await user.click(screen.getByLabelText('Customer'))
    await user.paste('Asha')
    await user.click(await screen.findByRole('button', { name: /Asha Verma/ }))
    expect(await screen.findByText(/Exchange: Gold 22K, 2.000 g, worth Rs\. 14,501\.00/)).toBeInTheDocument()
    await user.click(screen.getByLabelText('Item code or name'))
    await user.paste('GLD')
    await user.click(await screen.findByRole('button', { name: 'Add GLD-000001' }))
    await screen.findByLabelText('Invoice totals')

    await user.click(screen.getByLabelText(/Exchange: Gold 22K/))
    expect(await screen.findByText('Due after old gold')).toBeInTheDocument()
    const totals = screen.getByLabelText('Invoice totals')
    expect(within(totals).getByText('- Rs. 14,501.00')).toBeInTheDocument()
    expect(within(totals).getByText('Rs. 21,751.50')).toBeInTheDocument()
    expect(screen.getByText('Balance after this payment: Rs. 21,751.50')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Issue invoice' }))
    await user.click(screen.getByRole('button', { name: 'Yes, issue it' }))
    await screen.findByRole('heading', { name: /INV\/2026-27\/0001/ })
    expect(api.calls.find((call) => call.method === 'POST' && call.url === '/api/invoices').body.exchangeIds).toEqual(['g1'])
    expect(screen.getByText('Gold 22K, 2.000 g')).toBeInTheDocument()
  })
})
