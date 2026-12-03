import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme/colors';

// Says where the rates on a screen came from: the shop computer just now, or the copy saved on
// this phone (which may be out of date).
export default function RatesBanner({ connection, fetchedAt }) {
  const savedAt = fetchedAt ? new Date(fetchedAt).toLocaleString() : null;
  let text;
  let warning = false;
  if (connection === 'online') text = `Rates are up to date (received ${savedAt}).`;
  else if (savedAt) {
    text = `No connection to the shop computer. Using the rates saved on this phone on ${savedAt}. They may be out of date.`;
    warning = true;
  } else {
    text = 'No rates are saved on this phone yet. Enter a rate for each estimate, or connect to the shop computer once to save the latest rates.';
    warning = true;
  }
  return (
    <View style={[styles.banner, warning && styles.bannerWarning]}>
      <Text style={styles.bannerText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { backgroundColor: colors.successBackground, borderRadius: 8, padding: 12 },
  bannerWarning: { backgroundColor: colors.goldLight },
  bannerText: { color: colors.text, fontSize: 13, lineHeight: 19 },
});
