import * as SecureStore from 'expo-secure-store';
import { clearSessionToken, loadSessionToken, saveSessionToken } from '../src/storage/session';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

describe('session storage', () => {
  afterEach(() => jest.resetAllMocks());

  test('saves, loads and clears the sign-in token in secure storage', async () => {
    SecureStore.getItemAsync.mockResolvedValue('the-token');

    await saveSessionToken('the-token');
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('aurex_session', 'the-token');
    expect(await loadSessionToken()).toBe('the-token');
    await clearSessionToken();
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('aurex_session');
  });

  test('a storage problem means "not signed in" instead of a crash', async () => {
    SecureStore.getItemAsync.mockRejectedValue(new Error('keystore unavailable'));
    SecureStore.deleteItemAsync.mockRejectedValue(new Error('keystore unavailable'));

    expect(await loadSessionToken()).toBeNull();
    await expect(clearSessionToken()).resolves.toBeUndefined();
  });
});
