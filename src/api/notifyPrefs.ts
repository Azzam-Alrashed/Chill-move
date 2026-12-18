// Per-host notification settings (FR-16). Separate from bridge.ts by design.
import { Host, NotificationPrefs } from '../types';
import { getToken } from '../store/hosts';
import { currentPushToken } from '../notifications';
import { bridgeError } from './bridge';

/** Thrown when this phone has no push token (simulator, permission denied, no EAS project). */
export class NoPushTokenError extends Error {
  constructor() { super('Push notifications are not available on this device'); this.name = 'NoPushTokenError'; }
}

// Prefs are per phone on the Bridge, keyed by this phone's push token (FR-16).
async function req(host: Host, method: 'GET' | 'PUT', body?: Partial<NotificationPrefs>): Promise<NotificationPrefs> {
  const pushToken = await currentPushToken();
  if (!pushToken) throw new NoPushTokenError();
  const q = method === 'GET' ? `?pushToken=${encodeURIComponent(pushToken)}` : '';
  const res = await fetch(`${host.url}/notifications${q}`, {
    method,
    headers: { Authorization: `Bearer ${await getToken(host.id)}`, 'Content-Type': 'application/json' },
    ...(body && { body: JSON.stringify({ ...body, pushToken }) }),
  });
  if (!res.ok) throw await bridgeError(res, '/notifications');
  return res.json();
}

export const getNotifyPrefs = (host: Host) => req(host, 'GET');
export const setNotifyPrefs = (host: Host, prefs: Partial<NotificationPrefs>) => req(host, 'PUT', prefs);
