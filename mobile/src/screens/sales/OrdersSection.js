import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import Chip from '../../components/Chip';
import FormField from '../../components/FormField';
import PrimaryButton from '../../components/PrimaryButton';
import { formatDate, formatGrams, formatRupees } from '../../calc/estimate';
import { useAuth } from '../../context/AuthContext';
import { colors } from '../../theme/colors';

const money = (paise) => `Rs. ${formatRupees(paise)}`;
const STATUS_NAMES = { new: 'New', in_progress: 'In progress', ready: 'Ready', delivered: 'Delivered', cancelled: 'Cancelled' };

function priceText(item) {
  return item.priceType === 'fixed' ? `Fixed: ${money(item.amountPaise)}` : `Estimated: ${money(item.amountPaise)}`;
}

function OrderDetail({ id, onBack }) {
  const { request } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let stillNeeded = true;
    request(`/api/orders/${id}`)
      .then((answer) => { if (stillNeeded) setData(answer); })
      .catch((problem) => { if (stillNeeded) setError(problem.message); });
    return () => { stillNeeded = false; };
  }, [request, id]);

  if (error) return <SafeAreaView style={styles.screen} edges={['top']}><View style={styles.content}><PrimaryButton title="Back" variant="secondary" onPress={onBack} /><Text style={styles.error}>{error}</Text></View></SafeAreaView>;
  if (!data) return <SafeAreaView style={styles.screen} edges={['top']}><View style={styles.content}><Text style={styles.muted}>Loading...</Text></View></SafeAreaView>;
  const { order, items, history, invoices } = data;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <PrimaryButton title="Back" variant="secondary" onPress={onBack} />
        <Text style={styles.heading}>{order.number}</Text>
        <Text style={styles.status}>{STATUS_NAMES[order.status]}</Text>
        {order.cancelReason ? <Text style={styles.error}>Cancelled: {order.cancelReason}</Text> : null}

        <View style={styles.card}>
          <Text style={styles.subheading}>Order</Text>
          <Text style={styles.value} accessibilityLabel={`Customer: ${order.customerName}`}>{order.customerName}{order.customerMobile ? ` (${order.customerMobile})` : ''}</Text>
          <Text style={styles.muted}>Booked {formatDate(order.date)}{order.createdBy ? ` by ${order.createdBy}` : ''}</Text>
          <Text style={styles.muted}>Expected delivery: {order.expectedDeliveryDate ? formatDate(order.expectedDeliveryDate) : 'not set'}</Text>
          {order.deliveredOn ? <Text style={styles.muted}>Delivered on {formatDate(order.deliveredOn)}</Text> : null}
          {order.notes ? <Text style={styles.muted}>Notes: {order.notes}</Text> : null}
          <Text style={styles.value} accessibilityLabel={`Advance held: ${money(order.advanceAvailablePaise)}`}>Advance held: {money(order.advanceAvailablePaise)} (of {money(order.advanceTakenPaise)} taken)</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.subheading}>Items</Text>
          {items.map((item) => (
            <View key={item.id} style={styles.itemBlock} accessible accessibilityLabel={`Item ${item.lineNo}: ${item.description}, ${priceText(item)}`}>
              <Text style={styles.rowTitle}>{item.description}{item.billed ? ' (invoiced)' : ''}</Text>
              <Text style={styles.muted}>{item.metal} {item.purity} | about {formatGrams(item.expectedWeightMg)} g</Text>
              <Text style={styles.muted}>{priceText(item)}</Text>
            </View>
          ))}
        </View>

        {invoices.length > 0 ? (
          <View style={styles.card}>
            <Text style={styles.subheading}>Invoices for this order</Text>
            {invoices.map((invoice) => (
              <Text key={invoice.id} style={styles.muted} accessibilityLabel={`${invoice.number}: ${money(invoice.totalPaise)}`}>{invoice.number} | {invoice.status} | {money(invoice.totalPaise)}{invoice.status === 'issued' && invoice.balancePaise > 0 ? ` | owes ${money(invoice.balancePaise)}` : ''}</Text>
            ))}
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.subheading}>History</Text>
          {history.map((entry) => (
            <Text key={entry.id} style={styles.muted}>{formatDate(entry.at.slice(0, 10))}: {STATUS_NAMES[entry.to]}{entry.note ? ` - ${entry.note}` : ''}{entry.by ? ` (${entry.by})` : ''}</Text>
          ))}
        </View>
        <Text style={styles.muted}>To change this order, take an advance or make its invoice, use the shop computer.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

// The Orders part of the Sales tab: pending and completed orders, read-only. Orders are booked
// and moved through their stages on the shop computer.
export default function OrdersSection({ chips }) {
  const { request } = useAuth();
  const [group, setGroup] = useState('pending');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [openId, setOpenId] = useState(null);

  useFocusEffect(useCallback(() => { setReload((number) => number + 1); }, []));

  useEffect(() => {
    let stillNeeded = true;
    const query = new URLSearchParams({ group, limit: '100' });
    if (search.trim()) query.set('search', search.trim());
    request(`/api/orders?${query}`)
      .then((answer) => { if (stillNeeded) { setRows(answer.orders); setError(''); } })
      .catch((problem) => { if (stillNeeded) setError(problem.code === 'NETWORK' ? 'No connection to the shop computer. Orders are only shown while connected.' : problem.message); });
    return () => { stillNeeded = false; };
  }, [request, group, search, reload]);

  if (openId) return <OrderDetail id={openId} onBack={() => setOpenId(null)} />;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.heading}>Sales</Text>
        {chips}
        <Text style={styles.muted}>Orders are booked on the shop computer. The phone shows them while connected.</Text>
        <View style={styles.chipRow}>
          <Chip label="Pending" selected={group === 'pending'} onPress={() => setGroup('pending')} />
          <Chip label="Completed" selected={group === 'completed'} onPress={() => setGroup('completed')} />
        </View>
        {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
        <FormField label="Search orders by number or customer" value={search} onChangeText={setSearch} />
        {rows && rows.length === 0 ? <Text style={styles.muted}>{search.trim() ? 'Nothing matches.' : `No ${group} orders.`}</Text> : null}
        {(rows || []).map((row) => (
          <Pressable key={row.id} accessibilityRole="button" accessibilityLabel={`Open ${row.number}`} onPress={() => setOpenId(row.id)} style={styles.row}>
            <View style={styles.rowMain}>
              <Text style={styles.rowTitle}>{row.number}</Text>
              <Text style={styles.muted}>{row.customerName} | {STATUS_NAMES[row.status]} | {row.itemCount} item{row.itemCount === 1 ? '' : 's'}</Text>
              {row.expectedDeliveryDate ? <Text style={styles.muted}>Due {formatDate(row.expectedDeliveryDate)}</Text> : null}
            </View>
            <Text style={styles.rowValue}>{money(row.quotedPaise)}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, gap: 14 },
  heading: { color: colors.text, fontSize: 26, fontWeight: '700' },
  subheading: { color: colors.text, fontSize: 16, fontWeight: '700' },
  status: { color: colors.text, fontSize: 14, fontWeight: '600' },
  value: { color: colors.text, fontSize: 14, fontWeight: '600' },
  muted: { color: colors.mutedText, fontSize: 12, lineHeight: 18 },
  error: { color: colors.danger, fontSize: 13, fontWeight: '600' },
  chipRow: { flexDirection: 'row', gap: 8 },
  card: { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 16, gap: 8 },
  itemBlock: { gap: 2 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 14 },
  rowMain: { flexShrink: 1, gap: 2 },
  rowTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  rowValue: { color: colors.text, fontSize: 14, fontWeight: '700' },
});
