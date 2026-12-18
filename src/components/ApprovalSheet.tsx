import { ComponentRef, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, findNodeHandle, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { ApprovalRequest } from '../types';
import { colors } from '../theme';
import { frameUri } from '../frame';
import { BridgeError } from '../api/bridge';

interface Props {
  request: ApprovalRequest | null;
  frame?: string;
  onAnswer: (approve: boolean) => Promise<void>;
  /** Kill switch (FR-14): the sheet covers the session's STOP button, so it carries its own. */
  onStop: () => Promise<unknown>;
  /** False while the stream is down: answers are held back and the sheet says so. */
  connected: boolean;
  /** Hide the sheet without answering. The request stays pending; the session screen can reopen it. */
  onClose: () => void;
  /** The host no longer knows this session or request (404): leave the sheet for the saved-record state. */
  onGone: () => void;
}

/** True when the error means the session or request no longer exists on the host. */
const isGone = (e: unknown) =>
  e instanceof BridgeError
    ? e.status === 404 || e.code === 'not_found'
    : /\b404\b|not_found|unknown session|no such pending/i.test(e instanceof Error ? e.message : String(e)); // fallback for non-Bridge errors

/** Plain words for the user: never paths, status codes or stack text. */
function friendly(e: unknown, action: 'answer' | 'stop'): string {
  if (e instanceof BridgeError) {
    if (e.status === 401) return 'The host no longer accepts this phone. Pair it again.';
    if (e.status === 409 || e.code === 'invalid_state') return action === 'stop' ? 'The session has already ended.' : 'This request was already answered or the session ended.';
    if (e.status === 400) return 'The host didn’t understand that answer. Try again.';
  }
  const m = e instanceof Error ? e.message : String(e);
  if (/network request failed|failed to fetch|timeout|offline/i.test(m)) return 'Can’t reach the host. Check the connection and try again.';
  if (/\b401\b|unauthori[sz]ed/i.test(m)) return 'The host no longer accepts this phone. Pair it again.';
  if (/\b409\b|invalid_state/i.test(m)) return action === 'stop' ? 'The session has already ended.' : 'This request was already answered or the session ended.';
  return action === 'stop' ? 'Couldn’t stop the session. Try again.' : 'Couldn’t send your answer. Try again.';
}

const ARM_DELAY_MS = 700;

/** Bottom sheet shown when the agent asks before a sensitive action (FR-11). */
export function ApprovalSheet({ request, frame, onAnswer, onStop, connected, onClose, onGone }: Props) {
  const [busy, setBusy] = useState<'approve' | 'deny' | 'stop' | null>(null);
  // An error belongs to the request it happened on, so it is stored with that request's id.
  const [failure, setFailure] = useState<{ id?: string; message: string }>();
  const error = failure && failure.id === request?.id ? failure.message : undefined;
  const setError = (message: string | undefined) => setFailure(message === undefined ? undefined : { id: request?.id, message });

  // The sheet can slide in under a finger already on its way to something else, so Approve and Deny
  // ignore taps for a moment after each new request appears. STOP is never held back.
  const [armedId, setArmedId] = useState<string>();
  const requestId = request?.id;
  useEffect(() => {
    // No request: disarm, so the same request showing again (after a reconnect) waits again.
    const t = setTimeout(() => setArmedId(requestId), requestId ? ARM_DELAY_MS : 0);
    return () => clearTimeout(t);
  }, [requestId]);
  const armed = !!requestId && armedId === requestId;

  // VoiceOver/TalkBack: announce the request and move focus into the sheet when it appears, so screen
  // reader users aren't left on the covered screen behind it.
  const titleRef = useRef<ComponentRef<typeof View>>(null);
  const onShow = () => {
    AccessibilityInfo.announceForAccessibility(`Approval needed: ${request?.description ?? ''}`);
    const node = findNodeHandle(titleRef.current);
    if (node) setTimeout(() => AccessibilityInfo.setAccessibilityFocus(node), 100);
  };

  const answer = async (approve: boolean) => {
    if (!armed || !connected) return;
    setBusy(approve ? 'approve' : 'deny');
    setError(undefined);
    try { await onAnswer(approve); }
    catch (e) { if (isGone(e)) onGone(); else setError(friendly(e, 'answer')); }
    finally { setBusy(null); }
  };

  const stop = async () => {
    setBusy('stop');
    setError(undefined);
    try { await onStop(); }
    catch (e) { if (isGone(e)) onGone(); else setError(friendly(e, 'stop')); }
    finally { setBusy(null); }
  };

  // Android back and the Close control both hide the sheet without answering: a modal must never trap the user.
  return (
    <Modal visible={!!request} transparent statusBarTranslucent animationType="slide" onRequestClose={onClose} onShow={onShow}>
      <View style={st.backdrop}>
        <View style={st.sheet} accessibilityViewIsModal importantForAccessibility="yes">
          <View style={st.header}>
            <View ref={titleRef} accessible accessibilityRole="header" accessibilityLabel="Approval needed" style={{ flexShrink: 1 }}>
              <Text style={st.badge}>⚠︎ APPROVAL NEEDED</Text>
            </View>
            {/* Stop stays enabled even while an answer is in flight. */}
            <Pressable accessibilityRole="button" accessibilityLabel="Stop session" accessibilityState={{ disabled: busy === 'stop', busy: busy === 'stop' }} disabled={busy === 'stop'} style={st.stop} onPress={stop}>
              {busy === 'stop' ? <ActivityIndicator color="#fff" size="small" /> : <Text style={st.stopText}>■ STOP</Text>}
            </Pressable>
          </View>
          <Text style={st.desc}>{request?.description}</Text>
          {frame && <Image accessible accessibilityRole="image" accessibilityLabel="Host screen when the request was made" source={{ uri: frameUri(frame) }} style={st.frame} resizeMode="contain" />}
          {connected
            ? <Text style={st.hint}>The agent is paused until you decide.</Text>
            : <Text style={[st.hint, { color: colors.warn }]} accessibilityLiveRegion="polite">Connection lost, reconnecting… Approve and Deny are paused.</Text>}
          {error && <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={st.error}>{error}</Text>}
          <View style={st.row}>
            <Pressable accessibilityRole="button" accessibilityLabel="Deny this action" accessibilityState={{ disabled: !!busy || !armed || !connected, busy: busy === 'deny' }} disabled={!!busy || !armed || !connected} style={[st.btn, { backgroundColor: colors.danger }, (!!busy || !armed || !connected) && st.dim]} onPress={() => answer(false)}>
              {busy === 'deny' ? <ActivityIndicator color="#fff" /> : <Text style={st.btnText}>Deny</Text>}
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Approve this action" accessibilityState={{ disabled: !!busy || !armed || !connected, busy: busy === 'approve' }} disabled={!!busy || !armed || !connected} style={[st.btn, { backgroundColor: colors.ok }, (!!busy || !armed || !connected) && st.dim]} onPress={() => answer(true)}>
              {busy === 'approve' ? <ActivityIndicator color="#000" /> : <Text style={[st.btnText, { color: '#000' }]}>Approve</Text>}
            </Pressable>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close without answering" style={st.close} onPress={onClose}>
            <Text style={st.closeText}>Close: decide later</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 40 },
  header: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  badge: { color: colors.warn, fontWeight: '700', fontSize: 13, letterSpacing: 1 },
  stop: { backgroundColor: colors.danger, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 12, minWidth: 72, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  stopText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  desc: { color: colors.text, fontSize: 18, fontWeight: '600', marginBottom: 12 },
  frame: { width: '100%', aspectRatio: 16 / 10, borderRadius: 10, backgroundColor: '#000', marginBottom: 12 },
  hint: { color: colors.muted, fontSize: 13, marginBottom: 12 },
  error: { color: colors.danger, fontSize: 13, marginBottom: 12 },
  row: { flexDirection: 'row', gap: 12 },
  btn: { flex: 1, borderRadius: 12, paddingVertical: 16, alignItems: 'center' },
  dim: { opacity: 0.5 },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  close: { alignItems: 'center', justifyContent: 'center', minHeight: 44, paddingVertical: 14, marginTop: 6 },
  closeText: { color: colors.muted, fontSize: 15, fontWeight: '600' },
});
