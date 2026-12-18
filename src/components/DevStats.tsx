import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

/**
 * NFR-1 measurement (dev builds only): frames per second received and step latency, from the step's
 * `at` (host clock) to its arrival on the phone. On the iOS simulator both clocks are the Mac's, so the
 * latency is real; on a device it includes any clock skew between phone and host.
 */
export class StreamStats {
  private frames: number[] = [];
  private latencies: number[] = [];
  /** Steps more than this old on arrival are replays (connect, REST seeding), not live latency. */
  static REPLAY_MS = 10_000;

  frame(now = Date.now()) { this.frames.push(now); }
  step(at: number, now = Date.now()) {
    const ms = now - at;
    if (ms >= 0 && ms < StreamStats.REPLAY_MS) this.latencies.push(ms);
    if (this.latencies.length > 50) this.latencies.shift();
  }
  snapshot(now = Date.now()) {
    this.frames = this.frames.filter(t => now - t < 1000);
    const l = this.latencies;
    const sorted = [...l].sort((a, b) => a - b);
    return {
      fps: this.frames.length,
      last: l.length ? l[l.length - 1] : undefined,
      p50: sorted.length ? sorted[Math.floor(sorted.length / 2)] : undefined,
      max: sorted.length ? sorted[sorted.length - 1] : undefined,
      n: l.length,
    };
  }
}

export function DevStats({ stats }: { stats: StreamStats }) {
  const [snap, setSnap] = useState(() => stats.snapshot());
  useEffect(() => { const t = setInterval(() => setSnap(stats.snapshot()), 500); return () => clearInterval(t); }, [stats]);
  const ms = (v?: number) => (v === undefined ? '–' : `${v} ms`);
  const fpsOk = snap.fps >= 5, latOk = snap.p50 === undefined || snap.p50 < 1000;
  return (
    <View pointerEvents="none" style={st.box} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text style={[st.text, !fpsOk && st.bad]}>{snap.fps} fps (target ≥5)</Text>
      <Text style={[st.text, !latOk && st.bad]}>
        step p50 {ms(snap.p50)} · last {ms(snap.last)} · max {ms(snap.max)} · n={snap.n} (target &lt;1 s)
      </Text>
    </View>
  );
}

const st = StyleSheet.create({
  box: { backgroundColor: 'rgba(0,0,0,0.75)', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 3, marginBottom: 6 },
  text: { color: '#30d158', fontFamily: 'Menlo', fontSize: 11 },
  bad: { color: '#ff453a' },
});
