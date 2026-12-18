import { useEffect, useState } from 'react';
import { Alert, FlatList, Image, Pressable, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { listHosts } from '../../src/store/hosts';
import { answerApproval, control, sendMessage, subscribe } from '../../src/api/bridge';
import { AgentStep, Host, SessionStatus } from '../../src/types';
import { s, colors } from '../../src/theme';

export default function Session() {
  const { id, host: hostId } = useLocalSearchParams<{ id: string; host: string }>();
  const [host, setHost] = useState<Host>();
  const [frame, setFrame] = useState<string>();
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [status, setStatus] = useState<SessionStatus>('running');
  const [msg, setMsg] = useState('');

  useEffect(() => { listHosts().then(hs => setHost(hs.find(h => h.id === hostId))); }, [hostId]);

  useEffect(() => {
    if (!host) return;
    return subscribe(host, id, e => {
      if (e.type === 'frame') setFrame(e.data);
      else if (e.type === 'step') setSteps(p => (p.some(x => x.id === e.step.id) ? p : [e.step, ...p]));
      else if (e.type === 'status') setStatus(e.status);
      else if (e.type === 'approval')
        Alert.alert('Approval needed', e.request.description, [
          { text: 'Deny', style: 'destructive', onPress: () => answerApproval(host, id, e.request.id, false) },
          { text: 'Approve', onPress: () => answerApproval(host, id, e.request.id, true) },
        ]);
    });
  }, [host, id]);

  if (!host) return <View style={s.screen} />;
  const btn = (label: string, onPress: () => void, color = colors.card) => (
    <Pressable style={[s.smallButton, { backgroundColor: color }]} onPress={onPress}><Text style={s.buttonText}>{label}</Text></Pressable>
  );

  return (
    <View style={s.screen}>
      <View style={s.frame}>
        {frame ? <Image source={{ uri: `data:image/jpeg;base64,${frame}` }} style={{ flex: 1 }} resizeMode="contain" />
               : <Text style={s.muted}>Waiting for screen…</Text>}
      </View>
      <View style={s.row}>
        <Text style={s.muted}>{status}</Text>
        {status === 'paused' ? btn('Resume', () => control(host, id, 'resume')) : btn('Pause', () => control(host, id, 'pause'))}
        {btn('STOP', () => control(host, id, 'stop'), colors.danger)}
      </View>
      <FlatList
        style={{ flex: 1 }}
        data={steps}
        keyExtractor={st => st.id}
        renderItem={({ item }) => (
          <View style={s.card}>
            <Text style={s.text}>{item.summary}</Text>
            {item.action && <Text style={s.muted}>{item.action}</Text>}
          </View>
        )}
      />
      <View style={s.row}>
        <TextInput style={[s.input, { flex: 1, marginBottom: 0 }]} placeholder="Follow-up…" placeholderTextColor={colors.muted} value={msg} onChangeText={setMsg} />
        {btn('Send', () => { if (msg.trim()) { sendMessage(host, id, msg.trim()); setMsg(''); } })}
      </View>
    </View>
  );
}
