import { isNative } from './platform.ts';
import { api } from './api.ts';

/**
 * Registers the Android device for push notifications (FCM) and sends its token to the server.
 * Requires google-services.json in the Android project (not committed). Failures are non-fatal:
 * in-app and email notifications keep working, and the server-side scheduler never depends on the phone.
 */
export async function registerPush(): Promise<'registered' | 'denied' | 'unavailable'> {
  if (!isNative) return 'unavailable';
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
