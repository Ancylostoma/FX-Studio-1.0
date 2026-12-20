import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin';

/** True inside the Android app (Capacitor). The web/PWA uses cookies instead of tokens. */
export const isNative = Capacitor.isNativePlatform();

const TOKEN_KEY = 'marla.session';
const SERVER_KEY = 'marla.serverUrl';

/**
 * Session token storage for the native app: Android Keystore-backed secure storage.
 * The web app never sees a token (httpOnly cookie).
 */
export const tokenStore = {
  async get(): Promise<string | null> {
    if (!isNative) return null;
    try {
      return (await SecureStoragePlugin.get({ key: TOKEN_KEY })).value || null;
    } catch {
      return null; // key not present
    }
  },
  async set(token: string) {
    if (isNative) await SecureStoragePlugin.set({ key: TOKEN_KEY, value: token });
  },
  async clear() {
    if (!isNative) return;
    try {
      await SecureStoragePlugin.remove({ key: TOKEN_KEY });
    } catch {
      /* already removed */
    }
  },
};

/** Server URL (not a secret) for the native app; the web app talks to its own origin. */
export const serverStore = {
  async get(): Promise<string> {
    if (!isNative) return '';
    return (await Preferences.get({ key: SERVER_KEY })).value ?? '';
  },
  async set(url: string) {
    await Preferences.set({ key: SERVER_KEY, value: url.replace(/\/+$/, '') });
  },
};
