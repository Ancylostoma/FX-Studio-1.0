/**
 * A page that stands in for WhatsApp Web. It is NOT WhatsApp: it copies the parts that people who write extensions
 * describe (the list with its rows out of order and only the ones in sight, the search with sections, the box that
 * keeps its own text and takes only what is pasted or typed, the ticks) so that the extension has something like it.
 *
 * The statuses are in another section: «Mi estado», its button with a menu, a window over everything with a box of its
 * own, and «Enviando…» that becomes an hour.
 *
 * `state`: { chats: [{ name, says, at, unread, messages: [[mine, text, hour]], locked, phone }], linked, limit, slow, offline, filter, cancel,
 *   english, status: 'broken' | 'silent' | 'stuck', posted: the hour of the last one }
 */
exports.whatsapp = (state) => `<!doctype html><html lang="es"><meta charset="utf-8"><title>WhatsApp</title>
<style>
  * { box-sizing: border-box } body { margin: 0; font: 14px/1.4 system-ui, sans-serif; color: #111b21; background: #f0f2f5 }
  #app { height: 100vh; display: flex } #side { width: 40%; display: flex; flex-direction: column; background: #fff; border-right: 1px solid #ddd } #side .box { flex: none }
  #pane-side { flex: 1; overflow-y: auto; position: relative } [role=row].chat { position: absolute; left: 0; right: 0; height: 72px; padding: 10px 14px; border-bottom: 1px solid #eee }
  .head { display: flex; justify-content: space-between } .count { background: #25d366; color: #fff; border-radius: 9px; padding: 0 6px }
  .section { position: absolute; left: 0; right: 0; height: 72px; padding: 26px 14px; color: #008069 }
  #main { flex: 1; display: flex; flex-direction: column; position: relative; background: #efeae2 } #main header { background: #fff; padding: 12px } .log { flex: 1; overflow-y: auto; padding: 12px }
  .bubble { background: #fff; border-radius: 8px; padding: 6px 9px; margin: 4px 0; width: fit-content; max-width: 70%; white-space: pre-wrap } .message-out { background: #d9fdd3; margin-left: auto }
  footer { background: #fff; padding: 10px; display: flex; gap: 8px } .box { flex: 1; min-height: 22px; outline: none; background: #f0f2f5; border-radius: 8px; padding: 6px 10px } .box p { margin: 0 }
  nav { display: flex; flex-direction: column; gap: 8px; padding: 10px 6px; background: #f0f2f5; border-right: 1px solid #ddd } #status { width: 40%; background: #fff; padding: 14px; border-right: 1px solid #ddd } .whole { position: fixed !important; z-index: 3 } .whole.text { background: #7a4fbf; color: #fff } .whole.text .box { background: none; font-size: 24px; flex: none }
  .over { position: absolute; inset: 0; background: #e9edef; padding: 20px; display: flex; flex-direction: column; gap: 10px } .over img { height: 120px; width: fit-content }
  [role=dialog] { position: fixed; inset: 0; margin: auto; width: 360px; height: fit-content; background: #fff; padding: 20px; border-radius: 8px; box-shadow: 0 6px 30px #0006 } .menu { position: fixed; background: #fff; box-shadow: 0 2px 12px #0005; padding: 6px; list-style: none; margin: 0 } .menu li { padding: 8px 14px }
</style><div id="app"></div><script>
const state = ${JSON.stringify(state).replace(/</g, '\\u003c')};
const app = document.querySelector('#app');
const did = (what) => fetch('/did', { method: 'POST', body: what });
const make = (tag, attrs = {}, ...inside) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== false) el.setAttribute(k, v);
  el.append(...inside);
  return el;
};
/** Emojis are pictures, as in the real one. */
const drawn = (text) => text.split(/(\\p{Extended_Pictographic}\\uFE0F?)/u).map((t, i) => (i % 2 ? make('img', { alt: t, src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' }) : t));
const icon = (name, more) => make('span', { 'data-icon': name, ...more }, '·');

/** A box with a memory of its own, like the editor of the real one: what is changed behind its back does not count. */
function editor(label, changed) {
  const box = make('div', { class: 'box', contenteditable: 'true', role: 'textbox', 'aria-label': label, 'data-tab': label === 'Buscar' ? '3' : '10' });
  let text = '';
  let all = false;
  const draw = () => {
    box.replaceChildren(...text.split('\\n').map((l) => make('p', {}, ...(l ? [make('span', { 'data-lexical-text': 'true' }, ...drawn(l))] : [make('br')]))));
    changed(text);
  };
  const selected = () => !getSelection().isCollapsed && box.contains(getSelection().anchorNode);
  const add = (t) => { text = selected() || all ? t : text + t; all = false; setTimeout(draw, 30); };
  box.addEventListener('paste', (e) => {
    e.preventDefault();
    if (e.clipboardData.files.length) return box.dispatchEvent(new CustomEvent('files', { detail: [...e.clipboardData.files] }));
    add(e.clipboardData.getData('text/plain'));
  });
  box.addEventListener('beforeinput', (e) => {
    e.preventDefault();
    if (/^delete/.test(e.inputType)) { text = selected() ? '' : text.slice(0, -1); return draw(); }
    if (e.inputType === 'insertText') add(e.data);
    if (/insertLineBreak|insertParagraph/.test(e.inputType)) add('\\n');
  });
  draw();
  return Object.assign(box, { textNow: () => text, set: (t) => { text = t; draw(); } });
}

function dialog(text, ...names) {
  const box = make('div', { role: 'dialog' }, make('p', {}, text));
  for (const n of names) { const b = make('button', {}, n); b.onclick = () => box.remove(); box.append(b); }
  document.body.append(box);
  return box;
}

if (!state.linked) {
  app.append(make('div', {}, make('h1', {}, 'Inicia sesión en WhatsApp Web'), make('p', {}, 'Abre WhatsApp en tu teléfono, toca Dispositivos vinculados y escanea el código QR.'), make('canvas', { width: 200, height: 200, 'aria-label': 'Código QR' })));
  // The person scans it with the phone, and the page goes on by itself.
  window.scanned = () => { app.replaceChildren(); setTimeout(chats, 300); };
} else setTimeout(chats, state.slow ?? 300);

function chats() {
  let only = '';
  const pane = make('div', { id: 'pane-side' });
  const inner = make('div', { role: 'grid', 'aria-label': 'Lista de chats' });
  pane.append(inner);
  const search = editor('Buscar', (t) => { only = t; setTimeout(list, 200); });
  const tabs = ['Todos', 'No leídos', 'Grupos'].map((n) => make('button', { role: 'tab', 'aria-selected': String(n === (state.filter ?? 'Todos')) }, n));
  for (const b of tabs) b.onmousedown = () => { state.filter = b.textContent; tabs.forEach((x) => x.setAttribute('aria-selected', String(x === b))); list(); };
  const main = make('div', { id: 'main' });
  const over = make('div');
  const cancel = make('button', { 'aria-label': 'Cancelar búsqueda' }, 'x');
  cancel.onclick = () => search.set('');
  const side = make('div', { id: 'side' }, make('header', {}, make('h1', {}, 'WhatsApp'), make('button', { 'aria-label': 'Nuevo chat' }, '+')), search, ...(state.cancel ? [cancel] : []), make('div', { role: 'tablist' }, ...tabs), pane);
  const L = state.english
    ? { tab: 'Updates in Status', add: 'Add Status', mine: 'My status', none: 'Click to add status update', pictures: 'Photos & videos', words: 'Text', close: 'Close', send: 'Send', sending: 'Sending...', hour: 'Today at 12:00 pm', failed: "Couldn't send. Try again", type: 'Type a status', who: 'Status (Contacts)', sure: 'Discard' }
    : { tab: 'Estados', add: 'Añadir estado', mine: 'Mi estado', none: 'Haz clic para añadir una actualización', pictures: 'Fotos y vídeos', words: 'Texto', close: 'Cerrar', send: 'Enviar', sending: 'Enviando…', hour: 'Hoy a las 12:00', failed: 'No se pudo enviar. Reintentar', type: 'Escribe un estado', who: 'Estado (Mis contactos)', sure: 'Descartar' };
  const toChats = make('button', { 'aria-label': 'Chats', 'aria-pressed': 'true' }, 'C');
  const toStatus = make('button', { 'aria-label': L.tab }, icon('status-refreshed'));
  app.append(make('nav', {}, toChats, toStatus), side);
  let last = state.posted ?? L.none;
  const mine = make('span', {}, last);
  const says = (t) => mine.replaceChildren((last = t));
  const add = make('button', { 'aria-label': L.add }, '+');
  const statuses = make('div', { id: 'status' }, make('header', {}, make('h1', {}, state.english ? 'Status' : 'Estados'), add), make('div', { role: 'button', class: 'mine' }, make('div', {}, make('span', {}, L.mine)), make('div', {}, mine)), make('p', {}, 'Recientes'), make('div', { role: 'button' }, make('div', {}, 'Marta Ruiz'), make('div', {}, 'Hoy a las 9:15')));
  statuses.lastChild.onclick = () => did('looked at the status of Marta Ruiz');
  toChats.onclick = () => { statuses.replaceWith(side); toChats.setAttribute('aria-pressed', 'true'); };
  toStatus.onclick = () => { did('statuses'); side.replaceWith(statuses); toChats.setAttribute('aria-pressed', 'false'); };
  addEventListener('keydown', (k) => k.key === 'Escape' && k.target === document.body && main.remove());
  add.onclick = () => {
    const input = make('input', { type: 'file', multiple: 'true', accept: 'image/*,video/mp4,video/3gpp', style: 'display:none' });
    const pictures = make('li', { role: 'button' }, L.pictures, input);
    const text = make('li', { role: 'button' }, L.words);
    const menu = make('ul', { class: 'menu', role: 'application' }, pictures, text);
    pictures.onclick = () => did('the window to choose files');
    input.onchange = () => { menu.remove(); setTimeout(() => compose([...input.files]), 300); };
    text.onclick = () => { menu.remove(); setTimeout(() => compose([]), 200); };
    menu.style.cssText = 'left:120px;top:50px';
    document.body.append(menu);
  };
  function compose(files) {
    const go = make('div', { role: 'button', 'aria-label': L.send }, make('span', { 'data-icon': 'wds-ic-send-filled' }, '➤'));
    const box = editor(files.length ? 'Añade un comentario' : L.type, (t) => files.length || (t.trim() ? over.append(go) : go.remove()));
    const who = make('button', {}, L.who);
    who.onclick = () => did('the privacy');
    const out = make('button', { 'aria-label': L.close }, 'x');
    over.className = 'over whole' + (files.length ? '' : ' text');
    over.replaceChildren(out, ...files.map((f) => make('img', { src: URL.createObjectURL(f) })), box, who, ...(files.length || box.textNow().trim() ? [go] : []));
    out.onclick = () => {
      if (!box.textNow() && !files.length) return over.remove();
      const ask = make('div', { role: 'dialog', style: 'z-index:4' }, '¿Descartar el estado?', make('button', {}, 'Cancelar'), make('button', {}, L.sure));
      ask.lastChild.onclick = () => { ask.remove(); over.remove(); };
      document.body.append(ask);
    };
    go.onclick = () => {
      did('status ' + box.textNow() + files.map((p) => ' [' + p.type + ' ' + p.size + ']').join(''));
      if (state.status === 'stuck') return;
      over.remove();
      if (state.limit) return dialog(state.limit, 'OK');
      if (state.status === 'silent') return;
      says(L.sending);
      if (!state.offline) setTimeout(() => says(state.status === 'broken' ? L.failed : L.hour), 700);
    };
    document.body.append(over);
  }

  const plain = (s) => s.normalize('NFD').replace(/\\p{M}/gu, '').toLowerCase();
  function list() {
    const at = state.chats.filter((c) => !c.archived && (state.filter !== 'No leídos' || c.unread) && !c.hidden);
    let rows = at.map((c) => ({ c }));
    if (only) {
      const has = (t) => plain(t).includes(plain(only));
      const people = at.filter((c) => has(c.name));
      const found = at.flatMap((c) => c.messages.filter((m) => has(m[1])).map((m) => ({ c, m })));
      rows = [...(people.length ? [{ title: 'Chats' }, ...people.map((c) => ({ c }))] : []), ...(found.length ? [{ title: 'Mensajes' }, ...found] : [])];
      if (!rows.length) rows = [{ title: 'No se encontraron chats, contactos ni mensajes' }];
    }
    inner.style.height = rows.length * 72 + 'px';
    const from = Math.max(0, Math.floor(pane.scrollTop / 72) - 1);
    const seen = rows.map((r, i) => ({ ...r, i })).slice(from, from + Math.ceil(pane.clientHeight / 72) + 2);
    // Inside they are in another order: only their place says which goes first.
    inner.replaceChildren(...seen.sort((a, b) => (a.i * 7) % 11 - (b.i * 7) % 11).map(row));
  }
  function row({ c, m, title, i }) {
    if (title) { const s = make('div', { role: 'row', class: 'section' }, make('span', {}, title)); s.style.top = i * 72 + 'px'; return s; }
    const [mine, says, hour] = m ?? c.messages.at(-1) ?? [false, '', ''];
    const el = make('div', { role: 'row', class: 'chat' }, make('div', { role: 'gridcell', tabindex: '-1' },
      make('div', { class: 'head' }, make('span', { title: c.name, dir: 'auto' }, ...drawn(c.name)), make('span', {}, hour)),
      make('div', { class: 'head' }, make('span', { dir: 'ltr' }, ...(mine ? [icon('status-dblcheck')] : []), ...drawn((c.group && !mine ? c.group + ': ' : '') + says)), ...(c.unread && !m ? [make('span', { class: 'count', 'aria-label': c.unread + ' mensajes no leídos' }, String(c.unread))] : []))));
    el.style.top = i * 72 + 'px';
    el.onmousedown = (e) => e.button === 0 && openChat(c);
    el.oncontextmenu = (e) => { e.preventDefault(); menu(c, e); };
    return el;
  }
  pane.onscroll = list;

  function menu(c, e) {
    const items = { [c.archived ? 'Desarchivar chat' : 'Archivar chat']: () => (c.archived = true), [c.muted ? 'Cancelar silencio' : 'Silenciar notificaciones']: () => mute(c), [c.pinned ? 'Desfijar chat' : 'Fijar chat']: () => pin(c), [c.unread ? 'Marcar como leído' : 'Marcar como no leído']: () => (c.unread = c.unread ? 0 : 1), 'Bloquear': () => did('blocked ' + c.name), 'Eliminar chat': () => did('deleted ' + c.name) };
    const ul = make('ul', { class: 'menu', role: 'application' }, ...Object.entries(items).map(([name, does]) => { const li = make('li', { role: 'button' }, name); li.onclick = () => { ul.remove(); did(name + ': ' + c.name); does(); list(); }; return li; }));
    ul.style.left = e.clientX + 'px'; ul.style.top = Math.min(e.clientY, innerHeight - 240) + 'px';
    document.body.append(ul);
    addEventListener('keydown', (k) => k.key === 'Escape' && ul.remove(), { once: true });
  }
  function pin(c) {
    if (state.chats.filter((x) => x.pinned).length >= 3 && !c.pinned) return dialog('Solo puedes fijar 3 chats.', 'OK');
    c.pinned = !c.pinned;
  }
  function mute(c) {
    if (c.muted) return void (c.muted = false);
    const box = make('div', { role: 'dialog' }, make('p', {}, 'Silenciar notificaciones'), ...['8 horas', '1 semana', 'Siempre'].map((t) => { const l = make('label', {}, make('input', { type: 'radio', name: 'long' }), t); l.onclick = () => (box.long = t); return l; }));
    const yes = make('button', {}, 'Silenciar');
    yes.onclick = () => { c.muted = box.long; did('for ' + box.long); box.remove(); };
    box.append(yes);
    document.body.append(box);
  }

  function openChat(c) {
    did('opened ' + c.name + (c.phone ? ' ' + c.phone : ''));
    c.unread = 0;
    setTimeout(() => {
      const log = make('div', { class: 'log' });
      const send = make('button', { 'aria-label': 'Enviar' }, make('span', { 'data-icon': 'wds-ic-send-filled' }, '➤'));
      const voice = make('button', { 'aria-label': 'Mensaje de voz' }, icon('mic-outlined'));
      const box = editor('Escribe un mensaje', (t) => (t.trim() ? voice.replaceWith(send) : send.replaceWith(voice)));
      const foot = c.locked ? make('footer', {}, 'Solo los admins. pueden enviar mensajes') : make('footer', {}, make('button', { 'aria-label': 'Adjuntar' }, '+'), box, voice);
      main.replaceChildren(make('header', {}, make('div', { role: 'button' }, make('span', { dir: 'auto' }, ...drawn(c.name))), make('span', { title: 'Marta, Luis, Tú' }, c.group ? 'Marta, Luis, Tú' : 'en línea')), log, foot);
      if (!main.isConnected) app.append(main);
      const draw = () => {
        log.replaceChildren(make('div', { role: 'row' }, make('span', {}, 'HOY')), ...c.messages.map(([mine, text, hour, extra = {}]) => make('div', { role: 'row' }, make('div', { 'data-id': (mine ? 'true_' : 'false_') + Math.random() }, make('div', { class: 'bubble ' + (mine ? 'message-out' : 'message-in') },
          ...(extra.quote ? [make('div', { 'aria-label': 'Mensaje citado' }, make('span', { class: 'selectable-text' }, extra.quote))] : []),
          ...(extra.photo ? [make('img', { src: 'data:image/jpeg;base64,/9j/', width: 80, height: 60 })] : []),
          make('div', { class: 'copyable-text', 'data-pre-plain-text': '[' + hour + ', 27/12/2026] ' + (mine ? 'Yo' : c.group ?? c.name) + ': ' }, make('span', { class: 'selectable-text' }, ...drawn(text))),
          make('span', {}, hour), ...(mine ? [icon(extra.state ?? 'msg-dblcheck')] : []))))));
        log.scrollTo(0, 1e6);
      };
      draw();
      const goes = (text, photos) => {
        if (state.limit) return dialog(state.limit, 'OK');
        const m = [true, text, '12:00', { photo: photos.length > 0, state: 'msg-time' }];
        c.messages.push(m);
        did('sent ' + (c.phone ?? c.name) + ': ' + text + photos.map((p) => ' [' + p.type + ' ' + p.size + ']').join(''));
        draw(); list();
        if (!state.offline) setTimeout(() => { m[3].state = c.broken ? 'error' : 'msg-check'; draw(); }, 500);
      };
      send.onclick = () => { const t = box.textNow(); box.set(''); goes(t, []); };
      if (c.draft) box.set(c.draft);
      box.addEventListener('files', ({ detail: files }) => setTimeout(() => {
        const caption = editor('Añade un comentario', () => undefined);
        const out = make('button', { 'aria-label': 'Cerrar' }, 'x');
        const go = make('div', { role: 'button', 'aria-label': 'Enviar' }, make('span', { 'data-icon': 'wds-ic-send-filled' }, '➤'));
        const over = make('div', { class: 'over' }, out, ...files.map((f) => make('img', { src: URL.createObjectURL(f) })), caption, go);
        out.onclick = () => over.remove();
        go.onclick = () => { over.remove(); goes(caption.textNow(), files); };
        main.append(over);
      }, 300));
    }, 250);
  }

  list();
  const phone = new URLSearchParams(location.search).get('phone');
  if (phone && location.pathname === '/send') {
    if (/^000|0000$/.test(phone)) dialog('El número de teléfono compartido a través de la dirección URL no es válido.', 'OK');
    else openChat({ name: '+' + phone.replace(/^(53)(\\d)(\\d{3})(\\d+)/, '$1 $2 $3 $4'), phone, messages: [] });
  }
}
</script></html>`;
