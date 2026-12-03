import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import Chip from '../../components/Chip';
import FormField from '../../components/FormField';
import PrimaryButton from '../../components/PrimaryButton';
import { formatGrams, formatRupees } from '../../calc/estimate';
import { STATUS_NAMES } from '../../calc/stock';
import { useAuth } from '../../context/AuthContext';
import { colors } from '../../theme/colors';
import AddItemScreen from './AddItemScreen';
import ItemScreen from './ItemScreen';
import PoolScreen from './PoolScreen';
import ScanScreen from './ScanScreen';

// The Stock tab: find pieces by name, typed code or barcode scan, add pieces, and change weighed
// metal pools. Everything is read from the shop computer while connected; nothing is kept here.
export default function StockScreen() {
  const [screen, setScreen] = useState({ name: 'list' });
  const back = () => setScreen({ name: 'list' });

  if (screen.name === 'scan') return <ScanScreen onBack={back} onFound={(item) => setScreen({ name: 'item', id: item.id })} />;
  if (screen.name === 'add') return <AddItemScreen onBack={back} onCreated={(item) => setScreen({ name: 'item', id: item.id })} />;
  if (screen.name === 'item') return <ItemScreen id={screen.id} onBack={back} />;
  if (screen.name === 'pool') return <PoolScreen id={screen.id} onBack={() => setScreen({ name: 'list', tab: 'pools' })} />;
  return <StockList initialTab={screen.tab} onOpen={setScreen} />;
}

function StockList({ initialTab, onOpen }) {
  const { request } = useAuth();
  const [tab, setTab] = useState(initialTab || 'items');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState(null);
  const [pools, setPools] = useState(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  // Refresh each time the tab is shown.
  useFocusEffect(useCallback(() => { setReload((number) => number + 1); }, []));

  useEffect(() => {
    let stillNeeded = true;
    const query = new URLSearchParams({ status: 'available', limit: '100' });
    if (search.trim()) query.set('search', search.trim());
    Promise.all([request(`/api/items?${query}`), request('/api/stock/pools')])
      .then(([itemAnswer, poolAnswer]) => {
        if (!stillNeeded) return;
        setItems(itemAnswer.items);
        setPools(poolAnswer.pools);
        setError('');
      })
      .catch((problem) => { if (stillNeeded) setError(problem.code === 'NETWORK' ? 'No connection to the shop computer. Stock is only shown while connected.' : problem.message); });
    return () => { stillNeeded = false; };
  }, [request, search, reload]);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.heading}>Stock</Text>
        <Text style={styles.muted}>Shown while connected to the shop computer. Nothing is saved on this phone.</Text>
        {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}

        <View style={styles.chips}>
          <Chip label="Items" selected={tab === 'items'} onPress={() => setTab('items')} />
          <Chip label="Metal pools" selected={tab === 'pools'} onPress={() => setTab('pools')} />
        </View>

        {tab === 'items' ? (
          <>
            <FormField label="Search by name or code" value={search} onChangeText={setSearch} placeholder="ring or GLD-000001" />
            <View style={styles.buttons}>
              <PrimaryButton title="Scan barcode" onPress={() => onOpen({ name: 'scan' })} />
              <PrimaryButton title="Add item" variant="secondary" onPress={() => onOpen({ name: 'add' })} />
            </View>
            {items && items.length === 0 ? <Text style={styles.muted}>No items in stock match.</Text> : null}
            {(items || []).map((item) => (
              <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`Open ${item.code}`} onPress={() => onOpen({ name: 'item', id: item.id })} style={styles.row}>
                <View style={styles.rowMain}>
                  <Text style={styles.rowTitle}>{item.code}  {item.name}</Text>
                  <Text style={styles.muted}>{item.metalName} {item.purity} | {item.category} | {STATUS_NAMES[item.status]}</Text>
                </View>
                <Text style={styles.rowValue}>{formatGrams(item.netWeightMg)} g</Text>
              </Pressable>
            ))}
          </>
        ) : (
          <>
            {pools && pools.length === 0 ? <Text style={styles.muted}>No metal pools yet. Create one on the shop computer.</Text> : null}
            {(pools || []).map((pool) => (
              <Pressable key={pool.id} accessibilityRole="button" accessibilityLabel={`Open ${pool.name}`} onPress={() => onOpen({ name: 'pool', id: pool.id })} style={styles.row}>
                <View style={styles.rowMain}>
                  <Text style={styles.rowTitle}>{pool.name}</Text>
                  <Text style={styles.muted}>{pool.metalName} {pool.purity} | cost Rs. {formatRupees(pool.costPaise)}</Text>
                </View>
                <Text style={styles.rowValue}>{formatGrams(pool.weightMg)} g</Text>
              </Pressable>
            ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, gap: 14 },
  heading: { color: colors.text, fontSize: 26, fontWeight: '700' },
  muted: { color: colors.mutedText, fontSize: 13, lineHeight: 19 },
  error: { color: colors.danger, fontSize: 13, fontWeight: '600' },
  chips: { flexDirection: 'row', gap: 8 },
  buttons: { gap: 10 },
  row: { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  rowMain: { flexShrink: 1, gap: 3 },
  rowTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  rowValue: { color: colors.text, fontSize: 15, fontWeight: '700' },
});
