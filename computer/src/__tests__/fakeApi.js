import { vi } from 'vitest'

export const ok = (body) => ({ status: 200, body })
export const fail = (status, error, code) => ({ status, body: { error, ...(code ? { code } : {}) } })

export const priya = { id: 'u1', username: 'priya', displayName: 'Priya Sharma', mustChangePassword: false }

// A pretend backend for the tests. "routes" maps "METHOD /path" to either an answer made with
// ok() or fail(), or a function that returns one. Every request is recorded in "calls".
export function installFakeApi(routes) {
  const calls = []
  const fetchMock = vi.fn(async (url, init = {}) => {
    const method = init.method || 'GET'
    const body = init.body ? JSON.parse(init.body) : undefined
    const call = { method, url, body, headers: init.headers || {} }
    calls.push(call)

    const handler = routes[`${method} ${url}`]
    const answer = typeof handler === 'function' ? handler(call) : handler
    const { status, body: answerBody } = answer || fail(404, `No pretend answer for ${method} ${url}`)
    return { ok: status < 400, status, json: async () => answerBody, blob: async () => (answerBody instanceof Blob ? answerBody : new Blob([JSON.stringify(answerBody)])) }
  })
  vi.stubGlobal('fetch', fetchMock)
  return { calls, fetchMock, count: (method, url) => calls.filter((call) => call.method === method && call.url === url).length }
}

export const healthy = ok({ status: 'ok', sqliteVersion: '3.54.1', foreignKeys: true })

// The answer of GET /api/auth/me for a signed-in person.
export const me = (overrides = {}) => ok({
  user: priya,
  expiresAt: '2026-11-27T13:00:00.000Z',
  computerApproved: true,
  computerName: 'Shop PC',
  ...overrides,
})
