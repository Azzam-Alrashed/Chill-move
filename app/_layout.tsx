import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { handleNotificationTaps, getPushToken } from '../src/notifications';
import { listHosts } from '../src/store/hosts';
import { registerDevice } from '../src/api/bridge';

export default function RootLayout() {
  useEffect(() => {
    const off = handleNotificationTaps();
    // Re-register on every launch: tokens can rotate.
    getPushToken().then(async token => {
      if (!token) return;
      for (const h of await listHosts()) registerDevice(h, token).catch(() => {});
    });
    return off;
  }, []);
  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerStyle: { backgroundColor: '#111' }, headerTintColor: '#fff', contentStyle: { backgroundColor: '#000' } }}>
        <Stack.Screen name="index" options={{ title: 'Chill Move' }} />
        <Stack.Screen name="pair" options={{ title: 'Pair Host', presentation: 'modal' }} />
        <Stack.Screen name="host/[id]" options={{ title: 'New Task' }} />
        <Stack.Screen name="rules/[id]" options={{ title: 'Approval Rules' }} />
        <Stack.Screen name="session/[id]" options={{ title: 'Session' }} />
      </Stack>
    </>
  );
}
