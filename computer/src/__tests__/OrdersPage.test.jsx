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

const purities = [{ metalCode: 'GOLD', metalName: 'Gold', purity: '22K' }]
const summary = (overrides) => ({ id: 'o1', number: 'ORD-000001', customerId: 'c1', customerName: 'Asha Verma', status: 'new', date: '2026-11-27', expectedDeliveryDate: '2026-12-20', deliveredOn: null, itemCount: 2, quotedPaise: 5400000, ...overrides })
const items = [
  { id: 'it1', lineNo: 1, description: 'Bridal necklace', metalCode: 'GOLD', metal: 'Gold', purity: '22K', expectedWeightMg: 5000, makingMethod: 'fixed', makingRateValue: 74750, priceType: 'fixed', amountPaise: 3700000, billed: false },
  { id: 'it2', lineNo: 2, description: 'Pair of earrings', metalCode: 'GOLD', metal: 'Gold', purity: '22K', expectedWeightMg: 2000, makingMethod: 'percentage', makingRateValue: 1200, priceType: 'estimated', amountPaise: 1700000, billed: false },
]
const detail = (orderOverrides, extra) => ({
  order: { ...summary(), customerMobile: '9876543210', cancelReason: null, notes: 'Wedding', createdBy: 'Priya Sharma', createdAt: '2026-11-27T05:00:00.000Z', version: 1, advanceTakenPaise: 500000, advanceAvailablePaise: 500000, ...orderOverrides },
  items,
  history: [{ id: 'h1', from: null, to: 'new', note: 'Order booked', at: '2026-11-27T05:00:00.000Z', by: 'Priya Sharma' }],
  invoices: [],
  ...extra,
})

async function open(routes) {
  storage.setToken('token')
  const api = installFakeApi({
    'GET /api/auth/me': me(),
    'GET /health': healthy,
    'GET /api/rates/purities': ok({ purities }),
    'GET /api/orders?group=pending&limit=100': ok({ orders: [summary()] }),
    ...routes,
  })
  const user = userEvent.setup()
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Orders' }))
  return { api, user }
}

const openOrder = async (routes) => {
  const result = await open({ 'GET /api/orders/o1': ok(detail()), ...routes })
  await result.user.click(await screen.findByRole('button', { name: 'Open ORD-000001' }))
  await screen.findByRole('heading', { name: /ORD-000001/ })
  return result
}

describe('orders list', () => {
  test('shows pending and completed orders apart', async () => {
    const { api, user } = await open({ 'GET /api/orders?group=completed&limit=100': ok({ orders: [summary({ id: 'o2', number: 'ORD-000002', status: 'delivered', deliveredOn: '2026-12-01' })] }) })
    const row = (await screen.findByText('ORD-000001')).closest('tr')
    expect(within(row).getByText('New')).toBeInTheDocument()
    expect(within(row).getByText('Rs. 54,000.00')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Completed' }))
    expect(await screen.findByText('ORD-000002')).toBeInTheDocument()
    expect(screen.queryByText('ORD-000001')).not.toBeInTheDocument()
    expect(api.count('GET', '/api/orders?group=completed&limit=100')).toBeGreaterThan(0)
  })

  test('searching sends the text, and an empty list says so', async () => {
    const { user } = await open({ 'GET /api/orders?group=pending&limit=100&search=zzz': ok({ orders: [] }) })
    await screen.findByText('ORD-000001')
    await user.type(screen.getByLabelText('Search by number or customer'), 'zzz')
    expect(await screen.findByText('No pending orders.')).toBeInTheDocument()
  })

  test('only an approved shop computer can use it', async () => {
    storage.setToken('token')
    installFakeApi({ 'GET /api/auth/me': me({ computerApproved: false }), 'GET /health': healthy })
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Orders' }))
    expect((await screen.findAllByText(/approve this computer/i)).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'New order' })).not.toBeInTheDocument()
  })
})

describe('booking an order', () => {
  async function startBooking(routes) {
    const result = await open({ 'GET /api/customers?limit=8&search=Asha': ok({ customers: [{ id: 'c1', name: 'Asha Verma', mobile: '9876543210' }] }), ...routes })
    await result.user.click(await screen.findByRole('button', { name: 'New order' }))
    return result
  }
  async function chooseCustomer(user) {
    await user.click(screen.getByLabelText('Customer'))
    await user.paste('Asha')
    await user.click(await screen.findByRole('button', { name: /Asha Verma/ }))
  }

  test('items, a fixed price, a delivery date and an advance are sent in paise and milligrams', async () => {
    const { api, user } = await startBooking({ 'POST /api/orders': () => ({ status: 201, body: { replayed: false, ...detail() } }), 'GET /api/orders/o1': ok(detail()) })
    await chooseCustomer(user)
    await user.type(screen.getByLabelText('Item description'), 'Bridal necklace')
    await user.type(screen.getByLabelText('Expected weight (g)'), '5')
    await user.selectOptions(screen.getByLabelText('Making charge'), 'fixed')
    await user.type(screen.getByLabelText('Making charge value'), '747.50')
    await user.selectOptions(screen.getByLabelText('Price'), 'fixed')
    await user.type(screen.getByLabelText('Agreed price (Rs.)'), '37000')
    await user.click(screen.getByRole('button', { name: 'Add item' }))
    expect(await screen.findByText('Quoted so far: Rs. 37,000.00')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Item description'), 'Pair of earrings')
    await user.type(screen.getByLabelText('Expected weight (g)'), '2')
    await user.type(screen.getByLabelText('Making charge value'), '12')
    await user.click(screen.getByRole('button', { name: 'Add item' }))
    await user.type(screen.getByLabelText('Advance received (Rs.)'), '5000')
    await user.selectOptions(screen.getByLabelText('Paid by'), 'upi')
    await user.click(screen.getByRole('button', { name: 'Book the order' }))

    expect(await screen.findByRole('heading', { name: /ORD-000001/ })).toBeInTheDocument()
    const body = api.calls.find((call) => call.method === 'POST' && call.url === '/api/orders').body
    expect(body).toMatchObject({
      customerId: 'c1',
      advance: { amountPaise: 500000, method: 'upi' },
      items: [
        { description: 'Bridal necklace', metalCode: 'GOLD', purity: '22K', expectedWeightMg: 5000, making: { method: 'fixed', value: 74750 }, priceType: 'fixed', amountPaise: 3700000 },
        { description: 'Pair of earrings',         expectedWeightMg: 2000, making: { method: 'percentage', value: 1200 }, priceType: 'estimated' },
      ],
    })
    expect(body.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/)
  })

  test('mistakes are explained and nothing is sent', async () => {
    const { api, user } = await startBooking({})
    await user.click(screen.getByRole('button', { name: 'Book the order' }))
    expect(await screen.findByText('Choose the customer.')).toBeInTheDocument()

    await chooseCustomer(user)
    await user.click(screen.getByRole('button', { name: 'Book the order' }))
    expect(await screen.findByText('Add at least one item.')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Item description'), 'Ring')
    await user.type(screen.getByLabelText('Expected weight (g)'), '1.2345')
    await user.click(screen.getByRole('button', { name: 'Add item' }))
    expect(await screen.findByText('Enter the expected weight in grams (at most 3 decimals).')).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Expected weight (g)'))
    await user.type(screen.getByLabelText('Expected weight (g)'), '2')
    await user.selectOptions(screen.getByLabelText('Price'), 'fixed')
    await user.click(screen.getByRole('button', { name: 'Add item' }))
    expect(await screen.findByText('A fixed price needs an amount.')).toBeInTheDocument()
    expect(api.count('POST', '/api/orders')).toBe(0)
  })
})

describe('an order', () => {
  test('shows its items, the advance held and its history', async () => {
    await openOrder({})
    const items_ = screen.getByRole('heading', { name: 'Items' }).closest('section')
    expect(within(items_).getByText('Bridal necklace')).toBeInTheDocument()
    expect(within(items_).getByText('Fixed: Rs. 37,000.00')).toBeInTheDocument()
    expect(within(items_).getByText('Estimated: Rs. 17,000.00')).toBeInTheDocument()
    expect(screen.getByText('Rs. 5,000.00', { selector: 'strong' })).toBeInTheDocument()
    expect(screen.getByText('Order booked')).toBeInTheDocument()
  })

  test('moving to the next stage sends the version', async () => {
    const { api, user } = await openOrder({ 'POST /api/orders/o1/status': () => ok(detail({ status: 'in_progress', version: 2 })) })
    await user.click(screen.getByRole('button', { name: 'Start work' }))
    await user.type(screen.getByLabelText('Note (optional)'), 'Goldsmith started')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('The order is now in progress.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.url === '/api/orders/o1/status').body).toEqual({ expectedVersion: 1, status: 'in_progress', note: 'Goldsmith started' })
  })

  test('delivered is refused until there is an invoice, and the reason is shown', async () => {
    const { user } = await openOrder({
      'GET /api/orders/o1': ok(detail({ status: 'ready' })),
      'POST /api/orders/o1/status': fail(409, 'This order has no invoice yet. Make and issue the invoice first, then mark the order delivered.', 'NO_INVOICE'),
    })
    await user.click(await screen.findByRole('button', { name: 'Mark delivered' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/This order has no invoice yet/)).toBeInTheDocument()
  })

  test('cancelling needs a reason, and does not give the advance back', async () => {
    let cancelled = false
    const { api, user } = await openOrder({
      'GET /api/orders/o1': () => ok(cancelled ? detail({ status: 'cancelled', cancelReason: 'Changed her mind', version: 2 }) : detail()),
      'POST /api/orders/o1/status': () => { cancelled = true; return ok(detail({ status: 'cancelled', version: 2 })) },
    })
    await user.click(screen.getByRole('button', { name: 'Cancel the order' }))
    expect(screen.getByText(/does not give the advance back/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Enter a reason for cancelling the order.')).toBeInTheDocument()
    expect(api.count('POST', '/api/orders/o1/status')).toBe(0)

    await user.type(screen.getByLabelText('Reason'), 'Changed her mind')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('The order is now cancelled.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.url === '/api/orders/o1/status').body).toEqual({ expectedVersion: 1, status: 'cancelled', reason: 'Changed her mind' })
    expect(await screen.findByText(/still held\. Decide whether to give some or all of it back/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Give back the advance' })).toBeInTheDocument()
  })

  test('an advance is taken against the order, and only the advance held can be given back', async () => {
    const { api, user } = await openOrder({ 'POST /api/payments': () => ({ status: 201, body: { replayed: false, payment: {} } }) })
    await user.click(screen.getByRole('button', { name: 'Take an advance' }))
    await user.type(screen.getByLabelText('Amount (Rs.)'), '2000')
    await user.click(screen.getByRole('button', { name: 'Save advance' }))
    expect(await screen.findByText('The advance was saved.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.method === 'POST' && call.url === '/api/payments').body).toMatchObject({ kind: 'advance', orderId: 'o1', amountPaise: 200000 })

    await user.click(screen.getByRole('button', { name: 'Give back some advance' }))
    await user.type(screen.getByLabelText('Amount (Rs.)'), '5000.01')
    await user.click(screen.getByRole('button', { name: 'Save refund' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('cannot be more than Rs. 5,000.00 (the advance still held)')
  })

  test('an item can be added and changed while the order is open', async () => {
    const { api, user } = await openOrder({
      'POST /api/orders/o1/items': () => ({ status: 201, body: detail({ version: 2 }) }),
      'PUT /api/orders/o1/items/it2': () => ok(detail({ version: 3 })),
    })
    await user.click(screen.getByRole('button', { name: 'Add another item' }))
    await user.type(screen.getByLabelText('Item description'), 'Matching bangle')
    await user.type(screen.getByLabelText('Expected weight (g)'), '3')
    await user.click(screen.getByRole('button', { name: 'Save item' }))
    expect(await screen.findByText('The item was added.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.url === '/api/orders/o1/items').body).toMatchObject({ expectedVersion: 1, item: { description: 'Matching bangle', expectedWeightMg: 3000, priceType: 'estimated' } })

    await user.click(screen.getByRole('button', { name: 'Edit item 2' }))
    expect(screen.getByLabelText('Item description')).toHaveValue('Pair of earrings')
    expect(screen.getByLabelText('Expected weight (g)')).toHaveValue('2.000')
    expect(screen.getByLabelText('Making charge value')).toHaveValue('12.00')
    await user.clear(screen.getByLabelText('Expected weight (g)'))
    await user.type(screen.getByLabelText('Expected weight (g)'), '2.5')
    await user.click(screen.getByRole('button', { name: 'Save item' }))
    expect(await screen.findByText('The item was changed.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.method === 'PUT').body.item).toMatchObject({ expectedWeightMg: 2500, making: { method: 'percentage', value: 1200 } })
  })

  test('a billed item cannot be edited, and a delivered order has no stage buttons', async () => {
    await openOrder({ 'GET /api/orders/o1': ok(detail({ status: 'delivered', deliveredOn: '2026-12-01' }, { items: items.map((item) => ({ ...item, billed: true })) })) })
    expect(screen.getAllByText('Invoiced')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: /Edit item/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mark ready' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Make invoice' })).not.toBeInTheDocument()
  })
})

describe('invoice for an order', () => {
  const previewBody = ({ body }) => {
    const lines = body.lines.map((line, index) => {
      const making = line.making.method === 'fixed' ? line.making.value : 0
      return { lineNo: index + 1, kind: line.kind, ratePerGramPaise: 725050, rateSource: 'saved', rateDate: '2026-11-27', metalValuePaise: 3625250, makingChargePaise: making, lineTotalPaise: 3625250 + making }
    })
    const items_ = lines.reduce((sum, line) => sum + line.lineTotalPaise, 0)
    return ok({ lines, totals: { itemsTotalPaise: items_, discountPaise: 0, otherChargesPaise: 0, taxAmountPaise: 0, totalPaise: items_ } })
  }

  async function startInvoice(routes) {
    const result = await openOrder({
      'POST /api/invoices/preview': previewBody,
      'POST /api/invoices': () => ({ status: 201, body: { replayed: false, invoice: { id: 'v1', number: 'INV/2026-27/0001' } } }),
      'GET /api/invoices/v1': ok({
        invoice: { id: 'v1', number: 'INV/2026-27/0001', date: '2026-11-27', status: 'issued', customer: { id: 'c1', name: 'Asha Verma', mobile: null }, itemsTotalPaise: 3700000, discountPaise: 0, otherChargesPaise: 0, taxAmountPaise: 0, totalPaise: 3700000, exchangeCreditPaise: 0, advanceAppliedPaise: 500000, receivedPaise: 0, balancePaise: 3200000, createdBy: 'Priya', cancelledAt: null },
        lines: [], payments: [], oldGold: [],
      }),
      'GET /api/payments?invoiceId=v1&limit=100': ok({ payments: [] }),
      ...routes,
    })
    await result.user.click(screen.getByRole('button', { name: 'Make invoice' }))
    await screen.findByRole('heading', { name: 'New invoice' })
    return result
  }

  test('the order items become lines, the advance is applied, and the fixed price is respected', async () => {
    const { api, user } = await startInvoice({})
    expect(await screen.findByText(/For order ORD-000001/)).toBeInTheDocument()
    expect(screen.getByLabelText('Making charge for line 1')).toHaveValue('747.50')
    expect(screen.getByLabelText('Gross weight for line 1')).toHaveValue('5.000')
    expect(screen.getByLabelText('Advance applied (Rs.)')).toHaveValue('5000.00')
    expect(await screen.findByText('Agreed fixed price: Rs. 37,000.00')).toBeInTheDocument()

    // The goldsmith used 5.200 g of metal; the fixed price must still be met, so the making charge is changed.
    await user.clear(screen.getByLabelText('Making charge for line 1'))
    await user.type(screen.getByLabelText('Making charge for line 1'), '700')
    expect(await screen.findByText(/line comes to Rs\. 36,952\.50/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Issue invoice' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Match the agreed price' }))
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Issue invoice' })).toBeEnabled())
    expect(screen.getByLabelText('Making charge for line 1')).toHaveValue('747.50')

    await user.click(screen.getByRole('button', { name: 'Issue invoice' }))
    await user.click(screen.getByRole('button', { name: 'Yes, issue it' }))
    await screen.findByRole('heading', { name: /INV\/2026-27\/0001/ })
    const body = api.calls.find((call) => call.method === 'POST' && call.url === '/api/invoices').body
    expect(body).toMatchObject({ customerId: 'c1', orderId: 'o1', advanceAppliedPaise: 500000 })
    expect(body.lines).toEqual([
      { kind: 'custom', description: 'Bridal necklace', metalCode: 'GOLD', purity: '22K', grossWeightMg: 5000, stoneWeightMg: 0, orderItemId: 'it1', making: { method: 'fixed', value: 74750 } },
      { kind: 'custom', description: 'Pair of earrings', metalCode: 'GOLD', purity: '22K', grossWeightMg: 2000, stoneWeightMg: 0, orderItemId: 'it2', making: { method: 'percentage', value: 1200 } },
    ])
  })

  test('more advance than is held is refused before anything is sent', async () => {
    const { api, user } = await startInvoice({})
    await screen.findByLabelText('Invoice totals')
    await user.clear(screen.getByLabelText('Advance applied (Rs.)'))
    await user.type(screen.getByLabelText('Advance applied (Rs.)'), '6000')

    expect(await screen.findByText('The advance applied cannot be more than the advance held for the order (Rs. 5,000.00).')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Issue invoice' })).toBeDisabled()
    expect(api.count('POST', '/api/invoices')).toBe(0)
  })

  test('items that are already invoiced are not offered again', async () => {
    storage.setToken('token')
    const { user } = await openOrder({ 'GET /api/orders/o1': ok(detail({ status: 'ready' }, { items: [{ ...items[0], billed: true }, items[1]] })), 'POST /api/invoices/preview': previewBody })
    await user.click(screen.getByRole('button', { name: 'Make invoice' }))
    await screen.findByRole('heading', { name: 'New invoice' })
    expect(screen.queryByLabelText('Making charge for line 2')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Making charge for line 1')).toHaveValue('12.00')
  })
})
