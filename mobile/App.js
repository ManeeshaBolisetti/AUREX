import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AppNavigator from './src/navigation/AppNavigator';
import { ServerAddressProvider } from './src/context/ServerAddressContext';

export default function App() {
  return (
    <SafeAreaProvider>
      <ServerAddressProvider>
        <AppNavigator />
        <StatusBar style="dark" />
      </ServerAddressProvider>
    </SafeAreaProvider>
  );
}
