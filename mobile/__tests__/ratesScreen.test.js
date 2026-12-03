import { fireEvent, render, screen } from '@testing-library/react-native';
import App from '../App';
import { loadServerAddress } from '../src/storage/settings';
import { loadSessionToken } from '../src/storage/session';
import { loadRateCache } from '../src/storage/rateCache';

jest.mock('../src/storage/settings', () => ({
  loadServerAddress: jest.fn(),
  saveServerAddress: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../src/storage/session', () => ({
  loadSessionToken: jest.fn(),
  saveSessionToken: jest.fn().mockResolvedValue(undefined),
  clearSessionToken: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../src/storage/rateCache', () => ({
  loadRateCache: jest.fn(),
  saveRateCache: jest.fn().mockResolvedValue(undefined),
  clearRateCache: jest.fn().mockResolvedValue(undefined),
}));

const priya = { id: 'u1', username: 'priya', displayName: 'Priya Sharma', mustChangePassword: false };
const ok = (body) => ({ status: 200, body });
const meAnswer = ok({ user: priya, expiresAt: '2026-12-27T00:00:00.000Z', computerApproved: false, computerName: null });
const healthy = ok({ status: 'ok', sqliteVersion: '3.54.1', foreignKeys: true });

function localToday() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const goldRate = (overrides) => ({
  id: 'r1', metalCode: 'GOLD', metalName: 'Gold', purity: '22K', ratePerGramPaise: 725050,
  effectiveDate: '2026-11-27', enteredAt: '2026-11-27T04:00:00.000Z', enteredBy: 'Priya Sharma', ...overrides,
});

// A pretend shop computer. "routes" maps "METHOD /path" to an answer; no answer means "cannot reach".
// Every request is recorded in "calls".
function installFakeShop(routes) {
  const calls = [];
  global.fetch = jest.fn(async (url, init = {}) => {
    const path = url.replace('http://shop:3000', '');
    const method = init.method || 'GET';
    calls.push({ method, path, body: init.body ? JSON.parse(init.body) : undefined });
    const handler = routes[`${method} ${path}`];
    const answer = typeof handler === 'function' ? handler() : handler;
    if (!answer) throw new TypeError('Network request failed');
    return { ok: answer.status < 400, status: answer.status, json: async () => answer.body };
  });
  return calls;
}

async function openRates() {
  await render(<App />);
  await fireEvent.press(await screen.findByRole('button', { name: /Rates/ }));
}

beforeEach(() => {
  loadServerAddress.mockResolvedValue('http://shop:3000');
  loadSessionToken.mockResolvedValue('saved-token');
  loadRateCache.mockResolvedValue(null);
});
afterEach(() => jest.clearAllMocks());

describe('rates screen', () => {
  test('lists each rate with its date and says when today\'s rate is missing', async () => {
    installFakeShop({
      'GET /api/auth/me': meAnswer,
      'GET /health': healthy,
      'GET /api/rates/latest': ok({
        rates: [goldRate(), goldRate({ id: 'r2', purity: '24K', ratePerGramPaise: 790000, effectiveDate: localToday() })],
        fetchedAt: '2026-11-27T05:00:00.000Z',
      }),
    });
    await openRates();

    expect(await screen.findByLabelText('Gold 22K: Rs. 7,250.50 per gram, dated 27 Nov 2026')).toBeTruthy();
    expect(screen.getByText(/Today's rate not entered\. Last rate: 27 Nov 2026/)).toBeTruthy();
    expect(screen.getByText(/^Today's rate \(/)).toBeTruthy();
    expect(screen.getByLabelText('Silver 925: no rate yet')).toBeTruthy();
  });

  test('saving a rate sends whole paise and a request code, then shows the new rate', async () => {
    let saved = false;
    const calls = installFakeShop({
      'GET /api/auth/me': meAnswer,
      'GET /health': healthy,
      'GET /api/rates/latest': () => ok({ rates: saved ? [goldRate({ ratePerGramPaise: 731000 })] : [], fetchedAt: '2026-11-27T05:00:00.000Z' }),
      'POST /api/rates': () => { saved = true; return { status: 201, body: { replayed: false, rate: goldRate({ ratePerGramPaise: 731000 }) } }; },
    });
    await openRates();
    await fireEvent.changeText(await screen.findByLabelText('Rate per gram (Rs.)'), '7310');
    await fireEvent.press(screen.getByRole('button', { name: 'Save rate' }));

    expect(await screen.findByText('Saved: Gold 22K = Rs. 7,310.00 per gram, dated 27 Nov 2026.')).toBeTruthy();
    const post = calls.find((call) => call.method === 'POST');
    expect(post.body).toMatchObject({ metalCode: 'GOLD', purity: '22K', ratePerGramPaise: 731000 });
    expect(post.body.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(post.body.effectiveDate).toBeUndefined();
    expect(await screen.findByLabelText('Gold 22K: Rs. 7,310.00 per gram, dated 27 Nov 2026')).toBeTruthy();
  });

  test('a rate with too many decimals is not sent', async () => {
    const calls = installFakeShop({
      'GET /api/auth/me': meAnswer,
      'GET /health': healthy,
      'GET /api/rates/latest': ok({ rates: [], fetchedAt: '2026-11-27T05:00:00.000Z' }),
    });
    await openRates();
    await fireEvent.changeText(await screen.findByLabelText('Rate per gram (Rs.)'), '7250.555');
    await fireEvent.press(screen.getByRole('button', { name: 'Save rate' }));

    expect(await screen.findByText(/at most 2 decimals/)).toBeTruthy();
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0);
  });

  test('a retry after a failed save reuses the request code; a changed rate gets a new one', async () => {
    const calls = installFakeShop({
      'GET /api/auth/me': meAnswer,
      'GET /health': healthy,
      'GET /api/rates/latest': ok({ rates: [], fetchedAt: '2026-11-27T05:00:00.000Z' }),
      'POST /api/rates': { status: 400, body: { error: 'A rate cannot be dated in the future.' } },
    });
    await openRates();
    await fireEvent.changeText(await screen.findByLabelText('Rate per gram (Rs.)'), '7000');
    await fireEvent.press(screen.getByRole('button', { name: 'Save rate' }));
    expect(await screen.findByText('A rate cannot be dated in the future.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Save rate' }));
    await fireEvent.changeText(screen.getByLabelText('Rate per gram (Rs.)'), '7001');
    await fireEvent.press(screen.getByRole('button', { name: 'Save rate' }));

    const codes = calls.filter((call) => call.method === 'POST').map((call) => call.body.idempotencyKey);
    expect(codes).toHaveLength(3);
    expect(codes[0]).toBe(codes[1]);
    expect(codes[2]).not.toBe(codes[1]);
  });

  test('without a connection the saved rates are shown but a rate cannot be entered', async () => {
    loadRateCache.mockResolvedValue({ rates: [goldRate()], fetchedAt: '2026-11-27T05:00:00.000Z' });
    installFakeShop({ 'GET /api/auth/me': meAnswer, 'GET /health': healthy });
    await openRates();

    expect(await screen.findByText(/No connection to the shop computer/)).toBeTruthy();
    expect(screen.getByLabelText('Gold 22K: Rs. 7,250.50 per gram, dated 27 Nov 2026')).toBeTruthy();
    expect(screen.getByText(/Connect to the shop computer to enter a rate/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save rate' })).toBeNull();
  });
});
