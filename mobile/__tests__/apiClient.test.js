import { ApiError, apiRequest } from '../src/api/client';

const answer = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

describe('apiRequest (phone)', () => {
  test('says it is a phone, sends the sign-in, and returns the answer', async () => {
    const fetchFn = jest.fn().mockResolvedValue(answer({ fine: true }));

    const result = await apiRequest('http://shop:3000', '/api/auth/me', { token: 'abc', fetchFn });

    expect(result).toEqual({ fine: true });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('http://shop:3000/api/auth/me');
    expect(init.headers['X-Client']).toBe('mobile');
    expect(init.headers.Authorization).toBe('Bearer abc');
  });

  test('sends JSON bodies and no sign-in when there is none', async () => {
    const fetchFn = jest.fn().mockResolvedValue(answer({}));
    await apiRequest('http://shop:3000', '/api/auth/login', { method: 'POST', body: { username: 'a' }, fetchFn });

    const [, init] = fetchFn.mock.calls[0];
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"username":"a"}');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(init.headers.Authorization).toBeUndefined();
  });

  test('turns an error answer into an ApiError with the backend message and code', async () => {
    const fetchFn = jest.fn().mockResolvedValue(answer({ error: 'Please sign in.', code: 'SIGN_IN_REQUIRED' }, 401));

    await expect(apiRequest('http://shop:3000', '/api/auth/me', { fetchFn })).rejects.toMatchObject({
      status: 401,
      message: 'Please sign in.',
      code: 'SIGN_IN_REQUIRED',
    });
  });

  test('uses a general message when the answer has no details', async () => {
    const fetchFn = jest.fn().mockResolvedValue({ ok: false, status: 500, json: async () => { throw new Error('no body'); } });
    const error = await apiRequest('http://shop:3000', '/x', { fetchFn }).catch((problem) => problem);

    expect(error).toBeInstanceOf(ApiError);
    expect(error.message).toBe('Something went wrong. Please try again.');
  });

  test('explains an unreachable shop computer, and a slow one', async () => {
    const unreachable = jest.fn().mockRejectedValue(new TypeError('Network request failed'));
    const error = await apiRequest('http://shop:3000', '/x', { fetchFn: unreachable }).catch((problem) => problem);
    expect(error.code).toBe('NETWORK');
    expect(error.message).toContain('Cannot reach the shop computer');

    const slow = jest.fn((url, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    }));
    const timedOut = await apiRequest('http://shop:3000', '/x', { fetchFn: slow, timeoutMs: 20 }).catch((problem) => problem);
    expect(timedOut.code).toBe('NETWORK');
  });
});
