import { Linking, StyleSheet, View } from 'react-native';
import PrimaryButton from './PrimaryButton';

// Shown when Android is blocking access to the shop Wi-Fi.
// "onAllow" asks Android again; the second button opens the phone's app settings,
// which is the only way to change the answer after refusing for good.
export default function PermissionHelp({ onAllow, busy }) {
  return (
    <View style={styles.buttons}>
      <PrimaryButton title="Allow access" onPress={onAllow} disabled={busy} />
      <PrimaryButton title="Open phone settings" variant="secondary" onPress={() => Linking.openSettings()} />
    </View>
  );
}

const styles = StyleSheet.create({
  buttons: { gap: 10, marginTop: 14 },
});
