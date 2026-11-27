import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { storage } from '../api/client'
import { fail, healthy, installFakeApi, me, ok, priya } from './fakeApi'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function signIn(user, username = 'priya', password = 'correct horse') {
  await user.type(await screen.findByLabelText('Username'), username)
  await user.type(screen.getByLabelText('Password'), password)
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
}

describe('signing in', () => {
  test('a signed-out person sees the sign-in page and nothing is requested yet', async () => {
    const api = installFakeApi({})
    render(<App />)

    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Dashboard' })).not.toBeInTheDocument()
    expect(api.calls).toHaveLength(0)
  })

  test('a correct sign-in saves the session and shows the dashboard', async () => {
    const api = installFakeApi({
      'POST /api/auth/login': ok({ token: 'new-token', user: priya, computerApproved: true }),
      'GET /api/auth/me': me(),
      'GET /health': healthy,
    })
    const user = userEvent.setup()
    render(<App />)
    await signIn(user)

    expect(await screen.findByText('Welcome, Priya Sharma. Shop figures arrive in later phases.')).toBeInTheDocument()
    expect(storage.getToken()).toBe('new-token')
    expect(api.calls.find((call) => call.url === '/api/auth/login').body).toEqual({ username: 'priya', password: 'correct horse' })
    expect(api.calls.find((call) => call.url === '/api/auth/me').headers.Authorization).toBe('Bearer new-token')
    expect(await screen.findByText('Approved')).toBeInTheDocument()
    expect(screen.getByText(/"Shop PC" is approved/)).toBeInTheDocument()
  })

  test('a wrong password shows the message, clears the password and saves nothing', async () => {
    installFakeApi({ 'POST /api/auth/login': fail(401, 'Wrong username or password.') })
    const user = userEvent.setup()
    render(<App />)
    await signIn(user, 'priya', 'not right')

    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong username or password.')
    expect(screen.getByLabelText('Password')).toHaveValue('')
    expect(storage.getToken()).toBeNull()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  })

  test('a locked account shows how long to wait', async () => {
    installFakeApi({ 'POST /api/auth/login': fail(429, 'Too many wrong attempts. Try again in 5 minutes.') })
    const user = userEvent.setup()
    render(<App />)
    await signIn(user)

    expect(await screen.findByRole('alert')).toHaveTextContent('Try again in 5 minutes.')
  })

  test('an unreachable backend is explained while signing in', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    const user = userEvent.setup()
    render(<App />)
    await signIn(user)

    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the shop computer')
  })
})

describe('keeping a session', () => {
  test('a saved session is restored when the page opens', async () => {
    storage.setToken('saved-token')
    const api = installFakeApi({ 'GET /api/auth/me': me(), 'GET /health': healthy })
    render(<App />)

    expect(await screen.findByText(/Welcome, Priya Sharma/)).toBeInTheDocument()
    expect(api.calls[0].headers.Authorization).toBe('Bearer saved-token')
  })

  test('an expired saved session returns to the sign-in page with an explanation', async () => {
    storage.setToken('old-token')
    installFakeApi({ 'GET /api/auth/me': fail(401, 'Please sign in.', 'SIGN_IN_REQUIRED') })
    render(<App />)

    expect(await screen.findByText('Your session ended. Please sign in again.')).toBeInTheDocument()
    expect(storage.getToken()).toBeNull()
  })

  test('a session that ends while working returns to the sign-in page', async () => {
    storage.setToken('token')
    installFakeApi({
      'GET /api/auth/me': me(),
      'GET /health': healthy,
      'GET /api/users': fail(401, 'Please sign in.', 'SIGN_IN_REQUIRED'),
    })
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Staff' }))

    expect(await screen.findByText('Your session ended. Please sign in again.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })

  test('if the backend cannot be reached, the person can try again', async () => {
    storage.setToken('token')
    let up = false
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (!up) throw new TypeError('Failed to fetch')
      return { ok: true, status: 200, json: async () => (url === '/health' ? healthy.body : me().body) }
    }))
    const user = userEvent.setup()
    render(<App />)

    expect(await screen.findByText('Cannot reach the shop computer')).toBeInTheDocument()
    up = true
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(/Welcome, Priya Sharma/)).toBeInTheDocument()
  })

  test('signing out tells the backend and forgets the session', async () => {
    storage.setToken('token')
    const api = installFakeApi({ 'GET /api/auth/me': me(), 'GET /health': healthy, 'POST /api/auth/logout': ok({ ok: true }) })
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(storage.getToken()).toBeNull()
    expect(api.count('POST', '/api/auth/logout')).toBe(1)
  })
})

describe('changing a password', () => {
  test('a person whose password was set by someone else must choose a new one first', async () => {
    storage.setToken('token')
    let mustChange = true
    const api = installFakeApi({
      'GET /api/auth/me': () => me({ user: { ...priya, mustChangePassword: mustChange } }),
      'GET /health': healthy,
      'POST /api/auth/change-password': () => { mustChange = false; return ok({ ok: true }) },
    })
    const user = userEvent.setup()
    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Choose your own password' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Staff' })).not.toBeInTheDocument()

    await user.type(screen.getByLabelText('Current password'), 'temporary pass')
    await user.type(screen.getByLabelText('New password'), 'my own new pass')
    await user.type(screen.getByLabelText('New password again'), 'something else')
    await user.click(screen.getByRole('button', { name: 'Change password' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The two new passwords are not the same.')
    expect(api.count('POST', '/api/auth/change-password')).toBe(0)

    await user.clear(screen.getByLabelText('New password again'))
    await user.type(screen.getByLabelText('New password again'), 'my own new pass')
    await user.click(screen.getByRole('button', { name: 'Change password' }))

    expect(await screen.findByText(/Welcome, Priya Sharma/)).toBeInTheDocument()
    expect(api.calls.find((call) => call.url === '/api/auth/change-password').body).toEqual({ currentPassword: 'temporary pass', newPassword: 'my own new pass' })
  })

  test('the backend\'s reason is shown when the change is refused', async () => {
    storage.setToken('token')
    installFakeApi({
      'GET /api/auth/me': me(),
      'GET /health': healthy,
      'POST /api/auth/change-password': fail(400, 'The current password is wrong.'),
    })
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Change password' }))
    await user.type(await screen.findByLabelText('Current password'), 'wrong')
    await user.type(screen.getByLabelText('New password'), 'a brand new pass')
    await user.type(screen.getByLabelText('New password again'), 'a brand new pass')
    await user.click(screen.getAllByRole('button', { name: 'Change password' }).at(-1))

    expect(await screen.findByRole('alert')).toHaveTextContent('The current password is wrong.')
  })
})

describe('approving this computer', () => {
  test('an unapproved computer is told so, and a correct code approves it', async () => {
    storage.setToken('token')
    let approved = false
    const api = installFakeApi({
      'GET /api/auth/me': () => me({ computerApproved: approved, computerName: approved ? 'Laptop' : null }),
      'GET /health': healthy,
      'GET /api/users': ok({ users: [] }),
      'POST /api/devices/pair': () => { approved = true; return ok({ deviceKey: 'new-computer-key', device: { id: 'd1', name: 'Laptop' } }) },
    })
    const user = userEvent.setup()
    render(<App />)

    expect(await screen.findByText('Not approved')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Staff' }))
    expect(await screen.findByRole('heading', { name: 'Approve this computer' })).toBeInTheDocument()
    expect(api.count('GET', '/api/users')).toBe(0)

    await user.type(screen.getByLabelText('Code'), 'k7p2 9xqm')
    await user.type(screen.getByLabelText('Name for this computer'), 'Laptop')
    await user.click(screen.getByRole('button', { name: 'Approve this computer' }))

    expect(await screen.findByRole('heading', { name: 'Staff' })).toBeInTheDocument()
    expect(storage.getDeviceKey()).toBe('new-computer-key')
    expect(api.calls.find((call) => call.url === '/api/devices/pair').body).toEqual({ code: 'k7p2 9xqm', name: 'Laptop' })
    expect(api.calls.find((call) => call.url === '/api/users').headers['X-Device-Key']).toBe('new-computer-key')
  })

  test('a wrong code shows the reason and the computer stays unapproved', async () => {
    storage.setToken('token')
    installFakeApi({
      'GET /api/auth/me': me({ computerApproved: false, computerName: null }),
      'GET /health': healthy,
      'POST /api/devices/pair': fail(400, 'That code is wrong, already used, or has expired.'),
    })
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Computers' }))
    await user.type(await screen.findByLabelText('Code'), 'AAAA-BBBB')
    await user.click(screen.getByRole('button', { name: 'Approve this computer' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('wrong, already used, or has expired')
    expect(storage.getDeviceKey()).toBeNull()
  })
})

describe('staff page', () => {
  const people = [
    { id: 'u1', username: 'priya', displayName: 'Priya Sharma', isActive: true, mustChangePassword: false, lastLoginAt: '2026-11-27T05:00:00.000Z' },
    { id: 'u2', username: 'asha', displayName: 'Asha K', isActive: true, mustChangePassword: true, lastLoginAt: null },
  ]

  async function openStaffPage(routes) {
    storage.setToken('token')
    const api = installFakeApi({ 'GET /api/auth/me': me(), 'GET /health': healthy, ...routes })
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Staff' }))
    return { api, user }
  }

  test('lists people with their status', async () => {
    await openStaffPage({ 'GET /api/users': ok({ users: people }) })

    const row = (await screen.findByText('Asha K')).closest('tr')
    expect(within(row).getByText('Must change password')).toBeInTheDocument()
    expect(within(row).getByText('Never')).toBeInTheDocument()
    expect(screen.getByText('Priya Sharma (you)')).toBeInTheDocument()
    // You cannot reset or switch off your own account here.
    const own = screen.getByText('Priya Sharma (you)').closest('tr')
    expect(within(own).queryByRole('button')).not.toBeInTheDocument()
  })

  test('adding a person sends the details and refreshes the list', async () => {
    let list = [people[0]]
    const { api, user } = await openStaffPage({
      'GET /api/users': () => ok({ users: list }),
      'POST /api/users': () => { list = people; return { status: 201, body: { user: { id: 'u2', username: 'asha', displayName: 'Asha K' } } } },
    })
    await user.type(await screen.findByLabelText('Username'), 'asha')
    await user.type(screen.getByLabelText('Full name'), 'Asha K')
    await user.type(screen.getByLabelText('Temporary password'), 'temporary pass')
    await user.click(screen.getByRole('button', { name: 'Add person' }))

    expect(await screen.findByText(/Asha K was added/)).toBeInTheDocument()
    expect(await screen.findByText('asha')).toBeInTheDocument()
    expect(api.calls.find((call) => call.method === 'POST').body).toEqual({ username: 'asha', displayName: 'Asha K', password: 'temporary pass' })
    expect(screen.getByLabelText('Username')).toHaveValue('')
  })

  test('a refused new person shows the reason', async () => {
    const { user } = await openStaffPage({
      'GET /api/users': ok({ users: [people[0]] }),
      'POST /api/users': fail(409, 'That username is already taken.'),
    })
    await user.type(await screen.findByLabelText('Username'), 'priya')
    await user.type(screen.getByLabelText('Full name'), 'Another Priya')
    await user.type(screen.getByLabelText('Temporary password'), 'temporary pass')
    await user.click(screen.getByRole('button', { name: 'Add person' }))

    expect(await screen.findByText('That username is already taken.')).toBeInTheDocument()
  })

  test('resetting a password and switching a person off', async () => {
    const { api, user } = await openStaffPage({
      'GET /api/users': ok({ users: people }),
      'POST /api/users/u2/reset-password': ok({ ok: true }),
      'POST /api/users/u2/deactivate': ok({ ok: true }),
    })
    const row = (await screen.findByText('Asha K')).closest('tr')

    await user.click(within(row).getByRole('button', { name: 'Reset password' }))
    await user.type(within(row).getByLabelText('New temporary password for Asha K'), 'another pass 1')
    await user.click(within(row).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/Asha K was signed out everywhere/)).toBeInTheDocument()
    expect(api.calls.find((call) => call.url === '/api/users/u2/reset-password').body).toEqual({ newPassword: 'another pass 1' })

    await user.click(within((await screen.findByText('Asha K')).closest('tr')).getByRole('button', { name: 'Switch off' }))
    expect(await screen.findByText(/Asha K was switched off/)).toBeInTheDocument()
  })

  test('the staff page explains when the backend refuses it', async () => {
    await openStaffPage({ 'GET /api/users': fail(403, 'This can only be done on an approved shop computer.', 'COMPUTER_NOT_APPROVED') })

    expect(await screen.findByRole('alert')).toHaveTextContent('approved shop computer')
  })
})

describe('computers page', () => {
  const devices = [
    { id: 'd1', name: 'Shop PC', approvedBy: 'Priya Sharma', approvedAt: '2026-11-26T05:00:00.000Z', lastSeenAt: null, revokedAt: null },
    { id: 'd2', name: 'Old laptop', approvedBy: 'Priya Sharma', approvedAt: '2026-11-20T05:00:00.000Z', lastSeenAt: null, revokedAt: '2026-11-25T05:00:00.000Z' },
  ]

  async function openComputersPage(routes) {
    storage.setToken('token')
    const api = installFakeApi({ 'GET /api/auth/me': me(), 'GET /health': healthy, 'GET /api/devices': ok({ devices }), ...routes })
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Computers' }))
    return { api, user }
  }

  test('lists computers and shows a one-time code', async () => {
    const { user } = await openComputersPage({
      'POST /api/devices/pairing-codes': { status: 201, body: { code: 'K7P2-9XQM', expiresAt: '2026-11-27T05:10:00.000Z' } },
    })

    expect(await screen.findByText('Old laptop')).toBeInTheDocument()
    expect(screen.getByText('Switched off')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create a code' }))
    expect(await screen.findByText('K7P2-9XQM')).toBeInTheDocument()
  })

  test('switching a computer off asks first', async () => {
    const { api, user } = await openComputersPage({ 'POST /api/devices/d1/revoke': ok({ ok: true }) })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    await screen.findByText('Old laptop')

    await user.click(screen.getByRole('button', { name: 'Switch off' }))
    expect(api.count('POST', '/api/devices/d1/revoke')).toBe(0)

    await user.click(screen.getByRole('button', { name: 'Switch off' }))
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(api.count('POST', '/api/devices/d1/revoke')).toBe(1)
  })
})

describe('menu', () => {
  test('after signing out and in again, the next person starts on the dashboard', async () => {
    storage.setToken('token')
    installFakeApi({
      'GET /api/auth/me': me(),
      'GET /health': healthy,
      'GET /api/users': ok({ users: [] }),
      'POST /api/auth/logout': ok({ ok: true }),
      'POST /api/auth/login': ok({ token: 'second-token', user: priya, computerApproved: true }),
    })
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Staff' }))
    expect(await screen.findByRole('heading', { name: 'Staff' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    await signIn(user)

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Staff' })).not.toBeInTheDocument()
  })

  test('pages planned for later phases are visible but switched off', async () => {
    storage.setToken('token')
    installFakeApi({ 'GET /api/auth/me': me(), 'GET /health': healthy })
    render(<App />)
    await screen.findByText(/Welcome, Priya Sharma/)

    for (const name of ['Stock', 'Orders', 'Estimates', 'Invoices', 'Customers', 'Payments', 'Reports']) {
      expect(screen.getByRole('button', { name })).toBeDisabled()
    }
    for (const name of ['Dashboard', 'Staff', 'Computers']) {
      expect(screen.getByRole('button', { name })).toBeEnabled()
    }
  })

  test('the dashboard check can be repeated', async () => {
    storage.setToken('token')
    const api = installFakeApi({ 'GET /api/auth/me': me(), 'GET /health': healthy })
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Check again' }))

    await screen.findAllByText('Connected')
    expect(api.count('GET', '/health')).toBe(2)
  })
})
