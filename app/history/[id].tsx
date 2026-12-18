import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { listHosts } from '../../src/store/hosts';
import { listSessions } from '../../src/api/history';
import { Host, SessionStatus, SessionSummary } from '../../src/types';
import { s, colors } from '../../src/theme';

const PAGE = 20;
const tint: Record<SessionStatus, string> = {
  running: colors.accent, paused: colors.warn, awaiting_approval: colors.warn,
  done: colors.ok, failed: colors.danger, stopped: colors.muted,
};

const when = (ts: number) => new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const dur = (a: number, b: number | null) => {
  if (!b) return '';
  const sec = Math.round((b - a) / 1000);
  return sec < 60 ? ` · ${sec}s` : ` · ${Math.floor(sec / 60)}m ${sec % 60}s`;
};

/** Past sessions on one host (FR-7). */
export default function History() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [host, setHost] = useState<Host>();
  const [items, setItems] = useState<SessionSummary[]>();
  const [more, setMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  const load = useCallback(async (reset: boolean, h = host) => {
    if (!h) return;
    setLoading(true); setError(undefined);
    try {
      const before = reset ? undefined : items?.[items.length - 1]?.createdAt;
      const page = await listSessions(h, { limit: PAGE, before });
      setItems(prev => (reset ? page : [...(prev ?? []), ...page.filter(p => !prev?.some(x => x.id === p.id))]));
      setMore(page.length === PAGE);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setLoading(false); }
  }, [host, items]);

  // Refresh on focus so a just-finished session shows up.
  useFocusEffect(useCallback(() => {
    listHosts().then(hs => { const h = hs.find(x => x.id === id); setHost(h); load(true, h); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]));

  return (
    <View style={s.screen}>
      <Stack.Screen options={{ title: host ? `${host.name} · History` : 'History' }} />
      {error && <Text style={{ color: colors.danger, marginBottom: 12 }}>Couldn't load history: {error}</Text>}
      {!items && !error && <ActivityIndicator color={colors.muted} />}
      {items && (
        <FlatList
          data={items}
          keyExtractor={x => x.id}
          refreshControl={<RefreshControl refreshing={loading && !!items.length} onRefresh={() => load(true)} tintColor={colors.muted} />}
          onEndReached={() => { if (more && !loading) load(false); }}
          onEndReachedThreshold={0.5}
          ListEmptyComponent={<Text style={s.muted}>No sessions yet.</Text>}
          ListFooterComponent={loading && items.length ? <ActivityIndicator color={colors.muted} /> : undefined}
          renderItem={({ item }) => (
            <Pressable style={s.card} onPress={() => router.push(`/session/${item.id}?host=${id}`)}>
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
