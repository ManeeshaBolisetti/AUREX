const SESSION_KEY = 'aurex.session'
const DEVICE_KEY = 'aurex.deviceKey'

// The session token is the "you are signed in" key. The computer key proves this browser is an
// approved shop computer. Both are saved in this browser only.
export const storage = {
  getToken: () => localStorage.getItem(SESSION_KEY),
  setToken: (token) => localStorage.setItem(SESSION_KEY, token),
  clearToken: () => localStorage.removeItem(SESSION_KEY),
  getDeviceKey: () => localStorage.getItem(DEVICE_KEY),
  setDeviceKey: (key) => localStorage.setItem(DEVICE_KEY, key),
  clearDeviceKey: () => localStorage.removeItem(DEVICE_KEY),
}

// A problem reported by the backend (or the network), with a message that is safe to show.
export class ApiError extends Error {
  constructor(status, message, code, details) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

// The login screen registers a function here to be told when the backend says the session ended.
let sessionEndedHandler = () => {}
export function setSessionEndedHandler(handler) {
  sessionEndedHandler = handler
}

// Sends a request to the backend with the saved keys. Returns the answer as an object, or
// throws an ApiError.
export async function apiRequest(path, { method = 'GET', body, fetchFn = fetch, timeoutMs = 15000, responseType = 'json' } = {}) {
  const headers = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const token = storage.getToken()
  if (token) headers.Authorization = `Bearer ${token}`
  const deviceKey = storage.getDeviceKey()
  if (deviceKey) headers['X-Device-Key'] = deviceKey

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let response
  try {
    response = await fetchFn(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    })
  } catch {
    throw new ApiError(0, 'Cannot reach the shop computer. Check that the backend is running.', 'NETWORK')
  } finally {
    clearTimeout(timer)
  }

  let data = null
  try {
    // A picture is returned as a file instead of text.
    data = responseType === 'blob' && response.ok ? await response.blob() : await response.json()
  } catch {
    // An answer without a body is fine for errors we can still describe below.
  }

  if (!response.ok) {
    if (response.status === 401 && data && data.code === 'SIGN_IN_REQUIRED') sessionEndedHandler()
    throw new ApiError(response.status, (data && data.error) || 'Something went wrong. Please try again.', data && data.code, data)
  }
  return data
}
