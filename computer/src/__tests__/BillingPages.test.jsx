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

const asha = { id: 'c1', name: 'Asha Verma', mobile: '9876543210', outstandingPaise: 0 }
const ring = { id: 'i1', code: 'GLD-000001', name: 'Plain ring', metalName: 'Gold', purity: '22K', netWeightMg: 5000 }
const previewAnswer = {
  lines: [{ lineNo: 1, kind: 'item', ratePerGramPaise: 725050, rateSource: 'saved', rateDate: '2026-11-27', metalValuePaise: 3625250, makingChargePaise: 435030, lineTotalPaise: 4060280 }],
  totals: { itemsTotalPaise: 4060280, discountPaise: 0, otherChargesPaise: 0, taxAmountPaise: 0, totalPaise: 4060280 },
}
const invoiceSummary = { id: 'v1', number: 'INV/2026-27/0001', date: '2026-11-27', status: 'issued', customerId: 'c1', customerName: 'Asha Verma', totalPaise: 4060280, receivedPaise: 1000000, balancePaise: 3060280 }
const invoiceDetail = {
  invoice: {
    ...invoiceSummary, customer: { id: 'c1', name: 'Asha Verma', mobile: '9876543210', address: null }, itemsTotalPaise: 4060280, discountPaise: 0, otherChargesPaise: 0, taxAmountPaise: 0,
    exchangeCreditPaise: 0, advanceAppliedPaise: 0, notes: 'Wedding set', estimateNumber: null, createdBy: 'Priya Sharma', createdAt: '2026-11-27T05:00:00.000Z', cancelledAt: null, cancelledBy: null, cancelReason: null, version: 1,
  },
  lines: [{ lineNo: 1, itemId: 'i1', poolId: null, code: 'GLD-000001', description: 'Plain ring', metal: 'Gold', purity: '22K', grossWeightMg: 5000, stoneWeightMg: 0, netWeightMg: 5000, ratePerGramPaise: 725050, rateDate: '2026-11-27', metalValuePaise: 3625250, makingMethod: 'percentage', makingRateValue: 1200, makingChargePaise: 435030, lineTotalPaise: 4060280 }],
  payments: [{ id: 'p1', direction: 'in', purpose: 'payment', method: 'upi', amountPaise: 1000000, paidOn: '2026-11-27', reference: 'UPI-1' }],
}
const estimateSummary = { id: 'e1', number: 'EST-000001', date: '2026-11-27', status: 'issued', customerId: 'c1', customerName: 'Asha Verma', totalPaise: 2235150 }
const paymentRow = {
  id: 'p1', direction: 'in', purpose: 'payment', method: 'upi', amountPaise: 1000000, paidOn: '2026-11-27', customerId: 'c1', customerName: 'Asha Verma', supplierId: null, supplierName: null,
  invoiceId: 'v1', invoiceNumber: 'INV/2026-27/0001', orderId: null, orderNumber: null, purchaseId: null, reference: 'UPI-1', notes: null, reversesPaymentId: null, reversedByPaymentId: null, createdBy: 'Priya Sharma', createdAt: '2026-11-27T05:00:00.000Z',
}
const estimateDetail = {
  estimate: { ...estimateSummary, customerMobile: '9876543210', itemsTotalPaise: 2235150, discountPaise: 0, taxAmountPaise: 0, notes: 'Valid for a week', createdBy: 'Priya Sharma', createdAt: '2026-11-27T05:00:00.000Z', version: 1 },
  lines: [{ lineNo: 1, description: 'Chain', metalCode: 'GOLD', metal: 'Gold', purity: '22K', weightMg: 3000, ratePerGramPaise: 725050, rateDate: '2026-11-27', metalValuePaise: 2175150, makingMethod: 'per_gram', makingRateValue: 2000, makingChargePaise: 60000, lineTotalPaise: 2235150 }],
}

async function open(page, routes, meOverrides) {
  storage.setToken('token')
  const api = installFakeApi({
    'GET /api/auth/me': me(meOverrides),
    'GET /health': healthy,
    'GET /api/stock/pools': ok({ pools: [] }),
    'GET /api/rates/purities': ok({ purities: [{ metalCode: 'GOLD', metalName: 'Gold', purity: '22K' }] }),
    ...routes,
  })
  const user = userEvent.setup()
  render(<App />)
  await user.click(await screen.findByRole('button', { name: page }))
  return { api, user }
}

// Writes the whole text in one go (typing letter by letter would send a request for each letter).
async function paste(user, label, text) {
  await user.click(screen.getByLabelText(label))
  await user.paste(text)
}

async function startInvoice(routes) {
  const result = await open('Invoices', { 'GET /api/invoices?limit=100': ok({ invoices: [invoiceSummary] }), ...routes })
  await result.user.click(await screen.findByRole('button', { name: 'New invoice' }))
  return result
}

describe('invoices page', () => {
  test('only an approved shop computer can use it', async () => {
    await open('Invoices', {}, { computerApproved: false })
    expect((await screen.findAllByText(/approve this computer/i)).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'New invoice' })).not.toBeInTheDocument()
  })

  test('lists invoices with what is still due, and filters by status', async () => {
    const { api, user } = await open('Invoices', {
      'GET /api/invoices?limit=100': ok({ invoices: [invoiceSummary] }),
      'GET /api/invoices?limit=100&status=cancelled': ok({ invoices: [] }),
    })
    const row = (await screen.findByText('INV/2026-27/0001')).closest('tr')
    expect(within(row).getByText('Rs. 30,602.80')).toBeInTheDocument()
    expect(within(row).getByText('issued')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Status'), 'cancelled')
    expect(await screen.findByText('No invoices yet.')).toBeInTheDocument()
    expect(api.count('GET', '/api/invoices?limit=100&status=cancelled')).toBeGreaterThan(0)
  })

  test('an invoice shows every figure as issued, with the payments', async () => {
    const { user } = await open('Invoices', { 'GET /api/invoices?limit=100': ok({ invoices: [invoiceSummary] }), 'GET /api/invoices/v1': ok(invoiceDetail), 'GET /api/payments?invoiceId=v1&limit=100': ok({ payments: [paymentRow] }) })
    await user.click(await screen.findByRole('button', { name: 'Open INV/2026-27/0001' }))

    expect(await screen.findByRole('heading', { name: /INV\/2026-27\/0001/ })).toBeInTheDocument()
    const items = screen.getByRole('heading', { name: 'Items' }).closest('section')
    expect(within(items).getByText('GLD-000001 Plain ring')).toBeInTheDocument()
    expect(within(items).getByText('12.00% of metal value')).toBeInTheDocument()
    const amounts = screen.getByRole('heading', { name: 'Amounts' }).closest('section')
    expect(within(amounts).getByText('Balance due')).toBeInTheDocument()
    expect(within(amounts).getByText('Rs. 30,602.80')).toBeInTheDocument()
    const paymentsBox = screen.getByRole('heading', { name: 'Payments' }).closest('section')
    expect(within(paymentsBox).getByText('UPI (UPI-1)')).toBeInTheDocument()
    expect(screen.getByText('Wedding set')).toBeInTheDocument()
  })

  test('the PDF is fetched with the sign-in and opened in a new tab', async () => {
    const create = vi.fn(() => 'blob:pdf')
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() }))
    const openTab = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { api, user } = await open('Invoices', {
      'GET /api/invoices?limit=100': ok({ invoices: [invoiceSummary] }),
      'GET /api/invoices/v1': ok(invoiceDetail), 'GET /api/payments?invoiceId=v1&limit=100': ok({ payments: [paymentRow] }),
      'GET /api/invoices/v1/pdf': { status: 200, body: new Blob(['%PDF-1.3']) },
    })
    await user.click(await screen.findByRole('button', { name: 'Open INV/2026-27/0001' }))
    await user.click(await screen.findByRole('button', { name: 'View / print PDF' }))

    await vi.waitFor(() => expect(openTab).toHaveBeenCalledWith('blob:pdf', '_blank'))
    expect(api.calls.find((call) => call.url === '/api/invoices/v1/pdf').headers.Authorization).toBe('Bearer token')
  })

  test('cancelling needs a reason; an invoice with payments is refused with the explanation', async () => {
    const { api, user } = await open('Invoices', {
      'GET /api/invoices?limit=100': ok({ invoices: [invoiceSummary] }),
      'GET /api/invoices/v1': ok(invoiceDetail), 'GET /api/payments?invoiceId=v1&limit=100': ok({ payments: [paymentRow] }),
      'POST /api/invoices/v1/cancel': fail(409, 'This invoice has received Rs. 10,000.00. Refund the payments first, then cancel the invoice.', 'HAS_PAYMENTS'),
    })
    await user.click(await screen.findByRole('button', { name: 'Open INV/2026-27/0001' }))
    await user.click(await screen.findByRole('button', { name: 'Cancel invoice' }))
    await user.click(screen.getByRole('button', { name: 'Cancel the invoice' }))
    expect(await screen.findByText('Enter a reason.')).toBeInTheDocument()
    expect(api.count('POST', '/api/invoices/v1/cancel')).toBe(0)

    await user.type(screen.getByLabelText('Reason'), 'Wrong customer')
    await user.click(screen.getByRole('button', { name: 'Cancel the invoice' }))
    expect(await screen.findByText(/Refund the payments first/)).toBeInTheDocument()
    expect(api.calls.find((call) => call.url === '/api/invoices/v1/cancel').body).toEqual({ reason: 'Wrong customer' })
  })
})

describe('making an invoice', () => {
  const issueRoutes = (extra) => ({
    'GET /api/customers?limit=8&search=Asha': ok({ customers: [asha] }),
    'GET /api/items?limit=8&search=GLD&status=available': ok({ items: [ring] }),
    'POST /api/invoices/preview': ok(previewAnswer),
    'GET /api/invoices/v1': ok(invoiceDetail), 'GET /api/payments?invoiceId=v1&limit=100': ok({ payments: [paymentRow] }),
    ...extra,
  })

  async function fillBasics(user) {
    await paste(user, 'Customer', 'Asha')
    await user.click(await screen.findByRole('button', { name: /Asha Verma/ }))
    await paste(user, 'Item code or name', 'GLD')
    await user.click(await screen.findByRole('button', { name: 'Add GLD-000001' }))
    await user.type(screen.getByLabelText('Making charge for line 1'), '12')
  }

  test('shows the preview from the shop computer and issues the invoice after a confirmation', async () => {
    const { api, user } = await startInvoice(issueRoutes({ 'POST /api/invoices': () => ({ status: 201, body: { replayed: false, ...invoiceDetail } }) }))
    await fillBasics(user)

    expect(await screen.findByText('Saved rate, dated 27 Nov 2026')).toBeInTheDocument()
    const totals = screen.getByLabelText('Invoice totals')
    expect(within(totals).getByText('Rs. 40,602.80', { selector: 'strong' })).toBeInTheDocument()
    const previewCall = api.calls.filter((call) => call.url === '/api/invoices/preview').at(-1)
    expect(previewCall.body).toEqual({ lines: [{ kind: 'item', itemId: 'i1', making: { method: 'percentage', value: 1200 } }], quote: false })

    await user.type(screen.getByLabelText('Amount received now (Rs.)'), '10000')
    await user.selectOptions(screen.getByLabelText('Paid by'), 'upi')
    expect(await screen.findByText('Balance after this payment: Rs. 30,602.80')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Issue invoice' }))
    expect(screen.getByText(/Issue invoice for Rs\. 40,602\.80 to Asha Verma\?/)).toBeInTheDocument()
    expect(api.count('POST', '/api/invoices')).toBe(0)
    await user.click(screen.getByRole('button', { name: 'Yes, issue it' }))

    expect(await screen.findByRole('heading', { name: /INV\/2026-27\/0001/ })).toBeInTheDocument()
    const body = api.calls.find((call) => call.method === 'POST' && call.url === '/api/invoices').body
    expect(body).toMatchObject({ customerId: 'c1', receivedPaise: 1000000, paymentMethod: 'upi', lines: [{ kind: 'item', itemId: 'i1', making: { method: 'percentage', value: 1200 } }] })
    expect(body.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/)
  })

  test('an agreed rate, a discount and other charges are sent in paise and basis points', async () => {
    const { api, user } = await startInvoice(issueRoutes())
    await fillBasics(user)
    await user.type(screen.getByLabelText('Agreed rate for line 1'), '7200.50')
    await user.selectOptions(screen.getByLabelText('Discount'), 'percent')
    await user.type(screen.getByLabelText('Discount (%)'), '2.5')
    await user.type(screen.getByLabelText('Other charges (Rs.)'), '100')

    await vi.waitFor(() => {
      const last = api.calls.filter((call) => call.url === '/api/invoices/preview').at(-1)
      expect(last.body).toEqual({
        lines: [{ kind: 'item', itemId: 'i1', ratePerGramPaise: 720050, making: { method: 'percentage', value: 1200 } }],
        discount: { kind: 'percent', value: 250 },
        otherChargesPaise: 10000,
        quote: false,
      })
    })
  })

  test('a metal line by weight and a custom line are accepted', async () => {
    const { api, user } = await startInvoice({
      'GET /api/stock/pools': ok({ pools: [{ id: 'p1', name: 'Silver bulk', weightMg: 20000 }] }),
      'POST /api/invoices/preview': ok({ ...previewAnswer, lines: [previewAnswer.lines[0], previewAnswer.lines[0]] }),
    })
    await user.click(screen.getByRole('button', { name: 'Metal by weight' }))
    await user.type(await screen.findByLabelText('Weight to sell (g)'), '10')
    await user.click(screen.getByRole('button', { name: 'Add metal' }))
    await user.click(screen.getByRole('button', { name: 'Custom line' }))
    await user.type(screen.getByLabelText('Description'), 'Made to order pendant')
    await user.type(screen.getByLabelText('Gross weight (g)'), '2')
    await user.type(screen.getByLabelText('Stone weight (g)'), '0.5')
    await user.click(screen.getByRole('button', { name: 'Add line' }))

    await vi.waitFor(() => {
      const last = api.calls.filter((call) => call.url === '/api/invoices/preview').at(-1)
      expect(last.body.lines).toEqual([
        { kind: 'pool', poolId: 'p1', weightMg: 10000, making: { method: 'percentage', value: 0 } },
        { kind: 'custom', description: 'Made to order pendant', metalCode: 'GOLD', purity: '22K', grossWeightMg: 2000, stoneWeightMg: 500, making: { method: 'percentage', value: 0 } },
      ])
    })
  })

  test('a mistake in a line is explained and nothing is sent to be priced', async () => {
    const { api, user } = await startInvoice(issueRoutes())
    await fillBasics(user)
    await vi.waitFor(() => expect(api.count('POST', '/api/invoices/preview')).toBeGreaterThan(0))
    const before = api.count('POST', '/api/invoices/preview')
    await user.clear(screen.getByLabelText('Making charge for line 1'))
    await user.type(screen.getByLabelText('Making charge for line 1'), 'abc')

    expect(await screen.findByRole('alert')).toHaveTextContent('Line 1: enter the making charge as a number')
    expect(screen.getByRole('button', { name: 'Issue invoice' })).toBeDisabled()
    expect(api.count('POST', '/api/invoices/preview')).toBe(before)
  })

  test('the shop computer refusing a line (no rate saved) is shown, and the invoice cannot be issued', async () => {
    const { user } = await startInvoice(issueRoutes({ 'POST /api/invoices/preview': fail(400, 'Line 1: no rate is saved for Gold 22K. Enter the agreed rate.', 'NO_RATE') }))
    await fillBasics(user)

    expect(await screen.findByText('Line 1: no rate is saved for Gold 22K. Enter the agreed rate.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Issue invoice' })).toBeDisabled()
  })

  test('a refusal when issuing (stock sold meanwhile) is shown and nothing is lost', async () => {
    const { user } = await startInvoice(issueRoutes({ 'POST /api/invoices': fail(409, 'Line 1: GLD-000001 is not available (it is sold).', 'ITEM_NOT_AVAILABLE') }))
    await fillBasics(user)
    await screen.findByLabelText('Invoice totals')
    await user.click(screen.getByRole('button', { name: 'Issue invoice' }))
    await user.click(screen.getByRole('button', { name: 'Yes, issue it' }))

    expect(await screen.findByText('Line 1: GLD-000001 is not available (it is sold).')).toBeInTheDocument()
    expect(screen.getByLabelText('Making charge for line 1')).toHaveValue('12')
  })

  test('without a customer the invoice cannot be issued', async () => {
    const { user } = await startInvoice(issueRoutes())
    await paste(user, 'Item code or name', 'GLD')
    await user.click(await screen.findByRole('button', { name: 'Add GLD-000001' }))
    expect(screen.getByRole('button', { name: 'Issue invoice' })).toBeDisabled()
    expect(screen.getByText('Choose a customer and add at least one line.')).toBeInTheDocument()
  })
})

describe('estimates page', () => {
  test('lists estimates and shows one with its lines', async () => {
    const { user } = await open('Estimates', { 'GET /api/estimates?limit=100': ok({ estimates: [estimateSummary, { ...estimateSummary, id: 'e2', number: 'EST-000002', customerId: null, customerName: null }] }), 'GET /api/estimates/e1': ok(estimateDetail) })
    expect(await screen.findByText('Walk-in')).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Open EST-000001' }))

    expect(await screen.findByRole('heading', { name: /EST-000001/ })).toBeInTheDocument()
    expect(screen.getByText('Chain')).toBeInTheDocument()
    expect(screen.getByText('Rs. 20.00 per gram')).toBeInTheDocument()
    expect(screen.getByText(/This is a quote, not an invoice/)).toBeInTheDocument()
  })

  test('a walk-in estimate can be saved without a customer', async () => {
    const { api, user } = await open('Estimates', {
      'GET /api/estimates?limit=100': ok({ estimates: [] }),
      'GET /api/items?limit=8&search=GLD': ok({ items: [ring] }),
      'POST /api/invoices/preview': ok(previewAnswer),
      'POST /api/estimates': () => ({ status: 201, body: { replayed: false, ...estimateDetail } }),
      'GET /api/estimates/e1': ok(estimateDetail),
    })
    await user.click(await screen.findByRole('button', { name: 'New estimate' }))
    await paste(user, 'Item code or name', 'GLD')
    await user.click(await screen.findByRole('button', { name: 'Add GLD-000001' }))
    await user.type(screen.getByLabelText('Making charge for line 1'), '12')
    await screen.findByLabelText('Invoice totals')
    expect(api.calls.filter((call) => call.url === '/api/invoices/preview').at(-1).body.quote).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Save estimate' }))
    await user.click(screen.getByRole('button', { name: 'Yes, save it' }))
    expect(await screen.findByRole('heading', { name: /EST-000001/ })).toBeInTheDocument()
    const body = api.calls.find((call) => call.method === 'POST' && call.url === '/api/estimates').body
    expect(body.customerId).toBeUndefined()
    expect(body.lines).toEqual([{ kind: 'item', itemId: 'i1', making: { method: 'percentage', value: 1200 } }])
  })

  test('"Make invoice" opens the invoice screen with the estimate filled in', async () => {
    const { api, user } = await open('Estimates', {
      'GET /api/estimates?limit=100': ok({ estimates: [estimateSummary] }),
      'GET /api/estimates/e1': ok(estimateDetail),
      'POST /api/invoices/preview': ok(previewAnswer),
      'POST /api/invoices': () => ({ status: 201, body: { replayed: false, ...invoiceDetail } }),
      'GET /api/invoices/v1': ok(invoiceDetail), 'GET /api/payments?invoiceId=v1&limit=100': ok({ payments: [paymentRow] }),
    })
    await user.click(await screen.findByRole('button', { name: 'Open EST-000001' }))
    await user.click(await screen.findByRole('button', { name: 'Make invoice' }))

    expect(await screen.findByRole('heading', { name: 'New invoice' })).toBeInTheDocument()
    expect(screen.getByText('Asha Verma')).toBeInTheDocument()
    expect(screen.getByText(/Made from estimate EST-000001/)).toBeInTheDocument()
    expect(screen.getByLabelText('Agreed rate for line 1')).toHaveValue('7250.50')
    expect(screen.getByLabelText('Making charge for line 1')).toHaveValue('20.00')

    await screen.findByLabelText('Invoice totals')
    await user.click(screen.getByRole('button', { name: 'Issue invoice' }))
    await user.click(screen.getByRole('button', { name: 'Yes, issue it' }))
    await screen.findByRole('heading', { name: /INV\/2026-27\/0001/ })
    expect(api.calls.find((call) => call.method === 'POST' && call.url === '/api/invoices').body).toMatchObject({
      estimateId: 'e1',
      customerId: 'c1',
      lines: [{ kind: 'custom', description: 'Chain', metalCode: 'GOLD', purity: '22K', grossWeightMg: 3000, stoneWeightMg: 0, ratePerGramPaise: 725050, making: { method: 'per_gram', value: 2000 } }],
    })
  })

  test('an estimate can be cancelled with a reason', async () => {
    const { api, user } = await open('Estimates', {
      'GET /api/estimates?limit=100': ok({ estimates: [estimateSummary] }),
      'GET /api/estimates/e1': ok(estimateDetail),
      'POST /api/estimates/e1/cancel': ok({ estimate: { ...estimateDetail.estimate, status: 'cancelled' }, lines: [] }),
    })
    await user.click(await screen.findByRole('button', { name: 'Open EST-000001' }))
    await user.click(await screen.findByRole('button', { name: 'Cancel estimate' }))
    await user.type(screen.getByLabelText('Reason'), 'Price changed')
    await user.click(screen.getByRole('button', { name: 'Cancel the estimate' }))

    await vi.waitFor(() => expect(api.count('POST', '/api/estimates/e1/cancel')).toBe(1))
    expect(api.calls.find((call) => call.url === '/api/estimates/e1/cancel').body).toEqual({ reason: 'Price changed' })
  })
})
