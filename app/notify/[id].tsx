import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Switch, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useHost } from '../../src/useHost';
import { MissingHost } from '../../src/components/MissingHost';
import { getNotifyPrefs, NoPushTokenError, setNotifyPrefs } from '../../src/api/notifyPrefs';
import { NotificationPrefs } from '../../src/types';
import { pushAvailability } from '../../src/notifications';
import { s, colors } from '../../src/theme';

const NO_PUSH = {
  simulator: 'Simulators can’t receive pushes, so these switches have no effect here.',
  denied: 'Notifications are turned off for Chill Move in this phone’s settings, so nothing will arrive whatever is chosen here.',
  unavailable: 'This phone couldn’t get a push token (push isn’t set up in this build, or the request failed), so nothing will arrive here.',
};

// Shown, switched off and disabled, when this phone has no push token and so has no settings on the Bridge.
const NOTHING: NotificationPrefs = { approval: false, done: false, failed: false };
const isNoToken = (e: unknown) => e instanceof NoPushTokenError || (e instanceof Error && e.name === 'NoPushTokenError');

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
  const [attempt, setAttempt] = useState(0); // bumped by Try again

  // Settings are kept per phone, keyed by its push token; without a token there is nothing to load or save.
  const [noToken, setNoToken] = useState(false);

  useEffect(() => {
    if (host) getNotifyPrefs(host).then(setLocal).catch(e => (isNoToken(e) ? setNoToken(true) : setError(`Couldn’t load settings: ${e.message}`)));
  }, [host, attempt]);

  // The switches only matter if this phone can receive pushes at all.
  const [push, setPush] = useState<Awaited<ReturnType<typeof pushAvailability>>>();
  useEffect(() => { pushAvailability().then(setPush, () => {}); }, []);

  // Saves go out one at a time, in the order the switches were flipped, so responses can't arrive
  // out of order. The Bridge's answer replaces local state only once nothing else is waiting;
  // a failed save puts back just its own switch. (Same scheme as the approval rules screen.)
  const queue = useRef<Promise<void>>(Promise.resolve());
  const waiting = useRef(0);
  const toggle = (key: keyof NotificationPrefs, value: boolean) => {
    if (!host || !prefs || noToken) return;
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
        if (isNoToken(e)) setNoToken(true); // e.g. permission was turned off while this screen was open
        else setError(`Couldn't save: ${e instanceof Error ? e.message : e}`);
      }
    });
  };

  if (host === null) return <MissingHost />;
  const why = push && push !== 'ok' ? push : noToken ? 'unavailable' : undefined;
  const shown = noToken ? NOTHING : prefs;

  return (
    <View style={s.screen}>
      <Stack.Screen options={{ title: 'Notifications' }} />
      <Text style={[s.muted, { marginBottom: 12 }]}>Send a push from {host?.name ?? 'this host'} when:</Text>
      {why && <Text style={[s.muted, { color: colors.warn, marginBottom: 12 }]}>⚠︎ {NO_PUSH[why]}</Text>}
      {error && <Text accessibilityRole="alert" style={{ color: colors.danger, marginBottom: 12 }}>{error}</Text>}
      {error && !shown && (
        <Pressable accessibilityRole="button" style={[s.button, { backgroundColor: colors.card }]} onPress={() => { setError(undefined); setAttempt(n => n + 1); }}>
          <Text style={s.buttonText}>Try again</Text>
        </Pressable>
      )}
      {!shown && !error && <ActivityIndicator color={colors.muted} accessibilityLabel="Loading settings" />}
      {shown && ITEMS.map(it => (
        <View key={it.key} style={[s.card, { flexDirection: 'row', alignItems: 'center' }, noToken && { opacity: 0.5 }]}>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>{it.label}</Text>
            <Text style={s.muted}>{it.hint}</Text>
          </View>
          <Switch accessibilityLabel={it.label} accessibilityHint={it.hint} accessibilityState={{ disabled: noToken, checked: !!shown[it.key] }} disabled={noToken} value={shown[it.key]} onValueChange={v => toggle(it.key, v)} trackColor={{ true: colors.ok }} />
        </View>
      ))}
      {!noToken && prefs && !prefs.approval && (
        <Text style={[s.muted, { color: colors.warn, marginTop: 4 }]}>
          With approval pushes off, a paused agent waits silently until you open the app.
        </Text>
      )}
    </View>
  );
}
