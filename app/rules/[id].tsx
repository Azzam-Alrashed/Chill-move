import { useEffect, useState } from 'react';
import { ActivityIndicator, Switch, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { listHosts } from '../../src/store/hosts';
import { getRules, setRules } from '../../src/api/bridge';
import { ApprovalRules, Host } from '../../src/types';
import { s, colors } from '../../src/theme';

const ITEMS: { key: keyof ApprovalRules; label: string; hint: string }[] = [
  { key: 'purchases', label: 'Purchases & payments', hint: 'Checkouts, bookings, subscriptions' },
  { key: 'messages', label: 'Sending messages', hint: 'Email, chat, posts, invites' },
  { key: 'deletions', label: 'Deleting things', hint: 'Files, emails, accounts, data' },
  { key: 'credentials', label: 'Passwords & logins', hint: 'Entering credentials or 2FA codes' },
  { key: 'everyAction', label: 'Every action', hint: 'Ask before every click and keystroke' },
];

/** Per-host approval rules (FR-15). Stored on the host's Bridge. */
export default function Rules() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [host, setHost] = useState<Host>();
  const [rules, setLocal] = useState<ApprovalRules>();
  const [error, setError] = useState<string>();

  useEffect(() => { listHosts().then(hs => setHost(hs.find(h => h.id === id))); }, [id]);
  useEffect(() => {
    if (host) getRules(host).then(setLocal).catch(e => setError(`Couldn't load rules: ${e.message}`));
  }, [host]);

  const toggle = async (key: keyof ApprovalRules, value: boolean) => {
    if (!host || !rules) return;
    const prev = rules;
    setLocal({ ...rules, [key]: value }); // optimistic
    setError(undefined);
    try { setLocal(await setRules(host, { [key]: value })); }
    catch (e) { setLocal(prev); setError(`Couldn't save: ${e instanceof Error ? e.message : e}`); }
  };

  return (
    <View style={s.screen}>
      <Text style={[s.muted, { marginBottom: 12 }]}>The agent on {host?.name ?? 'this host'} pauses and asks you before:</Text>
      {error && <Text style={{ color: colors.danger, marginBottom: 12 }}>{error}</Text>}
      {!rules && !error && <ActivityIndicator color={colors.muted} />}
      {rules && ITEMS.map(it => (
        <View key={it.key} style={[s.card, { flexDirection: 'row', alignItems: 'center' }]}>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>{it.label}</Text>
            <Text style={s.muted}>{it.hint}</Text>
          </View>
          <Switch accessibilityLabel={it.label} value={rules[it.key]} onValueChange={v => toggle(it.key, v)} trackColor={{ true: colors.ok }} />
        </View>
      ))}
    </View>
  );
}
