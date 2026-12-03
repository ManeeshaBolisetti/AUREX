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
const METHOD_NAMES = { cash: 'Cash', upi: 'UPI', bank_transfer: 'Bank transfer', other: 'Other' };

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

function makingText(line) {
  if (line.makingMethod === 'percentage') return `${(line.makingRateValue / 100).toFixed(2)}% of metal value`;
  if (line.makingMethod === 'per_gram') return `${money(line.makingRateValue)} per gram`;
  return 'fixed amount';
}

// A list of invoices or estimates with a search box. "kind" is 'invoices' or 'estimates'.
// Both are read-only on the phone: they are made and cancelled on the shop computer.
function DocumentList({ kind, chips, onOpen }) {
  const { request } = useAuth();
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const isInvoices = kind === 'invoices';

  useFocusEffect(useCallback(() => { setReload((number) => number + 1); }, []));

  useEffect(() => {
    let stillNeeded = true;
    const query = new URLSearchParams({ limit: '100' });
    if (search.trim()) query.set('search', search.trim());
    request(`/api/${kind}?${query}`)
      .then((answer) => { if (stillNeeded) { setRows(answer[kind]); setError(''); } })
      .catch((problem) => { if (stillNeeded) setError(problem.code === 'NETWORK' ? `No connection to the shop computer. ${isInvoices ? 'Invoices' : 'Estimates'} are only shown while connected.` : problem.message); });
    return () => { stillNeeded = false; };
  }, [request, kind, search, reload, isInvoices]);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.heading}>Sales</Text>
        {chips}
        <Text style={styles.muted}>{isInvoices ? 'Invoices' : 'Estimates'} are made on the shop computer. The phone shows them while connected.</Text>
        {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
        <FormField label={`Search ${kind} by number or customer`} value={search} onChangeText={setSearch} />
        {rows && rows.length === 0 ? <Text style={styles.muted}>{search.trim() ? 'Nothing matches.' : `No ${kind} yet.`}</Text> : null}
        {(rows || []).map((row) => (
          <Pressable key={row.id} accessibilityRole="button" accessibilityLabel={`Open ${row.number}`} onPress={() => onOpen(row.id)} style={styles.row}>
            <View style={styles.rowMain}>
              <Text style={styles.rowTitle}>{row.number}</Text>
              <Text style={styles.muted}>{row.customerName || 'Walk-in'} | {formatDate(row.date)} | {row.status}</Text>
            </View>
            <View style={styles.rowEnd}>
              <Text style={styles.rowValue}>{money(row.totalPaise)}</Text>
              {isInvoices && row.status === 'issued' && row.balancePaise > 0 ? <Text style={styles.owes}>owes {money(row.balancePaise)}</Text> : null}
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

function InvoiceDetail({ id, onBack }) {
  const { request } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let stillNeeded = true;
    request(`/api/invoices/${id}`)
      .then((answer) => { if (stillNeeded) setData(answer); })
      .catch((problem) => { if (stillNeeded) setError(problem.message); });
    return () => { stillNeeded = false; };
  }, [request, id]);

  if (error) return <SafeAreaView style={styles.screen} edges={['top']}><View style={styles.content}><PrimaryButton title="Back" variant="secondary" onPress={onBack} /><Text style={styles.error}>{error}</Text></View></SafeAreaView>;
  if (!data) return <SafeAreaView style={styles.screen} edges={['top']}><View style={styles.content}><Text style={styles.muted}>Loading...</Text></View></SafeAreaView>;
  const { invoice, lines, payments } = data;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <PrimaryButton title="Back" variant="secondary" onPress={onBack} />
        <Text style={styles.heading}>{invoice.number}</Text>
        {invoice.status === 'cancelled' ? <Text style={styles.error}>Cancelled: {invoice.cancelReason}</Text> : null}
        <Section title="Invoice">
          <Line label="Customer" value={invoice.customer.name} />
          <Line label="Date" value={formatDate(invoice.date)} />
          <Line label="Issued by" value={invoice.createdBy || '-'} />
          {invoice.notes ? <Line label="Notes" value={invoice.notes} /> : null}
        </Section>

        <Section title="Items">
          {lines.map((line) => (
            <View key={line.lineNo} style={styles.itemBlock} accessible accessibilityLabel={`Line ${line.lineNo}: ${line.code ? `${line.code} ` : ''}${line.description}, total ${money(line.lineTotalPaise)}`}>
              <View style={styles.line}>
                <Text style={[styles.lineLabel, styles.itemTitle]}>{line.code ? `${line.code}  ` : ''}{line.description}</Text>
                <Text style={styles.lineValue}>{money(line.lineTotalPaise)}</Text>
              </View>
              <Text style={styles.muted}>{line.metal} {line.purity} | net {formatGrams(line.netWeightMg)} g (gross {formatGrams(line.grossWeightMg)}, stone {formatGrams(line.stoneWeightMg)})</Text>
              <Text style={styles.muted}>Rate {money(line.ratePerGramPaise)} per g (dated {formatDate(line.rateDate)}) = {money(line.metalValuePaise)}</Text>
              <Text style={styles.muted}>Making {money(line.makingChargePaise)} ({makingText(line)})</Text>
            </View>
          ))}
        </Section>

        <Section title="Amounts">
          <Line label="Items total" value={money(invoice.itemsTotalPaise)} />
          {invoice.discountPaise > 0 ? <Line label="Discount" value={`- ${money(invoice.discountPaise)}`} /> : null}
          {invoice.otherChargesPaise > 0 ? <Line label="Other charges" value={money(invoice.otherChargesPaise)} /> : null}
          <Line label="Invoice total" value={money(invoice.totalPaise)} strong />
          {invoice.exchangeCreditPaise > 0 ? <Line label="Old gold credit" value={`- ${money(invoice.exchangeCreditPaise)}`} /> : null}
          {invoice.advanceAppliedPaise > 0 ? <Line label="Advance applied" value={`- ${money(invoice.advanceAppliedPaise)}`} /> : null}
          <Line label="Received" value={money(invoice.receivedPaise)} />
          <Line label={invoice.status === 'issued' ? 'Balance due' : 'Balance'} value={money(invoice.balancePaise)} strong />
        </Section>

        {payments.length > 0 ? (
          <Section title="Payments">
            {payments.map((payment) => (
              <Line key={payment.id} label={`${payment.direction === 'out' ? 'Refund' : 'Payment'} (${formatDate(payment.paidOn)}, ${METHOD_NAMES[payment.method]})`} value={`${payment.direction === 'out' ? '-' : ''}${money(payment.amountPaise)}`} />
            ))}
          </Section>
        ) : null}
        <Text style={styles.muted}>To print or share the PDF, open this invoice on the shop computer.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function EstimateDetail({ id, onBack }) {
  const { request } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let stillNeeded = true;
    request(`/api/estimates/${id}`)
      .then((answer) => { if (stillNeeded) setData(answer); })
      .catch((problem) => { if (stillNeeded) setError(problem.message); });
    return () => { stillNeeded = false; };
  }, [request, id]);

  if (error) return <SafeAreaView style={styles.screen} edges={['top']}><View style={styles.content}><PrimaryButton title="Back" variant="secondary" onPress={onBack} /><Text style={styles.error}>{error}</Text></View></SafeAreaView>;
  if (!data) return <SafeAreaView style={styles.screen} edges={['top']}><View style={styles.content}><Text style={styles.muted}>Loading...</Text></View></SafeAreaView>;
  const { estimate, lines } = data;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <PrimaryButton title="Back" variant="secondary" onPress={onBack} />
        <Text style={styles.heading}>{estimate.number}</Text>
        <Text style={styles.muted}>A quote only: it changes no stock and takes no money. Status: {estimate.status}.</Text>
        <Section title="Estimate">
          <Line label="Customer" value={estimate.customerName || 'Walk-in'} />
          <Line label="Date" value={formatDate(estimate.date)} />
          {estimate.notes ? <Line label="Notes" value={estimate.notes} /> : null}
        </Section>
        <Section title="Lines">
          {lines.map((line) => (
            <View key={line.lineNo} style={styles.itemBlock}>
              <View style={styles.line}>
                <Text style={[styles.lineLabel, styles.itemTitle]}>{line.description}</Text>
                <Text style={styles.lineValue}>{money(line.lineTotalPaise)}</Text>
              </View>
              <Text style={styles.muted}>{line.metal} {line.purity} | {formatGrams(line.weightMg)} g at {money(line.ratePerGramPaise)} per g (dated {formatDate(line.rateDate)})</Text>
              <Text style={styles.muted}>Making {money(line.makingChargePaise)} ({makingText(line)})</Text>
            </View>
          ))}
        </Section>
        <Section title="Amounts">
          <Line label="Items total" value={money(estimate.itemsTotalPaise)} />
          {estimate.discountPaise > 0 ? <Line label="Discount" value={`- ${money(estimate.discountPaise)}`} /> : null}
          <Line label="Estimate total" value={money(estimate.totalPaise)} strong />
          <Text style={styles.muted}>Tax is not included.</Text>
        </Section>
      </ScrollView>
    </SafeAreaView>
  );
}

export function InvoicesSection({ chips }) {
  const [openId, setOpenId] = useState(null);
  if (openId) return <InvoiceDetail id={openId} onBack={() => setOpenId(null)} />;
  return <DocumentList kind="invoices" chips={chips} onOpen={setOpenId} />;
}

export function EstimatesSection({ chips }) {
  const [openId, setOpenId] = useState(null);
  if (openId) return <EstimateDetail id={openId} onBack={() => setOpenId(null)} />;
  return <DocumentList kind="estimates" chips={chips} onOpen={setOpenId} />;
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
  itemBlock: { gap: 3, paddingBottom: 8, borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
  itemTitle: { color: colors.text, fontWeight: '600' },
  row: { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  rowMain: { flexShrink: 1, gap: 3 },
  rowEnd: { alignItems: 'flex-end', gap: 2 },
  rowTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  rowValue: { color: colors.text, fontSize: 15, fontWeight: '700' },
  owes: { color: colors.danger, fontSize: 12, fontWeight: '600' },
});
