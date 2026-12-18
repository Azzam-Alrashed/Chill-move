import { useCallback, useState } from 'react';
import { FlatList, Pressable, Text, View, Alert } from 'react-native';
import { Link, router, useFocusEffect } from 'expo-router';
import { Host, HostStatus } from '../src/types';
import { listHosts, removeHost } from '../src/store/hosts';
import { getStatus, unregisterDevice } from '../src/api/bridge';
import { currentPushToken, syncPushRegistration } from '../src/notifications';
import { s, colors } from '../src/theme';

const dot: Record<HostStatus, string> = { online: colors.ok, busy: colors.warn, offline: colors.muted };

export default function Hosts() {
  const [hosts, setHosts] = useState<(Host & { status?: HostStatus })[]>([]);

  const load = useCallback(() => {
    syncPushRegistration(); // retries hosts that were unreachable earlier
    listHosts().then(async hs => {
      setHosts(hs);
      setHosts(await Promise.all(hs.map(async h => ({ ...h, status: await getStatus(h) }))));
    });
  }, []);
  useFocusEffect(load);

  return (
    <View style={s.screen}>
      <FlatList
        data={hosts}
        keyExtractor={h => h.id}
        ListEmptyComponent={<Text style={s.muted}>No hosts yet. Pair one to get started.</Text>}
        renderItem={({ item }) => (
          <Pressable
            style={s.card}
            onPress={() => router.push(`/host/${item.id}`)}
            onLongPress={() => Alert.alert('Remove host?', item.name, [
              { text: 'Cancel' },
              { text: 'Remove', style: 'destructive', onPress: async () => {
                const pt = await currentPushToken();
                if (pt) await unregisterDevice(item, pt).catch(() => {}); // reads the host token, so before removeHost; queues itself if the host is unreachable
                await removeHost(item.id);
                load();
              } },
            ])}>
            <Text style={s.title}><Text style={{ color: dot[item.status ?? 'offline'] }}>● </Text>{item.name}</Text>
            <Text style={s.muted}>{item.url} · {item.status ?? '…'}</Text>
          </Pressable>
        )}
      />
      <Link href="/pair" asChild><Pressable style={s.button}><Text style={s.buttonText}>Pair Host</Text></Pressable></Link>
    </View>
  );
}
