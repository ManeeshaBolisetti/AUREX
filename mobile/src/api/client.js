// Talks to the shop computer's backend for sign-in and other private information.

// A problem reported by the backend (or the network), with a message that is safe to show.
export class ApiError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Sends a request to "baseUrl" (the shop computer's address). Returns the answer as an object,
// or throws an ApiError. The phone says it is a phone so it gets the longer phone session.
export async function apiRequest(baseUrl, path, { method = 'GET', body, token, fetchFn = fetch, timeoutMs = 15000 } = {}) {
  const headers = { Accept: 'application/json', 'X-Client': 'mobile' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetchFn(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the shop computer. Check the address, that the backend is running, and the Wi-Fi.', 'NETWORK');
  } finally {
    clearTimeout(timer);
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    // An answer without a body is fine; the status below still tells what happened.
  }

  if (!response.ok) {
    throw new ApiError(response.status, (data && data.error) || 'Something went wrong. Please try again.', data && data.code);
  }
  return data;
}
