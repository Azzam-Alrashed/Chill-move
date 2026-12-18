// TEMPORARY PROBE by the "rest" test agent; replaced by the real test shortly.
/* eslint-disable */
const out: string[] = [];
const log = (...a: unknown[]) => out.push(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));

describe('probe', () => {
  afterAll(() => {
    require('fs').writeFileSync(process.env.PROBE_OUT ?? '/dev/null', out.join('\n') + '\n');
  });

  it('describes the globals', async () => {
    const g = globalThis as any;
    const d = (name: string) => {
      const desc = Object.getOwnPropertyDescriptor(g, name);
      return desc ? { get: typeof desc.get, value: typeof desc.value, configurable: desc.configurable, writable: desc.writable } : null;
    };
    for (const name of ['fetch', 'Headers', 'Request', 'Response', 'URL', 'AbortController', 'AbortSignal', 'DOMException']) log('descriptor', name, d(name));
    log('Response src', String(g.Response).slice(0, 300).replace(/\s+/g, ' '));
    log('Headers src', String(g.Headers).slice(0, 200).replace(/\s+/g, ' '));
    log('AbortController src', String(g.AbortController).slice(0, 200).replace(/\s+/g, ' '));
    log('AbortSignal.timeout', typeof g.AbortSignal?.timeout);
    log('URL src', String(g.URL).slice(0, 200).replace(/\s+/g, ' '));
    const r = new Response(JSON.stringify({ a: 1 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    log('r.ok', r.ok, 'status', r.status, 'json', await r.json());
    try { const r2 = new Response(null, { status: 204 }); log('204 ok', r2.ok, 'status', r2.status); try { log('204 json', await r2.json()); } catch (e) { log('204 json threw', String(e)); } } catch (e) { log('new Response(null,204) threw', String(e)); }
    try { const r3 = new Response('', { status: 200 }); try { log('empty json', await r3.json()); } catch (e) { log('empty json threw', String(e)); } } catch (e) { log('threw', String(e)); }
    try { const r4 = new Response('<html>', { status: 502 }); log('502 ok', r4.ok); try { log('html json', await r4.json()); } catch (e) { log('html json threw', String(e)); } } catch (e) { log('threw', String(e)); }
    try { const r5 = new Response('x', { status: 599 }); log('599', r5.status); } catch (e) { log('599 threw', String(e)); }
    try { const r6 = new Response('x', { status: 101 }); log('101', r6.status); } catch (e) { log('101 threw', String(e)); }
    log('typeof fetch', typeof g.fetch, 'after read', d('fetch'));
    const spy = jest.spyOn(globalThis, 'fetch');
    log('spied', jest.isMockFunction(globalThis.fetch));
    spy.mockRestore();
    log('restored', jest.isMockFunction(globalThis.fetch), d('fetch'));
    const { Platform } = require('react-native');
    log('Platform.OS', Platform.OS);
    const SecureStore = require('expo-secure-store');
    log('secure keys', Object.keys(SecureStore));
  });
});
