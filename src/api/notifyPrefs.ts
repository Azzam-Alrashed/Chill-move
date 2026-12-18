// Per-host notification settings (FR-16). Separate from bridge.ts by design.
import { Host, NotificationPrefs } from '../types';
import { getToken } from '../store/hosts';

async function req(host: Host, method: 'GET' | 'PUT', body?: Partial<NotificationPrefs>): Promise<NotificationPrefs> {
  const res = await fetch(`${host.url}/notifications`, {
    method,
    headers: { Authorization: `Bearer ${await getToken(host.id)}`, 'Content-Type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }),
  });
  if (!res.ok) throw new Error(`/notifications failed: ${res.status}`);
  return res.json();
}

export const getNotifyPrefs = (host: Host) => req(host, 'GET');
export const setNotifyPrefs = (host: Host, prefs: Partial<NotificationPrefs>) => req(host, 'PUT', prefs);
