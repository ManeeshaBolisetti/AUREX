import { Pressable, StyleSheet, Text } from 'react-native';
import { colors } from '../theme/colors';

// "variant" is 'primary' (gold) or 'secondary' (outlined).
export default function PrimaryButton({ title, onPress, disabled, variant = 'primary' }) {
  const secondary = variant === 'secondary';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.button, secondary && styles.secondary, (pressed || disabled) && styles.dimmed]}
    >
      <Text style={[styles.text, secondary && styles.secondaryText]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 13,
    alignItems: 'center',
  },
  secondary: { backgroundColor: colors.card },
  dimmed: { opacity: 0.6 },
  text: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  secondaryText: { color: colors.goldDark },
});
