import { Stack, useRootNavigationState } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { handleNotificationTaps, syncPushRegistration } from '../src/notifications';
import { retryUnregisters } from '../src/api/bridge';

export default function RootLayout() {
  const navReady = !!useRootNavigationState()?.key;
  // Taps navigate, so wait for the navigator.
  useEffect(() => (navReady ? handleNotificationTaps() : undefined), [navReady]);

  useEffect(() => {
    // Unregisters first, so a stale one can't race a fresh registration with the same host.
    // Re-register on every launch (tokens can rotate) and on every return to the foreground (retries failures).
    retryUnregisters().catch(() => {}).then(() => syncPushRegistration(true));
    const sub = AppState.addEventListener('change', st => { if (st === 'active') syncPushRegistration(); });
    return () => sub.remove();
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
