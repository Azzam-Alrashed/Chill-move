import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Alert, AppState, FlatList, StyleSheet, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useHost } from '../../src/useHost';
import { MissingHost } from '../../src/components/MissingHost';
import { getSession } from '../../src/api/history';
import { answerApproval, ConnectionState, control, sendMessage, subscribe } from '../../src/api/bridge';
import { AgentStep, ApprovalRequest, SessionStatus, TakeoverInput } from '../../src/types';
import { s, colors } from '../../src/theme';
import { ApprovalSheet } from '../../src/components/ApprovalSheet';
import { StepScreenshot } from '../../src/components/StepScreenshot';
import { frameUri } from '../../src/frame';
import { TakeoverFrame } from '../../src/components/TakeoverFrame';
import { DevStats, StreamStats } from '../../src/components/DevStats';
import { sendInput, setTakeover } from '../../src/api/takeover';
import { setOnScreenSession } from '../../src/notifications';

// Which session screen currently owns notification silencing. Guarded so a stacked
// screen's cleanup can't clear another screen's claim.
let silencedBy: string | null = null;

// AppState as an external store: always reads the current state, so a cold start from a
// notification can't leave a stale value. 'inactive' (Control Center, Face ID) counts as foreground.
const subscribeAppState = (cb: () => void) => { const sub = AppState.addEventListener('change', cb); return () => sub.remove(); };
const isForeground = () => AppState.currentState !== 'background';

export default function Session() {
  const { id, host: hostId } = useLocalSearchParams<{ id: string; host: string }>();
  const host = useHost(hostId);
  const insets = useSafeAreaInsets();
  const [frame, setFrame] = useState<string>();
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [status, setStatus] = useState<SessionStatus>('running');
  const [msg, setMsg] = useState('');
  const [approval, setApproval] = useState<ApprovalRequest | null>(null);
  const [viewing, setViewing] = useState<AgentStep | null>(null);
  const [dismissedId, setDismissedId] = useState<string>(); // approval hidden via Close, still pending
  const [gone, setGone] = useState(false); // host answered 404 to an action: treat like a refused stream
  const [takeover, setTakeoverOn] = useState(false);
  const [typed, setTyped] = useState('');
  const [secure, setSecure] = useState(false); // mask the takeover type box (passwords, 2FA codes)
  const [inputError, setInputError] = useState<string>();

  const active = useSyncExternalStore(subscribeAppState, isForeground);
  const [conn, setConn] = useState<ConnectionState>('connecting');
  // Did the host tell us anything about this session? null = it said the session doesn't exist.
  const [known, setKnown] = useState<boolean | null>(false);
  const [stats] = useState(() => new StreamStats()); // NFR-1 dev readout
  const heardWs = useRef(false); // live status wins over a slower REST snapshot

  // Silence pushes for this session only while its screen is focused AND the stream is live;
  // if the socket is down the user isn't seeing updates, so pushes must get through.
  const isLive = conn === 'live';
  useFocusEffect(useCallback(() => {
    if (!isLive) return;
    silencedBy = id;
    setOnScreenSession(id);
    return () => { if (silencedBy === id) { silencedBy = null; setOnScreenSession(null); } };
  }, [id, isLive]));

  // NFR-5: `active` (above) drops the stream in the background; pushes cover that time.

  // NFR-3: seed from GET /sessions/:id on open and on every (re)connect, so history and reconnects
  // work on a bridge that doesn't replay steps over the WebSocket.
  useEffect(() => {
    if (!host) return;
    let live = true;
    getSession(host, id).then(sess => {
      if (!live) return;
      if (!sess) return setKnown(k => (k ? k : null));
      setKnown(true);
      if (!heardWs.current) setStatus(sess.status);
      setSteps(p => [...p, ...sess.steps.filter(st => !p.some(x => x.id === st.id))].sort((a, b) => b.at - a.at));
    }).catch(() => {});
    return () => { live = false; };
  }, [host, id, isLive]);

  useEffect(() => {
    if (!host || !active) return;
    return subscribe(host, id, e => {
      setKnown(true);
      if (e.type === 'status') heardWs.current = true;
      if (__DEV__) { if (e.type === 'frame') stats.frame(); else if (e.type === 'step') stats.step(e.step.at); }
      if (e.type === 'frame') setFrame(e.data);
      else if (e.type === 'step') setSteps(p => (p.some(x => x.id === e.step.id) ? p : [e.step, ...p].sort((a, b) => b.at - a.at)));
      else if (e.type === 'status') {
        setStatus(e.status);
        if (e.status !== 'awaiting_approval') setApproval(null); // answered elsewhere or session ended
      } else if (e.type === 'approval') { setViewing(null); setApproval(e.request); } // iOS can't stack the two modals
      else if (e.type === 'takeover') setTakeoverOn(e.enabled);
    }, st => {
      setConn(st);
      // Takeover state is only trusted from the Bridge: drop it on every (re)subscribe until the replayed event arrives.
      if (st === 'connecting' || st === 'reconnecting') setTakeoverOn(false);
    });
  }, [host, id, active, stats]);

  // Leaving mid-takeover (Android back, iOS swipe, header back) must never be silent: the agent stays
  // paused while this phone holds control, so ask first and offer to hand back.
  const holdingControl = takeover && !(['done', 'failed', 'stopped'] as SessionStatus[]).includes(status) && conn !== 'closed';
  const [leaving, setLeaving] = useState(false);
  usePreventRemove(holdingControl && !leaving, ({ repeat }) => {
    if (!host) return;
    Alert.alert('You’re in control', 'The agent stays paused while you hold control. It takes over again after a few idle minutes.', [
      { text: 'Stay', style: 'cancel' },
      { text: 'Hand back and leave', onPress: () => { setLeaving(true); setTakeover(host, id, false).catch(() => {}).finally(repeat); } },
      { text: 'Leave in control', style: 'destructive', onPress: () => { setLeaving(true); repeat(); } },
    ]);
  });

  if (host === null) return <MissingHost />;
  if (!host) return <View style={[s.screen, { justifyContent: 'center' }]}><ActivityIndicator color={colors.muted} accessibilityLabel="Loading session" /></View>;
  if (known === null || (conn === 'closed' && !known)) return (
    <View style={[s.screen, { justifyContent: 'center' }]}>
      <Text style={[s.title, { textAlign: 'center' }]}>Session unavailable on this host</Text>
      <Text style={[s.muted, { textAlign: 'center' }]}>{host.name} no longer has this session. It may have been cleared or the host restarted.</Text>
    </View>
  );
  // A refused stream (4001/4004) with a REST record is shown read-only, like an ended session.
  const ended = status === 'done' || status === 'failed' || status === 'stopped' || conn === 'closed' || gone;
  const connected = conn === 'live';
  const live = takeover && !ended;
  const canAct = live && connected;

  const fail = (e: unknown) => setInputError(e instanceof Error ? e.message : String(e));
  const act = (p: Promise<unknown>) => { setInputError(undefined); return p.catch(fail); };

  const sendFollowUp = () => {
    const text = msg.trim();
    if (text) act(sendMessage(host, id, text).then(() => setMsg(m => (m.trim() === text ? '' : m))));
  };

  const toggleTakeover = async () => {
    setInputError(undefined);
    try { setTakeoverOn((await setTakeover(host, id, !takeover)).takeover); }
    catch (e) { setInputError(e instanceof Error ? e.message : String(e)); }
  };
  const input = (i: TakeoverInput) => {
    setInputError(undefined);
    sendInput(host, id, i).catch(e => setInputError(e instanceof Error ? e.message : String(e)));
  };
  // Every control: a role, a spoken label, a disabled state, and a 44 pt minimum target.
  const btn = (label: string, onPress: () => void, color = colors.card, disabled = false, a11yLabel = label) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      style={[s.smallButton, st.target, { backgroundColor: color }, disabled && { opacity: 0.4 }]}
      onPress={onPress}>
      <Text style={s.buttonText}>{label}</Text>
    </Pressable>
  );
  const shownStatus = conn === 'closed' || gone ? 'unavailable' : status.replace('_', ' ');
  const connBanner = conn === 'closed' || gone ? 'This session is gone from the host · showing the last saved record'
    : !ended && !connected && active
    ? conn === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'
    : null;

  // iOS: lift the follow-up and takeover inputs above the keyboard. The offset is the stack header
  // (status bar + 44pt nav bar). Android resizes the window itself.
  return (
    <KeyboardAvoidingView
      style={s.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top + 44 : 0}>
      {connBanner && (
        <View accessibilityLiveRegion="polite" style={{ backgroundColor: conn === 'closed' ? colors.danger : colors.card, borderRadius: 8, padding: 8, marginBottom: 8 }}>
          <Text style={[s.muted, { color: '#fff', textAlign: 'center' }]}>{connBanner}</Text>
        </View>
      )}
      {__DEV__ && !ended && <DevStats stats={stats} />}
      <View style={s.frame}>
        {frame ? <TakeoverFrame uri={frameUri(frame)} enabled={canAct} onTap={(x, y) => input({ kind: 'click', x, y })} />
               : <Text style={s.muted}>{ended ? 'Session ended · no live screen' : 'Waiting for screen…'}</Text>}
      </View>
      {/* Wraps instead of clipping when Dynamic Type makes the buttons wide. */}
      <View style={[s.row, st.wrapRow]}>
        <Text accessibilityLabel={`Status: ${shownStatus}`} style={[s.muted, { flexShrink: 1 }, status === 'awaiting_approval' && { color: colors.warn }, (status === 'failed' || conn === 'closed' || gone) && { color: colors.danger }]}>{shownStatus}</Text>
        {!ended && approval && approval.id === dismissedId && btn('Review approval', () => setDismissedId(undefined), colors.warn)}
        {!ended && status !== 'awaiting_approval' && btn(live ? 'Hand back' : 'Take over', toggleTakeover, live ? colors.warn : colors.card, !connected)}
        {!ended && !live && (status === 'paused' ? btn('Resume', () => act(control(host, id, 'resume')), undefined, !connected) : btn('Pause', () => act(control(host, id, 'pause')), undefined, !connected))}
        {/* STOP stays enabled while disconnected: it's a REST call, independent of the stream (FR-14). */}
        {!ended && btn('STOP', () => act(control(host, id, 'stop').then(() => setTakeoverOn(false))), colors.danger, false, 'Stop session')}
      </View>
      {inputError && <Text style={{ color: colors.danger, fontSize: 13, marginBottom: 6 }}>{inputError}</Text>}
      {live && (
        <View style={{ marginBottom: 8 }}>
          <Text style={[s.muted, { color: colors.warn, marginBottom: 6 }]}>
            {connected ? "You're in control: tap the screen to click." : 'Input paused until the connection is back.'}
          </Text>
          <View style={[s.row, { marginVertical: 0 }]}>
            <TextInput
              accessibilityLabel={secure ? 'Text to type on host, hidden' : 'Text to type on host'}
              style={[s.input, { flex: 1, marginBottom: 0 }]}
              placeholder={secure ? 'Secret text (hidden)…' : 'Type on host…'}
              secureTextEntry={secure}
              textContentType={secure ? 'oneTimeCode' : 'none'}
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              editable={canAct}
              value={typed}
              onChangeText={setTyped}
              returnKeyType="send"
              submitBehavior="submit"
              onSubmitEditing={() => { if (typed) { input({ kind: 'type', text: typed }); setTyped(''); } }}
            />
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: secure }}
              accessibilityLabel="Hide what I type"
              style={[s.smallButton, st.target, { backgroundColor: secure ? colors.warn : colors.card, paddingHorizontal: 12 }]}
              onPress={() => setSecure(v => !v)}>
              <Text style={[s.buttonText, secure && { color: '#000' }]}>{secure ? '🔒' : '🔓'}</Text>
            </Pressable>
            {btn('Type', () => { if (typed) { input({ kind: 'type', text: typed }); setTyped(''); } }, undefined, !canAct)}
          </View>
          <View style={[s.row, st.wrapRow, { justifyContent: 'flex-start', marginVertical: 6 }]}>
            {['Enter', 'Tab', 'Escape', 'Backspace'].map(k => (
              <Pressable
                key={k}
                accessibilityRole="button"
                accessibilityLabel={`Press ${k} on host`}
                accessibilityState={{ disabled: !canAct }}
                disabled={!canAct}
                style={[s.smallButton, st.target, { backgroundColor: colors.card, marginLeft: 0, marginRight: 8, marginBottom: 6, paddingHorizontal: 12 }, !canAct && { opacity: 0.4 }]}
                onPress={() => input({ kind: 'key', key: k })}>
                <Text style={s.buttonText}>{k === 'Backspace' ? '⌫' : k === 'Escape' ? 'Esc' : k}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
      <FlatList
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListEmptyComponent={
          <Text style={[s.muted, { textAlign: 'center', marginTop: 16 }]}>
            {ended ? 'Ended session · no live data. The host kept no steps for it.' : known ? 'No steps yet.' : 'Loading session…'}
          </Text>
        }
        data={steps}
        keyExtractor={st => st.id}
        renderItem={({ item }) => (
          <Pressable
            style={s.card}
            disabled={!item.screenshotUrl}
            onPress={() => setViewing(item)}
            accessibilityRole={item.screenshotUrl ? 'button' : 'text'}
            accessibilityLabel={[item.summary, item.action, item.screenshotUrl && 'has screenshot'].filter(Boolean).join(', ')}
            accessibilityHint={item.screenshotUrl ? 'Shows the screenshot from this step' : undefined}>
            <Text style={s.text}>{item.summary}</Text>
            {item.action && <Text style={s.muted}>{item.action}{item.screenshotUrl ? '  ·  🖼' : ''}</Text>}
          </Pressable>
        )}
      />
      <StepScreenshot host={host} step={viewing} onClose={() => setViewing(null)} />
      <ApprovalSheet
        request={ended || !approval || approval.id === dismissedId ? null : approval} // never on an ended session
        frame={frame}
        connected={connected}
        onClose={() => setDismissedId(approval?.id)}
        onGone={() => {
          // A 404 may mean just this request is gone (answered elsewhere) or the whole session is
          // (host restarted). Ask the host which, and only then land on the saved-record state.
          setApproval(null);
          getSession(host, id).then(sess => { if (!sess) setGone(true); }).catch(() => {});
        }}
        onStop={() => control(host, id, 'stop').then(() => setApproval(null))}
        onAnswer={async approve => {
          if (!approval) return;
          await answerApproval(host, id, approval.id, approve);
          setApproval(null);
        }}
      />
      {!ended && !live && (
        <View style={s.row}>
          <TextInput accessibilityLabel="Follow-up message to the agent" style={[s.input, { flex: 1, marginBottom: 0 }]} placeholder="Follow-up…" placeholderTextColor={colors.muted} value={msg} onChangeText={setMsg} editable={connected}
            returnKeyType="send" submitBehavior="submit" onSubmitEditing={sendFollowUp} />
          {btn('Send', sendFollowUp, undefined, !connected, 'Send follow-up')}
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  target: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center' },
  wrapRow: { flexWrap: 'wrap', rowGap: 6 },
});
