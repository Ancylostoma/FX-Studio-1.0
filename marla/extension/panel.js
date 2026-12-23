/** Juanita's panel: the conversation about what is on the screen, and the way into missions, ideas and permissions. */
import { call, Disconnected, handsOff, HOME, pair, read, write } from './api.js';
import { activePage, control, refresh, start, stop as stopListening, whereAmI } from './control.js';
import { $, el } from './ui.js';

const log = $('log');
const turns = [];
let busy = false;

/* ------------------------------ The conversation ------------------------------ */

const add = (node) => {
  log.append(node);
  node.scrollIntoView({ block: 'nearest' });
  return node;
};

function showRead(page) {
  const n = page.posts.length;
  const what = [page.selection && 'el texto que has marcado', n && `${n} ${n === 1 ? 'bloque' : 'bloques'} de texto de tu pantalla`, page.box?.text && 'lo que estás escribiendo'].filter(Boolean);
  const all = [page.selection, ...page.posts, page.box?.text && `En tu cuadro:\n${page.box.text}`].filter(Boolean).join('\n\n———\n\n');
  add(el('details', {}, el('summary', { text: what.length ? `He leído ${what.join(' y ')}` : 'No he visto ningún texto en pantalla' }), el('pre', { text: all || '(nada)' })));
}

function showDraft(draft) {
  const name = draft.label || 'Texto';
  const text = el('textarea', { value: draft.text, rows: Math.min(12, draft.text.split('\n').length + Math.ceil(draft.text.length / 45)), 'aria-label': name });
  const status = el('p', { className: 'small', role: 'status' });
  const say = (ok, words) => Object.assign(status, { className: ok ? 'small good' : 'small bad', textContent: words });
  const put = el('button', {
    className: 'go',
    text: 'Escribir en Facebook',
    onclick: async () => {
      put.disabled = true;
      try {
        const r = await activePage.facebook({ type: 'write', text: text.value });
        if (r.ok) say(true, `Escrito${r.where ? ` en «${r.where}»` : ''}. Revísalo y pulsa tú el botón de Facebook.`);
        else if (r.reason === 'no_box') say(false, 'Primero haz clic en el cuadro de Facebook donde va: «Escribe algo…», «Comentar» o «Editar publicación». Después vuelve a pulsar aquí.');
        else say(false, 'Facebook no ha aceptado el texto. Pulsa «Copiar» y pégalo con Ctrl+V.');
      } catch (err) {
        say(false, err.message);
      }
      put.disabled = false;
    },
  });
  const copy = el('button', { text: 'Copiar', onclick: () => navigator.clipboard.writeText(text.value).then(() => say(true, 'Copiado.'), () => say(false, 'No se pudo copiar.')) });
  const warning = draft.notGiven?.length > 0 && el('p', { className: 'small bad', text: `Comprueba estos datos, porque no me los diste: ${draft.notGiven.join(', ')}` });
  add(el('section', { className: 'draft', 'aria-label': name }, el('p', { text: name }), text, warning, el('div', { className: 'row' }, put, copy), status));
}

const controls = () => document.querySelectorAll('[data-ask], #form button');

/** With `mine`, only what the person is writing leaves the page: the posts of others are not needed. */
async function ask(instruction, { mine = false, needsPage = false } = {}) {
  if (busy) return;
  busy = true;
  for (const b of controls()) b.disabled = true;
  add(el('p', { className: 'msg person', text: instruction }));
  let waiting;
  try {
    const page = await activePage.read().catch((err) => {
      if (needsPage) throw err;
      return { title: '', posts: [], selection: '', box: null };
    });
    if (mine) {
      if (!page.box?.text) throw new Error('No veo ningún texto tuyo. Haz clic en el cuadro de Facebook donde estás escribiendo y vuelve a pulsar.');
      Object.assign(page, { posts: [], selection: '' });
    }
    showRead(page);
    waiting = add(el('p', { className: 'small', text: 'Pensando…' }));
    const r = await call('assist', { body: { instruction, page, history: turns.slice(-8) }, timeout: 300_000 });
    waiting.remove();
    add(el('p', { className: 'msg juanita', text: r.reply }));
    r.drafts.forEach(showDraft);
    add(el('button', { className: 'quiet small', text: 'Hacerlo como encargo', onclick: () => newMission(instruction) }));
    turns.push({ who: 'person', text: instruction }, { who: 'juanita', text: [r.reply, ...r.drafts.map((d) => d.text)].join('\n\n').slice(0, 3000) });
  } catch (err) {
    waiting?.remove();
    add(el('p', { className: 'msg juanita bad', text: err.message }));
  }
  busy = false;
  for (const b of controls()) b.disabled = false;
}

function newMission(goal) {
  showTab('missions');
  $('goal').value = goal;
  $('goal').focus();
}

log.addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (button?.dataset.ask) void ask(button.dataset.ask, { mine: 'mine' in button.dataset, needsPage: true });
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
for (const id of ['ask', 'goal']) {
  $(id).addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    e.target.form.requestSubmit();
  });
}

/* ------------------------------ The parts of the panel ------------------------------ */

const TABS = ['chat', 'missions', 'ideas', 'access'];
function showTab(name) {
  for (const t of TABS) {
    $(t).hidden = t !== name;
    $(`tab-${t}`).setAttribute('aria-selected', String(t === name));
    $(`tab-${t}`).tabIndex = t === name ? 0 : -1;
  }
  void write({ tab: name });
}
for (const [i, t] of TABS.entries()) {
  $(`tab-${t}`).onclick = () => showTab(t);
  $(`tab-${t}`).onkeydown = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = TABS[(i + step + TABS.length) % TABS.length];
    showTab(next);
    $(`tab-${next}`).focus();
  };
}

/* ------------------------------ Connecting, stopping ------------------------------ */

$('open').onclick = () => chrome.tabs.create({ url: `${HOME}/#/control` });
$('center').onclick = async () => chrome.tabs.create({ url: `${(await read('server')).server ?? HOME}/#/control` });
$('disconnect').onclick = async () => {
  await call('disconnect', { body: {} }).catch(() => undefined);
  await chrome.storage.local.remove(['refresh', 'access', 'accessUntil', 'deviceId', 'running', 'outbox', 'asked', 'stopped']);
};
$('pair').addEventListener('submit', async (e) => {
  e.preventDefault();
  const say = (text) => ($('pair-status').textContent = text);
  try {
    const typed = $('address').value.trim();
    const server = typed ? new URL(typed).origin : HOME;
    if (server !== HOME && !server.startsWith('https://')) return say('La dirección tiene que empezar por https://');
    // Chrome asks for permission to talk to that address. It has to be the first thing after the click.
    if (server !== HOME && !(await chrome.permissions.request({ origins: [`${server}/*`] }))) return say('Sin ese permiso no puedo hablar con tu Juanita.');
    say('Conectando…');
    await pair($('code').value, server);
    say('');
    $('code').value = '';
    void chrome.runtime.sendMessage({ type: 'work' });
  } catch (err) {
    say(err instanceof TypeError ? 'Esa dirección no es válida.' : err.message);
  }
});

/** First here, so that nothing else starts even without connection; then in Juanita. */
$('stop').onclick = async () => {
  await write({ stopped: true, tellStop: true, stopChangedAt: Date.now() });
  try {
    await call('control/stop', { body: {} });
    await write({ tellStop: false });
  } catch (err) {
    if (err instanceof Disconnected) await write({ tellStop: false });
  }
  await refresh();
};
$('go-on').onclick = async () => {
  await call('control/go-on', { body: {} }).then(
    () => write({ stopped: false, tellStop: false, stopChangedAt: Date.now() }),
    (err) => ($('state').textContent = err.message),
  );
  await refresh();
  void chrome.runtime.sendMessage({ type: 'work' });
};
$('pause').onchange = (e) => write({ paused: e.target.checked }); // the worker hears about it

/* ------------------------------ State ------------------------------ */

let connected = null;
async function show() {
  const s = await read('refresh', 'stopped', 'paused', 'trouble');
  const now = Boolean(s.refresh);
  $('setup').hidden = now;
  $('connected').hidden = !now;
  $('stop').hidden = !now || Boolean(s.stopped);
  $('stopped').hidden = !s.stopped;
  $('pause').checked = Boolean(s.paused);
  $('state').textContent = !now ? 'Sin conectar' : s.stopped ? 'Todo parado' : s.trouble ? s.trouble : s.paused ? 'Navegador en pausa' : 'Conectada';
  $('state').className = `small ${now && !s.stopped && !s.trouble ? 'good' : 'bad'}`;
  if (now !== connected) {
    connected = now;
    if (now) start();
    else stopListening();
  }
  void showHere();
}
/** Which site is in front and what Juanita can do there, without guessing when Chrome does not say. */
async function showHere() {
  const site = await whereAmI().catch(() => null);
  $('here').textContent = !site ? 'Web abierta: no la veo, no tengo permiso para ella' : `Web abierta: ${site}${handsOff(site) ? ' (aquí los botones los pulsas tú)' : ''}`;
  $('here').hidden = !connected;
}
chrome.tabs.onActivated.addListener(() => void showHere());
chrome.tabs.onUpdated.addListener((id, change) => change.status === 'complete' && void showHere());
chrome.windows.onFocusChanged.addListener(() => void showHere());

chrome.storage.local.onChanged.addListener((c) => {
  if (['refresh', 'stopped', 'paused', 'trouble'].some((k) => k in c)) void show();
});
control.newMission = newMission;
control.showTab = showTab;
void read('tab').then(({ tab }) => showTab(TABS.includes(tab) ? tab : 'chat'));
void show();
