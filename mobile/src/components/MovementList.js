import { StyleSheet, Text, View } from 'react-native';
import { formatRupees } from '../calc/estimate';
import { TYPE_NAMES, signedGrams } from '../calc/stock';
import { colors } from '../theme/colors';

// The history of stock changes (newest first). It is read-only on the phone: a reversal is made
// on the shop computer.
export default function MovementList({ movements }) {
  if (movements.length === 0) return <Text style={styles.muted}>No history yet.</Text>;
  return (
    <View style={styles.list}>
      {movements.map((movement) => (
        <View key={movement.id} style={styles.row} accessible accessibilityLabel={`${TYPE_NAMES[movement.type] || movement.type} ${signedGrams(movement.weightChangeMg)} g`}>
          <View style={styles.rowMain}>
            <Text style={styles.title}>{TYPE_NAMES[movement.type] || movement.type}{movement.reversedByMovementId ? ' (reversed)' : ''}</Text>
            <Text style={styles.muted}>
              {new Date(movement.createdAt).toLocaleString()}{movement.createdBy ? ` | ${movement.createdBy}` : ''}{movement.reason ? ` | ${movement.reason}` : ''}
            </Text>
          </View>
          <View style={styles.rowEnd}>
            <Text style={styles.value}>{signedGrams(movement.weightChangeMg)} g</Text>
            <Text style={styles.muted}>{movement.costChangePaise < 0 ? '-' : ''}Rs. {formatRupees(Math.abs(movement.costChangePaise))}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  rowMain: { flexShrink: 1, gap: 2 },
  rowEnd: { alignItems: 'flex-end', gap: 2 },
  title: { color: colors.text, fontWeight: '600', fontSize: 14 },
  value: { color: colors.text, fontSize: 14 },
  muted: { color: colors.mutedText, fontSize: 12, lineHeight: 17 },
});
