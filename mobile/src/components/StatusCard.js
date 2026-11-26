import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme/colors';

// Shows whether the phone can reach the shop computer. "kind" is
// 'connected', 'failed', 'checking' or 'notSet'.
export default function StatusCard({ kind, title, message, children }) {
  const badge = {
    connected: { label: 'Connected', style: styles.good },
    failed: { label: 'Not connected', style: styles.bad },
    checking: { label: 'Checking...', style: styles.neutral },
    notSet: { label: 'Not set up', style: styles.neutral },
  }[kind];

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.title}>{title}</Text>
        <View style={[styles.badge, badge.style]}>
          <Text style={styles.badgeText}>{badge.label}</Text>
        </View>
      </View>
      <Text style={styles.message}>{message}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  title: { color: colors.text, fontSize: 15, fontWeight: '700', flexShrink: 1 },
  badge: { borderRadius: 20, paddingHorizontal: 10, paddingVertical: 5 },
  badgeText: { fontSize: 11, fontWeight: '700', color: colors.text },
  good: { backgroundColor: colors.successBackground },
  bad: { backgroundColor: colors.dangerBackground },
  neutral: { backgroundColor: colors.goldLight },
  message: { color: colors.mutedText, fontSize: 13, lineHeight: 19, marginTop: 12 },
});
