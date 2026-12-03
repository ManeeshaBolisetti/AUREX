import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AppNavigator from './src/navigation/AppNavigator';
import { AuthProvider } from './src/context/AuthContext';
import { RatesProvider } from './src/context/RatesContext';
import { ServerAddressProvider } from './src/context/ServerAddressContext';

export default function App() {
  return (
    <SafeAreaProvider>
      <ServerAddressProvider>
        <AuthProvider>
          <RatesProvider>
            <AppNavigator />
          </RatesProvider>
        </AuthProvider>
        <StatusBar style="dark" />
      </ServerAddressProvider>
    </SafeAreaProvider>
  );
}
