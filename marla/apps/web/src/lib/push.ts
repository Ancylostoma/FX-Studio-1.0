import { isNative } from './platform.ts';
import { api } from './api.ts';

/**
 * True only for app builds that include Firebase (google-services.json) and were built with
 * VITE_FCM_ENABLED=true. Without Firebase, the native plugin's register() throws inside
 * FirebaseMessaging.getInstance() and Capacitor rethrows it on its plugin thread, which kills the
 * whole app; a JavaScript try/catch cannot stop that. So the plugin is never touched unless the
 * build says Firebase is there.
 */
export function pushBuildEnabled(): boolean {
  return import.meta.env.VITE_FCM_ENABLED === 'true';
}

/**
 * Registers the Android device for push notifications (FCM) and sends its token to the server.
 * Failures are non-fatal: in-app and email notifications keep working, and the server-side
 * scheduler never depends on the phone.
 */
export async function registerPush(): Promise<'registered' | 'denied' | 'unavailable'> {
  if (!isNative || !pushBuildEnabled()) return 'unavailable';
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    let perm = await PushNotifications.checkPermissions();
    if (perm.receive === 'prompt') perm = await PushNotifications.requestPermissions();
    if (perm.receive !== 'granted') return 'denied';
    await PushNotifications.removeAllListeners();
    const token = await new Promise<string>((resolve, reject) => {
      void PushNotifications.addListener('registration', (t) => resolve(t.value));
      void PushNotifications.addListener('registrationError', (e) => reject(new Error(e.error)));
      void PushNotifications.register();
      setTimeout(() => reject(new Error('timeout')), 15_000);
    });
    await api('/api/push/register', { body: { token, platform: 'android' } });
    void PushNotifications.addListener('pushNotificationActionPerformed', (a) => {
      const link = (a.notification.data as { link?: string } | undefined)?.link;
      if (link && link.startsWith('/')) window.location.hash = `#${link}`;
    });
    return 'registered';
  } catch {
    return 'unavailable';
  }
}
