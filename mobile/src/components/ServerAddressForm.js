import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import FormField from './FormField';
import PrimaryButton from './PrimaryButton';
import PermissionHelp from './PermissionHelp';
import StatusCard from './StatusCard';
import { checkShopConnection } from '../api/shopConnection';
import { requestLocalNetworkAccess } from '../api/localNetwork';
import { normalizeServerAddress } from '../api/serverAddress';
import { useServerAddress } from '../context/ServerAddressContext';
import { colors } from '../theme/colors';

// Where the phone looks for the shop computer, with a button to save and test it.
export default function ServerAddressForm() {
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
    <View style={styles.form}>
      <FormField
        label="Shop computer address"
        value={text}
        onChangeText={setText}
        placeholder="192.168.1.20:3000"
        keyboardType="url"
        hint="Use the shop computer's Wi-Fi address and port 3000. On the Android emulator on the same PC, use 10.0.2.2:3000."
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}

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
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 16 },
  error: { color: colors.danger, fontSize: 13, lineHeight: 18 },
});
