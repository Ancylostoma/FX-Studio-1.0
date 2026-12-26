import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Juanita Android shell. The web build (dist/) is bundled in the APK; the app talks to the
 * user's own Juanita server over HTTPS (URL entered on first launch). No secrets live here.
 */
const config: CapacitorConfig = {
  appId: 'com.juanita.assistant',
  appName: 'Juanita',
  webDir: 'dist',
  backgroundColor: '#01040f', // before the first paint
  server: { androidScheme: 'https' },
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: { launchShowDuration: 600, backgroundColor: '#01040f', showSpinner: false },
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
  },
};

export default config;
