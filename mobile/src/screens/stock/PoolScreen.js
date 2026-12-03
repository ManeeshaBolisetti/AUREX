import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Chip from '../../components/Chip';
import FormField from '../../components/FormField';
import MovementList from '../../components/MovementList';
import PrimaryButton from '../../components/PrimaryButton';
import { formatGrams, formatRupees, parseGramsToMg } from '../../calc/estimate';
import { parseOptionalRupees } from '../../calc/stock';
import { useAuth } from '../../context/AuthContext';
import { useRequestCode } from '../../utils/requestCode';
import { colors } from '../../theme/colors';

const TYPES = [
  { key: 'add', label: 'Add metal' },
  { key: 'remove', label: 'Remove metal' },
  { key: 'return', label: 'Metal returned' },
];

// Metal tracked only by weight. Adding, removing and returning metal needs a connection; the
// change is saved on the shop computer straight away and is never kept on the phone for later.
export default function PoolScreen({ id, onBack }) {
  const { request } = useAuth();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [type, setType] = useState('add');
  const [form, setForm] = useState({ weight: '', cost: '', reason: '' });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const code = useRequestCode();

  const load = useCallback(async () => {
    try {
      setData(await request(`/api/stock/pools/${id}`));
      setLoadError('');
    } catch (problem) {
      setLoadError(problem.message);
    }
  }, [request, id]);
  useEffect(() => { load(); }, [load]);

  const changed = (field) => (value) => {
    code.renew();
    setForm((old) => ({ ...old, [field]: value }));
  };

  async function save() {
    setError('');
    setMessage('');
    const weight = parseGramsToMg(form.weight);
    const cost = parseOptionalRupees(form.cost);
    if (weight === null || weight < 1) return setError('Enter the weight in grams, more than zero, with at most 3 decimals.');
    if (cost === null) return setError('Enter the cost in rupees with at most 2 decimals.');
    if (!form.reason.trim()) return setError('Enter a reason.');
    setBusy(true);
    try {
      await request(`/api/stock/pools/${id}/movements`, {
        method: 'POST',
        body: {
          idempotencyKey: code.current(),
          expectedVersion: data.pool.version,
          type,
          weightMg: weight,
          ...(type !== 'remove' && cost > 0 ? { costPaise: cost } : {}),
          reason: form.reason.trim(),
        },
      });
      code.renew();
      setForm({ weight: '', cost: '', reason: '' });
      setMessage('Saved.');
      await load();
    } catch (problem) {
      setError(problem.message);
      if (problem.status === 409) await load();
    } finally {
      setBusy(false);
    }
  }

  if (loadError) {
    return <SafeAreaView style={styles.screen} edges={['top']}><View style={styles.content}><PrimaryButton title="Back" variant="secondary" onPress={onBack} /><Text style={styles.error}>{loadError}</Text></View></SafeAreaView>;
  }
  if (!data) return <SafeAreaView style={styles.screen} edges={['top']}><View style={styles.content}><Text style={styles.muted}>Loading...</Text></View></SafeAreaView>;
  const { pool, movements } = data;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <PrimaryButton title="Back" variant="secondary" onPress={onBack} />
        <Text style={styles.heading}>{pool.name}</Text>
        <Text style={styles.muted}>{pool.metalName} {pool.purity}</Text>
        <View style={styles.card}>
          <View style={styles.fact} accessible accessibilityLabel={`Weight: ${formatGrams(pool.weightMg)} g`}><Text style={styles.label}>Weight</Text><Text style={styles.value}>{formatGrams(pool.weightMg)} g</Text></View>
          <View style={styles.fact} accessible accessibilityLabel={`Cost: Rs. ${formatRupees(pool.costPaise)}`}><Text style={styles.label}>Cost</Text><Text style={styles.value}>Rs. {formatRupees(pool.costPaise)}</Text></View>
          <View style={styles.fact} accessible accessibilityLabel={`Average cost per gram: Rs. ${formatRupees(pool.averageCostPerGramPaise)}`}><Text style={styles.label}>Average cost per gram</Text><Text style={styles.value}>Rs. {formatRupees(pool.averageCostPerGramPaise)}</Text></View>
        </View>

        <Text style={styles.subheading}>Change this stock</Text>
        <View style={styles.chips}>
          {TYPES.map((item) => <Chip key={item.key} label={item.label} selected={type === item.key} onPress={() => { code.renew(); setType(item.key); }} />)}
        </View>
        <FormField label="Weight (g)" value={form.weight} onChangeText={changed('weight')} keyboardType="decimal-pad" placeholder="2.500" />
        {type !== 'remove' ? <FormField label="Cost of this metal (Rs.)" value={form.cost} onChangeText={changed('cost')} keyboardType="decimal-pad" hint="Optional." /> : null}
        <FormField label="Reason" value={form.reason} onChangeText={changed('reason')} autoCapitalize="sentences" />
        {message ? <Text style={styles.success}>{message}</Text> : null}
        {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
        <PrimaryButton title={busy ? 'Saving...' : 'Save change'} onPress={save} disabled={busy} />

        <Text style={styles.subheading}>History</Text>
        <MovementList movements={movements} />
        <Text style={styles.muted}>To reverse a change, use the shop computer.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, gap: 14 },
  heading: { color: colors.text, fontSize: 26, fontWeight: '700' },
  subheading: { color: colors.text, fontSize: 16, fontWeight: '700' },
  muted: { color: colors.mutedText, fontSize: 13, lineHeight: 19 },
  card: { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 16, gap: 10 },
  fact: { flexDirection: 'row', justifyContent: 'space-between' },
  label: { color: colors.mutedText, fontSize: 14 },
  value: { color: colors.text, fontSize: 14, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  error: { color: colors.danger, fontSize: 13, fontWeight: '600' },
  success: { color: colors.success, fontSize: 13, fontWeight: '600' },
});
