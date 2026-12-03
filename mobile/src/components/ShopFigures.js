import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { formatDate, formatGrams, formatRupees } from '../calc/estimate';
import { useAuth } from '../context/AuthContext';
import { colors } from '../theme/colors';

const money = (paise) => `Rs. ${formatRupees(paise)}`;
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

function Card({ title, children }) {
  return (
    <View style={styles.card}>
      <Text style={styles.subheading}>{title}</Text>
      {children}
    </View>
  );
}

function Row({ label, value, warn }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, warn && styles.warn]}>{value}</Text>
    </View>
  );
}

// Today's shop figures, read from the shop computer while connected (nothing is kept on the phone).
// Profit is not shown here: it stays on the shop computer.
export default function ShopFigures() {
  const { request } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useFocusEffect(useCallback(() => { setReload((number) => number + 1); }, []));

  useEffect(() => {
    let stillNeeded = true;
    request('/api/dashboard')
      .then((answer) => { if (stillNeeded) { setData(answer); setError(''); } })
      .catch((problem) => { if (stillNeeded) { setData(null); setError(problem.code === 'NETWORK' ? 'Shop figures are shown only while connected to the shop computer.' : problem.message); } });
    return () => { stillNeeded = false; };
  }, [request, reload]);

  if (error) return <Text style={styles.muted}>{error}</Text>;
  if (!data) return null;
  const late = data.rates.filter((rate) => !rate.isToday);

  return (
    <>
      <Card title="Today's rates">
        {data.rates.length === 0 ? <Text style={styles.muted}>No rates saved yet.</Text> : data.rates.map((rate) => (
          <Row key={rate.id} label={`${rate.metalName} ${rate.purity}`} value={`${money(rate.ratePerGramPaise)} per g`} warn={!rate.isToday} />
        ))}
        {late.length > 0 ? <Text style={styles.warn}>{`${late.map((rate) => `${rate.metalName} ${rate.purity}`).join(', ')} ${late.length === 1 ? 'has' : 'have'} no rate for today (last: ${formatDate(late[0].effectiveDate)}).`}</Text> : null}
      </Card>

      <Card title="Sales and money">
        <Row label="Sales today" value={`${money(data.sales.today.totalPaise)} (${plural(data.sales.today.count, 'invoice')})`} />
        <Row label="Sales this month" value={`${money(data.sales.month.totalPaise)} (${plural(data.sales.month.count, 'invoice')})`} />
        <Row label="Received today" value={money(data.sales.receivedTodayPaise)} />
        <Row label="Still to receive" value={`${money(data.outstanding.totalPaise)} from ${plural(data.outstanding.customerCount, 'customer')}`} />
      </Card>

      <Card title="Orders">
        <Row label="In progress" value={String(data.orders.pending)} />
        <Row label="Ready to hand over" value={String(data.orders.ready)} />
        <Row label="Late" value={String(data.orders.overdue)} warn={data.orders.overdue > 0} />
        <Row label="Due within 7 days" value={String(data.orders.dueSoon)} />
      </Card>

      <Card title="Stock">
        {data.stock.length === 0 ? <Text style={styles.muted}>No stock yet.</Text> : data.stock.map((row) => (
          <Row key={`${row.metalCode}-${row.purity}`} label={`${row.metal} ${row.purity}`} value={`${formatGrams(row.weightMg)} g${row.pieces > 0 ? ` (${plural(row.pieces, 'piece')})` : ''}`} />
        ))}
      </Card>

      {data.oldGold.length > 0 ? (
        <Card title="Old gold held">
          {data.oldGold.map((row) => <Row key={`${row.metalCode}-${row.purity}`} label={`${row.metal} ${row.purity}`} value={`${formatGrams(row.weightMg)} g`} />)}
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 16, gap: 8 },
  subheading: { color: colors.text, fontSize: 16, fontWeight: '700' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  label: { color: colors.mutedText, fontSize: 13, flexShrink: 1 },
  value: { color: colors.text, fontSize: 13, fontWeight: '700', flexShrink: 1, textAlign: 'right' },
  warn: { color: colors.danger, fontSize: 12, fontWeight: '600' },
  muted: { color: colors.mutedText, fontSize: 12, lineHeight: 18 },
});
