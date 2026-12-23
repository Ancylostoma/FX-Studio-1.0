import { Camera, MediaTypeSelection } from '@capacitor/camera';
import { ApiError, apiBase, authHeaders } from './api.ts';
import { isNative } from './platform.ts';
import type { Media } from './types.ts';

/** What the system's file window offers. Juanita looks at what each file really is and converts what a site does not take. */
export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/gif,image/webp,image/avif,image/tiff';
export const FILE_ACCEPT = '.pdf,.txt,.md,.csv,.json,.html,.htm,.xml';

/** The signed addresses come without the server: in the Android app, that is another one. */
export const mediaAddress = (path: string) => `${apiBase()}${path}`;

/** Sends one file and says how much has gone up, which `fetch` cannot. */
export function sendFile<T>(path: string, file: File, onProgress: (part: number) => void, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const stop = () => xhr.abort();
    signal.addEventListener('abort', stop, { once: true });
    xhr.open('POST', `${apiBase()}${path}`);
    xhr.withCredentials = !isNative;
    xhr.timeout = 10 * 60_000;
    for (const [k, v] of Object.entries(authHeaders())) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let data: { error?: string; message?: string } | null = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* a proxy in between answered with a page */
      }
      if (xhr.status >= 200 && xhr.status < 300 && data) resolve(data as T);
      else reject(new ApiError(xhr.status, data?.error ?? 'error', data?.message ?? `Error ${xhr.status}`));
    };
    xhr.onerror = () => reject(new ApiError(0, 'network', 'Se cortó la conexión con el servidor.'));
    xhr.ontimeout = () => reject(new ApiError(0, 'timeout', 'El servidor tardó demasiado.'));
    xhr.onabort = () => reject(new DOMException('Cancelado', 'AbortError'));
    xhr.onloadend = () => signal.removeEventListener('abort', stop);
    if (signal.aborted) return reject(new DOMException('Cancelado', 'AbortError'));
    const form = new FormData();
    form.append('file', file);
    xhr.send(form);
  });
}

export const uploadPhoto = (file: File, onProgress: (part: number) => void, signal: AbortSignal) => sendFile<Media>('/api/media', file, onProgress, signal);

/**
 * Android's own photo picker: the app only receives the photos that the person taps, and needs no
 * permission to see the rest. Null if they closed it without choosing.
 */
export async function photosFromPhone(room: number): Promise<File[] | null> {
  let results;
  try {
    ({ results } = await Camera.chooseFromGallery({ mediaType: MediaTypeSelection.Photo, allowMultipleSelection: room > 1, limit: room }));
  } catch (err) {
    if (/cancel/i.test(String((err as Error).message))) return null;
    throw err;
  }
  return Promise.all(
    results.filter((r) => r.webPath).map(async (r, i) => {
      const blob = await (await fetch(r.webPath!)).blob();
      const name = decodeURIComponent(r.webPath!.split(/[?#]/)[0]!.split('/').at(-1)!);
      return new File([blob], /\.\w{3,4}$/.test(name) ? name : `foto-${i + 1}.${blob.type.split('/')[1] ?? 'jpg'}`, { type: blob.type });
    }),
  );
}
