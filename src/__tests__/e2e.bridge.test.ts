/**
 * TEMPORARY PROBE (will be replaced by the real end-to-end test).
 * @jest-environment node
 */
/* eslint-disable */
jest.setTimeout(30000);

const out: string[] = [];
const log = (...a: unknown[]) => out.push(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));

describe('probe', () => {
  afterAll(() => {
    require('fs').writeFileSync(process.env.PROBE_OUT ?? '/dev/null', out.join('\n') + '\n');
  });

  it('docblock environment', async () => {
    const g = globalThis as any;
    log('fetch expo builtin', !!g.fetch?.[Symbol.for('expo.builtin')], String(g.fetch).slice(0, 100).replace(/\s+/g, ' '));
    log('WebSocket', String(g.WebSocket).slice(0, 60).replace(/\s+/g, ' '));
    log('ws resolve', require.resolve('ws'));
    log('Platform.OS', require('react-native').Platform.OS);
    const SecureStore = require('expo-secure-store');
    log('secure store fake', typeof SecureStore.__reset);
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    log('async storage', typeof AsyncStorage.clear, typeof AsyncStorage.getItem);
  });
});
