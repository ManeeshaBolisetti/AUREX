import { render, screen } from '@testing-library/react-native';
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

const ok = (body) => ({ status: 200, body });
const priya = { id: 'u1', username: 'priya', displayName: 'Priya Sharma', mustChangePassword: false };
const overview = {
  today: '2026-11-27',
  rates: [
    { id: 'r1', metalCode: 'GOLD', metalName: 'Gold', purity: '22K', ratePerGramPaise: 725050, effectiveDate: '2026-11-27', isToday: true },
    { id: 'r2', metalCode: 'SILVER', metalName: 'Silver', purity: '925', ratePerGramPaise: 9000, effectiveDate: '2026-11-26', isToday: false },
  ],
  stock: [{ metalCode: 'GOLD', metal: 'Gold', purity: '22K', pieces: 2, weightMg: 10000 }, { metalCode: 'SILVER', metal: 'Silver', purity: '925', pieces: 0, weightMg: 10000 }],
  sales: { today: { count: 1, totalPaise: 4155280 }, month: { count: 2, totalPaise: 7465280 }, receivedTodayPaise: 800000 },
  outstanding: { totalPaise: 7665280, customerCount: 1, invoiceCount: 3 },
  orders: { pending: 4, ready: 1, overdue: 1, dueSoon: 1 },
  oldGold: [{ metalCode: 'GOLD', metal: 'Gold', purity: '22K', weightMg: 10000 }],
  lastBackup: null,
};

function installFakeShop(routes) {
  global.fetch = jest.fn(async (url, init = {}) => {
    const path = url.replace('http://shop:3000', '');
    const answer = routes[`${init.method || 'GET'} ${path}`];
    if (!answer) throw new TypeError('Network request failed');
    return { ok: answer.status < 400, status: answer.status, json: async () => answer.body };
  });
}

const baseRoutes = (extra) => ({
  'GET /api/auth/me': ok({ user: priya, expiresAt: '2026-12-27T00:00:00.000Z', computerApproved: false, computerName: null }),
  'GET /health': ok({ status: 'ok', sqliteVersion: '3.54.1', foreignKeys: true }),
  'GET /api/rates/latest': ok({ rates: [], fetchedAt: '2026-11-27T05:00:00.000Z' }),
  ...extra,
});

beforeEach(() => {
  loadServerAddress.mockResolvedValue('http://shop:3000');
  loadSessionToken.mockResolvedValue('saved-token');
  loadRateCache.mockResolvedValue(null);
});
afterEach(() => jest.clearAllMocks());

describe('the phone home screen figures', () => {
  test('shows rates, sales, money, orders, stock and old gold from the shop computer', async () => {
    installFakeShop(baseRoutes({ 'GET /api/dashboard': ok(overview) }));
    await render(<App />);

    expect(await screen.findByLabelText('Gold 22K: Rs. 7,250.50 per g')).toBeTruthy();
    expect(screen.getByText(/Silver 925 has no rate for today \(last: 26 Nov 2026\)/)).toBeTruthy();
    expect(screen.getByLabelText('Sales today: Rs. 41,552.80 (1 invoice)')).toBeTruthy();
    expect(screen.getByLabelText('Sales this month: Rs. 74,652.80 (2 invoices)')).toBeTruthy();
    expect(screen.getByLabelText('Received today: Rs. 8,000.00')).toBeTruthy();
    expect(screen.getByLabelText('Still to receive: Rs. 76,652.80 from 1 customer')).toBeTruthy();
    expect(screen.getByLabelText('In progress: 4')).toBeTruthy();
    expect(screen.getByLabelText('Late: 1')).toBeTruthy();
    expect(screen.getByLabelText('Gold 22K: 10.000 g (2 pieces)')).toBeTruthy();
    expect(screen.getByLabelText('Silver 925: 10.000 g')).toBeTruthy();
    expect(screen.getAllByLabelText('Gold 22K: 10.000 g')).toHaveLength(1);
    expect(screen.queryByText(/profit/i)).toBeNull();
  });

  test('if the figures cannot be read, the reason is explained', async () => {
    installFakeShop(baseRoutes());
    await render(<App />);
    expect(await screen.findByText('Shop figures are shown only while connected to the shop computer.')).toBeTruthy();
  });
});
