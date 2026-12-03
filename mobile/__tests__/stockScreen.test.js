import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { act } from 'react';
import App from '../App';
import { loadServerAddress } from '../src/storage/settings';
import { loadSessionToken } from '../src/storage/session';
import { loadRateCache } from '../src/storage/rateCache';

const camera = require('expo-camera');
const ImagePicker = require('expo-image-picker');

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
const ratesAnswer = ok({ rates: [], fetchedAt: '2026-11-27T05:00:00.000Z' });

const ring = {
  id: 'i1', code: 'GLD-000001', barcode: 'GLD-000001', name: 'Plain ring', categoryId: 'c1', category: 'Ring', metalCode: 'GOLD', metalName: 'Gold', purity: '22K',
  grossWeightMg: 5200, stoneWeightMg: 200, otherDeductionMg: 0, netWeightMg: 5000, purchaseCostPaise: 3000000, purchaseDate: null,
  status: 'available', notes: null, hasPhoto: false, version: 1, createdAt: '2026-11-27T05:00:00.000Z', createdBy: 'Priya Sharma',
};
const addMovement = { id: 'm1', type: 'add', weightChangeMg: 5000, costChangePaise: 3000000, reason: 'New item added', createdAt: '2026-11-27T05:00:00.000Z', createdBy: 'Priya Sharma', reversedByMovementId: null };
const pool = { id: 'p1', name: 'Gold 22K bulk', poolType: 'bulk', metalCode: 'GOLD', metalName: 'Gold', purity: '22K', weightMg: 10000, version: 3, costPaise: 7000000, averageCostPerGramPaise: 700000 };

// A pretend shop computer; no answer means "cannot reach". Every request is recorded in "calls".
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

const baseRoutes = () => ({
  'GET /api/auth/me': meAnswer,
  'GET /health': healthy,
  'GET /api/rates/latest': ratesAnswer,
  'GET /api/items?status=available&limit=100': ok({ items: [ring] }),
  'GET /api/stock/pools': ok({ pools: [pool] }),
  'GET /api/categories': ok({ categories: [{ id: 'c1', name: 'Ring' }, { id: 'c2', name: 'Chain' }] }),
  'GET /api/rates/purities': ok({ purities: [{ metalCode: 'GOLD', metalName: 'Gold', purity: '22K' }, { metalCode: 'SILVER', metalName: 'Silver', purity: '925' }] }),
  'GET /api/items/i1': ok({ item: ring, movements: [addMovement] }),
});

async function openStock() {
  await render(<App />);
  await fireEvent.press(await screen.findByRole('button', { name: /Stock/ }));
  await screen.findByText(/Shown while connected/);
}

async function type(label, text) {
  await fireEvent.changeText(await screen.findByLabelText(label), text);
}

beforeEach(() => {
  loadServerAddress.mockResolvedValue('http://shop:3000');
  loadSessionToken.mockResolvedValue('saved-token');
  loadRateCache.mockResolvedValue(null);
  camera.__state.permission = { granted: true };
});
afterEach(() => jest.clearAllMocks());

describe('stock tab', () => {
  test('lists the items in stock and the metal pools', async () => {
    installFakeShop(baseRoutes());
    await openStock();

    expect(await screen.findByText('GLD-000001  Plain ring')).toBeTruthy();
    expect(screen.getByText('5.000 g')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Metal pools' }));
    expect(await screen.findByText('Gold 22K bulk')).toBeTruthy();
    expect(screen.getByText('10.000 g')).toBeTruthy();
  });

  test('searching sends the text to the shop computer', async () => {
    const calls = installFakeShop({ ...baseRoutes(), 'GET /api/items?status=available&limit=100&search=chain': ok({ items: [] }) });
    await openStock();
    await type('Search by name or code', 'chain');

    expect(await screen.findByText('No items in stock match.')).toBeTruthy();
    expect(calls.some((call) => call.path === '/api/items?status=available&limit=100&search=chain')).toBe(true);
  });

  test('without a connection the stock is not shown and the reason is explained', async () => {
    installFakeShop({ 'GET /api/auth/me': meAnswer, 'GET /health': healthy });
    await openStock();
    expect(await screen.findByText(/No connection to the shop computer\. Stock is only shown while connected/)).toBeTruthy();
  });

  test('an item shows its details and history', async () => {
    installFakeShop(baseRoutes());
    await openStock();
    await fireEvent.press(await screen.findByRole('button', { name: 'Open GLD-000001' }));

    expect(await screen.findByText('Plain ring (In stock)')).toBeTruthy();
    expect(screen.getByLabelText('Net metal weight: 5.000 g')).toBeTruthy();
    expect(screen.getByLabelText('Purchase cost: Rs. 30,000.00')).toBeTruthy();
    expect(screen.getByLabelText('Added +5.000 g')).toBeTruthy();
    expect(screen.getByText('No photo yet.')).toBeTruthy();
  });

  test('removing an item needs a reason and sends the version it was looking at', async () => {
    const calls = installFakeShop({ ...baseRoutes(), 'POST /api/items/i1/remove': { status: 201, body: { replayed: false } } });
    await openStock();
    await fireEvent.press(await screen.findByRole('button', { name: 'Open GLD-000001' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove from stock' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter a reason.')).toBeTruthy();
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0);

    await type('Reason', 'Damaged');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved.')).toBeTruthy();
    const post = calls.find((call) => call.method === 'POST');
    expect(post.body).toMatchObject({ expectedVersion: 1, reason: 'Damaged' });
    expect(post.body.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  });

  test('correcting weights sends milligrams and paise', async () => {
    const calls = installFakeShop({ ...baseRoutes(), 'POST /api/items/i1/adjust': { status: 201, body: { replayed: false } } });
    await openStock();
    await fireEvent.press(await screen.findByRole('button', { name: 'Open GLD-000001' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Correct weights or cost' }));
    expect((await screen.findByLabelText('Gross weight (g)')).props.value).toBe('5.200');
    await type('Gross weight (g)', '5.7');
    await type('Reason', 'Re-weighed');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    await screen.findByText('Saved.');
    expect(calls.find((call) => call.method === 'POST').body).toMatchObject({ grossWeightMg: 5700, stoneWeightMg: 200, otherDeductionMg: 0, purchaseCostPaise: 3000000, expectedVersion: 1 });
  });

  test('an out-of-date item is refused with the reason shown', async () => {
    installFakeShop({ ...baseRoutes(), 'POST /api/items/i1/remove': { status: 409, body: { error: 'Someone else changed this item. Check it and try again.', code: 'ITEM_CHANGED' } } });
    await openStock();
    await fireEvent.press(await screen.findByRole('button', { name: 'Open GLD-000001' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove from stock' }));
    await type('Reason', 'Damaged');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Someone else changed this item. Check it and try again.')).toBeTruthy();
  });

  test('adding an item sends the weights and cost and opens the new item', async () => {
    const calls = installFakeShop({ ...baseRoutes(), 'POST /api/items': { status: 201, body: { replayed: false, item: ring } } });
    await openStock();
    await fireEvent.press(await screen.findByRole('button', { name: 'Add item' }));
    await type('Item name', 'Plain ring');
    await type('Gross weight (g)', '5.2');
    await type('Stone weight (g)', '0.2');
    await type('Purchase cost (Rs.)', '30000');
    await fireEvent.press(screen.getByRole('button', { name: 'Save item' }));

    expect(await screen.findByText('Plain ring (In stock)')).toBeTruthy();
    const post = calls.find((call) => call.method === 'POST' && call.path === '/api/items');
    expect(post.body).toMatchObject({ name: 'Plain ring', categoryId: 'c1', metalCode: 'GOLD', purity: '22K', grossWeightMg: 5200, stoneWeightMg: 200, otherDeductionMg: 0, purchaseCostPaise: 3000000 });
  });

  test('a net weight of zero or a bad weight is not sent', async () => {
    const calls = installFakeShop(baseRoutes());
    await openStock();
    await fireEvent.press(await screen.findByRole('button', { name: 'Add item' }));
    await type('Item name', 'Ring');
    await type('Gross weight (g)', '1');
    await type('Stone weight (g)', '1');
    await fireEvent.press(screen.getByRole('button', { name: 'Save item' }));
    expect(await screen.findByText(/net metal weight must be more than zero/)).toBeTruthy();

    await type('Stone weight (g)', '0');
    await type('Gross weight (g)', '1.2345');
    await fireEvent.press(screen.getByRole('button', { name: 'Save item' }));
    expect(await screen.findByText(/at most 3 decimals/)).toBeTruthy();
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0);
  });
});

describe('scanning and photos', () => {
  test('a scanned barcode opens the item', async () => {
    installFakeShop({ ...baseRoutes(), 'GET /api/items/by-code/GLD-000001': ok({ item: ring }) });
    await openStock();
    await fireEvent.press(await screen.findByRole('button', { name: 'Scan barcode' }));
    await screen.findByTestId('camera');
    expect(camera.__state.lastProps.barcodeScannerSettings).toEqual({ barcodeTypes: ['code128'] });

    await act(async () => { await camera.__state.lastProps.onBarcodeScanned({ data: 'GLD-000001' }); });
    expect(await screen.findByText('Plain ring (In stock)')).toBeTruthy();
  });

  test('an unknown barcode is explained and scanning can continue', async () => {
    installFakeShop({
      ...baseRoutes(),
      'GET /api/items/by-code/NOPE': { status: 404, body: { error: 'No item has the code "NOPE".' } },
      'GET /api/items/by-code/GLD-000001': ok({ item: ring }),
    });
    await openStock();
    await fireEvent.press(await screen.findByRole('button', { name: 'Scan barcode' }));
    await screen.findByTestId('camera');
    await act(async () => { await camera.__state.lastProps.onBarcodeScanned({ data: 'NOPE' }); });

    expect(await screen.findByText('No item has the code "NOPE".')).toBeTruthy();
    await act(async () => { await camera.__state.lastProps.onBarcodeScanned({ data: 'GLD-000001' }); });
    expect(await screen.findByText('Plain ring (In stock)')).toBeTruthy();
  });

  test('without camera permission the person is asked, and can go back', async () => {
    camera.__state.permission = { granted: false };
    installFakeShop(baseRoutes());
    await openStock();
    await fireEvent.press(await screen.findByRole('button', { name: 'Scan barcode' }));

    await fireEvent.press(await screen.findByRole('button', { name: 'Allow the camera' }));
    expect(camera.__state.requestPermission).toHaveBeenCalled();
    expect(screen.queryByTestId('camera')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText(/Shown while connected/)).toBeTruthy();
  });

  test('a photo taken with the camera is sent with the current version', async () => {
    ImagePicker.launchCameraAsync.mockResolvedValue({ canceled: false, assets: [{ base64: 'iVBORw==', mimeType: 'image/png' }] });
    const calls = installFakeShop({ ...baseRoutes(), 'POST /api/items/i1/photo': { status: 201, body: { item: { ...ring, hasPhoto: true, version: 2 } } } });
    await openStock();
    await fireEvent.press(await screen.findByRole('button', { name: 'Open GLD-000001' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Take photo' }));

    expect(await screen.findByText('Photo saved.')).toBeTruthy();
    expect(calls.find((call) => call.method === 'POST').body).toEqual({ expectedVersion: 1, contentType: 'image/png', dataBase64: 'iVBORw==' });
    expect(ImagePicker.launchCameraAsync).toHaveBeenCalledWith(expect.objectContaining({ base64: true, quality: 0.5 }));
  });

  test('cancelling the camera, or refusing its permission, saves nothing', async () => {
    const calls = installFakeShop(baseRoutes());
    await openStock();
    await fireEvent.press(await screen.findByRole('button', { name: 'Open GLD-000001' }));

    ImagePicker.launchCameraAsync.mockResolvedValue({ canceled: true, assets: null });
    await fireEvent.press(await screen.findByRole('button', { name: 'Take photo' }));
    ImagePicker.requestMediaLibraryPermissionsAsync.mockResolvedValueOnce({ granted: false });
    await fireEvent.press(screen.getByRole('button', { name: 'Choose photo' }));

    expect(await screen.findByText('Allow access to your photos to choose one.')).toBeTruthy();
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0);
  });
});

describe('metal pools on the phone', () => {
  test('adding metal sends milligrams and cost, and removing sends no cost', async () => {
    const calls = installFakeShop({ ...baseRoutes(), 'GET /api/stock/pools/p1': ok({ pool, movements: [] }), 'POST /api/stock/pools/p1/movements': { status: 201, body: { replayed: false } } });
    await openStock();
    await fireEvent.press(await screen.findByRole('button', { name: 'Metal pools' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Open Gold 22K bulk' }));

    expect(await screen.findByLabelText('Average cost per gram: Rs. 7,000.00')).toBeTruthy();
    await type('Weight (g)', '2.5');
    await type('Cost of this metal (Rs.)', '17500');
    await type('Reason', 'Bought');
    await fireEvent.press(screen.getByRole('button', { name: 'Save change' }));
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(calls.find((call) => call.method === 'POST').body).toMatchObject({ type: 'add', weightMg: 2500, costPaise: 1750000, expectedVersion: 3, reason: 'Bought' });

    await fireEvent.press(screen.getByRole('button', { name: 'Remove metal' }));
    expect(screen.queryByLabelText('Cost of this metal (Rs.)')).toBeNull();
    await type('Weight (g)', '1');
    await type('Reason', 'Melted');
    await fireEvent.press(screen.getByRole('button', { name: 'Save change' }));
    await waitFor(() => expect(calls.filter((call) => call.method === 'POST')).toHaveLength(2));
    expect(calls.filter((call) => call.method === 'POST')[1].body).not.toHaveProperty('costPaise');
  });
});
