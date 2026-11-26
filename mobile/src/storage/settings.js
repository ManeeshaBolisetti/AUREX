import AsyncStorage from '@react-native-async-storage/async-storage';

const SERVER_ADDRESS_KEY = 'serverAddress';

export async function loadServerAddress() {
  return (await AsyncStorage.getItem(SERVER_ADDRESS_KEY)) || '';
}

export async function saveServerAddress(url) {
  await AsyncStorage.setItem(SERVER_ADDRESS_KEY, url);
}
