import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Pretend to run inside the Android app, where the native plugin exists.
vi.mock('../lib/platform.ts', () => ({ isNative: true }));
const apiMock = vi.fn(async (..._args: unknown[]) => ({ ok: true }));
vi.mock('../lib/api.ts', () => ({ api: (...args: unknown[]) => apiMock(...args) }));

const plugin = {
  checkPermissions: vi.fn(async () => ({ receive: 'granted' })),
  requestPermissions: vi.fn(async () => ({ receive: 'granted' })),
  removeAllListeners: vi.fn(async () => undefined),
  addListener: vi.fn((event: string, cb: (v: { value: string }) => void) => {
    if (event === 'registration') setTimeout(() => cb({ value: 'device-token' }), 0);
    return Promise.resolve({ remove: async () => undefined });
  }),
  register: vi.fn(async () => undefined),
};
vi.mock('@capacitor/push-notifications', () => ({ PushNotifications: plugin }));

const { registerPush } = await import('../lib/push.ts');

describe('registerPush', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllEnvs());

  it('never touches the native plugin in a build without Firebase (it would crash the app)', async () => {
    vi.stubEnv('VITE_FCM_ENABLED', '');
    expect(await registerPush()).toBe('unavailable');
    expect(plugin.checkPermissions).not.toHaveBeenCalled();
    expect(plugin.register).not.toHaveBeenCalled();
    expect(apiMock).not.toHaveBeenCalled();
  });

  it('registers and sends the token when the build includes Firebase', async () => {
    vi.stubEnv('VITE_FCM_ENABLED', 'true');
    expect(await registerPush()).toBe('registered');
    expect(plugin.register).toHaveBeenCalledOnce();
    expect(apiMock).toHaveBeenCalledWith('/api/push/register', { body: { token: 'device-token', platform: 'android' } });
  });
});
