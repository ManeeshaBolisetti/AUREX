import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import PrimaryButton from '../../components/PrimaryButton';
import { useAuth } from '../../context/AuthContext';
import { colors } from '../../theme/colors';

// Scans the Code 128 barcode on an item label with the phone camera and opens that item. The
// barcode holds the item code only; the record itself is read from the shop computer.
export default function ScanScreen({ onFound, onBack }) {
  const { request } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function scanned({ data }) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const answer = await request(`/api/items/by-code/${encodeURIComponent(data)}`);
      onFound(answer.item);
    } catch (error) {
      setMessage(error.message);
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.content}>
        <PrimaryButton title="Back" variant="secondary" onPress={onBack} />
        <Text style={styles.heading}>Scan a barcode</Text>
        {!permission ? <Text style={styles.muted}>Checking camera permission...</Text> : null}
        {permission && !permission.granted ? (
          <View style={styles.gap}>
            <Text style={styles.muted}>The camera is needed to scan item labels. You can also type the item code instead.</Text>
            <PrimaryButton title="Allow the camera" onPress={requestPermission} />
          </View>
        ) : null}
        {permission && permission.granted ? (
          <View style={styles.camera}>
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['code128'] }}
              onBarcodeScanned={busy ? undefined : scanned}
            />
          </View>
        ) : null}
        {message ? <Text style={styles.error} accessibilityRole="alert">{message}</Text> : null}
        <Text style={styles.muted}>Point the camera at the barcode on the label.</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, gap: 14, flex: 1 },
  gap: { gap: 12 },
  heading: { color: colors.text, fontSize: 24, fontWeight: '700' },
  muted: { color: colors.mutedText, fontSize: 13, lineHeight: 19 },
  error: { color: colors.danger, fontSize: 13, fontWeight: '600' },
  camera: { flex: 1, minHeight: 280, borderRadius: 12, overflow: 'hidden', backgroundColor: '#000' },
});
