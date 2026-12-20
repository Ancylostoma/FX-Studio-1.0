import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Marla Android shell. The web build (dist/) is bundled in the APK; the app talks to the
 * user's own Marla server over HTTPS (URL entered on first launch). No secrets live here.
 */
const config: CapacitorConfig = {
  appId: 'com.marla.assistant',
  appName: 'Marla',
  webDir: 'dist',
  server: { androidScheme: 'https' },
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: { launchShowDuration: 600, backgroundColor: '#4f46e5', showSpinner: false },
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
  },
};

export default config;
