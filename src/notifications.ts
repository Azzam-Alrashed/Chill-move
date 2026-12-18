import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { listHosts } from './store/hosts';
import { registerDevice } from './api/bridge';

let onScreen: string | null = null;
/** The session screen calls this so its own notifications stay silent while it is visible. */
export const setOnScreenSession = (id: string | null) => { onScreen = id; };

// Show banners even while the app is open, except for the session already on screen.
Notifications.setNotificationHandler({
  handleNotification: async n => {
    const show = !onScreen || n.request.content.data?.sessionId !== onScreen;
    return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
  },
});

let lastToken: string | null = null;
let asked = false; // the permission prompt is shown at most once per run

/**
 * Returns the Expo push token, or null if push is unavailable (simulator, no permission, no EAS projectId).
 * With prompt=false it never shows the permission dialog.
 */
export async function getPushToken(prompt = true): Promise<string | null> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', { name: 'Default', importance: Notifications.AndroidImportance.HIGH });
  }
  if (!Device.isDevice) return null;
  let { granted } = await Notifications.getPermissionsAsync();
  if (!granted && prompt && !asked) { asked = true; ({ granted } = await Notifications.requestPermissionsAsync()); }
  if (!granted) return null;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) { console.warn('Push disabled: no EAS projectId (run `eas init`).'); return null; }
  try { return (lastToken = (await Notifications.getExpoPushTokenAsync({ projectId })).data); }
  catch (e) { console.warn('Push token failed', e); return null; }
}

/** Why this phone can or cannot receive pushes right now. Never prompts. */
export async function pushAvailability(): Promise<'ok' | 'simulator' | 'denied' | 'unavailable'> {
  if (!Device.isDevice) return 'simulator';
  if (!(await Notifications.getPermissionsAsync()).granted) return 'denied';
  return (lastToken ?? (await getPushToken(false))) ? 'ok' : 'unavailable'; // no EAS projectId, or the token request failed
}

/** The push token if one can be had without prompting; used when removing a host. */
export const currentPushToken = async () => lastToken ?? getPushToken(false);

const registered = new Set<string>(); // `${hostId}|${pushToken}` that the host has accepted in this run
/** Call when a host gets a new pairing token: its Bridge must be told about this phone again. */
export const forgetPushRegistration = (hostId: string) => {
  for (const key of registered) if (key.startsWith(`${hostId}|`)) registered.delete(key);
};

let syncing: Promise<void> = Promise.resolve();

/**
 * Registers this phone with every paired host that hasn't accepted it yet in this run.
 * Safe to call often (launch, foreground, after pairing, hosts screen): a failed host is retried on the next call.
 * Calls run one after another, so a host paired during one run is picked up by the next.
 * refresh=true re-reads the token, because tokens can rotate.
 */
export function syncPushRegistration(refresh = false): Promise<void> {
  return (syncing = syncing.then(async () => {
    const token = refresh ? await getPushToken() : lastToken ?? (await getPushToken());
    if (!token) return;
    await Promise.all((await listHosts()).map(async h => {
      const key = `${h.id}|${token}`;
      if (registered.has(key)) return;
      try { await registerDevice(h, token); registered.add(key); } catch { /* retried on the next call */ }
    }));
  }).catch(() => {}));
}

const opened = new Set<string>(); // notification ids already acted on

/**
 * Notification payload data: { sessionId, hostId }. Tapping opens that session.
 * Call once the root navigator is ready.
 */
export function handleNotificationTaps() {
  const open = async (r: Notifications.NotificationResponse | null) => {
    if (!r) return;
    const nid = r.notification.request.identifier;
    if (opened.has(nid)) return; // a cold start delivers the same tap as "last response" and to the listener
    opened.add(nid);
    Notifications.clearLastNotificationResponse(); // otherwise a later launch replays it
    const d = r.notification.request.content.data as { sessionId?: string; hostId?: string } | undefined;
    if (!d?.sessionId || !d.hostId) return;
    if (!(await listHosts()).some(h => h.id === d.hostId)) return; // host was removed: nothing to show
    router.push(`/session/${d.sessionId}?host=${d.hostId}`);
  };
  open(Notifications.getLastNotificationResponse());
  const sub = Notifications.addNotificationResponseReceivedListener(open);
  return () => sub.remove();
}
