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

// A pretend shop computer. "routes" maps "METHOD /path" to an answer; no answer means "cannot reach".
function installFakeShop(routes) {
  const calls = [];
  global.fetch = jest.fn(async (url, init = {}) => {
    const path = url.replace('http://shop:3000', '');
    const method = init.method || 'GET';
    calls.push({ method, path, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers });
    const handler = routes[`${method} ${path}`];
    const answer = typeof handler === 'function' ? handler() : handler;
    if (!answer) throw new TypeError('Network request failed');
    return { ok: answer.status < 400, status: answer.status, json: async () => answer.body };
  });
  return calls;
}

const baseRoutes = {
  'GET /api/auth/me': ok({ user: priya, expiresAt: '2026-12-27T00:00:00.000Z', computerApproved: false, computerName: null }),
  'GET /health': ok({ status: 'ok', sqliteVersion: '3.54.1', foreignKeys: true }),
  'GET /api/rates/latest': ok({ rates: [], fetchedAt: '2026-12-03T05:00:00.000Z' }),
};

async function openAssistant(routes) {
  const calls = installFakeShop({ ...baseRoutes, ...routes });
  await render(<App />);
  await fireEvent.press(await screen.findByRole('button', { name: /Assistant/ }));
  return calls;
}

beforeEach(() => {
  loadServerAddress.mockResolvedValue('http://shop:3000');
  loadSessionToken.mockResolvedValue('saved-token');
  loadRateCache.mockResolvedValue(null);
});
afterEach(() => jest.clearAllMocks());

describe('assistant screen', () => {
  test('sends the question and shows the answer, with the earlier messages on the next question', async () => {
    let turn = 0;
    const calls = await openAssistant({
      'POST /api/chat/message': () => { turn += 1; return ok({ reply: turn === 1 ? '22K gold is Rs. 7,250.50 per gram.' : 'Silver 925 is Rs. 90.00 per gram.', toolsUsed: ['get_rates'] }); },
    });
    await fireEvent.changeText(await screen.findByLabelText('Your question'), 'Gold rate?');
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('22K gold is Rs. 7,250.50 per gram.')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Your question'), 'And silver?');
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Silver 925 is Rs. 90.00 per gram.')).toBeTruthy();

    const posts = calls.filter((call) => call.method === 'POST');
    expect(posts[0].body).toEqual({ message: 'Gold rate?', history: [] });
    expect(posts[1].body).toEqual({ message: 'And silver?', history: [{ role: 'user', text: 'Gold rate?' }, { role: 'assistant', text: '22K gold is Rs. 7,250.50 per gram.' }] });
    expect(posts[0].headers['X-Client']).toBe('mobile');
  });

  test('an example question can be tapped, and a problem from the shop computer is shown', async () => {
    await openAssistant({
      'POST /api/chat/message': { status: 503, body: { error: 'The AI assistant is not running on the shop computer. Start Ollama and try again.', code: 'AI_UNAVAILABLE' } },
    });
    await fireEvent.press(await screen.findByRole('button', { name: "What is today's gold rate?" }));
    expect(await screen.findByText('The AI assistant is not running on the shop computer. Start Ollama and try again.')).toBeTruthy();
  });

  test('the phone never offers to confirm or open anything', async () => {
    await openAssistant({
      'POST /api/chat/message': ok({ reply: 'That can only be done on the shop computer.', toolsUsed: [], proposal: null, draft: null }),
    });
    await fireEvent.changeText(await screen.findByLabelText('Your question'), 'Set gold to 8000');
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('That can only be done on the shop computer.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull();
  });
});
