import { useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useHost } from '../../src/useHost';
import { MissingHost } from '../../src/components/MissingHost';
import { startSession } from '../../src/api/bridge';
import { s, colors } from '../../src/theme';

export default function NewTask() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const host = useHost(id);
  const [prompt, setPrompt] = useState('');


  const start = async () => {
    if (!host || !prompt.trim()) return;
    try {
      const { id: sid } = await startSession(host, prompt.trim());
      router.replace(`/session/${sid}?host=${host.id}`);
    } catch (e) { Alert.alert('Failed to start', String(e)); }
  };

  if (host === null) return <MissingHost />;

  return (
    <View style={s.screen}>
      <Text style={s.title}>{host?.name}</Text>
      <TextInput style={[s.input, { minHeight: 120 }]} multiline placeholder="What should the agent do?" placeholderTextColor={colors.muted} value={prompt} onChangeText={setPrompt} />
      <Pressable style={s.button} onPress={start}><Text style={s.buttonText}>Start</Text></Pressable>
      <Pressable style={[s.button, { backgroundColor: colors.card }]} onPress={() => router.push(`/rules/${id}`)}>
        <Text style={s.buttonText}>Approval Rules</Text>
      </Pressable>
      <Pressable style={[s.button, { backgroundColor: colors.card }]} onPress={() => router.push(`/history/${id}`)}>
        <Text style={s.buttonText}>History</Text>
      </Pressable>
      <Pressable style={[s.button, { backgroundColor: colors.card }]} onPress={() => router.push(`/notify/${id}`)}>
        <Text style={s.buttonText}>Notifications</Text>
      </Pressable>
    </View>
  );
}
