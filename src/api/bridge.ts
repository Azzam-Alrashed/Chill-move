import { Platform } from 'react-native';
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
export const registerDevice = (host: Host, pushToken: string) =>
  post(host, '/devices', { pushToken, platform: Platform.OS, hostId: host.id });

export async function unregisterDevice(host: Host, pushToken: string) {
  await fetch(`${host.url}/devices/${encodeURIComponent(pushToken)}`, { method: 'DELETE', headers: await headers(host) });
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
