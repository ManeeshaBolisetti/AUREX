import { createContext, useContext, useEffect, useState } from 'react';
import { loadServerAddress, saveServerAddress } from '../storage/settings';

const ServerAddressContext = createContext(null);

// Keeps the saved shop-computer address available to every screen.
export function ServerAddressProvider({ children }) {
  const [address, setAddress] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    loadServerAddress()
      .then(setAddress)
      .catch(() => setAddress(''))
      .finally(() => setLoaded(true));
  }, []);

  async function updateAddress(url) {
    await saveServerAddress(url);
    setAddress(url);
  }

  return (
    <ServerAddressContext.Provider value={{ address, loaded, updateAddress }}>
      {children}
    </ServerAddressContext.Provider>
  );
}

export function useServerAddress() {
  const value = useContext(ServerAddressContext);
  if (!value) {
    throw new Error('useServerAddress must be used inside ServerAddressProvider');
  }
  return value;
}
