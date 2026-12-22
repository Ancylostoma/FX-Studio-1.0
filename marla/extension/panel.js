/** Juanita's panel, next to Facebook. Everything here starts with a button that the person presses. */
const MARLA = 'http://localhost:8787';
const $ = (id) => document.getElementById(id);
const log = $('log');
const turns = [];
let token = null;
let busy = false;

/** Texts are always written as text, never as HTML: they come from Facebook and from a model. */
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}
function add(node) {
  log.append(node);
  node.scrollIntoView({ block: 'nearest' });
  return node;
}

async function toFacebook(msg) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    return await chrome.tabs.sendMessage(tab.id, msg);
  } catch {
    throw new Error('No veo Facebook en esta ventana. Ábrelo en la pestaña de al lado y, si ya estaba abierto, recarga la página (F5).');
  }
}

async function juanita(path, body = {}) {
  let res;
  try {
    res = await fetch(`${MARLA}/api/extension/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      credentials: 'omit',
    });
  } catch {
    throw new Error('Juanita no responde. Comprueba que Docker está abierto en este ordenador.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    await chrome.storage.local.remove('token');
    throw new Error('La conexión ha caducado. Vuelve a conectar la extensión.');
  }
  if (!res.ok) throw new Error(data.message || `Error ${res.status}`);
  return data;
}

function showRead(page) {
  const n = page.posts.length;
  const what = [page.selection && 'el texto que has marcado', n && `${n} ${n === 1 ? 'bloque' : 'bloques'} de texto de tu pantalla`, page.box?.text && 'lo que estás escribiendo'].filter(Boolean);
  const d = el('details');
  d.append(el('summary', '', what.length ? `He leído ${what.join(' y ')}` : 'No he visto ningún texto en pantalla'));
  d.append(el('pre', '', [page.selection, ...page.posts, page.box?.text && `En tu cuadro:\n${page.box.text}`].filter(Boolean).join('\n\n———\n\n') || '(nada)'));
  add(d);
}

function showDraft(draft) {
  const card = el('section', 'draft');
  const name = draft.label || 'Texto';
  card.setAttribute('aria-label', name);
  const text = el('textarea');
  text.value = draft.text;
  text.rows = Math.min(12, draft.text.split('\n').length + Math.ceil(draft.text.length / 45));
  text.setAttribute('aria-label', name);
  const put = el('button', 'go', 'Escribir en Facebook');
  const copy = el('button', '', 'Copiar');
  const status = el('p', 'small');
  status.setAttribute('role', 'status');
  const say = (ok, words) => {
    status.className = ok ? 'small good' : 'small bad';
    status.textContent = words;
  };
  put.onclick = async () => {
    put.disabled = true;
    try {
      const r = await toFacebook({ type: 'write', text: text.value });
      if (r.ok) say(true, `Escrito${r.where ? ` en «${r.where}»` : ''}. Revísalo y pulsa tú el botón de Facebook.`);
      else if (r.reason === 'no_box') say(false, 'Primero haz clic en el cuadro de Facebook donde va: «Escribe algo…», «Comentar» o «Editar publicación». Después vuelve a pulsar aquí.');
      else say(false, 'Facebook no ha aceptado el texto. Pulsa «Copiar» y pégalo con Ctrl+V.');
    } catch (err) {
      say(false, err.message);
    }
    put.disabled = false;
  };
  copy.onclick = () => navigator.clipboard.writeText(text.value).then(() => say(true, 'Copiado.'), () => say(false, 'No se pudo copiar.'));
  const row = el('div', 'row');
  row.append(put, copy);
  card.append(el('p', '', name), text);
  if (draft.notGiven?.length) card.append(el('p', 'small bad', `Comprueba estos datos, porque no me los diste: ${draft.notGiven.join(', ')}`));
  card.append(row, status);
  add(card);
}

/** With `mine`, only what the person is writing leaves the page: the posts of others are not needed. */
async function ask(instruction, mine = false) {
  if (busy) return;
  busy = true;
  for (const b of document.querySelectorAll('[data-ask], #form button')) b.disabled = true;
  add(el('p', 'msg person', instruction));
  let waiting;
  try {
    const page = await toFacebook({ type: 'read' });
    if (mine) {
      if (!page.box?.text) throw new Error('No veo ningún texto tuyo. Haz clic en el cuadro de Facebook donde estás escribiendo y vuelve a pulsar.');
      Object.assign(page, { posts: [], selection: '' });
    }
    showRead(page);
    waiting = add(el('p', 'small', 'Pensando…'));
    const r = await juanita('assist', { instruction, page, history: turns.slice(-8) });
    waiting.remove();
    add(el('p', 'msg juanita', r.reply));
    r.drafts.forEach(showDraft);
    turns.push({ who: 'person', text: instruction }, { who: 'juanita', text: [r.reply, ...r.drafts.map((d) => d.text)].join('\n\n').slice(0, 3000) });
  } catch (err) {
    waiting?.remove();
    add(el('p', 'msg juanita bad', err.message));
  }
  busy = false;
  for (const b of document.querySelectorAll('[data-ask], #form button')) b.disabled = false;
}

log.addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (button?.dataset.ask) void ask(button.dataset.ask, 'mine' in button.dataset);
  if (button?.dataset.start) {
    // The person says what about: without that, the model would make it up.
    $('ask').value = button.dataset.start;
    $('ask').focus();
  }
});
$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('ask').value.trim();
  if (!text || busy) return;
  $('ask').value = '';
  void ask(text);
});
$('ask').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
  e.preventDefault();
  $('form').requestSubmit();
});
$('open').onclick = () => chrome.tabs.create({ url: `${MARLA}/#/facebook` });
$('disconnect').onclick = async () => {
  await juanita('disconnect').catch(() => undefined);
  await chrome.storage.local.remove('token');
};

function show(t) {
  token = t ?? null;
  $('setup').hidden = Boolean(token);
  $('chat').hidden = $('disconnect').hidden = !token;
}
chrome.storage.local.get('token').then((s) => show(s.token));
chrome.storage.onChanged.addListener((c) => c.token && show(c.token.newValue));
