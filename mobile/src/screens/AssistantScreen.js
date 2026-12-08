import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { colors } from '../theme/colors';

const EXAMPLES = ["What is today's gold rate?", 'How much 22K gold stock do we have?', 'How much did we sell today?', 'Which orders are overdue?'];

// Ask questions about the shop in plain English. The assistant runs on the shop computer, so the
// phone only sends the question and shows the answer. It answers questions only: to set a rate,
// make an invoice or order, or see profit, use the shop computer. To speak instead of typing, use
// the microphone key on the phone's keyboard.
export default function AssistantScreen() {
  const { request } = useAuth();
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const scroll = useRef(null);

  useEffect(() => {
    if (scroll.current) scroll.current.scrollToEnd({ animated: true });
  }, [messages, busy]);

  async function send(question) {
    const clean = question.trim();
    if (!clean || busy) return;
    const history = messages.filter((message) => !message.error).slice(-6).map((message) => ({ role: message.role, text: message.text }));
    setMessages((old) => [...old, { role: 'user', text: clean }]);
    setText('');
    setBusy(true);
    try {
      const answer = await request('/api/chat/message', { method: 'POST', body: { message: clean, history }, timeoutMs: 180000 });
      setMessages((old) => [...old, { role: 'assistant', text: answer.reply, toolsUsed: answer.toolsUsed }]);
    } catch (problem) {
      setMessages((old) => [...old, { role: 'assistant', text: problem.message, error: true }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scroll} style={styles.flex} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.heading}>Assistant</Text>
          <Text style={styles.muted}>Ask about rates, stock, sales and orders. It cannot change anything from the phone: use the shop computer for that. Tip: tap the microphone on your keyboard to speak.</Text>

          {messages.length === 0 && (
            <View style={styles.examples}>
              {EXAMPLES.map((example) => (
                <Pressable key={example} accessibilityRole="button" style={styles.example} onPress={() => send(example)} disabled={busy}>
                  <Text style={styles.exampleText}>{example}</Text>
                </Pressable>
              ))}
            </View>
          )}

          {messages.map((message, index) => (
            <View key={index} style={[styles.bubble, message.role === 'user' ? styles.user : styles.assistant, message.error && styles.errorBubble]}>
              <Text style={message.error ? styles.errorText : styles.bubbleText}>{message.text}</Text>
              {message.toolsUsed && message.toolsUsed.length === 0 && !message.error ? <Text style={styles.hint}>No shop records were looked at for this answer.</Text> : null}
            </View>
          ))}
          {busy && (
            <View style={styles.waiting}>
              <ActivityIndicator color={colors.goldDark} />
              <Text style={styles.muted}>Thinking... this can take 10 to 30 seconds.</Text>
            </View>
          )}
        </ScrollView>

        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            placeholder="Ask a question..."
            placeholderTextColor={colors.mutedText}
            accessibilityLabel="Your question"
            maxLength={1000}
            returnKeyType="send"
            onSubmitEditing={() => send(text)}
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Send" style={[styles.send, (busy || !text.trim()) && styles.dimmed]} onPress={() => send(text)} disabled={busy || !text.trim()}>
            <Text style={styles.sendText}>Send</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { padding: 20, gap: 12 },
  heading: { color: colors.text, fontSize: 26, fontWeight: '700' },
  muted: { color: colors.mutedText, fontSize: 13, lineHeight: 19 },
  hint: { color: colors.mutedText, fontSize: 11, marginTop: 6 },
  examples: { gap: 8 },
  example: { borderColor: colors.border, borderWidth: 1, borderRadius: 20, paddingVertical: 10, paddingHorizontal: 14, backgroundColor: colors.card },
  exampleText: { color: colors.goldDark, fontSize: 14 },
  bubble: { maxWidth: '85%', borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14 },
  user: { alignSelf: 'flex-end', backgroundColor: colors.goldLight },
  assistant: { alignSelf: 'flex-start', backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1 },
  errorBubble: { backgroundColor: colors.dangerBackground, borderColor: colors.dangerBackground },
  bubbleText: { color: colors.text, fontSize: 15, lineHeight: 21 },
  errorText: { color: colors.danger, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  inputRow: { flexDirection: 'row', gap: 8, padding: 12, borderTopColor: colors.border, borderTopWidth: 1, backgroundColor: colors.card },
  input: { flex: 1, borderColor: colors.border, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: colors.text },
  send: { backgroundColor: colors.gold, borderRadius: 8, paddingHorizontal: 18, justifyContent: 'center' },
  sendText: { color: '#FFFFFF', fontWeight: '700' },
  dimmed: { opacity: 0.5 },
});
