import AsyncStorage from '@react-native-async-storage/async-storage';

const RATES_KEY = 'rateCache';

// The last rates received from the shop computer, kept on the phone so estimates can be worked
// out without a connection. Only rates are kept here: no customers, stock or other records.
// Shape: { rates: [{ metalCode, purity, ratePerGramPaise, effectiveDate, ... }], fetchedAt: ISO text }
export async function loadRateCache() {
  try {
    const text = await AsyncStorage.getItem(RATES_KEY);
    const saved = text ? JSON.parse(text) : null;
    return saved && Array.isArray(saved.rates) ? saved : null;
  } catch {
    return null;
  }
}

export async function saveRateCache(cache) {
  try {
    await AsyncStorage.setItem(RATES_KEY, JSON.stringify(cache));
  } catch {
    // If the phone cannot save, estimates still work for now; the next connection tries again.
  }
}

export async function clearRateCache() {
  try {
    await AsyncStorage.removeItem(RATES_KEY);
  } catch {
    // Nothing was saved.
  }
}
