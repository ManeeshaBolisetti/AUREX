import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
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

const ring = {
  id: 'i1', code: 'GLD-000001', barcode: 'GLD-000001', name: 'Plain ring', categoryId: 'c1', category: 'Ring', metalCode: 'GOLD', metalName: 'Gold', purity: '22K',
  grossWeightMg: 5200, stoneWeightMg: 200, otherDeductionMg: 0, netWeightMg: 5000, purchaseCostPaise: 3000000, purchaseDate: null, supplierId: null,
  status: 'available', notes: null, hasPhoto: false, version: 1, createdAt: '2026-11-27T05:00:00.000Z', createdBy: 'Priya Sharma',
}
const addMovement = { id: 'm1', type: 'add', weightChangeMg: 5000, costChangePaise: 3000000, reason: 'New item added', createdAt: '2026-11-27T05:00:00.000Z', createdBy: 'Priya Sharma', itemId: 'i1', reversedByMovementId: null, reversesMovementId: null, referenceType: 'item' }
const categories = [{ id: 'c1', name: 'Ring' }, { id: 'c2', name: 'Chain' }]
const purities = [{ metalCode: 'GOLD', metalName: 'Gold', purity: '22K' }, { metalCode: 'SILVER', metalName: 'Silver', purity: '925' }]
const summary = { items: [{ metalCode: 'GOLD', metalName: 'Gold', purity: '22K', pieces: 1, netWeightMg: 5000, costPaise: 3000000 }], pools: [{ metalCode: 'GOLD', metalName: 'Gold', purity: '22K', weightMg: 2000, costPaise: 900000 }] }

async function openStock(routes) {
  storage.setToken('token')
  const api = installFakeApi({
    'GET /api/auth/me': me(),
    'GET /health': healthy,
    'GET /api/stock/summary': ok(summary),
    'GET /api/categories': ok({ categories }),
    'GET /api/rates/purities': ok({ purities }),
    'GET /api/items?limit=200&status=available': ok({ items: [ring] }),
    ...routes,
  })
  const user = userEvent.setup()
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Stock' }))
  return { api, user }
}

describe('stock page', () => {
  test('shows what is in stock and lists the items', async () => {
    await openStock({})
    const totals = (await screen.findByRole('heading', { name: 'In stock now' })).closest('section')
    const row = (await within(totals).findByText('Gold 22K')).closest('tr')
    expect(within(row).getByText('5.000')).toBeInTheDocument()
    expect(within(row).getByText('2.000')).toBeInTheDocument()
    expect(within(row).getByText('Rs. 39,000.00')).toBeInTheDocument()

    expect(await screen.findByText('GLD-000001')).toBeInTheDocument()
    expect(screen.getByText('Plain ring')).toBeInTheDocument()
  })

  test('searching sends the text to the shop computer', async () => {
    const { api, user } = await openStock({ 'GET /api/items?limit=200&search=chain&status=available': ok({ items: [] }) })
    await screen.findByText('GLD-000001')
    await user.type(screen.getByLabelText('Search by name or code'), 'chain')

    expect(await screen.findByText('No items match.')).toBeInTheDocument()
    expect(api.count('GET', '/api/items?limit=200&search=chain&status=available')).toBeGreaterThan(0)
  })

  test('adding an item sends milligrams and paise with a request code', async () => {
    const { api, user } = await openStock({
      'POST /api/items': () => ({ status: 201, body: { replayed: false, item: ring } }),
    })
    await user.click(await screen.findByRole('button', { name: 'Add item' }))
    await user.type(await screen.findByLabelText('Item name'), 'Plain ring')
    await user.type(screen.getByLabelText('Gross weight (g)'), '5.2')
    await user.type(screen.getByLabelText('Stone weight (g)'), '0.2')
    await user.type(screen.getByLabelText('Purchase cost (Rs.)'), '30000')
    await user.click(screen.getByRole('button', { name: 'Save item' }))

    expect(await screen.findByText(/Saved Plain ring with code GLD-000001/)).toBeInTheDocument()
    const body = api.calls.find((call) => call.method === 'POST' && call.url === '/api/items').body
    expect(body).toMatchObject({ name: 'Plain ring', categoryId: 'c1', metalCode: 'GOLD', purity: '22K', grossWeightMg: 5200, stoneWeightMg: 200, otherDeductionMg: 0, purchaseCostPaise: 3000000 })
    expect(body.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/)
    expect(screen.getByLabelText('Item name')).toHaveValue('')
  })

  test('a bad weight or a net weight of zero is not sent', async () => {
    const { api, user } = await openStock({})
    await user.click(await screen.findByRole('button', { name: 'Add item' }))
    await user.type(await screen.findByLabelText('Item name'), 'Ring')
    await user.type(screen.getByLabelText('Gross weight (g)'), '5.2345')
    await user.click(screen.getByRole('button', { name: 'Save item' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('at most 3 decimals')

    await user.clear(screen.getByLabelText('Gross weight (g)'))
    await user.type(screen.getByLabelText('Gross weight (g)'), '1')
    await user.type(screen.getByLabelText('Stone weight (g)'), '1')
    await user.click(screen.getByRole('button', { name: 'Save item' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('net metal weight must be more than zero')
    expect(api.count('POST', '/api/items')).toBe(0)
  })

  test('an item shows its details and history; removing it needs a reason and sends the version', async () => {
    let removed = false
    const { api, user } = await openStock({
      'GET /api/items/i1': () => ok({ item: removed ? { ...ring, status: 'removed', version: 2 } : ring, movements: removed ? [{ ...addMovement, id: 'm2', type: 'remove', weightChangeMg: -5000, costChangePaise: -3000000, reason: 'Damaged' }, addMovement] : [addMovement] }),
      'POST /api/items/i1/remove': () => { removed = true; return { status: 201, body: { replayed: false } } },
    })
    await user.click(await screen.findByRole('button', { name: 'Open GLD-000001' }))
    expect(await screen.findByRole('heading', { name: /GLD-000001 - Plain ring/ })).toBeInTheDocument()
    expect(screen.getByText('5.000 g')).toBeInTheDocument()
    expect(screen.getByText('New item added')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Remove from stock' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a reason.')
    expect(api.count('POST', '/api/items/i1/remove')).toBe(0)

    await user.type(screen.getByLabelText('Reason'), 'Damaged')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    const body = api.calls.find((call) => call.url === '/api/items/i1/remove').body
    expect(body).toMatchObject({ expectedVersion: 1, reason: 'Damaged' })
    expect(await screen.findByText('removed')).toBeInTheDocument()
  })

  test('correcting weights sends all values in milligrams and paise', async () => {
    const { api, user } = await openStock({
      'GET /api/items/i1': ok({ item: ring, movements: [addMovement] }),
      'POST /api/items/i1/adjust': () => ({ status: 201, body: { replayed: false } }),
    })
    await user.click(await screen.findByRole('button', { name: 'Open GLD-000001' }))
    await user.click(await screen.findByRole('button', { name: 'Correct weights or cost' }))
    expect(screen.getByLabelText('Gross weight (g)')).toHaveValue('5.200')
    await user.clear(screen.getByLabelText('Gross weight (g)'))
    await user.type(screen.getByLabelText('Gross weight (g)'), '5.7')
    await user.type(screen.getByLabelText('Reason'), 'Re-weighed')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await screen.findByText('Saved.')
    expect(api.calls.find((call) => call.url === '/api/items/i1/adjust').body).toMatchObject({ expectedVersion: 1, grossWeightMg: 5700, stoneWeightMg: 200, otherDeductionMg: 0, purchaseCostPaise: 3000000, reason: 'Re-weighed' })
  })

  test('a stock change can be reversed from the history, and an out-of-date item is explained', async () => {
    const { api, user } = await openStock({
      'GET /api/items/i1': ok({ item: ring, movements: [addMovement] }),
      'POST /api/stock/movements/m1/reverse': fail(409, 'Someone else changed this item. Check it and try again.', 'ITEM_CHANGED'),
    })
    await user.click(await screen.findByRole('button', { name: 'Open GLD-000001' }))
    await user.click(await screen.findByRole('button', { name: /^Reverse added/ }))
    await user.type(screen.getByLabelText('Reason'), 'Entered twice')
    await user.click(screen.getByRole('button', { name: 'Reverse' }))

    expect(await screen.findByText('Someone else changed this item. Check it and try again.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.url === '/api/stock/movements/m1/reverse').body).toMatchObject({ expectedVersion: 1, reason: 'Entered twice' })
  })

  test('a reversed change shows a tag and has no Reverse button', async () => {
    await openStock({
      'GET /api/items/i1': ok({ item: ring, movements: [{ ...addMovement, reversedByMovementId: 'm9' }] }),
    })
    await (await screen.findByRole('button', { name: 'Open GLD-000001' })).click()
    expect(await screen.findByText('Reversed')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Reverse added/ })).not.toBeInTheDocument()
  })

  test('a photo is sent as base64 with the current version', async () => {
    const { api, user } = await openStock({
      'GET /api/items/i1': ok({ item: ring, movements: [addMovement] }),
      'POST /api/items/i1/photo': () => ({ status: 201, body: { item: { ...ring, hasPhoto: true, version: 2 } } }),
    })
    await user.click(await screen.findByRole('button', { name: 'Open GLD-000001' }))
    await screen.findByText('No photo yet.')
    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'ring.png', { type: 'image/png' })
    await user.upload(screen.getByLabelText('Add photo'), file)

    await screen.findByText('Photo saved.')
    const body = api.calls.find((call) => call.url === '/api/items/i1/photo').body
    expect(body).toEqual({ expectedVersion: 1, contentType: 'image/png', dataBase64: 'iVBORw==' })
  })

  test('labels show a barcode with the item code and can be printed', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const { user } = await openStock({ 'GET /api/items?status=available&limit=500': ok({ items: [ring] }) })
    await user.click(await screen.findByRole('button', { name: 'Labels' }))
    await user.click(await screen.findByLabelText('Print label for GLD-000001'))

    const sheet = await screen.findByLabelText('Labels to print')
    expect(within(sheet).getByRole('img', { name: 'Barcode GLD-000001' })).toBeInTheDocument()
    expect(within(sheet).getByText('Gold 22K | 5.000 g')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Print 1 label' }))
    expect(print).toHaveBeenCalled()
  })
})

describe('metal pools', () => {
  const pool = { id: 'p1', name: 'Gold 22K bulk', poolType: 'bulk', metalCode: 'GOLD', metalName: 'Gold', purity: '22K', weightMg: 10000, version: 3, costPaise: 7000000, averageCostPerGramPaise: 700000, notes: null }
  const movement = { id: 'pm1', type: 'add', weightChangeMg: 10000, costChangePaise: 7000000, reason: 'Bought', createdAt: '2026-11-27T05:00:00.000Z', createdBy: 'Priya Sharma', poolId: 'p1', reversedByMovementId: null, referenceType: null }

  async function openPools(routes) {
    const result = await openStock({ 'GET /api/stock/pools': ok({ pools: [pool] }), 'GET /api/stock/pools/p1': ok({ pool, movements: [movement] }), ...routes })
    await result.user.click(await screen.findByRole('button', { name: 'Metal pools' }))
    return result
  }

  test('lists pools with their average cost and adds metal with its cost', async () => {
    const { api, user } = await openPools({ 'POST /api/stock/pools/p1/movements': () => ({ status: 201, body: { replayed: false } }) })
    const row = (await screen.findByText('Gold 22K bulk', { selector: 'td' })).closest('tr')
    expect(within(row).getByText('10.000')).toBeInTheDocument()
    expect(within(row).getAllByText('Rs. 7,000.00')).toHaveLength(1)
    expect(within(row).getByText('Rs. 70,000.00')).toBeInTheDocument()

    await user.click(within(row).getByRole('button', { name: 'Open Gold 22K bulk' }))
    await user.type(await screen.findByLabelText('Weight (g)'), '2.5')
    await user.type(screen.getByLabelText('Cost of this metal (Rs.)'), '17500')
    await user.type(screen.getByLabelText('Reason'), 'Bought')
    await user.click(screen.getByRole('button', { name: 'Save change' }))

    await screen.findByText('Saved.')
    expect(api.calls.find((call) => call.url === '/api/stock/pools/p1/movements').body).toMatchObject({ type: 'add', weightMg: 2500, costPaise: 1750000, expectedVersion: 3, reason: 'Bought' })
  })

  test('removing metal does not send a cost, and a refusal is explained', async () => {
    const { api, user } = await openPools({ 'POST /api/stock/pools/p1/movements': fail(400, 'There is not enough stock for that change.', 'NOT_ENOUGH_STOCK') })
    await user.click(await screen.findByRole('button', { name: 'Open Gold 22K bulk' }))
    await user.selectOptions(await screen.findByLabelText('Change'), 'remove')
    expect(screen.queryByLabelText('Cost of this metal (Rs.)')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Weight (g)'), '50')
    await user.type(screen.getByLabelText('Reason'), 'Melted')
    await user.click(screen.getByRole('button', { name: 'Save change' }))

    expect(await screen.findByText('There is not enough stock for that change.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.url === '/api/stock/pools/p1/movements').body).not.toHaveProperty('costPaise')
  })

  test('a new pool is created and a pool change reversed', async () => {
    const { api, user } = await openPools({
      'POST /api/stock/pools': () => ({ status: 201, body: { pool, movements: [] } }),
      'POST /api/stock/movements/pm1/reverse': () => ({ status: 201, body: { replayed: false, reversalId: 'x' } }),
    })
    await user.type(await screen.findByLabelText('Pool name'), 'Gold 22K bulk')
    await user.click(screen.getByRole('button', { name: 'Create pool' }))
    await waitFor(() => expect(api.count('POST', '/api/stock/pools')).toBe(1))
    expect(api.calls.find((call) => call.url === '/api/stock/pools' && call.method === 'POST').body).toEqual({ name: 'Gold 22K bulk', metalCode: 'GOLD', purity: '22K', poolType: 'bulk' })

    await user.click(await screen.findByRole('button', { name: /^Reverse added/ }))
    await user.type(screen.getByLabelText('Reason for the reversal'), 'Wrong pool')
    await user.click(screen.getByRole('button', { name: 'Reverse' }))
    expect(await screen.findByText('The change was reversed.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.url === '/api/stock/movements/pm1/reverse').body).toMatchObject({ expectedVersion: 3, reason: 'Wrong pool' })
  })
})
