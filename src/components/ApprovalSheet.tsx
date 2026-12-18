import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { ApprovalRequest } from '../types';
import { colors } from '../theme';
import { frameUri } from '../frame';

interface Props {
  request: ApprovalRequest | null;
  frame?: string;
  onAnswer: (approve: boolean) => Promise<void>;
  /** Kill switch (FR-14): the sheet covers the session's STOP button, so it carries its own. */
  onStop: () => Promise<unknown>;
}

const ARM_DELAY_MS = 700;

/** Bottom sheet shown when the agent asks before a sensitive action (FR-11). */
export function ApprovalSheet({ request, frame, onAnswer, onStop }: Props) {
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

  const answer = async (approve: boolean) => {
    if (!armed) return;
    setBusy(approve ? 'approve' : 'deny');
    setError(undefined);
    try { await onAnswer(approve); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(null); }
  };

  const stop = async () => {
    setBusy('stop');
    setError(undefined);
    try { await onStop(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(null); }
  };

  return (
    <Modal visible={!!request} transparent animationType="slide" onRequestClose={() => {}}>
      <View style={st.backdrop}>
        <View style={st.sheet}>
          <View style={st.header}>
            <Text style={st.badge}>⚠︎ APPROVAL NEEDED</Text>
            {/* Stop stays enabled even while an answer is in flight. */}
            <Pressable accessibilityRole="button" accessibilityLabel="Stop session" disabled={busy === 'stop'} style={st.stop} onPress={stop}>
              {busy === 'stop' ? <ActivityIndicator color="#fff" size="small" /> : <Text style={st.stopText}>■ STOP</Text>}
            </Pressable>
          </View>
          <Text style={st.desc}>{request?.description}</Text>
          {frame && <Image source={{ uri: frameUri(frame) }} style={st.frame} resizeMode="contain" />}
          <Text style={st.hint}>The agent is paused until you decide.</Text>
          {error && <Text style={st.error}>{error}</Text>}
          <View style={st.row}>
            <Pressable accessibilityRole="button" disabled={!!busy || !armed} style={[st.btn, { backgroundColor: colors.danger }, (!!busy || !armed) && st.dim]} onPress={() => answer(false)}>
              {busy === 'deny' ? <ActivityIndicator color="#fff" /> : <Text style={st.btnText}>Deny</Text>}
            </Pressable>
            <Pressable accessibilityRole="button" disabled={!!busy || !armed} style={[st.btn, { backgroundColor: colors.ok }, (!!busy || !armed) && st.dim]} onPress={() => answer(true)}>
              {busy === 'approve' ? <ActivityIndicator color="#000" /> : <Text style={[st.btnText, { color: '#000' }]}>Approve</Text>}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 40 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  badge: { color: colors.warn, fontWeight: '700', fontSize: 13, letterSpacing: 1 },
  stop: { backgroundColor: colors.danger, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 12, minWidth: 72, alignItems: 'center' },
  stopText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  desc: { color: colors.text, fontSize: 18, fontWeight: '600', marginBottom: 12 },
  frame: { width: '100%', aspectRatio: 16 / 10, borderRadius: 10, backgroundColor: '#000', marginBottom: 12 },
  hint: { color: colors.muted, fontSize: 13, marginBottom: 12 },
  error: { color: colors.danger, fontSize: 13, marginBottom: 12 },
  row: { flexDirection: 'row', gap: 12 },
  btn: { flex: 1, borderRadius: 12, paddingVertical: 16, alignItems: 'center' },
  dim: { opacity: 0.5 },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
