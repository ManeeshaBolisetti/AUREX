import { fireEvent, render, screen } from '@testing-library/react-native';
import App from '../App';
import { loadServerAddress } from '../src/storage/settings';
import { loadSessionToken } from '../src/storage/session';
import { clearRateCache, loadRateCache, saveRateCache } from '../src/storage/rateCache';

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
const rates = [
  { metalCode: 'GOLD', metalName: 'Gold', purity: '22K', ratePerGramPaise: 725050, effectiveDate: '2026-11-27', enteredAt: '2026-11-27T04:00:00.000Z' },
];
const ratesAnswer = ok({ rates, fetchedAt: '2026-11-27T05:00:00.000Z' });

// A pretend shop computer. "routes" maps "METHOD /path" to an answer; no answer means "cannot reach".
function installFakeShop(routes) {
  global.fetch = jest.fn(async (url, init = {}) => {
    const handler = routes[`${init.method || 'GET'} ${url.replace('http://shop:3000', '')}`];
    const answer = typeof handler === 'function' ? handler() : handler;
    if (!answer) throw new TypeError('Network request failed');
    return { ok: answer.status < 400, status: answer.status, json: async () => answer.body };
  });
}

const meAnswer = ok({ user: priya, expiresAt: '2026-12-27T00:00:00.000Z', computerApproved: false, computerName: null });
const healthy = ok({ status: 'ok', sqliteVersion: '3.54.1', foreignKeys: true });

async function type(label, text) {
  await fireEvent.changeText(await screen.findByLabelText(label), text);
}

beforeEach(() => {
  loadServerAddress.mockResolvedValue('http://shop:3000');
  loadSessionToken.mockResolvedValue('saved-token');
  loadRateCache.mockResolvedValue(null);
});
afterEach(() => jest.clearAllMocks());

describe('rates saved on the phone', () => {
  test('while connected, the latest rates are saved and used for an estimate', async () => {
    installFakeShop({ 'GET /api/auth/me': meAnswer, 'GET /health': healthy, 'GET /api/rates/latest': ratesAnswer });
    await render(<App />);
    await fireEvent.press(await screen.findByText('Estimate'));

    expect(await screen.findByText(/Rates are up to date/)).toBeTruthy();
    expect(saveRateCache).toHaveBeenCalledWith({ rates, fetchedAt: '2026-11-27T05:00:00.000Z' });
    expect(await screen.findByText(/Rs\. 7,250\.50 per gram, dated 27 Nov 2026/)).toBeTruthy();

    await type('Metal weight (grams)', '10');
    await type('Making charge (% of metal value)', '12');
    await fireEvent.press(screen.getByRole('button', { name: 'Calculate' }));

    expect(await screen.findByLabelText('Metal value: Rs. 72,505.00')).toBeTruthy();
    expect(screen.getByLabelText('Making charge (12.00%): Rs. 8,700.60')).toBeTruthy();
    expect(screen.getByLabelText('Estimate total: Rs. 81,205.60')).toBeTruthy();
    expect(screen.getByText('Rate (saved, 27 Nov 2026)')).toBeTruthy();
  });

  test('a rate typed on the screen is used instead of the saved one', async () => {
    installFakeShop({ 'GET /api/auth/me': meAnswer, 'GET /health': healthy, 'GET /api/rates/latest': ratesAnswer });
    await render(<App />);
    await fireEvent.press(await screen.findByText('Estimate'));
    await screen.findByText(/Rates are up to date/);

    await type('Metal weight (grams)', '10');
    await type('Rate per gram (Rs.)', '7000');
    await fireEvent.press(screen.getByRole('button', { name: 'Calculate' }));

    expect(await screen.findByText('Rate (entered)')).toBeTruthy();
    expect(screen.getByLabelText('Estimate total: Rs. 70,000.00')).toBeTruthy();
  });

  test('a purity with no saved rate asks for a rate to be entered', async () => {
    installFakeShop({ 'GET /api/auth/me': meAnswer, 'GET /health': healthy, 'GET /api/rates/latest': ratesAnswer });
    await render(<App />);
    await fireEvent.press(await screen.findByText('Estimate'));
    await screen.findByText(/Rates are up to date/);

    await fireEvent.press(screen.getByRole('button', { name: 'Silver 925' }));
    await type('Metal weight (grams)', '5');
    await fireEvent.press(screen.getByRole('button', { name: 'Calculate' }));
    expect(await screen.findByText('There is no saved rate for this purity. Enter a rate.')).toBeTruthy();

    await type('Rate per gram (Rs.)', '90');
    await fireEvent.press(screen.getByRole('button', { name: 'Calculate' }));
    expect(await screen.findByLabelText('Estimate total: Rs. 450.00')).toBeTruthy();
  });

  test('a bad weight is explained and nothing is calculated', async () => {
    installFakeShop({ 'GET /api/auth/me': meAnswer, 'GET /health': healthy, 'GET /api/rates/latest': ratesAnswer });
    await render(<App />);
    await fireEvent.press(await screen.findByText('Estimate'));
    await type('Metal weight (grams)', '12.3456');
    await fireEvent.press(screen.getByRole('button', { name: 'Calculate' }));

    expect(await screen.findByText(/at most 3 decimals/)).toBeTruthy();
    expect(screen.queryByLabelText('Estimate breakdown')).toBeNull();
  });
});

describe('without a connection', () => {
  test('the saved rates still work, with their date, from the "cannot reach" page', async () => {
    loadRateCache.mockResolvedValue({ rates, fetchedAt: '2026-11-27T05:00:00.000Z' });
    installFakeShop({ 'GET /api/auth/me': () => null });
    await render(<App />);

    expect(await screen.findByText('Cannot reach the shop computer')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Estimate calculator (works offline)' }));
    expect(await screen.findByText(/No connection to the shop computer\. Using the rates saved on this phone/)).toBeTruthy();

    await type('Metal weight (grams)', '10');
    await fireEvent.press(screen.getByRole('button', { name: 'Calculate' }));
    expect(await screen.findByLabelText('Estimate total: Rs. 72,505.00')).toBeTruthy();
    expect(screen.getByText('Rate (saved, 27 Nov 2026)')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('Cannot reach the shop computer')).toBeTruthy();
  });

  test('losing the connection after rates were saved keeps the old rates and warns', async () => {
    let online = true;
    loadRateCache.mockResolvedValue({ rates, fetchedAt: '2026-11-27T05:00:00.000Z' });
    installFakeShop({
      'GET /api/auth/me': meAnswer,
      'GET /health': healthy,
      'GET /api/rates/latest': () => (online ? ratesAnswer : null),
    });
    await render(<App />);
    await fireEvent.press(await screen.findByText('Estimate'));
    await screen.findByText(/Rates are up to date/);

    online = false;
    await fireEvent.press(await screen.findByText('Home'));
    await fireEvent.press(await screen.findByText('Estimate'));
    expect(await screen.findByText(/No connection to the shop computer/)).toBeTruthy();
    expect(screen.getByText(/Rs\. 7,250\.50 per gram/)).toBeTruthy();
  });

  test('with no saved rates at all, the person is told to enter a rate', async () => {
    installFakeShop({ 'GET /api/auth/me': () => null });
    await render(<App />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Estimate calculator (works offline)' }));

    expect(await screen.findByText(/No rates are saved on this phone yet/)).toBeTruthy();
    await type('Metal weight (grams)', '10');
    await fireEvent.press(screen.getByRole('button', { name: 'Calculate' }));
    expect(await screen.findByText('There is no saved rate for this purity. Enter a rate.')).toBeTruthy();
  });

  test('signing out forgets the saved rates', async () => {
    installFakeShop({
      'GET /api/auth/me': meAnswer,
      'GET /health': healthy,
      'GET /api/rates/latest': ratesAnswer,
      'POST /api/auth/logout': ok({ ok: true }),
    });
    await render(<App />);
    await fireEvent.press(await screen.findByText('Settings'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(clearRateCache).toHaveBeenCalled();
  });
});
