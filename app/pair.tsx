import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { addHost } from '../src/store/hosts';
import { registerDevice } from '../src/api/bridge';
import { getPushToken } from '../src/notifications';
import { s, colors } from '../src/theme';

// QR payload: {"name":"...","url":"https://...","token":"..."}
export default function Pair() {
  const [perm, requestPerm] = useCameraPermissions();
  const [scan, setScan] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');

  const save = async (n = name, u = url, t = token) => {
    if (!u || !t) return;
    const host = { id: String(Date.now()), name: n || u, url: u.replace(/\/$/, '') };
    await addHost(host, t);
    getPushToken().then(pt => pt && registerDevice(host, pt)).catch(() => {});
    router.back();
  };

  if (scan) {
    return (
      <CameraView
        style={{ flex: 1 }}
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={({ data }) => {
          setScan(false);
          try { const p = JSON.parse(data); save(p.name, p.url, p.token); } catch { /* ignore bad QR */ }
        }}
      />
    );
  }

  return (
    <View style={s.screen}>
      <Pressable style={s.button} onPress={async () => ((perm?.granted || (await requestPerm()).granted) && setScan(true))}>
        <Text style={s.buttonText}>Scan QR</Text>
      </Pressable>
      <Text style={[s.muted, { textAlign: 'center', marginVertical: 16 }]}>or enter manually</Text>
      <TextInput style={s.input} placeholder="Name" placeholderTextColor={colors.muted} value={name} onChangeText={setName} />
      <TextInput style={s.input} placeholder="https://host:port" placeholderTextColor={colors.muted} autoCapitalize="none" value={url} onChangeText={setUrl} />
      <TextInput style={s.input} placeholder="Token" placeholderTextColor={colors.muted} autoCapitalize="none" secureTextEntry value={token} onChangeText={setToken} />
      <Pressable style={s.button} onPress={() => save()}><Text style={s.buttonText}>Save</Text></Pressable>
    </View>
  );
}
