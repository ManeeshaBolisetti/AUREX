import { checkHealth } from '../src/api/health';

const okResponse = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

describe('checkHealth', () => {
  test('reports connected when the backend says ok', async () => {
    const fetchFn = jest.fn().mockResolvedValue(okResponse({ status: 'ok', database: 'connected' }));
    const result = await checkHealth('http://shop:3000', { fetchFn });

    expect(fetchFn).toHaveBeenCalledWith('http://shop:3000/health', expect.any(Object));
    expect(result.connected).toBe(true);
    expect(result.info.database).toBe('connected');
  });

  test('reports a server error code', async () => {
    const fetchFn = jest.fn().mockResolvedValue(okResponse({ status: 'error' }, 503));
    const result = await checkHealth('http://shop:3000', { fetchFn });

    expect(result.connected).toBe(false);
    expect(result.message).toContain('503');
  });

  test('reports a database problem even when the page answers', async () => {
    const fetchFn = jest.fn().mockResolvedValue(okResponse({ status: 'degraded' }));
    const result = await checkHealth('http://shop:3000', { fetchFn });

    expect(result.connected).toBe(false);
    expect(result.message).toContain('database');
  });

  test('reports an unreachable computer without throwing', async () => {
    const fetchFn = jest.fn().mockRejectedValue(new TypeError('Network request failed'));
    const result = await checkHealth('http://shop:3000', { fetchFn });

    expect(result.connected).toBe(false);
    expect(result.message).toContain('Cannot reach');
  });

  test('gives up after the timeout', async () => {
    const fetchFn = jest.fn(
      (url, { signal }) =>
        new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        })
    );
    const result = await checkHealth('http://shop:3000', { fetchFn, timeoutMs: 20 });

    expect(result.connected).toBe(false);
    expect(result.message).toContain('did not answer in time');
  });
});
