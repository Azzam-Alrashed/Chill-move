import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Switch, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useHost } from '../../src/useHost';
import { MissingHost } from '../../src/components/MissingHost';
import { getRules, setRules } from '../../src/api/bridge';
import { ApprovalRules } from '../../src/types';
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
  const host = useHost(id);
  const [rules, setLocal] = useState<ApprovalRules>();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0); // bumped by Try again

  useEffect(() => {
    if (host) getRules(host).then(setLocal).catch(e => setError(`Couldn’t load rules: ${e.message}`));
  }, [host, attempt]);

  // Saves go out one at a time, in the order the switches were flipped, so responses can't arrive
  // out of order. The Bridge's answer replaces local state only once nothing else is waiting;
  // a failed save puts back just its own switch.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const waiting = useRef(0);
  const toggle = (key: keyof ApprovalRules, value: boolean) => {
    if (!host || !rules) return;
    setLocal(r => r && { ...r, [key]: value }); // optimistic
    setError(undefined);
    waiting.current++;
    queue.current = queue.current.then(async () => {
      try {
        const saved = await setRules(host, { [key]: value });
        if (--waiting.current === 0) setLocal(saved);
      } catch (e) {
        waiting.current--;
        setLocal(r => r && { ...r, [key]: !value });
        setError(`Couldn't save: ${e instanceof Error ? e.message : e}`);
      }
    });
  };

  if (host === null) return <MissingHost />;

  return (
    <View style={s.screen}>
      <Text style={[s.muted, { marginBottom: 12 }]}>The agent on {host?.name ?? 'this host'} pauses and asks you before:</Text>
      {error && <Text accessibilityRole="alert" style={{ color: colors.danger, marginBottom: 12 }}>{error}</Text>}
      {error && !rules && (
        <Pressable accessibilityRole="button" style={[s.button, { backgroundColor: colors.card }]} onPress={() => { setError(undefined); setAttempt(n => n + 1); }}>
          <Text style={s.buttonText}>Try again</Text>
        </Pressable>
      )}
      {!rules && !error && <ActivityIndicator color={colors.muted} accessibilityLabel="Loading rules" />}
      {rules && ITEMS.map(it => (
        <View key={it.key} style={[s.card, { flexDirection: 'row', alignItems: 'center' }]}>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>{it.label}</Text>
            <Text style={s.muted}>{it.hint}</Text>
          </View>
          <Switch accessibilityLabel={it.label} accessibilityHint={it.hint} value={rules[it.key]} onValueChange={v => toggle(it.key, v)} trackColor={{ true: colors.ok }} />
        </View>
      ))}
    </View>
  );
}
