import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useHost } from '../../src/useHost';
import { MissingHost } from '../../src/components/MissingHost';
import { BridgeError, startSession } from '../../src/api/bridge';
import { getActiveSession } from '../../src/api/history';
import { SessionSummary } from '../../src/types';
import { s, colors } from '../../src/theme';

export default function NewTask() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const host = useHost(id);
  const [prompt, setPrompt] = useState('');
  const [running, setRunning] = useState<SessionSummary | null>(null);

  // A session keeps running after you leave its screen; surface it so it isn't orphaned.
  useFocusEffect(useCallback(() => {
    if (!host) return;
    let live = true;
    getActiveSession(host).then(sess => { if (live) setRunning(sess); }).catch(() => {});
    return () => { live = false; };
  }, [host]));

  const start = async () => {
    if (!host || !prompt.trim()) return;
    try {
      const { id: sid } = await startSession(host, prompt.trim());
      router.replace(`/session/${sid}?host=${host.id}`);
    } catch (e) {
      const busy = e instanceof BridgeError && e.code === 'busy';
      Alert.alert('Couldn’t start', busy ? 'This host is already running a task. Resume watching it or stop it first.' : e instanceof Error ? e.message : String(e));
    }
  };

  if (host === null) return <MissingHost />;
  if (!host) return <View style={[s.screen, { justifyContent: 'center' }]}><ActivityIndicator color={colors.muted} accessibilityLabel="Loading host" /></View>;

  // keyboardShouldPersistTaps: the first tap on Start must press it, not just dismiss the keyboard.
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Text style={s.title}>{host?.name}</Text>
      {running && host && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Resume watching: ${running.prompt}`}
          style={[s.card, { borderWidth: 1, borderColor: running.status === 'awaiting_approval' ? colors.warn : colors.accent }]}
          onPress={() => router.push(`/session/${running.id}?host=${host.id}`)}>
          <Text style={[s.muted, { color: running.status === 'awaiting_approval' ? colors.warn : colors.accent, fontWeight: '600' }]}>
            {running.status === 'awaiting_approval' ? '⚠︎ Waiting for your approval' : `● ${running.status.replace('_', ' ')}`} · Resume watching ›
          </Text>
          <Text style={s.text} numberOfLines={2}>{running.prompt}</Text>
        </Pressable>
      )}
      <TextInput accessibilityLabel="Task for the agent" style={[s.input, { minHeight: 120 }]} multiline placeholder="What should the agent do?" placeholderTextColor={colors.muted} value={prompt} onChangeText={setPrompt} />
      <Pressable accessibilityRole="button" accessibilityLabel={running ? 'Start disabled: a task is already running' : 'Start task'} accessibilityState={{ disabled: !!running }} disabled={!!running} style={[s.button, !!running && { opacity: 0.4 }]} onPress={start}><Text style={s.buttonText}>{running ? 'A task is running' : 'Start'}</Text></Pressable>
      <Pressable accessibilityRole="button" style={[s.button, { backgroundColor: colors.card }]} onPress={() => router.push(`/rules/${id}`)}>
        <Text style={s.buttonText}>Approval Rules</Text>
      </Pressable>
      <Pressable accessibilityRole="button" style={[s.button, { backgroundColor: colors.card }]} onPress={() => router.push(`/history/${id}`)}>
        <Text style={s.buttonText}>History</Text>
      </Pressable>
      <Pressable accessibilityRole="button" style={[s.button, { backgroundColor: colors.card }]} onPress={() => router.push(`/notify/${id}`)}>
        <Text style={s.buttonText}>Notifications</Text>
      </Pressable>
    </ScrollView>
  );
}
