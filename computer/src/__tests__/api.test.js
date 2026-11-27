import { afterEach, describe, expect, test, vi } from 'vitest'
import { fetchHealth } from '../api/health'
import { ApiError, apiRequest, setSessionEndedHandler, storage } from '../api/client'

const jsonResponse = (body, status = 200) => ({ ok: status < 400, status, json: async () => body })

afterEach(() => {
  localStorage.clear()
  setSessionEndedHandler(() => {})
})

describe('fetchHealth', () => {
  test('reports connected when the backend says ok', async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ status: 'ok', sqliteVersion: '3.54.1' }))
    const result = await fetchHealth({ fetchFn })

    expect(fetchFn).toHaveBeenCalledWith('/health', expect.any(Object))
    expect(result.connected).toBe(true)
  })

  test('reports an error code from the backend', async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ status: 'error' }, 503))
    const result = await fetchHealth({ fetchFn })

    expect(result.connected).toBe(false)
    expect(result.message).toContain('503')
  })

  test('reports an unreachable backend without throwing', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    const result = await fetchHealth({ fetchFn })

    expect(result.connected).toBe(false)
    expect(result.message).toContain('Cannot reach')
  })

  test('gives up after the timeout', async () => {
    const fetchFn = vi.fn(
      (url, { signal }) =>
        new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
        }),
    )
    const result = await fetchHealth({ fetchFn, timeoutMs: 20 })

    expect(result.connected).toBe(false)
    expect(result.message).toContain('did not answer in time')
  })
})

describe('apiRequest', () => {
  test('sends the session token and the computer key when they are saved', async () => {
    storage.setToken('session-token')
    storage.setDeviceKey('computer-key')
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ hello: 'there' }))

    const result = await apiRequest('/api/auth/me', { fetchFn })

    expect(result).toEqual({ hello: 'there' })
    const [url, init] = fetchFn.mock.calls[0]
    expect(url).toBe('/api/auth/me')
    expect(init.headers.Authorization).toBe('Bearer session-token')
    expect(init.headers['X-Device-Key']).toBe('computer-key')
  })

  test('sends no keys when none are saved, and sends JSON bodies', async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({}))
    await apiRequest('/api/auth/login', { method: 'POST', body: { username: 'a' }, fetchFn })

    const [, init] = fetchFn.mock.calls[0]
    expect(init.headers.Authorization).toBeUndefined()
    expect(init.headers['X-Device-Key']).toBeUndefined()
    expect(init.headers['Content-Type']).toBe('application/json')
    expect(init.body).toBe('{"username":"a"}')
  })

  test('turns an error answer into an ApiError with the backend message and code', async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ error: 'Not allowed here.', code: 'COMPUTER_NOT_APPROVED' }, 403))

    await expect(apiRequest('/api/users', { fetchFn })).rejects.toMatchObject({
      status: 403,
      message: 'Not allowed here.',
      code: 'COMPUTER_NOT_APPROVED',
    })
  })

  test('explains a network failure in plain words', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    const error = await apiRequest('/api/users', { fetchFn }).catch((problem) => problem)

    expect(error).toBeInstanceOf(ApiError)
    expect(error.code).toBe('NETWORK')
    expect(error.message).toContain('Cannot reach the shop computer')
  })

  test('tells the app when the session has ended', async () => {
    const ended = vi.fn()
    setSessionEndedHandler(ended)
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ error: 'Please sign in.', code: 'SIGN_IN_REQUIRED' }, 401))
    await expect(apiRequest('/api/users', { fetchFn })).rejects.toBeInstanceOf(ApiError)
    expect(ended).toHaveBeenCalledTimes(1)

    // A wrong password is also a 401, but the session did not end.
    const wrongPassword = vi.fn().mockResolvedValue(jsonResponse({ error: 'Wrong username or password.' }, 401))
    await expect(apiRequest('/api/auth/login', { method: 'POST', body: {}, fetchFn: wrongPassword })).rejects.toBeInstanceOf(ApiError)
    expect(ended).toHaveBeenCalledTimes(1)
  })
})
