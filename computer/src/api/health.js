// Asks the backend whether it and its database are working.
// Never throws: it always returns an object the screen can show.
export async function fetchHealth({ fetchFn = fetch, timeoutMs = 5000 } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetchFn('/health', { signal: controller.signal })

    if (!response.ok) {
      return { connected: false, message: `The backend answered with an error (code ${response.status}).` }
    }

    const body = await response.json()
    if (body.status !== 'ok') {
      return { connected: false, message: 'The backend is running, but its database is not ready.' }
    }

    return { connected: true, info: body }
  } catch (error) {
    if (error.name === 'AbortError') {
      return { connected: false, message: 'The backend did not answer in time.' }
    }
    return { connected: false, message: 'Cannot reach the backend. Check that it is running.' }
  } finally {
    clearTimeout(timer)
  }
}
