/** Missions, ideas and permissions in the panel. Juanita's server keeps it all: here it is only shown and answered. */
import { address, call, chromeAllows, FACEBOOK_SITE, get, handsOff, listen, originsOf, read, siteOf, WHATSAPP_SITE, write } from './api.js';
import { readForStep } from './front.js';
import { publicationCard, publicationChanged } from './posts.js';
import { $, button, cards, el, field, link, money, p, row, when } from './ui.js';

/** The panel puts here how to move to another part. */
export const control = {};

/* ------------------------------ Missions ------------------------------ */

const STATUS = {
  created: 'Recibido', planning: 'Preparando el plan', waiting_approval: 'Te espera a ti', waiting_browser: 'Espera al navegador', waiting_authorization: 'Falta un permiso', ready: 'En cola', running: 'En marcha',
  verifying: 'Comprobando', completed: 'Terminado', partially_completed: 'Terminado a medias', failed: 'No salió', paused: 'En pausa', cancelled: 'Cancelado',
};
const LEVEL = { read: 'solo leer', prepare: 'rellenar sin enviar', execute: 'pulsar con tu aprobación', manual: 'lo haces tú' };
const MARK = { completed: '✓', failed: '✗', skipped: '–', cancelled: '–', created: '○' };
const SAYS = { completed: 'hecho', failed: 'falló', skipped: 'saltado', cancelled: 'cancelado', created: 'pendiente' };
const OVER = ['completed', 'partially_completed', 'failed', 'cancelled'];

const post = async (path, body = {}) => {
  const r = await call(`control/${path}`, { body });
  await refresh();
  void chrome.runtime.sendMessage({ type: 'work' });
  return r;
};

/** Chrome's permission, which only a click can ask for, and then Juanita's. */
async function withChrome(site, then) {
  // Facebook comes already granted with the extension.
  const had = await chromeAllows(site);
  if (!had && !(await chrome.permissions.request({ origins: originsOf(site) }))) throw new Error('Chrome no me ha dado el permiso. Vuelve a pulsar y elige «Permitir».');
  try {
    await then();
  } catch (err) {
    if (!had) await chrome.permissions.remove({ origins: originsOf(site) }).catch(() => undefined);
    throw err;
  }
}
async function allow(site, level, account) {
  const no = handsOff(site, level);
  if (no) throw new Error(no);
  await withChrome(site, () => post('sites', { site, level, ...(account ? { account } : {}) }));
}

/** What a step may do. The ones without a site only touch what Juanita keeps. */
const OFFICIAL = ['publish_page', 'publish_telegram'];
const reach = (s) => (s.input.site === WHATSAPP_SITE ? 'en tu WhatsApp' : OFFICIAL.includes(s.kind) ? 'por la vía oficial' : s.kind === 'publish_facebook' ? 'en tu Facebook' : s.input.site ? `${s.input.site}: ${LEVEL[s.level] ?? s.level}` : s.level === 'manual' ? LEVEL.manual : 'en tu Juanita');
function steps(m, choose) {
  return el('ol', { className: 'steps' }, m.steps.map((s) => {
    const mark = MARK[s.status] ?? '▶';
    const text = el('span', {}, `${s.title} `, el('span', { className: 'small', text: `(${reach(s)})` }));
    const warn = s.status === 'completed' && s.verified === false && p('No pude comprobar el resultado.', 'small bad');
    const error = s.error && p(s.error, 'small bad');
    return el('li', { className: s.status }, choose ? el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: true, value: s.id }), text) : el('span', {}, el('span', { className: 'mark', 'aria-label': SAYS[s.status] ?? 'en curso', role: 'img', text: mark }), text), warn, error);
  }));
}

const things = (items) => items?.length > 0 && el('ul', { className: 'things' }, items.map((i) => el('li', {}, link(i.url, i.title), i.note && el('span', { className: 'small', text: ` ${i.note}` }))));

/** What the person can correct before approving: the boxes of the form, or the text to send. */
function contents(a) {
  if (Array.isArray(a.payload.form)) return a.payload.form.map((f) => ({ key: f.ref, name: f.name, value: f.value }));
  const from = a.payload.arguments ?? a.payload;
  const names = { message: 'Texto', body: 'Texto', content: 'Texto', text: 'Texto', comment: 'Comentario', title: 'Título', brief: 'Encargo' };
  return Object.entries(from).filter(([k, v]) => names[k] && typeof v === 'string').map(([k, v]) => ({ key: k, name: names[k], value: v }));
}

/** A publication has its own card, with its photos: the button to publish it is the approval. */
function publicationToApprove(id) {
  const box = el('div', {});
  get(`publications/${id}`).then((x) => box.replaceChildren(publicationCard(x)), (err) => box.replaceChildren(p(err.message, 'small bad')));
  return box;
}

function approvalCard(a) {
  if (a.payload.publicationId) return publicationToApprove(a.payload.publicationId);
  const parts = contents(a).map((c) => ({ ...c, input: el('textarea', { value: c.value, rows: Math.min(8, 1 + Math.ceil(c.value.length / 45)) }) }));
  const number = (value, max) => el('input', { type: 'number', min: 1, max, value, required: true });
  const [times, perDay, days, contains] = [number(5, 200), number(1, 200), number(7, 90), el('input', { maxLength: 200 })];
  /** If the person corrected something, what they approve is the corrected version. */
  const version = async () => {
    const changed = parts.filter((x) => x.input.value !== x.value);
    if (!changed.length) return a.version;
    return (await call(`control/approvals/${a.id}`, { method: 'PATCH', body: { version: a.version, fields: Object.fromEntries(changed.map((x) => [x.key, x.input.value])) } })).version;
  };
  // Several places with one yes: each has its own text and its own way of going out.
  const campaign = a.action === 'campaign.publish';
  const fact = (name, value) => value && [el('dt', { text: name }), el('dd', { text: value })];
  return el('section', { className: 'card ask', 'aria-label': `Aprobar: ${a.title}` },
    el('h3', { text: a.title }),
    el('dl', {}, fact('Dónde', a.destination), fact('Cuenta', a.targetAccount), fact('Para qué', a.why), fact('Qué pasará', a.consequences), fact('Usa el permiso', a.permissions?.join(', '))),
    !campaign && p(a.supported ? 'Se hace por la vía oficial del servicio.' : 'La web no tiene una vía oficial para esto: lo hago pulsando el botón en la página, como lo harías tú.', 'small'),
    !a.verifiable && p('No podré comprobar si salió bien.', 'small bad'),
    a.risk === 'sensitive' && !campaign && p('Es una acción delicada: se aprueba siempre de una en una.', 'small bad'),
    parts.map((x) => field(x.name, x.input)),
    !parts.length && p('No envía ningún texto.', 'small'),
    row(
      button(campaign ? 'Publicar donde haya texto' : 'Aprobar esta vez', async () => post(`approvals/${a.id}/approve`, { version: await version() }), 'go'),
      button(campaign ? 'No publicar nada' : 'Rechazar', () => post(`approvals/${a.id}/reject`)),
      a.missionId && button('Cancelar el encargo', () => post(`missions/${a.missionId}/cancel`), 'quiet'),
    ),
    a.risk !== 'sensitive' && el('details', {}, el('summary', { text: 'Aprobar y no volver a preguntar, con límites' }),
      p('Solo para esta misma acción, en este mismo sitio y con esta cuenta. El texto puede cambiar cada vez.', 'small'),
      field('Cuántas veces en total', times), field('Cuántas al día', perDay), field('Durante cuántos días', days), field('Solo si el texto contiene (opcional)', contains),
      button('Aprobar y autorizar con estos límites', async () => post(`approvals/${a.id}/authorize`, { version: await version(), maxCount: Number(times.value), perDay: Number(perDay.value), days: Number(days.value), conditions: contains.value.trim() ? { contains: contains.value.trim() } : {} })),
    ),
  );
}

/** The missions that are followed from the conversation: where each one is shown, and what to do when it ends. */
const followed = new Map();
export function follow(id, ended) {
  const box = el('div', { className: 'stack' }, p('Preparando los pasos…', 'small'));
  followed.set(id, { box, ended });
  void refresh();
  return box;
}
function showFollowed(missions) {
  for (const [id, { box, ended }] of followed) {
    const m = missions.find((x) => x.id === id);
    if (!m) continue;
    cards(box, [m], missionCard);
    // A question that starts below what is seen would wait for nobody. Only once: then the person moves as they want.
    const asks = m.status.startsWith('waiting_') && m.status !== 'waiting_browser' && `${m.waitReason} ${m.waitDetail}`;
    if (asks && asks !== followed.get(id).asked) (box.querySelector('.byhand, .ask') ?? box).scrollIntoView({ block: 'nearest' });
    followed.get(id).asked = asks;
    if (!OVER.includes(m.status)) continue;
    followed.get(id).ended = null; // once; it can be tried again from its card
    ended?.(m);
  }
}
/** An order: it starts by itself. */
export const order = (goal) => post('missions', { goal, key: crypto.randomUUID() });

/** What is not part of it, and why. */
const leftOut = (m) => m.unsupported?.map((u) => el('p', { className: 'small warn' }, el('strong', { text: u.what }), ` ${u.why} ${u.instead}`));

/** What this mission needs from the person right now. */
function needs(m) {
  const step = m.steps.find((s) => !['completed', 'failed', 'skipped', 'cancelled'].includes(s.status));
  if (m.waitReason === 'plan') {
    const list = steps(m, true);
    const goal = el('textarea', { value: m.goal, rows: 3 });
    return [
      m.understanding && p(m.understanding),
      list,
      leftOut(m),
      row(
        button('Empezar', () => post(`missions/${m.id}/start`, { skip: [...list.querySelectorAll('input:not(:checked)')].map((i) => i.value) }), 'go'),
        button('Cancelar', () => post(`missions/${m.id}/cancel`)),
      ),
      el('details', {}, el('summary', { text: 'Cambiar lo que pedí' }), field('Encargo', goal), button('Preparar otro plan', () => post(`missions/${m.id}/replan`, { goal: goal.value }))),
    ];
  }
  if (m.waitReason === 'approval') return [steps(m), m.approvals.map(approvalCard)];
  if (m.waitReason === 'site' && step?.input.messages) return [steps(m), messengerTerms(), row(button(`Dejar que los lea (${MESSAGES_DAYS} días)`, allowMessages, 'go'), button('Cancelar', () => post(`missions/${m.id}/cancel`)))];
  if (m.waitReason === 'site' && step?.input.site === WHATSAPP_SITE) return [steps(m), !whatsapp.until ? whatsappTerms() : p(m.waitDetail), row(...whatsappButtons(), button('Cancelar', () => post(`missions/${m.id}/cancel`)))];
  if (m.waitReason === 'site' && step?.input.site) {
    // On Facebook there is one permission for everything, so that nobody is asked again at the next step.
    if (step.input.site === FACEBOOK_SITE) {
      return [steps(m), p('Me falta tu permiso para entrar en Facebook. Actívalo una vez y sigo sola: con este encargo y con los próximos.'),
        row(button('Activar «Facebook automático»', openAuto, 'go'), button('Solo leer', () => allow(FACEBOOK_SITE, 'read')), button('Cancelar', () => post(`missions/${m.id}/cancel`)))];
    }
    return [steps(m), p(m.waitDetail), row(button(`Dar permiso en ${step.input.site}`, () => allow(step.input.site, step.level), 'go'), button('Cancelar', () => post(`missions/${m.id}/cancel`)))];
  }
  if (m.waitReason === 'manual' && step) return [steps(m), byHand(m, step)];
  if (m.waitReason === 'choose' && step?.options) return [steps(m), which(m, step)];
  return [
    steps(m),
    m.waitDetail && p(m.waitDetail, 'small'),
    m.error && p(m.error, OVER.includes(m.status) && m.status !== 'failed' ? 'small warn' : 'small bad'),
    m.result && el('p', { className: 'result', text: m.result }),
    things(m.items),
    row(
      m.status === 'paused' && m.waitReason !== 'stopped' && button('Reanudar', () => post(`missions/${m.id}/resume`), 'go'),
      !OVER.includes(m.status) && m.status !== 'paused' && button('Pausar', () => post(`missions/${m.id}/pause`)),
      !OVER.includes(m.status) && button('Cancelar', () => post(`missions/${m.id}/cancel`)),
      ['failed', 'partially_completed'].includes(m.status) && button('Intentar otra vez', () => post(`missions/${m.id}/retry`)),
    ),
  ];
}

/** "¿En cuál publico?": a button for each group. It can also be answered with words, in the conversation. */
function which(m, step) {
  const pick = (groups) => () => post(`missions/${m.id}/steps/${step.id}/choose`, { groups });
  return el('div', { className: 'byhand' },
    p(`${m.waitDetail}:`),
    el('div', { className: 'stack' }, step.options.map((o) => button(o.name, pick([o.id])))),
    // A message goes to one chat: the one that they say.
    row(step.kind === 'choose_group' && button('En todos', pick(step.options.map((o) => o.id))), button('Cancelar', () => post(`missions/${m.id}/cancel`), 'quiet')),
  );
}

function byHand(m, step) {
  const url = step.manual?.url ?? step.input.url;
  const wanted = step.manual ? step.manual.capture : step.input.capture;
  const text = el('textarea', { rows: 3, placeholder: 'Lo que encontraste, con sus enlaces' });
  const found = new Map();
  const list = el('ul', { className: 'things' });
  const count = p('', 'small good');
  const readNow = async (b) => {
    const r = await readForStep();
    for (const i of r.items) found.set(i.url, i);
    if (r.items.length) list.replaceChildren(...[...found.values()].map((i) => el('li', {}, link(i.url, i.title), i.note && el('span', { className: 'small', text: ` ${i.note}` }))));
    else if (r.text && !text.value.includes(r.text)) text.value = `${text.value}\n${r.text}`.trim().slice(0, 20_000);
    if (!r.items.length && !r.text) throw new Error('No veo nada que leer en esta página.');
    count.textContent = found.size ? `Llevo ${found.size} ${found.size === 1 ? 'grupo' : 'grupos'}. Baja en la página y vuelve a pulsar para añadir más.` : 'Leído. Puedes corregirlo en el cuadro.';
    b.closest('.card').setAttribute('data-dirty', '');
  };
  return el('div', { className: 'byhand' },
    p(m.waitDetail),
    row(url && button('Abrir la página', () => chrome.runtime.sendMessage({ type: 'show', missionId: m.id, url })), wanted && button('Leer lo que veo', readNow)),
    wanted && [count, list, field('O pégalo aquí', text)],
    row(
      button('Ya está', () => post(`missions/${m.id}/steps/${step.id}`, { done: true, text: text.value.trim() || undefined, items: found.size ? [...found.values()] : undefined }), 'go'),
      button('Saltar este paso', () => post(`missions/${m.id}/steps/${step.id}`, { done: false })),
    ),
  );
}

function missionCard(m) {
  const done = m.steps.filter((s) => s.status === 'completed').length;
  const tone = { completed: 'good', failed: 'bad', partially_completed: 'warn' }[m.status] ?? (m.status.startsWith('waiting') ? 'warn' : '');
  return el('section', { className: 'card', 'aria-label': m.title },
    el('div', { className: 'title' }, el('h3', { text: m.title }), el('span', { className: `badge ${tone}`, text: STATUS[m.status] ?? m.status })),
    m.approvedAt && !OVER.includes(m.status) && m.steps.length > 0 && el('progress', { max: m.steps.length, value: done, 'aria-label': `${done} de ${m.steps.length} pasos` }),
    needs(m),
    m.waitReason !== 'plan' && leftOut(m),
    m.cost.requests > 0 && p(`IA: ${m.cost.requests} ${m.cost.requests === 1 ? 'petición' : 'peticiones'}, ${money(m.cost.usd)}`, 'small'),
  );
}

/* ------------------------------ Ideas and permissions ------------------------------ */

const KINDS = {
  overdue_tasks: 'Tareas vencidas', unanswered_questions: 'Preguntas sin responder', connector_down: 'Servicios que fallan', ad_unpublished: 'Anuncios sin publicar', group_to_join: 'Grupos por unirse',
  group_stale: 'Grupos sin mirar', recurring_mission: 'Encargos que repites', mission_waiting: 'Encargos parados', next_step: 'Pasos siguientes',
};
function ideaCard(s) {
  const accept = async () => {
    const { link: to } = await post(`suggestions/${s.id}/accept`);
    const mission = /^\/control\/.+/.test(to);
    if (mission) return control.showTab('missions');
    await chrome.tabs.create({ url: `${(await read('server')).server ?? 'http://localhost:8787'}/#${to}` });
  };
  const does = { mission: 'Preparar el plan', repeat: 'Repetir cada día', link: 'Ver' }[s.action.kind];
  return el('section', { className: 'card', 'aria-label': s.title }, el('h3', { text: s.title }), p(s.reason), s.context && p(s.context, 'small'), s.benefit && p(s.benefit, 'small good'), s.permissions.length > 0 && p(`Necesita: ${s.permissions.join(', ')}`, 'small'),
    row(button(does, accept, 'go'), button('Más tarde', () => post(`suggestions/${s.id}/postpone`, { days: 3 })), button('No', () => post(`suggestions/${s.id}/reject`))),
    button('No me sugieras más cosas así', () => mute(s.type, true), 'quiet small'));
}
const mute = async (type, muted) => {
  await call('control/suggestions/muted', { method: 'PUT', body: { type, muted } });
  await refresh();
};
const remove = async (path) => {
  const r = await call(`control/${path}`, { method: 'DELETE' });
  await refresh();
  return r;
};

function siteCard(s) {
  const until = s.expiresAt && `hasta ${when(s.expiresAt)}`;
  return el('section', { className: 'card', 'aria-label': s.site }, el('h3', { text: s.site }), p([LEVEL[s.level], s.account, until].filter(Boolean).join(' · '), 'small'), !s.here && p('Falta el permiso de Chrome en este navegador.', 'small bad'),
    row(!s.here && button('Dar permiso en Chrome', () => allow(s.site, s.level, s.account), 'go'), button('Quitar', async () => {
      const { origins } = await remove(`sites/${s.id}`);
      await chrome.permissions.remove({ origins }).catch(() => undefined);
    })));
}
/** The permission that is given once. It is turned on where its limits are explained. */
const openAuto = async () => chrome.tabs.create({ url: await address('/#/publications') });
function autoCard(a) {
  return el('section', { className: 'card', 'aria-label': 'Facebook automático' }, el('h3', { text: 'Facebook automático' }),
    p(a.on ? `Activado hasta ${when(a.expiresAt)}. Me das una orden y entro, leo y publico sin preguntarte. Hoy ${a.usedToday} de ${a.perDay}.` : 'Apagado: te pido el visto bueno en cada publicación. Actívalo una vez y me bastará con tu orden.', 'small'),
    row(a.on ? button('Cambiar límites', openAuto) : button('Activar', openAuto, 'go'), a.on && button('Apagar', () => remove('facebook-auto'))));
}
/** Reading the chats of Messenger: a permission apart, off until the person turns it on. */
const MESSAGES_DAYS = 30;
const allowMessages = async () => {
  await call('control/messenger', { method: 'PUT', body: { days: MESSAGES_DAYS } });
  await refresh();
};
const messengerTerms = () => el('div', {}, p('Necesito tu permiso para leer tus mensajes de Messenger. Solo leo y te resumo; contestar lo haces tú.'),
  p('Lo que otras personas te escriben en privado se envía a la IA que tienes elegida para resumirlo.', 'small warn'),
  p('Miro la lista sin abrir los chats. Solo abro el de alguien si lo nombras, y esa persona puede ver «Visto». Si pide tu PIN, lo pones tú.', 'small'),
  p('Meta no ofrece una vía oficial para esto y puede limitar tu cuenta.', 'small'));
const messengerCard = (a) => el('section', { className: 'card', 'aria-label': 'Leer mis mensajes de Messenger' }, el('h3', { text: 'Leer mis mensajes de Messenger' }),
  a.messagesUntil ? p(`Permitido hasta ${when(a.messagesUntil)}. Entro solo cuando me lo pides.`, 'small') : messengerTerms(),
  row(a.messagesUntil ? button('Quitar permiso', () => remove('messenger')) : button(`Dejar que los lea (${MESSAGES_DAYS} días)`, allowMessages, 'go')));
/** Their WhatsApp Web: a permission apart, in two parts, off until the person turns it on. How it is now is in `whatsapp`. */
let whatsapp = {};
const WHATSAPP_DAYS = 30;
const allowWhatsapp = (write) => () => withChrome(WHATSAPP_SITE, async () => {
  await call('control/whatsapp', { method: 'PUT', body: { write, statuses: write, days: WHATSAPP_DAYS, ...(whatsapp.writes && { perDay: whatsapp.perDay }) } });
  await refresh();
  void chrome.runtime.sendMessage({ type: 'work' });
});
const inChrome = () => withChrome(WHATSAPP_SITE, async () => {
  await chrome.runtime.sendMessage({ type: 'work' });
  await refresh();
});
const whatsappTerms = () => el('div', {}, p('Necesito tu permiso para entrar en tu WhatsApp Web. Leo, busco, te resumo y, si me dejas, escribo lo que me ordenes a quien tú nombres y subo tu estado.'),
  p('WhatsApp prohíbe los programas que escriben solos y puede bloquear tu número. Por eso no mando nada en masa ni contesto por mi cuenta.', 'small warn'),
  p('Lo que otras personas te escriben en privado se envía a la IA que tienes elegida para resumirlo.', 'small warn'),
  p('Miro la lista sin abrir los chats. Al abrir uno, la otra persona puede ver que lo leíste.', 'small'));
const whatsappButtons = () => (whatsapp.until && !whatsapp.here ? [button('Dar permiso en Chrome', inChrome, 'go')]
  : [!whatsapp.writes && button(`Leer y escribir lo que yo ordene (${WHATSAPP_DAYS} días)`, allowWhatsapp(true), 'go'), !whatsapp.until && button('Solo leer', allowWhatsapp(false))]);
const whatsappCard = (w) => el('section', { className: 'card', 'aria-label': 'WhatsApp' }, el('h3', { text: 'WhatsApp' }),
  w.until ? p(`${w.writes ? `Puedo leer, y escribir lo que me ordenes. Hoy ${w.usedToday} de ${w.perDay} mensajes${w.statuses ? ` y ${w.statusesToday} de ${w.maxStatuses} estados` : ''}.` : 'Puedo leer. Cada mensaje o estado espera tu visto bueno.'} Hasta ${when(w.until)}. Entro solo cuando me lo pides.`, 'small') : whatsappTerms(),
  w.until && !w.here && p('Falta el permiso de Chrome en este navegador.', 'small bad'),
  row(...whatsappButtons(), w.writes && w.here && !w.statuses && w.maxStatuses > 0 && button('Dejar que suba mis estados', allowWhatsapp(true), 'go'), w.until && button('Quitar permiso', async () => {
    await remove('whatsapp');
    await chrome.permissions.remove({ origins: originsOf(WHATSAPP_SITE) }).catch(() => undefined);
    await refresh();
  })));
const ruleCard = (a) => el('section', { className: 'card', 'aria-label': a.title }, el('h3', { text: a.title }), p(`Usada ${a.usedCount} de ${a.maxCount} veces, ${a.perDay} al día como mucho, hasta ${when(a.expiresAt)}.`, 'small'), p(`${a.account}${a.conditions?.contains ? ` · solo si contiene «${a.conditions.contains}»` : ''}`, 'small'), button('Quitar', () => remove(`authorizations/${a.id}`)));

$('new').addEventListener('submit', async (e) => {
  e.preventDefault();
  const b = e.target.querySelector('button');
  e.target.querySelector('.problem')?.remove();
  b.disabled = true;
  try {
    await order($('goal').value.trim());
    $('goal').value = '';
    e.target.removeAttribute('data-dirty');
  } catch (err) {
    e.target.append(el('p', { className: 'problem bad small', role: 'alert', text: err.message }));
  }
  b.disabled = false;
});
$('allow').addEventListener('submit', async (e) => {
  e.preventDefault();
  const say = (ok, text) => Object.assign($('allow-status'), { textContent: text, className: ok ? 'small good' : 'small bad' });
  const site = siteOf($('site').value);
  if (!site) return say(false, 'Escribe la dirección de una web segura, por ejemplo tienda.com.');
  try {
    await allow(site, $('level').value, $('account').value.trim());
    say(true, `Listo: ${site}.`);
    $('site').value = $('account').value = '';
  } catch (err) {
    say(false, err.message);
  }
});

/* ------------------------------ Keeping it up to date ------------------------------ */

const count = (tab, n) => {
  const c = $(`tab-${tab}`).querySelector('.count');
  c.hidden = !n;
  c.textContent = ` ${n}`;
};

let latest = 0;
export async function refresh() {
  const turn = ++latest;
  let d;
  try {
    d = await get('control');
    await write({ trouble: null });
  } catch (err) {
    return void (await write({ trouble: err.message }));
  }
  const { origins = [] } = await chrome.permissions.getAll();
  if (turn !== latest) return; // a newer one is on its way
  whatsapp = { ...d.whatsapp, here: originsOf(WHATSAPP_SITE).some((o) => origins.includes(o)) };
  const missions = d.missions.map((m) => ({ ...m, approvals: d.approvals.filter((a) => a.missionId === m.id), state: `${m.status}:${m.waitReason}:${m.steps.filter((s) => s.status === 'completed').length}` }));
  showFollowed(missions);
  const loose = d.approvals.filter((a) => !a.missionId);
  const active = missions.filter((m) => !OVER.includes(m.status));
  cards($('active'), [...loose, ...active], (x) => (x.steps ? missionCard(x) : approvalCard(x)), 'No hay ningún encargo en marcha.');
  const past = missions.filter((m) => OVER.includes(m.status));
  cards($('past').querySelector('div'), past, missionCard, 'Todavía ninguno.');
  cards($('suggestions'), d.suggestions, ideaCard, 'Ahora mismo no tengo nada que sugerirte.');
  cards($('muted'), d.mutedSuggestions.map((t) => ({ id: t })), ({ id }) => el('div', { className: 'row' }, p(`No sugiero: ${KINDS[id]}`, 'small'), button('Volver a sugerir', () => mute(id, false), 'quiet small')));
  const auto = d.facebookAuto ? ['facebook-auto', 'messenger'].map((id) => ({ id, ...d.facebookAuto })) : [];
  if (d.whatsapp) auto.push({ id: 'whatsapp', ...whatsapp });
  cards($('auto'), auto, (a) => ({ messenger: messengerCard, whatsapp: whatsappCard })[a.id]?.(a) ?? autoCard(a));
  cards($('sites'), d.sites.filter((s) => s.site !== FACEBOOK_SITE).map((s) => ({ ...s, here: s.origins.some((o) => origins.includes(o)) })), siteCard, 'Ninguna todavía.');
  cards($('authorizations'), d.authorizations, ruleCard, 'Ninguna: te pregunto cada vez.');
  $('spent').textContent = `IA este mes: ${money(d.budget.spentUsd)} de ${money(d.budget.limitUsd)}.`;
  count('missions', loose.length + active.filter((m) => m.status.startsWith('waiting')).length);
  count('ideas', d.suggestions.length);
}

let listening = null;
export function start() {
  stop();
  const mine = (listening = new AbortController());
  let timer = null;
  // Many things can happen in one second: they are shown together.
  const soon = () => {
    timer ??= setTimeout(() => {
      timer = null;
      void refresh();
    }, 700);
  };
  void (async () => {
    while (!mine.signal.aborted) {
      await refresh();
      await listen((e) => {
        if (['mission', 'browser', 'approval', 'suggestion', 'automation'].includes(e.type)) soon();
        if (e.type === 'publication') publicationChanged(e.publicationId);
        // With the panel open there is no need to wait for the next half minute.
        if (e.type === 'browser' && e.change === 'job') void chrome.runtime.sendMessage({ type: 'work' }).catch(() => undefined);
      }, mine.signal).catch(() => undefined);
      await new Promise((ok) => setTimeout(ok, 5000));
    }
  })();
  void chrome.runtime.sendMessage({ type: 'work' }).catch(() => undefined);
}
export function stop() {
  listening?.abort();
  listening = null;
}
