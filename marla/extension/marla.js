/** Runs on Juanita's own page: says that the extension is there and passes on what the person sends to it. */
document.documentElement.dataset.marlaExtension = chrome.runtime.getManifest().version;

window.addEventListener('message', async (e) => {
  if (e.source !== window || e.origin !== location.origin) return;
  if (e.data?.type === 'marla:connect' && typeof e.data.code === 'string') {
    const res = await chrome.runtime.sendMessage({ type: 'marla:connect', code: e.data.code.slice(0, 20) }).catch(() => null);
    window.postMessage({ type: 'marla:connected', ok: Boolean(res?.ok), error: res?.error }, location.origin);
  }
  // Something was approved here for this browser: it does not wait for the next half minute.
  if (e.data?.type === 'marla:work') return void chrome.runtime.sendMessage({ type: 'marla:work' }).catch(() => undefined);
  if (e.data?.type !== 'marla:ad') return;
  const field = (k) => String(e.data.ad?.[k] ?? '').slice(0, 10000);
  const ad = Object.fromEntries(['title', 'description', 'category', 'price', 'contact'].map((k) => [k, field(k)]));
  const res = await chrome.runtime.sendMessage({ type: 'marla:ad', ad }).catch(() => null);
  window.postMessage({ type: 'marla:ad-sent', ok: Boolean(res?.ok) }, location.origin);
});
