// Manual takeover (FR-13). Separate from bridge.ts by design.
import { Host, SessionStatus, TakeoverInput } from '../types';
import { getToken } from '../store/hosts';
import { getClientId } from '../clientId';

async function call(host: Host, path: string, body: unknown) {
  const res = await fetch(`${host.url}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await getToken(host.id)}`, 'Content-Type': 'application/json', 'X-Client-Id': await getClientId() },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const msg = await res.json().then(j => j?.error?.message).catch(() => undefined);
    throw new Error(msg ?? `${path} failed: ${res.status}`);
  }
  return res.status === 204 ? undefined : res.json();
}

export const setTakeover = (host: Host, id: string, enabled: boolean): Promise<{ status: SessionStatus; takeover: boolean }> =>
  call(host, `/sessions/${id}/takeover`, { enabled });

export const sendInput = (host: Host, id: string, input: TakeoverInput): Promise<void> =>
  call(host, `/sessions/${id}/input`, input);
