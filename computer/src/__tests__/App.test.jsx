import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { fetchHealth } from '../api/health'

const jsonResponse = (body, status = 200) => ({ ok: status < 400, status, json: async () => body })

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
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

describe('App', () => {
  test('shows the connected status and database details', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ status: 'ok', sqliteVersion: '3.54.1', foreignKeys: true })))
    render(<App />)

    expect(await screen.findByText('Connected')).toBeInTheDocument()
    expect(screen.getByText('3.54.1')).toBeInTheDocument()
    expect(screen.getByText('On')).toBeInTheDocument()
  })

  test('shows a clear message when the backend cannot be reached, then recovers on retry', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(jsonResponse({ status: 'ok', sqliteVersion: '3.54.1', foreignKeys: true }))
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)

    expect(await screen.findByText('Not connected')).toBeInTheDocument()
    expect(screen.getByText(/Cannot reach the backend/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Check again' }))
    expect(await screen.findByText('Connected')).toBeInTheDocument()
  })

  test('only the Dashboard page is available for now', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ status: 'ok', sqliteVersion: '3.54.1', foreignKeys: true })))
    render(<App />)
    await screen.findByText('Connected')

    expect(screen.getByRole('button', { name: 'Dashboard' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Stock' })).toBeDisabled()
  })
})
