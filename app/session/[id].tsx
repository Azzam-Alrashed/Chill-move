import { useCallback, useEffect, useState } from 'react';
import { AppState, FlatList, Image, Pressable, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { listHosts } from '../../src/store/hosts';
import { answerApproval, control, sendMessage, subscribe } from '../../src/api/bridge';
import { AgentStep, ApprovalRequest, Host, SessionStatus } from '../../src/types';
import { s, colors } from '../../src/theme';
import { ApprovalSheet } from '../../src/components/ApprovalSheet';
import { StepScreenshot } from '../../src/components/StepScreenshot';
import { frameUri } from '../../src/frame';
import { setOnScreenSession } from '../../src/notifications';

// Which session screen currently owns notification silencing. Guarded so a stacked
// screen's cleanup can't clear another screen's claim.
let silencedBy: string | null = null;

export default function Session() {
  const { id, host: hostId } = useLocalSearchParams<{ id: string; host: string }>();
  const [host, setHost] = useState<Host>();
  const [frame, setFrame] = useState<string>();
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [status, setStatus] = useState<SessionStatus>('running');
  const [msg, setMsg] = useState('');
  const [approval, setApproval] = useState<ApprovalRequest | null>(null);
  const [viewing, setViewing] = useState<AgentStep | null>(null);

  const [active, setActive] = useState(AppState.currentState === 'active');

  // Silence pushes for this session only while its screen is focused.
  useFocusEffect(useCallback(() => {
    silencedBy = id;
    setOnScreenSession(id);
    return () => { if (silencedBy === id) { silencedBy = null; setOnScreenSession(null); } };
  }, [id]));

  // NFR-5: drop the stream in the background; pushes cover that time. Reconnect on foreground
  // (the bridge replays status, steps, frame and any pending approval on connect).
  useEffect(() => {
    const sub = AppState.addEventListener('change', st => setActive(st === 'active'));
    return () => sub.remove();
  }, []);
  useEffect(() => { listHosts().then(hs => setHost(hs.find(h => h.id === hostId))); }, [hostId]);

  useEffect(() => {
    if (!host || !active) return;
    return subscribe(host, id, e => {
      if (e.type === 'frame') setFrame(e.data);
      else if (e.type === 'step') setSteps(p => (p.some(x => x.id === e.step.id) ? p : [e.step, ...p]));
      else if (e.type === 'status') {
        setStatus(e.status);
        if (e.status !== 'awaiting_approval') setApproval(null); // answered elsewhere or session ended
      } else if (e.type === 'approval') setApproval(e.request);
    });
  }, [host, id, active]);

  if (!host) return <View style={s.screen} />;
  const ended = status === 'done' || status === 'failed' || status === 'stopped';
  const btn = (label: string, onPress: () => void, color = colors.card) => (
    <Pressable style={[s.smallButton, { backgroundColor: color }]} onPress={onPress}><Text style={s.buttonText}>{label}</Text></Pressable>
  );

  return (
    <View style={s.screen}>
      <View style={s.frame}>
        {frame ? <Image source={{ uri: frameUri(frame) }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
               : <Text style={s.muted}>Waiting for screen…</Text>}
      </View>
      <View style={s.row}>
        <Text style={[s.muted, status === 'awaiting_approval' && { color: colors.warn }]}>{status.replace('_', ' ')}</Text>
        {!ended && (status === 'paused' ? btn('Resume', () => control(host, id, 'resume')) : btn('Pause', () => control(host, id, 'pause')))}
        {!ended && btn('STOP', () => control(host, id, 'stop'), colors.danger)}
      </View>
      <FlatList
        style={{ flex: 1 }}
        data={steps}
        keyExtractor={st => st.id}
        renderItem={({ item }) => (
          <Pressable
            style={s.card}
            disabled={!item.screenshotUrl}
            onPress={() => setViewing(item)}
            accessibilityHint={item.screenshotUrl ? 'Shows the screenshot from this step' : undefined}>
            <Text style={s.text}>{item.summary}</Text>
            {item.action && <Text style={s.muted}>{item.action}{item.screenshotUrl ? '  ·  🖼' : ''}</Text>}
          </Pressable>
        )}
      />
      <StepScreenshot host={host} step={viewing} onClose={() => setViewing(null)} />
      <ApprovalSheet
        request={approval}
        frame={frame}
        onStop={() => control(host, id, 'stop').then(() => setApproval(null))}
        onAnswer={async approve => {
          if (!approval) return;
          await answerApproval(host, id, approval.id, approve);
          setApproval(null);
        }}
      />
      {!ended && (
        <View style={s.row}>
          <TextInput style={[s.input, { flex: 1, marginBottom: 0 }]} placeholder="Follow-up…" placeholderTextColor={colors.muted} value={msg} onChangeText={setMsg} />
          {btn('Send', () => { if (msg.trim()) { sendMessage(host, id, msg.trim()); setMsg(''); } })}
        </View>
      )}
    </View>
  );
}
