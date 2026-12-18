import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, ImageURISource, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { AgentStep, Host } from '../types';
import { screenshotSource } from '../api/history';
import { colors } from '../theme';

/** Full-screen viewer for one step's screenshot (FR-10). Tap anywhere to close. */
export function StepScreenshot({ host, step, onClose }: { host: Host; step: AgentStep | null; onClose: () => void }) {
  const [src, setSrc] = useState<ImageURISource>();
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');

  useEffect(() => {
    setSrc(undefined); setState('loading');
    if (!step?.screenshotUrl) return;
    let cancelled = false; // a lookup for a step that is no longer shown must not win
    screenshotSource(host, step.screenshotUrl).then(src => { if (!cancelled) setSrc(src); }, () => { if (!cancelled) setState('error'); });
    return () => { cancelled = true; };
  }, [host, step]);

  return (
    <Modal visible={!!step} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={st.backdrop} onPress={onClose} accessibilityLabel="Close screenshot">
        <Text style={st.caption}>{step?.summary}</Text>
        {step?.action && <Text style={st.action}>{step.action}</Text>}
        <View style={st.frame}>
          {src && <Image source={src} style={StyleSheet.absoluteFill} resizeMode="contain" onLoad={() => setState('ok')} onError={() => setState('error')} />}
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
