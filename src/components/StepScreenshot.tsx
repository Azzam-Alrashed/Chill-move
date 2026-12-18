import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, ImageURISource, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { AgentStep, Host } from '../types';
import { screenshotSource } from '../api/history';
import { colors } from '../theme';

/** Full-screen viewer for one step's screenshot (FR-10). Tap anywhere to close. */
export function StepScreenshot({ host, step, onClose }: { host: Host; step: AgentStep | null; onClose: () => void }) {
  // What was loaded, tagged with the screenshot it belongs to; anything for another step counts as "loading".
  const key = step?.screenshotUrl;
  const [loaded, setLoaded] = useState<{ key: string; src?: ImageURISource; state: 'loading' | 'ok' | 'error' }>();
  const current = loaded && loaded.key === key ? loaded : undefined;
  const src = current?.src;
  const state = current?.state ?? 'loading';
  const mark = (next: 'ok' | 'error') => setLoaded(l => (l && l.key === key ? { ...l, state: next } : l));

  useEffect(() => {
    if (!key) return;
    let cancelled = false; // a lookup for a step that is no longer shown must not win
    screenshotSource(host, key).then(
      found => { if (!cancelled) setLoaded(l => (l?.key === key && l.state === 'ok' ? l : { key, src: found, state: 'loading' })); },
      () => { if (!cancelled) setLoaded({ key, state: 'error' }); },
    );
    return () => { cancelled = true; };
  }, [host, key]);

  return (
    <Modal visible={!!step} transparent statusBarTranslucent animationType="fade" onRequestClose={onClose}>
      <Pressable style={st.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close screenshot" accessibilityViewIsModal>
        <Text style={st.caption}>{step?.summary}</Text>
        {step?.action && <Text style={st.action}>{step.action}</Text>}
        <View style={st.frame}>
          {src && <Image accessible accessibilityRole="image" accessibilityLabel={`Screenshot: ${step?.summary ?? ''}`} source={src} style={StyleSheet.absoluteFill} resizeMode="contain" onLoad={() => mark('ok')} onError={() => mark('error')} />}
          {state === 'loading' && <ActivityIndicator color={colors.muted} />}
          {state === 'error' && <Text style={st.muted}>Screenshot unavailable</Text>}
        </View>
        <Text style={st.muted}>Tap to close</Text>
      </Pressable>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center', padding: 16 },
  caption: { color: colors.text, fontSize: 16, fontWeight: '600', marginBottom: 4 },
  action: { color: colors.muted, fontFamily: 'Menlo', fontSize: 13, marginBottom: 12 },
  frame: { width: '100%', aspectRatio: 16 / 10, backgroundColor: colors.card, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  muted: { color: colors.muted, fontSize: 13, textAlign: 'center' },
});
