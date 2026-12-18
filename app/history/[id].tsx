import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useHost } from '../../src/useHost';
import { MissingHost } from '../../src/components/MissingHost';
import { listSessions } from '../../src/api/history';
import { Host, SessionStatus, SessionSummary } from '../../src/types';
import { s, colors } from '../../src/theme';

const PAGE = 20;
const tint: Record<SessionStatus, string> = {
  running: colors.accent, paused: colors.warn, awaiting_approval: colors.warn,
  done: colors.ok, failed: colors.danger, stopped: colors.muted,
};

// Dates follow the device's language and 12/24-hour setting but are always Gregorian: session times get
// compared with the host computer's own logs and clock, which are Gregorian whatever the phone's region.
const when = (ts: number) => new Date(ts).toLocaleString(undefined, { calendar: 'gregory', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const dur = (a: number, b: number | null) => {
  if (!b) return '';
  const sec = Math.round((b - a) / 1000);
  return sec < 60 ? ` · ${sec}s` : ` · ${Math.floor(sec / 60)}m ${sec % 60}s`;
};

/** Past sessions on one host (FR-7). */
export default function History() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const host = useHost(id);
  const [items, setItems] = useState<SessionSummary[]>();
  const [more, setMore] = useState(true);
  // 'first' = nothing shown yet, 'pull' = pull-to-refresh, 'more' = next page, 'quiet' = refresh on focus.
  const [busy, setBusy] = useState<'first' | 'pull' | 'more' | 'quiet' | null>(null);
  const [error, setError] = useState<string>();
  const itemsRef = useRef<SessionSummary[]>(undefined);
  const busyRef = useRef(false);
  const show = (next: SessionSummary[]) => { itemsRef.current = next; setItems(next); };

  const load = useCallback(async (kind: 'first' | 'pull' | 'more' | 'quiet', h: Host | null | undefined) => {
    if (!h || busyRef.current) return;
    busyRef.current = true; setBusy(kind); setError(undefined);
    try {
      const prev = itemsRef.current ?? [];
      const page = await listSessions(h, { limit: PAGE, before: kind === 'more' ? prev[prev.length - 1]?.createdAt : undefined });
      if (kind === 'more') {
        show([...prev, ...page.filter(p => !prev.some(x => x.id === p.id))]);
        setMore(page.length === PAGE);
      } else if (kind === 'quiet') {
        // Keep the loaded pages and the scroll position: add new sessions on top, update the ones already listed.
        const fresh = new Map(page.map(p => [p.id, p]));
        show([...page.filter(p => !prev.some(x => x.id === p.id)), ...prev.map(x => fresh.get(x.id) ?? x)]);
      } else {
        show(page);
        setMore(page.length === PAGE);
      }
    } catch (e) {
      if (kind !== 'quiet') setError(e instanceof Error ? e.message : String(e)); // a failed background refresh keeps the list as it is
    } finally { busyRef.current = false; setBusy(null); }
  }, []);

  // Refresh on focus so a just-finished session shows up.
  useFocusEffect(useCallback(() => {
    load(itemsRef.current ? 'quiet' : 'first', host);
  }, [host, load]));

  if (host === null) return <MissingHost />;

  return (
    <View style={s.screen}>
      <Stack.Screen options={{ title: host ? `${host.name} · History` : 'History' }} />
      {error && <Text style={{ color: colors.danger, marginBottom: 12 }}>Couldn’t load history: {error}</Text>}
      {error && !items && <Pressable accessibilityRole="button" style={s.button} onPress={() => load('first', host)}><Text style={s.buttonText}>Try again</Text></Pressable>}
      {!items && !error && <ActivityIndicator color={colors.muted} />}
      {items && (
        <FlatList
          data={items}
          keyExtractor={x => x.id}
          refreshControl={<RefreshControl refreshing={busy === 'pull'} onRefresh={() => load('pull', host)} tintColor={colors.muted} />}
          onEndReached={() => { if (more && items.length) load('more', host); }}
          onEndReachedThreshold={0.5}
          ListEmptyComponent={<Text style={s.muted}>No sessions yet.</Text>}
          ListFooterComponent={busy === 'more' ? <ActivityIndicator color={colors.muted} /> : undefined}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.prompt}, ${item.status.replace('_', ' ')}, ${when(item.createdAt)}`}
              accessibilityHint="Opens this session"
              style={s.card}
              onPress={() => router.push(`/session/${item.id}?host=${id}`)}>
              <Text style={s.text} numberOfLines={2}>{item.prompt}</Text>
              <Text style={s.muted}>
                <Text style={{ color: tint[item.status] }}>● {item.status.replace('_', ' ')}</Text>
                {`  ${when(item.createdAt)}${dur(item.createdAt, item.endedAt)}`}
              </Text>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}
