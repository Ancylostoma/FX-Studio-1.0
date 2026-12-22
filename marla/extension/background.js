/** Opens the pages. It has no access to any site: only what the person sends or selects passes through here. */
const MARLA = 'http://localhost:8787';
const REVOLICO = 'https://www.revolico.com/';

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (msg?.type !== 'marla:ad' || !sender.url?.startsWith(`${MARLA}/`)) return;
  chrome.storage.local
    .set({ ad: { ...msg.ad, at: Date.now() } })
    .then(() => chrome.tabs.create({ url: REVOLICO }))
    .then(() => respond({ ok: true }), () => respond({ ok: false }));
  return true; // the answer comes later
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'review', title: 'Juanita: revisar este anuncio', contexts: ['selection'] });
  chrome.contextMenus.create({ id: 'reply', title: 'Juanita: responder a este mensaje', contexts: ['selection'] });
});

// Only the selected text travels, inside the address after "#", which browsers never send to a server.
chrome.contextMenus.onClicked.addListener((info) => {
  const text = (info.selectionText ?? '').slice(0, 10000);
  const query = info.menuItemId === 'review' ? { tab: 'review', text } : { tab: 'mine', message: text };
  void chrome.tabs.create({ url: `${MARLA}/#/ads?${new URLSearchParams(query)}` });
});
