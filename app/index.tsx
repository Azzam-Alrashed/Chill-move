import { useCallback, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Link, router, useFocusEffect } from 'expo-router';
import { Host } from '../src/types';
import { listHosts, removeHost, renameHost } from '../src/store/hosts';
import { getHostState, HostState, unregisterDevice } from '../src/api/bridge';
import { currentPushToken, syncPushRegistration } from '../src/notifications';
import { s, colors } from '../src/theme';

const dot: Record<HostState, string> = { online: colors.ok, busy: colors.warn, offline: colors.muted, unauthorized: colors.danger };
const label: Record<HostState, string> = { online: 'online', busy: 'busy', offline: 'offline', unauthorized: 'Re-pair needed' };
// Minimum touch target (Apple's 44 pt guideline; Android's 48 dp is met by the same padding plus margins).
const target = { minHeight: 44, justifyContent: 'center' } as const;

type Row = Host & { status?: HostState };

export default function Hosts() {
  const [hosts, setHosts] = useState<Row[]>([]);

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

  const open = (item: Row) => (item.status === 'unauthorized' ? router.push(`/pair?repair=${item.id}`) : router.push(`/host/${item.id}`));
  const rename = (item: Row) => { setNewName(item.name); setRenaming(item); };
  const remove = async (item: Row) => {
    const pt = await currentPushToken();
    if (pt) await unregisterDevice(item, pt).catch(() => {}); // reads the host token, so before removeHost; queues itself if the host is unreachable
    await removeHost(item.id);
    load();
  };
  // Removing always asks first, whether it came from the long-press menu or a screen-reader action.
  const confirmRemove = (item: Row) => Alert.alert('Remove host?', item.name, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => remove(item) },
  ]);
  const menu = (item: Row) => Alert.alert(item.name, item.url, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Rename', onPress: () => rename(item) },
    { text: 'Remove', style: 'destructive', onPress: () => remove(item) },
  ]);

  return (
    <View style={s.screen}>
      <FlatList
        data={hosts}
        keyExtractor={h => h.id}
        ListEmptyComponent={<Text style={s.muted}>No hosts yet. Pair one to get started.</Text>}
        renderItem={({ item }) => {
          const state = item.status ? label[item.status] : 'checking status';
          return (
            <Pressable
              style={[s.card, target]}
              accessibilityRole="button"
              // The state is spoken in words; the coloured dot is decoration for sighted users, next to the same word.
              accessibilityLabel={`${item.name}, ${state}`}
              accessibilityHint={item.status === 'unauthorized' ? 'Opens pairing to enter a new token' : 'Opens this host to start a task'}
              // Long-press is hard to find with a screen reader, so the same choices are offered as actions.
              accessibilityActions={[{ name: 'rename', label: 'Rename' }, { name: 'remove', label: 'Remove' }]}
              onAccessibilityAction={e => (e.nativeEvent.actionName === 'rename' ? rename(item) : e.nativeEvent.actionName === 'remove' ? confirmRemove(item) : undefined)}
              onPress={() => open(item)}
              onLongPress={() => menu(item)}>
              <Text style={s.title}><Text style={{ color: dot[item.status ?? 'offline'] }}>● </Text>{item.name}</Text>
              <Text style={s.muted}>{item.url} · <Text style={item.status === 'unauthorized' && { color: colors.danger }}>{item.status ? label[item.status] : '…'}</Text>{item.status === 'unauthorized' ? ' · tap to fix' : ''}</Text>
            </Pressable>
          );
        }}
      />
      <Modal visible={!!renaming} transparent animationType="fade" onRequestClose={() => setRenaming(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.7)' }}>
          <View style={[s.card, { padding: 20 }]} accessibilityViewIsModal>
            <Text style={s.title} accessibilityRole="header">Rename host</Text>
            <TextInput style={[s.input, target, { backgroundColor: colors.bg, marginTop: 8 }]} accessibilityLabel="Host name" value={newName} onChangeText={setNewName} autoFocus selectTextOnFocus maxLength={40} returnKeyType="done" onSubmitEditing={saveName} placeholder="Name" placeholderTextColor={colors.muted} />
            <View style={[s.row, { marginVertical: 0, flexWrap: 'wrap' }]}>
              <Pressable style={[s.smallButton, target]} accessibilityRole="button" accessibilityLabel="Cancel rename" onPress={() => setRenaming(null)}><Text style={s.buttonText}>Cancel</Text></Pressable>
              <Pressable style={[s.smallButton, target, { backgroundColor: colors.accent, opacity: newName.trim() ? 1 : 0.4 }]} accessibilityRole="button" accessibilityLabel="Save name" accessibilityState={{ disabled: !newName.trim() }} disabled={!newName.trim()} onPress={saveName}><Text style={s.buttonText}>Save</Text></Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <Link href="/pair" asChild><Pressable style={StyleSheet.flatten([s.button, target])} accessibilityRole="button" accessibilityLabel="Pair a new host"><Text style={s.buttonText}>Pair Host</Text></Pressable></Link>
    </View>
  );
}
