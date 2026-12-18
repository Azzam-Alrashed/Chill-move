import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

export default function RootLayout() {
  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerStyle: { backgroundColor: '#111' }, headerTintColor: '#fff', contentStyle: { backgroundColor: '#000' } }}>
        <Stack.Screen name="index" options={{ title: 'Chill Move' }} />
        <Stack.Screen name="pair" options={{ title: 'Pair Host', presentation: 'modal' }} />
        <Stack.Screen name="host/[id]" options={{ title: 'New Task' }} />
        <Stack.Screen name="session/[id]" options={{ title: 'Session' }} />
      </Stack>
    </>
  );
}
