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

const payment = (overrides) => ({
  id: 'p1', direction: 'in', purpose: 'payment', method: 'upi', amountPaise: 1000000, paidOn: '2026-11-27', customerId: 'c1', customerName: 'Asha Verma', supplierId: null, supplierName: null,
  invoiceId: 'v1', invoiceNumber: 'INV/2026-27/0001', orderId: null, orderNumber: null, purchaseId: null, reference: 'UPI-1', notes: null, reversesPaymentId: null, reversedByPaymentId: null, createdBy: 'Priya Sharma', createdAt: '2026-11-27T05:00:00.000Z', ...overrides,
})
const invoiceSummary = { id: 'v1', number: 'INV/2026-27/0001', date: '2026-11-27', status: 'issued', customerId: 'c1', customerName: 'Asha Verma', totalPaise: 4060280, receivedPaise: 1000000, balancePaise: 3060280 }
const invoiceDetail = (overrides) => ({
  invoice: {
    ...invoiceSummary, customer: { id: 'c1', name: 'Asha Verma', mobile: '9876543210', address: null }, itemsTotalPaise: 4060280, discountPaise: 0, otherChargesPaise: 0, taxAmountPaise: 0,
    exchangeCreditPaise: 0, advanceAppliedPaise: 0, notes: null, estimateNumber: null, createdBy: 'Priya Sharma', createdAt: '2026-11-27T05:00:00.000Z', cancelledAt: null, cancelledBy: null, cancelReason: null, version: 1, ...overrides,
  },
  lines: [{ lineNo: 1, itemId: 'i1', poolId: null, code: 'GLD-000001', description: 'Plain ring', metal: 'Gold', purity: '22K', grossWeightMg: 5000, stoneWeightMg: 0, netWeightMg: 5000, ratePerGramPaise: 725050, rateDate: '2026-11-27', metalValuePaise: 3625250, makingMethod: 'percentage', makingRateValue: 1200, makingChargePaise: 435030, lineTotalPaise: 4060280 }],
  payments: [],
})
const supplier = { id: 's1', name: 'Bullion House', contactNumber: '9000000009', address: 'Market Road', notes: null, isActive: true, version: 1, createdAt: '2026-11-27T05:00:00.000Z', owedPaise: 5000000 }

async function open(page, routes) {
  storage.setToken('token')
  const api = installFakeApi({ 'GET /api/auth/me': me(), 'GET /health': healthy, ...routes })
  const user = userEvent.setup()
  render(<App />)
  await user.click(await screen.findByRole('button', { name: page }))
  return { api, user }
}

describe('who owes', () => {
  test('lists the customers who owe money, with the total', async () => {
    await open('Payments', {
      'GET /api/payments/outstanding': ok({ totalPaise: 7875750, customers: [{ customerId: 'c1', name: 'Asha Verma', mobile: '9876543210', invoiceCount: 2, balancePaise: 7250500, oldestInvoiceDate: '2026-11-20' }, { customerId: 'c2', name: 'Ravi Kumar', mobile: null, invoiceCount: 1, balancePaise: 625250, oldestInvoiceDate: '2026-11-25' }] }),
    })
    expect(await screen.findByText('Total still to be received: Rs. 78,757.50')).toBeInTheDocument()
    const row = screen.getByText('Asha Verma').closest('tr')
    expect(within(row).getByText('20 Nov 2026')).toBeInTheDocument()
    expect(within(row).getByText('Rs. 72,505.00')).toBeInTheDocument()
  })

  test('says so when nobody owes anything', async () => {
    await open('Payments', { 'GET /api/payments/outstanding': ok({ totalPaise: 0, customers: [] }) })
    expect(await screen.findByText('Nobody owes anything.')).toBeInTheDocument()
  })
})

describe('payment history', () => {
  async function openHistory(routes) {
    const result = await open('Payments', { 'GET /api/payments/outstanding': ok({ totalPaise: 0, customers: [] }), ...routes })
    await result.user.click(await screen.findByRole('button', { name: 'Payment history' }))
    return result
  }

  test('shows money in and out, and a reversed payment is tagged', async () => {
    await openHistory({
      'GET /api/payments?limit=200': ok({ payments: [
        payment({ id: 'p3', direction: 'out', purpose: 'refund', amountPaise: 200000, reference: null }),
        payment({ id: 'p2', reversedByPaymentId: 'p4', amountPaise: 500000 }),
        payment({ id: 'p5', direction: 'out', supplierId: 's1', supplierName: 'Bullion House', customerId: null, customerName: null, invoiceId: null, invoiceNumber: null, method: 'bank_transfer', amountPaise: 4000000 }),
      ] }),
    })
    const rows = (await screen.findAllByRole('row')).slice(1)
    expect(within(rows[0]).getByText('Refund')).toBeInTheDocument()
    expect(within(rows[0]).getByText('-Rs. 2,000.00')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Reversed')).toBeInTheDocument()
    expect(within(rows[1]).queryByRole('button', { name: /Reverse payment/ })).not.toBeInTheDocument()
    expect(within(rows[2]).getByText('Bullion House')).toBeInTheDocument()
    expect(within(rows[2]).getByText('Paid to supplier')).toBeInTheDocument()
  })

  test('filtering sends the direction', async () => {
    const { api, user } = await openHistory({ 'GET /api/payments?limit=200': ok({ payments: [payment()] }), 'GET /api/payments?limit=200&direction=out': ok({ payments: [] }) })
    await screen.findByText('INV/2026-27/0001')
    await user.selectOptions(screen.getByLabelText('Show'), 'out')

    expect(await screen.findByText('No payments yet.')).toBeInTheDocument()
    expect(api.count('GET', '/api/payments?limit=200&direction=out')).toBeGreaterThan(0)
  })

  test('a payment is reversed with a reason', async () => {
    const { api, user } = await openHistory({
      'GET /api/payments?limit=200': ok({ payments: [payment()] }),
      'POST /api/payments/p1/reverse': () => ({ status: 201, body: { replayed: false, payment: payment({ id: 'p9' }) } }),
    })
    await user.click(await screen.findByRole('button', { name: /Reverse payment of Rs\. 10,000\.00/ }))
    await user.click(screen.getByRole('button', { name: 'Reverse the payment' }))
    expect(await screen.findByText('Enter a reason.')).toBeInTheDocument()
    expect(api.count('POST', '/api/payments/p1/reverse')).toBe(0)

    await user.type(screen.getByLabelText('Reason for the reversal'), 'Wrong invoice')
    await user.click(screen.getByRole('button', { name: 'Reverse the payment' }))
    expect(await screen.findByText('The payment was reversed.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.url === '/api/payments/p1/reverse').body).toEqual({ reason: 'Wrong invoice' })
  })
})

describe('payments on an invoice', () => {
  async function openInvoice(routes, detail = invoiceDetail()) {
    const result = await open('Invoices', {
      'GET /api/invoices?limit=100': ok({ invoices: [invoiceSummary] }),
      'GET /api/invoices/v1': ok(detail),
      'GET /api/payments?invoiceId=v1&limit=100': ok({ payments: [payment()] }),
      ...routes,
    })
    await result.user.click(await screen.findByRole('button', { name: 'Open INV/2026-27/0001' }))
    await screen.findByRole('heading', { name: /INV\/2026-27\/0001/ })
    return result
  }

  test('a payment is recorded in paise against the invoice', async () => {
    const { api, user } = await openInvoice({ 'POST /api/payments': () => ({ status: 201, body: { replayed: false, payment: payment({ id: 'p2' }) } }) })
    await user.click(screen.getByRole('button', { name: 'Record a payment' }))
    await user.type(screen.getByLabelText('Amount (Rs.)'), '5000.50')
    await user.selectOptions(screen.getByLabelText('Paid by'), 'bank_transfer')
    await user.type(screen.getByLabelText('Reference (optional)'), 'NEFT-7')
    await user.click(screen.getByRole('button', { name: 'Save payment' }))

    expect(await screen.findByText('The payment was saved.')).toBeInTheDocument()
    const body = api.calls.find((call) => call.method === 'POST' && call.url === '/api/payments').body
    expect(body).toMatchObject({ kind: 'invoice_payment', invoiceId: 'v1', amountPaise: 500050, method: 'bank_transfer', reference: 'NEFT-7' })
    expect(body.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/)
  })

  test('more than the balance due is refused before anything is sent', async () => {
    const { api, user } = await openInvoice({})
    await user.click(screen.getByRole('button', { name: 'Record a payment' }))
    await user.type(screen.getByLabelText('Amount (Rs.)'), '30602.81')
    await user.click(screen.getByRole('button', { name: 'Save payment' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('cannot be more than Rs. 30,602.80 (the balance due)')
    expect(api.count('POST', '/api/payments')).toBe(0)
  })

  test('the shop computer refusing a payment shows the reason', async () => {
    const { user } = await openInvoice({ 'POST /api/payments': fail(400, 'The payment (Rs. 100.00) is more than the balance due (Rs. 50.00).', 'MORE_THAN_BALANCE') })
    await user.click(screen.getByRole('button', { name: 'Record a payment' }))
    await user.type(screen.getByLabelText('Amount (Rs.)'), '100')
    await user.click(screen.getByRole('button', { name: 'Save payment' }))
    expect(await screen.findByText('The payment (Rs. 100.00) is more than the balance due (Rs. 50.00).')).toBeInTheDocument()
  })

  test('a refund is limited to what was received', async () => {
    const { api, user } = await openInvoice({ 'POST /api/payments': () => ({ status: 201, body: { replayed: false, payment: payment({ id: 'p3', direction: 'out', purpose: 'refund' }) } }) })
    await user.click(screen.getByRole('button', { name: 'Give a refund' }))
    await user.type(screen.getByLabelText('Amount (Rs.)'), '10000.01')
    await user.click(screen.getByRole('button', { name: 'Save refund' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('cannot be more than Rs. 10,000.00 (received so far)')

    await user.clear(screen.getByLabelText('Amount (Rs.)'))
    await user.type(screen.getByLabelText('Amount (Rs.)'), '2500')
    await user.click(screen.getByRole('button', { name: 'Save refund' }))
    expect(await screen.findByText('The refund was saved.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.method === 'POST' && call.url === '/api/payments').body).toMatchObject({ kind: 'refund', invoiceId: 'v1', amountPaise: 250000 })
  })

  test('a fully paid invoice has no "Record a payment", and an unpaid one has no refund', async () => {
    await openInvoice({}, invoiceDetail({ balancePaise: 0, receivedPaise: 4060280 }))
    expect(screen.queryByRole('button', { name: 'Record a payment' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Give a refund' })).toBeInTheDocument()
  })

  test('an invoice with nothing received has no refund button', async () => {
    await openInvoice({}, invoiceDetail({ receivedPaise: 0, balancePaise: 4060280 }))
    expect(screen.queryByRole('button', { name: 'Give a refund' })).not.toBeInTheDocument()
  })
})

describe('suppliers', () => {
  const profile = {
    supplier,
    purchases: [{ id: 'b1', type: 'purchase', date: '2026-11-20', referenceNo: 'BH-101', totalPaise: 10000000, status: 'active', notes: null }],
    payments: [{ id: 'sp1', direction: 'out', method: 'bank_transfer', amountPaise: 4000000, paidOn: '2026-11-25', reference: 'NEFT-1', notes: null, purchaseId: 'b1', isReversal: false }],
  }

  async function openSuppliers(routes) {
    const result = await open('Payments', { 'GET /api/payments/outstanding': ok({ totalPaise: 0, customers: [] }), 'GET /api/suppliers': ok({ suppliers: [supplier] }), ...routes })
    await result.user.click(await screen.findByRole('button', { name: 'Suppliers' }))
    return result
  }

  test('lists suppliers with what is owed, and adds a new one', async () => {
    const { api, user } = await openSuppliers({ 'POST /api/suppliers': () => ({ status: 201, body: { replayed: false, supplier } }) })
    const row = (await screen.findByText('Bullion House', { selector: 'td' })).closest('tr')
    expect(within(row).getByText('Rs. 50,000.00')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Supplier name'), 'Silver Mart')
    await user.click(screen.getByRole('button', { name: 'Save supplier' }))
    await vi.waitFor(() => expect(api.count('POST', '/api/suppliers')).toBe(1))
    expect(api.calls.find((call) => call.method === 'POST' && call.url === '/api/suppliers').body).toMatchObject({ name: 'Silver Mart' })
  })

  test('a supplier shows bills and payments; a bill is recorded in paise and a payment made', async () => {
    const { api, user } = await openSuppliers({
      'GET /api/suppliers/s1': ok(profile),
      'POST /api/suppliers/s1/purchases': () => ({ status: 201, body: { replayed: false, ...profile } }),
      'POST /api/payments': () => ({ status: 201, body: { replayed: false, payment: payment({ id: 'p7', supplierId: 's1', direction: 'out' }) } }),
    })
    await user.click(await screen.findByRole('button', { name: 'Open Bullion House' }))
    expect(await screen.findByText('We owe them')).toBeInTheDocument()
    expect(screen.getByText('BH-101')).toBeInTheDocument()
    expect(screen.getByText('NEFT-1')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Bill total (Rs.)'), '2500')
    await user.type(screen.getByLabelText('Bill number (optional)'), 'BH-102')
    await user.click(screen.getByRole('button', { name: 'Save bill' }))
    expect(await screen.findByText('The bill was recorded.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.url === '/api/suppliers/s1/purchases').body).toMatchObject({ type: 'purchase', totalPaise: 250000, referenceNo: 'BH-102' })

    await user.type(screen.getByLabelText('Amount (Rs.)'), '1000')
    await user.click(screen.getByRole('button', { name: 'Save payment' }))
    expect(await screen.findByText('The payment was saved.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.method === 'POST' && call.url === '/api/payments').body).toMatchObject({ kind: 'supplier_payment', supplierId: 's1', amountPaise: 100000 })
  })

  test('a bill is cancelled with a reason, and the supplier can be switched off', async () => {
    const { api, user } = await openSuppliers({
      'GET /api/suppliers/s1': ok(profile),
      'POST /api/suppliers/purchases/b1/cancel': ok(profile),
      'PATCH /api/suppliers/s1': ok({ supplier: { ...supplier, isActive: false, version: 2 } }),
    })
    await user.click(await screen.findByRole('button', { name: 'Open Bullion House' }))
    await user.click(await screen.findByRole('button', { name: 'Cancel bill BH-101' }))
    await user.click(screen.getByRole('button', { name: 'Cancel the bill' }))
    expect(await screen.findByText('Enter a reason.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Reason'), 'Wrong bill')
    await user.click(screen.getByRole('button', { name: 'Cancel the bill' }))
    expect(await screen.findByText('The bill was cancelled.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.url === '/api/suppliers/purchases/b1/cancel').body).toEqual({ reason: 'Wrong bill' })

    await user.click(screen.getByRole('button', { name: 'Switch off' }))
    expect(await screen.findByText('The supplier was switched off.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.method === 'PATCH').body).toEqual({ expectedVersion: 1, isActive: false })
  })

  test('a supplier owed money by us is shown the other way round', async () => {
    const { user } = await openSuppliers({ 'GET /api/suppliers': ok({ suppliers: [{ ...supplier, owedPaise: -1000000 }] }), 'GET /api/suppliers/s1': ok({ ...profile, supplier: { ...supplier, owedPaise: -1000000 } }) })
    expect(await screen.findByText('They owe us Rs. 10,000.00')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Open Bullion House' }))
    expect(await screen.findByText('They owe us')).toBeInTheDocument()
  })
})
