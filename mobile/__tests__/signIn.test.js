import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import App from '../App';
import { loadServerAddress } from '../src/storage/settings';
import { clearSessionToken, loadSessionToken, saveSessionToken } from '../src/storage/session';

jest.mock('../src/storage/settings', () => ({
  loadServerAddress: jest.fn(),
  saveServerAddress: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../src/storage/session', () => ({
  loadSessionToken: jest.fn(),
  saveSessionToken: jest.fn().mockResolvedValue(undefined),
  clearSessionToken: jest.fn().mockResolvedValue(undefined),
}));

const priya = { id: 'u1', username: 'priya', displayName: 'Priya Sharma', mustChangePassword: false };
const ok = (body) => ({ status: 200, body });
const fail = (status, error, code) => ({ status, body: { error, ...(code ? { code } : {}) } });

// A pretend shop computer. "routes" maps "METHOD /path" to an answer (or a function giving one).
function installFakeShop(routes) {
  const calls = [];
  global.fetch = jest.fn(async (url, init = {}) => {
    const method = init.method || 'GET';
    const path = url.replace('http://shop:3000', '');
    const call = { method, path, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers };
    calls.push(call);
    const handler = routes[`${method} ${path}`];
    const answer = typeof handler === 'function' ? handler(call) : handler;
    if (!answer) throw new TypeError('Network request failed');
    return { ok: answer.status < 400, status: answer.status, json: async () => answer.body };
  });
  return { calls, count: (method, path) => calls.filter((call) => call.method === method && call.path === path).length };
}

const healthy = ok({ status: 'ok', sqliteVersion: '3.54.1', foreignKeys: true });
const meAnswer = (user = priya) => ok({ user, expiresAt: '2026-12-27T00:00:00.000Z', computerApproved: false, computerName: null });

async function openApp() {
  await render(<App />);
}

async function typeInto(label, text) {
  await fireEvent.changeText(await screen.findByLabelText(label), text);
}

describe('phone sign-in', () => {
  beforeEach(() => {
    loadServerAddress.mockResolvedValue('http://shop:3000');
    loadSessionToken.mockResolvedValue(null);
  });
  afterEach(() => jest.clearAllMocks());

  test('someone who is not signed in sees the sign-in screen and the shop address', async () => {
    const shop = installFakeShop({});
    await openApp();

    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(await screen.findByText('Shop computer: http://shop:3000')).toBeTruthy();
    expect(shop.calls).toHaveLength(0);
  });

  test('a correct sign-in saves the token securely and shows the home screen', async () => {
    const shop = installFakeShop({
      'POST /api/auth/login': ok({ token: 'phone-token', user: priya, computerApproved: false }),
      'GET /health': healthy,
    });
    await openApp();
    await typeInto('Username', 'priya');
    await typeInto('Password', 'correct horse');
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Signed in as Priya Sharma.')).toBeTruthy();
    expect(saveSessionToken).toHaveBeenCalledWith('phone-token');
    const login = shop.calls.find((call) => call.path === '/api/auth/login');
    expect(login.body).toEqual({ username: 'priya', password: 'correct horse' });
    expect(login.headers['X-Client']).toBe('mobile');
  });

  test('a wrong password shows the message and clears the password', async () => {
    installFakeShop({ 'POST /api/auth/login': fail(401, 'Wrong username or password.') });
    await openApp();
    await typeInto('Username', 'priya');
    await typeInto('Password', 'not right');
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Wrong username or password.')).toBeTruthy();
    expect(screen.getByLabelText('Password').props.value).toBe('');
    expect(saveSessionToken).not.toHaveBeenCalled();
  });

  test('a locked account shows how long to wait', async () => {
    installFakeShop({ 'POST /api/auth/login': fail(429, 'Too many wrong attempts. Try again in 5 minutes.') });
    await openApp();
    await typeInto('Username', 'priya');
    await typeInto('Password', 'whatever');
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Too many wrong attempts. Try again in 5 minutes.')).toBeTruthy();
  });

  test('without a shop computer address, signing in is switched off and the address can be set', async () => {
    loadServerAddress.mockResolvedValue('');
    installFakeShop({});
    await openApp();

    expect(await screen.findByText('The shop computer address is not set yet.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Set shop computer address' }));
    expect(await screen.findByLabelText('Shop computer address')).toBeTruthy();
  });
});

describe('keeping the phone signed in', () => {
  beforeEach(() => {
    loadServerAddress.mockResolvedValue('http://shop:3000');
  });
  afterEach(() => jest.clearAllMocks());

  test('a saved sign-in is restored when the app opens', async () => {
    loadSessionToken.mockResolvedValue('saved-token');
    const shop = installFakeShop({ 'GET /api/auth/me': meAnswer(), 'GET /health': healthy });
    await openApp();

    expect(await screen.findByText('Signed in as Priya Sharma.')).toBeTruthy();
    expect(shop.calls[0].headers.Authorization).toBe('Bearer saved-token');
  });

  test('an ended saved sign-in returns to the sign-in screen with an explanation', async () => {
    loadSessionToken.mockResolvedValue('old-token');
    installFakeShop({ 'GET /api/auth/me': fail(401, 'Please sign in.', 'SIGN_IN_REQUIRED') });
    await openApp();

    expect(await screen.findByText('Your session ended. Please sign in again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
  });

  test('if the shop computer cannot be reached, the person can try again', async () => {
    loadSessionToken.mockResolvedValue('saved-token');
    let up = false;
    installFakeShop({
      'GET /api/auth/me': () => (up ? meAnswer() : null),
      'GET /health': healthy,
    });
    await openApp();

    expect(await screen.findByText('Cannot reach the shop computer')).toBeTruthy();
    up = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Signed in as Priya Sharma.')).toBeTruthy();
  });

  test('signing out tells the shop computer and forgets the token', async () => {
    loadSessionToken.mockResolvedValue('saved-token');
    const shop = installFakeShop({
      'GET /api/auth/me': meAnswer(),
      'GET /health': healthy,
      'POST /api/auth/logout': ok({ ok: true }),
    });
    await openApp();
    await fireEvent.press(await screen.findByText('Settings'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(clearSessionToken).toHaveBeenCalled();
    expect(shop.count('POST', '/api/auth/logout')).toBe(1);
  });

  test('signing out works even when the shop computer cannot be reached', async () => {
    loadSessionToken.mockResolvedValue('saved-token');
    let up = true;
    installFakeShop({
      'GET /api/auth/me': () => (up ? meAnswer() : null),
      'GET /health': healthy,
      'POST /api/auth/logout': () => (up ? ok({ ok: true }) : null),
    });
    await openApp();
    await fireEvent.press(await screen.findByText('Settings'));
    up = false;
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));

    await waitFor(() => expect(clearSessionToken).toHaveBeenCalled());
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy();
  });
});

describe('choosing your own password', () => {
  beforeEach(() => {
    loadServerAddress.mockResolvedValue('http://shop:3000');
    loadSessionToken.mockResolvedValue('saved-token');
  });
  afterEach(() => jest.clearAllMocks());

  test('a person whose password was set by someone else must choose a new one first', async () => {
    let mustChange = true;
    const shop = installFakeShop({
      'GET /api/auth/me': () => meAnswer({ ...priya, mustChangePassword: mustChange }),
      'GET /health': healthy,
      'POST /api/auth/change-password': () => { mustChange = false; return ok({ ok: true }); },
    });
    await openApp();

    expect(await screen.findByText('Choose your own password')).toBeTruthy();
    expect(screen.queryByText('Settings')).toBeNull();

    await typeInto('Current password', 'temporary pass');
    await typeInto('New password', 'my own new pass');
    await typeInto('New password again', 'something else');
    await fireEvent.press(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('The two new passwords are not the same.')).toBeTruthy();
    expect(shop.count('POST', '/api/auth/change-password')).toBe(0);

    await typeInto('New password again', 'my own new pass');
    await fireEvent.press(screen.getByRole('button', { name: 'Change password' }));

    expect(await screen.findByText('Signed in as Priya Sharma.')).toBeTruthy();
    expect(shop.calls.find((call) => call.path === '/api/auth/change-password').body).toEqual({
      currentPassword: 'temporary pass',
      newPassword: 'my own new pass',
    });
  });

  test('the shop computer\'s reason is shown when the change is refused', async () => {
    installFakeShop({
      'GET /api/auth/me': meAnswer({ ...priya, mustChangePassword: true }),
      'POST /api/auth/change-password': fail(400, 'The current password is wrong.'),
    });
    await openApp();
    await typeInto('Current password', 'wrong');
    await typeInto('New password', 'my own new pass');
    await typeInto('New password again', 'my own new pass');
    await fireEvent.press(await screen.findByRole('button', { name: 'Change password' }));

    expect(await screen.findByText('The current password is wrong.')).toBeTruthy();
    await act(async () => {});
  });
});
