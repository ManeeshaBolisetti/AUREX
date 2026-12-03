import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Chip from '../../components/Chip';
import FormField from '../../components/FormField';
import PrimaryButton from '../../components/PrimaryButton';
import { parseGramsToMg } from '../../calc/estimate';
import { DEFAULT_PURITIES } from '../../calc/purities';
import { parseOptionalRupees } from '../../calc/stock';
import { useAuth } from '../../context/AuthContext';
import { useRequestCode } from '../../utils/requestCode';
import { colors } from '../../theme/colors';

const EMPTY = { name: '', gross: '', stone: '', other: '', cost: '' };

// Adds a new piece while connected. The code (for example GLD-000001) is made by the shop
// computer. The photo is added on the next screen.
export default function AddItemScreen({ onBack, onCreated }) {
  const { request } = useAuth();
  const [categories, setCategories] = useState([]);
  const [purities, setPurities] = useState(DEFAULT_PURITIES);
  const [categoryId, setCategoryId] = useState('');
  const [choice, setChoice] = useState('GOLD|22K');
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const code = useRequestCode();

  useEffect(() => {
    let stillNeeded = true;
    Promise.all([request('/api/categories'), request('/api/rates/purities')])
      .then(([categoryAnswer, purityAnswer]) => {
        if (!stillNeeded) return;
        setCategories(categoryAnswer.categories);
        setPurities(purityAnswer.purities);
        setCategoryId((old) => old || (categoryAnswer.categories[0] ? categoryAnswer.categories[0].id : ''));
      })
      .catch((problem) => { if (stillNeeded) setError(problem.message); });
    return () => { stillNeeded = false; };
  }, [request]);

  const changed = (field) => (value) => {
    code.renew();
    setForm((old) => ({ ...old, [field]: value }));
  };

  async function save() {
    setError('');
    const gross = parseGramsToMg(form.gross);
    const stone = form.stone.trim() === '' ? 0 : parseGramsToMg(form.stone);
    const other = form.other.trim() === '' ? 0 : parseGramsToMg(form.other);
    const cost = parseOptionalRupees(form.cost);
    if (!form.name.trim()) return setError('Enter the item name.');
    if (gross === null || gross < 1) return setError('Enter the gross weight in grams, with at most 3 decimals, for example 5.200.');
    if (stone === null || other === null) return setError('Stone weight and other deduction must be grams with at most 3 decimals.');
    if (gross - stone - other < 1) return setError('The net metal weight must be more than zero (gross weight minus stone weight and other deduction).');
    if (cost === null) return setError('Enter the purchase cost in rupees with at most 2 decimals.');

    const [metalCode, purity] = choice.split('|');
    setBusy(true);
    try {
      const answer = await request('/api/items', {
        method: 'POST',
        body: {
          idempotencyKey: code.current(), name: form.name.trim(), categoryId, metalCode, purity,
          grossWeightMg: gross, stoneWeightMg: stone, otherDeductionMg: other, purchaseCostPaise: cost,
        },
      });
      code.renew();
      onCreated(answer.item);
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <PrimaryButton title="Back" variant="secondary" onPress={onBack} />
        <Text style={styles.heading}>Add an item</Text>
        <FormField label="Item name" value={form.name} onChangeText={changed('name')} autoCapitalize="sentences" placeholder="Plain gold ring" />

        <Text style={styles.label}>Category</Text>
        <View style={styles.chips}>
          {categories.map((category) => <Chip key={category.id} label={category.name} selected={category.id === categoryId} onPress={() => { code.renew(); setCategoryId(category.id); }} />)}
        </View>

        <Text style={styles.label}>Metal and purity</Text>
        <View style={styles.chips}>
          {purities.map((item) => {
            const key = `${item.metalCode}|${item.purity}`;
            return <Chip key={key} label={`${item.metalName} ${item.purity}`} selected={key === choice} onPress={() => { code.renew(); setChoice(key); }} />;
          })}
        </View>

        <FormField label="Gross weight (g)" value={form.gross} onChangeText={changed('gross')} keyboardType="decimal-pad" placeholder="5.200" />
        <FormField label="Stone weight (g)" value={form.stone} onChangeText={changed('stone')} keyboardType="decimal-pad" placeholder="0.000" />
        <FormField label="Other deduction (g)" value={form.other} onChangeText={changed('other')} keyboardType="decimal-pad" placeholder="0.000" />
        <FormField label="Purchase cost (Rs.)" value={form.cost} onChangeText={changed('cost')} keyboardType="decimal-pad" placeholder="30000.00" hint="Net metal weight = gross weight minus stone weight minus other deduction." />
        {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
        <PrimaryButton title={busy ? 'Saving...' : 'Save item'} onPress={save} disabled={busy} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, gap: 14 },
  heading: { color: colors.text, fontSize: 26, fontWeight: '700' },
  label: { color: colors.text, fontSize: 13, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  error: { color: colors.danger, fontSize: 13, fontWeight: '600' },
});
