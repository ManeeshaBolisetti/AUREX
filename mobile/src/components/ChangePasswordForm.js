import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import FormField from './FormField';
import PrimaryButton from './PrimaryButton';
import { useAuth } from '../context/AuthContext';
import { colors } from '../theme/colors';

// "forced" is true when the person must choose a new password before doing anything else.
export default function ChangePasswordForm({ forced = false }) {
  const { changePassword } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError('');
    setDone(false);
    if (next !== again) {
      setError('The two new passwords are not the same.');
      return;
    }
    setBusy(true);
    try {
      await changePassword(current, next);
      setCurrent('');
      setNext('');
      setAgain('');
      setDone(true);
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.form}>
      {forced ? <Text style={styles.intro}>Your password was set by someone else. Choose a new one that only you know.</Text> : null}
      <FormField label="Current password" value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" />
      <FormField label="New password" value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" hint="At least 8 characters." />
      <FormField label="New password again" value={again} onChangeText={setAgain} secureTextEntry autoComplete="new-password" />
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
      {done ? <Text style={styles.success}>Password changed. Your other sign-ins were ended.</Text> : null}
      <PrimaryButton title={busy ? 'Saving...' : 'Change password'} onPress={submit} disabled={busy} />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 14 },
  intro: { color: colors.mutedText, fontSize: 13, lineHeight: 19 },
  error: { color: colors.danger, fontSize: 13, lineHeight: 18 },
  success: { color: colors.success, fontSize: 13, lineHeight: 18 },
});
