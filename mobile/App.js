import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AppNavigator from './src/navigation/AppNavigator';
import { AuthProvider } from './src/context/AuthContext';
import { ServerAddressProvider } from './src/context/ServerAddressContext';

export default function App() {
  return (
    <SafeAreaProvider>
      <ServerAddressProvider>
        <AuthProvider>
          <AppNavigator />
        </AuthProvider>
        <StatusBar style="dark" />
      </ServerAddressProvider>
    </SafeAreaProvider>
  );
}
