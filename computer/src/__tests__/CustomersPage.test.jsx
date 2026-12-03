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

const asha = { id: 'c1', name: 'Asha Verma', mobile: '9876543210', address: '12 Gandhi Road', notes: null, registeredOn: '2026-11-27', isActive: true, version: 1, createdAt: '2026-11-27T05:00:00.000Z', outstandingPaise: 2310000 }
const profile = {
  customer: asha,
  totals: { invoiceCount: 1, invoicedPaise: 3310000, outstandingPaise: 2310000, advancesReceivedPaise: 500000, orderCount: 1 },
  invoices: [{ id: 'i1', number: 'INV/2026-27/0001', date: '2026-11-26', status: 'issued', totalPaise: 3310000, receivedPaise: 1000000, balancePaise: 2310000 }],
  orders: [{ id: 'o1', number: 'ORD-000001', status: 'in_progress', date: '2026-11-20', expectedDeliveryDate: '2026-12-05' }],
  payments: [{ id: 'p1', direction: 'in', purpose: 'advance', method: 'upi', amountPaise: 500000, paidOn: '2026-11-20' }],
  oldGold: [{ id: 'g1', kind: 'exchange', date: '2026-11-26', metal: 'Gold 22K', netWeightMg: 10000, finalValuePaise: 6900000, status: 'received' }],
}

async function openCustomers(routes) {
  storage.setToken('token')
  const api = installFakeApi({
    'GET /api/auth/me': me(),
    'GET /health': healthy,
    'GET /api/customers?limit=100': ok({ customers: [asha] }),
    ...routes,
  })
  const user = userEvent.setup()
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Customers' }))
  return { api, user }
}

describe('customers page', () => {
  test('lists customers with what each still has to pay', async () => {
    await openCustomers({})
    const row = (await screen.findByText('Asha Verma', { selector: 'td' })).closest('tr')
    expect(within(row).getByText('9876543210')).toBeInTheDocument()
    expect(within(row).getByText('27 Nov 2026')).toBeInTheDocument()
    expect(within(row).getByText('Rs. 23,100.00')).toBeInTheDocument()
  })

  test('switched-off customers are hidden until the tick box is used, and can be opened again', async () => {
    const off = { ...asha, id: 'c3', name: 'Old Customer', isActive: false }
    const { api, user } = await openCustomers({ 'GET /api/customers?limit=100&includeInactive=true': ok({ customers: [asha, off] }) })
    await screen.findByText('Asha Verma', { selector: 'td' })
    expect(screen.queryByText('Old Customer')).not.toBeInTheDocument()

    await user.click(screen.getByLabelText('Show switched-off customers'))
    const row = (await screen.findByText('Old Customer', { selector: 'td' })).closest('tr')
    expect(within(row).getByText('Switched off')).toBeInTheDocument()
    expect(api.count('GET', '/api/customers?limit=100&includeInactive=true')).toBeGreaterThan(0)
  })

  test('searching sends the text and says when nobody matches', async () => {
    const { api, user } = await openCustomers({ 'GET /api/customers?limit=100&search=zzz': ok({ customers: [] }) })
    await screen.findByText('Asha Verma', { selector: 'td' })
    await user.type(screen.getByLabelText('Search by name or mobile number'), 'zzz')

    expect(await screen.findByText('No customer matches.')).toBeInTheDocument()
    expect(api.count('GET', '/api/customers?limit=100&search=zzz')).toBeGreaterThan(0)
  })

  test('adding a customer sends the details with a request code', async () => {
    const { api, user } = await openCustomers({ 'POST /api/customers': () => ({ status: 201, body: { replayed: false, customer: asha } }) })
    await user.type(await screen.findByLabelText('Name'), 'Asha Verma')
    await user.type(screen.getByLabelText('Mobile number'), '98765 43210')
    await user.click(screen.getByRole('button', { name: 'Save customer' }))

    expect(await screen.findByText('Saved Asha Verma.')).toBeInTheDocument()
    const body = api.calls.find((call) => call.method === 'POST').body
    expect(body).toMatchObject({ name: 'Asha Verma', mobile: '98765 43210' })
    expect(body.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/)
    expect(body).not.toHaveProperty('allowDuplicateMobile')
    expect(screen.getByLabelText('Name')).toHaveValue('')
  })

  test('a mobile number already in use warns, and "Save anyway" confirms it', async () => {
    let attempts = 0
    const { api, user } = await openCustomers({
      'POST /api/customers': ({ body }) => {
        attempts += 1
        return body.allowDuplicateMobile
          ? { status: 201, body: { replayed: false, customer: { ...asha, id: 'c2', name: 'Asha sister' } } }
          : { status: 409, body: { error: 'Another customer (Asha Verma) already uses this mobile number.', code: 'DUPLICATE_MOBILE', duplicates: [{ id: 'c1', name: 'Asha Verma' }] } }
      },
    })
    await user.type(await screen.findByLabelText('Name'), 'Asha sister')
    await user.type(screen.getByLabelText('Mobile number'), '9876543210')
    await user.click(screen.getByRole('button', { name: 'Save customer' }))

    expect(await screen.findByText(/Another customer \(Asha Verma\) already uses this mobile number/)).toBeInTheDocument()
    expect(screen.queryByText('Saved Asha sister.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save anyway' }))

    expect(await screen.findByText('Saved Asha sister.')).toBeInTheDocument()
    expect(attempts).toBe(2)
    const [first, second] = api.calls.filter((call) => call.method === 'POST')
    expect(second.body.allowDuplicateMobile).toBe(true)
    expect(second.body.idempotencyKey).toBe(first.body.idempotencyKey)
  })

  test('a refused customer shows the reason', async () => {
    const { user } = await openCustomers({ 'POST /api/customers': fail(400, 'The mobile number must have 7 to 15 digits (a + at the start is allowed).') })
    await user.type(await screen.findByLabelText('Name'), 'Ravi')
    await user.type(screen.getByLabelText('Mobile number'), '123')
    await user.click(screen.getByRole('button', { name: 'Save customer' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('7 to 15 digits')
  })
})

describe('customer profile', () => {
  test('shows the account, invoices, orders, payments and old gold', async () => {
    const { user } = await openCustomers({ 'GET /api/customers/c1': ok(profile) })
    await user.click(await screen.findByRole('button', { name: 'Open Asha Verma' }))

    expect(await screen.findByRole('heading', { name: 'Asha Verma' })).toBeInTheDocument()
    const account = screen.getByRole('heading', { name: 'Account' }).closest('section')
    expect(within(account).getByText('Rs. 23,100.00')).toBeInTheDocument()
    expect(within(account).getByText('Rs. 33,100.00 (1 invoice)')).toBeInTheDocument()
    const invoices = screen.getByRole('heading', { name: 'Invoices' }).closest('section')
    expect(within(invoices).getByText('INV/2026-27/0001')).toBeInTheDocument()
    expect(within(invoices).getByText('Rs. 10,000.00')).toBeInTheDocument()
    expect(within(screen.getByRole('heading', { name: 'Orders' }).closest('section')).getByText('in progress')).toBeInTheDocument()
    expect(within(screen.getByRole('heading', { name: 'Payments' }).closest('section')).getByText('Advance')).toBeInTheDocument()
    expect(within(screen.getByRole('heading', { name: 'Old gold' }).closest('section')).getByText('Gold 22K')).toBeInTheDocument()
  })

  test('editing sends the version; an empty profile explains itself', async () => {
    const empty = { ...profile, totals: { invoiceCount: 0, invoicedPaise: 0, outstandingPaise: 0, advancesReceivedPaise: 0, orderCount: 0 }, invoices: [], orders: [], payments: [], oldGold: [] }
    const { api, user } = await openCustomers({
      'GET /api/customers/c1': ok(empty),
      'PATCH /api/customers/c1': () => ({ status: 200, body: { customer: { ...asha, name: 'Asha V.', version: 2 } } }),
    })
    await user.click(await screen.findByRole('button', { name: 'Open Asha Verma' }))
    expect(await screen.findByText('No invoices yet.')).toBeInTheDocument()
    expect(screen.getByText('No old gold exchanges yet.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Edit details' }))
    const name = screen.getByLabelText('Name')
    expect(name).toHaveValue('Asha Verma')
    await user.clear(name)
    await user.type(name, 'Asha V.')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.method === 'PATCH').body).toMatchObject({ expectedVersion: 1, name: 'Asha V.', mobile: '9876543210' })
  })

  test('a customer can be switched off', async () => {
    const { api, user } = await openCustomers({
      'GET /api/customers/c1': ok(profile),
      'PATCH /api/customers/c1': () => ({ status: 200, body: { customer: { ...asha, isActive: false, version: 2 } } }),
    })
    await user.click(await screen.findByRole('button', { name: 'Open Asha Verma' }))
    await user.click(await screen.findByRole('button', { name: 'Switch off' }))

    expect(await screen.findByText('The customer was switched off.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.method === 'PATCH').body).toEqual({ expectedVersion: 1, isActive: false })
  })

  test('an out-of-date customer is refused with the reason shown', async () => {
    const { user } = await openCustomers({
      'GET /api/customers/c1': ok(profile),
      'PATCH /api/customers/c1': fail(409, 'Someone else changed this customer. Check it and try again.', 'CUSTOMER_CHANGED'),
    })
    await user.click(await screen.findByRole('button', { name: 'Open Asha Verma' }))
    await user.click(await screen.findByRole('button', { name: 'Switch off' }))

    expect(await screen.findByText('Someone else changed this customer. Check it and try again.')).toBeInTheDocument()
  })
})
