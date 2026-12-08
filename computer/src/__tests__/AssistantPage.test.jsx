import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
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

const ready = { running: true, modelReady: true, model: 'qwen2.5:3b', canPrepareActions: true }

async function open(routes) {
  storage.setToken('token')
  const api = installFakeApi({
    'GET /api/auth/me': me(),
    'GET /health': healthy,
    'GET /api/chat/status': ok(ready),
    'GET /api/rates/purities': ok({ purities: [{ metalCode: 'GOLD', metalName: 'Gold', purity: '22K' }] }),
    'GET /api/stock/pools': ok({ pools: [] }),
    ...routes,
  })
  const user = userEvent.setup()
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Assistant' }))
  return { api, user }
}

const ask = async (user, question) => {
  await user.type(await screen.findByLabelText('Your question'), question)
  await user.click(screen.getByRole('button', { name: 'Send' }))
}

describe('assistant page', () => {
  test('shows the answer and which records it came from, and sends the earlier messages along', async () => {
    let turn = 0
    const { api, user } = await open({
      'POST /api/chat/message': () => {
        turn += 1
        return ok(turn === 1 ? { reply: '22K gold is Rs. 7,250.50 per gram.', toolsUsed: ['get_rates'], proposal: null, draft: null } : { reply: 'Silver 925 is Rs. 90.00 per gram.', toolsUsed: ['get_rates'], proposal: null, draft: null })
      },
    })
    await ask(user, 'Gold rate?')
    expect(await screen.findByText('22K gold is Rs. 7,250.50 per gram.')).toBeInTheDocument()
    expect(screen.getByText('Based on: Rates')).toBeInTheDocument()

    await ask(user, 'And silver?')
    expect(await screen.findByText('Silver 925 is Rs. 90.00 per gram.')).toBeInTheDocument()
    const second = api.calls.filter((call) => call.url === '/api/chat/message')[1]
    expect(second.body).toEqual({ message: 'And silver?', history: [{ role: 'user', text: 'Gold rate?' }, { role: 'assistant', text: '22K gold is Rs. 7,250.50 per gram.' }] })
  })

  test('the conversation is still there after visiting another page', async () => {
    const { user } = await open({ 'POST /api/chat/message': ok({ reply: 'Hello there.', toolsUsed: [], proposal: null, draft: null }), 'GET /api/rates/latest': ok({ rates: [] }), 'GET /api/rates/history?limit=200': ok({ rates: [] }) })
    await ask(user, 'Hi')
    await screen.findByText('Hello there.')
    expect(screen.getByText('No shop records were looked at for this answer.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Rates' }))
    await screen.findByRole('heading', { name: 'Current rates' })
    await user.click(screen.getByRole('button', { name: 'Assistant' }))
    expect(await screen.findByText('Hello there.')).toBeInTheDocument()
  })

  test('a suggested rate is only sent to be saved when Confirm is pressed', async () => {
    const proposal = { id: '6d9b1e0e-52b1-4c53-9e55-0e0a9a0f1a11', kind: 'set_rate', summary: 'Set Gold 22K to Rs. 7,300.00 per gram, dated 2026-12-03' }
    const { api, user } = await open({
      'POST /api/chat/message': ok({ reply: 'Please check and confirm.', toolsUsed: ['propose_set_rate'], proposal, draft: null }),
      'POST /api/chat/confirm': ok({ replayed: false, summary: proposal.summary, rate: {} }),
    })
    await ask(user, 'Set 22K gold to 7300')
    expect(await screen.findByText(proposal.summary)).toBeInTheDocument()
    expect(api.count('POST', '/api/chat/confirm')).toBe(0)

    await user.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(api.calls.find((call) => call.url === '/api/chat/confirm').body).toEqual({ proposalId: proposal.id })
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument()
  })

  test('an expired suggestion shows the reason and can be cancelled', async () => {
    const proposal = { id: '6d9b1e0e-52b1-4c53-9e55-0e0a9a0f1a11', kind: 'set_rate', summary: 'Set Gold 22K to Rs. 7,300.00 per gram' }
    const { user } = await open({
      'POST /api/chat/message': ok({ reply: 'Confirm?', toolsUsed: ['propose_set_rate'], proposal, draft: null }),
      'POST /api/chat/confirm': fail(410, 'That suggestion has expired. Ask the assistant again.', 'PROPOSAL_EXPIRED'),
    })
    await ask(user, 'Set rate')
    await user.click(await screen.findByRole('button', { name: 'Confirm' }))
    expect(await screen.findByText('That suggestion has expired. Ask the assistant again.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText(proposal.summary)).not.toBeInTheDocument()
  })

  test('an invoice draft opens the normal invoice screen with the customer and piece filled in', async () => {
    const draft = { kind: 'invoice', notes: '', customer: { id: 'c1', name: 'Asha Verma', mobile: '9876543210' }, lines: [{ itemId: 'it1', label: 'GLD-000777  Plain ring', netWeightMg: 5000, detail: 'Gold 22K' }] }
    const { user } = await open({
      'POST /api/chat/message': ok({ reply: 'The draft is ready.', toolsUsed: ['prepare_invoice_draft'], proposal: null, draft }),
      'GET /api/old-gold?customerId=c1&available=true&limit=50': ok({ exchanges: [] }),
      'POST /api/invoices/preview': ok({ lines: [], totals: {} }),
    })
    await ask(user, 'Invoice for Asha with GLD-000777')
    await user.click(await screen.findByRole('button', { name: 'Open the invoice screen' }))
    expect(await screen.findByRole('heading', { name: 'New invoice' })).toBeInTheDocument()
    expect(screen.getByText('Asha Verma')).toBeInTheDocument()
    expect(screen.getByText(/GLD-000777/)).toBeInTheDocument()
  })

  test('an order draft opens the new order screen with the customer, notes and date filled in', async () => {
    const draft = { kind: 'order', customer: { id: 'c1', name: 'Asha Verma', mobile: '9876543210' }, notes: 'Bangles 22K', deliveryDate: '2099-12-20' }
    const { user } = await open({ 'POST /api/chat/message': ok({ reply: 'Ready.', toolsUsed: ['prepare_order_draft'], proposal: null, draft }) })
    await ask(user, 'New order for Asha')
    await user.click(await screen.findByRole('button', { name: 'Open the new order screen' }))
    expect(await screen.findByRole('heading', { name: 'New order' })).toBeInTheDocument()
    expect(screen.getByText('Asha Verma')).toBeInTheDocument()
    expect(screen.getByLabelText('Notes (optional)')).toHaveValue('Bangles 22K')
    expect(screen.getByLabelText('Expected delivery date (optional)')).toHaveValue('2099-12-20')
  })

  test('says clearly when the AI is not running, and shows errors from the backend', async () => {
    const { user } = await open({
      'GET /api/chat/status': ok({ running: false, modelReady: false, model: 'qwen2.5:3b', canPrepareActions: true }),
      'POST /api/chat/message': fail(503, 'The AI assistant is not running on the shop computer. Start Ollama and try again.', 'AI_UNAVAILABLE'),
    })
    expect(await screen.findByText(/not running on this computer/)).toBeInTheDocument()
    await ask(user, 'Hello')
    expect(await screen.findByText('The AI assistant is not running on the shop computer. Start Ollama and try again.')).toBeInTheDocument()
  })
})
