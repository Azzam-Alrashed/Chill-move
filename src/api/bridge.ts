import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { ApprovalRules, BridgeEvent, Host, HostStatus } from '../types';
import { getToken } from '../store/hosts';

async function headers(host: Host) {
  return { Authorization: `Bearer ${await getToken(host.id)}`, 'Content-Type': 'application/json' };
}

async function post(host: Host, path: string, body?: unknown) {
  const res = await fetch(`${host.url}${path}`, { method: 'POST', headers: await headers(host), body: JSON.stringify(body ?? {}) });
  if (!res.ok) throw new Error(`${path} failed: ${res.status}`);
  return res.json().catch(() => ({}));
}

export async function getStatus(host: Host): Promise<HostStatus> {
  try {
    const res = await fetch(`${host.url}/status`, { headers: await headers(host) });
    return res.ok ? (await res.json()).status : 'offline';
  } catch {
    return 'offline';
  }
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
  if (!res.ok) throw new Error(`/rules failed: ${res.status}`);
  return res.json();
}

export async function setRules(host: Host, rules: Partial<ApprovalRules>): Promise<ApprovalRules> {
  const res = await fetch(`${host.url}/rules`, { method: 'PUT', headers: await headers(host), body: JSON.stringify(rules) });
  if (!res.ok) throw new Error(`/rules failed: ${res.status}`);
  return res.json();
}

export const startSession = (host: Host, prompt: string): Promise<{ id: string }> => post(host, '/sessions', { prompt });
export const sendMessage = (host: Host, id: string, text: string) => post(host, `/sessions/${id}/message`, { text });
export const control = (host: Host, id: string, action: 'pause' | 'resume' | 'stop') => post(host, `/sessions/${id}/${action}`);
export const answerApproval = (host: Host, id: string, reqId: string, approve: boolean) =>
  post(host, `/sessions/${id}/approvals/${reqId}`, { approve });

/** Live events with auto-reconnect (NFR-3). Returns a close fn. */
export function subscribe(host: Host, id: string, onEvent: (e: BridgeEvent) => void) {
  let ws: WebSocket | null = null;
  let closed = false;
  const connect = async () => {
    const token = await getToken(host.id);
    ws = new WebSocket(`${host.url.replace(/^http/, 'ws')}/sessions/${id}/events?token=${encodeURIComponent(token ?? '')}`);
    ws.onmessage = m => onEvent(JSON.parse(m.data));
    ws.onclose = e => { if (!closed && e.code !== 4001 && e.code !== 4004) setTimeout(connect, 2000); };
  };
  connect();
  return () => { closed = true; ws?.close(); };
}
