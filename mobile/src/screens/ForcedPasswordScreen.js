import { ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import ChangePasswordForm from '../components/ChangePasswordForm';
import { colors } from '../theme/colors';

// Shown when a person's password was set by someone else: nothing else works until they choose their own.
export default function ForcedPasswordScreen() {
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.heading}>Choose your own password</Text>
        <ChangePasswordForm forced />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, gap: 16 },
  heading: { color: colors.text, fontSize: 26, fontWeight: '700' },
});
