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
const asha = { id: 'c1', name: 'Asha Verma', mobile: '9876543210', address: '12 Gandhi Road', notes: null, registeredOn: '2026-11-27', isActive: true, version: 1, outstandingPaise: 2310000 };
const ravi = { id: 'c2', name: 'Ravi Kumar', mobile: null, address: null, notes: null, registeredOn: '2026-11-26', isActive: true, version: 1, outstandingPaise: 0 };
const profile = {
  customer: asha,
  totals: { invoiceCount: 1, invoicedPaise: 3310000, outstandingPaise: 2310000, advancesReceivedPaise: 500000, orderCount: 1 },
  invoices: [{ id: 'v1', number: 'INV/2026-27/0001', date: '2026-11-26', status: 'issued', totalPaise: 3310000, receivedPaise: 1000000, balancePaise: 2310000 }],
  orders: [{ id: 'o1', number: 'ORD-000001', status: 'in_progress', date: '2026-11-20', expectedDeliveryDate: null }],
  payments: [{ id: 'p1', direction: 'in', purpose: 'advance', method: 'upi', amountPaise: 500000, paidOn: '2026-11-20' }],
  oldGold: [{ id: 'g1', kind: 'exchange', date: '2026-11-26', metal: 'Gold 22K', netWeightMg: 10000, finalValuePaise: 6900000, status: 'received' }],
};
const invoiceRow = { id: 'v1', number: 'INV/2026-27/0001', date: '2026-11-27', status: 'issued', customerId: 'c1', customerName: 'Asha Verma', totalPaise: 4060280, receivedPaise: 1000000, balancePaise: 3060280 };
const invoiceDetail = {
  invoice: {
    ...invoiceRow, customer: { id: 'c1', name: 'Asha Verma', mobile: '9876543210', address: null }, itemsTotalPaise: 4060280, discountPaise: 0, otherChargesPaise: 0, taxAmountPaise: 0,
    exchangeCreditPaise: 0, advanceAppliedPaise: 0, notes: 'Wedding set', createdBy: 'Priya Sharma', cancelReason: null,
  },
  lines: [{ lineNo: 1, code: 'GLD-000001', description: 'Plain ring', metal: 'Gold', purity: '22K', grossWeightMg: 5000, stoneWeightMg: 0, netWeightMg: 5000, ratePerGramPaise: 725050, rateDate: '2026-11-27', metalValuePaise: 3625250, makingMethod: 'percentage', makingRateValue: 1200, makingChargePaise: 435030, lineTotalPaise: 4060280 }],
  payments: [{ id: 'p1', direction: 'in', purpose: 'payment', method: 'upi', amountPaise: 1000000, paidOn: '2026-11-27' }],
};
const estimateRow = { id: 'e1', number: 'EST-000001', date: '2026-11-27', status: 'issued', customerId: null, customerName: null, totalPaise: 2235150 };
const estimateDetail = {
  estimate: { ...estimateRow, itemsTotalPaise: 2235150, discountPaise: 0, notes: null },
  lines: [{ lineNo: 1, description: 'Chain', metal: 'Gold', purity: '22K', weightMg: 3000, ratePerGramPaise: 725050, rateDate: '2026-11-27', metalValuePaise: 2175150, makingMethod: 'per_gram', makingRateValue: 2000, makingChargePaise: 60000, lineTotalPaise: 2235150 }],
};

// A pretend shop computer; no answer means "cannot reach".
function installFakeShop(routes) {
  const calls = [];
  global.fetch = jest.fn(async (url, init = {}) => {
    const path = url.replace('http://shop:3000', '');
    calls.push({ method: init.method || 'GET', path });
    const handler = routes[`${init.method || 'GET'} ${path}`];
    const answer = typeof handler === 'function' ? handler() : handler;
    if (!answer) throw new TypeError('Network request failed');
    return { ok: answer.status < 400, status: answer.status, json: async () => answer.body };
  });
  return calls;
}

const baseRoutes = () => ({
  'GET /api/auth/me': meAnswer,
  'GET /health': ok({ status: 'ok', sqliteVersion: '3.54.1', foreignKeys: true }),
  'GET /api/rates/latest': ok({ rates: [], fetchedAt: '2026-11-27T05:00:00.000Z' }),
  'GET /api/invoices?limit=100': ok({ invoices: [invoiceRow] }),
  'GET /api/invoices/v1': ok(invoiceDetail),
  'GET /api/estimates?limit=100': ok({ estimates: [estimateRow] }),
  'GET /api/estimates/e1': ok(estimateDetail),
  'GET /api/customers?limit=100': ok({ customers: [asha, ravi] }),
  'GET /api/customers/c1': ok(profile),
});

async function openSales() {
  await render(<App />);
  await fireEvent.press(await screen.findByRole('button', { name: /Sales/ }));
  await screen.findByText(/Invoices are made on the shop computer/);
}

beforeEach(() => {
  loadServerAddress.mockResolvedValue('http://shop:3000');
  loadSessionToken.mockResolvedValue('saved-token');
  loadRateCache.mockResolvedValue(null);
});
afterEach(() => jest.clearAllMocks());

describe('invoices on the phone', () => {
  test('lists invoices with what is still owed', async () => {
    installFakeShop(baseRoutes());
    await openSales();

    expect(await screen.findByText('INV/2026-27/0001')).toBeTruthy();
    expect(screen.getByText('Rs. 40,602.80')).toBeTruthy();
    expect(screen.getByText('owes Rs. 30,602.80')).toBeTruthy();
  });

  test('searching sends the text to the shop computer', async () => {
    const calls = installFakeShop({ ...baseRoutes(), 'GET /api/invoices?limit=100&search=ravi': ok({ invoices: [] }) });
    await openSales();
    await fireEvent.changeText(await screen.findByLabelText('Search invoices by number or customer'), 'ravi');

    expect(await screen.findByText('Nothing matches.')).toBeTruthy();
    expect(calls.some((call) => call.path === '/api/invoices?limit=100&search=ravi')).toBe(true);
  });

  test('an invoice shows its lines, rate with date, making charge, totals and payments', async () => {
    installFakeShop(baseRoutes());
    await openSales();
    await fireEvent.press(await screen.findByRole('button', { name: 'Open INV/2026-27/0001' }));

    expect(await screen.findByLabelText('Line 1: GLD-000001 Plain ring, total Rs. 40,602.80')).toBeTruthy();
    expect(screen.getByText(/Rate Rs\. 7,250\.50 per g \(dated 27 Nov 2026\) = Rs\. 36,252\.50/)).toBeTruthy();
    expect(screen.getByText('Making Rs. 4,350.30 (12.00% of metal value)')).toBeTruthy();
    expect(screen.getByLabelText('Invoice total: Rs. 40,602.80')).toBeTruthy();
    expect(screen.getByLabelText('Balance due: Rs. 30,602.80')).toBeTruthy();
    expect(screen.getByLabelText('Payment (27 Nov 2026, UPI): Rs. 10,000.00')).toBeTruthy();
    expect(screen.getByText(/open this invoice on the shop computer/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('INV/2026-27/0001')).toBeTruthy();
  });

  test('without a connection the invoices are not shown and the reason is explained', async () => {
    installFakeShop({ 'GET /api/auth/me': meAnswer });
    await render(<App />);
    await fireEvent.press(await screen.findByRole('button', { name: /Sales/ }));
    expect(await screen.findByText(/No connection to the shop computer\. Invoices are only shown while connected/)).toBeTruthy();
  });
});

describe('payments on the phone', () => {
  const owing = { totalPaise: 7875750, customers: [{ customerId: 'c1', name: 'Asha Verma', mobile: '9876543210', invoiceCount: 2, balancePaise: 7250500, oldestInvoiceDate: '2026-11-20' }] };
  const payments = [
    { id: 'p2', direction: 'out', purpose: 'refund', method: 'cash', amountPaise: 200000, paidOn: '2026-11-27', customerName: 'Asha Verma', supplierName: null, supplierId: null, invoiceNumber: 'INV/2026-27/0001', orderNumber: null, reversesPaymentId: null, reversedByPaymentId: null },
    { id: 'p1', direction: 'in', purpose: 'advance', method: 'upi', amountPaise: 500000, paidOn: '2026-11-26', customerName: 'Asha Verma', supplierName: null, supplierId: null, invoiceNumber: null, orderNumber: 'ORD-000001', reversesPaymentId: null, reversedByPaymentId: 'p9' },
  ];

  test('shows who owes and the latest payments, with reversed ones marked', async () => {
    installFakeShop({ ...baseRoutes(), 'GET /api/payments/outstanding': ok(owing), 'GET /api/payments?limit=50': ok({ payments }) });
    await openSales();
    await fireEvent.press(screen.getByRole('button', { name: 'Payments' }));

    expect(await screen.findByLabelText('Total still to be received: Rs. 78,757.50')).toBeTruthy();
    expect(screen.getByLabelText('Asha Verma owes Rs. 72,505.00')).toBeTruthy();
    expect(screen.getByLabelText('Refund -Rs. 2,000.00 on 27 Nov 2026')).toBeTruthy();
    expect(screen.getByText('Advance (reversed)')).toBeTruthy();
  });

  test('without a connection the payments are not shown and the reason is explained', async () => {
    installFakeShop({ ...baseRoutes() });
    await openSales();
    await fireEvent.press(screen.getByRole('button', { name: 'Payments' }));
    expect(await screen.findByText(/No connection to the shop computer\. Payments are only shown while connected/)).toBeTruthy();
  });
});

describe('orders on the phone', () => {
  const orderRow = { id: 'o1', number: 'ORD-000001', customerId: 'c1', customerName: 'Asha Verma', status: 'in_progress', date: '2026-11-27', expectedDeliveryDate: '2026-12-20', itemCount: 2, quotedPaise: 5400000 };
  const orderDetail = {
    order: { ...orderRow, customerMobile: '9876543210', cancelReason: null, notes: 'Wedding', createdBy: 'Priya Sharma', deliveredOn: null, advanceTakenPaise: 500000, advanceAvailablePaise: 500000, version: 2 },
    items: [
      { id: 'i1', lineNo: 1, description: 'Bridal necklace', metal: 'Gold', purity: '22K', expectedWeightMg: 5000, priceType: 'fixed', amountPaise: 3700000, billed: false },
      { id: 'i2', lineNo: 2, description: 'Pair of earrings', metal: 'Gold', purity: '22K', expectedWeightMg: 2000, priceType: 'estimated', amountPaise: 1700000, billed: true },
    ],
    history: [{ id: 'h1', from: null, to: 'new', note: 'Order booked', at: '2026-11-27T05:00:00.000Z', by: 'Priya Sharma' }, { id: 'h2', from: 'new', to: 'in_progress', note: null, at: '2026-11-28T05:00:00.000Z', by: 'Priya Sharma' }],
    invoices: [{ id: 'v1', number: 'INV/2026-27/0001', status: 'issued', totalPaise: 3700000, balancePaise: 3200000 }],
  };
  const routes = () => ({ ...baseRoutes(), 'GET /api/orders?group=pending&limit=100': ok({ orders: [orderRow] }), 'GET /api/orders/o1': ok(orderDetail) });

  test('pending orders are listed and one opens with items, advance, invoices and history', async () => {
    installFakeShop(routes());
    await openSales();
    await fireEvent.press(screen.getByRole('button', { name: 'Orders' }));

    expect(await screen.findByText('ORD-000001')).toBeTruthy();
    expect(screen.getByText('Rs. 54,000.00')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Open ORD-000001' }));

    expect(await screen.findByLabelText('Advance held: Rs. 5,000.00')).toBeTruthy();
    expect(screen.getByLabelText('Item 1: Bridal necklace, Fixed: Rs. 37,000.00')).toBeTruthy();
    expect(screen.getByLabelText('Item 2: Pair of earrings, Estimated: Rs. 17,000.00')).toBeTruthy();
    expect(screen.getByText('Pair of earrings (invoiced)')).toBeTruthy();
    expect(screen.getByLabelText('INV/2026-27/0001: Rs. 37,000.00')).toBeTruthy();
    expect(screen.getByText(/28 Nov 2026: In progress/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('ORD-000001')).toBeTruthy();
  });

  test('the completed list is asked for separately, and searching sends the text', async () => {
    const calls = installFakeShop({
      ...routes(),
      'GET /api/orders?group=completed&limit=100': ok({ orders: [{ ...orderRow, id: 'o2', number: 'ORD-000002', status: 'delivered' }] }),
      'GET /api/orders?group=pending&limit=100&search=zzz': ok({ orders: [] }),
    });
    await openSales();
    await fireEvent.press(screen.getByRole('button', { name: 'Orders' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Completed' }));
    expect(await screen.findByText('ORD-000002')).toBeTruthy();
    expect(calls.some((call) => call.path === '/api/orders?group=completed&limit=100')).toBe(true);

    await fireEvent.press(screen.getByRole('button', { name: 'Pending' }));
    await fireEvent.changeText(await screen.findByLabelText('Search orders by number or customer'), 'zzz');
    expect(await screen.findByText('Nothing matches.')).toBeTruthy();
  });

  test('without a connection the orders are not shown and the reason is explained', async () => {
    installFakeShop({ ...baseRoutes() });
    await openSales();
    await fireEvent.press(screen.getByRole('button', { name: 'Orders' }));
    expect(await screen.findByText(/No connection to the shop computer\. Orders are only shown while connected/)).toBeTruthy();
  });
});

describe('estimates and customers on the phone', () => {
  test('an estimate is shown as a quote with its lines', async () => {
    installFakeShop(baseRoutes());
    await openSales();
    await fireEvent.press(screen.getByRole('button', { name: 'Estimates' }));

    expect(await screen.findByText('EST-000001')).toBeTruthy();
    expect(screen.getByText(/Walk-in/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Open EST-000001' }));
    expect(await screen.findByText(/A quote only: it changes no stock/)).toBeTruthy();
    expect(screen.getByText('Making Rs. 600.00 (Rs. 20.00 per gram)')).toBeTruthy();
    expect(screen.getByLabelText('Estimate total: Rs. 22,351.50')).toBeTruthy();
  });

  test('customers are listed and a customer opens with the account', async () => {
    installFakeShop(baseRoutes());
    await openSales();
    await fireEvent.press(screen.getByRole('button', { name: 'Customers' }));

    expect(await screen.findByText('Asha Verma')).toBeTruthy();
    expect(screen.getByText('Rs. 23,100.00')).toBeTruthy();
    expect(screen.getByText('No mobile number')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Open Asha Verma' }));

    expect(await screen.findByLabelText('Still to pay: Rs. 23,100.00')).toBeTruthy();
    expect(screen.getByLabelText('Mobile: 9876543210')).toBeTruthy();
    expect(screen.getByLabelText('INV/2026-27/0001 (26 Nov 2026): Rs. 33,100.00, owes Rs. 23,100.00')).toBeTruthy();
    expect(screen.getByLabelText('ORD-000001 (20 Nov 2026): in progress')).toBeTruthy();
    expect(screen.getByLabelText('Advance (20 Nov 2026): Rs. 5,000.00')).toBeTruthy();
    expect(screen.getByLabelText('Exchanged: Gold 22K, 10.000 g (26 Nov 2026): Rs. 69,000.00')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('Ravi Kumar')).toBeTruthy();
  });

  test('searching customers sends the text', async () => {
    const calls = installFakeShop({ ...baseRoutes(), 'GET /api/customers?limit=100&search=zzz': ok({ customers: [] }) });
    await openSales();
    await fireEvent.press(screen.getByRole('button', { name: 'Customers' }));
    await fireEvent.changeText(await screen.findByLabelText('Search by name or mobile number'), 'zzz');

    expect(await screen.findByText('No customer matches.')).toBeTruthy();
    expect(calls.some((call) => call.path === '/api/customers?limit=100&search=zzz')).toBe(true);
  });
});
