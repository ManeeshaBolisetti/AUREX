import { useCallback, useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import FormField from '../../components/FormField';
import MovementList from '../../components/MovementList';
import PrimaryButton from '../../components/PrimaryButton';
import { formatDate, formatGrams, formatRupees, parseGramsToMg } from '../../calc/estimate';
import { STATUS_NAMES, parseOptionalRupees } from '../../calc/stock';
import { useAuth } from '../../context/AuthContext';
import { useServerAddress } from '../../context/ServerAddressContext';
import { useRequestCode } from '../../utils/requestCode';
import { colors } from '../../theme/colors';

const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

function Fact({ label, value }) {
  return (
    <View style={styles.fact} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  );
}

// One piece of jewellery: details, photo, and the stock changes the phone may make while
// connected (correct weights or cost, remove, return, photo). Details and reversals are changed
// on the shop computer.
export default function ItemScreen({ id, onBack }) {
  const { request, token } = useAuth();
  const { address } = useServerAddress();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [action, setAction] = useState(null);
  const [form, setForm] = useState({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const code = useRequestCode();

  const load = useCallback(async () => {
    try {
      setData(await request(`/api/items/${id}`));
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

  if (loadError) {
    return (
      <SafeAreaView style={styles.screen} edges={['top']}>
        <View style={styles.content}>
          <PrimaryButton title="Back" variant="secondary" onPress={onBack} />
          <Text style={styles.error}>{loadError}</Text>
        </View>
      </SafeAreaView>
    );
  }
  if (!data) return <SafeAreaView style={styles.screen} edges={['top']}><View style={styles.content}><Text style={styles.muted}>Loading...</Text></View></SafeAreaView>;

  const { item, movements } = data;

  function open(kind) {
    code.renew();
    setError('');
    setMessage('');
    setAction(kind);
    if (kind === 'adjust') setForm({ gross: formatGrams(item.grossWeightMg), stone: formatGrams(item.stoneWeightMg), other: formatGrams(item.otherDeductionMg), cost: formatRupees(item.purchaseCostPaise).replace(/,/g, ''), reason: '' });
    else setForm({ reason: '' });
  }

  async function submit() {
    setError('');
    if (!form.reason || !form.reason.trim()) return setError('Enter a reason.');
    const base = { idempotencyKey: code.current(), expectedVersion: item.version, reason: form.reason.trim() };
    let body = base;
    if (action === 'adjust') {
      const gross = parseGramsToMg(form.gross);
      const stone = parseGramsToMg(form.stone);
      const other = parseGramsToMg(form.other);
      const cost = parseOptionalRupees(form.cost);
      if (gross === null || stone === null || other === null) return setError('Weights must be grams with at most 3 decimals.');
      if (cost === null) return setError('Enter the cost in rupees with at most 2 decimals.');
      body = { ...base, grossWeightMg: gross, stoneWeightMg: stone, otherDeductionMg: other, purchaseCostPaise: cost };
    }
    setBusy(true);
    try {
      await request(`/api/items/${id}/${action}`, { method: 'POST', body });
      code.renew();
      setAction(null);
      setMessage('Saved.');
      await load();
    } catch (problem) {
      setError(problem.message);
      if (problem.status === 409) await load();
    } finally {
      setBusy(false);
    }
  }

  async function takePhoto(fromCamera) {
    setError('');
    setMessage('');
    const permission = fromCamera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return setError(fromCamera ? 'Allow the camera to take a photo.' : 'Allow access to your photos to choose one.');
    const options = { mediaTypes: ['images'], quality: 0.5, base64: true };
    const result = fromCamera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    if (result.canceled || !result.assets || result.assets.length === 0) return undefined;
    const asset = result.assets[0];
    if (!asset.base64) return setError('That picture could not be read.');
    if (asset.base64.length * 0.75 > MAX_PHOTO_BYTES) return setError('The photo is too large (4 MB at most).');
    setBusy(true);
    try {
      await request(`/api/items/${id}/photo`, { method: 'POST', body: { expectedVersion: item.version, contentType: asset.mimeType === 'image/png' ? 'image/png' : 'image/jpeg', dataBase64: asset.base64 } });
      setMessage('Photo saved.');
      await load();
    } catch (problem) {
      setError(problem.message);
      if (problem.status === 409) await load();
    } finally {
      setBusy(false);
    }
    return undefined;
  }

  const title = { adjust: 'Correct weights or cost', remove: 'Remove from stock', return: 'Customer returned the item' }[action];

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <PrimaryButton title="Back" variant="secondary" onPress={onBack} />
        <Text style={styles.heading}>{item.code}</Text>
        <Text style={styles.subheading}>{item.name} ({STATUS_NAMES[item.status]})</Text>

        {item.hasPhoto ? (
          <Image
            accessibilityLabel={`Photo of ${item.name}`}
            style={styles.photo}
            source={{ uri: `${address}/api/items/${id}/photo?v=${item.version}`, headers: { Authorization: `Bearer ${token}` } }}
          />
        ) : <Text style={styles.muted}>No photo yet.</Text>}
        <View style={styles.buttons}>
          <PrimaryButton title="Take photo" variant="secondary" onPress={() => takePhoto(true)} disabled={busy} />
          <PrimaryButton title="Choose photo" variant="secondary" onPress={() => takePhoto(false)} disabled={busy} />
        </View>

        <View style={styles.card}>
          <Fact label="Category" value={item.category} />
          <Fact label="Metal and purity" value={`${item.metalName} ${item.purity}`} />
          <Fact label="Gross weight" value={`${formatGrams(item.grossWeightMg)} g`} />
          <Fact label="Stone weight" value={`${formatGrams(item.stoneWeightMg)} g`} />
          <Fact label="Other deduction" value={`${formatGrams(item.otherDeductionMg)} g`} />
          <Fact label="Net metal weight" value={`${formatGrams(item.netWeightMg)} g`} />
          <Fact label="Purchase cost" value={`Rs. ${formatRupees(item.purchaseCostPaise)}`} />
          <Fact label="Purchase date" value={item.purchaseDate ? formatDate(item.purchaseDate) : '-'} />
          {item.notes ? <Fact label="Notes" value={item.notes} /> : null}
        </View>

        {message ? <Text style={styles.success}>{message}</Text> : null}
        {error && !action ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}

        {!action ? (
          <View style={styles.buttons}>
            {item.status === 'available' ? <PrimaryButton title="Correct weights or cost" onPress={() => open('adjust')} /> : null}
            {item.status === 'available' ? <PrimaryButton title="Remove from stock" variant="secondary" onPress={() => open('remove')} /> : null}
            {item.status === 'sold' ? <PrimaryButton title="Customer returned it" onPress={() => open('return')} /> : null}
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={styles.subheading}>{title}</Text>
            {action === 'adjust' ? (
              <>
                <FormField label="Gross weight (g)" value={form.gross} onChangeText={changed('gross')} keyboardType="decimal-pad" />
                <FormField label="Stone weight (g)" value={form.stone} onChangeText={changed('stone')} keyboardType="decimal-pad" />
                <FormField label="Other deduction (g)" value={form.other} onChangeText={changed('other')} keyboardType="decimal-pad" />
                <FormField label="Purchase cost (Rs.)" value={form.cost} onChangeText={changed('cost')} keyboardType="decimal-pad" />
              </>
            ) : null}
            <FormField label="Reason" value={form.reason} onChangeText={changed('reason')} autoCapitalize="sentences" hint="Kept in the history and the audit record." />
            {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
            <PrimaryButton title={busy ? 'Saving...' : 'Save'} onPress={submit} disabled={busy} />
            <PrimaryButton title="Cancel" variant="secondary" onPress={() => setAction(null)} />
          </View>
        )}

        <Text style={styles.subheading}>History</Text>
        <MovementList movements={movements} />
        <Text style={styles.muted}>To change the name or category, or to reverse a change, use the shop computer.</Text>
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
  photo: { width: '100%', height: 220, borderRadius: 12, backgroundColor: colors.border },
  buttons: { gap: 10 },
  card: { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 16, gap: 12 },
  fact: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  factLabel: { color: colors.mutedText, fontSize: 14 },
  factValue: { color: colors.text, fontSize: 14, flexShrink: 1, textAlign: 'right' },
  error: { color: colors.danger, fontSize: 13, fontWeight: '600' },
  success: { color: colors.success, fontSize: 13, fontWeight: '600' },
});
