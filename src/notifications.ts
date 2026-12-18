import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { router } from 'expo-router';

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
/** The token from the last successful getPushToken(); never prompts for permission. */
export const knownPushToken = () => lastToken;

/** Returns the Expo push token, or null if push is unavailable (simulator, no permission, no EAS projectId). */
export async function getPushToken(): Promise<string | null> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', { name: 'Default', importance: Notifications.AndroidImportance.HIGH });
  }
  if (!Device.isDevice) return null;
  const { granted } = await Notifications.getPermissionsAsync().then(p => (p.granted ? p : Notifications.requestPermissionsAsync()));
  if (!granted) return null;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) { console.warn('Push disabled: no EAS projectId (run `eas init`).'); return null; }
  try { return (lastToken = (await Notifications.getExpoPushTokenAsync({ projectId })).data); }
  catch (e) { console.warn('Push token failed', e); return null; }
}

/** Notification payload data: { sessionId, hostId }. Tapping opens that session. */
export function handleNotificationTaps() {
  const open = (r: Notifications.NotificationResponse | null) => {
    const d = r?.notification.request.content.data as { sessionId?: string; hostId?: string } | undefined;
    if (d?.sessionId && d.hostId) router.push(`/session/${d.sessionId}?host=${d.hostId}`);
  };
  const last = Notifications.getLastNotificationResponse();
  if (last) open(last);
  const sub = Notifications.addNotificationResponseReceivedListener(open);
  return () => sub.remove();
}
