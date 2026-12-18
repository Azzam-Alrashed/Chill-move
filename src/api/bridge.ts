import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { ApprovalRules, BridgeEvent, Host, HostStatus } from '../types';
import { getToken } from '../store/hosts';

async function headers(host: Host) {
  return { Authorization: `Bearer ${await getToken(host.id)}`, 'Content-Type': 'application/json' };
}

/**
 * A refusal from the Bridge. `code` is the spec's error code (unauthorized, not_found, busy, invalid_state,
 * bad_request) when the Bridge sent one, so callers can tell a busy host from an invalid action (both are 409).
 * `message` is the Bridge's own message, falling back to "<path> failed: <status>".
 */
export class BridgeError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
    this.name = 'BridgeError';
  }
}

/** Builds the error for a non-OK response by reading the spec's `{ error: { code, message } }` body. */
export async function bridgeError(res: Response, path: string): Promise<BridgeError> {
  const e = await res.json().then(j => j?.error, () => undefined);
  const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  return new BridgeError(text(e?.message) ?? `${path} failed: ${res.status}`, res.status, text(e?.code));
}

async function post(host: Host, path: string, body?: unknown) {
  const res = await fetch(`${host.url}${path}`, { method: 'POST', headers: await headers(host), body: JSON.stringify(body ?? {}) });
  if (!res.ok) throw await bridgeError(res, path);
  return res.json().catch(() => ({}));
}

/** What the hosts list shows: the Bridge's status, 'offline' if it can't be reached, 'unauthorized' if it rejects this phone's token. */
export type HostState = HostStatus | 'unauthorized';

export async function getHostState(host: Host): Promise<HostState> {
  try {
    const res = await fetch(`${host.url}/status`, { headers: await headers(host) });
    if (res.status === 401) return 'unauthorized';
    return res.ok ? (await res.json()).status : 'offline';
  } catch {
    return 'offline';
  }
}

/** As getHostState, with a rejected token reported as 'offline'. */
export async function getStatus(host: Host): Promise<HostStatus> {
  const st = await getHostState(host);
  return st === 'unauthorized' ? 'offline' : st;
}

/** Register this phone for push (FR-12). hostId is echoed back in notification data. */
export async function registerDevice(host: Host, pushToken: string) {
  await post(host, '/devices', { pushToken, platform: Platform.OS, hostId: host.id });
  // Paired again: a queued unregister for this bridge must not undo the new registration.
  const q = await loadPending();
  const keep = q.filter(p => !(p.url === host.url && p.pushToken === pushToken));
  if (keep.length !== q.length) await savePending(keep);
}

// Unregisters that could not reach the host wait here and are retried on launch.
// Kept in secure storage because each entry holds the host's bearer token.
interface PendingUnregister { url: string; auth: string; pushToken: string }
const PENDING_KEY = 'pending_unregister';
const loadPending = async (): Promise<PendingUnregister[]> => {
  try { return JSON.parse((await SecureStore.getItemAsync(PENDING_KEY)) ?? '[]'); } catch { return []; }
};
const savePending = (q: PendingUnregister[]) =>
  q.length ? SecureStore.setItemAsync(PENDING_KEY, JSON.stringify(q.slice(-10))) : SecureStore.deleteItemAsync(PENDING_KEY);

async function deleteDevice(p: PendingUnregister) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 5000); // an offline host must not hang the caller
  try {
    const res = await fetch(`${p.url}/devices/${encodeURIComponent(p.pushToken)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${p.auth}` }, signal: ctl.signal });
    // 401: the host revoked this pairing, so retrying can never succeed.
    if (!res.ok && res.status !== 401) throw new Error(`/devices failed: ${res.status}`);
  } finally { clearTimeout(timer); }
}

/** Stops pushes from this host. Call before removing the host; if it is unreachable the request is queued. */
export async function unregisterDevice(host: Host, pushToken: string) {
  const p = { url: host.url, auth: (await getToken(host.id)) ?? '', pushToken };
  try { await deleteDevice(p); }
  catch { await savePending([...(await loadPending()), p]); }
}

/** Retries queued unregisters; entries that still fail stay queued. */
export async function retryUnregisters() {
  const q = await loadPending();
  if (!q.length) return;
  const results = await Promise.all(q.map(p => deleteDevice(p).then(() => true, () => false)));
  // Re-read: the queue may have changed while the requests were in flight.
  const done = new Set(q.filter((_, i) => results[i]).map(p => `${p.url}|${p.pushToken}`));
  await savePending((await loadPending()).filter(p => !done.has(`${p.url}|${p.pushToken}`)));
}

export async function getRules(host: Host): Promise<ApprovalRules> {
  const res = await fetch(`${host.url}/rules`, { headers: await headers(host) });
  if (!res.ok) throw await bridgeError(res, '/rules');
  return res.json();
}

export async function setRules(host: Host, rules: Partial<ApprovalRules>): Promise<ApprovalRules> {
  const res = await fetch(`${host.url}/rules`, { method: 'PUT', headers: await headers(host), body: JSON.stringify(rules) });
  if (!res.ok) throw await bridgeError(res, '/rules');
  return res.json();
}

export const startSession = (host: Host, prompt: string): Promise<{ id: string }> => post(host, '/sessions', { prompt });
export const sendMessage = (host: Host, id: string, text: string) => post(host, `/sessions/${id}/message`, { text });
export const control = (host: Host, id: string, action: 'pause' | 'resume' | 'stop') => post(host, `/sessions/${id}/${action}`);
export const answerApproval = (host: Host, id: string, reqId: string, approve: boolean) =>
  post(host, `/sessions/${id}/approvals/${reqId}`, { approve });

/**
 * State of the live connection (NFR-3):
 * connecting = first attempt, live = socket open, reconnecting = lost and retrying with backoff,
 * closed = the Bridge refused for good (bad token or unknown session); no further attempts.
 */
export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'closed';

// Protocol pings are invisible to JS, so the only sign of life is a message. Two clocks:
// - The Bridge sends { type: 'ping' } every 20 s in every session state (spec, Heartbeat). 2.5 intervals
//   without any message means the socket is dead even though it still looks open.
// - While the session runs (and during takeover) the spec also promises frames at 5 fps or more, so there
//   the same conclusion is reached much sooner.
const HEARTBEAT_MS = 20000;
const QUIET_SILENCE_MS = 2.5 * HEARTBEAT_MS;
const STREAMING_SILENCE_MS = 10000;

const backoffMs = (attempt: number) => Math.min(30000, 1000 * 2 ** attempt) * (0.75 + Math.random() * 0.5); // 1 s doubling to 30 s, ±25 %

/** Live events with auto-reconnect and backoff (NFR-3). onState is optional. Returns a close fn. */
export function subscribe(host: Host, id: string, onEvent: (e: BridgeEvent) => void, onState?: (s: ConnectionState) => void) {
  let ws: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let attempt = 0;
  let running = false;
  let takeover = false;
  const retry = () => {
    onState?.('reconnecting');
    timer = setTimeout(connect, backoffMs(attempt++));
  };
  // Restart the silence timer; called on open and on every message, heartbeats included.
  const watch = (sock: WebSocket) => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      if (closed || ws !== sock) return;
      ws = null; // disown it, so its late close event is ignored
      sock.close();
      retry();
    }, running || takeover ? STREAMING_SILENCE_MS : QUIET_SILENCE_MS);
  };
  const connect = async () => {
    const token = await getToken(host.id);
    if (closed) return; // closed while the token was being read: don't open a socket nobody will close
    const sock = (ws = new WebSocket(`${host.url.replace(/^http/, 'ws')}/sessions/${id}/events?token=${encodeURIComponent(token ?? '')}`));
    sock.onopen = () => { if (closed || ws !== sock) return; onState?.('live'); watch(sock); };
    sock.onmessage = m => {
      if (closed || ws !== sock) return;
      attempt = 0; // the Bridge is really talking to us again
      let e: BridgeEvent | undefined;
      try { e = JSON.parse(m.data); } catch { /* ignore a malformed message */ }
      if (e?.type === 'status') running = e.status === 'running';
      else if (e?.type === 'takeover') takeover = e.enabled;
      watch(sock);
      if (e && e.type !== 'ping') onEvent(e); // the heartbeat is for this watchdog only
    };
    sock.onclose = e => {
      if (closed || ws !== sock) return;
      clearTimeout(watchdog);
      if (e.code === 4001 || e.code === 4004) return onState?.('closed');
      retry();
    };
  };
  onState?.('connecting');
  connect();
  return () => { closed = true; clearTimeout(timer); clearTimeout(watchdog); ws?.close(); };
}

/**
 * Pairing URL rule (NFR-2): https anywhere; plain http only for this machine or a private LAN address.
 * `insecure` means the caller must warn the user before pairing.
 */
export function checkBridgeUrl(input: string): { ok: true; url: string; insecure: boolean } | { ok: false; reason: string } {
  const m = input.trim().match(/^(https?):\/\/(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(:\d{1,5})?\/?$/i);
  if (!m) return { ok: false, reason: 'Enter a URL like https://host:port' };
  const url = `${m[1].toLowerCase()}://${m[2]}${m[3] ?? ''}`;
  if (m[1].toLowerCase() === 'https') return { ok: true, url, insecure: false };
  const h = m[2].toLowerCase();
  const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)?.slice(1).map(Number);
  const local = v4
    ? v4.every(n => n <= 255) && (v4[0] === 127 || v4[0] === 10 || (v4[0] === 172 && v4[1] >= 16 && v4[1] <= 31) || (v4[0] === 192 && v4[1] === 168) || (v4[0] === 169 && v4[1] === 254))
    : h.startsWith('[')
      ? /^\[(::1|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)/.test(h) // loopback, unique-local, link-local
      : h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || !h.includes('.'); // single-label names only resolve on the LAN
  return local ? { ok: true, url, insecure: true } : { ok: false, reason: 'Use https: plain http is only allowed for local network addresses.' };
}
