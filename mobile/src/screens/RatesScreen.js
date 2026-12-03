import { useCallback, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import Chip from '../components/Chip';
import FormField from '../components/FormField';
import PrimaryButton from '../components/PrimaryButton';
import RatesBanner from '../components/RatesBanner';
import { formatDate, formatRupees, parseRupeesToPaise } from '../calc/estimate';
import { purityChoices } from '../calc/purities';
import { useAuth } from '../context/AuthContext';
import { useRates } from '../context/RatesContext';
import { newRequestCode } from '../utils/requestCode';
import { colors } from '../theme/colors';

function todayText() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// Current rates, and a form to enter a new one. Entering a rate needs a connection: it is saved on
// the shop computer straight away and is never kept on the phone for later.
export default function RatesScreen() {
  const { request } = useAuth();
  const { rates, fetchedAt, connection, refresh } = useRates();
  const choices = useMemo(() => purityChoices(rates), [rates]);

  const [selectedKey, setSelectedKey] = useState('GOLD|22K');
  const [rate, setRate] = useState('');
  const [date, setDate] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const requestCode = useRef(newRequestCode());

  // Any change to the form means it is a different request, so it gets a new code.
  const changed = (setter) => (value) => {
    requestCode.current = newRequestCode();
    setter(value);
  };

  async function save() {
    setError('');
    setMessage('');
    const paise = parseRupeesToPaise(rate);
    if (paise === null || paise < 1) {
      setError('Enter the rate in rupees per gram, with at most 2 decimals, for example 7250.50.');
      return;
    }
    const [metalCode, purity] = selectedKey.split('|');
    setBusy(true);
    try {
      const answer = await request('/api/rates', {
        method: 'POST',
        body: {
          idempotencyKey: requestCode.current,
          metalCode,
          purity,
          ratePerGramPaise: paise,
          effectiveDate: date.trim() || undefined,
        },
      });
      const saved = answer.rate;
      setMessage(`Saved: ${saved.metalName} ${saved.purity} = Rs. ${formatRupees(saved.ratePerGramPaise)} per gram, dated ${formatDate(saved.effectiveDate)}.`);
      requestCode.current = newRequestCode();
      setRate('');
      await refresh();
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  const today = todayText();
  const online = connection === 'online';

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.heading}>Rates</Text>
        <Text style={styles.muted}>The rate per gram for each metal and purity. If today's rate is not entered, the last rate stays in use and its date is shown.</Text>
        <RatesBanner connection={connection} fetchedAt={fetchedAt} />

        <View style={styles.card}>
          {choices.map((choice) => (
            <View key={choice.key} style={styles.row} accessible accessibilityLabel={`${choice.label}: ${choice.saved ? `Rs. ${formatRupees(choice.saved.ratePerGramPaise)} per gram, dated ${formatDate(choice.saved.effectiveDate)}` : 'no rate yet'}`}>
              <View style={styles.rowMain}>
                <Text style={styles.rowTitle}>{choice.label}</Text>
                {choice.saved ? (
                  <Text style={choice.saved.effectiveDate === today ? styles.today : styles.notToday}>
                    {choice.saved.effectiveDate === today ? `Today's rate (${formatDate(choice.saved.effectiveDate)})` : `Today's rate not entered. Last rate: ${formatDate(choice.saved.effectiveDate)}`}
                  </Text>
                ) : (
                  <Text style={styles.notToday}>No rate yet</Text>
                )}
              </View>
              <Text style={styles.rowValue}>{choice.saved ? `Rs. ${formatRupees(choice.saved.ratePerGramPaise)}` : '-'}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.subheading}>Enter a new rate</Text>
        {online ? (
          <View style={styles.form}>
            <View style={styles.chips}>
              {choices.map((choice) => (
                <Chip key={choice.key} label={choice.label} selected={choice.key === selectedKey} onPress={() => changed(setSelectedKey)(choice.key)} />
              ))}
            </View>
            <FormField label="Rate per gram (Rs.)" value={rate} onChangeText={changed(setRate)} keyboardType="decimal-pad" placeholder="7250.50" />
            <FormField label="Date (optional)" value={date} onChangeText={changed(setDate)} placeholder={`Leave empty for today (${today})`} hint="Use the form 2026-11-27. A rate cannot be dated in the future." />
            {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
            {message ? <Text style={styles.success}>{message}</Text> : null}
            <PrimaryButton title={busy ? 'Saving...' : 'Save rate'} onPress={save} disabled={busy} />
          </View>
        ) : (
          <Text style={styles.muted}>Connect to the shop computer to enter a rate. Rates are never saved on this phone for later.</Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

// The Rates tab: the screen, plus a refresh of the saved rates each time the tab is shown.
export function RatesTab() {
  const { refresh } = useRates();
  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));
  return <RatesScreen />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, gap: 14 },
  heading: { color: colors.text, fontSize: 26, fontWeight: '700' },
  subheading: { color: colors.text, fontSize: 18, fontWeight: '700', marginTop: 6 },
  muted: { color: colors.mutedText, fontSize: 13, lineHeight: 19 },
  card: { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
  rowMain: { flexShrink: 1, gap: 3 },
  rowTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  rowValue: { color: colors.text, fontSize: 15, fontWeight: '700' },
  today: { color: colors.success, fontSize: 12 },
  notToday: { color: colors.goldDark, fontSize: 12 },
  form: { gap: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  error: { color: colors.danger, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  success: { color: colors.success, fontSize: 13, lineHeight: 19, fontWeight: '600' },
});
