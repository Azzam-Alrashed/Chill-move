// Test harness for the mock bridge.
//
// Runs mock-bridge/server.js as a child process on a free port, exactly as `npm run mock` does,
// and gives tests small helpers for REST calls, WebSocket event streams and captured pushes.
// The server is treated as a black box: tests talk to it only over HTTP and WebSocket.
//
// Used by the bridge conformance tests (mock-bridge/__tests__) and by the app's end-to-end test.
// Every wait is event-driven with a timeout. Never sleep and hope.
const { spawn } = require('child_process');
const http = require('http');
const net = require('net');
const path = require('path');
const WebSocket = require('ws');

const SERVER = path.join(__dirname, '..', 'server.js');
const live = new Set(); // everything started and not yet stopped, killed on process exit as a safety net

const delay = ms => new Promise(r => setTimeout(r, ms));

const freePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });

/**
 * Stands in for the Expo push API. Records every message the bridge tries to push.
 * `pushes` holds single messages ({ to, title, body, data, ... }); `requests` holds raw request bodies.
 * `respondWith(fn)` replaces the reply: fn(messages) returns the JSON body to send back.
 */
async function startPushCapture() {
  const pushes = [];
  const requests = [];
  const waiters = new Set();
  let responder = messages => ({ data: messages.map(() => ({ status: 'ok' })) });
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', c => (raw += c));
    req.on('end', () => {
      let body = null;
      try { body = JSON.parse(raw); } catch { /* recorded as null */ }
      const messages = Array.isArray(body) ? body : body ? [body] : [];
      requests.push(body);
      pushes.push(...messages);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(responder(messages)));
      waiters.forEach(w => w());
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const handle = {
    url: `http://127.0.0.1:${server.address().port}/push`,
    pushes,
    requests,
    respondWith: fn => { responder = fn; },
    /** Resolves with the first push matching `pred` at index >= `from`; rejects after `timeout` ms. */
    waitFor: (pred = () => true, { timeout = 10000, from = 0 } = {}) =>
      new Promise((resolve, reject) => {
        const check = () => {
          const hit = pushes.slice(from).find(pred);
          if (!hit) return false;
          clearTimeout(timer); waiters.delete(check); resolve(hit);
          return true;
        };
        const timer = setTimeout(() => {
          waiters.delete(check);
          reject(new Error(`No matching push within ${timeout} ms. Titles seen: ${JSON.stringify(pushes.map(p => p.title))}`));
        }, timeout);
        if (!check()) waiters.add(check);
      }),
    close: () => new Promise(r => { live.delete(handle); server.closeAllConnections?.(); server.close(() => r()); }),
  };
  live.add(handle);
  return handle;
}

/**
 * Opens the session event stream and records every event.
 *
 * - `events`: every event received so far, in order. Each gets `_at` (arrival time, ms).
 *   Frame payloads are large, so only the first two frames keep `data`; later frames have
 *   `data: ''` and `_size` (the original base64 length).
 * - `ready`: resolves once the socket is open or has failed/closed (never rejects).
 * - `closed`: resolves with { code, reason } when the socket closes.
 * - `mark()`: current event count; pass it as `from` to wait only for events that arrive later.
 * - `waitFor(pred, { timeout, from })`: first event at index >= from matching pred, else rejects.
 * - `expectQuiet(pred, ms, { from })`: resolves if NO matching event arrives for ms, else rejects.
 */
function openEvents(wsUrl) {
  const ws = new WebSocket(wsUrl);
  const events = [];
  const waiters = new Set();
  let frames = 0;
  let closeInfo = null;
  let resolveReady;
  const ready = new Promise(r => (resolveReady = r));
  const closed = new Promise(resolve => {
    ws.on('close', (code, reason) => {
      closeInfo = { code, reason: String(reason ?? '') };
      resolveReady();
      resolve(closeInfo);
      waiters.forEach(w => w());
    });
  });
  ws.on('open', () => resolveReady());
  ws.on('error', () => resolveReady()); // a 'close' always follows
  ws.on('message', raw => {
    let ev;
    try { ev = JSON.parse(String(raw)); } catch { ev = { type: '_malformed', raw: String(raw) }; }
    ev._at = Date.now();
    if (ev.type === 'frame' && typeof ev.data === 'string' && ++frames > 2) { ev._size = ev.data.length; ev.data = ''; }
    events.push(ev);
    waiters.forEach(w => w());
  });
  const describe = () => events.filter(e => e.type !== 'frame').slice(-12).map(e => e.type + (e.status ? `:${e.status}` : '') + (e.step ? `:${e.step.id}` : '')).join(', ');
  const stream = {
    ws,
    events,
    ready,
    closed,
    get closeInfo() { return closeInfo; },
    mark: () => events.length,
    ofType: type => events.filter(e => e.type === type),
    waitFor: (pred, { timeout = 10000, from = 0 } = {}) =>
      new Promise((resolve, reject) => {
        const check = () => {
          for (let i = from; i < events.length; i++) {
            if (pred(events[i])) { clearTimeout(timer); waiters.delete(check); resolve(events[i]); return true; }
          }
          if (closeInfo) {
            clearTimeout(timer); waiters.delete(check);
            reject(new Error(`Socket closed (${closeInfo.code}) before a matching event. Recent events: ${describe()}`));
            return true;
          }
          return false;
        };
        const timer = setTimeout(() => {
          waiters.delete(check);
          reject(new Error(`No matching event within ${timeout} ms. Recent non-frame events: ${describe()}`));
        }, timeout);
        if (!check()) waiters.add(check);
      }),
    expectQuiet: (pred, ms, { from = events.length } = {}) =>
      new Promise((resolve, reject) => {
        const check = () => {
          const hit = events.slice(from).find(pred);
          if (!hit) return false;
          clearTimeout(timer); waiters.delete(check);
          reject(new Error(`Expected no matching event for ${ms} ms, but got: ${JSON.stringify({ ...hit, data: undefined })}`));
          return true;
        };
        const timer = setTimeout(() => { waiters.delete(check); resolve(); }, ms);
        if (!check()) waiters.add(check);
      }),
    close: () => { if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.close(); return closed; },
  };
  return stream;
}

/**
 * Starts a mock bridge.
 *
 * Options:
 * - token: bearer token the bridge accepts (default 'test-token').
 * - env: extra environment for the server process. TICK_MS and FRAME_MS default to fast values;
 *   a server that does not read them simply runs at its built-in speed, so tests must not
 *   assume either speed.
 * - push: false to skip the push capture server (PUSH_URL is then left unset. Do not register devices).
 *
 * Returns { url, port, token, push, logs, api, startSession, events, wsUrl, stop, restart }.
 */
async function startBridge({ token = 'test-token', env = {}, push = true } = {}) {
  const port = await freePort();
  const capture = push ? await startPushCapture() : null;
  const logs = [];
  const streams = new Set();
  let child = null;

  const launch = async () => {
    child = spawn(process.execPath, [SERVER], {
      env: {
        ...process.env,
        TICK_MS: '40',
        FRAME_MS: '100', // frames are large (hundreds of KB each); 10 per second keeps test runs light
        ...(capture && { PUSH_URL: capture.url }),
        ...env,
        PORT: String(port),
        TOKEN: token,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const mine = child;
    let exited = false;
    mine.once('exit', () => { exited = true; });
    mine.stdout.on('data', d => logs.push(String(d)));
    mine.stderr.on('data', d => logs.push(String(d)));
    const deadline = Date.now() + 10000;
    for (;;) {
      if (exited) throw new Error(`Mock bridge exited during startup:\n${logs.join('')}`);
      try {
        const res = await fetch(`http://127.0.0.1:${port}/status`, { headers: { Authorization: `Bearer ${token}` } });
        await res.arrayBuffer();
        return;
      } catch { /* not listening yet */ }
      if (Date.now() > deadline) throw new Error(`Mock bridge did not start within 10 s:\n${logs.join('')}`);
      await delay(25);
    }
  };

  const kill = () =>
    new Promise(resolve => {
      if (!child || child.exitCode !== null || child.signalCode) return resolve();
      child.once('exit', () => resolve());
      child.kill('SIGKILL');
    });

  await launch();

  const bridge = {
    url: `http://127.0.0.1:${port}`,
    port,
    token,
    push: capture,
    logs,
    /** WebSocket URL for a session's event stream. Pass `null` as the token to omit it. */
    wsUrl: (sessionId, tok = token) =>
      `ws://127.0.0.1:${port}/sessions/${sessionId}/events${tok === null ? '' : `?token=${encodeURIComponent(tok)}`}`,
    /**
     * One REST call. Returns { status, headers, text, body } where body is the parsed JSON or null.
     * opts.token: bearer to send (default: the right one). Pass null to send no Authorization header.
     * opts.raw: send this string as the body verbatim (for malformed JSON).
     * opts.headers: extra headers.
     */
    api: async (method, pathname, body, opts = {}) => {
      const tok = opts.token === undefined ? token : opts.token;
      const headers = { ...(tok !== null && { Authorization: `Bearer ${tok}` }), ...opts.headers };
      let payload;
      if (opts.raw !== undefined) { payload = opts.raw; headers['Content-Type'] ??= 'application/json'; }
      else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] ??= 'application/json'; }
      const res = await fetch(`http://127.0.0.1:${port}${pathname}`, { method, headers, body: payload });
      const buf = Buffer.from(await res.arrayBuffer());
      const text = buf.toString('utf8');
      let parsed = null;
      try { parsed = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
      return { status: res.status, headers: res.headers, text, body: parsed, bytes: buf };
    },
    /** POST /sessions and return the created session. Throws unless the bridge answers 201. */
    startSession: async (prompt = 'Test task') => {
      const res = await bridge.api('POST', '/sessions', { prompt });
      if (res.status !== 201) throw new Error(`POST /sessions answered ${res.status}: ${res.text}`);
      return res.body;
    },
    /** Opens the event stream for a session and waits until it is open (or closed by the server). */
    events: async (sessionId, opts = {}) => {
      const stream = openEvents(bridge.wsUrl(sessionId, opts.token === undefined ? token : opts.token));
      streams.add(stream);
      await stream.ready;
      return stream;
    },
    /** Kills and restarts the server on the same port. All sessions are lost, as on a real restart. */
    restart: async () => { await kill(); await launch(); },
    /** Kills the server only, leaving the port closed (host unreachable). `restart()` brings it back. */
    kill,
    /** Stops everything this bridge started. Safe to call twice. */
    stop: async () => {
      live.delete(bridge);
      streams.forEach(s => { try { s.ws.terminate(); } catch { /* already gone */ } });
      streams.clear();
      await kill();
      if (capture) await capture.close();
    },
    _killSync: () => { try { child?.kill('SIGKILL'); } catch { /* already gone */ } },
  };
  live.add(bridge);
  return bridge;
}

/**
 * A TCP proxy in front of a port, for cutting connections without stopping the server.
 * - dropAll(): destroys every open connection (clients see an abnormal close).
 * - setAccepting(false): new connections are refused until setAccepting(true).
 */
async function startProxy(targetPort) {
  const sockets = new Set();
  let accepting = true;
  const server = net.createServer(client => {
    if (!accepting) return client.destroy();
    const upstream = net.connect(targetPort, '127.0.0.1');
    for (const s of [client, upstream]) {
      sockets.add(s);
      s.on('error', () => {});
      s.on('close', () => { sockets.delete(s); client.destroy(); upstream.destroy(); });
    }
    client.pipe(upstream);
    upstream.pipe(client);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const proxy = {
    port,
    url: `http://127.0.0.1:${port}`,
    get connections() { return sockets.size / 2; },
    dropAll: () => sockets.forEach(s => s.destroy()),
    setAccepting: on => { accepting = on; },
    close: () => new Promise(r => { live.delete(proxy); sockets.forEach(s => s.destroy()); server.close(() => r()); }),
  };
  live.add(proxy);
  return proxy;
}

process.on('exit', () => live.forEach(x => x._killSync?.()));

module.exports = { startBridge, startPushCapture, startProxy, openEvents, freePort, delay };
