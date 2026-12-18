import { useEffect, useState } from 'react';
import { ActivityIndicator, Switch, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { listHosts } from '../../src/store/hosts';
import { getNotifyPrefs, setNotifyPrefs } from '../../src/api/notifyPrefs';
import { Host, NotificationPrefs } from '../../src/types';
import { s, colors } from '../../src/theme';

const ITEMS: { key: keyof NotificationPrefs; label: string; hint: string }[] = [
  { key: 'approval', label: 'Approval needed', hint: 'The agent is waiting for you to approve an action' },
  { key: 'done', label: 'Task done', hint: 'A session finished successfully' },
  { key: 'failed', label: 'Task failed', hint: 'A session ended with an error' },
];

/** Per-host notification settings (FR-16). Stored on the host's Bridge. */
export default function NotifySettings() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [host, setHost] = useState<Host>();
  const [prefs, setLocal] = useState<NotificationPrefs>();
  const [error, setError] = useState<string>();

  useEffect(() => { listHosts().then(hs => setHost(hs.find(h => h.id === id))); }, [id]);
  useEffect(() => {
    if (host) getNotifyPrefs(host).then(setLocal).catch(e => setError(`Couldn't load settings: ${e.message}`));
  }, [host]);

  const toggle = async (key: keyof NotificationPrefs, value: boolean) => {
    if (!host || !prefs) return;
    const prev = prefs;
    setLocal({ ...prefs, [key]: value }); // optimistic
    setError(undefined);
    try { setLocal(await setNotifyPrefs(host, { [key]: value })); }
    catch (e) { setLocal(prev); setError(`Couldn't save: ${e instanceof Error ? e.message : e}`); }
  };

  return (
    <View style={s.screen}>
      <Stack.Screen options={{ title: 'Notifications' }} />
      <Text style={[s.muted, { marginBottom: 12 }]}>Send a push from {host?.name ?? 'this host'} when:</Text>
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
