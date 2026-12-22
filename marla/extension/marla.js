/** Runs on Juanita's own page: says that the extension is there and passes on what the person sends to it. */
document.documentElement.dataset.marlaExtension = chrome.runtime.getManifest().version;

window.addEventListener('message', async (e) => {
  if (e.source !== window || e.origin !== location.origin) return;
  if (e.data?.type === 'marla:connect' && typeof e.data.token === 'string') {
    const res = await chrome.runtime.sendMessage({ type: 'marla:connect', token: e.data.token }).catch(() => null);
    window.postMessage({ type: 'marla:connected', ok: Boolean(res?.ok) }, location.origin);
  }
  if (e.data?.type !== 'marla:ad') return;
  const field = (k) => String(e.data.ad?.[k] ?? '').slice(0, 10000);
  const ad = Object.fromEntries(['title', 'description', 'category', 'price', 'contact'].map((k) => [k, field(k)]));
  const res = await chrome.runtime.sendMessage({ type: 'marla:ad', ad }).catch(() => null);
  window.postMessage({ type: 'marla:ad-sent', ok: Boolean(res?.ok) }, location.origin);
});
