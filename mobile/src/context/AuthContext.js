import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../api/client';
import { clearSessionToken, loadSessionToken, saveSessionToken } from '../storage/session';
import { useServerAddress } from './ServerAddressContext';

const AuthContext = createContext(null);

const SIGNED_OUT = { status: 'signedOut', user: null, token: null, notice: '' };

// Keeps track of who is signed in. status is 'loading', 'signedOut', 'signedIn' or 'unreachable'.
export function AuthProvider({ children }) {
  const { address, loaded } = useServerAddress();
  const [state, setState] = useState({ ...SIGNED_OUT, status: 'loading' });
  // Changing this number makes the check below run again ("Try again").
  const [attempt, setAttempt] = useState(0);

  const signedOut = useCallback(async (notice = '') => {
    await clearSessionToken();
    setState({ ...SIGNED_OUT, notice });
  }, []);

  // When the app opens, check the saved sign-in with the shop computer.
  useEffect(() => {
    if (!loaded) return undefined;
    let stillNeeded = true;

    async function restore() {
      const token = await loadSessionToken();
      if (!token || !address) {
        if (stillNeeded) setState(SIGNED_OUT);
        return;
      }
      try {
        const me = await apiRequest(address, '/api/auth/me', { token });
        if (stillNeeded) setState({ status: 'signedIn', user: me.user, token, notice: '' });
      } catch (error) {
        if (!stillNeeded) return;
        if (error.code === 'NETWORK') setState({ status: 'unreachable', user: null, token, notice: '' });
        else setState({ ...SIGNED_OUT, notice: error.status === 401 ? 'Your session ended. Please sign in again.' : '' });
      }
    }
    restore();
    return () => { stillNeeded = false; };
  }, [loaded, address, attempt]);

  const login = useCallback(async (username, password) => {
    if (!address) throw new Error('Set the shop computer address first.');
    const result = await apiRequest(address, '/api/auth/login', { method: 'POST', body: { username, password } });
    await saveSessionToken(result.token);
    setState({ status: 'signedIn', user: result.user, token: result.token, notice: '' });
  }, [address]);

  const logout = useCallback(async () => {
    try {
      await apiRequest(address, '/api/auth/logout', { method: 'POST', token: state.token });
    } catch {
      // Even if the shop computer cannot be reached, this phone forgets the sign-in.
    }
    await signedOut();
  }, [address, state.token, signedOut]);

  // For pages that load private information: adds the sign-in and notices when it has ended.
  const request = useCallback(async (path, options = {}) => {
    try {
      return await apiRequest(address, path, { ...options, token: state.token });
    } catch (error) {
      if (error.status === 401 && error.code === 'SIGN_IN_REQUIRED') {
        await signedOut('Your session ended. Please sign in again.');
      }
      throw error;
    }
  }, [address, state.token, signedOut]);

  const changePassword = useCallback(async (currentPassword, newPassword) => {
    await request('/api/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } });
    const me = await request('/api/auth/me');
    setState((old) => ({ ...old, user: me.user }));
  }, [request]);

  const retry = useCallback(() => {
    setState((old) => ({ ...old, status: 'loading' }));
    setAttempt((number) => number + 1);
  }, []);

  const value = useMemo(
    () => ({ ...state, login, logout, request, changePassword, retry }),
    [state, login, logout, request, changePassword, retry],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
