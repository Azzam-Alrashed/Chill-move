import AsyncStorage from '@react-native-async-storage/async-storage';

// Stable per-install id. The Bridge uses it to know which phone owns a takeover (FR-13).
// Not a secret: auth is the host token.
const KEY = 'client_id';
let cached: Promise<string> | undefined;

const make = () =>
  `c_${Date.now().toString(36)}_${Array.from({ length: 16 }, () => Math.floor(Math.random() * 36).toString(36)).join('')}`;

export function getClientId(): Promise<string> {
  cached ??= AsyncStorage.getItem(KEY).then(async id => {
    if (id) return id;
    const fresh = make();
    await AsyncStorage.setItem(KEY, fresh);
    return fresh;
  });
  return cached;
}
