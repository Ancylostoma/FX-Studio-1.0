/**
 * Runs on Revolico. Shows a small box while an ad sent from Juanita is waiting and, when the person asks,
 * writes it into the form that is on the screen.
 *
 * It never submits, never renews and never moves through the site: Revolico's terms forbid automatic
 * publishing, so the person checks the ad and presses the site's own button.
 */
const KEEP_MS = 2 * 60 * 60 * 1000;
const plain = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** What a field is about, in the words a person would read next to it. */
function nameOf(el) {
  const root = el.getRootNode();
  const by = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean).map((id) => root.getElementById?.(id)?.textContent);
  const labels = [...(el.labels ?? [])].map((l) => l.textContent);
  return plain([...labels, ...by, el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.getAttribute('name'), el.id].join(' '));
}
const visible = (el) => el.getClientRects().length > 0 && !el.disabled && !el.readOnly;

function findFields() {
  const all = [...document.querySelectorAll('input, textarea, select, [contenteditable="true"]')].filter(
    (el) => visible(el) && !['hidden', 'password', 'file', 'checkbox', 'radio', 'submit', 'button', 'search'].includes(el.type) && !/busca|search/.test(nameOf(el)),
  );
  const isLong = (el) => el.tagName === 'TEXTAREA' || el.isContentEditable;
  const isText = (el) => el.tagName !== 'SELECT';
  const pick = (re, ok) => all.find((el) => ok(el) && re.test(nameOf(el)));
  return {
    title: pick(/titulo|title/, (el) => isText(el) && !isLong(el)),
    description: pick(/descripcion|description|detalle/, isLong) ?? all.find(isLong),
    price: pick(/precio|price/, (el) => isText(el) && !isLong(el)),
    currency: pick(/moneda|currency|precio|price/, (el) => el.tagName === 'SELECT'),
    contact: pick(/telefono|phone|movil|celular/, (el) => isText(el) && !isLong(el)),
  };
}

/** Writes as if typed, so that pages built with React and similar notice it. */
function write(el, value) {
  el.focus();
  if (el.isContentEditable) {
    document.getSelection()?.selectAllChildren(el);
    document.execCommand('insertText', false, value);
    return;
  }
  const proto = { TEXTAREA: HTMLTextAreaElement, SELECT: HTMLSelectElement }[el.tagName] ?? HTMLInputElement;
  Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function fill(ad) {
  const f = findFields();
  const amount = (ad.price.match(/\d+(?:[.,\s]\d+)*/) ?? [''])[0].replace(/\s/g, '');
  const unit = plain((ad.price.match(/[a-z]{3}/i) ?? [''])[0]);
  const option = unit && f.currency && [...f.currency.options].find((o) => plain(`${o.value} ${o.textContent}`).includes(unit));
  // A numeric box takes digits only: "12.000" would be read as twelve.
  const price = f.price?.type === 'number' ? amount.replace(/[.,](?=\d{3}(?:\D|$))/g, '').replace(',', '.') : amount;
  const phone = (ad.contact.match(/\+?\d[\d\s-]{5,}\d/) ?? [''])[0];
  const done = [];
  const missing = [];
  for (const [label, el, value] of [
    ['título', f.title, ad.title],
    ['descripción', f.description, ad.description],
    ['precio', f.price, price],
    ['moneda', f.currency, option ? option.value : ''],
    ['teléfono', f.contact, phone],
  ]) {
    if (el && value) {
      write(el, value);
      done.push(label);
    } else if (value) missing.push(label);
  }
  return { done, missing };
}

let box = null;
function show(ad) {
  box?.remove();
  box = document.createElement('div');
  const root = box.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    section{position:fixed;right:16px;bottom:16px;z-index:2147483647;width:300px;box-sizing:border-box;padding:14px;border-radius:14px;background:#fff;color:#0f172a;border:1px solid #c7d2fe;box-shadow:0 8px 30px #0003;font:14px/1.45 system-ui,sans-serif}
    header{display:flex;justify-content:space-between;align-items:center;font-weight:700;color:#4f46e5}
    p{margin:8px 0} .t{font-weight:600}
    button{font:inherit;cursor:pointer;border:0;border-radius:9px}
    .go{width:100%;padding:9px;background:#4f46e5;color:#fff;font-weight:600} .x{background:none;color:#475569;padding:2px 6px}
    button:focus-visible{outline:2px solid #0f172a;outline-offset:2px}
  </style>
  <section role="region" aria-label="Juanita"><header>Juanita <button class="x">Quitar</button></header>
  <p class="t"></p><p class="msg" role="status"></p><button class="go">Rellenar el formulario</button></section>`;
  // The ad is written as text, never as HTML.
  root.querySelector('.t').textContent = ad.title;
  const msg = root.querySelector('.msg');
  msg.textContent = 'Abre "Insertar anuncio" en Revolico y elige la categoría. Cuando veas el formulario, pulsa el botón.';
  root.querySelector('.x').onclick = () => chrome.storage.session.remove('ad');
  root.querySelector('.go').onclick = () => {
    const { done, missing } = fill(ad);
    msg.textContent = done.length
      ? `He rellenado: ${done.join(', ')}.${missing.length ? ` No encontré dónde poner: ${missing.join(', ')}.` : ''}${ad.category ? ` Categoría sugerida: ${ad.category}.` : ''} Revísalo, añade tus fotos y pulsa tú el botón de publicar.`
      : 'No veo ningún formulario en esta página. Entra en "Insertar anuncio" y vuelve a pulsar.';
  };
  document.documentElement.append(box);
}

function sync(ad) {
  if (ad && Date.now() - ad.at < KEEP_MS) return show(ad);
  box?.remove();
  if (ad) void chrome.storage.session.remove('ad');
}
// Until an ad is sent in this session of Chrome there is nothing to read, nor permission to.
chrome.storage.session.get('ad').then(({ ad }) => sync(ad), () => undefined);
chrome.storage.onChanged.addListener((c) => c.ad && sync(c.ad.newValue));

/** The panel says which site is open. Nothing else is told to it from here. */
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (sender.id === chrome.runtime.id && msg?.type === 'where') respond({ url: location.href });
});
