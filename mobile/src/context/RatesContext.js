import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { clearRateCache, loadRateCache, saveRateCache } from '../storage/rateCache';
import { useAuth } from './AuthContext';

const RatesContext = createContext(null);

const EMPTY = { rates: [], fetchedAt: null, connection: 'unknown' };

// Keeps the last rates from the shop computer on the phone. While the phone is connected they are
// refreshed and saved; when it is not, the saved ones are used. "connection" is 'unknown',
// 'online', 'offline' (shop computer not reachable) or 'failed' (reachable, but refused).
// Signing out forgets the saved rates.
export function RatesProvider({ children }) {
  const { status, user, request } = useAuth();
  const [state, setState] = useState(EMPTY);

  useEffect(() => {
    let stillNeeded = true;
    loadRateCache().then((saved) => {
      if (stillNeeded && saved) setState((old) => (old.fetchedAt ? old : { ...old, rates: saved.rates, fetchedAt: saved.fetchedAt }));
    });
    return () => { stillNeeded = false; };
  }, []);

  useEffect(() => {
    if (status === 'signedOut') {
      clearRateCache();
      setState(EMPTY);
    }
  }, [status]);

  const refresh = useCallback(async () => {
    try {
      const answer = await request('/api/rates/latest');
      const cache = { rates: answer.rates, fetchedAt: answer.fetchedAt };
      await saveRateCache(cache);
      setState({ ...cache, connection: 'online' });
    } catch (error) {
      setState((old) => ({ ...old, connection: error.code === 'NETWORK' ? 'offline' : 'failed' }));
    }
  }, [request]);

  const ready = status === 'signedIn' && !user.mustChangePassword;
  useEffect(() => {
    if (ready) refresh();
  }, [ready, refresh]);

  // While the shop computer cannot be reached the connection is offline by definition.
  const connection = status === 'unreachable' ? 'offline' : state.connection;
  const value = useMemo(() => ({ ...state, connection, refresh }), [state, connection, refresh]);
  return <RatesContext.Provider value={value}>{children}</RatesContext.Provider>;
}

export function useRates() {
  const value = useContext(RatesContext);
  if (!value) throw new Error('useRates must be used inside RatesProvider');
  return value;
}
