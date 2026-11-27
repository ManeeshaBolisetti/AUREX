import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import FormField from '../components/FormField';
import PermissionHelp from '../components/PermissionHelp';
import PrimaryButton from '../components/PrimaryButton';
import { needsLocalNetworkPermission, requestLocalNetworkAccess } from '../api/localNetwork';
import { useAuth } from '../context/AuthContext';
import { useServerAddress } from '../context/ServerAddressContext';
import { colors } from '../theme/colors';

export default function LoginScreen({ navigation }) {
  const { login, notice } = useAuth();
  const { address } = useServerAddress();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [needsPermission, setNeedsPermission] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError('');
    setNeedsPermission(false);
    setBusy(true);
    try {
      await login(username.trim(), password);
    } catch (problem) {
      setError(problem.message);
      setPassword('');
      // Android 17 and later block the shop Wi-Fi until the app is allowed; offer to fix that.
      if (problem.code === 'NETWORK') setNeedsPermission(await needsLocalNetworkPermission());
      setBusy(false);
    }
  }

  async function allowAccessAndRetry() {
    await requestLocalNetworkAccess();
    setNeedsPermission(false);
    setError('Now try signing in again.');
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.brand}>AUREX</Text>
        <Text style={styles.heading}>Sign in</Text>
        {notice ? <Text style={styles.notice}>{notice}</Text> : null}

        <FormField label="Username" value={username} onChangeText={setUsername} autoComplete="username" />
        <FormField label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
        {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
        {needsPermission ? <PermissionHelp onAllow={allowAccessAndRetry} busy={busy} /> : null}

        <PrimaryButton title={busy ? 'Signing in...' : 'Sign in'} onPress={submit} disabled={busy || !address} />

        <View style={styles.address}>
          <Text style={styles.muted}>
            {address ? `Shop computer: ${address}` : 'The shop computer address is not set yet.'}
          </Text>
          <PrimaryButton
            title={address ? 'Change shop computer address' : 'Set shop computer address'}
            variant="secondary"
            onPress={() => navigation.navigate('ServerAddress')}
          />
        </View>
        <Text style={styles.muted}>Forgot your password? Ask a colleague to reset it on the shop computer.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, gap: 16 },
  brand: { color: colors.goldDark, fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  heading: { color: colors.text, fontSize: 26, fontWeight: '700' },
  notice: { color: colors.goldDark, backgroundColor: colors.goldLight, padding: 12, borderRadius: 8, fontSize: 13, lineHeight: 19 },
  error: { color: colors.danger, fontSize: 13, lineHeight: 18 },
  address: { gap: 10, marginTop: 8 },
  muted: { color: colors.mutedText, fontSize: 12, lineHeight: 18 },
});
