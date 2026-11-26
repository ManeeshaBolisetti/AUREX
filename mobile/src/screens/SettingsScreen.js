import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import PrimaryButton from '../components/PrimaryButton';
import PermissionHelp from '../components/PermissionHelp';
import StatusCard from '../components/StatusCard';
import { checkShopConnection } from '../api/shopConnection';
import { requestLocalNetworkAccess } from '../api/localNetwork';
import { normalizeServerAddress } from '../api/serverAddress';
import { useServerAddress } from '../context/ServerAddressContext';
import { colors } from '../theme/colors';

export default function SettingsScreen() {
  const { address, updateAddress } = useServerAddress();
  const [text, setText] = useState(address);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  // Show the saved address once it has loaded from the phone.
  useEffect(() => {
    setText(address);
  }, [address]);

  async function saveAndTest() {
    setError('');
    setResult(null);

    const parsed = normalizeServerAddress(text);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }

    setBusy(true);
    try {
      await updateAddress(parsed.url);
      setText(parsed.url);
      setResult(await checkShopConnection(parsed.url));
    } catch {
      setError('Could not save the address on this phone. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function allowAccessAndRetest() {
    setBusy(true);
    try {
      await requestLocalNetworkAccess();
      setResult(await checkShopConnection(address));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.heading}>Settings</Text>

        <View style={styles.field}>
          <Text style={styles.label}>Shop computer address</Text>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            placeholder="192.168.1.20:3000"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
          <Text style={styles.hint}>
            Use the shop computer's Wi-Fi address and port 3000. On the Android emulator on the same PC, use 10.0.2.2:3000.
          </Text>
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </View>

        <PrimaryButton title={busy ? 'Testing...' : 'Save and test'} onPress={saveAndTest} disabled={busy} />

        {result && (
          <StatusCard
            kind={result.connected ? 'connected' : 'failed'}
            title="Connection test"
            message={result.connected ? 'Saved. The shop computer and its database are working.' : `Saved, but the test failed. ${result.message}`}
          >
            {result.needsPermission && <PermissionHelp onAllow={allowAccessAndRetest} busy={busy} />}
          </StatusCard>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, gap: 16 },
  heading: { color: colors.text, fontSize: 26, fontWeight: '700' },
  field: { gap: 8 },
  label: { color: colors.text, fontSize: 13, fontWeight: '600' },
  input: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: colors.text,
  },
  hint: { color: colors.mutedText, fontSize: 12, lineHeight: 18 },
  error: { color: colors.danger, fontSize: 13, lineHeight: 18 },
});
