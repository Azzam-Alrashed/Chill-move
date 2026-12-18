import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Switch, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useHost } from '../../src/useHost';
import { MissingHost } from '../../src/components/MissingHost';
import { getNotifyPrefs, setNotifyPrefs } from '../../src/api/notifyPrefs';
import { NotificationPrefs } from '../../src/types';
import { pushAvailability } from '../../src/notifications';
import { s, colors } from '../../src/theme';

const NO_PUSH = {
  simulator: 'Simulators can’t receive pushes, so these switches have no effect here.',
  denied: 'Notifications are turned off for Chill Move in this phone’s settings, so nothing will arrive whatever is chosen here.',
  unavailable: 'This phone couldn’t get a push token (push isn’t set up in this build, or the request failed), so nothing will arrive here.',
};

const ITEMS: { key: keyof NotificationPrefs; label: string; hint: string }[] = [
  { key: 'approval', label: 'Approval needed', hint: 'The agent is waiting for you to approve an action' },
  { key: 'done', label: 'Task done', hint: 'A session finished successfully' },
  { key: 'failed', label: 'Task failed', hint: 'A session ended with an error' },
];

/** Per-host notification settings (FR-16). Stored on the host's Bridge. */
export default function NotifySettings() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const host = useHost(id);
  const [prefs, setLocal] = useState<NotificationPrefs>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (host) getNotifyPrefs(host).then(setLocal).catch(e => setError(`Couldn't load settings: ${e.message}`));
  }, [host]);

  // The switches only matter if this phone can receive pushes at all.
  const [push, setPush] = useState<Awaited<ReturnType<typeof pushAvailability>>>();
  useEffect(() => { pushAvailability().then(setPush, () => {}); }, []);

  // Saves go out one at a time, in the order the switches were flipped, so responses can't arrive
  // out of order. The Bridge's answer replaces local state only once nothing else is waiting;
  // a failed save puts back just its own switch. (Same scheme as the approval rules screen.)
  const queue = useRef<Promise<void>>(Promise.resolve());
  const waiting = useRef(0);
  const toggle = (key: keyof NotificationPrefs, value: boolean) => {
    if (!host || !prefs) return;
    setLocal(p => p && { ...p, [key]: value }); // optimistic
    setError(undefined);
    waiting.current++;
    queue.current = queue.current.then(async () => {
      try {
        const saved = await setNotifyPrefs(host, { [key]: value });
        if (--waiting.current === 0) setLocal(saved);
      } catch (e) {
        waiting.current--;
        setLocal(p => p && { ...p, [key]: !value });
        setError(`Couldn't save: ${e instanceof Error ? e.message : e}`);
      }
    });
  };

  if (host === null) return <MissingHost />;

  return (
    <View style={s.screen}>
      <Stack.Screen options={{ title: 'Notifications' }} />
      <Text style={[s.muted, { marginBottom: 12 }]}>Send a push from {host?.name ?? 'this host'} when:</Text>
      {push && push !== 'ok' && <Text style={[s.muted, { color: colors.warn, marginBottom: 12 }]}>⚠︎ {NO_PUSH[push]}</Text>}
      {error && <Text style={{ color: colors.danger, marginBottom: 12 }}>{error}</Text>}
      {!prefs && !error && <ActivityIndicator color={colors.muted} />}
      {prefs && ITEMS.map(it => (
        <View key={it.key} style={[s.card, { flexDirection: 'row', alignItems: 'center' }]}>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>{it.label}</Text>
            <Text style={s.muted}>{it.hint}</Text>
          </View>
          <Switch accessibilityLabel={it.label} value={prefs[it.key]} onValueChange={v => toggle(it.key, v)} trackColor={{ true: colors.ok }} />
        </View>
      ))}
      {prefs && !prefs.approval && (
        <Text style={[s.muted, { color: colors.warn, marginTop: 4 }]}>
          With approval pushes off, a paused agent waits silently until you open the app.
        </Text>
      )}
    </View>
  );
}
