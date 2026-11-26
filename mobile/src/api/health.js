// Asks the shop computer's backend whether it and its database are working.
// Never throws: it always returns an object the screen can show.
export async function checkHealth(baseUrl, { fetchFn = fetch, timeoutMs = 5000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(`${baseUrl}/health`, { signal: controller.signal });

    if (!response.ok) {
      return {
        connected: false,
        message: `The shop computer answered with an error (code ${response.status}).`,
      };
    }

    const body = await response.json();
    if (body.status !== 'ok') {
      return { connected: false, message: 'The shop computer is running, but its database is not ready.' };
    }

    return { connected: true, info: body };
  } catch (error) {
    // The screen shows a friendly message; the technical reason goes to the developer log.
    console.warn(`Health check failed (${error.name}): ${error.message}`);
    if (error.name === 'AbortError') {
      return {
        connected: false,
        message: 'The shop computer did not answer in time. Check the address and that you are on the shop Wi-Fi.',
      };
    }
    return {
      connected: false,
      message: 'Cannot reach the shop computer. Check the address, that the backend is running, and the Wi-Fi.',
    };
  } finally {
    clearTimeout(timer);
  }
}
