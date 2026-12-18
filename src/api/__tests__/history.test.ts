// TEMPORARY environment probe by the "store" test agent; replaced by the real tests.
/* eslint-disable */
const lines: string[] = [];
const log = (...a: unknown[]) => lines.push(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));

describe('probe', () => {
  afterAll(() => {
    require('fs').writeFileSync('/private/tmp/claude-501/s/696643716305/scratchpad/probe.txt', lines.join('\n') + '\n');
  });

  it('describes the globals', async () => {
    const g = globalThis as any;
    const d = (name: string) => {
      const desc = Object.getOwnPropertyDescriptor(g, name);
      return desc ? { get: typeof desc.get, set: typeof desc.set, value: typeof desc.value, configurable: desc.configurable, writable: desc.writable, enumerable: desc.enumerable } : null;
    };
    for (const name of ['fetch', 'Headers', 'Request', 'Response', 'URL', 'URLSearchParams', 'AbortController', 'TextDecoder', 'btoa', 'atob', 'Buffer']) {
      log('descriptor', name, d(name));
    }
    log('typeof fetch', typeof g.fetch, 'name', g.fetch?.name);
    log('fetch src', String(g.fetch).slice(0, 400).replace(/\s+/g, ' '));
    log('descriptor after read fetch', d('fetch'));
    log('Response src', String(g.Response).slice(0, 200).replace(/\s+/g, ' '));
    log('URLSearchParams src', String(g.URLSearchParams).slice(0, 200).replace(/\s+/g, ' '));
    log('URL src', String(g.URL).slice(0, 200).replace(/\s+/g, ' '));
    try {
      const r = new g.Response(JSON.stringify({ a: 1 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      log('Response ok', r.ok, r.status, await r.json());
      const e = new g.Response(null, { status: 204 });
      log('204', e.ok, e.status);
      try { log('204 json', await e.json()); } catch (err) { log('204 json threw', String(err)); }
      const t = new g.Response('not json', { status: 500 });
      try { log('500 json', await t.json()); } catch (err) { log('500 json threw', String(err)); }
    } catch (err) { log('Response construct threw', String(err)); }
    const q = new URLSearchParams({ limit: String(20), before: String(5) });
    log('q', `${q}`, String(q));
    log('q with space', `${new URLSearchParams({ a: 'x y', b: 'ä&=' })}`);
    try {
      const spy = jest.spyOn(globalThis, 'fetch');
      log('spyOn ok', typeof spy.mockResolvedValue);
      spy.mockRestore();
      log('descriptor after restore', d('fetch'));
    } catch (err) { log('spyOn threw', String(err)); }
    log('Platform', require('react-native').Platform.OS);
    log('Date.now', Date.now());
  });
});
