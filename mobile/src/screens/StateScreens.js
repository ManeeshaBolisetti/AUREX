import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import PrimaryButton from '../components/PrimaryButton';
import ServerAddressForm from '../components/ServerAddressForm';
import EstimateScreen from './EstimateScreen';
import { colors } from '../theme/colors';

export function LoadingScreen() {
  return (
    <SafeAreaView style={[styles.screen, styles.center]}>
      <ActivityIndicator color={colors.gold} />
    </SafeAreaView>
  );
}

// Shown when the phone has a saved sign-in but cannot reach the shop computer right now. The
// estimate calculator still works here, using the rates saved on the phone.
export function UnreachableScreen({ onRetry, onSignOut }) {
  const [showEstimate, setShowEstimate] = useState(false);
  if (showEstimate) return <EstimateScreen onBack={() => setShowEstimate(false)} />;

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.content}>
        <Text style={styles.heading}>Cannot reach the shop computer</Text>
        <Text style={styles.muted}>Check that you are on the shop Wi-Fi and the shop computer is on, then try again.</Text>
        <PrimaryButton title="Try again" onPress={onRetry} />
        <PrimaryButton title="Estimate calculator (works offline)" variant="secondary" onPress={() => setShowEstimate(true)} />
        <PrimaryButton title="Sign out" variant="secondary" onPress={onSignOut} />
        <Text style={styles.muted}>If the shop computer's address changed, enter the new one:</Text>
        <ServerAddressForm />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  center: { alignItems: 'center', justifyContent: 'center' },
  content: { padding: 20, gap: 16 },
  heading: { color: colors.text, fontSize: 24, fontWeight: '700' },
  muted: { color: colors.mutedText, fontSize: 13, lineHeight: 19 },
});
