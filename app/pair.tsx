import { useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { addHost } from '../src/store/hosts';
import { checkBridgeUrl } from '../src/api/bridge';
import { forgetPushRegistration, syncPushRegistration } from '../src/notifications';
import { useHost } from '../src/useHost';
import { s, colors } from '../src/theme';

const INSECURE = 'Unencrypted connection: anyone on this network can read the pairing token and the screen stream.';

// QR payload: {"name":"...","url":"https://...","token":"..."}
// With ?repair=<host id> the screen re-pairs that host: name and URL start from the saved ones and the
// new token replaces the old one under the same id, so history and push links keep working.
export default function Pair() {
  const { repair } = useLocalSearchParams<{ repair?: string }>();
  const old = useHost(repair) ?? undefined; // undefined when pairing a new host, or while loading
  const [perm, requestPerm] = useCameraPermissions();
  const [scan, setScan] = useState(false);
  // undefined = not edited yet, so the saved value (if re-pairing) shows through.
  const [nameEdit, setName] = useState<string>();
  const [urlEdit, setUrl] = useState<string>();
  const name = nameEdit ?? old?.name ?? '';
  const url = urlEdit ?? old?.url ?? '';
  const [token, setToken] = useState('');
  const [error, setError] = useState<string>();

  const typed = url.trim() ? checkBridgeUrl(url) : null;

  const store = async (n: string, u: string, t: string) => {
    const id = old?.id ?? String(Date.now());
    await addHost({ id, name: n.trim() || old?.name || u, url: u }, t);
    forgetPushRegistration(id);
    syncPushRegistration();
    router.back();
  };

  // confirm=true asks before pairing over plain http (QR scans, where the user never saw the URL).
  const save = (n: unknown, u: unknown, t: unknown, confirm: boolean) => {
    if (typeof u !== 'string' || typeof t !== 'string' || !u.trim() || !t.trim()) return setError('A URL and a token are required.');
    const check = checkBridgeUrl(u);
    if (!check.ok) return setError(check.reason);
    setError(undefined);
    const go = () => store(typeof n === 'string' ? n : '', check.url, t.trim()).catch(e => setError(String(e)));
    if (check.insecure && confirm) {
      Alert.alert('Pair without encryption?', `${check.url}\n\n${INSECURE}`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Pair anyway', style: 'destructive', onPress: go },
      ]);
    } else go();
  };

  if (scan) {
    return (
      <CameraView
        style={{ flex: 1 }}
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={({ data }) => {
          setScan(false);
          try { const p = JSON.parse(data); save(p.name, p.url, p.token, true); }
          catch { setError('That QR code is not a Chill Move pairing code.'); }
        }}
      />
    );
  }

  return (
    <View style={s.screen}>
      {old && <Stack.Screen options={{ title: 'Re-pair Host' }} />}
      {old && <Text style={[s.muted, { color: colors.warn, marginBottom: 12 }]}>{old.name} rejected this phone’s saved token. Scan its pairing code again, or enter a new token, to replace it.</Text>}
      <Pressable style={s.button} onPress={async () => ((perm?.granted || (await requestPerm()).granted) && setScan(true))}>
        <Text style={s.buttonText}>Scan QR</Text>
      </Pressable>
      <Text style={[s.muted, { textAlign: 'center', marginVertical: 16 }]}>or enter manually</Text>
      <TextInput style={s.input} placeholder="Name" placeholderTextColor={colors.muted} value={name} onChangeText={setName} />
      <TextInput style={s.input} placeholder="https://host:port" placeholderTextColor={colors.muted} autoCapitalize="none" autoCorrect={false} keyboardType="url" value={url} onChangeText={v => { setUrl(v); setError(undefined); }} />
      {typed?.ok && typed.insecure && <Text style={{ color: colors.warn, fontSize: 13, marginBottom: 12 }}>⚠︎ {INSECURE}</Text>}
      <TextInput style={s.input} placeholder="Token" placeholderTextColor={colors.muted} autoCapitalize="none" autoCorrect={false} secureTextEntry textContentType="none" autoComplete="off" importantForAutofill="no" value={token} onChangeText={v => { setToken(v); setError(undefined); }} />
      {error && <Text style={{ color: colors.danger, fontSize: 13, marginBottom: 12 }}>{error}</Text>}
      <Pressable style={s.button} onPress={() => save(name, url, token, false)}><Text style={s.buttonText}>Save</Text></Pressable>
    </View>
  );
}
