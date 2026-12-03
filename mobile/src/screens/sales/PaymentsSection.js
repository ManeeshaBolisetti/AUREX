import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { formatDate, formatRupees } from '../../calc/estimate';
import { useAuth } from '../../context/AuthContext';
import { colors } from '../../theme/colors';

const money = (paise) => `Rs. ${formatRupees(paise)}`;
const METHOD_NAMES = { cash: 'Cash', upi: 'UPI', bank_transfer: 'Bank transfer', other: 'Other' };

function kindOf(payment) {
  if (payment.reversesPaymentId) return 'Reversal';
  if (payment.supplierId) return 'Paid to supplier';
  if (payment.purpose === 'advance') return 'Advance';
  if (payment.purpose === 'refund') return 'Refund';
  return 'Payment';
}

// The Payments part of the Sales tab: who still owes money, and the latest payments. Read-only:
// payments are recorded and reversed on the shop computer.
export default function PaymentsSection({ chips }) {
  const { request } = useAuth();
  const [owing, setOwing] = useState(null);
  const [payments, setPayments] = useState(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useFocusEffect(useCallback(() => { setReload((number) => number + 1); }, []));

  useEffect(() => {
    let stillNeeded = true;
    Promise.all([request('/api/payments/outstanding'), request('/api/payments?limit=50')])
      .then(([owingAnswer, paymentAnswer]) => {
        if (!stillNeeded) return;
        setOwing(owingAnswer);
        setPayments(paymentAnswer.payments);
        setError('');
      })
      .catch((problem) => { if (stillNeeded) setError(problem.code === 'NETWORK' ? 'No connection to the shop computer. Payments are only shown while connected.' : problem.message); });
    return () => { stillNeeded = false; };
  }, [request, reload]);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.heading}>Sales</Text>
        {chips}
        <Text style={styles.muted}>Payments are recorded on the shop computer. The phone shows them while connected.</Text>
        {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}

        {owing ? (
          <View style={styles.card}>
            <Text style={styles.subheading}>Customers who still owe</Text>
            {owing.customers.length === 0 ? <Text style={styles.muted}>Nobody owes anything.</Text> : (
              <>
                <Text style={styles.total} accessibilityLabel={`Total still to be received: ${money(owing.totalPaise)}`}>Total: {money(owing.totalPaise)}</Text>
                {owing.customers.map((customer) => (
                  <View key={customer.customerId} style={styles.line} accessible accessibilityLabel={`${customer.name} owes ${money(customer.balancePaise)}`}>
                    <View style={styles.lineMain}>
                      <Text style={styles.lineTitle}>{customer.name}</Text>
                      <Text style={styles.muted}>{customer.invoiceCount} unpaid invoice{customer.invoiceCount === 1 ? '' : 's'}, oldest {formatDate(customer.oldestInvoiceDate)}</Text>
                    </View>
                    <Text style={styles.owes}>{money(customer.balancePaise)}</Text>
                  </View>
                ))}
              </>
            )}
          </View>
        ) : null}

        {payments ? (
          <View style={styles.card}>
            <Text style={styles.subheading}>Latest payments</Text>
            {payments.length === 0 ? <Text style={styles.muted}>No payments yet.</Text> : payments.map((payment) => (
              <View key={payment.id} style={styles.line} accessible accessibilityLabel={`${kindOf(payment)} ${payment.direction === 'out' ? '-' : ''}${money(payment.amountPaise)} on ${formatDate(payment.paidOn)}`}>
                <View style={styles.lineMain}>
                  <Text style={styles.lineTitle}>{kindOf(payment)}{payment.reversedByPaymentId ? ' (reversed)' : ''}</Text>
                  <Text style={styles.muted}>{payment.customerName || payment.supplierName || '-'} | {payment.invoiceNumber || payment.orderNumber || 'supplier bill'} | {METHOD_NAMES[payment.method]} | {formatDate(payment.paidOn)}</Text>
                </View>
                <Text style={styles.lineValue}>{payment.direction === 'out' ? '-' : ''}{money(payment.amountPaise)}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, gap: 14 },
  heading: { color: colors.text, fontSize: 26, fontWeight: '700' },
  subheading: { color: colors.text, fontSize: 16, fontWeight: '700' },
  muted: { color: colors.mutedText, fontSize: 12, lineHeight: 18 },
  error: { color: colors.danger, fontSize: 13, fontWeight: '600' },
  total: { color: colors.text, fontSize: 18, fontWeight: '700' },
  card: { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 16, gap: 12 },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  lineMain: { flexShrink: 1, gap: 2 },
  lineTitle: { color: colors.text, fontSize: 14, fontWeight: '600' },
  lineValue: { color: colors.text, fontSize: 14, fontWeight: '700' },
  owes: { color: colors.danger, fontSize: 14, fontWeight: '700' },
});
