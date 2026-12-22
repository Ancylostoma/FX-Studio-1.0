/** Juanita's Chrome extension: a panel next to Facebook, and ads for the Revolico form. See /extension. */

export const hasExtension = () => Boolean(document.documentElement.dataset.marlaExtension);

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

/** Sends something to the extension. Resolves to false if nobody answers. */
function send(message: { type: string } & Record<string, unknown>, answer: string, timeoutMs = 3000): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      resolve(ok);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source === window && e.data?.type === answer) finish(Boolean(e.data.ok));
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    window.addEventListener('message', onMessage);
    window.postMessage(message, window.location.origin);
  });
}

/** Hands the ad to the extension, which opens Revolico. */
export const sendToExtension = (ad: AdForExtension) => send({ type: 'marla:ad', ad }, 'marla:ad-sent');

/** Gives the extension its own key. Versions without the Facebook panel do not answer. */
export const connectExtension = (token: string) => send({ type: 'marla:connect', token }, 'marla:connected');
