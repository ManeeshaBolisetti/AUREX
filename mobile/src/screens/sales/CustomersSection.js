import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import FormField from '../../components/FormField';
import PrimaryButton from '../../components/PrimaryButton';
import { formatDate, formatGrams, formatRupees } from '../../calc/estimate';
import { useAuth } from '../../context/AuthContext';
import { colors } from '../../theme/colors';

const money = (paise) => `Rs. ${formatRupees(paise)}`;
const PURPOSE_NAMES = { advance: 'Advance', payment: 'Payment', refund: 'Refund' };
const KIND_NAMES = { cash_purchase: 'Bought for cash', exchange: 'Exchanged', advance_credit: 'Kept as credit' };

function Section({ title, children }) {
  return (
    <View style={styles.card}>
      <Text style={styles.subheading}>{title}</Text>
      {children}
    </View>
  );
}

function Line({ label, value, strong }) {
  return (
    <View style={styles.line} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={[styles.lineLabel, strong && styles.strong]}>{label}</Text>
      <Text style={[styles.lineValue, strong && styles.strong]}>{value}</Text>
    </View>
  );
}

// The Customers part of the Sales tab: look customers up by name or mobile number and see their
// account. Customers are added and changed on the shop computer; the phone only shows them while
// connected. "chips" is the Sales section switcher, shown above the list.
export default function CustomersSection({ chips }) {
  const [openId, setOpenId] = useState(null);
  if (openId) return <CustomerProfileScreen id={openId} onBack={() => setOpenId(null)} />;
  return <CustomerList chips={chips} onOpen={setOpenId} />;
}

function CustomerList({ chips, onOpen }) {
  const { request } = useAuth();
  const [search, setSearch] = useState('');
  const [customers, setCustomers] = useState(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useFocusEffect(useCallback(() => { setReload((number) => number + 1); }, []));

  useEffect(() => {
    let stillNeeded = true;
    const query = new URLSearchParams({ limit: '100' });
    if (search.trim()) query.set('search', search.trim());
    request(`/api/customers?${query}`)
      .then((answer) => { if (stillNeeded) { setCustomers(answer.customers); setError(''); } })
      .catch((problem) => { if (stillNeeded) setError(problem.code === 'NETWORK' ? 'No connection to the shop computer. Customers are only shown while connected.' : problem.message); });
    return () => { stillNeeded = false; };
  }, [request, search, reload]);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.heading}>Sales</Text>
        {chips}
        <Text style={styles.muted}>Customers are shown while connected. New customers are added on the shop computer.</Text>
        {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
        <FormField label="Search by name or mobile number" value={search} onChangeText={setSearch} placeholder="Asha or 98765" />
        {customers && customers.length === 0 ? <Text style={styles.muted}>{search.trim() ? 'No customer matches.' : 'No customers yet.'}</Text> : null}
        {(customers || []).map((customer) => (
          <Pressable key={customer.id} accessibilityRole="button" accessibilityLabel={`Open ${customer.name}`} onPress={() => onOpen(customer.id)} style={styles.row}>
            <View style={styles.rowMain}>
              <Text style={styles.rowTitle}>{customer.name}</Text>
              <Text style={styles.muted}>{customer.mobile || 'No mobile number'}</Text>
            </View>
            {customer.outstandingPaise > 0 ? <Text style={styles.owes}>{money(customer.outstandingPaise)}</Text> : null}
          </Pressable>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

function CustomerProfileScreen({ id, onBack }) {
  const { request } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let stillNeeded = true;
    request(`/api/customers/${id}`)
      .then((answer) => { if (stillNeeded) setData(answer); })
      .catch((problem) => { if (stillNeeded) setError(problem.message); });
    return () => { stillNeeded = false; };
  }, [request, id]);

  if (error) return <SafeAreaView style={styles.screen} edges={['top']}><View style={styles.content}><PrimaryButton title="Back" variant="secondary" onPress={onBack} /><Text style={styles.error}>{error}</Text></View></SafeAreaView>;
  if (!data) return <SafeAreaView style={styles.screen} edges={['top']}><View style={styles.content}><Text style={styles.muted}>Loading...</Text></View></SafeAreaView>;
  const { customer, totals } = data;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <PrimaryButton title="Back" variant="secondary" onPress={onBack} />
        <Text style={styles.heading}>{customer.name}</Text>
        {!customer.isActive ? <Text style={styles.error}>This customer is switched off.</Text> : null}
        <Section title="Details">
          <Line label="Mobile" value={customer.mobile || '-'} />
          <Line label="Address" value={customer.address || '-'} />
          {customer.notes ? <Line label="Notes" value={customer.notes} /> : null}
          <Line label="Registered" value={formatDate(customer.registeredOn)} />
        </Section>

        <Section title="Account">
          <Line label="Still to pay" value={money(totals.outstandingPaise)} strong />
          <Line label="Invoiced in total" value={money(totals.invoicedPaise)} />
          <Line label="Advances received" value={money(totals.advancesReceivedPaise)} />
          <Line label="Orders" value={String(totals.orderCount)} />
        </Section>

        <Section title="Invoices">
          {data.invoices.length === 0 ? <Text style={styles.muted}>No invoices yet.</Text> : data.invoices.map((invoice) => (
            <Line key={invoice.id} label={`${invoice.number} (${formatDate(invoice.date)}${invoice.status === 'cancelled' ? ', cancelled' : ''})`} value={invoice.status === 'issued' ? `${money(invoice.totalPaise)}, owes ${money(invoice.balancePaise)}` : money(invoice.totalPaise)} />
          ))}
        </Section>

        <Section title="Orders">
          {data.orders.length === 0 ? <Text style={styles.muted}>No orders yet.</Text> : data.orders.map((order) => (
            <Line key={order.id} label={`${order.number} (${formatDate(order.date)})`} value={order.status.replace('_', ' ')} />
          ))}
        </Section>

        <Section title="Payments">
          {data.payments.length === 0 ? <Text style={styles.muted}>No payments yet.</Text> : data.payments.map((payment) => (
            <Line key={payment.id} label={`${PURPOSE_NAMES[payment.purpose]} (${formatDate(payment.paidOn)})`} value={`${payment.direction === 'out' ? '-' : ''}${money(payment.amountPaise)}`} />
          ))}
        </Section>

        <Section title="Old gold">
          {data.oldGold.length === 0 ? <Text style={styles.muted}>No old gold exchanges yet.</Text> : data.oldGold.map((entry) => (
            <Line key={entry.id} label={`${KIND_NAMES[entry.kind]}: ${entry.metal}, ${formatGrams(entry.netWeightMg)} g (${formatDate(entry.date)})`} value={money(entry.finalValuePaise)} />
          ))}
        </Section>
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
  error: { color: colors.danger, fontSize: 13, fontWeight: '600' },
  card: { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 16, gap: 10 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  lineLabel: { color: colors.mutedText, fontSize: 14, flexShrink: 1 },
  lineValue: { color: colors.text, fontSize: 14, flexShrink: 1, textAlign: 'right' },
  strong: { color: colors.text, fontWeight: '700', fontSize: 16 },
  row: { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  rowMain: { flexShrink: 1, gap: 3 },
  rowTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  owes: { color: colors.danger, fontSize: 14, fontWeight: '700' },
});
