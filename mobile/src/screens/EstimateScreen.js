import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import FormField from '../components/FormField';
import PrimaryButton from '../components/PrimaryButton';
import Chip from '../components/Chip';
import RatesBanner from '../components/RatesBanner';
import { calculateEstimate, formatDate, formatGrams, formatRupees } from '../calc/estimate';
import { purityChoices } from '../calc/purities';
import { useRates } from '../context/RatesContext';
import { colors } from '../theme/colors';

const DISCOUNT_KINDS = [
  { key: 'none', label: 'No discount' },
  { key: 'amount', label: 'Amount (Rs.)' },
  { key: 'percent', label: 'Percent (%)' },
];

function Line({ label, value, strong }) {
  return (
    <View style={styles.line} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={[styles.lineLabel, strong && styles.strong]}>{label}</Text>
      <Text style={[styles.lineValue, strong && styles.strong]}>{value}</Text>
    </View>
  );
}

// The estimate calculator. It works without a connection (using the last saved rates) and never
// saves anything: closing the screen or app forgets the estimate. "onBack" is given when the
// screen is opened from the "cannot reach the shop computer" page.
export default function EstimateScreen({ onBack }) {
  const { rates, fetchedAt, connection } = useRates();
  const choices = useMemo(() => purityChoices(rates), [rates]);

  const [selectedKey, setSelectedKey] = useState(choices[1].key);
  const [weight, setWeight] = useState('');
  const [enteredRate, setEnteredRate] = useState('');
  const [making, setMaking] = useState('');
  const [discountKind, setDiscountKind] = useState('none');
  const [discount, setDiscount] = useState('');
  const [outcome, setOutcome] = useState(null);

  const selected = choices.find((choice) => choice.key === selectedKey) || choices[0];

  function calculate() {
    setOutcome(calculateEstimate({
      weightText: weight,
      enteredRateText: enteredRate,
      saved: selected.saved,
      makingPercentText: making,
      discountKind,
      discountText: discount,
    }));
  }

  function clearAll() {
    setWeight('');
    setEnteredRate('');
    setMaking('');
    setDiscountKind('none');
    setDiscount('');
    setOutcome(null);
  }

  const errors = outcome && !outcome.ok ? outcome.errors : {};
  const result = outcome && outcome.ok ? outcome.result : null;
  const savedHint = selected.saved
    ? `Leave empty to use the saved rate: Rs. ${formatRupees(selected.saved.ratePerGramPaise)} per gram, dated ${formatDate(selected.saved.effectiveDate)}. Check that it is still correct.`
    : 'There is no saved rate for this purity, so you must enter one.';

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {onBack ? <PrimaryButton title="Back" variant="secondary" onPress={onBack} /> : null}
        <Text style={styles.heading}>Estimate</Text>
        <Text style={styles.muted}>Works out one item. Nothing is saved.</Text>
        <RatesBanner connection={connection} fetchedAt={fetchedAt} />

        <Text style={styles.label}>Metal and purity</Text>
        <View style={styles.chips}>
          {choices.map((choice) => (
            <Chip key={choice.key} label={choice.label} selected={choice.key === selected.key} onPress={() => { setSelectedKey(choice.key); setOutcome(null); }} />
          ))}
        </View>

        <FormField label="Metal weight (grams)" value={weight} onChangeText={setWeight} keyboardType="decimal-pad" placeholder="12.500" error={errors.weight} />
        <FormField label="Rate per gram (Rs.)" value={enteredRate} onChangeText={setEnteredRate} keyboardType="decimal-pad" placeholder="Optional" error={errors.rate} hint={savedHint} />
        <FormField label="Making charge (% of metal value)" value={making} onChangeText={setMaking} keyboardType="decimal-pad" placeholder="Optional, e.g. 12" error={errors.making} />

        <Text style={styles.label}>Discount</Text>
        <View style={styles.chips}>
          {DISCOUNT_KINDS.map((kind) => (
            <Chip key={kind.key} label={kind.label} selected={discountKind === kind.key} onPress={() => setDiscountKind(kind.key)} />
          ))}
        </View>
        {discountKind !== 'none' ? (
          <FormField label={discountKind === 'amount' ? 'Discount amount (Rs.)' : 'Discount (%)'} value={discount} onChangeText={setDiscount} keyboardType="decimal-pad" error={errors.discount} />
        ) : null}

        <PrimaryButton title="Calculate" onPress={calculate} />
        <PrimaryButton title="Clear" variant="secondary" onPress={clearAll} />

        {result ? (
          <View style={styles.result} accessibilityLabel="Estimate breakdown">
            <Line label="Metal weight" value={`${formatGrams(result.weightMg)} g`} />
            <Line
              label={result.rateSource === 'entered' ? 'Rate (entered)' : `Rate (saved, ${formatDate(result.rateDate)})`}
              value={`Rs. ${formatRupees(result.ratePaise)} / g`}
            />
            <Line label="Metal value" value={`Rs. ${formatRupees(result.metalValue)}`} />
            <Line label={`Making charge (${(result.makingBp / 100).toFixed(2)}%)`} value={`Rs. ${formatRupees(result.makingCharge)}`} />
            <Line label="Subtotal" value={`Rs. ${formatRupees(result.subtotal)}`} />
            {result.discount > 0 ? <Line label="Discount" value={`- Rs. ${formatRupees(result.discount)}`} /> : null}
            <Line label="Estimate total" value={`Rs. ${formatRupees(result.total)}`} strong />
            <Text style={styles.muted}>Tax is not included. This estimate is not saved and is not an invoice.</Text>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

// The Estimate tab: the calculator, plus a refresh of the saved rates each time the tab is shown.
export function EstimateTab() {
  const { refresh } = useRates();
  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));
  return <EstimateScreen />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, gap: 14 },
  heading: { color: colors.text, fontSize: 26, fontWeight: '700' },
  muted: { color: colors.mutedText, fontSize: 13, lineHeight: 19 },
  label: { color: colors.text, fontSize: 13, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  result: { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 16, gap: 10 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  lineLabel: { color: colors.mutedText, fontSize: 14, flexShrink: 1 },
  lineValue: { color: colors.text, fontSize: 14 },
  strong: { color: colors.text, fontWeight: '700', fontSize: 16 },
});
