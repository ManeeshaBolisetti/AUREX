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

const healthyBackups = {
  externalConfigured: true,
  alerts: [],
  history: [
    { id: 'b1', type: 'automatic', fileName: 'shopmanager-20261127-020000.sqlite', createdAt: '2026-11-27T02:00:00.000Z', status: 'completed', sizeBytes: 3145728, verification: 'ok', verifiedAt: null, externalCopy: 'copied', problem: null },
  ],
}
const externalProblem = {
  ...healthyBackups,
  alerts: [{ level: 'error', code: 'EXTERNAL_COPY_MISSING', message: 'The external drive or folder was not found: E:\\' }],
  history: [{ ...healthyBackups.history[0], externalCopy: 'drive_missing' }],
}

async function open(routes, page) {
  storage.setToken('token')
  const api = installFakeApi({ 'GET /api/auth/me': me(), 'GET /health': healthy, 'GET /api/dashboard': fail(500, 'x'), ...routes })
  const user = userEvent.setup()
  render(<App />)
  if (page) await user.click(await screen.findByRole('button', { name: page }))
  return { api, user }
}

describe('backup problems are shown on every page', () => {
  test('an external-copy failure raises a banner that opens the Backups page', async () => {
    const { user } = await open({ 'GET /api/backups': ok(externalProblem) })
    const banner = await screen.findByRole('alert')
    expect(within(banner).getByText('Backup problem')).toBeInTheDocument()
    expect(within(banner).getByText(/external drive or folder was not found/)).toBeInTheDocument()

    await user.click(within(banner).getByRole('button', { name: 'Open Backups' }))
    expect(await screen.findByRole('heading', { name: 'Backups' })).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Backup history' })).toHaveTextContent('Drive not found')
  })

  test('there is no banner when backups are healthy, and a warning alone does not raise one', async () => {
    const warning = { ...healthyBackups, alerts: [{ level: 'warning', code: 'EXTERNAL_NOT_SET', message: 'No external drive folder is set' }] }
    await open({ 'GET /api/backups': ok(warning) })
    await screen.findByRole('button', { name: 'Backups' })
    expect(screen.queryByText('Backup problem')).not.toBeInTheDocument()
  })
})

describe('the Backups page', () => {
  test('lists the history and backs up on request', async () => {
    let made = false
    const { api, user } = await open({
      'GET /api/backups': () => ok(made ? { ...healthyBackups, history: [{ ...healthyBackups.history[0], id: 'b2', type: 'manual' }, ...healthyBackups.history] } : healthyBackups),
      'POST /api/backups': () => { made = true; return { status: 201, body: { id: 'b2', fileName: 'shopmanager-20261127-100000.sqlite', status: 'completed' } } },
    }, 'Backups')

    const table = await screen.findByRole('table', { name: 'Backup history' })
    expect(within(table).getByText('Daily (automatic)')).toBeInTheDocument()
    expect(within(table).getByText('3.0 MB')).toBeInTheDocument()
    expect(within(table).getByText('Checked, healthy')).toBeInTheDocument()
    expect(screen.getByText(/Backups are healthy/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Back up now' }))
    expect(await screen.findByText('Backup saved: shopmanager-20261127-100000.sqlite.')).toBeInTheDocument()
    expect(api.count('POST', '/api/backups')).toBe(1)
    expect(within(await screen.findByRole('table', { name: 'Backup history' })).getByText('Manual')).toBeInTheDocument()
  })

  test('checking a backup again reports damage in plain words', async () => {
    const { user } = await open({
      'GET /api/backups': ok(healthyBackups),
      'POST /api/backups/b1/verify': ok({ id: 'b1', fileName: 'shopmanager-20261127-020000.sqlite', ok: false, local: 'ok', external: 'failed', problems: ['x'] }),
    }, 'Backups')

    await user.click(await screen.findByRole('button', { name: 'Check shopmanager-20261127-020000.sqlite again' }))
    expect(await screen.findByText(/on this PC healthy; on the external drive damaged/)).toBeInTheDocument()
  })

  test('shows the backend\'s message when a backup fails', async () => {
    const { user } = await open({
      'GET /api/backups': ok({ ...healthyBackups, history: [] }),
      'POST /api/backups': fail(500, 'The database file was not found.'),
    }, 'Backups')

    await user.click(await screen.findByRole('button', { name: 'Back up now' }))
    expect(await screen.findByText('The database file was not found.')).toBeInTheDocument()
    expect(screen.getByText('No backups yet.')).toBeInTheDocument()
  })
})

const entry = (overrides) => ({
  id: 'a1', at: '2026-11-27T05:00:00.000Z', userId: 'u1', userName: 'Priya Sharma', action: 'rate_added', module: 'rates', recordId: 'rec-1',
  previous: null, next: { ratePerGramPaise: 725050 }, device: null, ...overrides,
})
const choices = { modules: ['rates', 'stock'], actions: ['rate_added', 'stock_adjusted'], users: [{ id: 'u1', name: 'Priya Sharma' }] }

describe('the Audit history page', () => {
  test('shows entries, their before and after, and is read-only', async () => {
    const { user } = await open({
      'GET /api/backups': ok(healthyBackups),
      'GET /api/audit/choices': ok(choices),
      'GET /api/audit?limit=50&offset=0': ok({ total: 1, limit: 50, offset: 0, entries: [entry()] }),
    }, 'Audit history')

    const table = await screen.findByRole('table', { name: 'Audit entries' })
    expect(within(table).getByText('rate_added')).toBeInTheDocument()
    expect(within(table).getByText('Priya Sharma')).toBeInTheDocument()
    expect(screen.getByText('1 to 1 of 1')).toBeInTheDocument()

    await user.click(within(table).getByRole('button', { name: 'Show details of rate_added' }))
    expect(screen.getByText(/"ratePerGramPaise": 725050/)).toBeInTheDocument()
    expect(screen.getByText('Record: rec-1')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /delete|edit/i })).not.toBeInTheDocument()
  })

  test('filters are sent to the backend, and the list can be paged', async () => {
    const page1 = Array.from({ length: 50 }, (_, index) => entry({ id: `a${index}`, action: `act_${index}` }))
    const { api, user } = await open({
      'GET /api/backups': ok(healthyBackups),
      'GET /api/audit/choices': ok(choices),
      'GET /api/audit?limit=50&offset=0': ok({ total: 51, limit: 50, offset: 0, entries: page1 }),
      'GET /api/audit?limit=50&offset=50': ok({ total: 51, limit: 50, offset: 50, entries: [entry({ id: 'last', action: 'the_last_one' })] }),
      'GET /api/audit?limit=50&offset=0&module=stock&search=adjust': ok({ total: 0, limit: 50, offset: 0, entries: [] }),
    }, 'Audit history')

    await screen.findByText('1 to 50 of 51')
    expect(screen.getByRole('button', { name: 'Newer' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Older' }))
    expect(await screen.findByText('51 to 51 of 51')).toBeInTheDocument()
    expect(screen.getByText('the_last_one')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Older' })).toBeDisabled()

    await user.selectOptions(screen.getByLabelText('Area'), 'stock')
    await user.type(screen.getByLabelText('Search'), 'adjust')
    await user.click(screen.getByRole('button', { name: 'Show' }))
    expect(await screen.findByText('Nothing found')).toBeInTheDocument()
    expect(api.count('GET', '/api/audit?limit=50&offset=0&module=stock&search=adjust')).toBe(1)
  })

  test('a phone-only or unapproved login is asked to pair the computer', async () => {
    storage.setToken('token')
    installFakeApi({ 'GET /api/auth/me': me({ computerApproved: false, computerName: null }), 'GET /health': healthy })
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Audit history' }))
    expect(screen.queryByRole('table', { name: 'Audit entries' })).not.toBeInTheDocument()
    expect(screen.queryByText('Backup problem')).not.toBeInTheDocument()
  })
})
