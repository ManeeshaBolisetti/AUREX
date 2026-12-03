import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import PrimaryButton from '../components/PrimaryButton';
import PermissionHelp from '../components/PermissionHelp';
import ShopFigures from '../components/ShopFigures';
import StatusCard from '../components/StatusCard';
import { checkShopConnection } from '../api/shopConnection';
import { requestLocalNetworkAccess } from '../api/localNetwork';
import { useAuth } from '../context/AuthContext';
import { useServerAddress } from '../context/ServerAddressContext';
import { colors } from '../theme/colors';

export default function HomeScreen({ navigation }) {
  const { address, loaded } = useServerAddress();
  const { user } = useAuth();
  const [state, setState] = useState({ kind: 'checking', message: '', checkedAt: null, needsPermission: false });

  const runCheck = useCallback(async () => {
    if (!address) {
      setState({ kind: 'notSet', message: 'Open Settings and enter the shop computer address.', checkedAt: null, needsPermission: false });
      return;
    }
    setState((old) => ({ ...old, kind: 'checking', message: `Contacting ${address} ...`, needsPermission: false }));
    const result = await checkShopConnection(address);
    setState({
      kind: result.connected ? 'connected' : 'failed',
      message: result.connected
        ? 'The shop computer and its database are working.'
        : result.message,
      checkedAt: new Date(),
      needsPermission: Boolean(result.needsPermission),
    });
  }, [address]);

  async function allowAccess() {
    await requestLocalNetworkAccess();
    runCheck();
  }

  // Check each time this screen is shown, once the saved address has loaded.
  useFocusEffect(
    useCallback(() => {
      if (loaded) runCheck();
    }, [loaded, runCheck])
  );

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.brand}>AUREX</Text>
        <Text style={styles.heading}>Shop Manager</Text>
        <Text style={styles.subheading}>Signed in as {user.displayName}.</Text>

        <StatusCard kind={state.kind} title="Shop computer" message={state.message}>
          {state.needsPermission && <PermissionHelp onAllow={allowAccess} busy={state.kind === 'checking'} />}
        </StatusCard>

        {state.checkedAt && (
          <Text style={styles.checked}>Last checked: {state.checkedAt.toLocaleTimeString()}</Text>
        )}

        <View style={styles.buttons}>
          <PrimaryButton title="Check again" onPress={runCheck} disabled={state.kind === 'checking'} />
          {state.kind === 'notSet' || state.kind === 'failed' ? (
            <PrimaryButton title="Open Settings" onPress={() => navigation.navigate('Settings')} />
          ) : null}
        </View>

        {state.kind === 'connected' ? <ShopFigures /> : null}

        <Text style={styles.note}>
          Records and stock are not saved on this phone. They appear only while connected to the shop computer. Orders, invoices, payments and staff are managed on the shop computer.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, gap: 14 },
  brand: { color: colors.goldDark, fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  heading: { color: colors.text, fontSize: 26, fontWeight: '700' },
  subheading: { color: colors.mutedText, fontSize: 13, lineHeight: 19 },
  checked: { color: colors.mutedText, fontSize: 12 },
  buttons: { gap: 10 },
  note: { color: colors.mutedText, fontSize: 12, lineHeight: 18 },
});
