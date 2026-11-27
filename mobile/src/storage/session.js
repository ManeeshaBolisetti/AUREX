import * as SecureStore from 'expo-secure-store';

const SESSION_KEY = 'aurex_session';

// The sign-in token is kept in the phone's secure storage (encrypted by the phone), not in
// ordinary app storage. It is only a token; the password is never saved.
export async function loadSessionToken() {
  try {
    return await SecureStore.getItemAsync(SESSION_KEY);
  } catch {
    return null;
  }
}

export async function saveSessionToken(token) {
  await SecureStore.setItemAsync(SESSION_KEY, token);
}

export async function clearSessionToken() {
  try {
    await SecureStore.deleteItemAsync(SESSION_KEY);
  } catch {
    // Nothing was saved, so there is nothing to remove.
  }
}
