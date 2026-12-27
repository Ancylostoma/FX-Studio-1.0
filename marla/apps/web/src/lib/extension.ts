/** Juanita's Chrome extension: a panel next to Facebook, and ads for the Revolico form. See /extension. */

/** The version installed in this browser, or null. */
export const extensionVersion = () => document.documentElement.dataset.marlaExtension ?? null;
/** The only address where the extension shows itself. From any other one it is connected with a code. */
export const EXTENSION_HOME = 'http://localhost:8787';
export const hasExtension = () => Boolean(extensionVersion());
/** The extension is in this browser, but no browser of this person is talking to Juanita: it was installed again, and has no key. */
export const lostConnection = (devices: { online: boolean; paused: boolean }[]) => hasExtension() && !devices.some((d) => d.online || d.paused);
/** Before 1.3 it cannot open Facebook's box, write in it and add the photos. */
export const extensionIsOld = () => {
  const [major = 0, minor = 0] = (extensionVersion() ?? '').split('.').map(Number);
  return hasExtension() && major * 100 + minor < 103;
};

export interface AdForExtension {
  title: string;
  description: string;
  category: string;
  price: string;
  contact: string;
}

/** Reads a line such as "Precio: 120 USD" from what the person said about the ad. */
const line = (details: string, name: string) => details.match(new RegExp(`^${name}: (.+)$`, 'm'))?.[1]?.trim() ?? '';

export function adForExtension(ad: { title: string; description: string; category: string | null; details: string }): AdForExtension {
  return { title: ad.title, description: ad.description, category: ad.category ?? '', price: line(ad.details, 'Precio'), contact: line(ad.details, 'Contacto') };
}

type Answer = { ok: boolean; error?: string };

/** Sends something to the extension. `ok` is false, without an error, if nobody answers. */
function send(message: { type: string } & Record<string, unknown>, answer: string, timeoutMs = 3000): Promise<Answer> {
  return new Promise((resolve) => {
    const finish = (ok: Answer) => {
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      resolve(ok);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source === window && e.data?.type === answer) finish({ ok: Boolean(e.data.ok), error: e.data.error });
    };
    const timer = setTimeout(() => finish({ ok: false }), timeoutMs);
    window.addEventListener('message', onMessage);
    window.postMessage(message, window.location.origin);
  });
}

/** Hands the ad to the extension, which opens Revolico. */
export const sendToExtension = async (ad: AdForExtension) => (await send({ type: 'marla:ad', ad }, 'marla:ad-sent')).ok;

/** Gives the extension a one-time code, that it exchanges for its own keys. */
export const connectExtension = (code: string) => send({ type: 'marla:connect', code }, 'marla:connected', 25_000);

/** Something was approved for this browser: the extension looks now instead of in half a minute. In another device, nobody answers. */
export const wakeExtension = () => window.postMessage({ type: 'marla:work' }, window.location.origin);
