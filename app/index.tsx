import { useCallback, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { Link, router, useFocusEffect } from 'expo-router';
import { Host } from '../src/types';
import { listHosts, removeHost, renameHost } from '../src/store/hosts';
import { getHostState, HostState, unregisterDevice } from '../src/api/bridge';
import { currentPushToken, syncPushRegistration } from '../src/notifications';
import { s, colors } from '../src/theme';

const dot: Record<HostState, string> = { online: colors.ok, busy: colors.warn, offline: colors.muted, unauthorized: colors.danger };
const label: Record<HostState, string> = { online: 'online', busy: 'busy', offline: 'offline', unauthorized: 'Re-pair needed' };

export default function Hosts() {
  const [hosts, setHosts] = useState<(Host & { status?: HostState })[]>([]);

  const load = useCallback(() => {
    syncPushRegistration(); // retries hosts that were unreachable earlier
    listHosts().then(async hs => {
      setHosts(hs);
      setHosts(await Promise.all(hs.map(async h => ({ ...h, status: await getHostState(h) }))));
    });
  }, []);
  useFocusEffect(load);

  const [renaming, setRenaming] = useState<Host | null>(null);
  const [newName, setNewName] = useState('');
  const saveName = async () => {
    const name = newName.trim();
    if (renaming && name) await renameHost(renaming.id, name);
    setRenaming(null);
    load();
  };

  return (
    <View style={s.screen}>
      <FlatList
        data={hosts}
        keyExtractor={h => h.id}
        ListEmptyComponent={<Text style={s.muted}>No hosts yet. Pair one to get started.</Text>}
        renderItem={({ item }) => (
          <Pressable
            style={s.card}
            onPress={() => (item.status === 'unauthorized' ? router.push(`/pair?repair=${item.id}`) : router.push(`/host/${item.id}`))}
            onLongPress={() => Alert.alert(item.name, item.url, [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Rename', onPress: () => { setNewName(item.name); setRenaming(item); } },
              { text: 'Remove', style: 'destructive', onPress: async () => {
                const pt = await currentPushToken();
                if (pt) await unregisterDevice(item, pt).catch(() => {}); // reads the host token, so before removeHost; queues itself if the host is unreachable
                await removeHost(item.id);
                load();
              } },
            ])}>
            <Text style={s.title}><Text style={{ color: dot[item.status ?? 'offline'] }}>● </Text>{item.name}</Text>
            <Text style={s.muted}>{item.url} · <Text style={item.status === 'unauthorized' && { color: colors.danger }}>{item.status ? label[item.status] : '…'}</Text>{item.status === 'unauthorized' ? ' · tap to fix' : ''}</Text>
          </Pressable>
        )}
      />
      <Modal visible={!!renaming} transparent animationType="fade" onRequestClose={() => setRenaming(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.7)' }}>
          <View style={[s.card, { padding: 20 }]}>
            <Text style={s.title}>Rename host</Text>
            <TextInput style={[s.input, { backgroundColor: colors.bg, marginTop: 8 }]} value={newName} onChangeText={setNewName} autoFocus selectTextOnFocus maxLength={40} returnKeyType="done" onSubmitEditing={saveName} placeholder="Name" placeholderTextColor={colors.muted} />
            <View style={[s.row, { marginVertical: 0 }]}>
              <Pressable style={s.smallButton} onPress={() => setRenaming(null)}><Text style={s.buttonText}>Cancel</Text></Pressable>
              <Pressable style={[s.smallButton, { backgroundColor: colors.accent, opacity: newName.trim() ? 1 : 0.4 }]} disabled={!newName.trim()} onPress={saveName}><Text style={s.buttonText}>Save</Text></Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <Link href="/pair" asChild><Pressable style={s.button}><Text style={s.buttonText}>Pair Host</Text></Pressable></Link>
    </View>
  );
}
