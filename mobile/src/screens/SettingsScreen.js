import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import ChangePasswordForm from '../components/ChangePasswordForm';
import PrimaryButton from '../components/PrimaryButton';
import ServerAddressForm from '../components/ServerAddressForm';
import { useAuth } from '../context/AuthContext';
import { colors } from '../theme/colors';

export default function SettingsScreen() {
  const { user, logout } = useAuth();

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.heading}>Settings</Text>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Account</Text>
          <Text style={styles.muted}>Signed in as {user.displayName} ({user.username}).</Text>
          <PrimaryButton title="Sign out" variant="secondary" onPress={logout} />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Change password</Text>
          <ChangePasswordForm />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Shop computer</Text>
          <ServerAddressForm />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, gap: 16 },
  heading: { color: colors.text, fontSize: 26, fontWeight: '700' },
  section: {
    gap: 12,
    padding: 16,
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
  },
  sectionTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  muted: { color: colors.mutedText, fontSize: 13, lineHeight: 19 },
});
